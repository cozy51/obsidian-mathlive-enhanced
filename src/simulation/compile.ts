// Calculating formulas fast enough for a slider: an expression tree becomes nested functions that
// read the variables from an array, so drawing a graph evaluates each formula hundreds of times
// without walking the tree or allocating. Plain numbers only (units in simulations are labels); the
// calculator's evaluate.ts does unit arithmetic. Domains and constants follow evaluate.ts, which
// tests/unit/simulation-engine.test.ts checks. No eval, no new Function.
//
// A step that can't be calculated gives NaN and records why (division by zero, outside the domain,
// overflow, too much work), so nothing is ever shown as a number that isn't one.
//
// Accuracy: (1+u)^p, ln(1+u) and exp(u)-1 with a small u are calculated with log1p/expm1. Written
// plainly, 1+1/n loses the digits of 1/n and (1+1/n)^n drifts away from e for large n.

import { CalcError, type Expr } from "../calc/latex-parser";

export type NumberIssue = "divByZero" | "domain" | "infinite" | "tooHeavy";

export class EvalContext {
	readonly values: Float64Array;
	issue: NumberIssue | null = null;
	// Work left (sum terms and integral samples) before giving up, so no formula can freeze Obsidian.
	budget: number;

	constructor(
		size: number,
		private readonly limit = DEFAULT_BUDGET
	) {
		this.values = new Float64Array(size);
		this.budget = limit;
	}

	refill() {
		this.budget = this.limit;
	}
}

export const DEFAULT_BUDGET = 1_000_000;
export const MAX_TERMS = 20_000;

export type NumberFunction = (ctx: EvalContext) => number;

// Where each variable is in EvalContext.values. Sums and integrals add places of their own.
export class Slots {
	private readonly names = new Map<string, number>();
	private count = 0;

	constructor(names: Iterable<string>) {
		for (const name of names) {
			this.names.set(name, this.count);
			this.count += 1;
		}
	}

	get size(): number {
		return this.count;
	}

	get(name: string): number | undefined {
		return this.names.get(name);
	}

	extra(): number {
		this.count += 1;
		return this.count - 1;
	}
}

function report(ctx: EvalContext, issue: NumberIssue): number {
	ctx.issue ??= issue;
	return Number.NaN;
}

// Whether the value is "1", for the 1+u forms.
const isOne = (expr: Expr) => expr.type === "num" && expr.value === 1;

type Scope = ReadonlyMap<string, number>;

// Throws CalcError "undefined" for a name that isn't a variable. The slots may grow: create the
// context after compiling every formula.
export function compile(expr: Expr, slots: Slots, scope: Scope = new Map()): NumberFunction {
	const place = (name: string) => scope.get(name) ?? slots.get(name);
	const isE = (part: Expr) => part.type === "var" && part.name === "e" && place("e") === undefined;
	const sub = (part: Expr) => compile(part, slots, scope);

	switch (expr.type) {
		case "num": {
			const value = expr.value;
			return () => value;
		}
		case "const":
			return () => Math.PI;
		case "unit":
			throw new CalcError({ code: "unknownUnit", params: { detail: expr.text } });
		case "var": {
			const slot = place(expr.name);
			if (slot === undefined) {
				if (expr.name === "e") {
					return () => Math.E;
				}
				throw new CalcError({ code: "undefined", params: { name: expr.name } });
			}
			return (ctx) => ctx.values[slot];
		}
		case "neg": {
			const arg = sub(expr.arg);
			return (ctx) => -arg(ctx);
		}
		case "bin":
			return binary(expr, sub, isE);
		case "call":
			return call(expr.fn, expr.args, sub);
		case "cmp": {
			const left = sub(expr.left);
			const right = sub(expr.right);
			const test = COMPARE[expr.op];
			return (ctx) => {
				const a = left(ctx);
				const b = right(ctx);
				return Number.isNaN(a) || Number.isNaN(b) ? report(ctx, "domain") : test(a, b) ? 1 : 0;
			};
		}
		case "logic": {
			const args = expr.args.map(sub);
			if (expr.op === "not") {
				return (ctx) => {
					const value = args[0](ctx);
					return Number.isNaN(value) ? value : value ? 0 : 1;
				};
			}
			const stopAt = expr.op === "or";
			return (ctx) => {
				for (const arg of args) {
					const value = arg(ctx);
					if (Number.isNaN(value)) {
						return value;
					}
					if (Boolean(value) === stopAt) {
						return stopAt ? 1 : 0;
					}
				}
				return stopAt ? 0 : 1;
			};
		}
		case "if": {
			const test = sub(expr.test);
			const then = sub(expr.then);
			const otherwise = expr.else ? sub(expr.else) : null;
			// Only the branch that applies is calculated: if(x == 0, 1, sin(x)/x) is fine at 0.
			return (ctx) => {
				const value = test(ctx);
				if (Number.isNaN(value)) {
					return value;
				}
				return value ? then(ctx) : otherwise ? otherwise(ctx) : report(ctx, "domain");
			};
		}
		case "bound":
			return bound(expr, slots, scope, sub, place);
	}
}

