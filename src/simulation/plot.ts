// The numbers behind a graph: axes with round ticks (linear and logarithmic), the points of each
// curve, and the range that shows them. Drawing is in ui/sim-graph.ts. No Obsidian imports
// (tests/unit/simulation-config.test.ts).

import { LIMITS, type ScaleType, type SeriesType, tidy } from "./config";
import type { LimitFill } from "./spec";

export interface AxisScale {
	type: ScaleType;
	min: number;
	max: number;
	// Value → 0…1 along the axis, and back.
	position(value: number): number;
	value(position: number): number;
}

export function axisScale(type: ScaleType, min: number, max: number): AxisScale {
	if (type === "logarithmic") {
		const low = Math.log10(min);
		const span = Math.log10(max) - low;
		return { type, min, max, position: (value) => (Math.log10(value) - low) / span, value: (position) => Math.pow(10, low + position * span) };
	}
	const span = max - min;
	return { type, min, max, position: (value) => (value - min) / span, value: (position) => min + position * span };
}

export interface Tick {
	value: number;
	// Lines without a number, between the powers of ten.
	minor?: boolean;
}

export function linearTicks(min: number, max: number, count: number): Tick[] {
	const rough = (max - min) / Math.max(1, count);
	const size = Math.pow(10, Math.floor(Math.log10(rough)));
	const ratio = rough / size;
	const step = (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * size;
	const ticks: Tick[] = [];
	const first = Math.ceil(min / step - 1e-9);
	const last = Math.floor(max / step + 1e-9);
	for (let index = first; index <= last && ticks.length < 100; index += 1) {
		ticks.push({ value: tidy(index * step) });
	}
	return ticks;
}

export function logTicks(min: number, max: number, count: number): Tick[] {
	const low = Math.log10(min);
	const high = Math.log10(max);
	const decades = high - low;
	if (decades < 1) {
		return linearTicks(min, max, count).filter((tick) => tick.value > 0);
	}
	const every = Math.max(1, Math.ceil(decades / Math.max(1, count)));
	const ticks: Tick[] = [];
	for (let decade = Math.floor(low); decade <= Math.ceil(high); decade += 1) {
		const base = Math.pow(10, decade);
		for (const factor of decades <= 6 ? [1, 2, 5] : [1]) {
			const value = tidy(factor * base);
			if (value < min * (1 - 1e-9) || value > max * (1 + 1e-9)) {
				continue;
			}
			const labelled = factor === 1 ? decade % every === 0 : decades < 2;
			ticks.push(labelled ? { value } : { value, minor: true });
		}
	}
	return ticks;
}

export const axisTicks = (scale: AxisScale, count: number): Tick[] =>
	scale.type === "logarithmic" ? logTicks(scale.min, scale.max, count) : linearTicks(scale.min, scale.max, count);

// Five digits and more are always grouped, four only when asked for.
export function tickText(value: number, thousands = false): string {
	const size = Math.abs(value);
	if (value === 0) {
		return "0";
	}
	if (size >= 1e6 || size < 1e-3) {
		const [mantissa, exponent] = tidy(value).toExponential().split("e");
		const power = `10${superscript(Number(exponent))}`;
		return mantissa === "1" ? power : mantissa === "-1" ? `-${power}` : `${mantissa}×${power}`;
	}
	return size >= (thousands ? 1000 : 10_000) ? tidy(value).toLocaleString("en-US", { maximumFractionDigits: 6 }) : String(tidy(value));
}

const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
function superscript(value: number): string {
	return (value < 0 ? "⁻" : "") + String(Math.abs(value)).replace(/\d/g, (digit) => RAISED[Number(digit)]);
}

// Where to calculate a curve: even steps along the axis, or each whole number for a whole-number
// variable (thinned out evenly when there are too many).
export function samplePositions(scale: AxisScale, points: number, integer: boolean): number[] {
	const count = Math.min(LIMITS.points, Math.max(2, Math.round(points)));
	if (integer) {
		const first = Math.ceil(scale.min - 1e-9);
		const last = Math.floor(scale.max + 1e-9);
		if (last - first < count) {
			const all: number[] = [];
			for (let value = first; value <= last; value += 1) {
				all.push(value);
			}
			return all;
		}
	}
	const values: number[] = [];
	for (let index = 0; index < count; index += 1) {
		const exact = index === 0 ? scale.min : index === count - 1 ? scale.max : scale.value(index / (count - 1));
		const value = integer ? Math.round(exact) : exact;
		if (values.length === 0 || value > values[values.length - 1]) {
			values.push(value);
		}
	}
	return values;
}

export function pointsFor(type: SeriesType, points: number, integer: boolean): number {
	switch (type) {
		case "bar":
			return Math.min(points, integer ? LIMITS.bars : 24);
		case "scatter":
			return Math.min(points, 60);
		case "step":
			// The edges of steps are only as sharp as the points are close.
			return Math.min(LIMITS.points, Math.max(points, 600));
		default:
			return points;
	}
}

export interface CurvePoint {
	x: number;
	// NaN where the formula can't be calculated: a gap in the curve.
	y: number;
}

// a ≤ b. Equal values from different formulas may differ in the last digit.
export function atMost(a: number, b: number): boolean {
	return a <= b || a - b <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));
}

