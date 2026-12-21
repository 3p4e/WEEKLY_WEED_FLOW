# The GrowFlow design systems

Decided by the owner on 2026-12-19, after a review of all 45 screens as they
render (`docs/IMPROVEMENT-PLAN-2026-12.md`, stage 4). The designs are on the
canvas https://claude.ai/artifact/QjM5rV9xKjF6E4fRASjSdn: an overview board,
then for each system the home screen, the weekly report and the components,
in light and dark and with a second accent.

Owner decisions, in order:
- a fresh look, light by default; the retired themes, the mascot and the
  decorative effects off the work screens; try a deep green accent;
- scratch the first pass (commit a40633c) and design one consolidated system;
- three named systems with a style direction each; the fonts of the Mass Weed
  design in one of them, and the Mass Effect look kept;
- "proceed with all proposals": Almanac is the default.

## 1. Three systems, one structure

| System | Style direction | Type | Best for | Theme ids |
|---|---|---|---|---|
| **Almanac** (default) | Warm editorial: paper tones, serif titles and figures, soft rounded surfaces | Literata + Inter | offices, managers, QA and QP review | `almanac`, `almanac-dark` |
| **Mass Weed** | Command HUD: deep navy, cyan edges, chamfered panels, condensed capitals | Saira Condensed, Titillium Web, Orbitron (the current fonts) | control rooms, wall screens, night shifts | `mass-weed`, `mass-weed-light` |
| **Greenhouse** | Tactile floor: large rounded targets, strong contrast, geometric type | Manrope + Unbounded figures | tablets and phones in the grow rooms | `greenhouse`, `greenhouse-dark` |

Accents (three per system; only the action colour changes):

| System | 1 (default) | 2 | 3 |
|---|---|---|---|
| Almanac | Evergreen `#0B5D50` | Harbor `#1D4E89` | Clay `#9A4A1F` |
| Mass Weed | Alliance `#5EC8F0` | Spectre `#3FE0A0` | Citadel `#F0C05E` |
| Greenhouse | Leaf `#256B29` | Sky `#1F5FA8` | Sun `#8A5200` |

(The dark modes use lighter versions of the same accents; values in
`web/gf/system.css`.)

What never changes between systems: layout, navigation, the component set,
44 px controls, the type scale, the 4 px spacing grid, and what green, amber
and red mean. A system sets typefaces, corner shape, surface treatment, letter
case for headings and buttons, and its accents.

## 2. Rules in every system

1. **Colour is a verdict.** Green is done, amber is missing, red is late or
   failed. The accent marks the next action. A scheme cannot change a verdict;
   a test enforces it.
2. **One filled action per screen** — the next step.
3. **Yours or the system's.** A box is a field a person fills; a value the
   system supplies is plain text.
4. **What needs you comes first, with its action.** The home screen leads with
   tiles (count, what it is, one action), then the week's report as numbered
   steps.
5. **Readable.** Body, quiet text, the action button and the three verdicts
   meet WCAG AA (4.5:1) in every theme and accent; a test enforces it.

## 3. How it is built

`web/gf/system.css`, loaded last, for Almanac and Greenhouse:

1. **Primitives** — each theme sets only `--k-*`: colour, type, shape, density.
2. **Accents** — `<html data-accent="2|3">` overrides the action primitives
   only. None set means accent 1.
3. **Mapping** — one shared block maps the tokens the application already uses
   (`--ink`, `--surface`, `--primary`, `--mw-*` …) onto the primitives, so the
   screens and their inline styles follow without being rewritten.
4. **Shared rules** — one set of rules for the rail, top bar, buttons, fields,
   cards, tables, badges, toasts and overlays, plus the new home tiles
   (`.gf-tile`), report steps (`.gf-steps`) and the registers' section bar
   (`.gf-secbar`). None of them names a single theme.

Mass Weed is `web/gf/mass-weed.css`, unchanged; its accents are its existing
hue schemes (`data-skin`). The tiles, steps and section bar are shared
markup, so they appear in Mass Weed too, styled by its own tokens.

