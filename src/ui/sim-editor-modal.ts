// The window that makes and changes a simulation: a form in sections beside the running result, or
// the YAML itself. The form changes only the settings it shows; anything else in the YAML (comments,
// order, settings from a newer version) is written back as it was (simulation/yaml.ts).

import { type App, Modal, Notice, setIcon, setTooltip } from "obsidian";
import { type MessageKey, t } from "../i18n";
import type { NumberFormat } from "../calc/format";
import { toMathJaxLatex } from "../latex/mathjax-latex";
import type { MathfieldElement } from "mathlive";
import { closeMathfieldMenu, createMathfield } from "../mathlive/shared";
import type { PluginSettings } from "../settings";
import {
	constantValue,
	CONTROL_TYPES,
	DISPLAY_DEFAULTS,
	DISPLAY_KEYS,
	isColor,
	LIMITS,
	LIMIT_FILLS,
	LINE_STYLES,
	parseSimulation,
	SERIES_TYPES,
	type SimConfig,
} from "../simulation/config";
import { aiContext, aiFixContext } from "../simulation/ai-context";
import { canonicalName, formulaSyntax, isValidName, parseFormulaSource, toLatex, toText } from "../simulation/expression";
import { SimulationModel } from "../simulation/model";
import { presetsText, readPresets } from "../simulation/preset-text";
import { pastedYaml } from "../simulation/pasted";
import { starterSimulation } from "../simulation/templates";
import { type RawSimulation, readRaw, updateYaml } from "../simulation/yaml";
import { AiRequestModal } from "./ai-request-modal";
import { confirmDialog, segmented } from "./common";
import { diagnose, problemText } from "./sim-text";
import { SimulationView } from "./sim-view";

export interface SimulationEditorHost {
	app: App;
	settings: PluginSettings;
	manifest: { version: string };
	numberFormat(): NumberFormat;
}

export interface SimulationEditorOptions {
	source: string;
	title: string;
	saveText: string;
	// Closing asks first even before anything is typed.
	changed: boolean;
	// True when it was saved and the window can close.
	onSave(source: string): Promise<boolean>;
}

type Raw = RawSimulation;

// The curves' own colours (styles.css), for the colour well of a curve without a colour set.
const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const LIMIT_COLOR = "#dc2626";
// Fine, acceptable, not acceptable.
const LEVEL_COLORS = ["#16A34A", "#D97706", "#DC2626"];
type Key = string | number;

const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

interface VariableRow {
	name: string;
	entry: unknown;
}

// A setting may be written short ("graph: false", "reference: e", "- x^2"); this is its long form.
function asMap(key: Key, value: unknown): Raw {
	if (isRaw(value)) {
		return value;
	}
	if (value === undefined || value === null) {
		return {};
	}
	if (typeof value === "boolean") {
		return { enabled: value };
	}
	return key === "reference" ? { value } : typeof key === "number" ? { formula: value } : {};
}

export class SimulationEditorModal extends Modal {
	// The definition the changes are written into, and the values shown in the form.
	private source: string;
	private raw: Raw = {};
	private rows: VariableRow[] = [];
	private asList = false;
	private mode: "form" | "yaml" = "form";
	private changed: boolean;
	private closing = false;
	private saving = false;
	private pasting = false;
	private formEl!: HTMLElement;
	private problemsEl!: HTMLElement;
	private missingEl: HTMLElement | null = null;
	private switcher!: { set(value: "form" | "yaml"): void };
	private view: SimulationView | null = null;
	private shown: SimConfig | null = null;
	private timer: number | null = null;
	private fields: MathfieldElement[] = [];
	private readonly openSections = new Map<string, boolean>();

	constructor(
		private readonly host: SimulationEditorHost,
		private readonly options: SimulationEditorOptions
	) {
		super(host.app);
		this.source = options.source;
		this.changed = options.changed;
	}

	onOpen() {
		this.modalEl.addClass("mle-sim-editor-modal");
		this.setTitle(this.options.title);
		const { contentEl } = this;
		const bar = contentEl.createDiv({ cls: "mle-sim-editor-bar" });
		this.switcher = segmented(
			bar,
			[
				{ value: "form", label: t("sim.editor.form") },
				{ value: "yaml", label: "YAML" },
			],
			"form",
			(mode) => this.switchTo(mode)
		);
		const panes = contentEl.createDiv({ cls: "mle-sim-editor-panes" });
		this.formEl = panes.createDiv({ cls: "mle-sim-form" });
		const side = panes.createDiv({ cls: "mle-sim-editor-side" });
		side.createDiv({ cls: "mle-sim-editor-heading", text: t("sim.editor.preview") });
		this.problemsEl = side.createDiv({ cls: "mle-sim-editor-problems" });
		this.view = new SimulationView(side.createDiv({ cls: "mle-sim-preview" }), { format: () => this.host.numberFormat() });
		const buttons = contentEl.createDiv({ cls: "mle-sim-editor-buttons" });
		buttons.createEl("button", { text: t("common.cancel"), attr: { type: "button" } }).addEventListener("click", () => this.close());
		buttons
			.createEl("button", { cls: "mod-cta mle-sim-save", text: this.options.saveText, attr: { type: "button" } })
			.addEventListener("click", () => void this.save());
		const raw = readRaw(this.source);
		if (raw) {
			this.read(raw);
			this.renderForm();
		} else {
			// What can't be read can't be shown as a form; the YAML can be put right here.
			this.mode = "yaml";
			this.switcher.set("yaml");
			this.renderYaml();
		}
		this.updatePreview();
	}

