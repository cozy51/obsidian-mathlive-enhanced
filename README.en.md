# MathLive Enhanced

[日本語](README.md)

A visual, word-processor-style **math editor for Obsidian**, with a Japanese and English interface and formula templates for engineering and technical documents.
Everything works **offline**. There is no account, login or payment.

Formulas are saved as standard `$...$` / `$$...$$` LaTeX in your notes, so they **still display with the plugin turned off**, on GitHub and in other Markdown editors.

> This plugin is a fork of [danzilberdan/obsidian-mathlive](https://github.com/danzilberdan/obsidian-mathlive) (MIT License, © 2023 Dan Zilberman). It keeps the original's in-note editors and adds localization, an editor window, templates and favorites, and removes every cloud feature. Its plugin id is `mathlive-enhanced`, so it installs separately from the original (`mathlive`).

![Editor window](docs/images/light-editor.png)

## Features

- **Visual editor** for fractions, powers, sub/superscripts, roots, brackets, absolute values, sums, integrals, limits, matrices, vectors, derivatives, partial derivatives, trigonometric and log functions, Greek letters, relations, symbols, units and text (including Japanese) in formulas.
- **Toolbar by category**, with your most used items first.
- **Visual / LaTeX / Both** views kept in sync. Invalid LaTeX is pointed out and never written to the note.
- **Edit formulas where they are**, from Live Preview, source mode or the reading view. With identical formulas in a note, only the one you chose changes.
- Insert, edit, duplicate, delete, copy LaTeX, switch inline ⇔ block, apply, cancel, undo and redo.
- **52 templates** for basic math, machine design (stress, bending, torsion, second moment of area, section modulus, deflection, buckling, torque, power, springs, bearing life, thermal expansion…) and electricity/physics, each with variable meanings, units and conditions. Add, edit and delete your own.
- **Favorites** with categories, descriptions and tags: search, sort, insert in one click, recently used, JSON export/import.
- **Calculation (Mathcad-style)**: give a formula's variables values and units and the result updates as you type. Variables are found automatically; units are converted and checked by dimension (mm, N, MPa, N/mm², N·mm, kW…); formulas in a note share variables top to bottom; circular references, division by zero and unit mismatches are reported; significant digits are configurable. The formula stays standard LaTeX and only the values are saved, in a code block under it (results are recalculated, never saved). Works offline.
- **Simulations**: paste a `simulation` code block and move its variables with sliders while the result and graph follow. Several variables and formulas, logarithmic scales, comparison with a reference value, lines and shading for allowed values, animation, PNG/SVG/CSV export, a form for making and editing them, and 20 templates (math, machine design, physics).
- **Japanese / English** UI (automatic by default, following Obsidian).
- Follows light, dark and community themes.

## Install

See the [installation guide](docs/install.md) (Japanese).

The root of the `main` branch always holds an up-to-date built `main.js` with `manifest.json` and `styles.css` (no build needed). The same files are published automatically as GitHub Releases, so [BRAT](https://github.com/TfTHacker/obsidian42-brat) can install and **update** the plugin: choose **Add beta plugin** and enter `cozy51/obsidian-mathlive-enhanced`.

To install by hand:

1. Download [main.js](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/main.js), [manifest.json](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/manifest.json) and [styles.css](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/styles.css) (or use **Code → Download ZIP** and take those three files from the root of the extracted folder).
2. Put them in `.obsidian/plugins/mathlive-enhanced/` in your vault.
3. Enable **MathLive Enhanced** in **Settings → Community plugins**.

## Use

- Run **Insert formula** from the command palette, the **∑** ribbon icon or the right-click menu.
- Click toolbar buttons; `Tab` moves to the next box. `Ctrl/Cmd+Enter` applies, `Esc` cancels.
- Formulas in notes: edit in place in Live Preview, double-click in the reading view, `Ctrl/Cmd+click` in source mode.

### Calculation

1. Run **Insert a formula for calculation**, or switch the editor window's mode to **Calculate** (for a formula in the note: right-click → **Calculate with this formula**; for a template: **Insert for calculation**).
2. Type the formula: its variables are listed. Enter values and units and the result appears at once.
3. Apply: the values are saved right under the formula and the note shows the result, as formula only, formula + result, or formula + variables + result.

````markdown
$$
\sigma=\frac{F}{A}
$$
```mle-calc
F = 1000 [N]  // load
A = 100 [mm^2]  // area
```
````

In the note the formula itself calculates (Mathcad-style), shown once, with no frame or background:

```
F := 1000 N
A := 100 mm²
σ = F/A = 10 MPa
```

- Three displays: formula only, formula + result (`σ = F/A = 10 MPa` on one line), formula + variables + result (above).
- Click a value to change it in place (Enter keeps it, Esc cancels); the formulas below recalculate at once.
- Hover the formula for ✎ (edit the formula) and ⋯ (display, variable details, how results are shown) at its top right; on touch screens they stay, faint.
- Errors and missing values are only a small icon and a quiet colour; click the icon for the explanation.
- Centre or left alignment is a setting. Values calculated in a formula above (e.g. `A = b h`) are used by the formulas below it.

- Single letters side by side multiply (`b h` = b×h). Subscripts are part of a name (`\sigma_t`, `P_{cr}`); longer names are written `\mathrm{Re}`.
- Integrals, derivatives, matrices, sums and solving equations are not calculated (such formulas still display and edit, and say they can't be calculated).
- Rules, units, the saved format and limits: see section 5 of the [user manual](docs/user-manual.md) (Japanese).

### Simulation

![Simulation](docs/images/light-simulation-wide.png)

````markdown
```simulation
title: Convergence to e
formula: (1+1/n)^n
variables:
  n: {min: 1, max: 1000000, default: 10, scale: logarithmic, integer: true, presets: [1, 10, 1000000]}
reference: {value: e, label: "Euler's number"}
display: {error: true, relativeError: true, precision: 9}
```
````

- Or run **Create a simulation** (a form with a live preview) or **Insert a simulation template**.
- Optional: `limits` draws allowed or standard values as horizontal lines (numbers or formulas of the variables) and shades the allowed range with `fill: below` or `fill: above`, `presets` can carry names (`{value: 206, label: Steel}`), `levels` names and colours the result by thresholds (`max`, `min`: numbers, formulas or the label of a limit), `levelFill: true` in `graph` shades the graph by the same conditions, `presetOnly: true` lets a variable take only its `presets`, and in `display`, `thousandsSeparator: true` writes 14,207 and `formulaCollapsed: true` starts with the formula folded.
- Moving a slider never changes the note; only **Save current values as starting values** and the editor window do.
- Formulas are read by the plugin's own parser: no `eval`, no network.
- **Have an AI write it**: in the editor window's YAML tab, press **Copy context for AI**, write what you want and copy, paste it into any AI chat and send it, then **Paste YAML** with the answer. **Copy context for AI fixes** asks what to change and adds the current YAML and its errors. The plugin sends nothing and needs no API key.
- All settings and functions: [YAML specification](docs/simulation-yaml.md) (Japanese); use: section 6 of the [user manual](docs/user-manual.md#6-シミュレーション) (Japanese). Working examples: [docs/samples/simulation.md](docs/samples/simulation.md).

Commands (all can get hotkeys): Insert formula, Insert a formula for calculation, Create a simulation, Edit simulation, Insert a simulation template, Insert inline formula, Insert block formula, Edit formula at cursor, Open formula templates, Open favorite formulas, Add formula at cursor to favorites, Copy LaTeX of formula at cursor, Switch formula at cursor between inline and block, Duplicate formula at cursor, Delete formula at cursor, Show formulas as raw LaTeX / as editors, Help.

## Data and compatibility

- Standard Markdown math only; no special format. A calculation's values go in a ```` ```mle-calc ```` code block right after its formula (`name = value [unit]  // description`); results are not saved. It is plain text that reads without the plugin and diffs cleanly in Git. Formulas without a calculation get nothing added.
- Notes made with the original MathLive plugin work as they are. Nothing is converted.
- Settings, favorites and your templates are stored in `.obsidian/plugins/mathlive-enhanced/data.json`.
- With the original MathLive plugin also enabled, this plugin's in-note editors step aside so formulas don't get two editors (configurable under Advanced). Commands and windows keep working.

## Removed from the original

Account and Google sign-in, credits and paid plans, cloud OCR (images, screen, PDF, phone), handwriting, AI editing, all server communication and the online help search. Formula recognition remains only as an optional feature that talks to a recognizer **you run on your own computer** (off by default; no model is bundled).

## Testing

Unit tests (330, of which 179 for simulations) and UI tests (99, of which 31 for simulations) run in real Obsidian 1.14.5 for Linux and all pass. Windows, macOS and mobile have **not** been tested on real devices. See [test results](docs/test-results.md).

## License

MIT. See [LICENSE](LICENSE). The original copyright notice (© 2023 Dan Zilberman) is kept. The math engine is [MathLive](https://github.com/arnog/mathlive) (MIT); calculation uses [math.js](https://mathjs.org/) (Apache-2.0) and its dependencies (decimal.js and others, MIT) for numbers and units; simulations use [yaml](https://github.com/eemeli/yaml) (ISC); their license notices are kept in main.js.