Choosing: the palette button in the top bar opens "Look": the three systems
with one line on what each is for, Light / Dark, and the three accents
(`GF.pickSystem`, `GF.pickMode`, `GF.pickAccent` in `core.js`; stored as
`gf_theme` and `gf_accent`). The boot script in `index.html` applies both
before first paint. Once per browser (`gf_sys`) a saved look moves to Almanac
of the same brightness; any look chosen afterwards is kept.

The 29 retired themes' stylesheet (`skins.css`) is no longer shipped.

## 4. What is applied, and what is not yet

Applied to every screen through the shared rules: colours, type, controls,
cards, tables and badges.

Redesigned by hand:
- **Home (My Day):** the four count boxes are replaced by "needs you" tiles
  (late, blocked, waiting for your signature, due today, waiting for your
  acknowledgement), each with its action; the report is four numbered steps
  with "Your turn" on the person's step.
- **Registers:** a section bar at the top with a state dot per section
  (filled, empty, or red with the number of open issues), which jumps to the
  section; the fields a person fills are white boxes.

Not yet built from the design:
- The rail as designed (five destinations with icons, the department's areas
  below); it keeps its current grouping in the new look.
- The registers' one-section-at-a-time view and the "before you sign" panel.
- The week progress ring and "this week so far" on the home screen.
- The other ~40 screens, screen by screen: they take colours, type and
  controls from the shared rules but keep their own inline layout.
- Department and chart colours per system; the sign-in screen (it keeps the
  Mass Weed stage).
- The phone top bar still overflows to the right (as before).

## 5. Checks

- `tests/frontend/design-systems.test.js`: every theme and accent sets the same
  primitives; 16 text/background pairs meet 4.5:1 in all four themes × three
  accents; an accent changes the action only; the shared rules name no theme
  and contain no capitals; the app, boot script and picker agree, Almanac is the
  default, Mass Weed stays, `skins.css` is gone.
- `tests/frontend/mass-weed-skins.test.js`: the picker offers the three systems
  and three accents; Mass Weed's second accent is the Spectre hue.
- `tests/frontend/myday-view.test.js`: tiles and numbered steps.
- `web/e2e/tests/blaze.spec.js`: in Almanac there is no mascot, text is
  sentence case and the assistant opens from the top bar; the mascot's own
  test runs on Mass Weed.
- `web/e2e/tests/workbook-journey.spec.js`: the home tile and steps, and the
  section bar jumping to a section.
- Looked at in a real browser on the running app: Almanac light and dark,
  Mass Weed, Greenhouse light and dark, on My Day and the registers, at desktop
  width, and Almanac at phone width.

## 2026-12-19 — the owner's correction: a design system is every visible part

The owner said: "By design system, I'm imagining everything starting from the looks, how the buttons are shaped and looked, shaded and designed, to the eyebrows shape, looks and form, to every single look thingy."

What is built so far is not that. Today the three systems share one set of component rules and differ only in colours, fonts and corner radius. From here on, each system gets its own **component anatomy**. That means its own shape, shading, border, state and motion for every part listed below. The old `mass-weed.css` is not reused for any of it.

