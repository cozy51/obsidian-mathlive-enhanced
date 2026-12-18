import { describe, expect, it } from "vitest";
import { parseCalcBlock, parseValue, serializeCalcBlock } from "../../src/calc/calc-block";
import { evaluate } from "../../src/calc/evaluate";
import { formatNumber, formatQuantity, quantityText } from "../../src/calc/format";
import { CalcError, type Expr, parseFormula, parseVariableName, type Statement, variablesOf } from "../../src/calc/latex-parser";
import { type CalcInput, evaluateNote, type UnitResult } from "../../src/calc/note-model";
import { convertTo, isKnownUnit, latexUnitToText, parseUnit, unitText } from "../../src/calc/units";
import { math, type Quantity } from "../../src/calc/mathjs";

// ---------------------------------------------------------------- helpers

function calc(units: [string, string][]): UnitResult[] {
	const inputs: CalcInput[] = units.map(([latex, block]) => ({ latex, data: parseCalcBlock(block) }));
	return evaluateNote(inputs);
}

// "name → shown value" of every statement, in the unit each asks for.
function shown(results: UnitResult[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const result of results) {
		for (const statement of result.statements) {
			if (statement.value !== undefined) {
				out[statement.key] = quantityText(formatQuantity(statement.value, statement.unit, undefined, statement.unitFromHint === true));
			} else {
				out[statement.key || statement.latex] = `!${statement.issue?.code}`;
			}
		}
	}
	return out;
}

function first(latex: string): Statement {
	return parseFormula(latex)[0];
}

function value(latex: string, vars: Record<string, Quantity> = {}): Quantity {
	const statement = first(latex);
	const expr: Expr = statement.kind === "define" ? statement.rhs[0] : statement.kind === "evaluate" ? statement.expr : (null as never);
	if (!expr) {
		throw new Error(JSON.stringify(statement));
	}
	return evaluate(expr, (name) => {
		if (name === "e" && !("e" in vars)) {
			return Math.E;
		}
		if (!(name in vars)) {
			throw new CalcError({ code: "undefined", params: { name } });
		}
		return vars[name];
	});
}

function issue(latex: string, vars: Record<string, Quantity> = {}): string {
	const statement = first(latex);
	if (statement.kind === "invalid") {
		return statement.issue.code + (statement.issue.params?.detail ? `:${statement.issue.params.detail}` : "");
	}
	try {
		value(latex, vars);
		return "ok";
	} catch (error) {
		return (error as CalcError).issue.code;
	}
}

const u = (text: string) => parseUnit(text) as Quantity;

// ---------------------------------------------------------------- the calculations required

describe("required calculations", () => {
	it("tensile stress: F = 1000 N, A = 100 mm² → 10 MPa", () => {
		const results = calc([["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nA = 100 [mm^2]\nσ [MPa]"]]);
		expect(shown(results)).toEqual({ σ: "10 MPa" });
		// Without a unit asked for, it stays in the units of the inputs.
		expect(shown(calc([["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nA = 100 [mm^2]"]]))).toEqual({ σ: "10 N/mm^2" });
	});

	it("bending stress: M = 10000 N·mm, Z = 1000 mm³ → 10 MPa", () => {
		expect(shown(calc([["\\sigma_b=\\frac{M}{Z}", "M = 10000 [N·mm]\nZ = 1000 [mm³]\nσ_b [MPa]"]]))).toEqual({ σ_b: "10 MPa" });
	});

	it("torque: F = 100 N, r = 50 mm → T = 5 N·m", () => {
		expect(shown(calc([["T=F\\times r", "F = 100 [N]\nr = 50 [mm]\nT [N·m]"]]))).toEqual({ T: "5 N·m" });
		expect(shown(calc([["T=F\\,r", "F = 100 [N]\nr = 50 [mm]"]]))).toEqual({ T: "5000 N·mm" });
	});

	it("several formulas: A = b × h, σ = F / A", () => {
		const results = calc([
			["A=b\\times h", "b = 20 [mm]\nh = 5 [mm]"],
			["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nσ [MPa]"],
		]);
		expect(shown(results)).toEqual({ A: "100 mm^2", σ: "10 MPa" });
		const a = results[1].rows.find((row) => row.name === "A");
		expect(a?.source).toBe("inherited");
		expect(a?.fromUnit).toBe(0);
	});
});

