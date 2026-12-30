// Reading a formula's LaTeX for calculation: a tokenizer and a recursive-descent parser that build a
// small expression tree. The LaTeX shown in the note is never changed; this is a separate reading of
// it. No eval, no math.js text parser: only the constructs below are understood, and anything else
// (integrals, matrices, ±, …) is reported as unsupported rather than guessed.
//
// How names are read (the rules shown in the manual):
//  - One letter is one variable: "bh" is b × h, as in handwriting. Greek letters (\sigma) too.
//  - A subscript belongs to the name: F_1, F_{1}, \sigma_t, P_{cr}, L_{10h}, \delta_{\max} are each one
//    variable; F_1 and F_2 are different variables.
//  - A name of several letters is written \mathrm{…}, \text{…}, \mathit{…} or \operatorname{…}.
//  - \Delta before a letter belongs to it: \Delta L and \Delta T are variables "ΔL" and "ΔT".
//  - Function names (\sin, \cos, \tan, \arcsin…, \log, \ln, \exp, \min, \max) are never variables.
//  - \pi is π. e is Napier's number unless the note gives e a value or lists it as a variable.
//  - \mathrm{…} holding a unit (\mathrm{mm}, \mathrm{N/mm^2}) is that unit; 30^\circ is 30 degrees.
//  - Multiplication without a sign binds tighter than ×, ÷ and /: a/bc is a/(bc).
//  - Several formulas in one block are separated by a comma, a semicolon or a line break (\\).
//
// No Obsidian imports (tests/unit/calc-parser.test.ts).

import { parseUnit, UnitError } from "./units";
import type { Quantity } from "./mathjs";

export type FunctionName = "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "log10" | "ln" | "log" | "exp" | "min" | "max" | "sqrt" | "root" | "abs" | ExtendedFunctionName;

// Read only in the extended syntax (simulations, see ParserOptions).
export type ExtendedFunctionName = "floor" | "ceil" | "round" | "sinh" | "cosh" | "tanh" | "log2" | "cbrt" | "sign" | "mod" | "atan2" | "factorial";

export type CompareOp = "<" | "<=" | ">" | ">=" | "==" | "!=";

export type Expr =
	| { type: "num"; value: number }
	| { type: "var"; name: string; latex: string }
	| { type: "const"; name: "pi" }
	| { type: "unit"; value: Quantity; text: string }
	| { type: "neg"; arg: Expr }
	| { type: "bin"; op: "+" | "-" | "*" | "/" | "^"; left: Expr; right: Expr }
	| { type: "call"; fn: FunctionName; args: Expr[] }
	// The extended syntax only: conditions, piecewise values, sums, integrals and derivatives.
	| { type: "cmp"; op: CompareOp; left: Expr; right: Expr }
	| { type: "logic"; op: "and" | "or" | "not"; args: Expr[] }
	| { type: "if"; test: Expr; then: Expr; else: Expr | null }
	| { type: "bound"; kind: "sum" | "integral" | "diff"; name: string; latex: string; body: Expr; from?: Expr; to?: Expr };

// Why a formula can't be calculated. `code` picks the message (calc.issue.<code>).
export type IssueCode =
	| "syntax"
	| "incomplete"
	| "unsupported"
	| "equation"
	| "unknownCommand"
	| "unknownUnit"
	| "unitSyntax"
	| "undefined"
	| "divByZero"
	| "unitMismatch"
	| "exponentUnit"
	| "functionUnit"
	| "domain"
	| "infinite"
	| "circular"
	| "dependency"
	| "invalidValue"
	| "chainMismatch"
	| "resultUnitMismatch"
	| "forwardReference"
	| "redefined";

export interface Issue {
	code: IssueCode;
	// Filled into the message: {name}, {detail}, …
	params?: Record<string, string>;
}

export class CalcError extends Error {
	constructor(readonly issue: Issue) {
		super(issue.code + (issue.params ? ` ${JSON.stringify(issue.params)}` : ""));
	}
}

function fail(code: IssueCode, params?: Record<string, string>): never {
	throw new CalcError({ code, params });
}

export type Statement =
	// name = expr (= expr …): defines name. With several right-hand sides, the first that can be
	// calculated is used and the others are checked against it.
	| { kind: "define"; name: string; latex: string; rhs: Expr[]; source: string }
	// An expression to show the value of (with or without a trailing "=").
	| { kind: "evaluate"; expr: Expr; source: string }
	// Part of the formula that can't be calculated, with the reason.
	| { kind: "invalid"; issue: Issue; source: string };

// ---------------------------------------------------------------- tokens

type Token =
	// `split`: the rest of a number whose first digit was a script (x^23 is x²·3).
	| { t: "num"; v: string; s: number; e: number; split?: boolean }
	| { t: "letter"; v: string; s: number; e: number }
	| { t: "cmd"; v: string; s: number; e: number }
	| { t: "styled"; v: string; style: string; s: number; e: number }
	| { t: "char"; v: string; s: number; e: number }
	| { t: "begin" | "end"; v: string; s: number; e: number };

export const GREEK: Record<string, string> = {
	alpha: "α",
	beta: "β",
	gamma: "γ",
	delta: "δ",
	epsilon: "ϵ",
	varepsilon: "ε",
	zeta: "ζ",
	eta: "η",
	theta: "θ",
	vartheta: "ϑ",
	iota: "ι",
	kappa: "κ",
	lambda: "λ",
	mu: "μ",
	nu: "ν",
	xi: "ξ",
	rho: "ρ",
	varrho: "ϱ",
	sigma: "σ",
	varsigma: "ς",
	tau: "τ",
	upsilon: "υ",
	phi: "ϕ",
	varphi: "φ",
	chi: "χ",
	psi: "ψ",
	omega: "ω",
	Gamma: "Γ",
	Delta: "Δ",
	Theta: "Θ",
	Lambda: "Λ",
	Xi: "Ξ",
	Pi: "Π",
	Sigma: "Σ",
	Upsilon: "Υ",
	Phi: "Φ",
	Psi: "Ψ",
	Omega: "Ω",
};

const GREEK_LATEX: Record<string, string> = Object.fromEntries(Object.entries(GREEK).map(([name, char]) => [char, `\\${name}`]));