| Part | Almanac (paper ledger) | Mass Weed (fresh, Mass Effect: ship console) | Greenhouse (soft, rounded, friendly) |
|---|---|---|---|
| Primary button | Solid ink fill, 6px corners, 1px inset top highlight, no shadow; pressed shifts 1px down | Chamfered corners (clip-path), cyan edge line plus inner glow, uppercase tracked label, a scan sweep on hover; pressed fills solid | Pill, soft vertical gradient, 0 2px 0 darker "lip" shadow; pressed flattens the lip |
| Secondary button | Hairline outline, paper fill | Transparent fill, a 1px cyan bracket on the left and right ends only | Tinted fill, no border |
| Eyebrow (label above a heading) | Small caps serif, rule line after it | Orbitron 10px, a cyan tick block in front, `// SECTION` style, tracked | Rounded tinted chip with a dot |
| Heading | Literata, sentence case | Saira Condensed uppercase, thin underline that fades out to the right | Unbounded, tight, sentence case |
| Card / panel | Paper, 1px rule, a folded-corner hint top right | Dark glass, chamfer at top-left and bottom-right, corner brackets, faint scanline texture | 16px radius, soft drop shadow, no border |
| Input | Underline only, ledger-style | Bracketed field, monospace caret colour, glow on focus | Filled rounded field, thick focus ring |
| Chip / badge | Stamped outline (looks like an ink stamp) | Hex-cut tag with a status LED dot | Soft pill |
| Tabs / segmented | Underlined tabs like book dividers | Angled tabs (parallelogram), active one lit | Sliding pill indicator |
| Table | Ruled ledger lines, alternating paper tint | HUD grid, row highlight bar on hover | Rows as rounded cards on phone |
| Rail item | Text with a margin rule, active item has an ink bar | Icon + uppercase label, active has a lit chevron and glow | Pill highlight behind the icon |
| Progress / steps | Thin ink line with dots | Segmented bar (blocks fill up), percent in Orbitron | Thick rounded bar |
| Focus ring | 2px ink outline | Cyan double ring | Soft 3px halo |
| Motion | None besides fades | Short sweeps and flickers, off under reduced motion | Gentle spring on press |

Order of work:

1. A **component sheet board** for each system on the design canvas. It shows every part above, in every state (rest, hover, pressed, focus, disabled), light and dark. The owner approves it before the code goes in.
2. Build it in `system.css`: Mass Weed first, as fresh themes `massweed-dark` and `massweed-light`.
3. Then the rail, then the QC screens, then the remaining gaps.

### Built 2026-12-19: the parts, shapes and motion (`web/gf/anatomy.css`, `web/gf/motion.js`)

- **Mass Weed was rebuilt from scratch** as the themes `massweed-dark` and `massweed-light`. It shares no code or rules with the old `mass-weed.css`, whose rules no longer match any theme. Saved `mass-weed` and `mass-weed-light` choices move to the new themes. The accents are Normandy cyan, Citadel gold and Thessia violet, and they are switched with `data-accent` like the other two systems. The mascot is gone from all three systems.
- **Each system draws every part its own way:** buttons, eyebrows, headings, panels, fields, chips, tabs, tables, rail, steps, the registers section bar, modals and notices.
- **Motion:**
  - **Almanac:** pages settle in; modals turn like a page from the spine.
  - **Mass Weed:** small cards tilt in 3D toward the pointer, with a light that follows it; big numbers float in front of the panel; modals and notices warp in; a star field shifts with the pointer (parallax); status lights blink.
  - **Greenhouse:** springy, squashy buttons; cushions that lift on hover; background bubbles that drift slowly; leaf-shaped steps that breathe; sheets that rise from below.
- **Rules for motion:** only transform and opacity are animated. Hover effects need a real pointer. Views stagger in only when you switch to them, not on a refresh. With reduced motion turned on, nothing moves.
- **Checks:**
  - Frontend tests: 837 pass, including WCAG AA contrast for all six themes and their accents.
  - Real-browser e2e tests: 21 pass, plus 2 skipped. One of the skips is the mascot test, now marked skip with the reason.
  - Screenshots of My Day and the registers in all five themes looked right.
- **Skills:** a search for new designer skills to add found nothing. I used the motion rules of the design-engineering skill that was already installed.

### Built 2026-12-19: the rail and the QC screens

