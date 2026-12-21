# Session handoff — where things stand (2026-12-21 11:30 UTC)

**Read this section first.** The sections below it are older handoffs, kept because production still runs what they describe. Read `CLAUDE.md` first (access rules, deploy procedure, helpers). Anything here that disagrees with the live system loses: check GitHub and the host before acting on it.

## 2026-12-20 — page layouts for the three systems (on PR #62)

- The owner approved all three layouts ("build all three, start with Greenhouse").
- They are built on the same branch as the review fixes, so **PR #62 now carries both**.
- Details: `docs/DESIGN-SYSTEMS-2026-12.md`, "Page layouts".
  - **Greenhouse:** pills, a bottom tab bar under 1100px, and "Do this next" on Home.
  - **Mass Weed:** an icon rail and a live strip from 1200px; chips and a bottom bar below that.
  - **Almanac:** a dateline, a margin on Home, and a footer line on phones.
- New file: `web/gf/layouts.js`. Service-worker shell is now `wwf-shell-v3.152.0`.
- Checks run locally: frontend unit tests pass; full e2e 26 passed, 2 skipped.
- **A review against the plan, walking the app as a user, fixed six problems.** The list is in the design doc, "Checked against the plan".
- **The four plan items that were missing are now built.** These are the Mass Weed registers and floor panels, the Greenhouse leaf vine and "More" tab, and the department in the Almanac dateline. Everything in the proposal is now built.
- **Critical review and its P0/P1 fixes are done** (design doc, "Critical review and the P0/P1 fixes"):
  - The layout is now a per-device choice: Automatic, Follow the look, or Floor / Bridge / Page, from Look → Layout or `?layout=`.
  - "Do this next" puts late tasks first and has an Undo.
  - The Mass Weed rail is labelled.
  - The Mass Weed tablet no longer shows two menus.
  - The 44px rule no longer touches tables.
  - `layouts.css` is split out of `anatomy.css`.
  - `GF.on` / `GF.emit` event bus added.
  - 210 dead blocks pruned from `mass-weed.css`; computed styles of 12,858 elements matched before and after.
  - New journey and axe e2e tests; no fixed sleeps in the design-systems spec.
- **Still open:**
  - A touch design for register entry.
  - "Do this next" routing to the register or sign-off step (needs a task field the backend does not have).
  - Moving the ~50 `GF.render.all` wrappers onto the bus.
  - Sessions with real floor and QC users.
- **2026-12-21, next steps built:**
  - "Finished in" (`attributes.step`) lets "Do this next" open the registers, sign-off or report.
  - The Undo now survives the outcome dialog.
  - The toast stack no longer blocks taps on dialogs.
  - Register rows are edited in a bottom sheet on touch screens.
  - Details: design doc, "Next steps built".
- PR #62 is **not merged**. Merge only on the owner's ask.

## 2026-12-21 — QC workbook imported into production

- The QC department's complete workbook (73 weeks, annual 2026, operational 2026, plan 2027) was imported as the
  QC manager `qcm_bn`: 627 tasks and 1,555 register rows, checked against the files. Record:
  `docs/QC-WORKBOOK-IMPORT-2026-12-21.md`. The source workbook is dated 21.12 and has no week 51.

## 2026-12-21 — production restored (owner's request)

- **Production is running again** at https://wwf.srv1231216.hstgr.cloud, built from **58dc365** (PR #62's head, not merged).
- It runs on the 2026-11-02 data, and both migration chains were brought to head. The full record is in `docs/DEPLOY-2026-12-21-restore.md`.
- **The "Production is NOT deployed" line in the 2026-12-19 section below is out of date.**
- `backup-offsite` was left stopped on purpose. The host disk is 91 % full.

## 2026-12-19 (night) — PR #60 merged to `main`