// ---------------------------------------------------------------- reading formulas

describe("reading formulas", () => {
	it("finds the variables, and the result", () => {
		const statement = first("\\sigma=\\frac{F}{A}");
		expect(statement.kind).toBe("define");
		if (statement.kind === "define") {
			expect(statement.name).toBe("σ");
			expect(variablesOf(statement.rhs[0])).toEqual(["F", "A"]);
		}
	});

	it("reads subscripts as part of the name", () => {
		const names = (latex: string) => {
			const statement = first(latex);
			return statement.kind === "evaluate" ? variablesOf(statement.expr) : [];
		};
		expect(names("F_1+F_2+F_{12}")).toEqual(["F_1", "F_2", "F_12"]);
		expect(names("\\sigma_t+\\sigma_{t}")).toEqual(["σ_t"]);
		expect(names("P_{cr}+L_{10h}+\\delta_{\\max}+J_{\\text{disk}}")).toEqual(["P_cr", "L_10h", "δ_max", "J_disk"]);
		expect(names("\\Delta L+\\Delta T")).toEqual(["ΔL", "ΔT"]);
		expect(names("\\mathrm{width}\\cdot\\text{height}")).toEqual(["width", "height"]);
		expect(names("\\bar{x}+x'")).toEqual(["x̄", "x′"]);
	});

	it("reads letters side by side as a product", () => {
		const statement = first("Z=\\frac{b h^2}{6}");
		expect(statement.kind === "define" && variablesOf(statement.rhs[0])).toEqual(["b", "h"]);
		expect(value("bh", { b: 2, h: 3 })).toBe(6);
		expect(value("2\\pi n", { n: 1 })).toBeCloseTo(2 * Math.PI);
	});

	it("never takes function names or π for variables", () => {
		const statement = first("y=\\sin\\theta+\\cos(\\phi)+\\log x+\\ln z+\\pi");
		expect(statement.kind === "define" && variablesOf(statement.rhs[0])).toEqual(["θ", "ϕ", "x", "z"]);
	});

	it("binds a product without a sign tighter than /", () => {
		expect(value("a/bc", { a: 12, b: 2, c: 3 })).toBe(2);
		expect(value("a/b\\cdot c", { a: 12, b: 2, c: 3 })).toBe(18);
	});

	it("splits several formulas in one block", () => {
		expect(parseFormula("\\omega=\\frac{2\\pi n}{60},\\quad v=r\\,\\omega").map((s) => s.kind)).toEqual(["define", "define"]);
		expect(parseFormula("\\begin{aligned}a&=1\\\\b&=2\\end{aligned}").map((s) => (s.kind === "define" ? s.name : s.kind))).toEqual(["a", "b"]);
	});

	it("reads one variable name for template lists", () => {
		expect(parseVariableName("\\sigma_t")?.name).toBe("σ_t");
		expect(parseVariableName("\\delta_{\\max}")?.name).toBe("δ_max");
		expect(parseVariableName("a+b")).toBeNull();
	});

	it("names what it can't calculate", () => {
		expect(issue("\\int_a^b f(x)\\,dx")).toBe("unsupported:integral");
		expect(issue("\\sum_{i=1}^n i")).toBe("unsupported:sum");
		expect(issue("\\lim_{x\\to 0} x")).toBe("unsupported:limit");
		expect(issue("\\frac{\\mathrm{d}y}{\\mathrm{d}x}")).toBe("unsupported:derivative");
		expect(issue("\\begin{pmatrix}1&2\\end{pmatrix}")).toBe("unsupported:matrix");
		expect(issue("x=a\\pm b")).toBe("unsupported:plusMinus");
		expect(issue("a^2+b^2=c^2")).toBe("equation");
		expect(issue("x=\\frac{1}{\\placeholder{}}")).toBe("incomplete");
		expect(issue("x=\\frac{1}{")).toBe("incomplete");
		expect(issue("x=1\\,000")).toMatch(/^syntax/);
	});
});

// ---------------------------------------------------------------- arithmetic