- **Rail.** Five places now show first in every module: My Day, My work (with a red "N late" count), Registers, Sign-off and Inbox. Below them sit the module's own areas under its name, drawn in each system's style: a double rule and small capitals in Almanac, a `// QUALITY CONTROL` line in Mass Weed, a tinted pill in Greenhouse. Code: `GF.NAV_PRIMARY` and `GF.keyVisibleNow` in `modules.js`, and the My work item in `render.js`. The tests now expect this order.
- **QC screens:**
  - **Giant graphic:** the huge shape on every QC form was the calendar icon of the date-picker button. An old rule (`.ana-panel svg`) stretched every picture in those panels to full width; it now applies to charts only.
  - **Wording:** the QC screens no longer use task wording. They now say "Create", "Nothing recorded yet." and "Search…", in English and Macedonian.
  - **Styling:** QC panel titles and the other card types (analytics, floor, team, executive) now follow each system's style.
- **Checks:**
  - Frontend tests: 837 pass.
  - Real-browser e2e tests: all pass (the QC rail test was updated for the new order).
  - Screenshots of QC certificates, samples, OOS and specifications looked right in all three systems.

### Built 2026-12-19: sign-in and the phone top bar

- **Sign-in:**
  - **Theme:** the sign-in now uses the person's own design system. Before, it showed a random dark skin.
  - **Card:** the old "Mass Weed · Secure Access" terminal (boot log, "Operator ID", "Passphrase", "Authenticate") is replaced by one plain card: "Sign in", "Username", "Password". The first sign-in asks the person to "Choose your password". Field ids and the sign-in wiring are unchanged.
  - **Per-system look:** Almanac is a title-page card with a double rule and an offset shadow. Mass Weed is a cut-corner glass terminal that warps in. Greenhouse is a cushion card that springs up, with a jelly button.
- **Phone top bar:** below 880px it now scrolls sideways instead of cutting controls off; the labels next to the New task and Voice icons drop off. No control was removed, because I could not confirm that language, module and look are reachable elsewhere on a phone.
- **Checks:**
  - Frontend tests: 837 pass.
  - Real-browser e2e tests: the full run had one failure, the forced password change test looking for the old heading. It was updated, and the sign-in tests now pass (3 of 3). I did not re-run the full suite after that fix.

### Built 2026-12-19: home progress, registers one section at a time, rail labels

- **Home: "This week so far" bar.** It shows the share of the weekly report's steps that are done, above the steps. Mass Weed draws slanted glowing blocks with an Orbitron percentage; Almanac draws a thin ink bar; Greenhouse draws rounded pills.
- **Registers: "One section at a time".** A toggle at the end of the section bar shows a single section, and the bar's buttons switch between sections. The choice is remembered in the browser (`gf_reg_one`). With it off, the buttons scroll to the section as before.
- **Rail group labels** now render in each system's own style. The old hairline rule in `app.css` and the shared rules had been overriding them.
- **Checks:**
  - Frontend tests: 837 pass.
  - Real-browser e2e tests: 21 pass, 2 skipped on purpose.
- **Still open:**
  - a "before you sign" summary on the sign-off screen (the test data has nothing waiting for a signature, so it is not drawn yet);
  - chart and department colours per system;
  - a style pass over the remaining module screens (floor, audit, analytics).

### Built 2026-12-19: department and chart colours, sign-off box, module check

- **Department colours per system.** About 33 views read a department's colour directly. That fixed neon set was drawn for the old dark screens and is faint on paper. Each of the six themes now has its own department palette (`GF.DEPT_PALETTES` in `core.js`). The palette is applied on every theme change and once when the app loads; each department's original colour is kept in `.color0`. A test (`dept-palettes.test.js`) checks that every colour is readable on its system's surface (3:1, the WCAG level for graphics).
- **Chart series, grid and axis colours** come from each system's tokens.
- **Sign-off box.** The sign-off screen already showed a "Before submitting, check" list. The box that holds it is now drawn per system:
  - Almanac: an offset-shadow card with the signing statement in italic serif.
  - Mass Weed: a cut-corner panel with an amber edge that warps in.
  - Greenhouse: a soft amber sheet that springs up.
- **Module check.** Screenshots of audit, analytics, dashboard and board looked right in Almanac, Mass Weed and Greenhouse. The floor screens were not checked, because the test user (QC) has no floor access.
- **Checks:**
  - Frontend tests: 838 pass.
  - Real-browser e2e tests: see the commit for this change.

