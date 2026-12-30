// A simulation's definition: the YAML of a ```simulation block, read into a complete configuration.
// Reading never throws. What can't be used is reported with its line, and the rest still works, so a
// half-written block shows what is wrong instead of nothing. No Obsidian imports
// (tests/unit/simulation-config.test.ts).
//
// The YAML itself is read with the "yaml" package rather than Obsidian's parseYaml: it keeps
// comments, order and unknown settings when the editor window writes a block back (yaml.ts), and
// tells the line of an error.

import { type Document, isMap, isNode, LineCounter, parseDocument } from "yaml";
import { CalcError, type Expr, type Issue } from "../calc/latex-parser";
import { compile, EvalContext, run, Slots } from "./compile";
import { canonicalName, type FormulaSyntax, freeVariables, isValidName, nameLatex, parseFormulaSource } from "./expression";
import type { MessageKey } from "../i18n";
import {
	CONTROL_TYPES,
	type ControlType,
	DEFAULTS,
	DISPLAY_DEFAULTS,
	DISPLAY_KEYS,
	type DisplayKey,
	isKnown,
	LIMITS,
	LIMIT_FILLS,
	LINE_STYLES,
	type LimitFill,
	type LineStyle,
	PRECISION_MODES,
	SCALE_TYPES,
	type ScaleType,
	type Section,
	SERIES_TYPES,
	type SeriesType,
} from "./spec";

export { CONTROL_TYPES, DISPLAY_DEFAULTS, DISPLAY_KEYS, LIMITS, LIMIT_FILLS, LINE_STYLES, SERIES_TYPES };
export type { ControlType, DisplayKey, LineStyle, ScaleType, SeriesType };

export const SIMULATION_LANGUAGE = "simulation";

export interface SimVariable {
	// As written in the YAML ("omega_n"), its one spelling ("ω_n") and LaTeX ("\omega_{n}").
	key: string;
	name: string;
	latex: string;
	label: string;
	min: number;
	max: number;
	default: number;
	step: number;
	unit: string;
	// Digits after the decimal point, or null for as many as the value needs.
	digits: number | null;
	integer: boolean;
	scale: ScaleType;
	presets: number[];
	// Their names, in the same order; empty for those without one.
	presetLabels: string[];
	// Only the presets can be chosen. Never true without any.
	presetOnly: boolean;
	control: ControlType;
}

// One formula: the simulation's own ("formula") or one of "series".
export interface SimItem {
	label: string;
	source: string;
	syntax: FormulaSyntax;
	symbol?: { name: string; latex: string };
	expr: Expr | null;
	// Why the formula can't be used.
	issue?: Issue;
	unit: string;
	type: SeriesType;
	color: string;
	lineStyle: LineStyle;
	lineWidth: number;
	// Its place in the YAML: null for "formula", else the index in "series".
	series: number | null;
}

export interface SimGraph {
	enabled: boolean;
	// The name of the variable on the horizontal axis.
	x: string;
	xScale: ScaleType;
	yScale: ScaleType;
	xLabel: string;
	yLabel: string;
	xUnit: string;
	yUnit: string;
	xMin: number | null;
	xMax: number | null;
	yMin: number | null;
	yMax: number | null;
	height: number;
	points: number;
	legend: boolean | null;
	grid: boolean;
	referenceLine: boolean;
	currentPoint: boolean;
	currentLine: boolean;
	levelFill: boolean;
	zoom: boolean;
}

export interface SimAnimation {
	variable: string;
	// Milliseconds from one end to the other at normal speed.
	duration: number;
	loop: boolean;
	speed: number;
}

export interface SimReference {
	label: string;
	source: string;
	expr: Expr | null;
	issue?: Issue;
}

// An allowed value, drawn as a horizontal line.
export interface SimLimit {
	label: string;
	source: string;
	expr: Expr | null;
	issue?: Issue;
	color: string;
	lineStyle: LineStyle;
	lineWidth: number;
	fill: LimitFill;
}

// A threshold of a level.
export interface SimBound {
	source: string;
	expr: Expr | null;
	issue?: Issue;
}

