import { describe, expect, it } from "vitest";
import { evaluate } from "../../src/calc/evaluate";
import { parseFormula } from "../../src/calc/latex-parser";
import { compile, EvalContext, run, Slots } from "../../src/simulation/compile";
import { canonicalName, freeVariables, parseFormulaSource, toLatex, toText } from "../../src/simulation/expression";

function calc(source: string, values: Record<string, number> = {}) {
	const names = Object.keys(values).map(canonicalName);
	const slots = new Slots(names);
	const fn = compile(parseFormulaSource(source, new Set(names)).expr, slots);
	const ctx = new EvalContext(slots.size);
	Object.values(values).forEach((value, index) => (ctx.values[index] = value));
	return run(fn, ctx);
}
const value = (source: string, values?: Record<string, number>) => calc(source, values).value;

describe("Napier's number", () => {
	it("gives the expected values", () => {
		expect(value("(1+1/n)^n", { n: 1 })).toBe(2);
		expect(value("(1+1/n)^n", { n: 10 })).toBeCloseTo(2.59374246, 9);
		expect(value("(1+1/n)^n", { n: 1e6 })).toBeCloseTo(2.718280469, 9);
	});

	it("stays accurate where 1+1/n loses digits", () => {
		// (1+1/n)^n = e·(1 − 1/(2n) + …)
		for (const n of [1e8, 1e12, 1e15]) {
			const exact = Math.E * (1 - 1 / (2 * n) + 11 / (24 * n * n));
			expect(Math.abs(value("(1+1/n)^n", { n }) - exact)).toBeLessThan(1e-15 * 10);
			expect(Math.abs(value("\\left(1+\\frac{1}{n}\\right)^{n}", { n }) - exact)).toBeLessThan(1e-15 * 10);
		}
		expect(Math.abs(Math.pow(1 + 1 / 1e15, 1e15) - Math.E)).toBeGreaterThan(0.1);
	});

	it("uses the stable forms for ln(1+u), exp(u)-1 and (1-u)^p", () => {
		expect(value("ln(1+x)/x", { x: 1e-12 })).toBeCloseTo(1, 11);
		expect(value("(exp(x)-1)/x", { x: 1e-12 })).toBeCloseTo(1, 11);
		expect(value("(e^x-1)/x", { x: 1e-12 })).toBeCloseTo(1, 11);
		expect(value("(1-1/n)^n", { n: 1e14 })).toBeCloseTo(1 / Math.E, 13);
	});
});

describe("text formulas", () => {
	it("follows precedence", () => {
		expect(value("2+3*4^2/8-1")).toBe(7);
		expect(value("-2^2")).toBe(-4);
		expect(value("2^3^2")).toBe(512);
		expect(value("2^-1")).toBe(0.5);
		expect(value("1/2x", { x: 4 })).toBe(0.125);
		expect(value("2(x+1)(x-1)", { x: 3 })).toBe(16);
		expect(value("x(x+1)", { x: 3 })).toBe(12);
		expect(value("5!/3!")).toBe(20);
		expect(value("50%")).toBe(0.5);
		expect(value("|x-5|*2", { x: 1 })).toBe(8);
	});

	it("knows the functions", () => {
		expect(value("sqrt(16)+cbrt(27)+root(16,4)")).toBe(9);
		expect(value("floor(2.7)+ceil(2.1)+round(2.5)+abs(-3)")).toBe(11);
		expect(value("round(-2.5)")).toBe(-3);
		expect(value("min(3,1,2)+max(3,1,2)")).toBe(4);
		expect(value("mod(7,3)+mod(-1,3)+sign(-4)")).toBe(2);
		expect(value("log(1000)+ln(e^2)+log2(8)")).toBeCloseTo(8, 12);
		expect(value("log(8, 2)")).toBeCloseTo(3, 12);
		expect(value("sinh(1)^2-cosh(1)^2")).toBeCloseTo(-1, 12);
		expect(value("atan2(1,1)*4")).toBeCloseTo(Math.PI, 12);
	});

	it("reads conditions", () => {
		expect(value("if(x<0, -1, if(x==0, 0, 1))", { x: -2 })).toBe(-1);
		expect(value("x >= 0 and x < 5 ? 10 : 20", { x: 4 })).toBe(10);
		expect(value("not (x > 3) || x == 9 ? 1 : 2", { x: 9 })).toBe(1);
		expect(value("if(0 <= x < 1, 1, 0)", { x: 1 })).toBe(0);
		// Only the branch that applies is calculated.
		expect(calc("if(x==0, 1, sin(x)/x)", { x: 0 })).toEqual({ value: 1, issue: null });
	});

	it("reads sums, integrals and derivatives", () => {
		expect(value("sum(x^k/k!, k, 0, 20)", { x: 1 })).toBeCloseTo(Math.E, 14);
		expect(value("integral(x^2, x, 0, b)", { b: 3 })).toBeCloseTo(9, 11);
		expect(value("integral(sin(t), t, 0, pi)")).toBeCloseTo(2, 12);
		expect(value("diff(x^3, x)", { x: 2 })).toBeCloseTo(12, 9);
		expect(value("sum(sum(i*j, j, 1, i), i, 1, 3)")).toBe(25);
	});

	it("takes full-width input and Japanese names", () => {
		expect(value("（荷重＋１）×２", { 荷重: 4 })).toBe(10);
		expect(value("x²", { x: 3 })).toBe(9);
	});

	it("spells names one way", () => {
		expect(canonicalName("omega_n")).toBe("ω_n");
		expect(canonicalName("x0")).toBe("x_0");
		expect(canonicalName("DeltaT")).toBe("ΔT");
		expect(value("omega_n*x0", { ω_n: 2, x_0: 3 })).toBe(6);
		expect(value("\\omega_n x_0", { omega_n: 2, x0: 3 })).toBe(6);
	});

	it("reports mistakes", () => {
		for (const bad of ["", "1+", "(1+2", "1 2", "foo(1)", "sin", "2 = 3", "x..2", "sin(1,2)", "a;b", "alert('x')", "constructor(1)", "__proto__", "(".repeat(500) + "1" + ")".repeat(500)]) {
			expect(() => parseFormulaSource(bad), bad).toThrow();
		}
		expect(() => calc("k*x", { x: 1 })).toThrow(/undefined/);
	});
});

