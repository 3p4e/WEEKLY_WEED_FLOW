/* ══════════════════════════════════════════════════════════════════════
   Blaze — the flame button of the department workbooks, in GrowFlow.

   Ported from the workbooks (CoA_TRACK docs/departments/workbook/src/
   intake_chat.js + agent.js + style.css): the fire character, its pictures
   and the looping fire-spirit animation (web/assets/blaze/), always alive
   (sway, breathing, glow), livelier while the AI works — then it "eats
   documents" (the frames change) — and still when the system asks for less
   motion.

   In WWF:
   • its standard place is the left column, just below the menu items, in
     the empty fill of the rail (#blaze-dock in index.html);
   • a tap opens the GrowFlow assistant (GF.assistant) — the AI stays on the
     server, no browser-held keys, unlike the workbook's own chat;
   • files dropped on it are taken in: a department-workbook export
     (pp-weekly-dept/2, pp-dept-annual/1) goes to /workbook/import, a capture
     JSON ({"tasks": […]}) to /capture/import;
   • like the workbook's, it can be moved: drag it (mouse or finger) and it
     floats where it is dropped, remembered on this device; dragged back onto
     the left rail — or Shift + Home — it returns to its place there; Shift +
     arrow keys move it. A short tap always opens the assistant.
   ════════════════════════════════════════════════════════════════════ */