// What a result means when it lies between `min` and `max`; a level without either is for the rest.
export interface SimLevel {
	label: string;
	min: SimBound | null;
	max: SimBound | null;
	// Empty: the usual colour.
	color: string;
}

export interface SimProblem {
	key: MessageKey;
	params?: Record<string, string | number>;
	line?: number;
	// A warning is shown quietly; an error at the top of the simulation.
	severity: "error" | "warning";
	// The YAML can't be read at all: nothing else is shown.
	fatal?: boolean;
}

export interface SimConfig {
	title: string;
	description: string;
	variables: SimVariable[];
	items: SimItem[];
	reference: SimReference | null;
	limits: SimLimit[];
	levels: SimLevel[];
	graph: SimGraph;
	display: Record<DisplayKey, boolean>;
	precision: { mode: "decimals" | "significant"; digits: number } | null;
	animation: SimAnimation | null;
	collapsed: boolean;
	problems: SimProblem[];
	// Settings this version doesn't know, as paths ("graph.foo"). They are kept, never removed.
	unknown: string[];
}

type Path = (string | number)[];
type Raw = Record<string, unknown>;

const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const within = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value));
const own = (raw: Raw, key: string): unknown => (Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined);

// ---------------------------------------------------------------- YAML

const YAML_ERRORS: Record<string, MessageKey> = {
	TAB_AS_INDENT: "sim.yaml.tab",
	BAD_INDENT: "sim.yaml.indent",
	DUPLICATE_KEY: "sim.yaml.duplicate",
	BLOCK_AS_IMPLICIT_KEY: "sim.yaml.colon",
	MULTILINE_IMPLICIT_KEY: "sim.yaml.missingColon",
	MISSING_CHAR: "sim.yaml.missingChar",
	BAD_SCALAR_START: "sim.yaml.quote",
	BAD_DQ_ESCAPE: "sim.yaml.escape",
	UNEXPECTED_TOKEN: "sim.yaml.unexpected",
};

export interface ReadYaml {
	doc: Document;
	raw: Raw | null;
	problems: SimProblem[];
	lineOf(path: Path): number | undefined;
}

export function readYaml(source: string): ReadYaml {
	const lines = new LineCounter();
	const text = source.length > LIMITS.source ? "" : source;
	const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, strict: true, uniqueKeys: true });
	const problems: SimProblem[] = [];
	const problem = (key: MessageKey, line?: number) => problems.push({ key, line, severity: "error", fatal: true });
	if (source.length > LIMITS.source) {
		problem("sim.yaml.tooLong");
	}
	for (const error of doc.errors.slice(0, 3)) {
		problem(YAML_ERRORS[error.code] ?? "sim.yaml.other", lines.linePos(error.pos[0]).line);
	}
	let raw: Raw | null = null;
	if (problems.length === 0) {
		try {
			const value: unknown = doc.toJS({ maxAliasCount: 50 });
			if (value === null || value === undefined) {
				problem("sim.yaml.empty");
			} else if (isRaw(value) && isMap(doc.contents)) {
				raw = value;
			} else {
				problem("sim.yaml.notMap", 1);
			}
		} catch {
			problem("sim.yaml.other");
		}
	}
	const lineOf = (path: Path): number | undefined => {
		for (let length = path.length; length > 0; length -= 1) {
			const node: unknown = doc.getIn(path.slice(0, length), true);
			if (isNode(node) && node.range) {
				return lines.linePos(node.range[0]).line;
			}
		}
		return undefined;
	};
	return { doc, raw, problems, lineOf };
}

// ---------------------------------------------------------------- the configuration

// A number, or a formula of constants such as "pi/2" or "2*pi".
export function constantValue(value: unknown): number | null {
	if (typeof value === "number") {
		return Number.isFinite(value) ? value : null;
	}
	if (typeof value !== "string" || !value.trim()) {
		return null;
	}
	try {
		const text = /^[-+\d.,eE\s]+$/.test(value) ? value.replace(/,(?=\d{3}(?:\D|$))/g, "") : value;
		const slots = new Slots([]);
		const fn = compile(parseFormulaSource(text).expr, slots);
		const result = run(fn, new EvalContext(slots.size, 10_000));
		return result.issue ? null : result.value;
	} catch {
		return null;
	}
}

