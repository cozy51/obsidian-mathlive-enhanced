// Units: reading the units people type ("N/mm^2", "N·mm", "mm²", "kN*m"), writing a unit as text and
// as LaTeX, and converting a value to a unit by its physical dimensions. A unit is only accepted when
// every part of it is in SUPPORTED_UNITS, so a typo is reported instead of read as something else.
// No Obsidian imports (tests/unit/calc-units.test.ts).

import { isUnit, math, type Quantity, type Unit } from "./mathjs";

// Each unit people may type, and math.js's name for it. Prefixes are listed out on purpose: only
// the units used in machine design (and a few in physics) are accepted.
const ATOMS: Record<string, string> = {
	// Length
	um: "um",
	"µm": "um",
	"μm": "um",
	mm: "mm",
	cm: "cm",
	m: "m",
	km: "km",
	// Force
	N: "N",
	kN: "kN",
	MN: "MN",
	// Pressure, stress
	Pa: "Pa",
	kPa: "kPa",
	MPa: "MPa",
	GPa: "GPa",
	bar: "bar",
	// Mass
	mg: "mg",
	g: "g",
	kg: "kg",
	t: "tonne",
	// Time
	ms: "ms",
	s: "s",
	min: "min",
	h: "h",
	// Angle
	rad: "rad",
	deg: "deg",
	"°": "deg",
	// Power, energy
	W: "W",
	kW: "kW",
	MW: "MW",
	J: "J",
	kJ: "kJ",
	// Frequency
	Hz: "Hz",
	kHz: "kHz",
	// Temperature (differences)
	K: "K",
	// Electricity
	V: "V",
	mV: "mV",
	kV: "kV",
	A: "A",
	mA: "mA",
	ohm: "ohm",
	"Ω": "ohm",
	// Volume
	L: "L",
	mL: "mL",
};

// Units made of others.
const COMPOSITES: Record<string, string> = {
	rpm: "1/min",
};

// For the documentation and the help: the units grouped by kind.
export const SUPPORTED_UNITS: { kind: string; units: string[] }[] = [
	{ kind: "length", units: ["µm", "mm", "cm", "m", "km"] },
	{ kind: "area", units: ["mm^2", "cm^2", "m^2"] },
	{ kind: "volume", units: ["mm^3", "cm^3", "m^3", "L", "mL"] },
	{ kind: "force", units: ["N", "kN", "MN"] },
	{ kind: "pressure", units: ["Pa", "kPa", "MPa", "GPa", "N/mm^2", "bar"] },
	{ kind: "moment", units: ["N·mm", "N·m", "kN·m"] },
	{ kind: "mass", units: ["mg", "g", "kg", "t"] },
	{ kind: "time", units: ["ms", "s", "min", "h"] },
	{ kind: "angle", units: ["deg (°)", "rad"] },
	{ kind: "power", units: ["W", "kW", "MW", "J", "kJ"] },
	{ kind: "other", units: ["Hz", "rpm (= 1/min)", "K", "V", "A", "Ω"] },
];

export class UnitError extends Error {
	constructor(
		readonly code: "unknownUnit" | "unitSyntax",
		readonly detail: string
	) {
		super(`${code}: ${detail}`);
	}
}

const SUPERSCRIPTS: Record<string, string> = {
	"⁰": "0",
	"¹": "1",
	"²": "2",
	"³": "3",
	"⁴": "4",
	"⁵": "5",
	"⁶": "6",
	"⁷": "7",
	"⁸": "8",
	"⁹": "9",
	"⁻": "-",
};

// "N·mm²" → "N*mm^2"; spaces between units mean multiplication.
export function normalizeUnitText(text: string): string {
	let result = text
		.trim()
		.replace(/[·⋅×∙•]/g, "*")
		.replace(/−/g, "-")
		.replace(/℃/g, "degC");
	result = result.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (match) => "^" + match.split("").map((char) => SUPERSCRIPTS[char]).join(""));
	result = result.replace(/\s*\^\s*/g, "^").replace(/\s*([*/()])\s*/g, "$1");
	result = result.replace(/\s+/g, "*");
	return result;
}