describe("arithmetic and functions", () => {
	it("does the basic operations", () => {
		expect(value("1+2-3\\times4\\div2")).toBe(-3);
		expect(value("2^{10}")).toBe(1024);
		expect(value("x^23", { x: 2 })).toBe(12);
		expect(value("\\sqrt{16}+\\sqrt[3]{27}+\\sqrt[3]{-8}")).toBe(5);
		expect(value("\\left|-3\\right|+|2-5|")).toBe(6);
		expect(value("10\\%")).toBeCloseTo(0.1);
	});

	it("has the functions", () => {
		expect(value("\\sin 30^\\circ")).toBeCloseTo(0.5);
		expect(value("\\cos(60\\degree)")).toBeCloseTo(0.5);
		expect(value("\\tan\\frac{\\pi}{4}")).toBeCloseTo(1);
		expect(value("\\sin^2\\theta+\\cos^2\\theta", { θ: 0.3 })).toBeCloseTo(1);
		expect(value("\\sin^2 x+\\cos^2 x", { x: 0.7 })).toBeCloseTo(1);
		expect(convertTo(value("\\arcsin 0.5"), u("deg"))).toBeCloseTo(30);
		expect(convertTo(value("\\sin^{-1}(1)"), u("deg"))).toBeCloseTo(90);
		expect(convertTo(value("\\arctan 1"), u("deg"))).toBeCloseTo(45);
		expect(value("\\log 1000")).toBeCloseTo(3);
		expect(value("\\log_{2} 8")).toBeCloseTo(3);
		expect(value("\\ln e+\\exp(0)")).toBeCloseTo(2);
		expect(value("\\min(3,1,2)+\\max(3,1,2)")).toBe(4);
		expect(value("e^{1}")).toBeCloseTo(Math.E);
	});

	it("stops with a reason instead of a wrong number", () => {
		expect(issue("\\frac{1}{0}")).toBe("divByZero");
		expect(issue("\\frac{1}{a}", { a: 0 })).toBe("divByZero");
		expect(issue("\\sqrt{-1}")).toBe("domain");
		expect(issue("\\ln 0")).toBe("domain");
		expect(issue("\\arcsin 2")).toBe("domain");
		expect(issue("\\tan 90^\\circ")).toBe("domain");
		expect(issue("10^{400}")).toBe("infinite");
		expect(issue("x+1")).toBe("undefined");
	});
});

// ---------------------------------------------------------------- units

describe("units", () => {
	it("reads units as people type them", () => {
		for (const text of ["mm", "N/mm^2", "N/mm²", "N·mm", "N*mm", "N mm", "kN·m", "mm^4", "kg·m^2", "1/K", "rad/s", "min^-1", "rpm", "m/s²", "°", "kW", "MPa"]) {
			expect(isKnownUnit(text), text).toBe(true);
		}
		expect(isKnownUnit("furlong")).toBe(false);
		expect(isKnownUnit("N/")).toBe(false);
	});

	it("converts by dimension", () => {
		expect(convertTo(u("N/mm^2"), u("MPa"))).toBeCloseTo(1);
		expect(convertTo(u("kN"), u("N"))).toBeCloseTo(1000);
		expect(convertTo(u("N·m"), u("N·mm"))).toBeCloseTo(1000);
		expect(convertTo(u("h"), u("min"))).toBeCloseTo(60);
		expect(convertTo(u("deg"), u("rad"))).toBeCloseTo(Math.PI / 180);
		expect(convertTo(u("kW"), u("W"))).toBeCloseTo(1000);
		expect(convertTo(u("m^3"), u("mm^3"))).toBeCloseTo(1e9);
		expect(convertTo(u("mm"), u("kg"))).toBeNull();
	});

	it("reads template units", () => {
		expect(latexUnitToText("\\mathrm{MPa}\\ (\\mathrm{N/mm^2})")).toBe("MPa");
		expect(latexUnitToText("\\mathrm{N\\cdot mm}")).toBe("N·mm");
		expect(latexUnitToText("\\mathrm{min^{-1}}\\ (\\mathrm{rpm})")).toBe("min^-1");
		expect(latexUnitToText("\\mathrm{1/K}")).toBe("1/K");
		expect(latexUnitToText("10^6\\ \\text{rev}")).toBe("");
		expect(latexUnitToText("")).toBe("");
	});

	it("refuses to add different dimensions", () => {
		expect(issue("L+m", { L: u("m"), m: u("kg") })).toBe("unitMismatch");
		expect(issue("L+1", { L: u("mm") })).toBe("unitMismatch");
		expect(issue("2^{L}", { L: u("mm") })).toBe("exponentUnit");
		expect(issue("\\sin L", { L: u("mm") })).toBe("functionUnit");
		expect(issue("\\ln L", { L: u("mm") })).toBe("functionUnit");
		expect(issue("a+b", { a: u("mm"), b: u("m") })).toBe("ok");
	});

	it("keeps units in formulas: \\mathrm{mm}", () => {
		const results = calc([["b=20\\,\\mathrm{mm}", ""], ["A=b^2", "A [cm^2]"]]);
		expect(shown(results)).toEqual({ b: "20 mm", A: "4 cm^2" });
	});

	it("shows untidy mixtures of units in a plain unit", () => {
		const results = calc([["\\delta=\\frac{P\\,L^3}{48\\,E\\,I}", "P = 1000 [N]\nL = 1000 [mm]\nE = 206000 [MPa]\nI = 1000000 [mm^4]"]]);
		expect(shown(results)).toEqual({ δ: "0.1011 mm" });
		expect(unitText(value("a b", { a: u("N"), b: u("mm") }))).toBe("N·mm");
	});

	it("warns when the unit asked for doesn't fit", () => {
		const results = calc([["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nA = 100 [mm^2]\nσ [mm]"]]);
		const formatted = formatQuantity(results[0].statements[0].value as Quantity, "mm");
		expect(formatted.unitProblem).toBe("mismatch");
		expect(quantityText(formatted)).toBe("10 N/mm^2");
	});
});