	private read(raw: Raw) {
		this.raw = raw;
		this.asList = Array.isArray(raw.variables);
		const { variables } = raw;
		this.rows = Array.isArray(variables)
			? variables.map((entry: unknown) => ({ name: isRaw(entry) && typeof entry.name === "string" ? entry.name : "", entry }))
			: isRaw(variables)
				? Object.entries(variables).map(([name, entry]) => ({ name, entry }))
				: [];
	}

	// ---------------------------------------------------------------- form ↔ YAML

	private currentSource(): string {
		if (this.mode === "yaml") {
			return this.source;
		}
		const variables = this.asList
			? this.rows.map(({ name, entry }) => ({ ...asVariable(entry), name }))
			: Object.fromEntries(this.rows.filter(({ name }, index) => name && this.rows.findIndex((each) => each.name === name) === index).map(({ name, entry }) => [name, entry]));
		const next: Raw = { ...this.raw };
		if (this.rows.length > 0 || "variables" in next) {
			next.variables = variables;
		}
		return updateYaml(this.source, next);
	}

	private switchTo(mode: "form" | "yaml") {
		if (mode === this.mode) {
			return;
		}
		if (mode === "form") {
			const raw = readRaw(this.source);
			if (!raw) {
				new Notice(t("sim.editor.yamlBroken"));
				this.switcher.set("yaml");
				return;
			}
			this.mode = mode;
			this.read(raw);
			this.renderForm();
		} else {
			this.source = this.currentSource();
			this.mode = mode;
			this.renderYaml();
		}
		this.updatePreview();
	}

	private renderYaml() {
		this.clearForm();
		this.formEl.addClass("is-yaml");
		this.aiButtons(this.formEl.createDiv({ cls: "mle-sim-ai" }));
		const area = this.formEl.createEl("textarea", { cls: "mle-sim-yaml mle-code-input", attr: { spellcheck: "false", "aria-label": "YAML" } });
		area.value = this.source;
		area.addEventListener("input", () => {
			this.source = area.value;
			this.touch();
		});
		area.addEventListener("keydown", (event) => {
			// YAML is indented with spaces only.
			if (event.key === "Tab" && !event.shiftKey && !event.isComposing) {
				event.preventDefault();
				area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
				area.dispatchEvent(new Event("input"));
			}
		});
		area.addEventListener("paste", (event) => {
			// An AI's answer pasted as it is: only the YAML in its code block goes in.
			const pasted = pastedYaml(event.clipboardData?.getData("text/plain") ?? "");
			if ("yaml" in pasted && pasted.fenced) {
				event.preventDefault();
				area.setRangeText(pasted.yaml, area.selectionStart, area.selectionEnd, "end");
				area.dispatchEvent(new Event("input"));
			}
		});
	}

	// ---- working with an AI: texts for the clipboard and back, nothing is sent anywhere

	private aiButtons(bar: HTMLElement) {
		const add = (cls: string, icon: string, label: string, help: string, run: () => void) => {
			const button = bar.createEl("button", { cls: `mle-sim-ai-button ${cls}`, attr: { type: "button" } });
			setIcon(button.createSpan({ cls: "mle-sim-ai-icon" }), icon);
			button.createSpan({ text: label });
			setTooltip(button, help);
			button.addEventListener("click", run);
		};
		const { version } = this.host.manifest;
		add("mle-sim-ai-copy", "clipboard-copy", t("sim.ai.copy"), t("sim.ai.copyHelp"), () =>
			new AiRequestModal(this.app, "new", (request) => aiContext({ version, request })).open()
		);
		add("mle-sim-ai-fix", "wrench", t("sim.ai.copyFix"), t("sim.ai.copyFixHelp"), () =>
			new AiRequestModal(this.app, "fix", (request) => aiFixContext({ version, request, source: this.source, ...diagnose(this.source) })).open()
		);
		add("mle-sim-ai-paste", "clipboard-paste", t("sim.ai.paste"), t("sim.ai.pasteHelp"), () => void this.pasteYaml());
	}

	private async pasteYaml() {
		if (this.pasting) {
			return;
		}
		this.pasting = true;
		try {
			let text: string;
			try {
				text = await navigator.clipboard.readText();
			} catch (error) {
				console.warn("MathLive Enhanced: couldn't read the clipboard", error);
				new Notice(t("sim.ai.noClipboard"));
				return;
			}
			const pasted = pastedYaml(text);
			if ("problem" in pasted) {
				new Notice(t(pasted.problem === "several" ? "sim.ai.severalYaml" : "sim.ai.noYaml"));
				return;
			}
			const { yaml } = pasted;
			const { errors } = diagnose(yaml);
			const current = this.source.trim();
			if (current && current !== yaml.trim() && current !== starterSimulation().trim()) {
				const yes = await confirmDialog(this.app, {
					title: t("sim.ai.replaceTitle"),
					message: `${t("sim.ai.replaceMessage")}${errors.length > 0 ? ` ${t("sim.ai.replaceErrors", { n: errors.length })}` : ""}`,
					confirm: t("sim.ai.replace"),
				});
				if (!yes) {
					return;
				}
			}
			// The window may have been closed, or left the YAML, in the meantime.
			if (!this.view || this.mode !== "yaml") {
				return;
			}
			this.source = yaml;
			this.changed = true;
			this.renderYaml();
			// Every slider starts from the new starting values.
			this.shown = null;
			this.updatePreview();
			new Notice(errors.length > 0 ? t("sim.ai.pastedErrors", { n: errors.length }) : t("sim.ai.pasted"));
		} finally {
			this.pasting = false;
		}
	}