// Reads a unit as typed: a number with that unit's size (1 mm), a plain number for units that cancel
// out ("mm/m" is 0.001, "%" is 0.01), or null for no unit. Throws UnitError when it can't be read.
export function parseUnit(text: string): Quantity | null {
	const source = normalizeUnitText(text);
	if (!source || source === "1" || source === "-") {
		return null;
	}
	let index = 0;
	const peek = () => source[index];
	const fail = (): never => {
		throw new UnitError("unitSyntax", text);
	};

	const readExponent = (): number => {
		if (peek() !== "^") {
			return 1;
		}
		index += 1;
		let wrapped = false;
		if (peek() === "(" || peek() === "{") {
			wrapped = true;
			index += 1;
		}
		const match = /^[-+]?\d+(\.\d+)?(\/\d+)?/.exec(source.slice(index));
		if (!match) {
			fail();
		}
		index += match![0].length;
		if (wrapped) {
			if (peek() !== ")" && peek() !== "}") {
				fail();
			}
			index += 1;
		}
		const [numerator, denominator] = match![0].split("/");
		return denominator ? Number(numerator) / Number(denominator) : Number(numerator);
	};

	const readFactor = (): Quantity => {
		let base: Quantity;
		if (peek() === "(") {
			index += 1;
			base = readProduct();
			if (peek() !== ")") {
				fail();
			}
			index += 1;
		} else {
			const match = /^(?:[A-Za-zµμΩ°]+|1|%)/.exec(source.slice(index));
			if (!match) {
				fail();
			}
			index += match![0].length;
			base = atom(match![0]);
		}
		const exponent = readExponent();
		return exponent === 1 ? base : math.pow(base, exponent) as Quantity;
	};

	const readProduct = (): Quantity => {
		let value = readFactor();
		while (index < source.length && (peek() === "*" || peek() === "/")) {
			const op = peek();
			index += 1;
			const next = readFactor();
			value = (op === "*" ? math.multiply(value, next) : math.divide(value, next)) as Quantity;
		}
		return value;
	};

	const value = readProduct();
	if (index !== source.length) {
		fail();
	}
	return value;
}

function atom(name: string): Quantity {
	if (name === "1") {
		return 1;
	}
	if (name === "%") {
		return 0.01;
	}
	if (COMPOSITES[name]) {
		const unit = parseUnit(COMPOSITES[name]);
		if (unit !== null) {
			return unit;
		}
	}
	const mathName = ATOMS[name];
	if (!mathName) {
		throw new UnitError("unknownUnit", name);
	}
	return math.unit(1, mathName);
}