// Removes the tail of floating point: 0.30000000000000004 → 0.3.
export function tidy(value: number): number {
	return Number(value.toPrecision(14));
}

// The value closest to `value`; the first of two equally close.
export function nearestOf(values: readonly number[], value: number, distance = (a: number, b: number) => Math.abs(a - b)): number {
	return values.reduce((best, each) => (distance(each, value) < distance(best, value) ? each : best));
}

function niceStep(span: number): number {
	const rough = span / 100;
	const size = Math.pow(10, Math.floor(Math.log10(rough)));
	const ratio = rough / size;
	return tidy((ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10) * size);
}

const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla)\([\d\s,.%/]+\)|var\(--[\w-]+\))$/i;

export function isColor(value: string): boolean {
	return COLOR.test(value.trim());
}

export function parseSimulation(source: string): SimConfig {
	const yaml = readYaml(source);
	return new ConfigReader(yaml).read();
}

class ConfigReader {
	private readonly problems: SimProblem[];
	private readonly unknown: string[] = [];
	private unknownAt: Path | null = null;

	constructor(private readonly yaml: ReadYaml) {
		this.problems = [...yaml.problems];
	}

	private report(severity: SimProblem["severity"], path: Path, key: MessageKey, params?: SimProblem["params"]) {
		this.problems.push({ key, params, line: this.yaml.lineOf(path), severity });
	}

	private wrongValue(path: Path, value: unknown) {
		this.report("error", path, "sim.error.value", { path: path.join("."), value: typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "…" });
	}