describe("problems in calculation", () => {
	it("gives the reason, never a wrong number", () => {
		expect(calc("1/x", { x: 0 }).issue).toBe("divByZero");
		expect(calc("0/x", { x: 0 }).issue).toBe("divByZero");
		expect(calc("sqrt(x)", { x: -1 }).issue).toBe("domain");
		expect(calc("ln(x)", { x: 0 }).issue).toBe("domain");
		expect(calc("tan(pi/2)").issue).toBe("domain");
		expect(calc("(-8)^(1/3)").issue).toBe("domain");
		expect(calc("exp(1000)").issue).toBe("infinite");
		expect(calc("200!").issue).toBe("infinite");
		expect(calc("exp(1000)-exp(1000)").issue).toBe("infinite");
		expect(calc("if(1/x>0,1,2)", { x: 0 }).issue).toBe("divByZero");
		expect(calc("exp(-exp(1000))").value).toBe(0);
	});

	it("stops formulas that would freeze the app", () => {
		const start = performance.now();
		expect(calc("sum(k,k,1,1e9)").issue).toBe("tooHeavy");
		expect(calc("sum(sum(sum(1,a,1,1000),b,1,1000),c,1,1000)").issue).toBe("tooHeavy");
		expect(calc("sum(integral(sum(k*x,k,1,1000),x,0,1),n,1,1000)").issue).toBe("tooHeavy");
		expect(performance.now() - start).toBeLessThan(3000);
		// Deeply nested powers compile in linear time.
		let nested = "x";
		for (let i = 0; i < 28; i += 1) {
			nested = `(1+${nested})^1.01`;
		}
		expect(calc(nested, { x: 0.1 }).issue).toBeNull();
	});

	it("cleans rounding noise", () => {
		expect(value("sin(pi)")).toBe(0);
		expect(value("cos(pi/2)", {})).toBeCloseTo(0, 15);
		expect(value("floor(0.29*100)")).toBe(29);
		expect(value("floor(4*0.7/0.1)")).toBe(28);
		expect(value("if(0.1+0.2==0.3,1,0)")).toBe(1);
	});
});