const COMPARE: Record<string, (a: number, b: number) => boolean> = {
	"<": (a, b) => a < b && !close(a, b),
	"<=": (a, b) => a <= b || close(a, b),
	">": (a, b) => a > b && !close(a, b),
	">=": (a, b) => a >= b || close(a, b),
	"==": close,
	"!=": (a, b) => !close(a, b),
};

// Equal apart from rounding: 0.1+0.2 == 0.3.
function close(a: number, b: number): boolean {
	return a === b || Math.abs(a - b) <= 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
}

// The "u" of 1+u, u+1 or 1-u, or null.
function besidesOne(expr: Expr): Expr | null {
	if (expr.type !== "bin" || (expr.op !== "+" && expr.op !== "-")) {
		return null;
	}
	if (isOne(expr.left)) {
		return expr.op === "+" ? expr.right : { type: "neg", arg: expr.right };
	}
	return expr.op === "+" && isOne(expr.right) ? expr.left : null;
}

function binary(expr: Expr & { type: "bin" }, sub: (part: Expr) => NumberFunction, isE: (part: Expr) => boolean): NumberFunction {
	// Each part is compiled once at most: twice at every level would grow without end in nested powers.
	switch (expr.op) {
		case "+": {
			const left = sub(expr.left);
			const right = sub(expr.right);
			return (ctx) => left(ctx) + right(ctx);
		}
		case "-": {
			// exp(u) - 1
			const power = expr.left;
			const exponent = !isOne(expr.right) ? null : power.type === "call" && power.fn === "exp" ? power.args[0] : power.type === "bin" && power.op === "^" && isE(power.left) ? power.right : null;
			if (exponent) {
				const u = sub(exponent);
				return (ctx) => Math.expm1(u(ctx));
			}
			const left = sub(expr.left);
			const right = sub(expr.right);
			return (ctx) => left(ctx) - right(ctx);
		}
		case "*": {
			const left = sub(expr.left);
			const right = sub(expr.right);
			return (ctx) => left(ctx) * right(ctx);
		}
		case "/": {
			const left = sub(expr.left);
			const right = sub(expr.right);
			return (ctx) => {
				const a = left(ctx);
				const b = right(ctx);
				return b === 0 && !Number.isNaN(a) ? report(ctx, "divByZero") : a / b;
			};
		}
		case "^": {
			const right = sub(expr.right);
			if (isE(expr.left)) {
				return (ctx) => Math.exp(right(ctx));
			}
			const small = besidesOne(expr.left);
			if (small) {
				const u = sub(small);
				return (ctx) => {
					const value = u(ctx);
					const exponent = right(ctx);
					// Small whole powers are most exact as they are.
					if (Math.abs(value) < 0.5 && !(Number.isInteger(exponent) && Math.abs(exponent) <= 4)) {
						return Math.exp(exponent * Math.log1p(value));
					}
					return power(ctx, 1 + value, exponent);
				};
			}
			const left = sub(expr.left);
			return (ctx) => power(ctx, left(ctx), right(ctx));
		}
	}
}

