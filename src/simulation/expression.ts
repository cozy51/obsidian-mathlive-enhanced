// Formulas of simulations. They are written as plain text ("(1+1/n)^n") or as LaTeX
// ("\left(1+\frac{1}{n}\right)^n"), and both become the expression tree of the calculator
// (calc/latex-parser.ts), so names, constants and precedence mean the same everywhere in the plugin.
// This file reads the text form and writes a tree back as text or LaTeX. No eval: only the syntax
// below is understood. No Obsidian imports (tests/unit/simulation-engine.test.ts).
//
//   + - * / ^   ( )   |x| or abs(x)   2x, 2(x+1): multiplication (binds tighter than * and /)
//   < <= > >= == !=   and or not (&& || !)   if(condition, a, b)   condition ? a : b
//   sum(f, k, from, to)   integral(f, x, from, to)   diff(f, x)   n!
//   constants: e, pi (π)

import { CalcError, type CompareOp, type Expr, type FunctionName, GREEK, type Issue, nameToLatex, parseExpression, tokenize } from "../calc/latex-parser";
import { UnitError } from "../calc/units";
import { MAX_TERMS } from "./compile";
import type { Bilingual } from "./spec";

export const MAX_FORMULA_LENGTH = 2000;
const MAX_DEPTH = 120;

function fail(code: Issue["code"], params?: Record<string, string>): never {
	throw new CalcError({ code, params });
}

// ---------------------------------------------------------------- names

const VARIANTS: Record<string, string> = { ϕ: "φ", ϵ: "ε", ϑ: "θ" };

function greekWord(word: string): string {
	const char = Object.prototype.hasOwnProperty.call(GREEK, word) ? GREEK[word] : word;
	return VARIANTS[char] ?? char;
}

// One spelling for a name however it was written: omega_n, ω_n and \omega_n are "ω_n"; x0 is x_0.
export function canonicalName(raw: string): string {
	let name = raw.trim();
	const digits = /^(\p{L}|[a-zA-Z]{2,})(\d+)$/u.exec(name);
	if (digits && (digits[1].length === 1 || greekWord(digits[1]) !== digits[1])) {
		name = `${digits[1]}_${digits[2]}`;
	}
	const [head, ...rest] = name.split("_");
	let base = greekWord(head);
	const delta = /^(?:Delta|Δ)(.+)$/.exec(head);
	if (delta) {
		base = `Δ${greekWord(delta[1])}`;
	}
	const sub = rest.map(greekWord).join("");
	return sub ? `${base}_${sub}` : base;
}

export function isValidName(raw: string): boolean {
	const name = raw.trim();
	return /^\p{L}[\p{L}\p{N}_′]*$/u.test(name) && !Object.prototype.hasOwnProperty.call(TEXT_FUNCTIONS, name) && !KEYWORDS.has(name) && name !== "pi" && name !== "π";
}

export function nameLatex(name: string): string {
	const [base, sub] = name.split("_");
	const plain = /^(?:Δ?[\p{Script=Greek}A-Za-z]|[A-Za-z]+)$/u.test(base);
	const head = plain ? nameToLatex(base) : `\\mathrm{${base}}`;
	if (!sub) {
		return head;
	}
	return `${head}_{${/^[A-Za-z0-9\p{Script=Greek}]+$/u.test(sub) ? nameToLatex(`x_${sub}`).slice(3, -1) : `\\mathrm{${sub}}`}}`;
}

// ---------------------------------------------------------------- reading

// How something is written, and what it does: for the text for an AI and docs/simulation-yaml.md.
export interface Usage {
	usage: string;
	about: Bilingual;
}