// ---------------------------------------------------------------- a note's calculation

describe("calculating a note", () => {
	it("recalculates from the inputs every time", () => {
		const before = shown(calc([["A=b h", "b = 20 [mm]\nh = 5 [mm]"], ["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nσ [MPa]"]]));
		const after = shown(calc([["A=b h", "b = 40 [mm]\nh = 5 [mm]"], ["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nσ [MPa]"]]));
		expect(before.σ).toBe("10 MPa");
		expect(after.σ).toBe("5 MPa");
	});

	it("shares inputs between formulas, top to bottom", () => {
		const results = calc([
			["\\sigma=\\frac{F}{A}", "F = 1000 [N]\nA = 100 [mm^2]\nσ [MPa]"],
			["\\tau=\\frac{F}{A_s}", "A_s = 50 [mm^2]\nτ [MPa]"],
		]);
		expect(shown(results)).toEqual({ σ: "10 MPa", τ: "20 MPa" });
	});

	it("lets a later formula give a name a new value", () => {
		const results = calc([
			["y=2F", "F = 1 [N]"],
			["z=2F", "F = 10 [N]"],
			["w=2F", ""],
		]);
		expect(shown(results)).toEqual({ y: "2 N", z: "20 N", w: "20 N" });
		expect(results[1].rows[0].warnings.map((warning) => warning.code)).toEqual(["redefined"]);
	});

	it("reports circular references", () => {
		const results = calc([["a=b+1", ""], ["b=2a", ""]]);
		expect(results[0].statements[0].issue?.code).toBe("circular");
		expect(results[1].statements[0].issue?.code).toBe("circular");
		expect(results[0].statements[0].issue?.params?.path).toContain("a → b → a");
		expect(calc([["x=x+1", ""]])[0].statements[0].issue?.code).toBe("circular");
	});

	it("uses a value from further down, with a warning", () => {
		const results = calc([["y=2x", ""], ["x=3", ""]]);
		expect(shown(results)).toEqual({ y: "6", x: "3" });
		expect(results[0].statements[0].warnings.map((warning) => warning.code)).toEqual(["forwardReference"]);
	});

	it("reports values not entered calmly, and errors further up", () => {
		const missing = calc([["\\sigma=\\frac{F}{A}", "F = 1000 [N]"]]);
		expect(missing[0].statements[0].issue).toEqual({ code: "undefined", params: { name: "A" } });
		expect(missing[0].rows.find((row) => row.name === "A")?.source).toBe("missing");
		const broken = calc([["A=b h", "b = 20 [mm]\nh = 5 [furlong]"], ["s=2A", ""]]);
		expect(broken[1].statements[0].issue?.code).toBe("dependency");
		const invalid = calc([["y=2x", "x = abc"]]);
		expect(invalid[0].statements[0].issue?.code).toBe("dependency");
		expect(invalid[0].rows[0].issue?.code).toBe("invalidValue");
		const unit = calc([["y=2x", "x = 1 [furlong]"]]);
		expect(unit[0].rows[0].issue?.code).toBe("unknownUnit");
	});

	it("calculates the first side of a chain that it can, and checks the others", () => {
		const results = calc([["Z=\\frac{I}{e}=\\frac{b\\,h^2}{6}", "b = 10 [mm]\nh = 6 [mm]\ne [mm]"]]);
		expect(shown(results)).toEqual({ Z: "60 mm^3" });
		const both = calc([["Z=\\frac{I}{e}=\\frac{b\\,h^2}{6}", "b = 10 [mm]\nh = 6 [mm]\ne = 3 [mm]\nI = 100 [mm^4]"]]);
		expect(both[0].statements[0].warnings.map((warning) => warning.code)).toEqual(["chainMismatch"]);
	});

	it("treats e as Napier's number unless the formula lists it", () => {
		expect(shown(calc([["y=e^{2}", ""]]))).toEqual({ y: "7.389" });
		expect(shown(calc([["y=2e", "e = 3"]]))).toEqual({ y: "6" });
		expect(calc([["y=2e", "e [mm]"]])[0].statements[0].issue?.code).toBe("undefined");
	});

	it("shows an expression's value", () => {
		expect(shown(calc([["\\frac{F}{A}=", "F = 1000 [N]\nA = 100 [mm^2]\n#1 [MPa]"]]))).toEqual({ "#1": "10 MPa" });
	});

	it("keeps rows of variables no longer in the formula as unused", () => {
		const results = calc([["\\sigma=\\frac{F}{b h}", "F = 1000 [N]\nA = 100 [mm^2]\nb = 20 [mm]\nh = 5 [mm]"]]);
		expect(results[0].rows.map((row) => `${row.name}:${row.role}`)).toEqual(["F:input", "b:input", "h:input", "σ:result", "A:unused"]);
		expect(shown(results)).toEqual({ σ: "10 N/mm^2" });
	});

	it("uses template hints for units", () => {
		const results = evaluateNote([{ latex: "\\sigma_t=\\frac{P}{A}", data: parseCalcBlock("P = 1000\nA = 100") }], {
			hints: () =>
				new Map([
					["σ_t", { description: "引張応力", unit: "MPa" }],
					["P", { description: "荷重", unit: "N" }],
					["A", { description: "断面積", unit: "mm^2" }],
				]),
		});
		expect(shown(results)).toEqual({ σ_t: "10 MPa" });
		expect(results[0].rows[0].description).toBe("荷重");
	});
});