function power(ctx: EvalContext, base: number, exponent: number): number {
	if (base === 0 && exponent < 0) {
		return report(ctx, "divByZero");
	}
	if (base < 0 && !Number.isInteger(exponent) && Number.isFinite(exponent)) {
		return report(ctx, "domain");
	}
	return Math.pow(base, exponent);
}

// sin(π) is 1.2e-16 in floating point because π itself is rounded: that much is zero. Never more than
// a hair, or every sine of a huge number would be.
function clean(result: number, argument: number): number {
	return Math.abs(result) <= Math.min(1e-9, Number.EPSILON * Math.abs(argument)) && Math.abs(argument) > 1 ? 0 : result;
}

// x just below a whole number because of rounding (0.29*100 = 28.999999999999996) counts as it.
function nearWhole(x: number): number | null {
	const whole = Math.round(x);
	return Math.abs(x - whole) <= 8 * Number.EPSILON * Math.max(1, Math.abs(x)) ? whole : null;
}

const FACTORIALS = [1];
for (let n = 1; n <= 170; n += 1) {
	FACTORIALS.push(FACTORIALS[n - 1] * n);
}

type Unary = (x: number, ctx: EvalContext) => number;

const UNARY: Record<string, Unary> = {
	sin: (x) => clean(Math.sin(x), x),
	cos: (x) => clean(Math.cos(x), x),
	tan: (x, ctx) => (Math.abs(Math.cos(x)) < 1e-12 ? report(ctx, "domain") : clean(Math.tan(x), x)),
	asin: (x, ctx) => (Math.abs(x) > 1 ? report(ctx, "domain") : Math.asin(x)),
	acos: (x, ctx) => (Math.abs(x) > 1 ? report(ctx, "domain") : Math.acos(x)),
	atan: (x) => Math.atan(x),
	sinh: (x) => Math.sinh(x),
	cosh: (x) => Math.cosh(x),
	tanh: (x) => Math.tanh(x),
	exp: (x) => Math.exp(x),
	ln: (x, ctx) => (x <= 0 ? report(ctx, "domain") : Math.log(x)),
	log10: (x, ctx) => (x <= 0 ? report(ctx, "domain") : Math.log10(x)),
	log2: (x, ctx) => (x <= 0 ? report(ctx, "domain") : Math.log2(x)),
	sqrt: (x, ctx) => (x < 0 ? report(ctx, "domain") : Math.sqrt(x)),
	cbrt: (x) => Math.cbrt(x),
	abs: (x) => Math.abs(x),
	floor: (x) => nearWhole(x) ?? Math.floor(x),
	ceil: (x) => nearWhole(x) ?? Math.ceil(x),
	// Halves away from zero, as rounding is taught.
	round: (x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5 + 4 * Number.EPSILON * Math.abs(x)),
	sign: (x) => Math.sign(x),
	factorial: (x, ctx) => {
		const n = nearWhole(x);
		if (n === null || n < 0) {
			return report(ctx, "domain");
		}
		return n > 170 ? Number.POSITIVE_INFINITY : FACTORIALS[n];
	},
};

function call(fn: string, args: Expr[], sub: (part: Expr) => NumberFunction): NumberFunction {
	if (fn === "ln") {
		const small = besidesOne(args[0]);
		if (small) {
			const u = sub(small);
			return (ctx) => {
				const value = u(ctx);
				return value <= -1 ? report(ctx, "domain") : Math.log1p(value);
			};
		}
	}
	const parts = args.map(sub);
	const [first, second] = parts;
	const unary = Object.prototype.hasOwnProperty.call(UNARY, fn) ? UNARY[fn] : null;
	if (unary) {
		return (ctx) => {
			const x = first(ctx);
			return Number.isNaN(x) ? x : unary(x, ctx);
		};
	}
	switch (fn) {
		case "min":
		case "max": {
			const pick = fn === "min" ? Math.min : Math.max;
			return (ctx) => {
				let best = parts[0](ctx);
				for (let index = 1; index < parts.length; index += 1) {
					best = pick(best, parts[index](ctx));
				}
				return best;
			};
		}
		case "root":
			return (ctx) => {
				const x = first(ctx);
				const degree = second(ctx);
				if (degree === 0) {
					return report(ctx, "divByZero");
				}
				if (x < 0 && Number.isInteger(degree) && Math.abs(degree) % 2 === 1) {
					return -power(ctx, -x, 1 / degree);
				}
				return power(ctx, x, 1 / degree);
			};
		case "mod":
			return (ctx) => {
				const a = first(ctx);
				const b = second(ctx);
				return b === 0 ? report(ctx, "divByZero") : a - b * (nearWhole(a / b) ?? Math.floor(a / b));
			};
		case "atan2":
			return (ctx) => Math.atan2(first(ctx), second(ctx));
	}
	throw new CalcError({ code: "unsupported", params: { detail: "function" } });
}