**State**
- **PR #60 is merged into `main` (merge commit `1c9a54a`).** All nine of its own CI checks passed on the final commit `17f867a`: backend, frontend, e2e, DocEngine, security scan, images, compose, alembic baselines, deps.
- **The two red checks are production probes, not this code.** "Production liveness" and "Drift check + restore-and-upgrade" fail because production is down; a comment on PR #60 says so.
- **Production is NOT deployed and has no WWF containers.** The owner said not to restore them (2026-12-19). The self-hosted runner `gh-runner-wwf` was gone earlier in the day, and `rsh.py` answered HTTP 404. CI ran again later, so a runner exists somewhere again; check before relying on it.
- **When production comes back, deploy backend and frontend together.** Read the running tags off the host; do not trust the docs for them. The deploy includes:
  - tasks migration **0079** (`register_rows.system_source`, for the linked register sections);
  - the `/me` prefix in `web/nginx.conf`, so the frontend image must be rebuilt with the backend;
  - service-worker shell `wwf-shell-v3.138.0`.

  DocEngine is unchanged by PR #60.
- The backend suite was not run locally in full this session. It passed in CI on `17f867a`.

**What PR #60 delivered** (details in `docs/DESIGN-SYSTEMS-2026-12.md` and `docs/IMPROVEMENT-PLAN-2026-12.md`)
- **Three design systems, each light and dark with three accents, chosen from the palette button:**
  - **Almanac** (default): a printed almanac.
  - **Mass Weed**: rebuilt from scratch as `massweed-dark` / `massweed-light`, a ship's console. The old `mass-weed` / `mass-weed-light` ids heal to the new ones; the old `mass-weed.css` is still loaded but no longer matches any theme.
  - **Greenhouse**: soft and touchable.
- **Every part is drawn per system** in `web/gf/anatomy.css`: buttons, eyebrows, headings, panels, fields, chips, tabs, tables, rail, steps, modals, notices, sign-in and the floor-plan frame. Colours and type are in `web/gf/system.css`. Motion lives in `web/gf/motion.js`: Mass Weed tilts and parallax, views stagger in on view change; everything is off under reduced motion.
- **Rail:**
  - My Day, My work (with a red "N late" count), Registers, Sign-off and Inbox show first in every module (`GF.NAV_PRIMARY`), then the module's own areas under its name.
  - On phones the top bar scrolls sideways instead of cutting controls off.
- **Screens:**
  - **Sign-in:** one plain card in the person's own system. The old "Secure Access / Operator ID / Authenticate" terminal is gone.
  - **Home:** "This week so far" bar.
  - **Registers:** "One section at a time" toggle (`gf_reg_one`).
  - **QC wording:** "Create", "Nothing recorded yet.", "Search…".
  - **Colours:** department colours per system (`GF.DEPT_PALETTES`, contrast-tested); chart tokens per system.
  - **Sign-off:** the signing box is styled per system.
- **Bugs found by checking every screen with data:**
  - **QC forms:** a giant calendar icon covered them (`.ana-panel svg`).
  - **Facility room list:** every room was stacked on one spot (`.fac-map > .fac-room`).
  - **Irrigation readings:** showed float noise.
  - **Department home:** task cards were cramped.
  - **QC tables and range tabs:** had no style outside the old HUD (`.qcp-table`, `.ntf-tab`).
  - **Mass Weed selected tab:** unreadable.
- **Backend, earlier in the PR:**
  - eight linked register sections (`api/linked.py`);
  - `GET /me/week` with the executive block;
  - late reports after Friday 14:00 (`reportscan.py` plus the scheduler);
  - a reopen notification.

**Checks**
- **Frontend unit tests:** 838 pass. New: `design-systems.test.js` (same primitives and WCAG AA on all six themes) and `dept-palettes.test.js`.
- **Playwright e2e:** 21 pass, 2 skipped on purpose (the mascot is gone).
- **Screenshots:** every screen in all three systems, with data: demo mode, a floor seed and an extra seed for inbox, genealogy, decon and waste.