// `help` is null only for a second spelling of a function above it.
const TEXT_FUNCTIONS: Record<string, { fn: FunctionName; args: [number, number]; help: Usage | null }> = {
	sin: { fn: "sin", args: [1, 1], help: { usage: "sin(x)", about: ["正弦(角度はラジアン)", "sine (radians)"] } },
	cos: { fn: "cos", args: [1, 1], help: { usage: "cos(x)", about: ["余弦(ラジアン)", "cosine (radians)"] } },
	tan: { fn: "tan", args: [1, 1], help: { usage: "tan(x)", about: ["正接(ラジアン)", "tangent (radians)"] } },
	asin: { fn: "asin", args: [1, 1], help: { usage: "asin(x)", about: ["逆正弦。結果はラジアン", "inverse sine, in radians"] } },
	acos: { fn: "acos", args: [1, 1], help: { usage: "acos(x)", about: ["逆余弦。結果はラジアン", "inverse cosine, in radians"] } },
	atan: { fn: "atan", args: [1, 1], help: { usage: "atan(x)", about: ["逆正接。結果はラジアン", "inverse tangent, in radians"] } },
	arcsin: { fn: "asin", args: [1, 1], help: null },
	arccos: { fn: "acos", args: [1, 1], help: null },
	arctan: { fn: "atan", args: [1, 1], help: null },
	atan2: { fn: "atan2", args: [2, 2], help: { usage: "atan2(y, x)", about: ["点 (x, y) の角度(ラジアン)", "angle of the point (x, y), in radians"] } },
	sinh: { fn: "sinh", args: [1, 1], help: { usage: "sinh(x)", about: ["双曲線正弦", "hyperbolic sine"] } },
	cosh: { fn: "cosh", args: [1, 1], help: { usage: "cosh(x)", about: ["双曲線余弦", "hyperbolic cosine"] } },
	tanh: { fn: "tanh", args: [1, 1], help: { usage: "tanh(x)", about: ["双曲線正接", "hyperbolic tangent"] } },
	exp: { fn: "exp", args: [1, 1], help: { usage: "exp(x)", about: ["e の x 乗", "e to the power x"] } },
	ln: { fn: "ln", args: [1, 1], help: { usage: "ln(x)", about: ["自然対数(x > 0)", "natural logarithm (x > 0)"] } },
	log: { fn: "log10", args: [1, 2], help: { usage: "log(x), log(x, a)", about: ["常用対数、a を底とする対数(x > 0)。自然対数ではない", "logarithm to base 10, or to base a (x > 0). Not the natural one"] } },
	log10: { fn: "log10", args: [1, 1], help: null },
	log2: { fn: "log2", args: [1, 1], help: { usage: "log2(x)", about: ["2 を底とする対数(x > 0)", "logarithm to base 2 (x > 0)"] } },
	sqrt: { fn: "sqrt", args: [1, 1], help: { usage: "sqrt(x)", about: ["平方根(x ≧ 0)", "square root (x ≥ 0)"] } },
	cbrt: { fn: "cbrt", args: [1, 1], help: { usage: "cbrt(x)", about: ["立方根", "cube root"] } },
	root: { fn: "root", args: [2, 2], help: { usage: "root(x, n)", about: ["n 乗根", "n-th root"] } },
	abs: { fn: "abs", args: [1, 1], help: { usage: "abs(x)", about: ["絶対値", "absolute value"] } },
	floor: { fn: "floor", args: [1, 1], help: { usage: "floor(x)", about: ["切り捨て", "round down"] } },
	ceil: { fn: "ceil", args: [1, 1], help: { usage: "ceil(x)", about: ["切り上げ", "round up"] } },
	round: { fn: "round", args: [1, 1], help: { usage: "round(x)", about: ["四捨五入", "round to the nearest"] } },
	sign: { fn: "sign", args: [1, 1], help: { usage: "sign(x)", about: ["符号(-1, 0, 1)", "sign (-1, 0, 1)"] } },
	mod: { fn: "mod", args: [2, 2], help: { usage: "mod(a, b)", about: ["a を b で割った余り", "remainder of a / b"] } },
	factorial: { fn: "factorial", args: [1, 1], help: { usage: "factorial(n)", about: ["階乗。n! とも書ける", "factorial, also n!"] } },
	min: { fn: "min", args: [1, 50], help: { usage: "min(a, b, c)", about: ["最小値", "smallest"] } },
	max: { fn: "max", args: [1, 50], help: { usage: "max(a, b, c)", about: ["最大値", "largest"] } },
};
const KEYWORD_HELP: Record<string, Usage> = {
	if: { usage: "if(x < a, b, c)", about: ["条件が成り立てば b、そうでなければ c", "b when the condition holds, else c"] },
	and: { usage: "if(x > 0 and x < a, b, c)", about: ["かつ", "both conditions"] },
	or: { usage: "if(x < 0 or x > a, b, c)", about: ["または", "either condition"] },
	not: { usage: "if(not x > a, b, c)", about: ["否定", "the opposite"] },
	sum: { usage: "sum(1/k, k, 1, n)", about: [`総和。式, 動かす文字, 始まり, 終わり。最大 ${MAX_TERMS} 項`, `sum: formula, index, from, to. At most ${MAX_TERMS} terms`] },
	integral: { usage: "integral(t^2, t, a, b)", about: ["数値積分。式, 積分変数, 下端, 上端", "numeric integral: formula, variable, from, to"] },
	diff: { usage: "diff(x^2, x)", about: ["その点での微分係数。式, 変数", "derivative at the current value: formula, variable"] },
};
const KEYWORDS = new Set(Object.keys(KEYWORD_HELP));