### Checked 2026-12-19: the floor screens with data (cultivation manager)

The floor screens were seeded with three rooms, two cultivars, three batches, a dried harvest lot and three irrigation feeds, then checked as a cultivation manager in all three systems. Cultivation, Harvest and Irrigation looked right. Two bugs turned up:

- **Facility room list showed only one room.** `views.css` positions `.fac-room` absolutely for the floor-plan map, and the room list reuses that class, so every card was stacked on the same spot. The old Mass Weed styles had hidden this. Fix: `.fac-map > .fac-room { position: relative }` in `app.css`. The floor-plan map (`.fac-stage`) is not affected.
- **Irrigation readings could show float noise** such as 6.1000000000000005. They now display rounded to two decimals.

Frontend tests pass.

### Checked 2026-12-19: the floor-plan map

The packaged ground-floor register (191 rooms, `POST /facility/layout/import`) was loaded and the Facility → Floor plan tab checked in all three systems. The map lays out all rooms, and the zone legend, search and zoom work.

The map's ground used to be a fixed near-black in every system. The room boxes and labels are drawn for a dark ground, so it stays dark, but each system now frames and tints it its own way:
- Almanac: ink green with an offset paper shadow.
- Mass Weed: navy with a faint grid, cut corners and glow.
- Greenhouse: forest green with large rounded corners.

### Checked 2026-12-19: every remaining screen (as COO)

26 more screens were screenshotted in all three systems:
- the task views: timeline, calendar, team, coordination, approvals, weekly report, inbox, AI intake, import, department home, search;
- every QC screen: eCOA intake, laboratories, water/stability, specifications, product catalogue, genealogy, custody, register;
- biosecurity: decontamination, destruction;
- audit readiness, decisions, workload, the executive overview and the executive report.

All of them render in each system's style, with nothing unstyled or broken, except the department home. Its "Due this week" (and other queue) task cards were narrow, grey and cramped, because the full-width task row was squeezed into 230px columns. They now use 320px columns and each system's own card style.

### Checked 2026-12-19: screens with real data (demo mode)

The built-in demo (`POST /demo/start`, the same path a visitor takes) fills the QC screens (specifications, samples, certificates, out-of-spec investigations, water tests, custody, sampling requests), plus tasks, rooms and batches. Sixteen screens were screenshotted with that data in all three systems:
- QC: certificates, specifications, samples, OOS & CAPA, water/stability, custody, register, genealogy;
- inbox, board, timeline, approvals;
- cultivation, facility, analytics, dashboard.

Two kinds of part had been styled only in the retired `mass-weed.css`, so they appeared bare in the new systems:
- **QC record tables (`.qcp-table`):** no cell padding, so values ran together, for example "PP-COA-2026-9001SP-042ICOA".
- **Small range and filter tabs (`.ntf-tab`)**, such as Analytics' 4 / 8 / 12 weeks.

Both now have a base style and each system's own look.

### Checked 2026-12-19: inbox, genealogy, decontamination and destruction with data

Seed, through the real API:
- **Inbox:** two tasks assigned to the test user, each with a comment, giving four notifications.
- **Genealogy:** a batch family tree from cultivation through harvest and processing to packaging, plus a blend.
- **Decontamination:** one cycle two steps in, and one at the swab gate with its bleach reading and a swab sent to the lab.
- **Destruction:** two waste manifests, one sealed with two lines and a draft.

All four screens render correctly with data in all three systems. One bug turned up: in Mass Weed the selected tab (for example "Inbox (4)") was dark text on a dark ground, because the Mass Weed tab rule hid the selected colour. Fixed.

### Review and fixes 2026-12-20

A full review of the three systems in a real browser (six themes, three accents, five screens, phone width, keyboard focus, text contrast, reduced motion) found these problems. All are fixed.