// ---------------------------------------------------------------- display

describe("regressions: what is calculated is what is shown", () => {
	const cases: [string, string, string][] = [
		["x^2+5x+3", "x = 245", "61253"],
		["x^2+5x+3=", "x = 245", "61253"],
		["y=x^2+5x+3", "x = 245", "61253"],
		["1+2\\times3-4", "", "3"],
		["\\frac{7}{2}+0.25", "", "3.75"],
		["2^{10}", "", "1024"],
		["\\sqrt{2}", "", "1.414"],
		["\\sqrt[3]{27}+a", "a = 1", "4"],
		["(a+b)(a-b)", "a = 7\nb = 3", "40"],
		["\\frac{a+b}{c}", "a = 1000\nb = 2345\nc = 1", "3345"],
		["-x^2", "x = 3", "-9"],
		["F\\,L", "F = 1500 [N]\nL = 250 [mm]", "375000 N·mm"],
		["\\sigma=\\frac{F}{A}", "F = 1500 [N]\nA = 250 [mm^2]\nσ [MPa]", "6 MPa"],
		["m\\,g", "m = 12345 [kg]\ng = 9.80665 [m/s^2]", "121063 N"],
	];
	for (const [latex, block, expected] of cases) {
		it(`${latex} with ${block.replace(/\n/g, ", ") || "no values"} → ${expected}`, () => {
			const results = calc([[latex, block]]);
			const values = Object.values(shown(results));
			expect(values[values.length - 1]).toBe(expected);
		});
	}
});

