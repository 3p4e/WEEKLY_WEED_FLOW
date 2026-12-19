# The design systems of GrowFlow

Decided by the owner on 2026-12-19, after a review of all 45 screens as they
render (`docs/IMPROVEMENT-PLAN-2026-12.md`, stage 4): a fresh look, light by
default, the old themes, the mascot and the decorative effects off the work
screens, a deep green accent on trial — and three distinct design systems to
choose from. The proposal boards are at
https://claude.ai/artifact/QjM5rV9xKjF6E4fRASjSdn.

This supersedes the "exclusive Mass Weed" directive of 2026-07-31 as the
default. Mass Weed is not deleted: it stays selectable as "Previous look".

## 1. What was wrong

| Finding (measured 2026-12-19) | Consequence |
|---|---|
| Three generations of CSS side by side (`app.css`, `mass-weed.css`, `views.css`) and 1,587 inline styles in the screens | every screen looks slightly different |
| 13 text sizes; three page-title styles; three container shapes | no hierarchy a person can learn |
| Capitals with wide letter spacing on buttons and table headers | slow to read, breaks in Macedonian |
| Screens that never styled their inputs (QC Certificates) | browser-default white boxes on a dark page |
| Glow, scan lines, clipped corners, an animated mascot in the rail | decoration competing with records |
| Empty screens showing rows of zeros | nothing says what belongs there |

One correction to the first review: it counted "29 colour themes". Those were
retired on 2026-07-31; only their stylesheet (`skins.css`, 486 colour values)
was still shipped. It is removed now.

## 2. The three systems

Each exists in a light and a dark mode. They share one structure and differ
only in their primitives, so a screen built for one works in all.

| | Ledger (default) | Greenhouse | Console |
|---|---|---|---|
| For | desks; reading and signing records | tablets on the floor, gloves, bright light | QC and planning desks, wall screens |
| Character | calm, neutral, ink on paper | warm, rounded, friendly | dense, squared, tabular |
| Ground | cool grey `#F5F6F7` | warm stone `#F3F1EA` | near black `#0F1216` (dark first) |
| Action colour | deep green `#0B5D50` | leaf green `#2F6B2A` | amber `#F2B33D` |
| Type | Inter 14 | Nunito Sans 15, Rubik headings | IBM Plex Sans 13, Plex Mono numbers |
| Corners | 8 px | 14 px, pill badges | 3 px |
| Control height | 40 px | 44 px | 34 px |
| Theme ids | `ds-ledger`, `ds-ledger-dark` | `ds-greenhouse`, `ds-greenhouse-dark` | `ds-console`, `ds-console-light` |

All three fonts carry Macedonian Cyrillic.

## 3. Rules that hold in every system

1. **Colour means something.** Green is done, amber is missing, red is late or
   failed. Everything else is ink on a surface. The word always carries the
   meaning; colour only supports it.
2. **Sentence case.** No capitals with letter spacing anywhere.
3. **One filled button per screen** — the next thing to do. Everything else is
   outlined or quiet.
4. **One card.** One container shape, one border, one radius per system.
5. **Fields look like fields.** What a person fills is a box on the surface;
   what the system supplies is plain text.
6. **Readable.** Body text, quiet text, the action button and the three
   meanings meet WCAG AA (4.5:1) in all six themes; a test enforces it.
7. **No decoration on work screens.** No glow, scan lines, clipped corners or
   mascot. Motion respects "reduce motion".

## 4. How it is built

`web/gf/ds.css`, loaded last:

1. **Primitives** — each theme sets only `--k-*`: colour, type, shape, density
   (49 values).
2. **Mapping** — one shared block maps the tokens the application already uses
   (`--ink`, `--surface`, `--primary`, `--mw-*` …) onto the primitives. This is
   why the 1,587 inline styles and the Mass Weed components follow without
   being rewritten.
3. **Shared rules** — one set of rules for the rail, the top bar, buttons,
   fields, cards, tables, badges, the home panel and the registers. None of
   them names a single system.

A fourth system is one block of primitives and two rows in `GF.THEMES`.

The theme is `<html data-theme>`, as before (`GF.setTheme`, `gf_theme` in the
browser). The boot script in `index.html` applies it before first paint. Once
per browser (`gf_ds`) a saved Mass Weed look moves to Ledger of the same
brightness; choosing any look afterwards, Mass Weed included, is kept.

The picker (palette button in the top bar) lists the three systems with one
line on what each is for, then "Previous look".

## 5. What is applied, and what is not yet

Applied to every screen through the shared rules: page, rail, top bar,
buttons, fields, cards, tables, badges, toasts, overlays, headings.

Looked at and adjusted by hand: the **shell**, the **home** screens (My Day and
the "This week" panel) and the **registers**.

Not yet looked at screen by screen: the other ~40 screens. They take the new
colours, type and controls from the shared rules, but each still carries its
own inline layout, and some will need work — wide tables, dense forms, and the
charts, whose series colours were tuned for the dark Mass Weed surface.

Known gaps:
- The sign-in screen keeps the Mass Weed stage. It is a separate design.
- On a phone the top bar overflows to the right (language switch cut off). This
  was so before; the new look does not fix it yet.
- The home screen still shows its four count cards with zeros; the proposal
  replaces them with "needs you" cards.
- Department colours (the dots and task edges) are the Mass Weed palette and
  were tuned for a dark surface.
- The proposal's reorganised rail (five destinations) is not built; the rail
  keeps its 2026-12-17 grouping in the new look.

## 6. Checks

- `tests/frontend/design-systems.test.js`: every theme sets the same
  primitives; 16 text/background pairs meet 4.5:1 in each of the six themes;
  the shared rules name no single system and contain no capitals; the app, the
  boot script and the picker agree, and Ledger is the default.
- `web/e2e/tests/blaze.spec.js`: in the default look there is no mascot, text is
  sentence case, and the assistant opens from the top bar; the mascot's own
  test runs on the Mass Weed look. That test also caught that a look chosen in
  a fresh browser was being moved to Ledger on the next load; fixed.
- Looked at in a real browser on the running app: Ledger (light and dark),
  Greenhouse and Console, on My Day and the registers, at desktop width, and
  Ledger at phone width.

## 7. Next

1. The home screen as proposed: "needs you" cards in place of the zero counts.
2. The registers as proposed: one section at a time as tabs, a "before you
   sign" checklist.
3. The rail as proposed: five destinations, the department's own areas below.
4. Screen-by-screen pass over the modules, QC first (it has the unstyled
   screens), replacing inline styles with the shared rules.
5. Department and chart colours per system.
6. The sign-in screen.