**Serious**
- **Greenhouse main buttons were unreadable.** They took the page's body text colour, not the text-on-action colour: 2.5:1 on light, 1.4:1 on dark. The unit test had checked the colour pair on paper, not the drawn button. Fixed, and the lighter gradient stop and the hover fill were adjusted so white text keeps at least 4.5:1 at both.
- **Mass Weed showed no keyboard focus ring.** The cut corners (`clip-path` and a mask) clip an outside outline. The ring is now drawn inside the shape in two tones, so it reads on any fill.
- **The search box showed no focus in any system.** Each system now draws its own focus on `.search:focus-within`.
- **Two background animations broke the rule "transform and opacity only".** Mass Weed's star field moved a background position and repainted constantly. Greenhouse's bubbles morphed their shape under a blur. The star field is now one tiled layer moved with a transform, and pointer parallax uses the separate `translate` property. The bubbles move with a transform only.

**Smaller**
- **Fixed colours outside the palettes.** Plant-phase colours (Cultivation, Facility), priority tags, avatar initials and empty-state text had fixed neon values. Phase colours follow the system (`GF.PHASE_PALETTES`, ≥4.5:1). Priority tags use each system's tested soft/foreground pairs. Avatar initials pick white or near-black by contrast. Empty-state text uses the readable grey.
- **Phone top bar.** It needed about 350px of sideways scrolling. Today, Language, Assistant, Module, Look and Settings now sit behind one "more" button (`#hdr-more`), and the bar fits at 390px in all six themes.
- **Mass Weed light.** The inactive language toggle is now readable.

**New regression tests** (`web/e2e/tests/design-systems.spec.js`), which measure what is drawn:
- main-button text contrast on all 18 theme and accent combinations, including hover;
- keyboard focus on buttons (including the filled ones) and the search box in every system;
- the phone top bar fits and the "more" menu opens the look picker;
- with reduced motion on, nothing moves.

Unit tests were added for the phase palettes and the avatar text colour. Counts: 840 frontend tests, 25 browser tests.

**Not changed (a design decision):** the three systems still share one page layout. They differ in colour, type, shape, part design and motion. The options and who decides are in the review reply of 2026-12-20.

## Page layouts (2026-12-20)

The owner approved all three layouts from the proposal ("build all three, start with Greenhouse").
**The look brings its layout:** whoever picks a system gets its arrangement, with no separate setting.
`web/gf/layouts.js` sets `<html data-layout>` and builds three small pieces of shell. `web/gf/anatomy.css`
("PAGE LAYOUTS") decides where, and whether, each piece shows.

| System | `data-layout` | Desk | Tablet / phone |
|---|---|---|---|
| Greenhouse | `floor` | The five places as big pills under the header (out of the side menu). Home opens with **Do this next**: the most urgent open task of today and a big Mark done button. | A bottom tab bar under 1100px: icons with labels, at least 56px tall. |
| Mass Weed | `bridge` | At 1200px and up, the side menu becomes a 72px icon rail (the label shows on hover or focus). A **live strip** on the right shows tasks past their date, due today, sign-offs waiting, blocked, inbox and the week report. Home has today on the left and the week on the right. | The live strip becomes a row of chips under the header, plus a bottom bar of the five places. |
| Almanac | `page` | A **dateline** above every screen (day · week · module), and on Home a 300px margin holding the week. | Under 760px, the five places become a text footer line, like a book's running foot. |

- **The pieces are copied, not re-made:**
  - `#gf-places` copies the rail's own items, so icons, labels, badges and role gating stay one source.
  - `#gf-tele` reads `/me/week` (already loaded for Home) and the inbox count. It makes no request of its own.
- **Home markup** (`myday-view.js`):
  - The page is wrapped in `.md-grid`, and the week tiles and panel in `.md-margin`.
  - `.md-margin` is `display: contents` unless a layout places it, so it changes nothing elsewhere.
  - The `#md-next` card renders in every system but shows only in `floor`.
