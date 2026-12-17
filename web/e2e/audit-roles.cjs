/* Role-by-role walkthrough of the whole app, as a person would use it.

   For every role: sign in through the real splash/login card, then for every
   module the role can open, click every item of the left rail and record
     - the rail itself (group labels and items, in order),
     - console errors, uncaught page errors and failed (>= 400) API calls
       raised by each click,
     - screens that came up empty or show raw errors ("undefined",
       "[object Object]", "Failed to", a stack).
   Output: one JSON file (OUT/audit.json) and a screenshot per role/module/view.

   Not a CI spec: it is an exploratory sweep (web/e2e/README.md). Run with the
   local backend and nginx up (see README):  node audit-roles.cjs
   ROLES=QC_MGR,USER limits the roles; OUT=… sets the output folder. */
const { chromium } = require('@playwright/test');
const { seedOrg, login } = require('./seed');
const fs = require('fs');
const path = require('path');

const BASE = 'http://127.0.0.1:8091';
const OUT = process.env.OUT || '/tmp/claude-0/-home-user-WEEKLY-WEED-FLOW/ba41908f-0965-5884-8137-0cd2d2eb925a/scratchpad/audit';
const EXE = process.env.PLAYWRIGHT_CHROMIUM_PATH || '/opt/pw-browsers/chromium';
const PW = 'AuditPassword123456';
const ALL_ROLES = ['ADMIN', 'OWNER', 'CEO', 'COO', 'QA_MGR', 'QC_MGR', 'QP', 'PR_MGR', 'WH_MGR', 'SE_MGR',
  'CU_MGR', 'IR_MGR', 'MU_MGR', 'PC_MGR', 'USER'];
// the department each scoped manager belongs to
const HOME = { QA_MGR: 'quality_assurance', QC_MGR: 'qc', PR_MGR: 'production', WH_MGR: 'logistics', SE_MGR: 'security',
  CU_MGR: 'cultivation', IR_MGR: 'irrigation', MU_MGR: 'tooling', PC_MGR: 'procurement', USER: 'cultivation' };

async function api(method, p, body, token) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: r.status, json, text };
}

const BAD_TEXT = /\bundefined\b|\[object Object\]|NaN\b|Failed to (fetch|load)|TypeError|ReferenceError|Traceback|Internal Server Error/;

