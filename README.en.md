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
- **Japanese / English** UI (automatic by default, following Obsidian).
- Follows light, dark and community themes.

## Install

See the [installation guide](docs/install.md) (Japanese).

1. Download `main.js`, `manifest.json` and `styles.css` (or the zip) from [Releases](https://github.com/cozy51/obsidian-mathlive-enhanced/releases).
2. Put them in `.obsidian/plugins/mathlive-enhanced/` in your vault.
3. Enable **MathLive Enhanced** in **Settings → Community plugins**.

Without building, you can also use **Code → Download ZIP**: the root of the `main` branch always holds an up-to-date built `main.js` with `manifest.json` and `styles.css`. Copy those three files into `.obsidian/plugins/mathlive-enhanced/`.

Or add `cozy51/obsidian-mathlive-enhanced` with [BRAT](https://github.com/TfTHacker/obsidian42-brat).

## Use

- Run **Insert formula** from the command palette, the **∑** ribbon icon or the right-click menu.
- Click toolbar buttons; `Tab` moves to the next box. `Ctrl/Cmd+Enter` applies, `Esc` cancels.
- Formulas in notes: edit in place in Live Preview, double-click in the reading view, `Ctrl/Cmd+click` in source mode.

Commands (all can get hotkeys): Insert formula, Insert inline formula, Insert block formula, Edit formula at cursor, Open formula templates, Open favorite formulas, Add formula at cursor to favorites, Copy LaTeX of formula at cursor, Switch formula at cursor between inline and block, Duplicate formula at cursor, Delete formula at cursor, Show formulas as raw LaTeX / as editors, Help.

## Data and compatibility

- Standard Markdown math only; no special format.
- Notes made with the original MathLive plugin work as they are. Nothing is converted.
- Settings, favorites and your templates are stored in `.obsidian/plugins/mathlive-enhanced/data.json`.
- With the original MathLive plugin also enabled, this plugin's in-note editors step aside so formulas don't get two editors (configurable under Advanced). Commands and windows keep working.

## Removed from the original

Account and Google sign-in, credits and paid plans, cloud OCR (images, screen, PDF, phone), handwriting, AI editing, all server communication and the online help search. Formula recognition remains only as an optional feature that talks to a recognizer **you run on your own computer** (off by default; no model is bundled).

## Testing

Unit tests (61) and UI tests (48) run in real Obsidian 1.14.5 for Linux and all pass. Windows, macOS and mobile have **not** been tested on real devices. See [test results](docs/test-results.md).

## License

MIT. See [LICENSE](LICENSE). The original copyright notice (© 2023 Dan Zilberman) is kept. The math engine is [MathLive](https://github.com/arnog/mathlive) (MIT).