	private touch() {
		this.changed = true;
		if (this.timer !== null) {
			window.clearTimeout(this.timer);
		}
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.updatePreview();
		}, 300);
	}

	private updatePreview() {
		const source = this.currentSource();
		const config = parseSimulation(source);
		// The preview's sliders stay where they are, unless the change was to a starting value.
		const values = new Map(this.view?.state().values);
		for (const variable of config.variables) {
			if (this.shown?.variables.find((each) => each.key === variable.key)?.default !== variable.default) {
				values.delete(variable.key);
			}
		}
		this.shown = config;
		this.view?.load(source, { values, collapsed: false });
		this.renderMissing(config);
	}

	// ---------------------------------------------------------------- values

	private get(path: Key[]): unknown {
		let node: unknown = this.raw;
		path.forEach((key, index) => {
			node = index === 0 || Array.isArray(node) ? (node as Record<Key, unknown> | undefined)?.[key] : asMap(path[index - 1], node)[key];
		});
		return node;
	}

	private set(path: Key[], value: unknown) {
		this.raw = replaceIn(this.raw, path, value) as Raw;
		this.touch();
	}

	private text(path: Key[]): string {
		return plain(this.get(path));
	}

	// ---------------------------------------------------------------- the form

	private clearForm() {
		for (const field of this.fields) {
			closeMathfieldMenu(field);
		}
		this.fields = [];
		this.missingEl = null;
		this.formEl.removeClass("is-yaml");
		this.formEl.empty();
	}

	private renderForm() {
		const scroll = this.formEl.scrollTop;
		this.clearForm();
		this.section("basic", (body) => {
			this.textField(body, t("sim.editor.title"), ["title"]);
			this.textField(body, t("sim.editor.description"), ["description"], { area: true, wide: true });
			this.toggle(body, t("sim.editor.collapsed"), ["collapsed"], false);
		});
		this.section("formulas", (body) => this.formulasSection(body));
		this.section("variables", (body) => this.variablesSection(body));
		this.section("graph", (body) => this.graphSection(body));
		this.section("animation", (body) => this.animationSection(body), false);
		this.section("reference", (body) => {
			body.createDiv({ cls: "mle-sim-form-note", text: t("sim.editor.referenceNote") });
			this.textField(body, t("sim.editor.referenceValue"), ["reference", "value"], { placeholder: "e, 100, 2*pi", code: true });
			this.textField(body, t("sim.editor.label"), ["reference", "label"]);
		});
		this.section("limits", (body) => this.limitsSection(body));
		// Closed until it is used: most simulations don't need it.
		this.section("levels", (body) => this.levelsSection(body), this.list("levels").length > 0);
		this.section("display", (body) => this.displaySection(body), false);
		this.formEl.scrollTop = scroll;
	}

	private section(key: string, build: (body: HTMLElement) => void, open = true) {
		const el = this.formEl.createEl("details", { cls: "mle-sim-section", attr: { "data-section": key } });
		el.open = this.openSections.get(key) ?? open;
		el.addEventListener("toggle", () => this.openSections.set(key, el.open));
		el.createEl("summary", { text: t(`sim.editor.section.${key}` as MessageKey) });
		build(el.createDiv({ cls: "mle-sim-fields" }));
	}

	private field(parent: HTMLElement, label: string, wide = false): HTMLElement {
		const el = parent.createEl("label", { cls: `mle-sim-field${wide ? " is-wide" : ""}` });
		el.createSpan({ cls: "mle-sim-field-label", text: label });
		return el;
	}

	private input(parent: HTMLElement, value: string, onChange: (value: string) => boolean | void, options: { label?: string; placeholder?: string; area?: boolean; code?: boolean; numeric?: boolean } = {}) {
		const el = options.area
			? parent.createEl("textarea", { attr: { rows: "2" } })
			: parent.createEl("input", { attr: { type: "text", autocomplete: "off", spellcheck: "false" } });
		el.addClass("mle-sim-text");
		el.toggleClass("mle-code-input", Boolean(options.code));
		el.toggleClass("is-number", Boolean(options.numeric));
		if (options.label) {
			el.setAttr("aria-label", options.label);
		}
		if (options.placeholder) {
			el.setAttr("placeholder", options.placeholder);
		}
		el.value = value;
		el.addEventListener("input", () => el.toggleClass("is-invalid", onChange(el.value) === false));
		return el;
	}

	private textField(parent: HTMLElement, label: string, path: Key[], options: { placeholder?: string; area?: boolean; wide?: boolean; code?: boolean } = {}) {
		this.input(this.field(parent, label, options.wide), this.text(path), (value) => this.set(path, value.trim() === "" ? undefined : value), options);
	}

	private numberField(parent: HTMLElement, label: string, path: Key[], placeholder = "") {
		this.input(
			this.field(parent, label),
			this.text(path),
			(value) => {
				const read = readNumber(value);
				this.set(path, read.value);
				return read.ok;
			},
			{ placeholder, numeric: true }
		);
	}

	private toggle(parent: HTMLElement, label: string, path: Key[], fallback: boolean, onChange?: () => void) {
		const el = parent.createEl("label", { cls: "mle-sim-check" });
		const box = el.createEl("input", { attr: { type: "checkbox", "data-setting": path.join(".") } });
		el.createSpan({ text: label });
		const value = this.get(path);
		box.checked = typeof value === "boolean" ? value : fallback;
		box.addEventListener("change", () => {
			this.set(path, box.checked);
			onChange?.();
		});
	}

	private choice(parent: HTMLElement, label: string, path: Key[], options: [string, string][], fallback: string) {
		this.select(this.field(parent, label), options, this.text(path) || fallback, (value) => this.set(path, value === "" || (value === fallback && this.get(path) === undefined) ? undefined : value));
	}

	private select(parent: HTMLElement, options: [string, string][], value: string, onChange: (value: string) => void, label?: string) {
		const el = parent.createEl("select", { cls: "dropdown" });
		for (const [key, text] of options) {
			el.createEl("option", { value: key, text });
		}
		el.value = value;
		if (label) {
			el.setAttr("aria-label", label);
		}
		el.addEventListener("change", () => onChange(el.value));
		return el;
	}

	private icon(parent: HTMLElement, icon: string, label: string, run: () => void, disabled = false) {
		const button = parent.createEl("button", { cls: "clickable-icon", attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.disabled = disabled;
		button.addEventListener("click", (event) => {
			event.preventDefault();
			run();
		});
		return button;
	}

	private addButton(parent: HTMLElement, text: string, cls: string, run: () => void) {
		const button = parent.createEl("button", { cls: `mle-sim-add ${cls}`, attr: { type: "button" } });
		setIcon(button.createSpan(), "plus");
		button.createSpan({ text });
		button.addEventListener("click", run);
	}

	// ---- formulas

	private names(): Set<string> {
		return new Set(this.rows.filter((row) => isValidName(row.name)).map((row) => canonicalName(row.name)));
	}

	private formulasSection(body: HTMLElement) {
		body.createDiv({ cls: "mle-sim-form-note", text: t("sim.editor.formulaNote") });
		const series = this.list("series");
		if (this.text(["formula"]) || series.length === 0) {
			const card = body.createDiv({ cls: "mle-sim-card", attr: { "data-formula": "main" } });
			if (series.length > 0) {
				this.icon(card.createDiv({ cls: "mle-sim-card-tools" }), "trash-2", t("common.delete"), () => {
					this.set(["formula"], undefined);
					this.renderForm();
				});
			}
			this.formulaField(card, this.text(["formula"]), (value) => this.set(["formula"], value || undefined));
			const row = card.createDiv({ cls: "mle-sim-fields" });
			this.textField(row, t("sim.editor.resultLabel"), ["label"], { placeholder: t("sim.result") });
			this.textField(row, t("sim.editor.unit"), ["unit"]);
			this.styleFields(row, ["graph"], 0);
		}
		series.forEach((_entry, index) => {
			const card = body.createDiv({ cls: "mle-sim-card", attr: { "data-formula": String(index) } });
			this.orderTools(card, "series", index);
			this.formulaField(card, this.text(["series", index, "formula"]), (value) => this.set(["series", index, "formula"], value));
			const row = card.createDiv({ cls: "mle-sim-fields" });
			this.textField(row, t("sim.editor.label"), ["series", index, "label"]);
			this.textField(row, t("sim.editor.unit"), ["series", index, "unit"]);
			this.styleFields(row, ["series", index], index + (this.text(["formula"]) ? 1 : 0));
		});
		if (series.length < LIMITS.series) {
			this.addButton(body, t("sim.editor.addFormula"), "mle-sim-add-formula", () => {
				this.set(["series"], [...this.list("series"), { formula: this.rows[0]?.name || "x" }]);
				this.renderForm();
			});
		}
	}

	private list(key: "series" | "limits" | "levels"): unknown[] {
		const value = this.raw[key];
		return Array.isArray(value) ? (value as unknown[]) : [];
	}

	// Moves and deletes an entry of a list. Read when pressed: fields change the list without redrawing the form.
	private orderTools(card: HTMLElement, key: "series" | "levels", index: number): HTMLElement {
		const tools = card.createDiv({ cls: "mle-sim-card-tools" });
		const move = (to: number) => {
			const next = [...this.list(key)];
			next.splice(to, 0, ...next.splice(index, 1));
			this.set([key], next);
			this.renderForm();
		};
		this.icon(tools, "chevron-up", t("common.moveUp"), () => move(index - 1), index === 0);
		this.icon(tools, "chevron-down", t("common.moveDown"), () => move(index + 1), index === this.list(key).length - 1);
		this.icon(tools, "trash-2", t("common.delete"), () => {
			const next = this.list(key).filter((_each, at) => at !== index);
			this.set([key], next.length > 0 ? next : undefined);
			if (key === "levels" && next.length === 0) {
				this.set(["graph", "levelFill"], undefined);
			}
			this.renderForm();
		});
		return tools;
	}

	// A number stays a number in the YAML, anything else is a formula.
	private valueField(parent: HTMLElement, label: string, path: Key[], placeholder: string) {
		this.input(
			this.field(parent, label),
			this.text(path),
			(value) => this.set(path, value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value.trim() || undefined),
			{ placeholder, code: true }
		);
	}

	private styleFields(parent: HTMLElement, path: Key[], slot: number) {
		this.choice(parent, t("sim.editor.type"), [...path, "type"], SERIES_TYPES.map((type) => [type, t(`sim.type.${type}` as MessageKey)]), "line");
		this.choice(parent, t("sim.editor.lineStyle"), [...path, "lineStyle"], LINE_STYLES.map((style) => [style, t(`sim.line.${style}` as MessageKey)]), "solid");
		this.colorField(parent, path, SERIES_COLORS[slot % SERIES_COLORS.length]);
	}

	// `automatic`: what the colour well shows while no colour is set.
	private colorField(parent: HTMLElement, path: Key[], automatic: string) {
		const field = this.field(parent, t("sim.editor.color"));
		const row = field.createDiv({ cls: "mle-sim-color" });
		const current = this.text([...path, "color"]);
		const well = row.createEl("input", { attr: { type: "color", "aria-label": t("sim.editor.color") } });
		well.value = /^#[0-9a-f]{6}$/i.test(current) ? current.toLowerCase() : automatic;
		const text = this.input(
			row,
			current,
			(value) => {
				this.set([...path, "color"], value.trim() || undefined);
				return !value.trim() || isColor(value);
			},
			{ placeholder: t("sim.editor.auto"), label: t("sim.editor.color") }
		);
		well.addEventListener("input", () => {
			text.value = well.value;
			text.removeClass("is-invalid");
			this.set([...path, "color"], well.value);
		});
	}

	// A formula twice: as MathLive draws it, and as text. Either can be typed in.
	private formulaField(parent: HTMLElement, source: string, onChange: (value: string) => void) {
		const el = parent.createDiv({ cls: "mle-sim-formula-field" });
		const keepLatex = source !== "" && formulaSyntax(source) === "latex";
		let current = source;
		const field = createMathfield({
			initialValue: this.formulaLatex(source),
			inline: false,
			onInput: (value) => {
				const latex = toMathJaxLatex(value).trim();
				const next = latex === "" ? "" : keepLatex ? latex : (this.formulaText(latex) ?? latex);
				if (next !== current) {
					current = next;
					text.value = next;
					onChange(next);
				}
			},
		});
		field.mathVirtualKeyboardPolicy = this.host.settings.keyboardPolicy === "auto" ? "auto" : "manual";
		field.setAttribute("aria-label", t("sim.editor.formula"));
		el.createDiv({ cls: "mle-sim-mathfield" }).appendChild(field);
		this.fields.push(field);
		const text = this.input(
			el,
			source,
			(value) => {
				current = value.trim();
				field.setValue(this.formulaLatex(current), { silenceNotifications: true });
				onChange(current);
			},
			{ code: true, label: t("sim.editor.formulaText"), placeholder: "(1+1/n)^n" }
		);
	}

	private formulaLatex(source: string): string {
		if (!source || formulaSyntax(source) === "latex") {
			return source;
		}
		try {
			const names = this.names();
			const { expr, symbol } = parseFormulaSource(source, names);
			const body = toLatex(expr, { ownE: names.has("e") });
			return symbol ? `${symbol.latex}=${body}` : body;
		} catch {
			return `\\text{${source.replace(/[\\{}$]/g, " ")}}`;
		}
	}

	private formulaText(latex: string): string | null {
		const spelling = new Map(this.rows.map((row) => [canonicalName(row.name), row.name]));
		try {
			const { expr, symbol } = parseFormulaSource(latex, this.names());
			const body = toText(expr, { spelling });
			const text = symbol ? `${spelling.get(symbol.name) ?? symbol.name} = ${body}` : body;
			// Only when the text means the same: otherwise the LaTeX is kept.
			return JSON.stringify(stripLatex(parseFormulaSource(text, this.names()).expr)) === JSON.stringify(stripLatex(expr)) ? text : null;
		} catch {
			return null;
		}
	}

	// ---- variables

	private variablesSection(body: HTMLElement) {
		this.missingEl = body.createDiv({ cls: "mle-sim-missing" });
		const scroller = body.createDiv({ cls: "mle-sim-variables-scroll" });
		const table = scroller.createEl("table", { cls: "mle-sim-variables" });
		const head = table.createEl("thead").createEl("tr");
		for (const key of ["name", "label", "min", "max", "default", "step", "unit"]) {
			head.createEl("th", { text: t(`sim.editor.var.${key}` as MessageKey) });
		}
		this.rows.forEach((row, index) => this.variableRow(table, row, index));
		if (this.rows.length < LIMITS.variables) {
			this.addButton(body, t("sim.editor.addVariable"), "mle-sim-add-variable", () => this.addVariable(this.freeName()));
		}
	}

	private freeName(): string {
		const used = this.names();
		return [..."xyzabcdfghkmnpqrstuvw"].find((name) => !used.has(name)) ?? `x${this.rows.length + 1}`;
	}

	private addVariable(name: string) {
		this.rows.push({ name, entry: { label: "", min: 0, max: 10, default: 1, step: 0.1 } });
		const entry = this.rows[this.rows.length - 1].entry as Raw;
		delete entry.label;
		this.touch();
		this.renderForm();
	}

	private variableRow(table: HTMLElement, row: VariableRow, index: number) {
		const group = table.createEl("tbody", { attr: { "data-variable": row.name } });
		const line = group.createEl("tr");
		const cell = (label: string, value: string, onChange: (value: string) => boolean | void, options: { numeric?: boolean } = {}) =>
			this.input(line.createEl("td"), value, onChange, { label, ...options });
		cell(t("sim.editor.var.name"), row.name, (value) => {
			const name = value.normalize("NFKC").trim();
			const before = canonicalName(row.name);
			// The axis and the animation follow a renamed variable.
			for (const path of [["graph", "x"], ["animation", "variable"]]) {
				const used = this.text(path);
				if (used && isValidName(name) && canonicalName(used) === before) {
					this.raw = replaceIn(this.raw, path, name) as Raw;
				}
			}
			row.name = name;
			this.touch();
			return isValidName(name) && this.rows.filter((each) => canonicalName(each.name) === canonicalName(name)).length === 1;
		});
		const get = (key: string) => plain(asVariable(row.entry)[key]);
		const set = (key: string, value: unknown) => {
			const next = { ...asVariable(row.entry) };
			if (value === undefined) {
				delete next[key];
			} else {
				next[key] = value;
			}
			row.entry = next;
			this.touch();
		};
		const number = (key: string) => (value: string) => {
			const read = readNumber(value);
			set(key, read.value);
			return read.ok;
		};
		const text = (key: string) => (value: string) => set(key, value.trim() === "" ? undefined : value);
		cell(t("sim.editor.var.label"), get("label"), text("label"));
		for (const key of ["min", "max", "default", "step"]) {
			cell(t(`sim.editor.var.${key}` as MessageKey), get(key), number(key), { numeric: true });
		}
		cell(t("sim.editor.var.unit"), get("unit"), text("unit"));
		const more = group.createEl("tr", { cls: "mle-sim-row-more" }).createEl("td", { attr: { colspan: "7" } }).createDiv({ cls: "mle-sim-row-options" });
		const check = (key: "integer" | "presetOnly") => {
			const el = more.createEl("label", { cls: "mle-sim-check" });
			const box = el.createEl("input", { attr: { type: "checkbox", "data-setting": key } });
			el.createSpan({ text: t(`sim.editor.var.${key}`) });
			box.checked = asVariable(row.entry)[key] === true;
			box.addEventListener("change", () => set(key, box.checked ? true : undefined));
		};
		check("integer");
		const named = (label: string) => {
			const el = more.createEl("label", { cls: "mle-sim-inline" });
			el.createSpan({ text: label });
			return el;
		};
		this.select(named(t("sim.editor.var.scale")), scales(), get("scale") === "log" ? "logarithmic" : get("scale") || "linear", (value) => set("scale", value === "linear" ? undefined : value));
		this.select(
			named(t("sim.editor.var.control")),
			CONTROL_TYPES.map((control) => [control, t(`sim.control.${control}` as MessageKey)]),
			get("control") || "both",
			(value) => set("control", value === "both" ? undefined : value)
		);
		this.input(named(t("sim.editor.var.digits")), get("digits"), number("digits"), { numeric: true, placeholder: t("sim.editor.auto") });
		const { presets } = asVariable(row.entry);
		this.input(
			named(t("sim.editor.var.presets")),
			Array.isArray(presets) ? presetsText(presets) : "",
			(value) => {
				const { presets, ok } = readPresets(value);
				set("presets", presets.length > 0 ? presets : undefined);
				return ok;
			},
			{ placeholder: t("sim.editor.var.presetsHint") }
		).addClass("is-presets");
		check("presetOnly");
		const tools = more.createDiv({ cls: "mle-sim-row-tools" });
		const move = (to: number) => {
			this.rows.splice(to, 0, ...this.rows.splice(index, 1));
			this.touch();
			this.renderForm();
		};
		this.icon(tools, "chevron-up", t("common.moveUp"), () => move(index - 1), index === 0);
		this.icon(tools, "chevron-down", t("common.moveDown"), () => move(index + 1), index === this.rows.length - 1);
		this.icon(tools, "trash-2", t("common.delete"), () => {
			this.rows.splice(index, 1);
			this.touch();
			this.renderForm();
		});
	}

	// Names a formula uses that aren't variables yet: one click adds each.
	private renderMissing(config: SimConfig) {
		const el = this.missingEl;
		if (!el) {
			return;
		}
		el.empty();
		const issues = [...config.items.map((item) => item.issue), config.reference?.issue, ...config.limits.map((limit) => limit.issue), ...config.levels.flatMap((level) => [level.min?.issue, level.max?.issue])];
		const names = new Set(issues.flatMap((issue) => (issue?.code === "undefined" ? String(issue.params?.name ?? "").split(", ") : [])).filter(isValidName));
		if (names.size === 0) {
			return;
		}
		el.createSpan({ text: t("sim.editor.missing") });
		for (const name of names) {
			const button = el.createEl("button", { cls: "mle-sim-missing-name", text: t("sim.editor.addNamed", { name }), attr: { type: "button" } });
			button.addEventListener("click", () => this.addVariable(name));
		}
	}

	// ---- allowed values

	private limitsSection(body: HTMLElement) {
		body.createDiv({ cls: "mle-sim-form-note", text: t("sim.editor.limitsNote") });
		if (this.get(["graph", "levelFill"]) === true && this.list("levels").length > 0) {
			body.createDiv({ cls: "mle-sim-form-note", text: t("sim.editor.limitsUnfilled") });
		}
		const limits = this.list("limits");
		limits.forEach((_entry, index) => {
			const card = body.createDiv({ cls: "mle-sim-card", attr: { "data-limit": String(index) } });
			this.icon(card.createDiv({ cls: "mle-sim-card-tools" }), "trash-2", t("common.delete"), () => {
				const next = this.list("limits").filter((_each, at) => at !== index);
				this.set(["limits"], next.length > 0 ? next : undefined);
				this.renderForm();
			});
			const row = card.createDiv({ cls: "mle-sim-fields" });
			const path = ["limits", index];
			this.textField(row, t("sim.editor.label"), [...path, "label"], { placeholder: t("sim.limitN", { n: index + 1 }) });
			this.valueField(row, t("sim.editor.limitValue"), [...path, "value"], "150, sigma_y/S");
			this.choice(row, t("sim.editor.lineStyle"), [...path, "lineStyle"], LINE_STYLES.map((style) => [style, t(`sim.line.${style}` as MessageKey)]), "dashed");
			this.colorField(row, path, LIMIT_COLOR);
			this.choice(row, t("sim.editor.limitFill"), [...path, "fill"], LIMIT_FILLS.map((fill) => [fill, t(`sim.fill.${fill}` as MessageKey)]), "none");
		});
		if (limits.length < LIMITS.limits) {
			this.addButton(body, t("sim.editor.addLimit"), "mle-sim-add-limit", () => {
				// The result as it is now, so the new line is in sight.
				this.set(["limits"], [...this.list("limits"), { value: this.roundedResult() }]);
				this.renderForm();
			});
		}
	}

	private roundedResult(): number {
		const now = new SimulationModel(parseSimulation(this.currentSource())).results()[0]?.result?.value ?? Number.NaN;
		return Number.isFinite(now) ? Number(now.toPrecision(3)) : 100;
	}

	// ---- what the result means

	private levelsSection(body: HTMLElement) {
		body.createDiv({ cls: "mle-sim-form-note", text: t("sim.editor.levelsNote") });
		const levels = this.list("levels");
		levels.forEach((_entry, index) => {
			const card = body.createDiv({ cls: "mle-sim-card", attr: { "data-level": String(index) } });
			const order = createSpan({ cls: "mle-sim-card-order" });
			this.orderTools(card, "levels", index).prepend(order);
			const showOrder = () => {
				const rest = index === levels.length - 1 && !this.text(["levels", index, "max"]) && !this.text(["levels", index, "min"]);
				order.setText(rest ? t("sim.editor.levelRest", { n: index + 1 }) : t("sim.editor.levelOrder", { n: index + 1 }));
			};
			showOrder();
			card.addEventListener("input", showOrder);
			const row = card.createDiv({ cls: "mle-sim-fields" });
			this.textField(row, t("sim.editor.levelName"), ["levels", index, "label"]);
			this.valueField(row, t("sim.editor.levelMax"), ["levels", index, "max"], "");
			this.valueField(row, t("sim.editor.levelMin"), ["levels", index, "min"], "");
			this.colorField(row, ["levels", index], LEVEL_COLORS[Math.min(index, LEVEL_COLORS.length - 1)].toLowerCase());
		});
		if (levels.length < LIMITS.levels) {
			this.addButton(body, t("sim.editor.addLevel"), "mle-sim-add-level", () => {
				this.set(["levels"], this.withNewLevel(this.list("levels")));
				this.renderForm();
			});
		}
		if (levels.length > 0) {
			this.toggle(body, t("sim.editor.levelFill"), ["graph", "levelFill"], false, () => {
				if (this.get(["graph", "levelFill"]) !== true) {
					this.set(["graph", "levelFill"], undefined);
				}
				this.renderForm();
			});
		}
	}

	// The first time two levels, on both sides of the first limit or of the result as it is; then one more
	// before the one for the rest.
	private withNewLevel(levels: unknown[]): unknown[] {
		if (levels.length === 0) {
			const { limits } = parseSimulation(this.currentSource());
			const limit = limits.find((each) => each.fill !== "none") ?? limits[0];
			const side = limit?.fill === "above" ? "min" : "max";
			const value = limit ? limit.label || readNumber(limit.source).value : this.roundedResult();
			return [
				{ label: t("sim.editor.levelInside"), [side]: value, color: LEVEL_COLORS[0] },
				{ label: t("sim.editor.levelOutside"), color: LEVEL_COLORS[2] },
			];
		}
		const last = (levels[levels.length - 1] ?? {}) as { min?: unknown; max?: unknown };
		const at = last.min === undefined && last.max === undefined ? levels.length - 1 : levels.length;
		return [...levels.slice(0, at), { max: this.roundedResult(), color: LEVEL_COLORS[1] }, ...levels.slice(at)];
	}

	// ---- graph, animation, display

	private variableOptions(): [string, string][] {
		return this.rows.filter((row) => row.name).map((row) => {
			const label = plain(asVariable(row.entry).label);
			return [row.name, label ? `${row.name}（${label}）` : row.name];
		});
	}

	private graphSection(body: HTMLElement) {
		this.toggle(body, t("sim.editor.graphEnabled"), ["graph", "enabled"], true);
		const line = body.createDiv({ cls: "mle-sim-fields" });
		this.choice(line, t("sim.editor.x"), ["graph", "x"], [["", t("sim.editor.auto")], ...this.variableOptions()], "");
		const auto: [string, string] = ["", t("sim.editor.auto")];
		this.choice(line, t("sim.editor.xScale"), ["graph", "xScale"], [auto, ...scales()], "");
		this.choice(line, t("sim.editor.yScale"), ["graph", "yScale"], scales(), "linear");
		for (const axis of ["x", "y"] as const) {
			this.textField(line, t(`sim.editor.${axis}Label`), ["graph", `${axis}Label`], { placeholder: axis === "x" ? t("sim.editor.auto") : "" });
			this.textField(line, t(`sim.editor.${axis}Unit`), ["graph", `${axis}Unit`], { placeholder: t("sim.editor.auto") });
			this.numberField(line, t(`sim.editor.${axis}Min`), ["graph", `${axis}Min`], t("sim.editor.auto"));
			this.numberField(line, t(`sim.editor.${axis}Max`), ["graph", `${axis}Max`], t("sim.editor.auto"));
		}
		this.numberField(line, t("sim.editor.height"), ["graph", "height"], "260");
		this.numberField(line, t("sim.editor.points"), ["graph", "points"], "300");
		const checks = body.createDiv({ cls: "mle-sim-checks" });
		for (const key of ["grid", "referenceLine", "currentPoint", "currentLine", "zoom", "legend"] as const) {
			const fallback = key === "referenceLine" ? Boolean(this.text(["reference", "value"])) : key === "legend" ? (Array.isArray(this.raw.series) ? this.raw.series.length > 1 : false) : true;
			this.toggle(checks, t(`sim.editor.${key}`), ["graph", key], fallback);
		}
	}

	private animationSection(body: HTMLElement) {
		// The section alone turns the animation on, so its other settings appear once it is on.
		const settings = this.raw.animation;
		const on = settings === true || (isRaw(settings) && settings.enabled !== false);
		const el = body.createEl("label", { cls: "mle-sim-check" });
		const box = el.createEl("input", { attr: { type: "checkbox", "data-setting": "animation.enabled" } });
		el.createSpan({ text: t("sim.editor.animationEnabled") });
		box.checked = on;
		box.addEventListener("change", () => {
			this.set(["animation", "enabled"], box.checked);
			this.renderForm();
		});
		if (!on) {
			return;
		}
		this.choice(body, t("sim.animated"), ["animation", "variable"], [["", t("sim.editor.auto")], ...this.variableOptions()], "");
		this.numberField(body, t("sim.editor.duration"), ["animation", "duration"], "5000");
		this.numberField(body, t("sim.speed"), ["animation", "speed"], "1");
		this.toggle(body, t("sim.loop"), ["animation", "loop"], true);
	}

	private displaySection(body: HTMLElement) {
		const checks = body.createDiv({ cls: "mle-sim-checks" });
		for (const key of DISPLAY_KEYS) {
			this.toggle(checks, t(`sim.show.${key}`), ["display", key], DISPLAY_DEFAULTS[key]);
		}
		this.numberField(body, t("sim.editor.precision"), ["display", "precision"], t("sim.editor.auto"));
		this.choice(body, t("sim.editor.precisionMode"), ["display", "precisionMode"], [["decimals", t("settings.calcDecimals")], ["significant", t("settings.calcSignificant")]], "decimals");
	}

	// ---------------------------------------------------------------- saving and closing

	private async save() {
		if (this.saving) {
			return;
		}
		if (this.mode === "form") {
			const names = this.rows.map((row) => canonicalName(row.name));
			const bad = this.rows.find((row, index) => !isValidName(row.name) || names.indexOf(names[index]) !== index);
			if (bad) {
				new Notice(t("sim.editor.badName", { name: bad.name || "?" }));
				return;
			}
		}
		this.saving = true;
		try {
			const source = this.currentSource();
			const errors = parseSimulation(source).problems.filter((problem) => problem.severity === "error");
			if (errors.length > 0) {
				const yes = await confirmDialog(this.app, {
					title: t("sim.editor.errorsTitle"),
					message: `${t("sim.editor.errorsMessage")} ${errors.slice(0, 3).map(problemText).join(" / ")}`,
					confirm: t("sim.editor.saveAnyway"),
					cancel: t("confirm.keepEditing"),
				});
				if (!yes) {
					return;
				}
			}
			if (await this.options.onSave(source)) {
				this.closing = true;
				this.close();
			}
		} catch (error) {
			console.error("MathLive Enhanced: couldn't save the simulation", error);
			new Notice(t("notice.saveFailed"));
		} finally {
			this.saving = false;
		}
	}

	// ✕, Escape and a click beside the window count as Cancel: unsaved changes are asked about first.
	close() {
		if (this.closing || !this.changed || !this.host.settings.confirmOnCancel) {
			super.close();
			return;
		}
		void confirmDialog(this.app, {
			title: t("confirm.discardTitle"),
			message: t("sim.editor.discardMessage"),
			confirm: t("confirm.discard"),
			cancel: t("confirm.keepEditing"),
			danger: true,
		}).then((yes) => {
			if (yes) {
				this.closing = true;
				super.close();
			}
		});
	}

	onClose() {
		if (this.timer !== null) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
		this.view?.destroy();
		this.view = null;
		this.clearForm();
		this.contentEl.empty();
	}
}

const scales = (): [string, string][] => [
	["linear", t("sim.scale.linear")],
	["logarithmic", t("sim.scale.logarithmic")],
];

function plain(value: unknown): string {
	return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

// "n: 10" is a variable with only a starting value.
function asVariable(entry: unknown): Raw {
	return isRaw(entry) ? entry : entry === null || entry === undefined ? {} : { default: entry };
}

// What to store for a typed number: the number, or a constant such as 2*pi as it was typed.
function readNumber(text: string): { value: number | string | undefined; ok: boolean } {
	const typed = text.normalize("NFKC").trim();
	if (!typed) {
		return { value: undefined, ok: true };
	}
	const number = Number(typed);
	if (Number.isFinite(number)) {
		return { value: number, ok: true };
	}
	return { value: typed, ok: constantValue(typed) !== null };
}

// `node` with the value at the path changed; undefined removes it, and a section left empty with it.
function replaceIn(node: unknown, path: readonly Key[], value: unknown): unknown {
	const [key, ...rest] = path;
	if (Array.isArray(node)) {
		return node.map((each: unknown, index) => (index === key ? (rest.length > 0 ? replaceIn(each, rest, value) : value) : each));
	}
	const next: Raw = { ...(isRaw(node) ? node : {}) };
	if (rest.length > 0) {
		const child = next[key];
		const changed = replaceIn(Array.isArray(child) ? child : asMap(key, child), rest, value);
		if (isRaw(changed) && Object.keys(changed).length === 0) {
			delete next[key];
		} else {
			next[key] = changed;
		}
	} else if (value === undefined) {
		delete next[key];
	} else {
		next[key] = value;
	}
	return next;
}

function stripLatex(expr: unknown): unknown {
	return JSON.parse(JSON.stringify(expr, (key, value: unknown) => (key === "latex" ? undefined : value)));
}
