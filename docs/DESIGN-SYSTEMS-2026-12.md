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
