// A running simulation: the current values of its variables and everything calculated from them. The
// values are only a state of the display; the note keeps the starting values. No Obsidian imports
// (tests/unit/simulation-config.test.ts).

import { formatNumber, type NumberFormat } from "../calc/format";
import type { Expr } from "../calc/latex-parser";
import { compile, EvalContext, type NumberFunction, type NumberResult, run, Slots } from "./compile";
import { nearestOf, type SimBound, type SimConfig, type SimItem, type SimLevel, type SimVariable, tidy } from "./config";
import { toLatex } from "./expression";
import { allowedRange, type AxisScale, axisScale, type CurvePoint, type LevelBounds, levelIndex, pointsFor, samplePositions } from "./plot";

export interface ItemResult {
	item: SimItem;
	result: NumberResult | null;
	reference: NumberResult | null;
	// Result − reference; its size relative to the reference; result ÷ reference. NaN when undefined.
	error: number;
	relativeError: number;
	achievementRate: number;
	// What the result means; null when nothing fits or there is no result.
	level: SimLevel | "unknown" | null;
}

export class SimulationModel {
	readonly ctx: EvalContext;
	private readonly slots: Slots;
	private readonly functions: (NumberFunction | null)[];
	private readonly referenceFunction: NumberFunction | null;
	private readonly limitFunctions: (NumberFunction | null)[];
	private readonly levelFunctions: { min: NumberFunction | null; max: NumberFunction | null }[];
	private readonly scales = new Map<string, AxisScale>();
	// The values of variables that take only their presets, in rising order.
	private readonly choices = new Map<string, number[]>();

	constructor(readonly config: SimConfig) {
		this.slots = new Slots(config.variables.map((variable) => variable.name));
		const read = (expr: Expr | null) => (expr ? compile(expr, this.slots) : null);
		this.functions = config.items.map((item) => read(item.expr));
		this.referenceFunction = read(config.reference?.expr ?? null);
		this.limitFunctions = config.limits.map((limit) => read(limit.expr));
		this.levelFunctions = config.levels.map(({ min, max }) => ({ min: read(min?.expr ?? null), max: read(max?.expr ?? null) }));
		this.ctx = new EvalContext(this.slots.size);
		for (const variable of config.variables) {
			this.scales.set(variable.name, axisScale(variable.scale, variable.min, variable.max));
			if (variable.presetOnly) {
				this.choices.set(variable.name, [...new Set(variable.presets)].sort((a, b) => a - b));
			}
		}
		this.reset();
	}

	variable(name: string): SimVariable | undefined {
		return this.config.variables.find((variable) => variable.name === name);
	}

	get(name: string): number {
		const slot = this.slots.get(name);
		return slot === undefined ? Number.NaN : this.ctx.values[slot];
	}

	// How many values a variable has that takes only its presets; null for any other.
	choiceCount(name: string): number | null {
		return this.choices.get(name)?.length ?? null;
	}

	// The preset closest on the variable's own scale.
	private nearestChoice(name: string, choices: readonly number[], value: number): number {
		const scale = this.scales.get(name);
		return nearestOf(choices, value, (a, b) => (scale ? Math.abs(scale.position(a) - scale.position(b)) : Math.abs(a - b)));
	}

	// Sets a value, kept within the variable's limits and, if it takes only those, on a preset. Returns the value used.
	set(name: string, value: number): number {
		const variable = this.variable(name);
		const slot = this.slots.get(name);
		if (!variable || slot === undefined || !Number.isFinite(value)) {
			return this.get(name);
		}
		const whole = variable.integer ? Math.round(value) : value;
		const inside = Math.min(variable.max, Math.max(variable.min, whole));
		const choices = this.choices.get(name);
		const fitted = choices ? this.nearestChoice(name, choices, inside) : inside;
		this.ctx.values[slot] = fitted;
		return fitted;
	}

	reset() {
		for (const variable of this.config.variables) {
			this.set(variable.name, variable.default);
		}
	}

	isAtDefaults(): boolean {
		return this.config.variables.every((variable) => this.get(variable.name) === variable.default);
	}