**How to check the look again**
- Start the e2e backend and nginx (see `CLAUDE.md`).
- Log in as any role and set `gf_theme` to `almanac`, `massweed-dark` or `greenhouse`.
- `GF.DEMO.enter()` loads a fully seeded demo org. The demo throttles repeated starts per address; restarting the backend clears it.

**Review and fixes, 2026-12-20** (details in `docs/DESIGN-SYSTEMS-2026-12.md`)
- A full review of the three systems found and fixed:
  - Greenhouse main-button text contrast;
  - the missing keyboard focus ring in Mass Weed;
  - the search box showing no focus;
  - two repaint-heavy background animations;
  - fixed neon colours (phases, priority tags, avatars);
  - an oversized phone top bar.
- `web/e2e/tests/design-systems.spec.js` now measures the drawn result: contrast, focus, phone bar, reduced motion.
- Service-worker shell is now `wwf-shell-v3.138.0`.
- **Open design decision:** the three systems share one page layout. See the design doc.

**Still open (owner's call)**
- Restore production and deploy (see above).
- The scheduled PR #60 check-in has fired and is done; no reminders are pending.

## 2026-12-19 — design systems built (stage 4 of the plan)

- **Read `docs/DESIGN-SYSTEMS-2026-12.md`.** Three systems on one structure:
  Almanac (default), Mass Weed (the existing HUD, kept) and Greenhouse, each
  light and dark with three accents, chosen from the palette button.
  `web/gf/system.css` holds Almanac and Greenhouse; Mass Weed stays in
  `mass-weed.css`. Designs: https://claude.ai/artifact/QjM5rV9xKjF6E4fRASjSdn.
- Home (My Day) and the registers are redesigned; the rail and the other
  screens are not yet. `skins.css` is gone.

## 2026-12-19 — whole-application review, stage 2 started

- **Read `docs/IMPROVEMENT-PLAN-2026-12.md`**: the review of the application as
  one product, the six-stage plan, and the ownership map of stage 2.
- **Owner instruction, 2026-12-19: do not restore the production containers now.**
  Stage 1 of the plan is on hold. Production still has no WWF containers.
- Stage 2 (one source of truth): eight register sections are filled from the
  module that owns the record (`backend/app/api/linked.py`, tasks migration
  **0079**). QP batch certification and Production line clearance are left as
  registers on purpose — no module holds those records. PR #60.
- Stage 3 (the person's day) is started: `GET /me/week` and a "This week" panel
  on My Day; linked register sections refresh when a week is opened. The new
  `/me` prefix is in `web/nginx.conf` — **the frontend image must be rebuilt
  with the backend at the next deploy**, or the panel gets the SPA page.

## What happened on 2026-12-17

The owner asked to bring WWF up to the standard of the department workbooks
(CoA_TRACK `docs/departments/workbook`, built `pp-weekly-dept/2`,
`pp-dept-annual/1`, `pp-exec-directives/1`). The plan, the per-workbook feature
inventory and every decision are in `docs/CONSOLIDATION-WORKBOOKS-2026-12.md` and
`docs/WORKBOOK-FEATURE-INVENTORY-2026-12.md`. Delivered in PR #58, **merged to
`main` as `651949e`** (squash):

| Phase | What WWF does now | Migration |
| --- | --- | --- |
| 1 | Imports workbook files (`POST /workbook/import`) | 0072 |
| 2 | The nine workbook departments (adds `qp`, `procurement`) and the R14 week (Sat→Fri) | 0073 |
| 3 | Department registers: the workbooks' own sections, per department and ISO week | 0074 |
| 4 | Three-step authenticated sign-off (prepared / reviewed / approved); issue numbers (И-n), carry-over | 0075 |
| 5 | Year documents (annual, operational, plan) with the workbook calculations | — |
| 6 | Executive loop: requests → decisions → directives → the department's plan | 0076 |
| 7 | Register assistant: the model proposes row changes, a person ticks, applies, undoes | 0077 |
| — | Cultivation and drying plan calculators, ported from the workbooks and proved equal to them | — |
| — | Plan steps of a week → WWF tasks | — |
| D6 | Role `PC_MGR` (Procurement manager) signs "Procurement Officer"; CEO or COO signs "Finance" | users 0014, tasks 0078 |

Also: the workbooks' Blaze button, docked under the rail (`web/gf/blaze.js`).

## Navigation and the hidden QMS builder (this session, after #58)

- **QMS builder hidden, nothing retired.** The owner decided (17.12.2026) that the QC
  LIMS stays for its department, and that only the Document Engine wizard ("QMS
  Studio" / "Create", `qmsstudio`) is hidden. It is out of every module's key list, so
  the rail, the command palette and search never offer it and a stale view key is
  bounced (`GF.keyVisibleNow` fails closed). The view, the `/qms/studio/*` proxy and
  DocEngine are untouched; bringing it back = add `'qmsstudio'` to the `qc` module's
  `keys` and `groups`, and un-skip the test in `web/e2e/tests/qms-studio.spec.js`.
  The CoQ certificate pipeline in the QC Certificates screen still uses DocEngine.
- **QMS elements live inside the departments** (the workbooks carry them): QA has
  Deviations, CAPA, Change control, Document control, Audits and training; QC
  Deviations and OOS; QP review of deviations, complaints and recalls; Procurement
  supplier qualification; Maintenance calibration; Production cleaning. All are in the
  **Department registers** screen.
- **The rail is declarative.** `GF.MODULES[].groups` in `web/gf/modules.js` says which
  group an item is in and in what order; `GF.layoutNav()` lays the rail out after the
  views have inserted themselves (the old anchor mechanism, `_registerFullPageView`
  `insertBefore`, still places items first). Items no group claims land under "More" and
  a test keeps that empty. New view → add its key to its module's `keys` **and** a group.
- Groups now: *Work* / *Team & approvals* / *Reports & records* / *Add data* /
  *System* (tasks); *Release & certificates* / *Samples & testing* / *Specifications* /
  *Traceability* (Quality Control); *Grow & harvest* / *Premises*; *Biosecurity*;
  *Audit*; *Overview & decisions*. Before: a "QMS STUDIO" label over all eleven QC
  screens, a "FLOOR" label over Audit and Biosecurity, nine unrelated items under
  "Management".
- A person who can open one module (an operator) no longer gets the mandatory module
  picker. The header module button remains the persistent switcher.
- "Registers" is now **Department registers**; the registers button that proposes
  changes is **Propose changes** (the header's own "Assistant" is a different tool).
- Research behind the grouping (SAP, Atlassian, Apple, NN/g guidance: group by task,
  users' vocabulary, titled groups, stable navigation) and two NVIDIA model critiques
  are summarised in `docs/CONSOLIDATION-WORKBOOKS-2026-12.md` §8.

## What is NOT deployed, and what blocks it

- **Production is down** (watchdog 2026-12-17 16:55 UTC: `wwf-db-users`,
  `wwf-db-tasks`, `wwf-docengine`, `wwf-db-backup` not found, `/health/ready` 404).
  This is owner decision 1 (restore the KVM4 database containers). The scheduled
  "Production liveness" check is red on every branch until then; it is not a test of
  any branch.
- Nothing in #58 or after is deployed. Last known production: tasks **0069**, users
  **0012** (see the September section). The code is at tasks **0078** and users
  **0014**. Deploy per `CLAUDE.md` ("Deploying without Actions"), service by service:
  **backend and frontend change; DocEngine is unchanged by this work.** Snapshot both
  DBs, migrate both chains **before** swapping images, read the running tags off the
  host first.
- After a deploy the owner still has to: give the Procurement manager's account the role
  "Procurement Manager" and the department Procurement; bind the AI function
  `register_assist` to a Letta agent (Settings → AI) or the "Propose changes" button
  only says it is not set up.

## Git facts that will bite

- The repo's **default branch is still `claude/weekly-read-flow-setup-yft7if`**, not
  `main`; PRs target `main`. Do not force-push that branch. After a squash merge, bring
  `main` into it (`git merge origin/main`) instead of resetting it.
- Open PRs #53, #55, #57 are other people's branches: do not push to them.
- GitHub from this environment: `gh api` REST only (no GraphQL, no `gh pr`); PR
  operations that need GraphQL are under `gh api repos/{o}/{r}/pulls/{n}/ccr/...`.

## How to test (all of this was run on 2026-12-17)

- Frontend: `cd tests/frontend && npm test` (826).
- Backend: Postgres 16 is reaped when idle (`sudo pg_ctlcluster 16 main start`). Use the
  DB pairs `wwf_{users,tasks}_test_{a,b}` for parallel runs; migrate as `postgres`.
  A test DB with no `alembic_version` must be `alembic stamp`ed first.
- Browser: `cd web/e2e && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx
  playwright test --trace off` (needs `backend/.venv` → the venv and nginx installed).
  `tests/workbook-journey.spec.js` drives the workbook features end to end.
- **Every role, every screen:** `node web/e2e/audit-roles.cjs` (start the backend and
  nginx first, see `web/e2e/README.md`). It signs in as all 15 roles, opens every
  module and every rail item, and records rail layout, console errors, failed requests
  and empty or broken screens in `OUT/audit.json` plus screenshots. Last run: 15
  roles, 498 screens, no empty screen, no uncaught error, no raw error text.
  Known noise: `404 GET /reports/documents` is the designed "nothing compiled yet"
  state; the two `ERR_FAILED` at login are the harness aborting Google Fonts.
- Schema files: regenerate `backend/schema.{tasks,users}.sql` from a fresh alembic
  build (see CLAUDE.md), verify with a 0-line diff against a schema-loaded DB.

## Delegation to NVIDIA NIM (CLAUDE.md ruling) — what to expect

`python3 ops/agent/nim.py`. Used for test drafts, ports, UI drafts and second-opinion
reviews; every draft needed review. Error classes seen: Python half-to-even rounding
instead of JavaScript `Math.round`, numbers written as `10.0`, missing imports, wrong
loader APIs in tests, DOM nodes where HTML was asked for, mixed Latin/Cyrillic in
Macedonian, review findings that ignore forced RLS or a deliberate design. What worked:
**differential testing** — the workbook's own JavaScript and the Python port run on the
same scenarios (`backend/tests/test_plan_ports.py`, fixtures in `tests/fixtures/plans`).

## Open items

1. Owner decision 1: restore production, then deploy (above).
2. **Overlap to decide:** the QC LIMS has its own OOS & CAPA, custody and certificate
   records, and the workbooks' QA and QC registers carry CAPA, Deviations and OOS rows
   as well. Two records of the same thing; which is authoritative is the owner's call.
3. The workbooks' SVG room maps are not drawn (gantt and check show the same plan).
4. Staff lines (Warehouse Keeper, Fertigation Technician) are signed by their managers.
5. The test-account provisioning script covers the original seven departments only.
6. Reconsider the default branch (`main`).
7. "Open Brain": no such tool is connected to the agent session; see
   `docs/CAPTURE-2026-12-17.md` for a paste-ready capture.

---

# Earlier handoff (2026-09-27)


Written so a new agent session can pick up without the long-running session's
history. Read `CLAUDE.md` first (access rules, deploy procedure, helpers), then
this. Anything here that disagrees with the live system loses: check GitHub and
the host before acting on it.

## What happened on 2026-09-27

1. The owner asked for a consolidated inventory and a whole-application review.
   Delivered as `docs/REVIEW-2026-09-27.md` + `docs/review-2026-09-27/` (seven
   area reports; 20 high / 54 medium / 63 low findings, 8 unbuilt owner
   requests, 19 agent-made decisions).
2. The owner then said: *"Rectify all findings and fix all bugs, and then run a
   review again."* Six parallel workstreams (product catalogue, QC, cultivation,
   backend core, frontend, DocEngine + infrastructure) fixed the findings in
   isolated worktrees; their branches were cherry-picked onto
   `claude/weekly-read-flow-setup-yft7if` in ~45 commits, with the
   cross-workstream wiring done on top.
3. The second review re-read everything after those fixes (seven area
   reports in `docs/review-2026-09-27b/`: 7 high / 32 medium / 55 low), and a
   second fix round of four workstreams closed them. Both are summarised in
   `docs/REVIEW-2026-09-27b.md`; its §4 lists what stays open and why, and
   its §6 the test results on the final head.
4. Every decision a workstream made on its own is listed in
   `docs/DECISIONS-2026-09.md` §2b, one line each, for the owner's yes or
   correction. Nothing there is hidden in a commit message only.

## Pull requests

| PR | Branch / head | State | What it needs |
| --- | --- | --- | --- |
| **#52** | `claude/weekly-read-flow-setup-yft7if` | Carries the whole September work plus the review fixes. Check the head's CI before trusting it: the single runner takes ~30 min per run and a push cancels the previous run. | **Owner merges it**, then deploys per the rollout below. |
| #55 | `claude/audit-fixes-2026-09` @ `e18acd2` | 8/9 green | Only *Security scan* fails: `weasyprint==69.0` inherited from `main`; #52 bumps it. After #52 merges: **Update branch**. |
| #53 | `claude/sync-potency-spec-service` @ `63474db` | 8/9 green — **and stale**: the branch holds builder `2026.09.16-27`, production runs `-28` (the owner's two-per-page PDF export of 2026-09-16 exists only in the deployed image). | Same single failure, same fix; before merging, copy `web/index.html` off the running container into the branch (the owner, or an agent they authorise — agents must not push to it otherwise). |

Agents must not push to the #53/#55 branches; one explanatory comment is
already on each. The repo's **default branch is still
`claude/weekly-read-flow-setup-yft7if`**, not `main` — the owner's call.

## Production (KVM4, `srv1231216.hstgr.cloud`, new VM since 2026-09-19)

Running, last checked 2026-09-27 07:33 UTC — **unchanged by today's work;
nothing was deployed**:

- WWF: backend + scheduler `weekly_weed_flow-backend:v92`, frontend
  `wwf-growflow:v133`, docengine `growflow-docengine:v26`, `wwf-capture-mcp:v2`,
  Postgres 17 `wwf-db-tasks` / `wwf-db-users`, `wwf-db-backup` (daily pair at
  ~20:03 UTC), `wwf-watchdog` (`result=OK` every 5 min).
- Alembic in production: tasks **0069**, users **0012**. The branch is now at
  tasks **0071** and users **0013** (see rollout).
- Also on the host: RAGflow, Letta, `potency-spec-service`, `gh-runner-wwf`
  (the only CI runner, registered `kvm4-wwf`), `kvm4-runner`.
- Read the running tags off the host before planning a deploy
  (`docker inspect -f '{{.Config.Image}}' <container>`), per CLAUDE.md.

## Rollout of the review fixes (owner-driven; the agent can do the deploy)

All three services change together this time — the DocEngine org scoping is
fail-closed, so backend and docengine must ship in the same window:

1. Snapshot both DBs (deploy.yml sequence). Migrate tasks `0070`
   (cultivation integrity: mother line key) and `0071` (QC review fixes:
   CoQ purpose/timepoint, signatures on CoQs, eight retired id sequences),
   users `0013` (drops the two unused profiles write policies).
2. DocEngine: run `docengine/sql/docengine_role.sql` on `wwf_tasks`, point
   `DOCENGINE_DATABASE_URL` at the new role, recreate `docengine` (procedure in
   `docs/DEPLOY.md`); backfill `org_id` on existing `docengine.documents` /
   `jobs` rows with the real org uuid (never the demo org's) — unscoped rows are
   invisible until then.
3. Host compose: add `docengine_out:/docengine-out:ro` to `db-backup` and
   recreate it; the repo's `docker-compose.yml` now carries the `docengine`
   service and the `ai-net` network the host already has.
4. Set `CAPTURE_IMPORT_USER` explicitly in the production env (the code no
   longer falls back to a named account; empty switches the token path off).
4a. Fix-round-2 host changes, each detailed in `docs/DEPLOY.md`: set
   `TRAEFIK_HOST` (or `TRAEFIK_CIDRS`) for the frontend so nginx trusts
   `X-Forwarded-For` from Traefik alone; create the internal `capture`
   network and attach the backend and capture-mcp to it (the connector
   leaves `internal`); decide A-12 and set `PASSWORD_POLICY_OVERRIDE=true`
   if the trial password policy must survive the deploy (the floor is 12
   otherwise); run the duplicate query for the DocEngine registry identity
   index before the docengine swap (the service still boots with
   duplicates, but `/health` reports `registry_identity_unique: false`).
5. Build backend / frontend / docengine from the merge commit, swap one service
   at a time, smoke `/health/ready`.
6. Product catalogue, in this order (owner 2026-09-18: the fitted tolerances
   are the specification; the flat ±10 % pages are retired): run
   `POST /qc/products/import` (dry run, then real) **only for the strain
   renames it carries — do not approve those v.03 products**; then load the
   fitted specifications with `POST /qc/products/import-fitted` from the
   running Potency Spec Service's `GET /api/specs?status=finished` export
   (the owner supplies the document code/version they are issued under); then
   approve each strain's fitted set in one sitting, as a different QC person
   or the QP than the author. Approving a fitted product supersedes the
   strain's v.03 rows; the code refuses to approve an older version once a
   newer one exists.
7. Facility register: re-import the layout (`POST /facility/layout/import`) so
   the 34 rooms now carrying the owner's cleanliness grades get them (the import
   never overwrites a grade QA already set).

## Agent access (see CLAUDE.md "Agent helpers")

- `python3 ops/agent/rsh.py '<cmd>'` works (RUNNER_TOKEN fixed 2026-09-27 02:20).
- `python3 ops/agent/gh_api.py GET|POST … /repos/3p4e/WEEKLY_WEED_FLOW/…` works
  — tested live at 07:50 UTC (runner listing → HTTP 200) after the DI-03
  rewrite: it is now an allow-list (any GET under the repo; POST for rerun,
  rerun-failed-jobs, workflow dispatch and issue comments), and the token
  travels to the host as a 0600 file, never in command text.
- Both must be run as standalone commands from the repo root so the owner's
  allow rules match; the rules are written by the cloud environment's setup
  script, which only runs when a *new* session starts.
- Two different things share the name `KVM4_RUNNER_TOKEN`. The **cloud
  environment variable** of that name (Claude environment settings) is read by
  nothing — the helpers read `RUNNER_TOKEN` — and holds the stale pre-migration
  value; the owner may delete *that one*. The **GitHub Actions secret**
  `KVM4_RUNNER_TOKEN` is required by `deploy.yml` and
  `migration-rehearsal.yml` and must hold the current runner token; do not
  delete it.

## Open decisions and actions for the owner

Security (do not act on these yourself):
- **Offsite backups are not running.** `wwf-backup-offsite` was never
  recreated on the new VM; only the on-host daily dumps exist. The watchdog
  now reports it (WARN while the container is absent).
- The temporary relaxations the owner scoped himself (password floor, the
  renamed accounts, the `admin` password "for a short while", the trial
  `qc_mgr` account) are listed in `docs/DECISIONS-2026-09.md` §3 with what
  reverts them; nothing in this note repeats them.
- Rotate: the OpenUI key and `HF_TOKEN` (visible in a chat screenshot),
  `GITHUB_PAT_WWF` (read through a Google Doc; the original `1.APIs.md`
  probably still holds it), the Google Drive OAuth token + rclone crypt
  password (procedure in `docs/BACKUP.md`), the two older PATs noted in
  CLAUDE.md.
- Unknown who or what stopped production on 2026-09-19 23:37 UTC.
- The CI runner still lives on the production host with the docker socket
  (review DI-02). `ops/README.md` sets out the two remedies (separate runner
  VM, or required approval for PR runs); the deploy workflow now refuses a
  commit whose workflow files differ from the default branch's, which limits
  but does not remove the exposure.

Product decisions — all in `docs/DECISIONS-2026-09.md`:
- §2: the 19 earlier agent-made decisions, several now corrected by the fixes.
- §2b: the decisions the six fix workstreams made (out-of-grade rule as built,
  version-level supersession, ceiling on fitted windows, backward phase moves,
  cuttings from 01, PHI on the cut date, unit matching without conversion,
  role-of-record signatures, session split hours, …). Each needs a yes or a
  correction; each is one line.
- Still unanswered from earlier: room `E34` and the "FDF 3" premise on the
  plan; the four disputed strain spellings (Jelly Donutz/Donuts, Wedding
  Crasher/Crusher, Graps & Crème/Grapes And Cream, Sleepy Joe/Joy) — the code
  treats each pair as one strain until the owner picks.
- The "six CoQs" of 2026-09-18 are answered: the owner (19:14) says they are
  the six certificates the agent reported missing, and the certificates exist.
  What is open is on the agent's side — which six were listed, and where in
  the workbook (v35+) the owner's "everything" is. Locate them and close.

Answered and applied today (do not re-ask): cleanliness grades per area type
(2026-09-06 list, in `facility_layout.json`), "Pure Michigen" / "Clemosa A Bud"
as canonical spellings, and an out-of-window CoQ is **not** blocked from
issuance — it regrades, notifies Cultivation and Production, carries a visible
"OOS pending" flag until the formal OOS on the batch disposition exists, and
the document prints the regrade and the OOS state (the owner's "NO for now" of
2026-09-06; fix round 2 corrected an approval gate one workstream had built).

The owner has asked six times since 2026-09-06 to **merge to `main` and
deploy**. That is the standing instruction this branch is working towards
(task #33); every rollout step above serves it.

## Local development notes learned today

- The e2e suite runs locally: `nginx` installed via apt, `backend/.venv` is a
  symlink to `/tmp/wwf-venv`, Chromium at `/opt/pw-browsers/chromium`
  (`PLAYWRIGHT_CHROMIUM_PATH`), `npm ci` in `web/e2e`. It uses
  `wwf_users_test` / `wwf_tasks_test`, which must be at alembic head.
- The local `postgres` role has the password `postgres` over TCP (set for
  alembic runs as the table owner, like CI); the test DBs are owned by
  `postgres`, so migrations run as it, not as `app_admin`.
- Four extra DB pairs `wwf_{users,tasks}_test_{a,b,c,d}` exist for parallel
  runs; their alembic state is whatever the last workstream left.

## Work not started or not finished

- **Task #33** — after #52 merges, deploy per the rollout above.
- **Task #18** — CoQ workbook sync: designed in
  `docs/ECOA-MASTER-SYNC-DESIGN-2026-09.md`, not built (owner's workbook is at
  v35).
- **DocEngine canvas** — design settled in
  `docs/DOCENGINE-CANVAS-DESIGN-2026-09.md`; the provenance and
  `reviewed_by` columns it needs now exist (DI-14); the UI is not built.
- **Range builder in the app** — the server side now exists (`POST
  /qc/products/ladder`, `import-fitted`, the conformance rule); the in-app
  builder UI and the solver are not built (`docs/RANGE-BUILDER-INTEGRATION-2026-09.md`).
- Findings deliberately left open are listed in `docs/REVIEW-2026-09-27b.md`
  §"Not fixed" (single-certificate CoQ render kept for the UI; DI-06 §6A audit
  not run on direct builds; QC-31 acid/neutral heuristic; the CI runner host).
- Nightly "Drift check + restore-and-upgrade" runs ~08:36 UTC.
