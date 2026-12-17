/* ══════════════════════════════════════════════════════════════════════
   Register assistant — Phase 7 of docs/CONSOLIDATION-WORKBOOKS-2026-12.md.

   The workbook chat's "propose → apply the ticked ones → undo", kept
   server-side: the request goes to POST /registers/{dept}/{period}/assist,
   the server asks the bound Letta agent (no key in the browser), checks the
   proposal against the workbook's agent rules and keeps it. Here the person
   ticks items, may edit the proposed values, applies, and can undo.
   Nothing is pre-ticked. Values from the server and the model are escaped,
   and handlers get only data-* attributes, never interpolated data.
   (First draft by qwen/qwen4-35b-a3b via ops/agent/nim.py, reviewed and
   corrected by hand.)
   ════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = GF.WWF._ra = GF.WWF._ra || { open: false, busy: false, text: '', p: null, ticks: {}, edits: {} };

  function isOn(i) { return !!S.ticks[i]; }

  function tickedIndexes() {
    var arr = [];
    var t = S.ticks;
    for (var k in t) { if (t.hasOwnProperty(k) && t[k]) arr.push(+k); }
    arr.sort(function (a, b) { return a - b; });
    return arr;
  }

  function anyTicked() { return tickedIndexes().length > 0; }

  function findSection(key) {
    var secs = (GF.WWF._reg.data && GF.WWF._reg.data.sections) || [];
    for (var i = 0; i < secs.length; i++) {
      if (secs[i].key === key) return secs[i];
    }
    return null;
  }

  function sectionTitle(sec) {
    if (!sec) return '';
    return AL(sec.title, sec.title_mk || sec.title);
  }

  function fieldDef(sec, k) {
    if (!sec || !sec.definition || !sec.definition.fields) return null;
    var fields = sec.definition.fields;
    for (var i = 0; i < fields.length; i++) {
      if (fields[i].k === k) return fields[i];
    }
    return null;
  }

  function fieldLabelText(sec, k) {
    var fd = fieldDef(sec, k);
    if (!fd || !fd.t) return k;
    var parts = fd.t.split(' | ');
    return AL(parts[1] || parts[0], parts[0]);
  }

  function opLabel(op) {
    if (op === 'add') return AL('Add row', 'Додај ред');
    if (op === 'edit') return AL('Change row', 'Измени ред');
    if (op === 'delete') return AL('Delete row', 'Избриши ред');
    return GF.esc(op);
  }

  function currentRow(sec, action) {
    var rows = (sec && sec.rows) || [];
    for (var i = 0; i < rows.length; i++) { if (rows[i].id === action.row_id) return rows[i].data || {}; }
    return {};
  }

  function getFieldDisplayValue(i, action, k) {
    var editsKey = i + '|' + k;
    if (S.edits[editsKey] !== undefined) return S.edits[editsKey];
    if (action.fields && action.fields[k] !== undefined) return action.fields[k];
    return '';
  }

  var IN = 'font:inherit;font-size:12.5px;padding:5px 7px;border:1px solid var(--line);border-radius:7px;background:var(--surface-2);color:var(--ink);box-sizing:border-box;';
  function escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* ── toggle ──────────────────────────────────────────────────── */
  GF.WWF.raToggle = function () {
    S.open = !S.open;
    GF.render.all();
  };

  /* ── ask ─────────────────────────────────────────────────────── */
  GF.WWF.raAsk = function () {
    var ta = document.getElementById('ra-text');
    var request = ta ? ta.value.trim() : '';
    if (!request) return;

    var reg = GF.WWF._reg;
    var dept = reg.dept;
    var period = GF.WWF._regPeriod();
    var mode = reg.mode || '';

    S.busy = true;
    GF.render.all();

    GF.API._req('POST', '/registers/' + encodeURIComponent(dept) + '/' + encodeURIComponent(period) + '/assist?mode=' + encodeURIComponent(mode), { request: request })
      .then(function (res) {
        S.busy = false;
        if (!res.available) {
          var msg;
          if (res.reason === 'not_configured') {
            msg = AL(
              'The assistant is not set up for this organisation \u2014 an administrator binds the function \u201cregister_assist\u201d in Settings \u2192 AI.',
              'Асистентот не е поставен за оваа организација \u2014 администраторот ја поврзува функцијата \u201cregister_assist\u201d во Поставки \u2192 AI.'
            );
          } else if (res.reason === 'letta_unreachable') {
            msg = AL(
              'The assistant did not answer. Try again later.',
              'Асистентот не одговори. Обидете се подоцна.'
            );
          } else {
            msg = AL('The assistant could not help.', 'Асистентот не можеше да помогне.');
          }
          GF.toast(msg, 'error');
          GF.render.all();
          return;
        }
        S.p = res;
        S.ticks = {};
        S.edits = {};
        S.text = '';
        GF.render.all();
      })
      .catch(function (err) {
        S.busy = false;
        GF.toast(err.message || AL('Request failed.', 'Барањето не успеа.'), 'error');
        GF.render.all();
      });
  };

  /* ── tick ────────────────────────────────────────────────────── */
  GF.WWF.raTick = function (i, on) {
    S.ticks[i] = !!on;
    GF.render.all();
  };

  GF.WWF.raTickAll = function (on) {
    if (!S.p || !S.p.actions) return;
    for (var i = 0; i < S.p.actions.length; i++) {
      S.ticks[i] = !!on;
    }
    if (!on) S.edits = {};
    GF.render.all();
  };

  /* ── edit ────────────────────────────────────────────────────── */
  GF.WWF.raEdit = function (i, k, v) {
    var action = S.p.actions[i];
    if (!action) return;
    if (action.op !== 'add' && action.op !== 'edit') return;
    S.edits[i + '|' + k] = v;
  };

  /* ── apply ───────────────────────────────────────────────────── */
  GF.WWF.raApply = function () {
    if (!S.p) return;
    var idxs = tickedIndexes();
    if (idxs.length === 0) return;

    var fields = {};
    for (var a = 0; a < idxs.length; a++) {
      var i = idxs[a];
      var action = S.p.actions[i];
      if (!action) continue;
      var fobj = {};
      var hasEdit = false;
      var prefix = i + '|';
      for (var ek in S.edits) {
        if (S.edits.hasOwnProperty(ek) && ek.indexOf(prefix) === 0) {
          var k = ek.substring(prefix.length);
          fobj[k] = S.edits[ek];
          hasEdit = true;
        }
      }
      if (hasEdit) fields[String(i)] = fobj;
    }

    S.busy = true;
    GF.render.all();

    GF.API._req('POST', '/registers/assist/' + encodeURIComponent(S.p.id) + '/apply', { accept: idxs, fields: fields })
      .then(function (res) {
        S.busy = false;
        S.p = res;
        GF.toast(
          AL(idxs.length + ' change(s) applied', 'Применети промени: ' + idxs.length),
          'success'
        );
        GF.WWF.regLoad();
        GF.render.all();
      })
      .catch(function (err) {
        S.busy = false;
        GF.toast(err.message || AL('Apply failed.', 'Применувањето не успеа.'), 'error');
        GF.render.all();
      });
  };

  /* ── discard ─────────────────────────────────────────────────── */
  GF.WWF.raDiscard = function () {
    if (!S.p) return;
    S.busy = true;
    GF.render.all();

    GF.API._req('POST', '/registers/assist/' + encodeURIComponent(S.p.id) + '/discard', {})
      .then(function () {
        S.busy = false;
        S.p = null;
        S.ticks = {};
        S.edits = {};
        GF.render.all();
      })
      .catch(function (err) {
        S.busy = false;
        GF.toast(err.message || AL('Discard failed.', 'Отфрлањето не успеа.'), 'error');
        GF.render.all();
      });
  };

  /* ── undo ────────────────────────────────────────────────────── */
  GF.WWF.raUndo = function () {
    if (!S.p) return;
    if (!confirm(AL('Put the rows back as they were before this proposal was applied?', 'Да се вратат редовите како што беа пред да се примени предлогот?'))) return;
    S.busy = true;
    GF.render.all();

    GF.API._req('POST', '/registers/assist/' + encodeURIComponent(S.p.id) + '/undo', {})
      .then(function () {
        S.busy = false;
        S.p = null;
        S.ticks = {};
        S.edits = {};
        GF.toast(
          AL('The rows are back as they were.', 'Редовите се вратени како што беа.'),
          'success'
        );
        GF.WWF.regLoad();
        GF.render.all();
      })
      .catch(function (err) {
        S.busy = false;
        GF.toast(err.message || AL('Undo failed.', 'Враќањето не успеа.'), 'error');
        GF.render.all();
      });
  };

  /* ── html ─────────────────────────────────────────────────────── */
  GF.WWF.raHtml = function () {
    if (!S.open) return '';
    var reg = GF.WWF._reg;
    if (S.p && (S.p.department_id !== reg.dept || S.p.period !== GF.WWF._regPeriod() || S.p.mode !== reg.mode)) {
      S.p = null; S.ticks = {}; S.edits = {};       // a proposal belongs to one department, period and mode
    }

    var panelStyle = 'border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--surface);';
    var h = '';

    h += '<div style="' + panelStyle + '">';

    /* textarea + ask button */
    var placeholder = AL(
      'Ask for changes, e.g. "close issue И-3, it was fixed on Monday"',
      'Побарајте промени, пр. „затвори го проблемот И-3, поправен е во понеделник“'
    );
    h += '<textarea id="ra-text" rows="3" style="' + IN + 'width:100%;resize:vertical;" placeholder="' + escAttr(placeholder) + '" oninput="GF.WWF._ra.text=this.value">' + GF.esc(S.text) + '</textarea>';

    var askLabel = S.busy ? '\u2026' : '✨ ' + AL('Ask', 'Побарај');
    var askDisabled = S.busy ? ' disabled' : '';
    h += '<button class="btn btn-sm btn-primary" style="margin-top:6px;"' + askDisabled + ' onclick="GF.WWF.raAsk()">' + askLabel + '</button>';

    if (S.p) {
      /* summary */
      if (S.p.summary) {
        h += '<div style="white-space:pre-wrap;margin:8px 0;">' + GF.esc(S.p.summary) + '</div>';
      }

      if (S.p.status === 'applied') {
        /* applied state: only Undo + note */
        h += '<div style="margin:8px 0;color:var(--ink-3);">' + GF.esc(
          AL('Applied. Undo puts the rows back while nobody has changed them since.', 'Применето. „Врати“ ги враќа редовите додека никој не ги променил оттогаш.')
        ) + '</div>';
        h += '<button class="btn btn-sm" onclick="GF.WWF.raUndo()"' + (S.busy ? ' disabled' : '') + '>' + GF.esc(AL('Undo', 'Врати')) + '</button>';
      } else {
        /* actions list */
        var actions = S.p.actions || [];
        for (var i = 0; i < actions.length; i++) {
          var act = actions[i];
          var sec = findSection(act.place);
          var secTitle = sectionTitle(sec);
          var checked = isOn(i) ? ' checked' : '';
          var opText = opLabel(act.op);

          h += '<div style="border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:6px 0;">';

          /* checkbox + op + section + why */
          h += '<label style="cursor:pointer;">';
          h += '<input type="checkbox" data-i="' + i + '"' + checked + ' onchange="GF.WWF.raTick(+this.dataset.i, this.checked)">';
          h += ' <strong>' + opText + '</strong>';
          h += ' — ' + GF.esc(secTitle);
          h += '</label>';

          if (act.why) {
            h += '<div style="color:var(--ink-3);font-size:0.9em;margin:2px 0 4px 22px;">' + GF.esc(act.why) + '</div>';
          }

          /* fields for add/edit */
          if ((act.op === 'add' || act.op === 'edit') && act.fields && sec) {
            var fks = Object.keys(act.fields);
            for (var fi = 0; fi < fks.length; fi++) {
              var fk = fks[fi];
              var display = getFieldDisplayValue(i, act, fk);
              var flabel = GF.esc(fieldLabelText(sec, fk));

              h += '<div style="margin:3px 0 3px 22px;">';
              h += '<span style="display:inline-block;min-width:80px;">' + flabel + ':</span>';
              h += '<input type="text" value="' + escAttr(display) + '" data-i="' + i + '" data-k="' + escAttr(fk) + '" onchange="GF.WWF.raEdit(+this.dataset.i, this.dataset.k, this.value)" style="' + IN + 'max-width:260px;">';

              if (act.op === 'edit' && act.old && act.old[fk] !== undefined) {
                h += ' <del style="color:var(--ink-3);">' + GF.esc(String(act.old[fk])) + '</del>';
              }

              h += '</div>';
            }
          }

          /* delete: show current row values read-only */
          if (act.op === 'delete' && sec) {
            var cur = currentRow(sec, act);
            var dks = Object.keys(cur).filter(function (k) { return cur[k] !== '' && cur[k] != null; });
            for (var di = 0; di < dks.length; di++) {
              var dk = dks[di];
              var dval = cur[dk];
              h += '<div style="margin:3px 0 3px 22px;">';
              h += '<span style="display:inline-block;min-width:80px;">' + GF.esc(fieldLabelText(sec, dk)) + ':</span>';
              h += '<input type="text" value="' + escAttr(String(dval)) + '" disabled style="' + IN + 'max-width:260px;color:var(--ink-3);">';
              h += '</div>';
            }
          }

          h += '</div>';
        }

        /* dropped items */
        var dropped = S.p.dropped || [];
        for (var d = 0; d < dropped.length; d++) {
          var dr = dropped[d];
          h += '<div style="color:var(--ink-3);font-size:0.85em;margin:2px 0;">';
          h += GF.esc(AL('Item ' + (dr.index + 1) + ' not used: ', 'Ставка ' + (dr.index + 1) + ' не е искористена: ') + (dr.reason || ''));
          h += '</div>';
        }

        /* buttons row */
        var applyDisabled = (!anyTicked() || S.busy) ? ' disabled' : '';
        h += '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">';
        h += '<button class="btn btn-sm btn-primary"' + applyDisabled + ' onclick="GF.WWF.raApply()">' + GF.esc(AL('Apply the ticked ones', 'Примени ги означените')) + '</button>';
        h += '<button class="btn btn-sm" onclick="GF.WWF.raTickAll(true)"' + (S.busy ? ' disabled' : '') + '>' + GF.esc(AL('Tick all', 'Означи ги сите')) + '</button>';
        h += '<button class="btn btn-sm" onclick="GF.WWF.raTickAll(false)"' + (S.busy ? ' disabled' : '') + '>' + GF.esc(AL('Untick all', 'Тргни ги ознаките')) + '</button>';
        h += '<button class="btn btn-sm" onclick="GF.WWF.raDiscard()"' + (S.busy ? ' disabled' : '') + '>' + GF.esc(AL('Discard', 'Отфрли')) + '</button>';
        h += '</div>';
      }
    }

    /* footer */
    h += '<div style="margin-top:10px;color:var(--ink-3);font-size:0.85em;border-top:1px solid var(--line);padding-top:6px;">';
    h += GF.esc(
      AL(
        'The assistant proposes; you decide. It never fills a decision field and never states that something is compliant or approved.',
        'Асистентот предлага; вие одлучувате. Тој никогаш не пополнува поле за одлука и никогаш не тврди дека нешто е во согласност или одобрено.'
      )
    );
    h += '</div>';

    h += '</div>';
    return h;
  };

})();