	// A variable's place on its slider, 0…1, following its scale. Presets alone are evenly spaced.
	position(name: string, value = this.get(name)): number {
		const choices = this.choices.get(name);
		if (choices) {
			return choices.length > 1 ? choices.indexOf(this.nearestChoice(name, choices, value)) / (choices.length - 1) : 0;
		}
		return this.scales.get(name)?.position(value) ?? 0;
	}

	// The value at a place on the slider, on the variable's steps.
	valueAt(name: string, position: number, onSteps = true): number {
		const variable = this.variable(name);
		const scale = this.scales.get(name);
		if (!variable || !scale) {
			return Number.NaN;
		}
		const choices = this.choices.get(name);
		if (choices) {
			// Equal shares of the way, so an animation stays equally long on each.
			return choices[Math.min(choices.length - 1, Math.max(0, Math.floor(position * choices.length)))];
		}
		if (position <= 0) {
			return variable.min;
		}
		if (position >= 1) {
			return variable.max;
		}
		const exact = scale.value(position);
		if (variable.integer && variable.scale === "logarithmic") {
			return Math.round(exact);
		}
		if (!onSteps) {
			return variable.integer ? Math.round(exact) : exact;
		}
		if (variable.scale === "logarithmic") {
			// Steps of a logarithmic slider follow the value's size: three digits.
			return Number(exact.toPrecision(3));
		}
		return Math.min(variable.max, tidy(variable.min + Math.round((exact - variable.min) / variable.step) * variable.step));
	}

	// ---- results

	results(): ItemResult[] {
		this.ctx.refill();
		const reference = this.referenceFunction ? run(this.referenceFunction, this.ctx) : null;
		const values = this.functions.map((fn) => (fn ? run(fn, this.ctx) : null));
		const bounds = this.levelBounds();
		return this.config.items.map((item, index) => {
			const result = values[index];
			const at = result && !result.issue ? levelIndex(result.value, bounds) : null;
			const usable = result && !result.issue && reference && !reference.issue;
			const error = usable ? result.value - reference.value : Number.NaN;
			return {
				item,
				result,
				reference,
				error,
				relativeError: usable && reference.value !== 0 ? Math.abs(error / reference.value) : Number.NaN,
				achievementRate: usable && reference.value !== 0 ? result.value / reference.value : Number.NaN,
				level: typeof at === "number" ? this.config.levels[at] : at,
			};
		});
	}

	// The thresholds at the current values of the variables.
	levelBounds(): LevelBounds[] {
		this.ctx.refill();
		const read = (bound: SimBound | null, fn: NumberFunction | null): number | null => {
			if (!bound) {
				return null;
			}
			const result = fn ? run(fn, this.ctx) : null;
			return result && !result.issue ? result.value : Number.NaN;
		};
		return this.config.levels.map(({ min, max }, index) => ({ min: read(min, this.levelFunctions[index].min), max: read(max, this.levelFunctions[index].max) }));
	}

	// Whether the levels colour the graph, in place of the range that the limits allow.
	get fillsLevels(): boolean {
		return this.config.graph.levelFill && this.config.levels.length > 0;
	}

	// ---- the graph

	// Calculates with the horizontal axis's variable at `x`, the others as they are.
	private at<T>(x: number, read: () => T): T {
		const slot = this.slots.get(this.config.graph.x);
		if (slot === undefined) {
			return read();
		}
		const current = this.ctx.values[slot];
		this.ctx.values[slot] = x;
		try {
			return read();
		} finally {
			this.ctx.values[slot] = current;
		}
	}

	valuesAt(x: number): number[] {
		this.ctx.refill();
		return this.at(x, () => this.functions.map((fn) => (fn ? run(fn, this.ctx).value : Number.NaN)));
	}

	referenceAt(x: number): number {
		return this.at(x, () => (this.referenceFunction ? run(this.referenceFunction, this.ctx).value : Number.NaN));
	}

	private usesAxis(expr: Expr | null | undefined): boolean {
		return Boolean(expr) && JSON.stringify(expr).includes(`"name":${JSON.stringify(this.config.graph.x)}`);
	}