describe("formatting", () => {
	it("uses a suggested (template) unit only when the number reads well", () => {
		const multiply = (unit: Quantity, by: number) => math.multiply(unit, by) as unknown as Quantity;
		const area = parseUnit("mm^2") as Quantity;
		const hundred = (unit: string) => quantityText(formatQuantity(multiply(area, 100), unit, undefined, true));
		expect(hundred("m^2")).toBe("100 mm^2");
		expect(hundred("cm^2")).toBe("1 cm^2");
		// A unit asked for is always used.
		expect(quantityText(formatQuantity(multiply(area, 100), "m^2"))).toBe("0.0001 m^2");
		// Pa for 10 N/mm²: 1×10^7 Pa does not read well, so MPa.
		expect(quantityText(formatQuantity(multiply(parseUnit("N/mm^2") as Quantity, 10), "Pa", undefined, true))).toBe("10 MPa");
	});

	it("rounds to significant digits", () => {
		expect(formatNumber(10).text).toBe("10");
		expect(formatNumber(100.00000000000001).text).toBe("100");
		expect(formatNumber(0.1011274).text).toBe("0.1011");
		// Integer digits are never rounded away (61253, not 61250).
		expect(formatNumber(12345.678).text).toBe("12346");
		expect(formatNumber(61253).text).toBe("61253");
		expect(formatNumber(999999.4).text).toBe("999999");
		expect(formatNumber(1234567).text).toBe("1.235×10^6");
		expect(formatNumber(1234567).latex).toBe("1.235\\times10^{6}");
		expect(formatNumber(0.0000123).text).toBe("1.23×10^-5");
		expect(formatNumber(-0).text).toBe("0");
		expect(formatNumber(2, { mode: "significant", digits: 2 }).text).toBe("2");
	});

	it("rounds to decimal places", () => {
		expect(formatNumber(10, { mode: "decimals", digits: 2 }).text).toBe("10.00");
		expect(formatNumber(3.14159, { mode: "decimals", digits: 3 }).text).toBe("3.142");
		expect(formatNumber(-0.0001, { mode: "decimals", digits: 2 }).text).toBe("-1.00×10^-4");
	});
});

// ---------------------------------------------------------------- the block in the note

describe("calculation blocks", () => {
	it("reads and writes values, units, descriptions and settings", () => {
		const text = "F = 1000 [N]  // 荷重\nA = 1e2 [mm^2]\nσ [MPa]  // 応力\n@display: result\n@template: mech.normal-stress";
		const data = parseCalcBlock(text);
		expect(data.variables).toEqual([
			{ name: "F", value: "1000", unit: "N", description: "荷重" },
			{ name: "A", value: "1e2", unit: "mm^2", description: "" },
			{ name: "σ", value: "", unit: "MPa", description: "応力" },
		]);
		expect(data.display).toBe("result");
		expect(data.template).toBe("mech.normal-stress");
		expect(serializeCalcBlock(data)).toBe(text);
	});

	it("reads values with the unit after the number", () => {
		expect(parseCalcBlock("F = 2.5 kN").variables[0]).toEqual({ name: "F", value: "2.5", unit: "kN", description: "" });
	});

	it("keeps lines it can't read", () => {
		const data = parseCalcBlock("F = 1 [N]\nthis is not a variable line\n@unknown: 1");
		expect(data.extra).toEqual(["this is not a variable line", "@unknown: 1"]);
		expect(serializeCalcBlock(data)).toBe("F = 1 [N]\nthis is not a variable line\n@unknown: 1");
	});

	it("reads numbers only as numbers", () => {
		expect(parseValue("1000")).toBe(1000);
		expect(parseValue("-2.5e3")).toBe(-2500);
		expect(parseValue("1,000")).toBe(1000);
		expect(parseValue("abc")).toBeNull();
		expect(parseValue("1 2")).toBeNull();
		expect(parseValue("")).toBeNull();
	});
});