// What all limits with a side allow together. `null`: none has a side. "unknown": one can't be
// calculated, so no range would be right. "empty": they exclude each other.
export function allowedRange(limits: readonly { fill: LimitFill; value: number }[]): { low: number; high: number } | "unknown" | "empty" | null {
	const used = limits.filter((limit) => limit.fill !== "none");
	if (used.length === 0) {
		return null;
	}
	if (used.some((limit) => !Number.isFinite(limit.value))) {
		return "unknown";
	}
	const values = (fill: LimitFill) => used.filter((limit) => limit.fill === fill).map((limit) => limit.value);
	const low = Math.max(-Infinity, ...values("above"));
	const high = Math.min(Infinity, ...values("below"));
	if (low > high && atMost(low, high)) {
		return { low: high, high };
	}
	return low > high ? "empty" : { low, high };
}

// The conditions of a level as numbers: null without one, NaN when it can't be calculated.
export interface LevelBounds {
	min: number | null;
	max: number | null;
}

// Which level a value belongs to: the first that fits, thresholds included. "unknown": a threshold
// before it can't be calculated, so naming a later one could be wrong. Everything that shows a meaning
// (result, current point, areas of the graph) asks here.
export function levelIndex(value: number, levels: readonly LevelBounds[]): number | "unknown" | null {
	for (const [index, { min, max }] of levels.entries()) {
		if (Number.isNaN(min) || Number.isNaN(max)) {
			return "unknown";
		}
		if ((min === null || atMost(min, value)) && (max === null || atMost(value, max))) {
			return index;
		}
	}
	return null;
}

export interface LevelBand {
	low: number;
	high: number;
	index: number;
}

// The parts of a range that belong to a level, from the bottom up. Between two neighbouring thresholds
// nothing changes, so one value there speaks for all.
export function levelBands(levels: readonly LevelBounds[], low: number, high: number): LevelBand[] {
	const inside = levels.flatMap(({ min, max }) => [min, max]).filter((value): value is number => value !== null && value > low && value < high);
	const cuts = [low, ...new Set(inside.sort((a, b) => a - b)), high];
	const bands: LevelBand[] = [];
	for (let at = 1; at < cuts.length; at += 1) {
		const [from, to] = [cuts[at - 1], cuts[at]];
		const index = atMost(to, from) ? null : levelIndex(from + (to - from) / 2, levels);
		if (typeof index !== "number") {
			continue;
		}
		const last = bands[bands.length - 1];
		if (last?.index === index && last.high === from) {
			last.high = to;
		} else {
			bands.push({ low: from, high: to, index });
		}
	}
	return bands;
}

// The vertical range that shows the curves. A pole (1/x, tan x) doesn't flatten everything else:
// far-off values are left outside unless they are most of the curve.
export function valueRange(curves: readonly (readonly CurvePoint[])[], type: ScaleType, include: readonly number[], fromZero: boolean): [number, number] {
	const usable = (value: number) => Number.isFinite(value) && (type === "linear" || value > 0);
	const values: number[] = [];
	for (const curve of curves) {
		for (const point of curve) {
			if (usable(point.y)) {
				values.push(point.y);
			}
		}
	}
	const extra = include.filter(usable);
	if (values.length === 0 && extra.length === 0) {
		return type === "linear" ? [0, 1] : [1, 10];
	}
	values.sort((a, b) => a - b);
	let low = Math.min(values[0] ?? Infinity, ...extra);
	let high = Math.max(values[values.length - 1] ?? -Infinity, ...extra);
	if (type === "logarithmic") {
		if (low === high) {
			return [low / 10, high * 10];
		}
		const margin = Math.pow(high / low, 0.05);
		// Not more decades than can be told apart (exp(-x^2) reaches 1e-300).
		return [Math.max(low / margin, (high / margin) * 1e-15), high * margin];
	}
	if (values.length >= 20) {
		const at = (share: number) => values[Math.round(share * (values.length - 1))];
		const middle = at(0.95) - at(0.05);
		if (middle > 0) {
			high = Math.min(high, Math.max(at(0.95) + 10 * middle, ...extra));
			low = Math.max(low, Math.min(at(0.05) - 10 * middle, ...extra));
		}
	}
	if (fromZero) {
		low = Math.min(low, 0);
		high = Math.max(high, 0);
	}
	const size = Math.max(Math.abs(low), Math.abs(high));
	if (high - low <= size * 1e-12) {
		const around = size === 0 ? 1 : size * 0.5;
		return [low - around, high + around];
	}
	const margin = (high - low) * 0.06;
	return [fromZero && low === 0 ? 0 : low - margin, fromZero && high === 0 ? 0 : high + margin];
}

// Comma-separated values, with a mark that makes Excel read the text as UTF-8.
export function toCsv(header: readonly string[], rows: readonly (readonly number[])[]): string {
	const field = (value: string) => {
		// A name that starts like a formula must not run as one in a spreadsheet.
		const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
		return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
	};
	const lines = [header.map(field).join(","), ...rows.map((row) => row.map((value) => (Number.isFinite(value) ? String(value) : "")).join(","))];
	return `\ufeff${lines.join("\r\n")}\r\n`;
}