export const FORMULA_FUNCTIONS: readonly Usage[] = [...Object.values(TEXT_FUNCTIONS).flatMap(({ help }) => help ?? []), ...Object.values(KEYWORD_HELP)];

export const FORMULA_OPERATORS: readonly Usage[] = [
	{ usage: "a + b - c", about: ["足し算・引き算", "add, subtract"] },
	{ usage: "a * b / c", about: ["掛け算・割り算。左から順に計算", "multiply, divide, from left to right"] },
	{ usage: "x^2", about: ["累乗。-x^2 は -(x^2)", "power. -x^2 is -(x^2)"] },
	{ usage: "2(x + 1)", about: ["掛け算の省略。1/2x は 1/(2x) になるので、* を省略しない方が確実", "multiplication without a sign. 1/2x is 1/(2x), so writing * is safer"] },
	{ usage: "n!", about: ["階乗", "factorial"] },
	{ usage: "x < a", about: ["比較。< <= > >= == != が使える。条件の中で使う", "comparison: < <= > >= == !=, for conditions"] },
	{ usage: "pi", about: ["円周率", "the constant pi"] },
	{ usage: "e", about: ["ネイピア数。同じ名前の変数を定義すると変数になる", "Euler's number, unless a variable has that name"] },
];

type Tok = { t: "num"; v: string } | { t: "name"; v: string } | { t: "op"; v: string } | { t: "end"; v: "" };