	get referenceMoves(): boolean {
		return this.usesAxis(this.config.reference?.expr);
	}

	// The allowed values at the current values of the variables. Null: the formula can't be used.
	limitValues(): (NumberResult | null)[] {
		this.ctx.refill();
		return this.limitFunctions.map((fn) => (fn ? run(fn, this.ctx) : null));
	}

	// The range that the limits allow together, as in plot.ts.
	allowedRange(values = this.limitValues()) {
		return allowedRange(this.config.limits.map(({ fill }, index) => ({ fill, value: values[index] && !values[index].issue ? values[index].value : Number.NaN })));
	}

	// Whether a limit, or the area of a level, changes with the variable on the horizontal axis.
	get limitsMove(): boolean {
		return this.config.limits.some((limit) => this.usesAxis(limit.expr)) || (this.fillsLevels && this.config.levels.some(({ min, max }) => this.usesAxis(min?.expr) || this.usesAxis(max?.expr)));
	}

	// A curve per item (empty when its formula can't be used). `tooHeavy` when the calculation was cut
	// short.
	curves(scale: AxisScale): { curves: CurvePoint[][]; tooHeavy: boolean } {
		const { graph, items } = this.config;
		const integer = this.variable(graph.x)?.integer ?? false;
		let tooHeavy = false;
		this.ctx.refill();
		const curves = items.map((item, index) => {
			const fn = this.functions[index];
			if (!fn) {
				return [];
			}
			return samplePositions(scale, pointsFor(item.type, graph.points, integer), integer).map((x) => {
				const result = this.at(x, () => run(fn, this.ctx));
				tooHeavy ||= result.issue === "tooHeavy";
				return { x, y: result.value };
			});
		});
		return { curves, tooHeavy };
	}

	// ---- text

	// The value with as many digits as the variable shows.
	valueText(name: string, value = this.get(name)): string {
		const variable = this.variable(name);
		if (!variable) {
			return "";
		}
		if (variable.digits !== null && !variable.integer) {
			return value.toFixed(variable.digits);
		}
		return String(tidy(value));
	}

	// The name of the preset that has this value.
	presetLabel(name: string, value = this.get(name)): string {
		const variable = this.variable(name);
		return variable?.presets.map((preset, index) => (preset === value ? variable.presetLabels[index] : "")).find(Boolean) ?? "";
	}

	substitution(item: SimItem): string | null {
		if (!item.expr) {
			return null;
		}
		const values = new Map<string, string>();
		for (const variable of this.config.variables) {
			const value = this.get(variable.name);
			values.set(variable.name, variable.digits !== null && !variable.integer ? value.toFixed(variable.digits) : formatNumber(value, { mode: "significant", digits: 7 }).latex);
		}
		return toLatex(item.expr, { values, ownE: this.slots.get("e") !== undefined });
	}

	formulaLatex(item: SimItem): string {
		if (!item.expr) {
			return "";
		}
		const body = item.syntax === "latex" ? item.source.replace(/^[^=]*=(?!=)/, (left) => (item.symbol ? "" : left)) : toLatex(item.expr, { ownE: this.slots.get("e") !== undefined });
		return item.symbol ? `${item.symbol.latex}=${body}` : body;
	}

	numberFormat(fallback: NumberFormat): NumberFormat {
		return this.withSeparator(this.config.precision ?? fallback);
	}

	withSeparator(format: NumberFormat): NumberFormat {
		return this.config.display.thousandsSeparator ? { ...format, thousands: true } : format;
	}
}

// A share as a percentage. Close to 100 % it keeps enough digits not to read as reached.
export function percentText(share: number): string {
	if (!Number.isFinite(share)) {
		return "—";
	}
	const percent = share * 100;
	const distance = Math.abs(percent - 100);
	const decimals = percent !== 0 && Math.abs(percent) < 1 ? Math.min(12, 3 - Math.floor(Math.log10(Math.abs(percent)))) : distance > 0 && distance < 1 ? Math.min(12, 2 - Math.floor(Math.log10(distance))) : 3;
	return `${tidy(Number(percent.toFixed(decimals)))} %`;
}
