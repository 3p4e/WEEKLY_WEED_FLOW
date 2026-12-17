/* ══════════════════════════════════════════════════════════════════════
   Plan calculators on screen — Cultivation's annual cultivation plan and
   Production's drying and processing plan (backend app/api/plans.py; the
   calculations are the workbook's own, ported to app/plans/*).

   GF.WWF.planAutoHtml(key, calc, week) renders the calculated sections of
   the plan (gantt, month, check, year, this week's steps); null for any
   other section. GF.WWF.planFillButton(fill) / planFill(fill) run the
   plan's fills (rooms from the layout, build, load the harvests).
   Every server value is escaped; handlers get only constant arguments.
   ════════════════════════════════════════════════════════════════════ */
(function () {
const bi = (s) => { const p = String(s == null ? '' : s).split(' | '); return AL(p[1] || p[0], p[0]); };
const e = (s) => GF.esc(String(s == null ? '' : s));
const eb = (s) => GF.esc(bi(s));
const TH = 'border:1px solid var(--line);padding:3px 6px;text-align:left';
const grey = (t) => `<div style="font-size:12px;color:var(--ink-3)">${t}</div>`;
const n2 = (v) => (v === '' || v == null || !Number(v)) ? '' : String(Math.round(Number(v) * 100) / 100);
const table = (heads, rows) => `<div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:12px;margin-top:6px">
  <thead><tr>${heads.map(h => `<th style="${TH}">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(r => `<tr>${r.map(c => `<td style="${TH}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const MON = (m) => m === 'total' ? `<b>${AL('Total', 'Вкупно')}</b>`
  : AL(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1],
       ['Јан', 'Фев', 'Мар', 'Апр', 'Мај', 'Јун', 'Јул', 'Авг', 'Сеп', 'Окт', 'Ное', 'Дек'][m - 1]);
const num = (v) => v ? e(v) : '';

const PLAN_KEYS = ['cp_gantt', 'dp_gantt', 'cp_month', 'dp_month', 'cp_check', 'dp_check', 'cp_year', 'cp_week', 'dp_week', 'cp_map', 'dp_map'];

GF.WWF.planAutoHtml = function (key, calc, week) {
  if (!PLAN_KEYS.includes(key)) return null;
  if (key === 'cp_map' || key === 'dp_map')
    return grey(AL('The room map of the workbook is not drawn in WWF; the gantt and the check below show the same plan.',
                   'Картата на просториите од работната книга не се црта во WWF; гантот и проверката подолу го покажуваат истиот план.'));
  if (key === 'cp_week' || key === 'dp_week') {
    if (!week) return grey('—');
    if (!week.length) return grey(AL('No steps of the plan this week.', 'Нема чекори од планот оваа недела.'));
    return table([AL('Date', 'Датум'), AL('Step', 'Чекор'), AL('Batch', 'Серија'), AL('Room', 'Просторија'), AL('Quantity', 'Количина')],
      week.map(w => [e(w.e ? `${w.d} – ${w.e}` : w.d), eb(w.s), e(w.b), eb(w.r), eb(w.p)]));
  }
  const p = calc && calc.plan;
  if (!p) return grey('—');
  if (key === 'cp_gantt' || key === 'dp_gantt') {
    const g = p.gantt || { weeks: [], rows: [] };
    if (!g.rows.length) return grey('—');
    const cell = 'border:1px solid var(--line);padding:2px 3px;text-align:center;min-width:22px';
    const head = `<th style="${TH}">${AL('Room', 'Просторија')}</th>` + g.weeks.map(w => `<th style="${cell}">${e(w)}</th>`).join('');
    const body = g.rows.map(r => `<tr><td style="${TH};white-space:nowrap">${eb(r.room)}</td>${r.cells.map(c =>
      `<td style="${cell}${String(c).startsWith('!') ? ';color:#E5484D;font-weight:700' : ''}">${e(c)}</td>`).join('')}</tr>`).join('');
    const legend = key === 'cp_gantt'
      ? AL('К cloning · В vegetation · Ц flowering · Б harvest · Ч cleaning · ! over capacity or overlap', 'К клонирање · В вегетација · Ц цветање · Б берба · Ч чистење · ! над капацитетот или преклопување')
      : AL('Д drying · З curing · Т trimming · П packaging · ! over capacity', 'Д сушење · З завршно сушење · Т кастрење · П пакување · ! над капацитетот');
    return `<div style="overflow-x:auto"><table style="border-collapse:collapse;font-size:11.5px;margin-top:6px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${grey(legend)}`;
  }
  if (key === 'cp_month') {
    if (!(p.month || []).length) return grey('—');
    return table([AL('Month', 'Месец'), AL('Batches cloned', 'Серии за клонирање'), AL('Clones to cut', 'Клонови за сечење'),
                  AL('Moves into flowering', 'Влез во цветање'), AL('Harvests', 'Берби'), AL('Plants harvested', 'Растенија за берба'), AL('Expected dry (kg)', 'Очекувано суво (kg)')],
      p.month.map(m => [MON(m.m), num(m.cloned), num(m.clones), num(m.flower), num(m.harvests), num(m.plants), e(n2(m.dry_kg))]));
  }
  if (key === 'dp_month') {
    if (!(p.month || []).length) return grey('—');
    return table([AL('Month', 'Месец'), AL('Harvests received', 'Берби примени'), AL('Plants to dry', 'Растенија за сушење'),
                  AL('Expected dry (kg)', 'Очекувано суво (kg)'), AL('Batches packed', 'Серии спакувани'), AL('Handed to the warehouse (kg)', 'Предадено во магацин (kg)')],
      p.month.map(m => [MON(m.m), num(m.harvests), num(m.plants), e(n2(m.dry_kg)), num(m.packed), e(n2(m.handed_kg))]));
  }
  if (key === 'cp_check' || key === 'dp_check') {
    if (!(p.check || []).length)
      return `<div style="font-size:12.5px;color:var(--primary);margin-top:6px">${AL('✔ No capacity exceeded, no overlaps and no missed steps.', '✔ Нема пречекорен капацитет, преклопувања или пропуштени чекори.')}</div>`;
    return table([AL('When', 'Кога'), AL('Room or batch', 'Просторија / серија'), AL('What to do', 'Што да се направи')],
      p.check.map(c => [e(c.when), eb(c.what), eb(c.todo)]));
  }
  if (key === 'cp_year') {
    if (!(p.year || []).length) return grey('—');
    return table([AL('Indicator', 'Показател'), AL('Value', 'Вредност')],
      p.year.map(r => [eb(r.a), e(typeof r.v === 'number' ? n2(r.v) || '0' : r.v)]));
  }
  return grey('—');
};

const FILLS = {
  rooms: () => '⤓ ' + AL('Add the rooms from the premises layout', 'Додај ги просториите од распоредот на објектот'),
  drooms: () => '⤓ ' + AL('Add the rooms from the premises layout', 'Додај ги просториите од распоредот на објектот'),
  cplan: () => '📅 ' + AL('Build the annual plan', 'Направи го годишниот план'),
  dimport: () => '⬇ ' + AL('Load the harvests from the Cultivation plan', 'Вчитај ги бербите од планот на Одгледување'),
  dplan: () => '📅 ' + AL('Build the plan', 'Направи го планот'),
  cweek: () => '➕ ' + AL('Add this week\'s steps as tasks', 'Додај ги чекорите од оваа недела како задачи'),
  dweek: () => '➕ ' + AL('Add this week\'s steps as tasks', 'Додај ги чекорите од оваа недела како задачи'),
};
const WEEKLY = ['cweek', 'dweek'];

GF.WWF.planFillButton = function (fill) {
  if (!FILLS[fill]) return '';
  const primary = fill === 'cplan' || fill === 'dplan';
  return `<button class="btn btn-sm${primary ? ' btn-primary' : ''}" style="margin-top:6px" onclick="GF.WWF.planFill('${fill}')">${FILLS[fill]()}</button>`;
};

GF.WWF.planFill = async function (fill) {
  if (!FILLS[fill]) return;
  if ((fill === 'cplan' || fill === 'dplan') && !confirm(AL(
    'The planned batches are calculated again; batches under way, harvested, cancelled or changed by hand stay as they are. Continue?',
    'Планираните серии се пресметуваат одново; сериите во тек, собраните, откажаните и рачно изменетите остануваат. Да продолжам?'))) return;
  const st = GF.WWF._reg;
  try {
    const r = WEEKLY.includes(fill)
      ? await GF.API._req('POST', `/registers/${st.dept}/${st.week}/fill/week-steps`)
      : await GF.API._req('POST', `/registers/${st.dept}/${st.year}/fill/${fill}`);
    if (r.miss && r.miss.length) {
      GF.toast(AL('Data missing for the plan: ', 'Недостасуваат податоци за планот: ') + r.miss.map(bi).join('; '), 'error');
      return;
    }
    let msg;
    if (WEEKLY.includes(fill)) {
      msg = (r.created || r.updated || r.left)
        ? [r.created ? AL(`${r.created} tasks from the plan`, `${r.created} задачи од планот`) : '',
           r.updated ? AL(`${r.updated} brought in line with the plan`, `${r.updated} усогласени со планот`) : '',
           r.left ? AL(`⚠ ${r.left} started tasks have another date than the plan`, `⚠ ${r.left} започнати задачи имаат друг датум од планот`) : '']
            .filter(Boolean).join(' · ')
        : AL('No new steps for this week', 'Нема нови чекори за оваа недела');
    } else if (fill === 'rooms' || fill === 'drooms') {
      msg = r.rows ? AL(`${r.rows} rooms from the layout — enter the capacity`, `${r.rows} простории од распоредот — внесете го капацитетот`)
                   : AL('The rooms are already entered', 'Просториите веќе се внесени');
    } else if (fill === 'dimport') {
      msg = AL(`${r.loaded} harvests loaded from Cultivation`, `${r.loaded} берби вчитани од Одгледување`)
        + (r.redone ? AL(` · ${r.redone} planned batches brought in line`, ` · ${r.redone} планирани серии усогласени`) : '')
        + (r.dropped ? AL(` · ${r.dropped} planned batches removed`, ` · ${r.dropped} планирани серии отстранети`) : '')
        + ((r.open || []).length || (r.twins || []).length || r.cant ? AL(' · ⚠ see the Check', ' · ⚠ види Проверка') : '');
    } else {
      msg = AL(`${r.added} planned batches · ${r.kept} kept`, `${r.added} планирани серии · ${r.kept} задржани`)
        + (r.fixed ? AL(` (${r.fixed} changed by hand)`, ` (${r.fixed} рачно изменети)`) : '');
    }
    GF.toast(msg, 'success');
    GF.WWF.regLoad();
  } catch (err) { GF.toast(err.message, 'error'); }
};
})();