function tokenizeText(source: string): Tok[] {
	const text = source
		// Full-width letters, digits and signs from a Japanese keyboard.
		.replace(/[\uff01-\uff5e]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
		.replace(/\u3000/g, " ")
		.replace(/²/g, "^2")
		.replace(/³/g, "^3")
		.replace(/[−–]/g, "-")
		.replace(/[×·⋅]/g, "*")
		.replace(/÷/g, "/")
		.replace(/≤|≦/g, "<=")
		.replace(/≥|≧/g, ">=")
		.replace(/≠/g, "!=");
	const tokens: Tok[] = [];
	const pattern = /\s+|((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)|(\p{L}[\p{L}\p{N}_′]*)|(\*\*|<=|>=|==|!=|&&|\|\||[-+*/^()<>=!?:,%|])/uy;
	let index = 0;
	while (index < text.length) {
		pattern.lastIndex = index;
		const match = pattern.exec(text);
		if (!match) {
			fail("syntax", { detail: String.fromCodePoint(text.codePointAt(index) as number) });
		}
		index = pattern.lastIndex;
		if (match[1] !== undefined) {
			tokens.push({ t: "num", v: match[1] });
		} else if (match[2] !== undefined) {
			tokens.push({ t: "name", v: match[2] });
		} else if (match[3] !== undefined) {
			tokens.push({ t: "op", v: match[3] === "**" ? "^" : match[3] });
		}
	}
	tokens.push({ t: "end", v: "" });
	return tokens;
}

class TextParser {
	private index = 0;
	private depth = 0;

	constructor(
		private readonly tokens: Tok[],
		private readonly known: ReadonlySet<string>
	) {}

	parse(): Expr {
		const expr = this.ternary();
		if (this.peek().t !== "end") {
			this.unexpected();
		}
		return expr;
	}

	private peek(offset = 0): Tok {
		return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
	}

	private take(...values: string[]): string | null {
		const token = this.peek();
		if ((token.t === "op" || token.t === "name") && values.includes(token.v)) {
			this.index += 1;
			return token.v;
		}
		return null;
	}

	private expect(value: string) {
		if (!this.take(value)) {
			this.unexpected();
		}
	}

	private unexpected(): never {
		const token = this.peek();
		if (token.t === "end") {
			fail("incomplete");
		}
		if (token.v === "=") {
			fail("equation");
		}
		fail("syntax", { detail: token.v });
	}

	private nested<T>(run: () => T): T {
		this.depth += 1;
		if (this.depth > MAX_DEPTH) {
			fail("syntax", { detail: "((( …" });
		}
		const result = run();
		this.depth -= 1;
		return result;
	}

	private ternary(): Expr {
		return this.nested(() => {
			const test = this.or();
			if (!this.take("?")) {
				return test;
			}
			const then = this.ternary();
			this.expect(":");
			return { type: "if", test, then, else: this.ternary() };
		});
	}

	private or(): Expr {
		let left = this.and();
		while (this.take("||", "or")) {
			left = { type: "logic", op: "or", args: [left, this.and()] };
		}
		return left;
	}

	private and(): Expr {
		let left = this.not();
		while (this.take("&&", "and")) {
			left = { type: "logic", op: "and", args: [left, this.not()] };
		}
		return left;
	}

	private not(): Expr {
		if (this.take("!", "not")) {
			return this.nested(() => ({ type: "logic", op: "not", args: [this.not()] }));
		}
		return this.comparison();
	}

	private comparison(): Expr {
		let left = this.sum();
		let result: Expr | null = null;
		for (let op = this.take("<", "<=", ">", ">=", "==", "!="); op; op = this.take("<", "<=", ">", ">=", "==", "!=")) {
			const right = this.sum();
			const test: Expr = { type: "cmp", op: op as CompareOp, left, right };
			result = result ? { type: "logic", op: "and", args: [result, test] } : test;
			left = right;
		}
		return result ?? left;
	}

	private sum(): Expr {
		let left = this.product();
		for (let op = this.take("+", "-"); op; op = this.take("+", "-")) {
			left = { type: "bin", op: op as "+" | "-", left, right: this.product() };
		}
		return left;
	}

	private product(): Expr {
		let left = this.implicit();
		for (let op = this.take("*", "/"); op; op = this.take("*", "/")) {
			left = { type: "bin", op: op as "*" | "/", left, right: this.implicit() };
		}
		return left;
	}

	// 2x, 2(x+1), (a+b)(a-b), x y
	private implicit(): Expr {
		let left = this.unary();
		for (;;) {
			const token = this.peek();
			const starts = (token.t === "name" && token.v !== "and" && token.v !== "or") || (token.t === "op" && token.v === "(");
			if (!starts) {
				return left;
			}
			left = { type: "bin", op: "*", left, right: this.power() };
		}
	}

	private unary(): Expr {
		return this.nested(() => {
			if (this.take("-")) {
				return { type: "neg", arg: this.unary() };
			}
			if (this.take("+")) {
				return this.unary();
			}
			return this.power();
		});
	}

	private power(): Expr {
		const base = this.postfix();
		return this.take("^") ? { type: "bin", op: "^", left: base, right: this.unary() } : base;
	}

	private postfix(): Expr {
		let expr = this.primary();
		for (;;) {
			if (this.take("!")) {
				expr = { type: "call", fn: "factorial", args: [expr] };
			} else if (this.take("%")) {
				expr = { type: "bin", op: "*", left: expr, right: { type: "num", value: 0.01 } };
			} else {
				return expr;
			}
		}
	}

	private primary(): Expr {
		const token = this.peek();
		if (token.t === "num") {
			this.index += 1;
			if (this.peek().t === "num") {
				fail("syntax", { detail: `${token.v} ${this.peek().v}` });
			}
			return { type: "num", value: Number(token.v) };
		}
		if (this.take("(")) {
			const inner = this.ternary();
			this.expect(")");
			return inner;
		}
		if (this.take("|")) {
			const inner = this.ternary();
			this.expect("|");
			return { type: "call", fn: "abs", args: [inner] };
		}
		if (token.t !== "name") {
			this.unexpected();
		}
		this.index += 1;
		const word = token.v;
		const called = this.peek().t === "op" && this.peek().v === "(";
		const name = canonicalName(word);
		if (called && !this.known.has(name)) {
			return this.call(word);
		}
		if (word === "pi" || word === "π") {
			return { type: "const", name: "pi" };
		}
		if (Object.prototype.hasOwnProperty.call(TEXT_FUNCTIONS, word) || KEYWORDS.has(word)) {
			fail("syntax", { detail: word });
		}
		return { type: "var", name, latex: nameLatex(name) };
	}

	private args(): Expr[] {
		this.expect("(");
		const args = [this.ternary()];
		while (this.take(",")) {
			args.push(this.ternary());
		}
		this.expect(")");
		return args;
	}

	private boundName(expr: Expr | undefined): { name: string; latex: string } {
		if (expr?.type !== "var") {
			fail("incomplete");
		}
		return expr;
	}

	private call(word: string): Expr {
		if (word === "pi" || word === "π" || word === "e") {
			// pi(r+1): a constant times a bracket.
			return word === "e" ? { type: "var", name: "e", latex: "e" } : { type: "const", name: "pi" };
		}
		const known = Object.prototype.hasOwnProperty.call(TEXT_FUNCTIONS, word) ? TEXT_FUNCTIONS[word] : null;
		if (!known && !KEYWORDS.has(word)) {
			fail("unknownCommand", { detail: `${word}( )` });
		}
		const args = this.args();
		if (known) {
			if (args.length < known.args[0] || args.length > known.args[1]) {
				fail("syntax", { detail: `${word}( )` });
			}
			if (word === "log" && args.length === 2) {
				return { type: "bin", op: "/", left: { type: "call", fn: "ln", args: [args[0]] }, right: { type: "call", fn: "ln", args: [args[1]] } };
			}
			return { type: "call", fn: known.fn, args };
		}
		if (word === "if" && (args.length === 2 || args.length === 3)) {
			return { type: "if", test: args[0], then: args[1], else: args[2] ?? null };
		}
		if ((word === "sum" || word === "integral") && args.length === 4) {
			return { type: "bound", kind: word, ...pickName(this.boundName(args[1])), body: args[0], from: args[2], to: args[3] };
		}
		if (word === "diff" && args.length === 2) {
			return { type: "bound", kind: "diff", ...pickName(this.boundName(args[1])), body: args[0] };
		}
		fail("syntax", { detail: `${word}( )` });
	}
}

function pickName(from: { name: string; latex: string }) {
	return { name: from.name, latex: from.latex };
}

export type FormulaSyntax = "text" | "latex";

// LaTeX has commands or braces; the text form has neither.
export function formulaSyntax(source: string): FormulaSyntax {
	return /[\\{}]/.test(source) ? "latex" : "text";
}

export interface ParsedFormula {
	syntax: FormulaSyntax;
	expr: Expr;
	// "y" in "y = x^2": shown before the formula.
	symbol?: { name: string; latex: string };
}

// The place of a definition's "=" ("y = …"), not one in a condition or a sum's limits.
function definitionSplit(source: string): number {
	let depth = 0;
	for (let index = 0; index < source.length; index += 1) {
		const char = source[index];
		if ("({[".includes(char)) {
			depth += 1;
		} else if (")}]".includes(char)) {
			depth -= 1;
		} else if (char === "=" && depth === 0) {
			const pair = "<>!=:".includes(source[index - 1] ?? "") || source[index + 1] === "=";
			return pair ? -1 : index;
		} else if (source.startsWith("\\begin", index) || source.startsWith("\\sum", index)) {
			return -1;
		}
	}
	return -1;
}

// Reads a formula. `known` are the simulation's variables, so x(x+1) can be x × (x+1). Throws
// CalcError with the reason.
export function parseFormulaSource(source: string, known: ReadonlySet<string> = new Set()): ParsedFormula {
	const trimmed = source.trim();
	if (!trimmed) {
		fail("incomplete");
	}
	if (trimmed.length > MAX_FORMULA_LENGTH) {
		fail("syntax", { detail: `${trimmed.slice(0, 20)}…` });
	}
	const syntax = formulaSyntax(trimmed);
	const read = (text: string): Expr => {
		if (syntax === "text") {
			return new TextParser(tokenizeText(text), known).parse();
		}
		checkNesting(text);
		try {
			return canonical(parseExpression(tokenize(text), text, { extended: true }));
		} catch (error) {
			if (error instanceof UnitError) {
				fail(error.code, { detail: error.detail });
			}
			throw error;
		}
	};
	const at = definitionSplit(trimmed.replace(/＝/g, "="));
	if (at > 0) {
		const left = read(trimmed.slice(0, at));
		if (left.type !== "var") {
			fail("equation");
		}
		return { syntax, expr: read(trimmed.slice(at + 1)), symbol: pickName(left) };
	}
	return { syntax, expr: read(trimmed) };
}

function checkNesting(text: string) {
	let depth = 0;
	for (const char of text) {
		if ("({[".includes(char)) {
			depth += 1;
			if (depth > MAX_DEPTH) {
				fail("syntax", { detail: "((( …" });
			}
		} else if (")}]".includes(char)) {
			depth -= 1;
		}
	}
}

// The tree with every name in its one spelling.
function canonical(expr: Expr): Expr {
	switch (expr.type) {
		case "var":
			return { ...expr, name: canonicalName(expr.name) };
		case "neg":
			return { ...expr, arg: canonical(expr.arg) };
		case "bin":
		case "cmp":
			return { ...expr, left: canonical(expr.left), right: canonical(expr.right) };
		case "call":
			return { ...expr, args: expr.args.map(canonical) };
		case "logic":
			return { ...expr, args: expr.args.map(canonical) };
		case "if":
			return { ...expr, test: canonical(expr.test), then: canonical(expr.then), else: expr.else ? canonical(expr.else) : null };
		case "bound":
			return {
				...expr,
				name: canonicalName(expr.name),
				body: canonical(expr.body),
				from: expr.from ? canonical(expr.from) : undefined,
				to: expr.to ? canonical(expr.to) : undefined,
			};
		default:
			return expr;
	}
}

// The variables a formula needs values for, in order of first use. "e" counts only when it is one of
// the simulation's own variables (see compile.ts).
export function freeVariables(expr: Expr, into: string[] = [], bound: readonly string[] = []): string[] {
	switch (expr.type) {
		case "var":
			if (!bound.includes(expr.name) && !into.includes(expr.name)) {
				into.push(expr.name);
			}
			break;
		case "neg":
			freeVariables(expr.arg, into, bound);
			break;
		case "bin":
		case "cmp":
			freeVariables(expr.left, into, bound);
			freeVariables(expr.right, into, bound);
			break;
		case "call":
		case "logic":
			expr.args.forEach((arg) => freeVariables(arg, into, bound));
			break;
		case "if":
			freeVariables(expr.test, into, bound);
			freeVariables(expr.then, into, bound);
			if (expr.else) {
				freeVariables(expr.else, into, bound);
			}
			break;
		case "bound":
			if (expr.kind === "diff") {
				// The derivative is taken at the variable's current value.
				freeVariables({ type: "var", name: expr.name, latex: expr.latex }, into, bound);
				freeVariables(expr.body, into, bound);
			} else {
				if (expr.from) {
					freeVariables(expr.from, into, bound);
				}
				if (expr.to) {
					freeVariables(expr.to, into, bound);
				}
				freeVariables(expr.body, into, [...bound, expr.name]);
			}
			break;
	}
	return into;
}

// ---------------------------------------------------------------- writing

// How tightly a written part holds together; brackets go around a part that is looser than its place.
const P = { test: 0, add: 1, neg: 1.5, bound: 1.7, mul: 2, implicit: 2.5, pow: 4, atom: 5 } as const;

interface Written {
	s: string;
	p: number;
}

export interface WriteOptions {
	// Values to write in place of variables ("the formula with its values").
	values?: ReadonlyMap<string, string>;
	// How a variable is spelled in the note ("omega_n" for ω_n), for the text form.
	spelling?: ReadonlyMap<string, string>;
	// The simulation has a variable named e, so e isn't Napier's number.
	ownE?: boolean;
}

const CMP_LATEX: Record<CompareOp, string> = { "<": "<", "<=": "\\le", ">": ">", ">=": "\\ge", "==": "=", "!=": "\\ne" };
const NATIVE_LATEX: Partial<Record<FunctionName, string>> = {
	sin: "\\sin",
	cos: "\\cos",
	tan: "\\tan",
	asin: "\\arcsin",
	acos: "\\arccos",
	atan: "\\arctan",
	sinh: "\\sinh",
	cosh: "\\cosh",
	tanh: "\\tanh",
	ln: "\\ln",
	log10: "\\log",
	min: "\\min",
	max: "\\max",
	exp: "\\exp",
};

const paren = (text: string) => `\\left(${text}\\right)`;

function numberLatex(value: number): Written {
	const match = /^(-?[\d.]+)e([-+]\d+)$/.exec(String(value));
	if (match) {
		return { s: `${match[1]}\\times10^{${Number(match[2])}}`, p: value < 0 ? P.neg : P.mul };
	}
	return { s: String(value), p: value < 0 ? P.neg : P.atom };
}

export function toLatex(expr: Expr, options: WriteOptions = {}): string {
	return latexOf(expr, options).s;
}

function latexOf(expr: Expr, options: WriteOptions): Written {
	const at = (part: Expr, least: number): string => {
		const written = latexOf(part, options);
		return written.p >= least ? written.s : paren(written.s);
	};
	switch (expr.type) {
		case "num":
			return numberLatex(expr.value);
		case "const":
			return { s: "\\pi", p: P.atom };
		case "unit":
			return { s: `\\mathrm{${expr.text}}`, p: P.atom };
		case "var": {
			const value = options.values?.get(expr.name);
			if (value !== undefined) {
				return { s: value, p: value.startsWith("-") ? P.neg : value.includes("\\times") ? P.mul : P.atom };
			}
			return { s: expr.latex, p: P.atom };
		}
		case "neg":
			return { s: `-${at(expr.arg, P.mul)}`, p: P.neg };
		case "bin":
			switch (expr.op) {
				case "+":
				case "-":
					return { s: `${at(expr.left, P.add)}${expr.op}${at(expr.right, expr.op === "-" ? P.mul : P.bound)}`, p: P.add };
				case "/":
					return { s: `\\frac{${toLatex(expr.left, options)}}{${toLatex(expr.right, options)}}`, p: P.mul };
				case "*": {
					// -a·b is -(a·b): no brackets around the first factor.
					const first = latexOf(expr.left, options);
					const negative = first.p === P.neg;
					const left = negative || first.p >= P.mul ? first.s : paren(first.s);
					const right = at(expr.right, P.mul);
					// 2·3 needs a sign; 2x, 2(x+1) and x y don't.
					const digits = /^[\d.]/.test(right) || (/\d\}?$/.test(left) && /^\\frac\{[\d.]/.test(right));
					const close = right.startsWith("\\left(");
					return { s: digits ? `${left}\\times ${right}` : close ? `${left}${right}` : `${left}\\,${right}`, p: negative ? P.neg : P.mul };
				}
				case "^": {
					const exponent = toLatex(expr.right, options);
					const base = expr.left;
					if (base.type === "call" && ["sin", "cos", "tan"].includes(base.fn) && expr.right.type === "num" && expr.right.value > 0) {
						return { s: `${NATIVE_LATEX[base.fn] ?? ""}^{${exponent}}${paren(toLatex(base.args[0], options))}`, p: P.implicit };
					}
					return { s: `${at(base, P.atom)}^{${exponent}}`, p: P.pow };
				}
			}
			break;
		case "call": {
			const args = expr.args.map((arg) => toLatex(arg, options));
			switch (expr.fn) {
				case "sqrt":
					return { s: `\\sqrt{${args[0]}}`, p: P.atom };
				case "cbrt":
					return { s: `\\sqrt[3]{${args[0]}}`, p: P.atom };
				case "root":
					return { s: `\\sqrt[${args[1]}]{${args[0]}}`, p: P.atom };
				case "abs":
					return { s: `\\left|${args[0]}\\right|`, p: P.atom };
				case "floor":
					return { s: `\\lfloor ${args[0]}\\rfloor`, p: P.atom };
				case "ceil":
					return { s: `\\lceil ${args[0]}\\rceil`, p: P.atom };
				case "factorial":
					return { s: `${at(expr.args[0], P.atom)}!`, p: P.pow };
				case "log2":
					return { s: `\\log_{2}${paren(args[0])}`, p: P.implicit };
				case "exp":
					if (!options.ownE) {
						return { s: `e^{${args[0]}}`, p: P.pow };
					}
					break;
			}
			return { s: `${NATIVE_LATEX[expr.fn] ?? `\\operatorname{${expr.fn}}`}${paren(args.join(","))}`, p: P.implicit };
		}
		case "cmp":
			return { s: `${at(expr.left, P.add)}${CMP_LATEX[expr.op]} ${at(expr.right, P.add)}`, p: P.test };
		case "logic":
			if (expr.op === "not") {
				return { s: `\\lnot ${paren(toLatex(expr.args[0], options))}`, p: P.test };
			}
			return {
				s: expr.args
					.map((arg) => (arg.type === "logic" && arg.op !== expr.op ? paren(toLatex(arg, options)) : toLatex(arg, options)))
					.join(expr.op === "and" ? "\\land " : "\\lor "),
				p: P.test,
			};
		case "if": {
			const rows: string[] = [];
			let rest: Expr | null = expr;
			while (rest?.type === "if") {
				rows.push(`${toLatex(rest.then, options)} & ${toLatex(rest.test, options)}`);
				rest = rest.else;
			}
			if (rest) {
				rows.push(`${toLatex(rest, options)} & \\mathrm{otherwise}`);
			}
			return { s: `\\begin{cases}${rows.join("\\\\ ")}\\end{cases}`, p: P.atom };
		}
		case "bound": {
			// The bound variable never takes a value from outside.
			const inner = options.values?.has(expr.name) ? { ...options, values: new Map([...options.values].filter(([name]) => name !== expr.name)) } : options;
			const body = latexOf(expr.body, inner);
			if (expr.kind === "diff") {
				const derivative = `\\frac{\\mathrm{d}}{\\mathrm{d}${expr.latex}}${paren(body.s)}`;
				const at = options.values?.get(expr.name);
				return at === undefined ? { s: derivative, p: P.bound } : { s: `\\left.${derivative}\\right|_{${expr.latex}=${at}}`, p: P.atom };
			}
			const from = expr.from ? toLatex(expr.from, options) : "";
			const to = expr.to ? toLatex(expr.to, options) : "";
			if (expr.kind === "sum") {
				return { s: `\\sum_{${expr.latex}=${from}}^{${to}}${body.p >= P.mul ? body.s : paren(body.s)}`, p: P.bound };
			}
			return { s: `\\int_{${from}}^{${to}}${body.p >= P.mul ? body.s : paren(body.s)}\\,\\mathrm{d}${expr.latex}`, p: P.bound };
		}
	}
	return { s: "?", p: P.atom };
}

export function toText(expr: Expr, options: WriteOptions = {}): string {
	return textOf(expr, options).s;
}

function textOf(expr: Expr, options: WriteOptions): Written {
	const at = (part: Expr, least: number): string => {
		const written = textOf(part, options);
		return written.p >= least ? written.s : `(${written.s})`;
	};
	const list = (...parts: (Expr | null | undefined)[]) => parts.filter((part): part is Expr => Boolean(part)).map((part) => toText(part, options)).join(", ");
	const spell = (name: string) => options.spelling?.get(name) ?? name;
	switch (expr.type) {
		case "num":
			return { s: String(expr.value), p: expr.value < 0 ? P.neg : P.atom };
		case "const":
			return { s: "pi", p: P.atom };
		case "unit":
			return { s: expr.text, p: P.atom };
		case "var":
			return { s: spell(expr.name), p: P.atom };
		case "neg":
			return { s: `-${at(expr.arg, P.mul)}`, p: P.neg };
		case "bin":
			switch (expr.op) {
				case "+":
				case "-":
					return { s: `${at(expr.left, P.add)}${expr.op}${at(expr.right, P.mul)}`, p: P.add };
				case "*":
					return { s: `${at(expr.left, P.mul)}*${at(expr.right, P.implicit)}`, p: P.mul };
				case "/":
					return { s: `${at(expr.left, P.mul)}/${at(expr.right, P.implicit)}`, p: P.mul };
				case "^":
					return { s: `${at(expr.left, P.atom)}^${at(expr.right, P.pow)}`, p: P.pow };
			}
			break;
		case "call":
			return { s: `${expr.fn}(${list(...expr.args)})`, p: P.atom };
		case "cmp":
			return { s: `${at(expr.left, P.add)} ${expr.op} ${at(expr.right, P.add)}`, p: P.test };
		case "logic":
			if (expr.op === "not") {
				return { s: `not (${toText(expr.args[0], options)})`, p: P.test };
			}
			return { s: expr.args.map((arg) => (arg.type === "logic" ? `(${toText(arg, options)})` : toText(arg, options))).join(` ${expr.op} `), p: P.test };
		case "if":
			return { s: `if(${list(expr.test, expr.then, expr.else)})`, p: P.atom };
		case "bound":
			if (expr.kind === "diff") {
				return { s: `diff(${toText(expr.body, options)}, ${spell(expr.name)})`, p: P.atom };
			}
			return { s: `${expr.kind}(${toText(expr.body, options)}, ${spell(expr.name)}, ${list(expr.from, expr.to)})`, p: P.atom };
	}
	return { s: "?", p: P.atom };
}
