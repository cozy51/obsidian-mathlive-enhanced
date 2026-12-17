// Calculating an expression tree (latex-parser.ts) with math.js's unit arithmetic. Every step that
// could give a wrong-looking number stops with a reason instead: division by zero, units that don't
// match, NaN or infinity, a function given a unit it can't take. Nothing is ever shown as 0 because
// it couldn't be calculated. No Obsidian imports (tests/unit/calc-evaluate.test.ts).

import { CalcError, type Expr, type Issue } from "./latex-parser";
import { isUnit, math, type Quantity } from "./mathjs";
import { dimensionKey, isDimensionless, sameDimensions, siValue, unitText } from "./units";

export type Lookup = (name: string) => Quantity;

function fail(code: Issue["code"], params?: Record<string, string>): never {
	throw new CalcError({ code, params });
}

// Describes a value's dimension for messages: a key the UI translates ("dim:length") or its unit.
export function describeDimension(value: Quantity): string {
	const key = dimensionKey(value);
	if (key) {
		return `dim:${key}`;
	}
	return unitText(value) || "dim:dimensionless";
}

function checkFinite(value: Quantity): Quantity {
	const number = siValue(value);
	if (Number.isNaN(number)) {
		fail("domain");
	}
	if (!Number.isFinite(number)) {
		fail("infinite");
	}
	return value;
}

function sameKind(a: Quantity, b: Quantity): boolean {
	// Angles are dimensionless (SI), so 1 rad + 0.5 is allowed.
	return sameDimensions(a, b) && (isUnit(a) === isUnit(b) || (isDimensionless(a) && isDimensionless(b)));
}

function toPlain(value: Quantity): Quantity {
	// A unit whose dimensions cancel except for an angle stays a unit; a quantity that is
	// dimensionless (all zero) becomes a plain number.
	if (isUnit(value) && isDimensionless(value) && dimensionKey(value) === "dimensionless") {
		return siValue(value);
	}
	return value;
}

function add(a: Quantity, b: Quantity, subtract: boolean): Quantity {
	if (!sameKind(a, b)) {
		fail("unitMismatch", { left: describeDimension(a), right: describeDimension(b) });
	}
	if (isUnit(a) !== isUnit(b)) {
		// An angle and a plain number: radians.
		const sum = subtract ? siValue(a) - siValue(b) : siValue(a) + siValue(b);
		return sum;
	}
	return (subtract ? math.subtract(a as never, b as never) : math.add(a as never, b as never));
}

function isZero(value: Quantity): boolean {
	return siValue(value) === 0;
}

function power(base: Quantity, exponent: Quantity): Quantity {
	if (isUnit(exponent)) {
		if (!isDimensionless(exponent)) {
			fail("exponentUnit", { detail: describeDimension(exponent) });
		}
		exponent = siValue(exponent);
	}
	const n = exponent;
	if (isZero(base) && n < 0) {
		fail("divByZero");
	}
	if (isUnit(base) && isDimensionless(base) && dimensionKey(base) === "dimensionless") {
		base = siValue(base);
	}
	return math.pow(base, n) as Quantity;
}

function plainArgument(value: Quantity, fn: string): number {
	if (isUnit(value)) {
		if (!isDimensionless(value)) {
			fail("functionUnit", { fn, detail: describeDimension(value) });
		}
		return siValue(value);
	}
	return value;
}

// Sine and friends take an angle (rad, deg) or a plain number in radians.
function angleArgument(value: Quantity, fn: string): number {
	if (isUnit(value)) {
		if (!isDimensionless(value)) {
			fail("functionUnit", { fn, detail: describeDimension(value) });
		}
		return siValue(value);
	}
	return value;
}

function compareArgs(values: Quantity[], fn: "min" | "max"): Quantity {
	if (values.length === 0) {
		fail("syntax");
	}
	let best = values[0];
	for (const value of values.slice(1)) {
		if (!sameKind(best, value)) {
			fail("unitMismatch", { left: describeDimension(best), right: describeDimension(value) });
		}
		if (fn === "min" ? siValue(value) < siValue(best) : siValue(value) > siValue(best)) {
			best = value;
		}
	}
	return best;
}

export function evaluate(expr: Expr, lookup: Lookup): Quantity {
	return checkFinite(toPlain(evaluateNode(expr, lookup)));
}

function evaluateNode(expr: Expr, lookup: Lookup): Quantity {
	switch (expr.type) {
		case "num":
			return expr.value;
		case "const":
			return Math.PI;
		case "unit":
			return expr.value;
		case "var":
			return lookup(expr.name);
		case "neg":
			return math.unaryMinus(evaluateNode(expr.arg, lookup) as never);
		case "bin": {
			const left = evaluateNode(expr.left, lookup);
			const right = evaluateNode(expr.right, lookup);
			switch (expr.op) {
				case "+":
					return checkFinite(add(left, right, false));
				case "-":
					return checkFinite(add(left, right, true));
				case "*":
					return checkFinite(toPlain(math.multiply(left as never, right as never) as unknown as Quantity));
				case "/":
					if (isZero(right)) {
						fail("divByZero");
					}
					return checkFinite(toPlain(math.divide(left as never, right as never)));
				case "^":
					return checkFinite(toPlain(power(left, right)));
			}
			break;
		}
		case "call":
			return checkFinite(toPlain(call(expr.fn, expr.args.map((arg) => evaluateNode(arg, lookup)))));
	}
	fail("syntax");
}

function call(fn: string, args: Quantity[]): Quantity {
	const [x] = args;
	switch (fn) {
		case "sin":
			return Math.sin(angleArgument(x, "sin"));
		case "cos":
			return Math.cos(angleArgument(x, "cos"));
		case "tan": {
			const angle = angleArgument(x, "tan");
			// tan(90°): cos is 6e-17, not 0, in floating point.
			if (Math.abs(Math.cos(angle)) < 1e-12) {
				fail("domain");
			}
			return Math.tan(angle);
		}
		// Inverse functions give radians as a unit, so the result can be shown in degrees.
		case "asin":
		case "acos": {
			const value = plainArgument(x, fn);
			if (value < -1 || value > 1) {
				fail("domain");
			}
			return math.unit(fn === "asin" ? Math.asin(value) : Math.acos(value), "rad");
		}
		case "atan":
			return math.unit(Math.atan(plainArgument(x, fn)), "rad");
		case "log10":
		case "ln": {
			const value = plainArgument(x, fn === "ln" ? "ln" : "log");
			if (value <= 0) {
				fail("domain");
			}
			return fn === "ln" ? Math.log(value) : Math.log10(value);
		}
		case "exp":
			return Math.exp(plainArgument(x, "exp"));
		case "sqrt":
			if (siValue(x) < 0) {
				fail("domain");
			}
			return math.sqrt(x as never) as Quantity;
		case "root": {
			const degree = plainArgument(args[1], "root");
			if (degree === 0) {
				fail("divByZero");
			}
			if (siValue(x) < 0) {
				// An odd root of a negative number is real.
				if (Number.isInteger(degree) && Math.abs(degree) % 2 === 1) {
					return math.unaryMinus(power(math.unaryMinus(x as never), 1 / degree) as never);
				}
				fail("domain");
			}
			return power(x, 1 / degree);
		}
		case "abs":
			return math.abs(x as never);
		case "min":
		case "max":
			return compareArgs(args, fn);
	}
	fail("unsupported", { detail: "function" });
}