// Whether the text is a unit this calculator knows.
export function isKnownUnit(text: string): boolean {
	try {
		return isUnit(parseUnit(text) ?? 0) || normalizeUnitText(text) === "%";
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------- LaTeX units

// A template's unit in LaTeX ("\mathrm{N\cdot mm}", "\mathrm{MPa}\ (\mathrm{N/mm^2})") as text
// ("N·mm", "MPa"). Only the first form is kept. Returns "" when it isn't a unit this calculator knows.
export function latexUnitToText(latex: string): string {
	if (!latex.trim()) {
		return "";
	}
	// "A\ (B)": A; the part in parentheses says the same in other words.
	let text = latex.split(/\\?\s\(|\\ \(|\\quad|\\,\(/)[0];
	text = text
		.replace(/\{\}\^\{?\\circ\}?|\^\{?\\circ\}?|\\degree/g, "°")
		.replace(/\\Omega/g, "Ω")
		.replace(/\\mu\s*/g, "µ")
		.replace(/\\(?:cdot|times)/g, "·")
		.replace(/\\(?:mathrm|text|textrm|operatorname|mathit)\s*/g, "")
		.replace(/\\[,;: ]/g, " ")
		.replace(/\^\{([^{}]*)\}/g, "^$1")
		.replace(/[{}]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	text = text.replace(/\s*·\s*/g, "·");
	return isKnownUnit(text) ? text : "";
}

// A unit as typed, written in LaTeX: "N/mm^2" → "\mathrm{N/mm^{2}}".
export function unitTextToLatex(text: string): string {
	const source = text.trim();
	if (!source) {
		return "";
	}
	let latex = source
		.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (match) => "^" + match.split("").map((char) => SUPERSCRIPTS[char]).join(""))
		.replace(/\^\(?([-+]?[\d./]+)\)?/g, "^{$1}")
		.replace(/[·⋅∙*]/g, "\\cdot ")
		.replace(/Ω/g, "\\Omega ")
		.replace(/[µμ]/g, "\\mu ")
		.replace(/°/g, "{}^{\\circ}")
		.replace(/%/g, "\\%")
		.replace(/\s+(?=[A-Za-z])/g, "\\,");
	latex = latex.replace(/\\cdot\s+/g, "\\cdot ");
	return `\\mathrm{${latex}}`;
}

// ---------------------------------------------------------------- dimensions

// math.js's base dimensions: mass, length, time, current, temperature, luminous intensity, amount
// of substance, angle, bit.
const ANGLE = 7;

export function dimensionsOf(value: Quantity): number[] {
	return isUnit(value) ? (value as unknown as { dimensions: number[] }).dimensions.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0];
}

// Same physical dimension. Angles count as dimensionless (the radian is 1 in SI), so rad/s and
// 1/s, or m·rad/s and m/s, convert to each other.
export function sameDimensions(a: Quantity, b: Quantity, ignoreAngle = true): boolean {
	const x = dimensionsOf(a);
	const y = dimensionsOf(b);
	return x.every((power, index) => (ignoreAngle && index === ANGLE) || Math.abs(power - y[index]) < 1e-9);
}

export function isDimensionless(value: Quantity): boolean {
	return dimensionsOf(value).every((power, index) => index === ANGLE || Math.abs(power) < 1e-9);
}

// The value in SI base units (a number with a unit's dimension).
export function siValue(value: Quantity): number {
	return isUnit(value) ? ((value as unknown as { value: number }).value ?? 1) : value;
}

// The value in the unit, or null when the dimensions differ.
export function convertTo(value: Quantity, unit: Quantity | null): number | null {
	if (unit === null) {
		return isDimensionless(value) ? siValue(value) : null;
	}
	if (!sameDimensions(value, unit)) {
		return null;
	}
	return siValue(value) / siValue(unit);
}

// Named dimensions, for messages ("長さ" + "質量").
const DIMENSION_NAMES: { key: string; dims: number[] }[] = [
	{ key: "length", dims: [0, 1, 0, 0, 0, 0, 0, 0, 0] },
	{ key: "area", dims: [0, 2, 0, 0, 0, 0, 0, 0, 0] },
	{ key: "volume", dims: [0, 3, 0, 0, 0, 0, 0, 0, 0] },
	{ key: "secondMoment", dims: [0, 4, 0, 0, 0, 0, 0, 0, 0] },
	{ key: "mass", dims: [1, 0, 0, 0, 0, 0, 0, 0, 0] },
	{ key: "time", dims: [0, 0, 1, 0, 0, 0, 0, 0, 0] },
	{ key: "force", dims: [1, 1, -2, 0, 0, 0, 0, 0, 0] },
	{ key: "pressure", dims: [1, -1, -2, 0, 0, 0, 0, 0, 0] },
	{ key: "moment", dims: [1, 2, -2, 0, 0, 0, 0, 0, 0] },
	{ key: "power", dims: [1, 2, -3, 0, 0, 0, 0, 0, 0] },
	{ key: "velocity", dims: [0, 1, -1, 0, 0, 0, 0, 0, 0] },
	{ key: "acceleration", dims: [0, 1, -2, 0, 0, 0, 0, 0, 0] },
	{ key: "frequency", dims: [0, 0, -1, 0, 0, 0, 0, 0, 0] },
	{ key: "angle", dims: [0, 0, 0, 0, 0, 0, 0, 1, 0] },
	{ key: "temperature", dims: [0, 0, 0, 0, 1, 0, 0, 0, 0] },
	{ key: "dimensionless", dims: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
];

// A key for a dimension name ("length"), or null when it has none.
export function dimensionKey(value: Quantity): string | null {
	const dims = dimensionsOf(value);
	const found = DIMENSION_NAMES.find((entry) => entry.dims.every((power, index) => Math.abs(power - dims[index]) < 1e-9));
	return found ? found.key : null;
}

// ---------------------------------------------------------------- writing units

interface UnitPart {
	name: string;
	power: number;
}

const DISPLAY_NAMES: Record<string, string> = { tonne: "t", ohm: "Ω", um: "µm", deg: "°" };

// The units a value was calculated in, with equal units merged: N·mm·mm⁻³ → N/mm². Units are kept as
// they came from the inputs (no automatic change to "MPa"), as in a calculation by hand.
function partsOf(unit: Unit): UnitPart[] {
	const parts: UnitPart[] = [];
	const raw = (unit as unknown as { units: { unit: { name: string }; prefix: { name: string }; power: number }[] }).units;
	for (const entry of raw) {
		const name = `${entry.prefix?.name ?? ""}${entry.unit.name}`;
		const existing = parts.find((part) => part.name === name);
		if (existing) {
			existing.power += entry.power;
		} else {
			parts.push({ name, power: entry.power });
		}
	}
	return parts.filter((part) => Math.abs(part.power) > 1e-9).map((part) => ({ ...part, name: DISPLAY_NAMES[part.name] ?? part.name }));
}

function formatPower(power: number): string {
	const rounded = Math.round(power * 1000) / 1000;
	return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

// Units for a dimension when the units a value was calculated in make an untidy mix (N/(mm·MPa)):
// in millimetres when the calculation used millimetres, otherwise in metres.
const PREFERRED: Record<string, { mm: string; m: string }> = {
	length: { mm: "mm", m: "m" },
	area: { mm: "mm^2", m: "m^2" },
	volume: { mm: "mm^3", m: "m^3" },
	secondMoment: { mm: "mm^4", m: "m^4" },
	mass: { mm: "kg", m: "kg" },
	time: { mm: "s", m: "s" },
	force: { mm: "N", m: "N" },
	pressure: { mm: "MPa", m: "Pa" },
	moment: { mm: "N·mm", m: "N·m" },
	power: { mm: "W", m: "W" },
	velocity: { mm: "mm/s", m: "m/s" },
	acceleration: { mm: "mm/s^2", m: "m/s^2" },
	frequency: { mm: "Hz", m: "Hz" },
	angle: { mm: "rad", m: "rad" },
	temperature: { mm: "K", m: "K" },
};

// Units with a name of their own for several base units (Pa = N/m²); mixed with others they make an
// untidy unit.
const NAMED = /^(?:[kMGm]?Pa|bar|[kM]?J|[kM]?W|k?Hz|t)$/;

function untidy(parts: UnitPart[]): boolean {
	if (parts.length > 3) {
		return true;
	}
	if (parts.length > 1 && parts.some((part) => NAMED.test(part.name))) {
		return true;
	}
	// The same unit with different prefixes: mm and m, N and kN.
	const bases = parts.map((part) => baseOf(part.name));
	return new Set(bases).size !== bases.length;
}

function baseOf(name: string): string {
	const match = /^(?:µ|m|c|k|M|G)?(m|N|Pa|g|s|W|J|Hz|V|A|L)$/.exec(name);
	return match && name !== "min" ? match[1] : name;
}

// The unit a calculated value is in, as text ("N/mm^2"), or "" for a plain number.
export function unitText(value: Quantity): string {
	if (!isUnit(value)) {
		return "";
	}
	const parts = partsOf(value);
	// kg·m/s² is a force: shown in N (likewise pressures, moments and powers made of base units).
	const fromBaseUnits = parts.some((part) => /^(?:m?g|kg|t)$/.test(part.name)) && ["force", "pressure", "moment", "power"].includes(dimensionKey(value) ?? "");
	if (untidy(parts) || fromBaseUnits) {
		const key = dimensionKey(value);
		const preferred = key ? PREFERRED[key] : undefined;
		if (preferred) {
			return parts.some((part) => /mm/.test(part.name) || part.name === "MPa") ? preferred.mm : preferred.m;
		}
	}
	return composeUnit(parts);
}

// A unit for showing a value when no unit was asked for and a template's did not suit: the usual
// unit of its kind in the inputs' family (MPa for N/mm²), else its own unit.
export function readableUnit(value: Quantity): string {
	if (!isUnit(value)) {
		return "";
	}
	const parts = partsOf(value);
	const key = dimensionKey(value);
	const preferred = key ? PREFERRED[key] : undefined;
	if (preferred) {
		return parts.some((part) => /mm/.test(part.name) || part.name === "MPa") ? preferred.mm : preferred.m;
	}
	return unitText(value);
}

function composeUnit(parts: UnitPart[]): string {
	const up = parts.filter((part) => part.power > 0);
	const down = parts.filter((part) => part.power < 0);
	const write = (part: UnitPart, power: number) => (power === 1 ? part.name : `${part.name}^${formatPower(power)}`);
	if (up.length === 0 && down.length === 0) {
		return "";
	}
	if (up.length === 0) {
		return down.map((part) => write(part, part.power)).join("·");
	}
	const top = up.map((part) => write(part, part.power)).join("·");
	if (down.length === 0) {
		return top;
	}
	const bottom = down.map((part) => write(part, -part.power)).join("·");
	return down.length === 1 ? `${top}/${bottom}` : `${top}/(${bottom})`;
}

// A unit made from a calculated value's units, for converting other values to it.
export function unitOf(value: Quantity): Quantity | null {
	const text = unitText(value);
	if (!text) {
		return null;
	}
	try {
		return parseUnit(text);
	} catch {
		return null;
	}
}