(async () => {
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
  const roles = (process.env.ROLES ? process.env.ROLES.split(',') : ALL_ROLES);
  const creds = seedOrg();
  const adm = await api('POST', '/auth/login', { email: creds.username, password: creds.password });
  const token = adm.json.access_token;
  const sync = await api('POST', '/workbook/departments/sync', null, token);
  const sync2 = await api('POST', '/registers/sections/sync', null, token);
  const depts = {};
  for (const d of (await api('GET', '/workbook/departments', null, token)).json || []) depts[d.code] = d.department_id;
  const deptList = (await api('GET', '/departments', null, token)).json || [];
  for (const d of deptList) depts[d.code] = depts[d.code] || d.id;

  const browser = await chromium.launch({ executablePath: EXE });
  const report = { setup: { workbook_sync: sync.status, registers_sync: sync2.status, departments: Object.keys(depts) }, roles: {} };

  for (const role of roles) {
    const R = report.roles[role] = { modules: {}, problems: [] };
    let username = creds.username, password = creds.password;
    if (role !== 'ADMIN') {
      const u = await api('POST', '/auth/users', { username: `aud_${role.toLowerCase()}_${Date.now() % 100000}`, full_name: `Audit ${role}`, role,
        department_id: HOME[role] ? depts[HOME[role]] || null : null }, token);
      if (u.status !== 201) { R.problems.push({ where: 'create user', status: u.status, text: u.text.slice(0, 200) }); continue; }
      username = u.json.user.username;
      const l1 = await api('POST', '/auth/login', { email: username, password: u.json.otp });
      await api('POST', '/auth/change-password', { new_password: PW }, l1.json.access_token);
      password = PW;
    }

    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1360, height: 860 } });
    const page = await ctx.newPage();
    let sink = { console: [], page: [], http: [] };
    page.on('console', (m) => { if (m.type() === 'error') sink.console.push(m.text().slice(0, 240)); });
    page.on('requestfailed', (r) => { const u = r.url(); if (!/fonts\.(googleapis|gstatic)/.test(u)) sink.http.push(`FAILED ${r.request ? r.method() : ''} ${u.replace(BASE, '').slice(0, 120)} ${(r.failure() || {}).errorText || ''}`); });
    page.on('pageerror', (e) => sink.page.push(String(e).slice(0, 240)));
    page.on('response', (r) => { const s = r.status(); const u = r.url(); if (s >= 400 && u.startsWith(BASE) && !/favicon|fonts\./.test(u)) sink.http.push(`${s} ${r.request().method()} ${u.replace(BASE, '')}`); });
    const flush = () => { const x = sink; sink = { console: [], page: [], http: [] }; return x; };

    try {
      // login but keep the module picker so its content can be recorded
      const { revealLoginCard } = require('./seed');
      await revealLoginCard(page);
      await page.locator('#wwf-u').fill(username);
      await page.locator('#wwf-p').fill(password);
      await page.getByRole('button', { name: 'Authenticate' }).click();
      await page.locator('#wwf-login').waitFor({ state: 'hidden', timeout: 20000 });
      await page.waitForTimeout(1500);
      R.picker = await page.evaluate(() => {
        const m = document.querySelector('#gf-module-modal.overlay.open');
        return m ? Array.from(m.querySelectorAll('[onclick*="pickModule"]')).map((e) => e.innerText.replace(/\s+/g, ' ').trim()) : null;
      });
      R.accessible = await page.evaluate(() => window.GF.accessibleModules().map((m) => m.id));
      await page.evaluate(() => window.GF.pickModule && window.GF.pickModule('tasks')).catch(() => {});
      await page.waitForTimeout(500);
      R.login_problems = flush();

      for (const mod of R.accessible) {
        const M = R.modules[mod] = { rail: [], views: {} };
        await page.evaluate((m) => window.GF.setModule(m), mod);
        await page.waitForTimeout(900);
        flush();
        const readRail = () => page.evaluate(() => Array.from(document.querySelectorAll('#nav > *')).filter((e) => e.offsetParent !== null || e.classList.contains('nav-item'))
          .map((e) => e.classList.contains('nav-group') ? { group: e.innerText.trim() } : e.dataset.nav && e.classList.contains('nav-item')
            ? { key: e.dataset.nav, label: e.innerText.replace(/\s+/g, ' ').trim() } : null).filter(Boolean));
        M.rail = await readRail();
        for (const it of M.rail.filter((x) => x.key)) {
          const sel = `#nav .nav-item[data-nav="${it.key}"]`;
          const rec = M.views[it.key] = { label: it.label };
          try {
            await page.locator(sel).first().click({ timeout: 4000 });
            await page.waitForTimeout(1100);
            const info = await page.evaluate(() => {
              const p = document.getElementById('panels');
              return { view: window.GF.state.view, module: window.GF.state.module, text: p ? p.innerText.replace(/\s+/g, ' ').trim() : '', h: p ? p.scrollHeight : 0 };
            });
            const sunk = flush();
            rec.view = info.view; rec.chars = info.text.length; rec.head = info.text.slice(0, 120);
            rec.console = sunk.console; rec.page = sunk.page; rec.http = sunk.http;
            if (info.view !== it.key) rec.problem = `opened '${info.view}' instead`;
            else if (info.text.length < 15) rec.problem = 'empty screen';
            else if (BAD_TEXT.test(info.text)) rec.problem = 'raw error text: ' + (info.text.match(BAD_TEXT) || [''])[0];
            if (sunk.page.length) rec.problem = (rec.problem ? rec.problem + '; ' : '') + 'uncaught: ' + sunk.page[0];
            const shot = `${role}-${mod}-${it.key}.png`;
            if (!fs.existsSync(path.join(OUT, 'shots', `ADMIN-${mod}-${it.key}.png`)) || role === 'ADMIN') await page.screenshot({ path: path.join(OUT, 'shots', shot) });
          } catch (e) { rec.problem = 'click failed: ' + String(e).split('\n')[0].slice(0, 160); flush(); }
        }
      }
    } catch (e) { R.problems.push({ where: 'role run', text: String(e).split('\n')[0].slice(0, 300) }); }
    await ctx.close();
    console.log(`${role}: ${Object.keys(R.modules).length} modules, ${Object.values(R.modules).reduce((a, m) => a + Object.keys(m.views).length, 0)} views, ${R.problems.length} setup problems`);
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(report, null, 1));
  console.log('written', path.join(OUT, 'audit.json'));
})().catch((e) => { console.error(e); process.exit(1); });