	private text(raw: Raw, key: string, path: Path): string {
		const value = own(raw, key);
		if (value === undefined || value === null) {
			return "";
		}
		if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
			this.wrongValue([...path, key], value);
			return "";
		}
		return String(value).trim();
	}

	private bool<T extends boolean | null>(raw: Raw, key: string, path: Path, fallback: T): boolean | T {
		const value = own(raw, key);
		if (value === undefined || value === null) {
			return fallback;
		}
		if (typeof value === "boolean") {
			return value;
		}
		this.wrongValue([...path, key], value);
		return fallback;
	}

	private number<T extends number | null>(raw: Raw, key: string, path: Path, fallback: T): number | T {
		const value = own(raw, key);
		if (value === undefined || value === null || value === "") {
			return fallback;
		}
		const number = constantValue(value);
		if (number === null) {
			this.wrongValue([...path, key], value);
			return fallback;
		}
		return number;
	}

	private choice<T extends string>(raw: Raw, key: string, path: Path, choices: readonly T[], fallback: T, aliases: Record<string, T> = {}): T {
		const value = own(raw, key);
		if (value === undefined || value === null || value === "") {
			return fallback;
		}
		const text = typeof value === "string" ? value.trim() : "";
		const found = choices.find((choice) => choice.toLowerCase() === text.toLowerCase()) ?? aliases[text.toLowerCase()];
		if (!found) {
			this.report("error", [...path, key], "sim.error.choice", { path: [...path, key].join("."), value: typeof value === "object" ? "…" : text || JSON.stringify(value), choices: choices.join(" / ") });
			return fallback;
		}
		return found;
	}

	private scale(raw: Raw, key: string, path: Path, fallback: ScaleType = "linear"): ScaleType {
		return this.choice(raw, key, path, SCALE_TYPES, fallback, { log: "logarithmic" });
	}

	// A section that must be a map: { … }.
	private section(raw: Raw, key: Section): Raw | null {
		const value = own(raw, key);
		if (value === undefined || value === null) {
			return null;
		}
		if (isRaw(value)) {
			this.known(value, key, [key]);
			return value;
		}
		if (typeof value !== "boolean") {
			this.wrongValue([key], value);
		}
		return null;
	}

	private known(raw: Raw, section: Section, path: Path) {
		for (const key of Object.keys(raw)) {
			if (!isKnown(section, key)) {
				this.unknownAt ??= [...path, key];
				this.unknown.push([...path, key].join("."));
			}
		}
	}

	read(): SimConfig {
		const raw = this.yaml.raw ?? {};
		this.known(raw, "", []);
		const variables = this.variables(raw);
		const names = new Set(variables.map((variable) => variable.name));
		const animationRaw = this.section(raw, "animation");
		const animation = this.animation(raw, animationRaw, variables);
		const graphRaw = this.section(raw, "graph") ?? {};
		const items = this.items(raw, graphRaw, names);
		const reference = this.reference(raw, names);
		const limits = this.limits(raw, names);
		const levels = this.levels(raw, names, [...limits, ...(reference ? [reference] : [])]);
		if (this.yaml.raw) {
			if (variables.length === 0) {
				this.report("error", ["variables"], "sim.error.noVariables");
			}
			if (items.length === 0) {
				this.report("error", [], "sim.error.noFormula");
			}
		}
		const displayRaw = this.section(raw, "display") ?? {};
		const display = { ...DISPLAY_DEFAULTS };
		for (const key of DISPLAY_KEYS) {
			display[key] = this.bool(displayRaw, key, ["display"], DISPLAY_DEFAULTS[key]);
		}
		const digits = this.number(displayRaw, "precision", ["display"], null);
		// Never in silence: a misspelt setting would look like one that doesn't work.
		if (this.bool(graphRaw, "levelFill", ["graph"], false) && levels.length === 0) {
			this.report("warning", ["graph", "levelFill"], "sim.error.levelFill");
		}
		if (this.unknownAt) {
			this.report("warning", this.unknownAt, "sim.error.unknownSettings", { names: this.unknown.join(", ") });
		}
		const mode = this.choice(displayRaw, "precisionMode", ["display"], PRECISION_MODES, "decimals");
		return {
			title: this.text(raw, "title", []),
			description: this.text(raw, "description", []),
			variables,
			items,
			reference,
			limits,
			levels,
			graph: this.graph(raw, graphRaw, variables, animation, reference),
			display,
			precision: digits === null ? null : { mode, digits: Math.max(mode === "significant" ? 1 : 0, within(Math.round(digits), LIMITS.precision)) },
			animation,
			collapsed: this.bool(raw, "collapsed", [], false),
			problems: this.problems,
			unknown: this.unknown,
		};
	}

	// ---- variables

	private variables(raw: Raw): SimVariable[] {
		const value = own(raw, "variables");
		if (value === undefined || value === null) {
			return [];
		}
		const entries: { key: string; raw: unknown; path: Path }[] = [];
		if (Array.isArray(value)) {
			value.forEach((each: unknown, index) => {
				const name = isRaw(each) ? own(each, "name") : null;
				if (typeof name === "string" && name.trim()) {
					entries.push({ key: name.trim(), raw: each, path: ["variables", index] });
				} else {
					this.report("error", ["variables", index], "sim.error.variableName", { name: `#${index + 1}` });
				}
			});
		} else if (isRaw(value)) {
			for (const key of Object.keys(value)) {
				entries.push({ key, raw: value[key], path: ["variables", key] });
			}
		} else {
			this.wrongValue(["variables"], value);
		}
		if (entries.length > LIMITS.variables) {
			this.report("error", ["variables"], "sim.error.tooMany", { what: "variables", max: LIMITS.variables });
			entries.length = LIMITS.variables;
		}
		const found: SimVariable[] = [];
		for (const entry of entries) {
			const name = canonicalName(entry.key);
			if (!isValidName(entry.key)) {
				this.report("error", entry.path, "sim.error.variableName", { name: entry.key });
				continue;
			}
			if (found.some((variable) => variable.name === name)) {
				this.report("error", entry.path, "sim.error.variableTwice", { name: entry.key });
				continue;
			}
			found.push(this.variable(entry.key, name, entry.raw, entry.path));
		}
		return found;
	}

	private variable(key: string, name: string, value: unknown, path: Path): SimVariable {
		let raw: Raw = {};
		if (isRaw(value)) {
			raw = value;
			this.known(raw, "variables", path);
		} else if (value !== null && value !== undefined) {
			// "n: 10" is a variable with only a starting value.
			const number = constantValue(value);
			if (number === null) {
				this.wrongValue(path, value);
			} else {
				raw = { default: number };
			}
		}
		const scale = this.scale(raw, "scale", path);
		const integer = this.bool(raw, "integer", path, false);
		const given = this.number(raw, "default", path, null);
		let min = this.number(raw, "min", path, null) ?? (scale === "logarithmic" ? (given && given > 0 ? given / 100 : 1) : given !== null && given < 0 ? 2 * given : 0);
		let max = this.number(raw, "max", path, null) ?? (scale === "logarithmic" ? min * 10_000 : given !== null && given > min ? min + 2 * (given - min) : min + 10);
		if (integer) {
			min = Math.ceil(min);
			max = Math.floor(max);
		}
		if (!(min < max)) {
			this.report("error", path, "sim.error.range", { name: key, min, max });
			max = min + (integer ? 1 : Math.max(1, Math.abs(min)));
		}
		let usable = scale;
		if (scale === "logarithmic" && min <= 0) {
			this.report("error", path, "sim.error.logRange", { name: key, min });
			usable = "linear";
		}
		let step = this.number(raw, "step", path, null);
		if (step !== null && step <= 0) {
			this.wrongValue([...path, "step"], step);
			step = null;
		}
		step ??= niceStep(max - min);
		if (integer) {
			step = Math.max(1, Math.round(step));
		}
		const fit = (number: number) => Math.min(max, Math.max(min, integer ? Math.round(number) : number));
		if (given !== null && (given < min || given > max)) {
			this.report("warning", [...path, "default"], "sim.error.defaultRange", { name: key, value: given });
		}
		const presets: number[] = [];
		const presetLabels: string[] = [];
		const rawPresets = own(raw, "presets");
		if (Array.isArray(rawPresets)) {
			rawPresets.slice(0, LIMITS.presets).forEach((each: unknown, index) => {
				// "206", or "{value: 206, label: Steel}".
				const place = [...path, "presets", index];
				if (isRaw(each)) {
					this.known(each, "presets", place);
				}
				const number = constantValue(isRaw(each) ? own(each, "value") : each);
				if (number === null) {
					this.wrongValue(place, isRaw(each) ? own(each, "value") : each);
				} else if (number < min || number > max) {
					this.report("warning", [...path, "presets", index], "sim.error.presetRange", { name: key, value: number });
				} else {
					presets.push(fit(number));
					presetLabels.push(isRaw(each) ? this.text(each, "label", place) : "");
				}
			});
		} else if (rawPresets !== undefined && rawPresets !== null) {
			this.wrongValue([...path, "presets"], rawPresets);
		}
		let presetOnly = this.bool(raw, "presetOnly", path, false);
		if (presetOnly && presets.length === 0) {
			this.report("error", [...path, "presetOnly"], "sim.error.presetOnly", { name: key });
			presetOnly = false;
		}
		let start = fit(given ?? min);
		if (presetOnly) {
			const nearest = nearestOf(presets, start);
			if (given !== null && given >= min && given <= max && nearest !== start) {
				this.report("warning", [...path, "default"], "sim.error.defaultPreset", { name: key, value: given, used: nearest });
			}
			start = nearest;
		}
		const digits = this.number(raw, "digits", path, null);
		return {
			key,
			name,
			latex: nameLatex(name),
			label: this.text(raw, "label", path),
			min,
			max,
			default: start,
			step,
			unit: this.text(raw, "unit", path),
			digits: digits === null ? null : within(Math.round(digits), LIMITS.digits),
			integer,
			scale: usable,
			presets,
			presetLabels,
			presetOnly,
			control: this.choice(raw, "control", path, CONTROL_TYPES, "both"),
		};
	}

	// ---- formulas

	private formula(value: unknown, path: Path, names: ReadonlySet<string>): Pick<SimItem, "source" | "syntax" | "expr" | "issue" | "symbol"> {
		const source = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
		if (!source) {
			if (value !== undefined && value !== null && value !== "") {
				this.wrongValue(path, value);
			}
			return { source, syntax: "text", expr: null, issue: { code: "incomplete" } };
		}
		// "\frac" in double quotes is a form feed and "rac": single quotes keep LaTeX as it is.
		// eslint-disable-next-line no-control-regex -- control characters are what is looked for
		if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(String(value))) {
			this.report("error", path, "sim.error.latexQuotes");
			return { source, syntax: "latex", expr: null, issue: { code: "syntax", params: { detail: "\"\\…\"" } } };
		}
		try {
			const parsed = parseFormulaSource(source, names);
			const missing = freeVariables(parsed.expr).filter((name) => !names.has(name) && name !== "e");
			if (missing.length > 0) {
				this.report("error", path, "sim.error.undefined", { names: missing.join(", ") });
				return { source, syntax: parsed.syntax, symbol: parsed.symbol, expr: null, issue: { code: "undefined", params: { name: missing.join(", ") } } };
			}
			return { source, syntax: parsed.syntax, symbol: parsed.symbol, expr: parsed.expr };
		} catch (error) {
			const issue: Issue = error instanceof CalcError ? error.issue : { code: "syntax", params: { detail: source.slice(0, 20) } };
			this.report("error", path, "sim.error.formula", { path: path.join("."), issue: JSON.stringify(issue) });
			return { source, syntax: "text", expr: null, issue };
		}
	}

	private color(raw: Raw, path: Path, fallback: string): string {
		const color = this.text(raw, "color", path);
		if (color && !isColor(color)) {
			this.wrongValue([...path, "color"], color);
			return fallback;
		}
		return color || fallback;
	}

	private style(raw: Raw, path: Path, slot: number): Pick<SimItem, "type" | "color" | "lineStyle" | "lineWidth"> {
		return {
			type: this.choice(raw, "type", path, SERIES_TYPES, "line"),
			color: this.color(raw, path, `var(--mle-sim-series-${(slot % 8) + 1})`),
			lineStyle: this.choice(raw, "lineStyle", path, LINE_STYLES, "solid"),
			lineWidth: within(this.number(raw, "lineWidth", path, DEFAULTS.lineWidth), LIMITS.lineWidth),
		};
	}

	private items(raw: Raw, graphRaw: Raw, names: ReadonlySet<string>): SimItem[] {
		const items: SimItem[] = [];
		const main = own(raw, "formula");
		if (main !== undefined && main !== null && main !== "") {
			items.push({
				label: this.text(raw, "label", []),
				...this.formula(main, ["formula"], names),
				unit: this.text(raw, "unit", []),
				...this.style(graphRaw, ["graph"], 0),
				series: null,
			});
		}
		const series = own(raw, "series");
		if (Array.isArray(series)) {
			if (series.length > LIMITS.series) {
				this.report("error", ["series"], "sim.error.tooMany", { what: "series", max: LIMITS.series });
			}
			series.slice(0, LIMITS.series).forEach((each: unknown, index) => {
				const path = ["series", index];
				// "- x^2" is a formula alone.
				const entry: Raw = isRaw(each) ? each : { formula: each };
				this.known(entry, "series", path);
				const formula = own(entry, "formula");
				if (formula === undefined || formula === null || formula === "") {
					this.report("error", path, "sim.error.seriesFormula", { n: index + 1 });
				}
				items.push({
					label: this.text(entry, "label", path),
					...this.formula(formula, [...path, "formula"], names),
					unit: this.text(entry, "unit", path) || this.text(raw, "unit", []),
					...this.style(entry, path, items.length),
					series: index,
				});
			});
		} else if (series !== undefined && series !== null) {
			this.wrongValue(["series"], series);
		}
		return items;
	}

	private reference(raw: Raw, names: ReadonlySet<string>): SimReference | null {
		const value = own(raw, "reference");
		if (value === undefined || value === null) {
			return null;
		}
		const section = isRaw(value) ? value : { value };
		if (isRaw(value)) {
			this.known(value, "reference", ["reference"]);
		}
		const given = own(section, "value");
		if (given === undefined || given === null || given === "") {
			return null;
		}
		const { source, expr, issue } = this.formula(given, isRaw(value) ? ["reference", "value"] : ["reference"], names);
		return { label: this.text(section, "label", ["reference"]), source, expr, issue };
	}

	private limits(raw: Raw, names: ReadonlySet<string>): SimLimit[] {
		const value = own(raw, "limits");
		if (value === undefined || value === null) {
			return [];
		}
		if (!Array.isArray(value)) {
			this.report("error", ["limits"], "sim.error.limitsList");
			return [];
		}
		if (value.length > LIMITS.limits) {
			this.report("error", ["limits"], "sim.error.tooMany", { what: "limits", max: LIMITS.limits });
		}
		return value.slice(0, LIMITS.limits).map((each: unknown, index) => {
			const path = ["limits", index];
			const entry: Raw = isRaw(each) ? each : {};
			this.known(entry, "limits", path);
			const given = own(entry, "value");
			if (given === undefined || given === null || given === "") {
				this.report("error", path, "sim.error.limitValue", { n: index + 1 });
			}
			const { source, expr, issue } = this.formula(given, [...path, "value"], names);
			return {
				label: this.text(entry, "label", path),
				source,
				expr,
				issue,
				color: this.color(entry, path, "var(--mle-sim-limit)"),
				lineStyle: this.choice(entry, "lineStyle", path, LINE_STYLES, "dashed"),
				lineWidth: within(this.number(entry, "lineWidth", path, DEFAULTS.limitWidth), LIMITS.lineWidth),
				fill: this.choice(entry, "fill", path, LIMIT_FILLS, "none"),
			};
		});
	}

	// `named`: the limits and the reference, whose names stand for their values.
	private levels(raw: Raw, names: ReadonlySet<string>, named: readonly (SimLimit | SimReference)[]): SimLevel[] {
		const value = own(raw, "levels");
		if (value === undefined || value === null) {
			return [];
		}
		if (!Array.isArray(value)) {
			this.report("error", ["levels"], "sim.error.levelsList");
			return [];
		}
		if (value.length > LIMITS.levels) {
			this.report("error", ["levels"], "sim.error.tooMany", { what: "levels", max: LIMITS.levels });
		}
		return value.slice(0, LIMITS.levels).map((each: unknown, index) => {
			const path = ["levels", index];
			const entry: Raw = isRaw(each) ? each : {};
			if (!isRaw(each)) {
				this.wrongValue(path, each);
			}
			this.known(entry, "levels", path);
			const bound = (key: "min" | "max"): SimBound | null => {
				const given = own(entry, key);
				if (given === undefined || given === null || given === "") {
					return null;
				}
				const text = typeof given === "string" ? given.trim() : "";
				const other = text && !names.has(canonicalName(text)) ? named.find((each) => each.label === text) : undefined;
				const { source, expr, issue } = other ?? this.formula(given, [...path, key], names);
				return { source, expr, issue };
			};
			const level: SimLevel = { label: this.text(entry, "label", path), min: bound("min"), max: bound("max"), color: this.color(entry, path, "") };
			// Only the last one may be for the rest. Without its condition any other (or one whose condition
			// was written in a way that isn't known) would fit every result, and tell that all is well.
			if (!level.min && !level.max && (index < Math.min(value.length, LIMITS.levels) - 1 || Object.keys(entry).some((key) => !isKnown("levels", key)))) {
				this.report("error", path, "sim.error.levelCondition", { n: index + 1 });
				level.max = { source: "", expr: null, issue: { code: "incomplete" } };
			}
			return level;
		});
	}

	// ---- graph and animation

	private variableName(raw: Raw, key: string, path: Path, variables: SimVariable[]): string | null {
		const text = this.text(raw, key, path);
		if (!text) {
			return null;
		}
		const name = canonicalName(text);
		if (!variables.some((variable) => variable.name === name)) {
			this.report("error", [...path, key], "sim.error.unknownVariable", { path: [...path, key].join("."), name: text });
			return null;
		}
		return name;
	}

	private animation(raw: Raw, section: Raw | null, variables: SimVariable[]): SimAnimation | null {
		const enabled = section ? this.bool(section, "enabled", ["animation"], true) : own(raw, "animation") === true;
		if (!enabled || variables.length === 0) {
			return null;
		}
		const own_ = section ?? {};
		const x = this.graphVariable(raw, variables);
		return {
			variable: this.variableName(own_, "variable", ["animation"], variables) ?? x ?? variables[0].name,
			duration: within(this.number(own_, "duration", ["animation"], DEFAULTS.duration), LIMITS.duration),
			loop: this.bool(own_, "loop", ["animation"], true),
			speed: within(this.number(own_, "speed", ["animation"], DEFAULTS.speed), LIMITS.speed),
		};
	}

	private graphVariable(raw: Raw, variables: SimVariable[]): string | null {
		const graph = own(raw, "graph");
		const x = isRaw(graph) ? own(graph, "x") : null;
		const name = typeof x === "string" ? canonicalName(x) : null;
		return variables.some((variable) => variable.name === name) ? name : null;
	}

	private graph(raw: Raw, section: Raw, variables: SimVariable[], animation: SimAnimation | null, reference: SimReference | null): SimGraph {
		const path = ["graph"];
		const x = this.variableName(section, "x", path, variables) ?? animation?.variable ?? variables[0]?.name ?? "";
		const variable = variables.find((each) => each.name === x);
		const graph: SimGraph = {
			enabled: own(raw, "graph") !== false && this.bool(section, "enabled", path, true) && Boolean(variable),
			x,
			xScale: this.scale(section, "xScale", path, variable?.scale ?? "linear"),
			yScale: this.scale(section, "yScale", path),
			xLabel: this.text(section, "xLabel", path) || variable?.label || variable?.key || "",
			yLabel: this.text(section, "yLabel", path),
			xUnit: this.text(section, "xUnit", path) || variable?.unit || "",
			yUnit: this.text(section, "yUnit", path) || this.text(raw, "unit", []),
			xMin: this.number(section, "xMin", path, null),
			xMax: this.number(section, "xMax", path, null),
			yMin: this.number(section, "yMin", path, null),
			yMax: this.number(section, "yMax", path, null),
			height: within(this.number(section, "height", path, DEFAULTS.height), LIMITS.height),
			points: Math.round(this.number(section, "points", path, DEFAULTS.points)),
			legend: this.bool(section, "legend", path, null),
			grid: this.bool(section, "grid", path, true),
			referenceLine: this.bool(section, "referenceLine", path, reference !== null),
			currentPoint: this.bool(section, "currentPoint", path, true),
			currentLine: this.bool(section, "currentLine", path, true),
			levelFill: this.bool(section, "levelFill", path, false),
			zoom: this.bool(section, "zoom", path, true),
		};
		if (graph.points < 2 || graph.points > LIMITS.points) {
			this.report("warning", [...path, "points"], "sim.error.points", { max: LIMITS.points });
			graph.points = Math.min(LIMITS.points, Math.max(2, graph.points));
		}
		const low = graph.xMin ?? variable?.min ?? 0;
		const high = graph.xMax ?? variable?.max ?? 1;
		if (low >= high) {
			this.report("error", [...path, "xMin"], "sim.error.axisRange", { axis: "x" });
			graph.xMin = graph.xMax = null;
		}
		if (graph.xScale === "logarithmic" && (graph.xMin ?? variable?.min ?? 0) <= 0) {
			this.report("error", [...path, "xScale"], "sim.error.logAxis", { axis: "x" });
			graph.xScale = "linear";
		}
		if (graph.yMin !== null && graph.yMax !== null && graph.yMin >= graph.yMax) {
			this.report("error", [...path, "yMin"], "sim.error.axisRange", { axis: "y" });
			graph.yMin = graph.yMax = null;
		}
		if (graph.yScale === "logarithmic" && ((graph.yMin !== null && graph.yMin <= 0) || (graph.yMax !== null && graph.yMax <= 0))) {
			this.report("error", [...path, "yScale"], "sim.error.logAxis", { axis: "y" });
			graph.yMin = graph.yMax = null;
		}
		return graph;
	}
}