- **A fixed bar never covers content:** `.main` gets `padding-bottom: var(--gp-bottom)`, and the demo banner moves above the bar.
- **Tests:**
  - e2e `design-systems.spec.js`, "each system brings its own page layout": 6 themes × 1360/900/390px. It checks:
    - the layout id;
    - no page overflow;
    - five places, the current one marked, each at least 44px tall;
    - the fixed bar does not cover the workspace;
    - the dateline and the live strip show only in their own systems;
    - a tap on a place navigates.
  - Unit `myday-view.test.js` covers the card.

### Checked against the plan, and walked as a user (2026-12-20)

**Built as planned:**
- Greenhouse: the bottom tab bar, the desktop pills and Do this next.
- Mass Weed: the icon rail, the live strip, and the phone chips plus bar.
- Almanac: the dateline, the Home margin, the phone footer line, and (added in this review) the table of contents with dotted leaders.

**Fixed after walking the app:**
- Greenhouse tablet (1025–1100px): it showed the side menu **and** the bottom bar. The menu is now a drawer under 1100px.
- Mass Weed rail:
  - It never narrowed, because the density setting writes `--sidebar-w` inline. The rail now sets its own width (72px).
  - The active item's "›" pushed its icon off.
  - Labels were clipped by the scrolling rail. They now show in a fixed `#gf-railtip`.
- QC Register's icon `list` never existed in `GF.ICONS`, so it drew an empty icon in every system.
- The side menu could not be reached with the keyboard (its items are `<div>`s). `layouts.js` now gives each item `tabindex`, `role="link"` and a name, and Enter or Space opens it.
- Long Macedonian labels ("Потпишување") were cut off in the bottom bars. They now wrap to two lines.
- Greenhouse under 1100px: buttons, chips, tabs and fields in the workspace are at least 44px tall.

**Built after the review (owner: "build the four missing items"):**
- **Mass Weed Home** gains a **Registers** panel and a **Floor** panel:
  - Registers shows this week's rows and the report state, from `/me/week`.
  - Floor shows plants, active rooms and plants in flower, from the facility totals the Floor screen uses.
  - The Floor panel loads once, and only in this layout, for a role that can open the Floor module.
- **Greenhouse: the week as a vine of leaves.** A stem runs through the day strip. Each day is a leaf, alternating up and down, and today is the filled green leaf. The motion is a hover lift, and it is off under reduced motion.
- **Greenhouse: a "More" tab** on touch screens (under 1100px). It opens the side-menu drawer with the module's own areas, and the separate ☰ menu button is gone there. `aria-expanded` follows the drawer.
- **Almanac dateline** names the person's department (`GF.myDeptId()`), in English or Macedonian. It falls back to the module when the person has none.
- The layout e2e test now also covers the "More" tab.

**Not checked:** real tablets, gloves, screen readers.

### Critical review and the P0/P1 fixes (2026-12-20)

The owner asked for a ruthless review, then: "fix the P0 and P1 items then proceed with next steps".

**Decisions changed**
- **Layout is no longer decided by the look alone.** `GF.resolveLayout()` reads a per-device preference: `localStorage gf_layout`, or `?layout=` in the address for kiosks. It is chosen under Look → Layout. The options:

  | Option | What it does |
  |---|---|
  | `auto` (default) | A touch screen up to 1100px wide gets **floor**; otherwise the look's own layout. |
  | `look` | Always the look's own layout. |
  | `floor` / `bridge` / `page` | Pinned on this device, e.g. a shared grow-room tablet. |

  `GF.state.layout` carries the result. Views read that, not a DOM attribute.
- **"Do this next" ranking:**
  - It leads with my tasks past their date, from any week, oldest first, then today's by priority.
  - **Mark done has an Undo**: an 8-second toast that puts the previous status back through the same audited status path.
  - Honest limit: there is no task field saying "needs a register entry" or "needs a signature", so the card cannot yet send the person to that step instead of completing the task.
- **The Mass Weed rail is no longer icon-only.** Its icons repeat (`shield` ×4, `flask` ×3, `leaf` ×3), so it is now 96px wide with a short label under every icon and a rule between groups.
- **The 44px rule** now covers only buttons, chips and tabs, never anything inside a table. The registers are tables, so their rows keep their height. A touch design for register entry (a bottom sheet per row) is still to do.