describe("LaTeX formulas", () => {
	it("reads the extended syntax", () => {
		expect(value("\\lfloor x\\rfloor+\\lceil x\\rceil", { x: 1.5 })).toBe(3);
		expect(value("\\begin{cases}-x & x<0\\\\ x^2 & \\text{otherwise}\\end{cases}", { x: -3 })).toBe(3);
		expect(value("\\begin{cases}1 & 0\\le x<1\\\\ 2 & x\\ge 1\\land x\\ne 5\\end{cases}", { x: 2 })).toBe(2);
		expect(value("\\sum_{k=0}^{N}\\frac{x^k}{k!}", { x: 1, N: 20 })).toBeCloseTo(Math.E, 14);
		expect(value("\\int_{0}^{b}x^2\\,\\mathrm{d}x", { b: 3 })).toBeCloseTo(9, 11);
		expect(value("\\int_0^b x^2 dx", { b: 3 })).toBeCloseTo(9, 11);
		expect(value("\\frac{d}{dx}\\left(x^3\\right)", { x: 2 })).toBeCloseTo(12, 9);
		expect(value("\\operatorname{round}(x)+\\sinh(0)", { x: 2.6 })).toBe(3);
		expect(value("y=2x", { x: 2 })).toBe(4);
	});

	it("agrees with the calculator's engine", () => {
		for (const latex of ["\\frac{1}{2}x^2+3x-\\sqrt{x}", "\\sin x\\cos^2 x+\\tan(x)", "\\ln x+\\log_2 x+\\log x", "e^{-x}\\pi", "\\min(x,2)-\\max(x,1)", "\\left|x-5\\right|", "\\sqrt[3]{x}", "a/{b}x", "2^{3^x}"]) {
			const statement = parseFormula(latex)[0];
			if (statement.kind !== "evaluate") {
				throw new Error(latex);
			}
			const values: Record<string, number> = { x: 1.7, a: 3, b: 4, e: Math.E };
			const expected = evaluate(statement.expr, (name) => values[name]);
			expect(value(latex, { x: 1.7, a: 3, b: 4 }), latex).toBeCloseTo(expected as number, 12);
		}
	});

	it("leaves the calculator's own syntax as it was", () => {
		for (const latex of ["\\lfloor x\\rfloor", "\\begin{cases}1 & x<0\\end{cases}", "\\sum_{k=0}^{3}k", "x!", "\\sinh x"]) {
			expect(parseFormula(latex)[0].kind, latex).toBe("invalid");
		}
	});
});

describe("writing formulas", () => {
	const SOURCES = [
		"(1+1/n)^n",
		"100*(1+1/n)^floor(n*t)",
		"-x^2+3*x-(x-1)-(x+2)*(-3)",
		"a/(b*c)/d*2",
		"(a/b)^2*sin(x)^2*exp(-zeta*omega_n*t)",
		"if(x<0, -1, if(x==0, 0, 1))",
		"sum(x^k/k!, k, 0, N)*2+1",
		"integral(x^2+1, x, 0, b)/2",
		"diff(x^3-3*x, x)",
		"2^(-x)*3*4+max(x, 1, b)",
		"abs(x)+sqrt(x+5)*ceil(x)*round(x)-mod(x, 2)",
		"1.5e-7*x+2*10^8",
		"-(a+b)*c",
		"cos(x+1)*(x-2)",
		"a-(b-c)+log2(8)",
	];
	const values = { n: 7, t: 0.6, x: 1.3, a: 2, b: 5, c: 3, d: 4, zeta: 0.1, omega_n: 3, N: 6 };

	it("gives the same value back from text and LaTeX", () => {
		for (const source of SOURCES) {
			const { expr } = parseFormulaSource(source, new Set(Object.keys(values).map(canonicalName)));
			const expected = value(source, values);
			expect(value(toText(expr), values), `${source} → ${toText(expr)}`).toBeCloseTo(expected, 10);
			expect(value(toLatex(expr), values), `${source} → ${toLatex(expr)}`).toBeCloseTo(expected, 10);
		}
	});

	it("writes values in place of variables", () => {
		const { expr } = parseFormulaSource("k*x+(1+1/n)^n");
		const latex = toLatex(expr, { values: new Map([["k", "2"], ["x", "-3"], ["n", "10"]]) });
		expect(latex).toBe("2\\left(-3\\right)+\\left(1+\\frac{1}{10}\\right)^{10}");
		expect(toLatex(parseFormulaSource("a*b").expr, { values: new Map([["a", "2"], ["b", "3"]]) })).toBe("2\\times 3");
	});

	it("lists free variables only", () => {
		expect(freeVariables(parseFormulaSource("sum(x^k, k, 0, N)+diff(y^2,y)").expr)).toEqual(["N", "x", "y"]);
	});
});

describe("extreme and incomplete input", () => {
	it("keeps large arguments of sine and cosine, and still finds sin(π) to be 0", () => {
		expect(value("sin(x)", { x: 1e16 })).toBeCloseTo(0.7796880066, 9);
		expect(value("cos(x)", { x: 1e16 })).toBeCloseTo(-0.6261681, 6);
		expect(value("sin(1000*pi)")).toBe(0);
		expect(value("sin(pi)")).toBe(0);
	});

	it.each(["\\operatorname{mod}(1)", "\\operatorname{atan2}(1)", "\\operatorname{atan2}(1,2,3)"])("refuses %s, which has too few or many arguments", (source) => {
		expect(() => value(source)).toThrow();
	});

	it("reads two arguments in LaTeX", () => {
		expect(value("\\operatorname{mod}(7,4)")).toBe(3);
		expect(value("\\operatorname{atan2}(1,1)")).toBeCloseTo(Math.PI / 4);
	});

	it("doesn't count where whole numbers can't be told apart", () => {
		expect(calc("sum(0,k,1e16,1e16)").issue).toBe("domain");
		expect(calc("sum(0,k,-1e16,-1e16)").issue).toBe("domain");
	});
});