const FUNCTIONS: Record<string, FunctionName> = {
	sin: "sin",
	cos: "cos",
	tan: "tan",
	arcsin: "asin",
	arccos: "acos",
	arctan: "atan",
	asin: "asin",
	acos: "acos",
	atan: "atan",
	log: "log10",
	lg: "log10",
	ln: "ln",
	exp: "exp",
	min: "min",
	max: "max",
	abs: "abs",
	sqrt: "sqrt",
};

// Functions, brackets and relations of the extended syntax. Without it they are reported as before.
const EXTENDED_FUNCTIONS: Record<string, FunctionName> = {
	floor: "floor",
	ceil: "ceil",
	round: "round",
	sinh: "sinh",
	cosh: "cosh",
	tanh: "tanh",
	cbrt: "cbrt",
	sign: "sign",
	sgn: "sign",
	mod: "mod",
	atan2: "atan2",
	log2: "log2",
};
const SEVERAL_ARGUMENTS = new Set<FunctionName>(["min", "max", "mod", "atan2"]);
const RELATIONS: Record<string, CompareOp> = { "<": "<", ">": ">", "=": "==", lt: "<", le: "<=", leq: "<=", leqslant: "<=", gt: ">", ge: ">=", geq: ">=", geqslant: ">=", ne: "!=", neq: "!=" };
const ENDS_FACTOR = new Set(["rfloor", "rceil", "land", "wedge", "lor", "vee", "text", ...Object.keys(RELATIONS)]);

export interface ParserOptions {
	// Also read floor/ceiling, piecewise definitions, sums, definite integrals and derivatives, and
	// never read \mathrm{…} as a unit. For simulations, which calculate with plain numbers.
	extended?: boolean;
}

const INVERSE: Partial<Record<FunctionName, FunctionName>> = { sin: "asin", cos: "acos", tan: "atan" };

// Commands that are spacing or sizing only.
const IGNORED = new Set([
	",",
	";",
	":",
	"!",
	" ",
	"quad",
	"qquad",
	"enspace",
	"thinspace",
	"medspace",
	"thickspace",
	"displaystyle",
	"textstyle",
	"left",
	"right",
	"middle",
	"big",
	"Big",
	"bigg",
	"Bigg",
	"bigl",
	"bigr",
	"Bigl",
	"Bigr",
	"biggl",
	"biggr",
	"Biggl",
	"Biggr",
	"limits",
	"nolimits",
	"mathstrut",
	"strut",
	"phantom",
]);

const STYLES = new Set(["mathrm", "text", "textrm", "mathit", "textit", "operatorname", "mathbf", "boldsymbol", "mathsf", "textbf", "textsf", "mathnormal"]);

const UNSUPPORTED: Record<string, string> = {
	int: "integral",
	iint: "integral",
	iiint: "integral",
	oint: "integral",
	sum: "sum",
	prod: "product",
	lim: "limit",
	partial: "derivative",
	nabla: "derivative",
	vec: "vector",
	overrightarrow: "vector",
	pm: "plusMinus",
	mp: "plusMinus",
	infty: "infinity",
	le: "relation",
	leq: "relation",
	ge: "relation",
	geq: "relation",
	lt: "relation",
	gt: "relation",
	ne: "relation",
	neq: "relation",
	approx: "relation",
	equiv: "relation",
	sim: "relation",
	simeq: "relation",
	propto: "relation",
	leqq: "relation",
	geqq: "relation",
	to: "relation",
	rightarrow: "relation",
	Rightarrow: "relation",
	sinh: "function",
	cosh: "function",
	tanh: "function",
	cot: "function",
	sec: "function",
	csc: "function",
	det: "function",
	binom: "function",
	mod: "function",
	bmod: "function",
	cdots: "sum",
	ldots: "sum",
	dots: "sum",
};