**Bugs fixed**
- **Mass Weed 1025–1199px:** it showed the side menu and the bottom bar together. The menu is a drawer there.
- **Switching layouts while on Home** did not redraw Home's layout-specific panels. `layouts.js` now re-renders when the layout changes.

**Clean-up**
- **Layout rules moved** from `anatomy.css` to a new `gf/layouts.css`. `anatomy.css` draws the parts of each look; `layouts.css` arranges the page.
- **A tiny event bus**, `GF.on` / `GF.emit` in `core.js`. `setTheme` emits `theme`, and `layouts.js` listens instead of watching `<html>` with a MutationObserver. The roughly 50 `GF.render.all` wrappers stay for now; new shell code should use the bus.
- **`mass-weed.css`: 210 dead rule blocks pruned** (1,653 → 845 lines). They required the retired `mass-weed` / `mass-weed-light` ids, which `GF.healTheme` always turns into `massweed-*`.
  - The file is **not** entirely dead. The `--mw-*` token bridge (`:root:not([data-theme^="mass-weed"])`) and the `.mw-*` component atoms are used by 18 views.
  - Four unit tests that checked the dead blocks were removed, with a note where each was.

**Tests**
- New `web/e2e/tests/layout-journeys.spec.js`, per layout on its own device:
  - Sign-off is one step from Home.
  - An **axe audit** (`@axe-core/playwright` 4.11.0, WCAG 2 A/AA) of the layout's own parts finds no serious or critical issue.
  - On floor: the late task leads, and Mark done then Undo returns it.
  - On bridge: the rail is a keyboard path.
- `design-systems.spec.js` no longer uses fixed sleeps. `settle()` waits for two frames and every finite animation instead. It also covers the Mass Weed tablet menu and the labelled rail.

### Next steps built (2026-12-21)

Owner: "Proceed with whats next".

**"Do this next" opens the screen a task is finished on**
- The task form has a new **"Finished in"** choice in every department: Just mark done, Registers, Sign-off or Weekly report.
- It is stored as `attributes.step`. The existing task API accepts and validates `attributes`, so there is **no backend or database change**.
- When the leading task has a step, the card's main button opens that screen, and Mark done becomes the second button. Only those three steps route.

**The Undo of Mark done, two fixes found by the new journey test**
- **It expired behind a dialog.** Completing a task opens the outcome-note dialog a moment later, and the 8-second Undo used to run out behind it. The countdown now pauses while any dialog is open, and the toast stays hidden until the dialog closes.
- **The toast area blocked taps on dialogs.** The `#toasts` stack sits above dialogs (z-index 700), and its empty area covered the outcome dialog's Skip and Save on a phone. Now only a toast itself takes taps (`pointer-events`), never the stack around it. This applied to every toast in the app.

**Registers on a touch screen**
- In the floor layout under 1100px, every row, table or free-text, has an **Edit** button. It opens the row in a **bottom sheet**: one field per line, labels above, inputs at least 48px tall, 16px text (so phones don't zoom in).
- A new row opens straight in the sheet.
- The sheet renders the same cells and saves through the same `regSaveCell` as the table. That includes system rows' read-only fields and the automatic risk level, so nothing about what is stored changes.
- A locked week has no editor.

**Tests**
- Unit: the sheet's fields, labels and save path; routing for `step` (unknown values do not route).
- e2e (`layout-journeys.spec.js`):
  - A late task with `step: registers` leads the card and opens the registers.
  - Mark done, then Skip the outcome note, then Undo restores the status.
  - On a phone, a register row is edited in the sheet and the value is saved.
- `dept-home.spec.js` now counts the department's own fields apart from "Finished in".

**Still open:** moving the ~50 `GF.render.all` wrappers onto `GF.on` / `GF.emit`; sessions with real floor and QC users.
