// layouts.js — the page layout of each design system (docs/DESIGN-SYSTEMS-2026-12.md, "Page layouts").
// The look comes with its layout: whoever picks a system gets its arrangement too.
//   Greenhouse, "the floor":  the five main places as big tabs — pills under the header on
//                             a desk, a bottom tab bar on tablets and phones (< 1100px).
//   Mass Weed, "the bridge":  the side menu as an icon rail, a strip of live numbers on the
//                             right (>= 1200px); a chip row and a bottom bar on smaller screens.
//   Almanac, "the daily page": a dateline above every screen, a margin on Home, and on a
//                             phone the five places as a footer line.
// It builds three small pieces of shell from what already exists — the rail's own items,
// the week the server already sends (/me/week) and the inbox count — and adds no request
// of its own. anatomy.css decides where, and whether, each piece shows.
(function () {
  'use strict';
  var GF = window.GF = window.GF || {};
  var sys = function () { return (document.documentElement.dataset.theme || '').replace(/-.*$/, ''); };
  var mk = function () { return (GF.state && GF.state.lang) === 'mk'; };
  var AL = function (en, m) { return mk() ? m : en; };
  var esc = function (s) { return GF.esc ? GF.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var PRIMARY = function () { return (GF.NAV_PRIMARY && GF.NAV_PRIMARY.keys) || ['myday', 'mywork', 'registers', 'signoffs', 'inbox']; };

  function el(id, tag, cls) {
    var e = document.getElementById(id);
    if (!e) { e = document.createElement(tag); e.id = id; if (cls) e.className = cls; }
    return e;
  }

  // The five places, copied from the rail so icons, labels, badges and role gating stay one source.
  function places() {
    var nav = document.getElementById('nav'), main = document.querySelector('.main');
    if (!nav || !main) return;
    var bar = el('gf-places', 'nav');
    bar.setAttribute('aria-label', AL('Main places', 'Главни места'));
    if (!bar.parentNode) { var hdr = main.querySelector('.header'); main.insertBefore(bar, hdr ? hdr.nextSibling : main.firstChild); }
    var view = GF.state && GF.state.view, html = '';
    PRIMARY().forEach(function (k) {
      var it = nav.querySelector('.nav-item[data-nav="' + k + '"]'); if (!it) return;
      var svg = it.querySelector('svg'), lab = it.querySelector('span');
      var num = it.querySelector('.nav-badge'), dot = it.querySelector('.nav-badge-dot');
      var badge = num && num.textContent.trim() ? '<b class="gp-n">' + esc(num.textContent.trim()) + '</b>'
        : dot && dot.style.display !== 'none' ? '<b class="gp-n gp-dot" aria-label="' + AL('new', 'ново') + '"></b>' : '';
      html += '<button type="button" class="gp-item" data-place="' + k + '"' + (view === k ? ' aria-current="page"' : '') + '>'
        + (svg ? svg.outerHTML : '') + '<span class="gp-l">' + esc(lab ? lab.textContent : k) + '</span>' + badge + '</button>';
    });
    // Greenhouse on a touch screen: the module's own areas sit behind a "More" tab (it opens the menu drawer)
    if (document.documentElement.dataset.layout === 'floor') {
      var open = !!(document.getElementById('sidebar') || { classList: { contains: function () { return false; } } }).classList.contains('open');
      html += '<button type="button" class="gp-item gp-more" data-more="1" aria-haspopup="true" aria-expanded="' + open + '">'
        + '<svg class="icon" viewBox="0 0 20 20"><path d="M5 10h.01M10 10h.01M15 10h.01"/></svg><span class="gp-l">' + AL('More', 'Повеќе') + '</span></button>';
    }
    if (bar.innerHTML !== html) bar.innerHTML = html;
    measure();
  }
  // The fixed bar's real height, so content and the demo banner clear it whatever the labels wrap to.
  function measure() {
    var bar = document.getElementById('gf-places'), root = document.documentElement;
    var fixed = bar && getComputedStyle(bar).position === 'fixed' && getComputedStyle(bar).display !== 'none';
    if (fixed) root.style.setProperty('--gp-h', Math.ceil(bar.getBoundingClientRect().height) + 'px'); else root.style.removeProperty('--gp-h');
    if (bar && window.ResizeObserver && !bar._gpRO) { bar._gpRO = new ResizeObserver(function () { measure(); }); bar._gpRO.observe(bar); }
  }

  // Almanac: "Saturday 20 December · Week 51 · Tasks" above every screen.
  function dateline() {
    var ws = document.querySelector('.workspace'); if (!ws) return;
    var d = el('gf-dateline', 'div');
    if (!d.parentNode) ws.insertBefore(d, ws.firstChild);
    var day;
    try {
      var tz = GF.facilityTZ ? GF.facilityTZ() : '';
      day = new Intl.DateTimeFormat(mk() ? 'mk-MK' : 'en-GB', Object.assign(tz ? { timeZone: tz } : {}, { weekday: 'long', day: 'numeric', month: 'long' })).format(new Date());
    } catch (e) { day = new Date().toDateString(); }
    var wk = GF.calendar && GF.calendar.weeks && GF.calendar.weeks[GF.calendar.todayId];
    var mod = GF.moduleById && GF.moduleById((GF.state && GF.state.module) || 'tasks');
    // the person's department, as the proposal drew it; the module when the person has none
    var did = GF.myDeptId && GF.myDeptId(), dep = did && (GF.DEPTS || []).find(function (x) { return x.id === did; });
    if (dep) mod = { label: function () { return mk() ? (dep.mk || dep.name) : dep.name; } };
    var html = '<span class="dl-day">' + esc(day) + '</span>'
      + (wk && wk.weekNum ? '<span class="dl-sep">·</span><span>' + AL('Week', 'Недела') + ' ' + esc(wk.weekNum) + '</span>' : '')
      + (mod && mod.label ? '<span class="dl-sep">·</span><span>' + esc(mod.label()) + '</span>' : '');
    if (d.innerHTML !== html) d.innerHTML = html;
  }

  // Mass Weed: the live numbers, from /me/week (already loaded for Home) and the inbox count.
  function telemetry() {
    var main = document.querySelector('.main'); if (!main) return;
    var t = el('gf-tele', 'aside');
    t.setAttribute('aria-label', AL('This week, live', 'Оваа недела, во живо'));
    if (!t.parentNode) main.appendChild(t);
    // weekPanel re-reads /me/week when it is more than a minute old; its markup is not needed here
    if (GF.WWF && GF.WWF.weekPanel && GF.API && GF.API.token) { try { GF.WWF.weekPanel(); } catch (e) { /* the strip just stays as it was */ } }
    var w = GF.WWF && GF.WWF._myday && GF.WWF._myday.week;
    var inbox = (GF.WWF && GF.WWF._notif && GF.WWF._notif.unread) || 0;
    var cells = [];
    var cell = function (view, n, tone, en, m) {
      cells.push('<button type="button" class="gt-c' + (tone && n ? ' gt-' + tone : '') + '" data-go="' + view + '"><span class="gt-n">' + esc(n) + '</span><span class="gt-l">' + AL(en, m) + '</span></button>');
    };
    if (w && w.tasks) {
      cell('mywork', w.tasks.overdue || 0, 'bad', 'Past their date', 'Поминат рок');
      cell('mywork', w.tasks.due_today || 0, '', 'Due today', 'Рок денес');
      cell('signoffs', (w.signatures || []).length, 'warn', 'Sign-offs waiting', 'Чекаат потпис');
      if (w.tasks.blocked) cell('mywork', w.tasks.blocked, 'bad', 'Blocked', 'Блокирани');
    }
    cell('inbox', inbox, 'warn', 'Inbox', 'Сандаче');
    var r = w && w.report, pct = '';
    if (r && r.steps && r.steps.length) {
      var filled = r.rows > 0 || r.status !== 'none', done = (filled ? 1 : 0) + r.steps.filter(function (x) { return x.signed_by; }).length;
      var p = Math.round(100 * done / (r.steps.length + 1));
      pct = '<button type="button" class="gt-c gt-week" data-go="report"><span class="gt-n">' + p + '%</span><span class="gt-l">' + AL('Week report', 'Неделен извештај') + '</span>'
        + '<span class="gt-bar" aria-hidden="true"><i style="width:' + p + '%"></i></span></button>';
    }
    var html = '<div class="gt-h">' + AL('This week', 'Оваа недела') + '</div>' + cells.join('') + pct;
    if (t.innerHTML !== html) t.innerHTML = html;
  }

  // The rail's items are <div>s: give them a keyboard stop and a name (an icon-only rail needs both).
  function railA11y() {
    document.querySelectorAll('#nav .nav-item[data-nav]').forEach(function (it) {
      if (it.hasAttribute('tabindex')) return;
      it.setAttribute('tabindex', '0'); it.setAttribute('role', 'link');
      var lab = it.querySelector('span'); if (lab) it.setAttribute('aria-label', lab.textContent.trim());
    });
  }
  // Mass Weed icon rail: the label beside the icon. The rail scrolls, so the label is a fixed
  // element outside it rather than a child that the scroll box would clip.
  function railTip(e) {
    var tip = document.getElementById('gf-railtip');
    var it = document.documentElement.dataset.layout === 'bridge' && innerWidth >= 1200 && e.target.closest && e.target.closest('#nav .nav-item');
    if (!it || e.type === 'mouseout' || e.type === 'focusout') { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement('div'); tip.id = 'gf-railtip'; tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip); }
    var r = it.getBoundingClientRect(), lab = it.querySelector('span');
    tip.textContent = lab ? lab.textContent.trim() : ''; tip.style.left = (r.right + 10) + 'px'; tip.style.top = (r.top + r.height / 2) + 'px'; tip.hidden = false;
  }

  // Layout is its own choice, per device (review 2026-12-20). The look no longer decides it alone:
  //   auto   (default) touch screens up to 1100px get the floor layout; elsewhere the look's own layout
  //   look   always the look's own layout (the first behaviour)
  //   floor | bridge | page   pinned on this device, e.g. a shared grow-room tablet
  // ?layout=floor in the address pins it too, for kiosks.
  var LOOK = { greenhouse: 'floor', massweed: 'bridge', almanac: 'page' };
  var PREFS = ['auto', 'look', 'floor', 'bridge', 'page'];
  var pref = function () {
    var q = /[?&]layout=(\w+)/.exec(location.search);
    if (q && PREFS.indexOf(q[1]) >= 0) { try { localStorage.setItem('gf_layout', q[1]); } catch (e) { } return q[1]; }
    var v; try { v = localStorage.getItem('gf_layout'); } catch (e) { }
    return PREFS.indexOf(v) >= 0 ? v : 'auto';
  };
  var touch = function () { return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches); };
  GF.resolveLayout = function () {
    var p = pref(), own = LOOK[sys()] || '';
    if (p === 'floor' || p === 'bridge' || p === 'page') return p;
    if (p === 'auto' && own && touch() && innerWidth <= 1100) return 'floor';
    return own;
  };
  GF.layoutChoices = function () {
    var p = pref();
    return [
      { id: 'auto', label: AL('Automatic', 'Автоматски'), hint: AL('Touch screens get big tabs; otherwise the look\'s own layout', 'Екраните на допир добиваат големи јазичиња; инаку распоредот на изгледот') },
      { id: 'look', label: AL('Follow the look', 'Според изгледот'), hint: AL('Always the look\'s own layout', 'Секогаш распоредот на изгледот') },
      { id: 'floor', label: AL('Floor', 'Под'), hint: AL('Big tabs at the bottom, for tablets and gloves', 'Големи јазичиња долу, за таблети и ракавици') },
      { id: 'bridge', label: AL('Bridge', 'Мост'), hint: AL('Icon rail and live numbers, for a control room', 'Икони и броеви во живо, за контролна соба') },
      { id: 'page', label: AL('Page', 'Страница'), hint: AL('A reading column with a margin, for a desk', 'Колона за читање со маргина, за биро') },
    ].map(function (c) { c.on = c.id === p; return c; });
  };
  GF.pickLayout = function (v) {
    try { localStorage.setItem('gf_layout', v); } catch (e) { }
    sync(); if (GF.openThemePicker && document.getElementById('gf-theme-modal')) GF.openThemePicker();
  };

  var rendering = false;
  function sync() {
    var root = document.documentElement, layout = GF.resolveLayout();
    var was = root.dataset.layout || '';
    if (layout) root.dataset.layout = layout; else delete root.dataset.layout;
    if (GF.state) GF.state.layout = layout;
    railA11y();
    // a view that arranges itself per layout (Home) has to draw again when the layout changes
    if (was !== layout && !rendering && GF.render && GF.render.all && GF.state && GF.state.view) { rendering = true; try { GF.render.all(); } catch (e) { /* not signed in yet */ } finally { rendering = false; } }
    if (!layout) { measure(); return; }
    places();
    if (layout === 'page') dateline();
    if (layout === 'bridge') telemetry();
  }
  GF.layoutSync = sync;

  function boot() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('#gf-places [data-place], #gf-tele [data-go]');
      if (b && GF.setView) GF.setView(b.dataset.place || b.dataset.go);
      var more = e.target.closest && e.target.closest('#gf-places [data-more]');
      if (more) { var h = document.getElementById('hamburger'); if (h) h.click(); setTimeout(places, 0); }
    });
    document.addEventListener('keydown', function (e) {
      var it = (e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#nav .nav-item[tabindex]');
      if (it) { e.preventDefault(); e.target.click(); }
    });
    ['mouseover', 'mouseout', 'focusin', 'focusout'].forEach(function (t) { document.addEventListener(t, railTip); });
    if (GF.render && GF.render.all) {
      var all = GF.render.all;
      GF.render.all = function () { var r = all.apply(this, arguments); try { sync(); } catch (e) { /* a layout piece never breaks a render */ } return r; };
    }
    // the theme (setTheme) and the language change without a full render
    if (GF.on) GF.on('theme', function () { try { sync(); } catch (e) { } });
    var rt = 0; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { try { sync(); } catch (e) { } }, 150); });
    var nav = document.getElementById('nav');   // badges arrive after the rail is drawn
    if (nav && window.MutationObserver) new MutationObserver(function () { railA11y(); if (document.documentElement.dataset.layout) places(); })
      .observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