const MATRIX_ENVS = new Set(["matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "smallmatrix", "cases", "array", "dcases"]);

const CASES_ENVS = new Set(["cases", "dcases"]);

const ACCENTS: Record<string, string> = { bar: "\u0304", overline: "\u0305", hat: "\u0302", widehat: "\u0302", dot: "\u0307", ddot: "\u0308", tilde: "\u0303", widetilde: "\u0303" };

function readBraced(source: string, open: number): number {
	// `open` is at "{"; returns the index after the matching "}".
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (char === "\\") {
			index += 1;
			continue;
		}
		if (char === "{") {
			depth += 1;
		} else if (char === "}") {
			depth -= 1;
			if (depth === 0) {
				return index + 1;
			}
		}
	}
	return -1;
}

export function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let index = 0;
	// "&" separates value and condition in \begin{cases}; everywhere else it is layout.
	let cases = 0;
	while (index < source.length) {
		const char = source[index];
		const start = index;
		if (char === "&" && cases > 0) {
			tokens.push({ t: "char", v: "&", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (/\s/.test(char) || char === "&" || char === "~") {
			index += 1;
			continue;
		}
		if (/[0-9.]/.test(char)) {
			let end = index;
			let text = "";
			for (;;) {
				const match = /^[0-9]*\.?[0-9]*/.exec(source.slice(end));
				if (match && match[0]) {
					text += match[0];
					end += match[0].length;
				}
				// MathLive writes a decimal comma as {,}.
				if (source.startsWith("{,}", end) && /[0-9]/.test(source[end + 3] ?? "")) {
					text += ".";
					end += 3;
					continue;
				}
				break;
			}
			if (text === ".") {
				tokens.push({ t: "char", v: ".", s: start, e: end });
			} else {
				tokens.push({ t: "num", v: text, s: start, e: end });
			}
			index = end;
			continue;
		}
		if (char === "\\") {
			const next = source[index + 1];
			if (next === undefined) {
				fail("incomplete");
			}
			if (!/[A-Za-z]/.test(next)) {
				index += 2;
				if (next === "\\") {
					tokens.push({ t: "char", v: "\\\\", s: start, e: index });
				} else if (next === "{" || next === "}") {
					tokens.push({ t: "char", v: next === "{" ? "(" : ")", s: start, e: index });
				} else if (next === "%") {
					tokens.push({ t: "char", v: "%", s: start, e: index });
				} else if (next === "|") {
					tokens.push({ t: "char", v: "|", s: start, e: index });
				}
				// \, \; \: \! "\ " are spacing.
				continue;
			}
			const match = /^[A-Za-z]+/.exec(source.slice(index + 1));
			const name = match ? match[0] : "";
			index += 1 + name.length;
			if (name === "begin" || name === "end") {
				while (source[index] === " ") {
					index += 1;
				}
				if (source[index] === "{") {
					const close = readBraced(source, index);
					if (close < 0) {
						fail("incomplete");
					}
					tokens.push({ t: name, v: source.slice(index + 1, close - 1).trim(), s: start, e: close });
					if (CASES_ENVS.has(tokens[tokens.length - 1].v)) {
						cases += name === "begin" ? 1 : -1;
					}
					index = close;
					// Arguments of array environments ({cc}) are layout only.
					if (source[index] === "{" && name === "begin") {
						const skip = readBraced(source, index);
						if (skip > 0 && /^\{[lcr|]*\}$/.test(source.slice(index, skip))) {
							index = skip;
						}
					}
				}
				continue;
			}
			if (STYLES.has(name)) {
				while (source[index] === " ") {
					index += 1;
				}
				if (source[index] !== "{") {
					// \mathrm x: one character.
					const one = source[index] ?? "";
					tokens.push({ t: "styled", v: one, style: name, s: start, e: index + 1 });
					index += 1;
					continue;
				}
				const close = readBraced(source, index);
				if (close < 0) {
					fail("incomplete");
				}
				tokens.push({ t: "styled", v: source.slice(index + 1, close - 1), style: name, s: start, e: close });
				index = close;
				continue;
			}
			if (name === "placeholder") {
				fail("incomplete");
			}
			if (IGNORED.has(name)) {
				if (name === "left" || name === "right") {
					// \left. and \right. are empty delimiters.
					while (source[index] === " ") {
						index += 1;
					}
					if (source[index] === ".") {
						index += 1;
					} else if (source[index] === "|" || source.startsWith("\\vert", index) || source.startsWith("\\lvert", index) || source.startsWith("\\rvert", index)) {
						const length = source[index] === "|" ? 1 : source.startsWith("\\vert", index) ? 5 : 6;
						tokens.push({ t: "char", v: name === "left" ? "|(" : "|)", s: start, e: index + length });
						index += length;
					}
				}
				if (name === "phantom") {
					// Its argument takes up space but isn't part of the formula.
					while (source[index] === " ") {
						index += 1;
					}
					if (source[index] === "{") {
						const close = readBraced(source, index);
						index = close < 0 ? source.length : close;
					}
				}
				continue;
			}
			if (name === "lvert" || name === "lVert") {
				tokens.push({ t: "char", v: "|(", s: start, e: index });
				continue;
			}
			if (name === "rvert" || name === "rVert") {
				tokens.push({ t: "char", v: "|)", s: start, e: index });
				continue;
			}
			if (name === "vert" || name === "mid") {
				tokens.push({ t: "char", v: "|", s: start, e: index });
				continue;
			}
			if (name === "cdot" || name === "times" || name === "ast" || name === "cdotp") {
				tokens.push({ t: "char", v: "*", s: start, e: index });
				continue;
			}
			if (name === "div") {
				tokens.push({ t: "char", v: "/", s: start, e: index });
				continue;
			}
			if (name === "lbrack" || name === "lbrace" || name === "lparen") {
				tokens.push({ t: "char", v: "(", s: start, e: index });
				continue;
			}
			if (name === "rbrack" || name === "rbrace" || name === "rparen") {
				tokens.push({ t: "char", v: ")", s: start, e: index });
				continue;
			}
			if (name === "coloneqq" || name === "coloneq" || name === "eqqcolon") {
				tokens.push({ t: "char", v: "=", s: start, e: index });
				continue;
			}
			if (name === "lbrace" || name === "rbrace") {
				continue;
			}
			tokens.push({ t: "cmd", v: name, s: start, e: index });
			continue;
		}
		if (/[A-Za-z]/.test(char)) {
			tokens.push({ t: "letter", v: char, s: start, e: index + 1 });
			index += 1;
			continue;
		}
		const greek = GREEK_LATEX[char];
		if (greek || /[α-ωΑ-Ω]/.test(char)) {
			tokens.push({ t: "letter", v: char, s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (char === "°") {
			tokens.push({ t: "cmd", v: "degree", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (char === "π") {
			tokens.push({ t: "cmd", v: "pi", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (char === "−") {
			tokens.push({ t: "char", v: "-", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (char === "×" || char === "·" || char === "⋅") {
			tokens.push({ t: "char", v: "*", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if (char === "÷") {
			tokens.push({ t: "char", v: "/", s: start, e: index + 1 });
			index += 1;
			continue;
		}
		if ("+-*/=()[]{}|^_,;'!<>:%".includes(char)) {
			if (char === ":" && source[index + 1] === "=") {
				tokens.push({ t: "char", v: "=", s: start, e: index + 2 });
				index += 2;
				continue;
			}
			tokens.push({ t: "char", v: char, s: start, e: index + 1 });
			index += 1;
			continue;
		}
		fail("syntax", { detail: char });
	}
	return tokens;
}

// ---------------------------------------------------------------- splitting into statements

function isOpen(token: Token): boolean {
	return token.t === "char" && (token.v === "(" || token.v === "[" || token.v === "{" || token.v === "|(");
}

function isClose(token: Token): boolean {
	return token.t === "char" && (token.v === ")" || token.v === "]" || token.v === "}" || token.v === "|)");
}

// Splits at top-level separators. Brackets that don't match are left for the parser to report.
function splitTop(tokens: Token[], separators: Set<string>): Token[][] {
	const parts: Token[][] = [[]];
	let depth = 0;
	for (const token of tokens) {
		if (isOpen(token) || token.t === "begin") {
			depth += 1;
		} else if (isClose(token) || token.t === "end") {
			depth = Math.max(0, depth - 1);
		}
		if (depth === 0 && token.t === "char" && separators.has(token.v)) {
			parts.push([]);
			continue;
		}
		parts[parts.length - 1].push(token);
	}
	return parts;
}

const ALIGN_ENVS = new Set(["aligned", "align", "align*", "gathered", "gather", "gather*", "split", "equation", "equation*", "alignedat", "multline", "multline*"]);

// The statements of a formula: "a=…, b=…" or the lines of an aligned environment.
export function parseFormula(latex: string): Statement[] {
	let tokens: Token[];
	try {
		tokens = tokenize(latex);
	} catch (error) {
		return [{ kind: "invalid", issue: issueOf(error), source: latex }];
	}
	// Alignment environments only lay out lines: their lines are statements.
	const matrix = tokens.find((token) => (token.t === "begin" || token.t === "end") && MATRIX_ENVS.has(token.v));
	if (matrix) {
		return [{ kind: "invalid", issue: { code: "unsupported", params: { detail: "matrix" } }, source: latex }];
	}
	tokens = tokens.filter((token) => !((token.t === "begin" || token.t === "end") && ALIGN_ENVS.has(token.v)));
	const statements: Statement[] = [];
	for (const part of splitTop(tokens, new Set([",", ";", "\\\\"]))) {
		if (part.length === 0) {
			continue;
		}
		const source = latex.slice(part[0].s, part[part.length - 1].e);
		statements.push(parseStatement(part, latex, source));
	}
	return statements;
}

function issueOf(error: unknown): Issue {
	if (error instanceof CalcError) {
		return error.issue;
	}
	if (error instanceof UnitError) {
		return { code: error.code, params: { detail: error.detail } };
	}
	return { code: "syntax", params: { detail: String(error) } };
}

function parseStatement(tokens: Token[], latex: string, source: string): Statement {
	try {
		const parts = splitTop(tokens, new Set(["="]));
		// "F/A =" or "x =": show the value.
		while (parts.length > 1 && parts[parts.length - 1].length === 0) {
			parts.pop();
		}
		if (parts.some((part) => part.length === 0)) {
			fail("incomplete");
		}
		if (parts.length === 1) {
			return { kind: "evaluate", expr: parseExpression(parts[0], latex), source };
		}
		const lhs = new Parser(parts[0], latex);
		const target = lhs.identifierOnly();
		if (!target) {
			// Parse it anyway, so unsupported parts are named rather than "equation".
			parseExpression(parts[0], latex);
			for (const part of parts.slice(1)) {
				parseExpression(part, latex);
			}
			fail("equation");
		}
		return { kind: "define", name: target.name, latex: target.latex, rhs: parts.slice(1).map((part) => parseExpression(part, latex)), source };
	} catch (error) {
		return { kind: "invalid", issue: issueOf(error), source };
	}
}

export function parseExpression(tokens: Token[], latex: string, options: ParserOptions = {}): Expr {
	const parser = new Parser(tokens, latex, options.extended ?? false);
	const expr = parser.expression();
	parser.expectEnd();
	return expr;
}

// Reads one variable name written in LaTeX ("\sigma_t"), for template variable lists. Null when it
// isn't one name.
export function parseVariableName(latex: string): { name: string; latex: string } | null {
	try {
		const tokens = tokenize(latex);
		if (tokens.length === 0) {
			return null;
		}
		return new Parser(tokens, latex).identifierOnly();
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- the parser

class Parser {
	private index = 0;
	private absDepth = 0;

	constructor(
		private readonly tokens: Token[],
		private readonly source: string,
		private readonly extended = false
	) {}

	private peek(offset = 0): Token | undefined {
		return this.tokens[this.index + offset];
	}

	private next(): Token {
		const token = this.tokens[this.index];
		if (!token) {
			fail("incomplete");
		}
		this.index += 1;
		return token;
	}

	private isChar(token: Token | undefined, value: string): boolean {
		return token?.t === "char" && token.v === value;
	}

	private expectChar(value: string) {
		const token = this.peek();
		if (!token) {
			fail("incomplete");
		}
		if (!this.isChar(token, value)) {
			fail("syntax", { detail: this.text(token) });
		}
		this.index += 1;
	}

	private text(token: Token): string {
		return this.source.slice(token.s, token.e);
	}

	expectEnd() {
		const token = this.peek();
		if (token) {
			this.unexpected(token);
		}
	}

	private unexpected(token: Token): never {
		if (token.t === "cmd") {
			this.checkSupported(token.v);
		}
		if (this.isChar(token, "=")) {
			fail("equation");
		}
		if (this.isChar(token, "<") || this.isChar(token, ">")) {
			fail("unsupported", { detail: "relation" });
		}
		if (this.isChar(token, "!")) {
			fail("unsupported", { detail: "factorial" });
		}
		fail("syntax", { detail: this.text(token) });
	}

	private checkSupported(name: string) {
		if (UNSUPPORTED[name]) {
			fail("unsupported", { detail: UNSUPPORTED[name] });
		}
	}

	// The whole token list is one variable name, or null.
	identifierOnly(): { name: string; latex: string } | null {
		const token = this.peek();
		if (!token || !this.startsIdentifier(token)) {
			return null;
		}
		try {
			const expr = this.primary();
			if (expr.type !== "var" || this.peek()) {
				return null;
			}
			return { name: expr.name, latex: expr.latex };
		} catch {
			return null;
		}
	}

	private startsIdentifier(token: Token): boolean {
		if (token.t === "letter") {
			return true;
		}
		if (token.t === "cmd") {
			return token.v in GREEK || token.v in ACCENTS;
		}
		if (token.t === "styled") {
			const content = styledText(token.v, this.extended);
			if (this.extended) {
				return content !== "" && !FUNCTIONS[content] && !EXTENDED_FUNCTIONS[content] && content !== "e";
			}
			return content !== "" && !FUNCTIONS[content] && content !== "e" && !(token.style === "mathrm" && looksLikeUnit(token.v));
		}
		return false;
	}

	expression(): Expr {
		let left = this.term();
		for (;;) {
			const token = this.peek();
			if (this.isChar(token, "+") || this.isChar(token, "-")) {
				this.index += 1;
				const right = this.term();
				left = { type: "bin", op: (token as Token).v as "+" | "-", left, right };
				continue;
			}
			if (token?.t === "cmd" && (token.v === "pm" || token.v === "mp")) {
				fail("unsupported", { detail: "plusMinus" });
			}
			return left;
		}
	}

	private term(): Expr {
		let left = this.implicitProduct();
		for (;;) {
			const token = this.peek();
			if (this.isChar(token, "*") || this.isChar(token, "/")) {
				this.index += 1;
				const right = this.implicitProduct();
				left = { type: "bin", op: (token as Token).v as "*" | "/", left, right };
				continue;
			}
			return left;
		}
	}

	// Factors written side by side: 2\pi n, b h^2, F r.
	private implicitProduct(stopAtFunction = false): Expr {
		let left = this.unary();
		while (this.startsFactor(this.peek(), stopAtFunction)) {
			const following = this.peek() as Token;
			// "1\,000" or "2 3": numbers side by side are a mistake, never a product.
			if (following.t === "num" && !following.split && this.tokens[this.index - 1]?.t === "num") {
				fail("syntax", { detail: `${this.text(this.tokens[this.index - 1])} ${following.v}` });
			}
			const right = this.power();
			left = { type: "bin", op: "*", left, right };
		}
		return left;
	}

	private startsFactor(token: Token | undefined, stopAtFunction: boolean): boolean {
		if (!token) {
			return false;
		}
		switch (token.t) {
			case "num":
			case "letter":
			case "styled":
				return true;
			case "cmd":
				if (this.extended && ENDS_FACTOR.has(token.v)) {
					return false;
				}
				if (stopAtFunction && (FUNCTIONS[token.v] || token.v === "sqrt")) {
					return false;
				}
				return true;
			case "char":
				if (token.v === "|") {
					return this.absDepth === 0;
				}
				return token.v === "(" || token.v === "[" || token.v === "{" || token.v === "|(";
			default:
				return false;
		}
	}

	private unary(): Expr {
		const token = this.peek();
		if (this.isChar(token, "-")) {
			this.index += 1;
			return { type: "neg", arg: this.unary() };
		}
		if (this.isChar(token, "+")) {
			this.index += 1;
			return this.unary();
		}
		return this.power();
	}

	private power(): Expr {
		const base = this.postfix();
		const token = this.peek();
		if (this.isChar(token, "^")) {
			this.index += 1;
			return this.applyPower(base);
		}
		if (this.isChar(token, "_")) {
			fail("syntax", { detail: "_" });
		}
		return base;
	}

	// The exponent after "^": {…} or one character. ^\circ is degrees.
	private applyPower(base: Expr): Expr {
		const token = this.peek();
		if (!token) {
			fail("incomplete");
		}
		if (token.t === "cmd" && token.v === "circ") {
			this.index += 1;
			return this.degrees(base);
		}
		if (this.isChar(token, "{") && this.peek(1)?.t === "cmd" && this.peek(1)?.v === "circ" && this.isChar(this.peek(2), "}")) {
			this.index += 3;
			return this.degrees(base);
		}
		if (this.isChar(token, "{") && this.peek(1)?.t === "cmd" && this.peek(1)?.v === "prime") {
			fail("unsupported", { detail: "derivative" });
		}
		const exponent = this.script();
		return { type: "bin", op: "^", left: base, right: exponent };
	}

	private degrees(base: Expr): Expr {
		if (this.extended) {
			return { type: "bin", op: "*", left: base, right: { type: "bin", op: "/", left: { type: "const", name: "pi" }, right: { type: "num", value: 180 } } };
		}
		const unit = parseUnit("deg");
		return { type: "bin", op: "*", left: base, right: { type: "unit", value: unit as Quantity, text: "deg" } };
	}

	// A script or argument: {…}, or one token (one digit of a number: x^23 is x²·3 in LaTeX).
	private script(): Expr {
		const token = this.peek();
		if (!token) {
			fail("incomplete");
		}
		if (this.isChar(token, "{")) {
			return this.group("{", "}");
		}
		if (token.t === "num") {
			this.index += 1;
			if (token.v.length > 1) {
				// Put back the rest of the digits.
				const rest: Token = { t: "num", v: token.v.slice(1), s: token.s + 1, e: token.e, split: true };
				this.tokens.splice(this.index, 0, rest);
			}
			return { type: "num", value: Number(token.v[0]) };
		}
		if (this.isChar(token, "-")) {
			this.index += 1;
			return { type: "neg", arg: this.script() };
		}
		return this.primary();
	}

	private postfix(): Expr {
		let expr = this.primary();
		for (;;) {
			const token = this.peek();
			if (this.isChar(token, "%")) {
				this.index += 1;
				expr = { type: "bin", op: "*", left: expr, right: { type: "num", value: 0.01 } };
				continue;
			}
			if (this.isChar(token, "!")) {
				if (this.extended) {
					this.index += 1;
					expr = { type: "call", fn: "factorial", args: [expr] };
					continue;
				}
				fail("unsupported", { detail: "factorial" });
			}
			if (token?.t === "cmd" && token.v === "degree") {
				this.index += 1;
				expr = this.degrees(expr);
				continue;
			}
			return expr;
		}
	}

	private group(open: string, close: string): Expr {
		this.expectChar(open);
		const saved = this.absDepth;
		this.absDepth = 0;
		const expr = this.expression();
		this.absDepth = saved;
		if (!this.peek()) {
			fail("incomplete");
		}
		if (!this.isChar(this.peek(), close)) {
			if (this.isChar(this.peek(), ",")) {
				fail("syntax", { detail: "," });
			}
			this.unexpected(this.peek() as Token);
		}
		this.index += 1;
		return expr;
	}

	private primary(): Expr {
		const token = this.peek();
		if (!token) {
			fail("incomplete");
		}
		switch (token.t) {
			case "num": {
				this.index += 1;
				const value = Number(token.v);
				if (!Number.isFinite(value)) {
					fail("syntax", { detail: token.v });
				}
				return { type: "num", value };
			}
			case "letter":
				return this.identifier();
			case "styled":
				return this.styled();
			case "begin":
				if (this.extended && CASES_ENVS.has(token.v)) {
					return this.piecewise();
				}
				fail(MATRIX_ENVS.has(token.v) ? "unsupported" : "syntax", { detail: MATRIX_ENVS.has(token.v) ? "matrix" : token.v });
				break;
			case "end":
				fail("syntax", { detail: token.v });
				break;
			case "char":
				if (token.v === "(" || token.v === "[") {
					return this.group(token.v, token.v === "(" ? ")" : "]");
				}
				if (token.v === "{") {
					return this.group("{", "}");
				}
				if (token.v === "|(") {
					return { type: "call", fn: "abs", args: [this.group("|(", "|)")] };
				}
				if (token.v === "|") {
					this.index += 1;
					this.absDepth += 1;
					const inner = this.expression();
					this.absDepth -= 1;
					this.expectChar("|");
					return { type: "call", fn: "abs", args: [inner] };
				}
				this.unexpected(token);
				break;
			case "cmd":
				return this.command(token);
		}
		fail("syntax");
	}

	private command(token: Token & { t: "cmd" }): Expr {
		const name = token.v;
		if (name === "pi") {
			this.index += 1;
			return { type: "const", name: "pi" };
		}
		if (name in GREEK || name in ACCENTS) {
			return this.identifier();
		}
		if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") {
			this.index += 1;
			const variable = this.extended ? this.derivativeVariable() : null;
			if (variable) {
				return { type: "bound", kind: "diff", name: variable.name, latex: variable.latex, body: this.implicitProduct() };
			}
			const numerator = this.argument();
			const denominator = this.argument();
			return { type: "bin", op: "/", left: numerator, right: denominator };
		}
		if (name === "sqrt") {
			this.index += 1;
			let degree: Expr | null = null;
			if (this.isChar(this.peek(), "[")) {
				degree = this.group("[", "]");
			}
			const radicand = this.argument();
			return degree ? { type: "call", fn: "root", args: [radicand, degree] } : { type: "call", fn: "sqrt", args: [radicand] };
		}
		if (FUNCTIONS[name]) {
			this.index += 1;
			return this.functionCall(FUNCTIONS[name]);
		}
		if (name === "degree") {
			this.index += 1;
			fail("syntax", { detail: "°" });
		}
		if (this.extended) {
			const extended = this.extendedCommand(name);
			if (extended) {
				return extended;
			}
		}
		this.checkSupported(name);
		fail("unknownCommand", { detail: `\\${name}` });
	}

	// ---- the extended syntax

	private extendedCommand(name: string): Expr | null {
		if (EXTENDED_FUNCTIONS[name]) {
			this.index += 1;
			return this.functionCall(EXTENDED_FUNCTIONS[name]);
		}
		if (name === "lfloor" || name === "lceil") {
			this.index += 1;
			const arg = this.expression();
			const close = this.peek();
			if (!close) {
				fail("incomplete");
			}
			if (close.t !== "cmd" || close.v !== (name === "lfloor" ? "rfloor" : "rceil")) {
				this.unexpected(close);
			}
			this.index += 1;
			return { type: "call", fn: name === "lfloor" ? "floor" : "ceil", args: [arg] };
		}
		if (name === "sum") {
			this.index += 1;
			const { variable, from, to } = this.sumLimits();
			return { type: "bound", kind: "sum", name: variable.name, latex: variable.latex, from, to, body: this.term() };
		}
		if (name === "int") {
			this.index += 1;
			return this.definiteIntegral();
		}
		return null;
	}

	private isDifferential(token: Token | undefined): boolean {
		return (token?.t === "letter" && token.v === "d") || (token?.t === "styled" && token.v.trim() === "d");
	}

	// After \frac: "{d}{dx}" (the index moves past it), or null for an ordinary fraction.
	private derivativeVariable(): { name: string; latex: string } | null {
		if (!this.isChar(this.peek(), "{") || !this.isDifferential(this.peek(1)) || !this.isChar(this.peek(2), "}") || !this.isChar(this.peek(3), "{") || !this.isDifferential(this.peek(4))) {
			return null;
		}
		const start = this.index;
		this.index += 5;
		const token = this.peek();
		if (token && this.startsIdentifier(token)) {
			const variable = this.identifier();
			if (variable.type === "var" && this.isChar(this.peek(), "}")) {
				this.index += 1;
				return variable;
			}
		}
		this.index = start;
		return null;
	}

	private sumLimits(): { variable: { name: string; latex: string }; from: Expr; to: Expr } {
		let variable: { name: string; latex: string } | null = null;
		let from: Expr | null = null;
		let to: Expr | null = null;
		for (let round = 0; round < 2; round += 1) {
			if (this.isChar(this.peek(), "_")) {
				this.index += 1;
				this.expectChar("{");
				const token = this.peek();
				if (!token || !this.startsIdentifier(token)) {
					fail("incomplete");
				}
				const name = this.identifier();
				if (name.type === "var") {
					variable = name;
				}
				this.expectChar("=");
				from = this.expression();
				this.expectChar("}");
			} else if (this.isChar(this.peek(), "^")) {
				this.index += 1;
				to = this.script();
			}
		}
		if (!variable || !from || !to) {
			fail("incomplete");
		}
		return { variable, from, to };
	}

	// \int_a^b f \,dx: the integrand ends at the "d" of the differential.
	private definiteIntegral(): Expr {
		let from: Expr | null = null;
		let to: Expr | null = null;
		for (let round = 0; round < 2; round += 1) {
			if (this.isChar(this.peek(), "_")) {
				this.index += 1;
				from = this.script();
			} else if (this.isChar(this.peek(), "^")) {
				this.index += 1;
				to = this.script();
			}
		}
		if (!from || !to) {
			fail("unsupported", { detail: "integral" });
		}
		let depth = 0;
		let end = -1;
		for (let at = this.index; at < this.tokens.length; at += 1) {
			const token = this.tokens[at];
			if (isOpen(token) || token.t === "begin") {
				depth += 1;
			} else if (isClose(token) || token.t === "end") {
				depth -= 1;
				if (depth < 0) {
					break;
				}
			}
			const following = this.tokens[at + 1];
			if (depth === 0 && at > this.index && this.isDifferential(token) && following && this.startsIdentifier(following)) {
				end = at;
				if (token.t === "styled") {
					break;
				}
			}
		}
		if (end < 0) {
			fail("incomplete");
		}
		const body = parseExpression(this.tokens.slice(this.index, end), this.source, { extended: true });
		this.index = end + 1;
		const variable = this.identifier();
		if (variable.type !== "var") {
			fail("incomplete");
		}
		return { type: "bound", kind: "integral", name: variable.name, latex: variable.latex, from, to, body };
	}

	// \begin{cases} value & condition \\ value & \text{otherwise} \end{cases}
	private piecewise(): Expr {
		this.index += 1;
		const rows: { value: Expr; test: Expr | null }[] = [];
		for (;;) {
			const value = this.expression();
			let test: Expr | null = null;
			if (this.isChar(this.peek(), "&") || this.isChar(this.peek(), ",")) {
				while (this.isChar(this.peek(), "&") || this.isChar(this.peek(), ",")) {
					this.index += 1;
				}
				const word = this.peek();
				if (word?.t === "styled" && /^\s*(?:if|when|for|の?とき)\s*$/.test(word.v)) {
					this.index += 1;
				}
				const next = this.peek();
				if (next?.t === "styled" && /^\s*(?:otherwise|else|それ以外|その他)\s*$/.test(next.v)) {
					this.index += 1;
				} else if (next && !this.isChar(next, "\\\\") && next.t !== "end") {
					test = this.condition();
				}
			}
			rows.push({ value, test });
			const token = this.peek();
			if (this.isChar(token, "\\\\")) {
				this.index += 1;
				if (this.peek()?.t !== "end") {
					continue;
				}
			}
			const end = this.peek();
			if (!end) {
				fail("incomplete");
			}
			if (end.t !== "end") {
				this.unexpected(end);
			}
			this.index += 1;
			break;
		}
		let result: Expr | null = null;
		for (const row of rows.reverse()) {
			result = row.test ? { type: "if", test: row.test, then: row.value, else: result } : row.value;
		}
		return result as Expr;
	}

	private relation(): CompareOp | null {
		const token = this.peek();
		return token && (token.t === "char" || token.t === "cmd") ? (RELATIONS[token.v] ?? null) : null;
	}

	condition(): Expr {
		let left = this.conjunction();
		while (this.peek()?.t === "cmd" && /^(?:lor|vee)$/.test((this.peek() as Token).v)) {
			this.index += 1;
			left = { type: "logic", op: "or", args: [left, this.conjunction()] };
		}
		return left;
	}

	private conjunction(): Expr {
		let left = this.comparison();
		for (;;) {
			const token = this.peek();
			if (!this.isChar(token, ",") && !(token?.t === "cmd" && (token.v === "land" || token.v === "wedge"))) {
				return left;
			}
			this.index += 1;
			left = { type: "logic", op: "and", args: [left, this.comparison()] };
		}
	}

	// a < b, or a chain: a < b ≤ c.
	private comparison(): Expr {
		let left = this.expression();
		let result: Expr | null = null;
		for (let op = this.relation(); op; op = this.relation()) {
			this.index += 1;
			const right = this.expression();
			const test: Expr = { type: "cmp", op, left, right };
			result = result ? { type: "logic", op: "and", args: [result, test] } : test;
			left = right;
		}
		if (!result) {
			fail("incomplete");
		}
		return result;
	}

	// {…} or a single token, as the arguments of \frac and \sqrt.
	private argument(): Expr {
		const token = this.peek();
		if (!token) {
			fail("incomplete");
		}
		if (this.isChar(token, "{")) {
			return this.group("{", "}");
		}
		return this.script();
	}

	// \sin x, \sin(x), \sin^2 x, \sin^{-1} x, \log_2 x, \max(a, b).
	private functionCall(fn: FunctionName): Expr {
		let exponent: Expr | null = null;
		let base: Expr | null = null;
		for (let round = 0; round < 2; round += 1) {
			if (this.isChar(this.peek(), "^")) {
				this.index += 1;
				exponent = this.script();
			} else if (this.isChar(this.peek(), "_")) {
				this.index += 1;
				base = this.script();
			}
		}
		if (exponent && isMinusOne(exponent)) {
			const inverse = INVERSE[fn];
			if (!inverse) {
				fail("unsupported", { detail: "function" });
			}
			fn = inverse;
			exponent = null;
		}
		if (base && fn !== "log10") {
			fail("syntax", { detail: "_" });
		}
		let args: Expr[];
		if (SEVERAL_ARGUMENTS.has(fn)) {
			const open = this.peek();
			if (!this.isChar(open, "(") && !this.isChar(open, "[") && !this.isChar(open, "{")) {
				fail(open ? "syntax" : "incomplete", { detail: fn });
			}
			const close = (open as Token).v === "(" ? ")" : (open as Token).v === "[" ? "]" : "}";
			this.index += 1;
			args = [];
			const saved = this.absDepth;
			this.absDepth = 0;
			for (;;) {
				args.push(this.expression());
				const token = this.peek();
				if (this.isChar(token, ",")) {
					this.index += 1;
					continue;
				}
				if (this.isChar(token, close)) {
					this.index += 1;
					break;
				}
				if (!token) {
					fail("incomplete");
				}
				this.unexpected(token);
			}
			this.absDepth = saved;
			if ((fn === "mod" || fn === "atan2") && args.length !== 2) {
				fail(args.length < 2 ? "incomplete" : "syntax", { detail: fn });
			}
		} else {
			const token = this.peek();
			if (!token) {
				fail("incomplete");
			}
			if (this.isChar(token, "(") || this.isChar(token, "[")) {
				args = [this.group(token.v, token.v === "(" ? ")" : "]")];
			} else if (this.isChar(token, "{")) {
				args = [this.group("{", "}")];
			} else {
				// \sin 2x: the factors that follow, up to the next function.
				args = [this.implicitProduct(true)];
			}
		}
		let call: Expr = { type: "call", fn, args };
		if (base) {
			// log_b x = ln x / ln b
			call = { type: "bin", op: "/", left: { type: "call", fn: "ln", args }, right: { type: "call", fn: "ln", args: [base] } };
		}
		return exponent ? { type: "bin", op: "^", left: call, right: exponent } : call;
	}

	private styled(): Expr {
		const token = this.peek() as Token & { t: "styled" };
		const content = styledText(token.v, this.extended);
		if (token.v.trim() === "e" || content === "e") {
			this.index += 1;
			return { type: "var", name: "e", latex: this.text(token) };
		}
		if (content === "d" && token.style === "mathrm") {
			fail("unsupported", { detail: "derivative" });
		}
		if (FUNCTIONS[content]) {
			this.index += 1;
			return this.functionCall(FUNCTIONS[content]);
		}
		if (this.extended && EXTENDED_FUNCTIONS[content]) {
			this.index += 1;
			return this.functionCall(EXTENDED_FUNCTIONS[content]);
		}
		if (UNSUPPORTED[content]) {
			fail("unsupported", { detail: UNSUPPORTED[content] });
		}
		if (!this.extended && token.style === "mathrm" && looksLikeUnit(token.v)) {
			this.index += 1;
			const text = styledUnitText(token.v);
			const value = parseUnit(text);
			let expr: Expr = { type: "unit", value: value ?? 1, text };
			// \mathrm{mm}^2
			if (this.isChar(this.peek(), "^")) {
				this.index += 1;
				expr = { type: "bin", op: "^", left: expr, right: this.script() };
			}
			return expr;
		}
		if (!content) {
			fail("syntax", { detail: this.text(token) });
		}
		return this.identifier();
	}

	// A variable: a letter, Greek letter or \mathrm{name}, with accents, primes and a subscript.
	private identifier(): Expr {
		const start = this.peek() as Token;
		let name = this.baseName();
		// \Delta L: one name.
		if (name === "Δ") {
			const following = this.peek();
			if (following && (following.t === "letter" || (following.t === "cmd" && following.v in GREEK && following.v !== "Delta"))) {
				name += this.baseName();
			}
		}
		for (;;) {
			const token = this.peek();
			if (this.isChar(token, "'")) {
				this.index += 1;
				name += "′";
				continue;
			}
			if (token?.t === "cmd" && token.v === "prime") {
				this.index += 1;
				name += "′";
				continue;
			}
			break;
		}
		if (this.isChar(this.peek(), "_")) {
			this.index += 1;
			name += `_${this.subscriptText()}`;
		}
		const end = this.tokens[this.index - 1];
		return { type: "var", name, latex: this.source.slice(start.s, end.e) };
	}

	private baseName(): string {
		const token = this.next();
		if (token.t === "letter") {
			return token.v;
		}
		if (token.t === "styled") {
			return styledText(token.v, this.extended);
		}
		if (token.t === "cmd" && token.v in GREEK) {
			return GREEK[token.v];
		}
		if (token.t === "cmd" && token.v in ACCENTS) {
			// \bar{x}: x with a combining mark.
			const mark = ACCENTS[token.v];
			let inner: string;
			if (this.isChar(this.peek(), "{")) {
				this.index += 1;
				inner = this.baseName();
				this.expectChar("}");
			} else {
				inner = this.baseName();
			}
			return inner + mark;
		}
		fail("syntax", { detail: this.text(token) });
	}

	// A subscript as plain text: _{10h} → "10h", _{\max} → "max", _\text{disk} → "disk".
	private subscriptText(): string {
		const token = this.next();
		if (token.t === "num") {
			if (token.v.length > 1) {
				this.tokens.splice(this.index, 0, { t: "num", v: token.v.slice(1), s: token.s + 1, e: token.e, split: true });
			}
			return token.v[0];
		}
		if (token.t === "letter") {
			return token.v;
		}
		if (token.t === "styled") {
			return styledText(token.v, this.extended);
		}
		if (token.t === "cmd") {
			return GREEK[token.v] ?? token.v;
		}
		if (!this.isChar(token, "{")) {
			fail("syntax", { detail: this.text(token) });
		}
		let text = "";
		let depth = 1;
		for (;;) {
			const inner = this.next();
			if (this.isChar(inner, "{")) {
				depth += 1;
				continue;
			}
			if (this.isChar(inner, "}")) {
				depth -= 1;
				if (depth === 0) {
					break;
				}
				continue;
			}
			if (inner.t === "cmd") {
				text += GREEK[inner.v] ?? inner.v;
			} else if (inner.t === "styled") {
				text += styledText(inner.v, this.extended);
			} else {
				text += inner.v;
			}
		}
		if (!text) {
			fail("incomplete");
		}
		return text;
	}
}

function isMinusOne(expr: Expr): boolean {
	return expr.type === "neg" && expr.arg.type === "num" && expr.arg.value === 1;
}

// The text of \mathrm{…}: letters and digits only, Greek letters as characters.
// `anyLetter`: letters of every script stay (the extended syntax: names such as 荷重).
function styledText(content: string, anyLetter = false): string {
	const text = content.replace(/\\([A-Za-z]+)/g, (match, name: string) => GREEK[name] ?? "");
	return anyLetter ? text.replace(/[^\p{L}\p{N}]/gu, "") : text.replace(/[^A-Za-z0-9α-ωΑ-Ωϵϑϱςϕ]/g, "");
}

function styledUnitText(content: string): string {
	return content
		.replace(/\\(?:cdot|times)\s*/g, "·")
		.replace(/\\Omega\s*/g, "Ω")
		.replace(/\\mu\s*/g, "µ")
		.replace(/\\[,;: ]/g, " ")
		.replace(/\^\{([^{}]*)\}/g, "^$1")
		.replace(/[{}]/g, "")
		.trim();
}

function looksLikeUnit(content: string): boolean {
	const text = styledUnitText(content);
	if (!text || text === "e") {
		return false;
	}
	try {
		return parseUnit(text) !== null;
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------- names

// A name for display in LaTeX when the formula's own LaTeX for it isn't at hand: "σ_t" → "\sigma_{t}".
export function nameToLatex(name: string): string {
	const [base, ...rest] = name.split("_");
	const sub = rest.join("_");
	const convert = (text: string, upright: boolean) => {
		let out = "";
		for (const char of text) {
			if (GREEK_LATEX[char]) {
				out += `${GREEK_LATEX[char]} `;
			} else if (char === "′") {
				out += "'";
			} else {
				out += char;
			}
		}
		out = out.trim();
		return upright && /[A-Za-z]{2,}/.test(text) && !/[\\]/.test(out) ? `\\mathrm{${out}}` : out;
	};
	const head = base.length > 1 && !base.startsWith("Δ") && !/[\u0300-\u036f′]/.test(base) && /^[A-Za-z]+$/.test(base) ? `\\mathrm{${base}}` : convert(base, false).replace(/^\\Delta (\S)/, "\\Delta $1");
	return sub ? `${head}_{${convert(sub, true)}}` : head;
}

// The variables an expression uses, in order of first use.
export function variablesOf(expr: Expr, into: string[] = []): string[] {
	switch (expr.type) {
		case "var":
			if (!into.includes(expr.name)) {
				into.push(expr.name);
			}
			break;
		case "neg":
			variablesOf(expr.arg, into);
			break;
		case "bin":
			variablesOf(expr.left, into);
			variablesOf(expr.right, into);
			break;
		case "call":
			for (const arg of expr.args) {
				variablesOf(arg, into);
			}
			break;
	}
	return into;
}

// Each variable's LaTeX as written in the formula.
export function variableLatex(expr: Expr, into: Map<string, string> = new Map()): Map<string, string> {
	switch (expr.type) {
		case "var":
			if (!into.has(expr.name)) {
				into.set(expr.name, expr.latex);
			}
			break;
		case "neg":
			variableLatex(expr.arg, into);
			break;
		case "bin":
			variableLatex(expr.left, into);
			variableLatex(expr.right, into);
			break;
		case "call":
			for (const arg of expr.args) {
				variableLatex(arg, into);
			}
			break;
	}
	return into;
}