(function () {
const POSKEY = 'wwf:blaze-pos';
const ASSET = 'assets/blaze/';
const IDLE = 'idle_think', WORK = ['eat_pdf', 'eat_xlsx', 'think_blue', 'eat_pptx_mail'];
const still = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
// Safari cannot play a WebM with an alpha channel; the pictures stay there.
const noAlphaVideo = () => /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent || '');
const lbl = () => AL('Blaze — chat with the AI assistant (drop a workbook file on me)',
                     'Блејз — разговор со AI асистентот (фрлете датотека од работната книга врз мене)');

GF.blaze = GF.blaze || {};
let busy = 0;

// While any assistant AI call runs, the page is marked "ai-working".
GF.blaze.working = (on) => {
  busy = Math.max(0, busy + (on ? 1 : -1));
  document.documentElement.classList.toggle('ai-working', busy > 0);
};
function wrapAssistant() {
  const a = GF.assistant;
  if (!a || a.__blazeWrapped || typeof a.complete !== 'function') return;
  const orig = a.complete.bind(a);
  a.complete = async function (...args) {
    GF.blaze.working(true);
    try { return await orig(...args); } finally { GF.blaze.working(false); }
  };
  a.__blazeWrapped = true;
}

function readPos() {
  try { const p = JSON.parse(localStorage.getItem(POSKEY) || 'null'); return p && isFinite(p.x) && isFinite(p.y) ? p : null; }
  catch (e) { return null; }
}
function savePos(p) { try { p ? localStorage.setItem(POSKEY, JSON.stringify(p)) : localStorage.removeItem(POSKEY); } catch (e) { /* private mode */ } }

function place(fab, p) {
  if (!p) {                                     // docked in the rail
    fab.classList.remove('floating');
    fab.style.left = fab.style.top = '';
    const dock = GF.$('blaze-dock');
    if (dock && fab.parentNode !== dock) dock.appendChild(fab);
    return;
  }
  const S = 68, x = Math.max(8, Math.min(window.innerWidth - S - 8, p.x)), y = Math.max(8, Math.min(window.innerHeight - S - 8, p.y));
  if (fab.parentNode !== document.body) document.body.appendChild(fab);
  fab.classList.add('floating');
  fab.style.left = x + 'px'; fab.style.top = y + 'px';
  return { x, y };
}
GF.blaze.dock = () => { const fab = GF.$('blaze-fab'); if (!fab) return; savePos(null); place(fab, null); };

async function takeFiles(files) {
  const list = [...(files || [])];
  if (!list.length) return;
  for (const f of list) {
    if (!/\.json$/i.test(f.name) && f.type !== 'application/json') {
      GF.toast(AL(`Blaze takes workbook and capture JSON files — “${f.name}” is not one.`,
                  `Блејз прима JSON датотеки од работните книги и capture — „${f.name}“ не е таква.`), 'warn');
      continue;
    }
    let payload;
    try { payload = JSON.parse(await f.text()); }
    catch (e) { GF.toast(AL(`“${f.name}” is not valid JSON`, `„${f.name}“ не е валиден JSON`), 'error'); continue; }
    GF.blaze.working(true);
    try {
      if (payload && typeof payload.format === 'string' && /^pp-(weekly-dept|dept-annual)\//.test(payload.format)) {
        const r = await GF.API._req('POST', '/workbook/import', payload);
        const t = r.tasks || {}, g = r.registers || {};
        GF.toast(AL(`${r.department} ${r.period}: ${t.created || 0} new, ${t.updated || 0} updated tasks` + (g.rows != null ? `, ${g.rows} register rows` : ''),
                    `${r.department} ${r.period}: ${t.created || 0} нови, ${t.updated || 0} ажурирани задачи` + (g.rows != null ? `, ${g.rows} редови во регистри` : '')), 'success');
      } else if (payload && Array.isArray(payload.tasks)) {
        const r = await GF.API._req('POST', '/capture/import', payload);
        GF.toast(AL(`Capture: ${r.created} new, ${r.updated} updated`, `Capture: ${r.created} нови, ${r.updated} ажурирани`), 'success');
      } else {
        GF.toast(AL(`“${f.name}” is neither a workbook export nor a capture file`, `„${f.name}“ не е ниту извоз од работна книга ниту capture датотека`), 'warn');
        continue;
      }
      if (GF.WWF && GF.WWF.loadAndRender) GF.WWF.loadAndRender();
    } catch (e) {
      GF.toast(AL('Import failed: ', 'Увозот не успеа: ') + e.message, 'error');
    } finally {
      GF.blaze.working(false);
    }
  }
}
GF.blaze.takeFiles = takeFiles;

function build() {
  const dock = GF.$('blaze-dock');
  if (!dock || GF.$('blaze-fab')) return;
  wrapAssistant();
  const fab = document.createElement('button');
  fab.id = 'blaze-fab'; fab.type = 'button'; fab.className = 'blaze-fab';
  fab.setAttribute('aria-label', lbl()); fab.title = lbl();
  fab.innerHTML = `<img alt="" aria-hidden="true" draggable="false" src="${ASSET}${IDLE}.webp">`;
  const img = fab.firstChild;
  dock.appendChild(fab);

  // the living flame: the loop plays in the button; the picture stays underneath where video cannot play
  if (!still() && !noAlphaVideo()) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
    ['muted', 'playsinline'].forEach(x => v.setAttribute(x, ''));
    v.setAttribute('aria-hidden', 'true');
    v.src = ASSET + 'fire_spirit.webm';
    v.addEventListener('playing', () => fab.classList.add('vid'));
    v.addEventListener('error', () => { fab.classList.remove('vid'); v.remove(); });
    fab.appendChild(v);
    fab.addEventListener('mouseenter', () => { v.playbackRate = 1.6; });
    fab.addEventListener('mouseleave', () => { v.playbackRate = 1; });
    const pl = v.play && v.play(); if (pl && pl.catch) pl.catch(() => {});
  }

  // while the AI works Blaze eats documents: the frames change about once a second
  let tick = 0, was = false;
  const gateUp = () => { const g = document.getElementById('wwf-login');
    return !!(g && g.isConnected && getComputedStyle(g).display !== 'none' && g.getBoundingClientRect().height > 0); };
  setInterval(() => {
    fab.hidden = gateUp();                       // only inside the app, never over the sign-in card
    const work = document.documentElement.classList.contains('ai-working');
    if (work && !still()) { img.src = ASSET + WORK[tick++ % WORK.length] + '.webp'; was = true; }
    else if (was) { img.src = ASSET + IDLE + '.webp'; was = false; }
  }, 950);

  // drag to float; a short tap opens the assistant
  let down = null, moved = false;
  fab.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = fab.getBoundingClientRect();
    down = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
    moved = false;
  });
  // Move and release are followed on the window, not the button: the first
  // move takes the button out of the rail into <body>, and moving a node in
  // the DOM drops any pointer capture it held.
  window.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    if (!moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) return;
    if (!moved) { moved = true; fab.classList.add('moving'); }
    place(fab, { x: e.clientX - down.dx, y: e.clientY - down.dy });
  });
  const up = (e) => {
    if (!down || (e && e.pointerId !== down.id)) return;
    if (moved) {
      fab.classList.remove('moving');
      // dropped back onto the left rail: it goes home to its dock
      const side = GF.$('sidebar'), sr = side && side.getBoundingClientRect();
      if (sr && sr.width > 0 && e && e.clientX >= sr.left && e.clientX <= sr.right && e.clientY >= sr.top && e.clientY <= sr.bottom) {
        GF.blaze.dock();
      } else {
        const r = fab.getBoundingClientRect();
        savePos({ x: r.left, y: r.top });
      }
    }
    down = null;
  };
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  fab.addEventListener('click', (e) => {
    if (moved) { moved = false; e.preventDefault(); return; }
    if (GF.assistant && GF.assistant.open) GF.assistant.open();
  });
  fab.addEventListener('keydown', (e) => {
    if (!e.shiftKey) return;
    const step = 24, r = fab.getBoundingClientRect();
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.key === 'Home') { e.preventDefault(); GF.blaze.dock(); return; }
    if (!d) return;
    e.preventDefault();
    savePos(place(fab, { x: r.left + d[0], y: r.top + d[1] }));
  });

  // files dropped on the flame
  ['dragenter', 'dragover'].forEach(t => fab.addEventListener(t, (e) => { e.preventDefault(); fab.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => fab.addEventListener(t, (e) => { e.preventDefault(); fab.classList.remove('over'); }));
  fab.addEventListener('drop', (e) => { const dt = e.dataTransfer; if (dt && dt.files && dt.files.length) takeFiles(dt.files); });

  place(fab, readPos());
  window.addEventListener('resize', () => { const p = readPos(); if (p) place(fab, p); });
}

GF.blaze.mount = build;
if (GF.render && GF.render.header && !GF.render.__blazeHeader) {
  const _header = GF.render.header.bind(GF.render);
  GF.render.header = function () { _header(); GF.blaze.relabel(); };
  GF.render.__blazeHeader = true;
}
// The language toggle re-renders the rail; keep the label in the reader's language.
GF.blaze.relabel = () => { const f = GF.$('blaze-fab'); if (f) { f.setAttribute('aria-label', lbl()); f.title = lbl(); } };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