// 5-point Gauss-Legendre nodes and weights on [-1, 1].
const NODES = [-0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664];
const WEIGHTS = [0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647, 0.23692688505618908];
const PANELS = 40;

function bound(
	expr: Expr & { type: "bound" },
	slots: Slots,
	scope: Scope,
	sub: (part: Expr) => NumberFunction,
	place: (name: string) => number | undefined
): NumberFunction {
	const slot = slots.extra();
	const body = compile(expr.body, slots, new Map(scope).set(expr.name, slot));
	const spend = (ctx: EvalContext, work: number) => {
		ctx.budget -= work;
		return ctx.budget >= 0;
	};
	if (expr.kind === "diff") {
		const from = place(expr.name);
		if (from === undefined) {
			throw new CalcError({ code: "undefined", params: { name: expr.name } });
		}
		return (ctx) => {
			if (!spend(ctx, 4)) {
				return report(ctx, "tooHeavy");
			}
			const x = ctx.values[from];
			// A power of two, so x±h are exact.
			const h = Math.pow(2, Math.round(Math.log2(Math.max(Math.abs(x), 0.1))) - 10);
			const f = (at: number) => {
				ctx.values[slot] = at;
				return body(ctx);
			};
			return (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h);
		};
	}
	const from = sub(expr.from as Expr);
	const to = sub(expr.to as Expr);
	if (expr.kind === "sum") {
		return (ctx) => {
			const start = nearWhole(from(ctx));
			const end = nearWhole(to(ctx));
			// Beyond the safe integers k + 1 can equal k, and the loop would never end.
			if (start === null || end === null || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
				return report(ctx, "domain");
			}
			const terms = end - start + 1;
			if (terms > MAX_TERMS || !spend(ctx, Math.max(terms, 1))) {
				return report(ctx, "tooHeavy");
			}
			// Kahan's compensated sum: small terms aren't lost beside a large total.
			let total = 0;
			let lost = 0;
			for (let k = start; k <= end; k += 1) {
				ctx.values[slot] = k;
				const term = body(ctx);
				if (Number.isNaN(term)) {
					return term;
				}
				const y = term - lost;
				const next = total + y;
				lost = next - total - y;
				total = next;
				if (!Number.isFinite(total)) {
					return total;
				}
			}
			return total;
		};
	}
	return (ctx) => {
		const a = from(ctx);
		const b = to(ctx);
		if (!Number.isFinite(a) || !Number.isFinite(b)) {
			return report(ctx, "domain");
		}
		if (a === b) {
			return 0;
		}
		if (!spend(ctx, PANELS * NODES.length)) {
			return report(ctx, "tooHeavy");
		}
		const half = (b - a) / PANELS / 2;
		let total = 0;
		for (let panel = 0; panel < PANELS; panel += 1) {
			const middle = a + (2 * panel + 1) * half;
			for (let node = 0; node < NODES.length; node += 1) {
				ctx.values[slot] = middle + half * NODES[node];
				total += WEIGHTS[node] * body(ctx);
			}
		}
		return total * half;
	};
}

export interface NumberResult {
	value: number;
	issue: NumberIssue | null;
}

// A formula's value with the reason when there is none.
export function run(fn: NumberFunction, ctx: EvalContext): NumberResult {
	ctx.issue = null;
	const value = fn(ctx);
	if (Number.isFinite(value)) {
		return { value, issue: null };
	}
	return { value: Number.NaN, issue: ctx.issue ?? "infinite" };
}
