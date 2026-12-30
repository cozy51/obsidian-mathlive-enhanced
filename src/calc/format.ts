// Showing calculated values: rounding for display only (the calculation keeps full double
// precision), and choosing the unit a value is shown in. No Obsidian imports
// (tests/unit/calc-format.test.ts).

import type { Quantity } from "./mathjs";
import { convertTo, parseUnit, readableUnit, unitText, unitTextToLatex } from "./units";

export type RoundingMode = "significant" | "decimals";

export interface NumberFormat {
	mode: RoundingMode;
	// Significant digits (mode "significant") or digits after the decimal point ("decimals").
	digits: number;
	// 14207 as 14,207. Large numbers are then written out up to 10^12 instead of 10^6.
	thousands?: boolean;
}

export const DEFAULT_NUMBER_FORMAT: NumberFormat = { mode: "significant", digits: 4 };

export interface FormattedNumber {
	text: string;
	latex: string;
}

function trimZeros(text: string): string {
	return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

// A comma after every three digits before the decimal point.
export function groupDigits(text: string, comma = ","): string {
	const [whole, ...decimals] = text.split(".");
	return [whole.replace(/\B(?=(?:\d{3})+$)/g, comma), ...decimals].join(".");
}

export function formatNumber(value: number, format: NumberFormat = DEFAULT_NUMBER_FORMAT): FormattedNumber {
	if (!Number.isFinite(value)) {
		return { text: String(value), latex: String(value) };
	}
	if (value === 0 || Object.is(value, -0)) {
		const zero = format.mode === "decimals" && format.digits > 0 ? `0.${"0".repeat(format.digits)}` : "0";
		return { text: zero, latex: zero };
	}
	const digits = Math.max(0, Math.min(15, Math.round(format.digits)));
	const exponent = Math.floor(Math.log10(Math.abs(value)));
	const plain = (text: string) => (format.thousands ? { text: groupDigits(text), latex: groupDigits(text, "{,}") } : { text, latex: text });
	const writtenOut = format.thousands ? 12 : 6;
	const scientific = (mantissaDigits: number, keepZeros: boolean) => {
		const [mantissa, exp] = value.toExponential(mantissaDigits).split("e");
		const m = keepZeros ? mantissa : trimZeros(mantissa);
		const e = Number(exp);
		return { text: `${m}×10^${e}`, latex: `${m}\\times10^{${e}}` };
	};
	if (format.mode === "significant") {
		// Digits before the decimal point are never rounded away: 61253 stays 61253 with 4
		// significant digits (not 61250, which would read as a different value). Only values
		// written with a power of ten (10^6 and more) are cut to the significant digits.
		const significant = exponent >= 0 && exponent < writtenOut ? Math.max(1, digits, exponent + 1) : Math.max(1, digits);
		const rounded = Number(value.toPrecision(significant));
		const roundedExponent = rounded === 0 ? exponent : Math.floor(Math.log10(Math.abs(rounded)));
		if (roundedExponent >= writtenOut || roundedExponent < -4) {
			return scientific(significant - 1, false);
		}
		const text = trimZeros(rounded.toFixed(Math.max(0, significant - 1 - roundedExponent)));
		return plain(text === "-0" ? "0" : text);
	}
	if (Math.abs(value) >= 1e12 || Math.abs(value) < Math.pow(10, -digits) / 2) {
		return scientific(Math.max(digits, 1), true);
	}
	const text = value.toFixed(digits);
	const clean = /^-0(\.0*)?$/.test(text) ? text.slice(1) : text;
	return plain(clean);
}

export interface FormattedQuantity {
	number: FormattedNumber;
	// The unit as text ("N/mm^2") and LaTeX; "" for none.
	unit: string;
	unitLatex: string;
	// The unit asked for could not be used (other dimension, or not a unit).
	unitProblem?: "mismatch" | "unknown";
}

// A value in the unit asked for, or in the units it was calculated in when none is asked for or the
// one asked for doesn't fit.
// `soft`: the unit is only a suggestion (a template's): it is used when it fits and gives a
// readable number (no powers of ten, not 0.0001), and otherwise the value is shown in its own unit, without a
// warning.
export function formatQuantity(value: Quantity, wantedUnit: string, format: NumberFormat = DEFAULT_NUMBER_FORMAT, soft = false): FormattedQuantity {
	const wanted = wantedUnit.trim();
	let problem: FormattedQuantity["unitProblem"];
	if (soft && wanted) {
		let target: Quantity | null = null;
		try {
			target = parseUnit(wanted);
		} catch {
			target = null;
		}
		const converted = target === null ? null : convertTo(value, target);
		if (converted !== null && readable(converted)) {
			return { number: formatNumber(converted, format), unit: wanted, unitLatex: unitTextToLatex(wanted) };
		}
		return formatQuantity(value, readableUnit(value), format);
	}
	if (wanted) {
		let target: Quantity | null = null;
		try {
			target = parseUnit(wanted);
		} catch {
			problem = "unknown";
		}
		if (!problem) {
			const converted = convertTo(value, target);
			if (converted !== null) {
				return { number: formatNumber(converted, format), unit: target === null ? "" : wanted, unitLatex: target === null ? "" : unitTextToLatex(wanted) };
			}
			problem = "mismatch";
		}
	}
	const unit = unitText(value);
	let shown: number;
	try {
		const own = unit ? parseUnit(unit) : null;
		shown = convertTo(value, own) ?? Number.NaN;
	} catch {
		shown = Number.NaN;
	}
	return { number: formatNumber(shown, format), unit, unitLatex: unit ? unitTextToLatex(unit) : "", unitProblem: problem };
}

export function quantityLatex(formatted: FormattedQuantity): string {
	return formatted.unitLatex ? `${formatted.number.latex}\\ ${formatted.unitLatex}` : formatted.number.latex;
}

export function quantityText(formatted: FormattedQuantity): string {
	return formatted.unit ? `${formatted.number.text} ${formatted.unit}` : formatted.number.text;
}

// A number that reads well in a suggested unit: no power of ten and not many leading zeros.
function readable(number: number): boolean {
	const size = Math.abs(number);
	return size === 0 || (size >= 1e-3 && size < 1e6);
}
