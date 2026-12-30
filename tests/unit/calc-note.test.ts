import { describe, expect, it } from "vitest";
import { parseCalcBlock } from "../../src/calc/calc-block";
import { formatQuantity, quantityText } from "../../src/calc/format";
import { calcBlockAfter, evaluateNote, evaluateNoteText, findCalcBlocks, findCalcUnits } from "../../src/calc/note-model";
import { diffChange, setCalcBlock, withCalc } from "../../src/calc/note-ops";
import { findTemplate, hintProvider, templateHints } from "../../src/calc/template-hints";
import { collectMathSpans } from "../../src/latex/math-ranges";
import { applyChange, insertNewMath, replaceMath } from "../../src/latex/note-ops";
import { BUILTIN_TEMPLATES } from "../../src/templates/builtin";
import { parseFormula } from "../../src/calc/latex-parser";

const NOTE = [
	"# 計算書",
	"",
	"$$",
	"A=b\\times h",
	"$$",
	"```mle-calc",
	"b = 20 [mm]",
	"h = 5 [mm]",
	"```",
	"",
	"Some text with $x$ inline.",
	"",
	"$$",
	"\\sigma=\\frac{F}{A}",
	"$$",
	"",
	"```mle-calc",
	"F = 1000 [N]",
	"σ [MPa]",
	"```",
	"",
	"```js",
	"const notCalc = 1;",
	"```",
	"",
	"$$",
	"E=mc^2",
	"$$",
	"",
].join("\n");

function results(text: string): Record<string, string> {
	const { results } = evaluateNoteText(text);
	const out: Record<string, string> = {};
	for (const result of results) {
		for (const statement of result.statements) {
			out[statement.key] = statement.value !== undefined ? quantityText(formatQuantity(statement.value, statement.unit, undefined, statement.unitFromHint === true)) : `!${statement.issue?.code}`;
		}
	}
	return out;
}

describe("calculations in a note", () => {
	it("finds the blocks and their formulas", () => {
		const blocks = findCalcBlocks(NOTE);
		expect(blocks.map((block) => block.content)).toEqual(["b = 20 [mm]\nh = 5 [mm]", "F = 1000 [N]\nσ [MPa]"]);
		const units = findCalcUnits(NOTE);
		expect(units.map((unit) => unit.math.latex.trim())).toEqual(["A=b\\times h", "\\sigma=\\frac{F}{A}"]);
	});

	it("calculates the note top to bottom", () => {
		expect(results(NOTE)).toEqual({ A: "100 mm^2", σ: "10 MPa" });
	});

	it("leaves plain formulas alone", () => {
		// E=mc^2 has no calculation block: it isn't calculated.
		expect(findCalcUnits(NOTE)).toHaveLength(2);
	});

	it("ignores a block with no formula right before it", () => {
		const text = "Text\n\n```mle-calc\nx = 1\n```\n";
		expect(findCalcBlocks(text)).toHaveLength(1);
		expect(findCalcUnits(text)).toHaveLength(0);
	});

	it("handles an empty block", () => {
		const text = "$$\ny=2\n$$\n```mle-calc\n```\n";
		expect(findCalcBlocks(text)[0].content).toBe("");
		expect(results(text)).toEqual({ y: "2" });
	});
});

describe("writing calculation blocks", () => {
	const plain = "Intro\n\n$$\n\\sigma=\\frac{F}{A}\n$$\n\nAfter\n";

	it("adds a block right after the formula", () => {
		const from = plain.indexOf("$$");
		const text = setCalcBlock(plain, from, "F = 1 [N]");
		expect(text).toBe("Intro\n\n$$\n\\sigma=\\frac{F}{A}\n$$\n```mle-calc\nF = 1 [N]\n```\n\nAfter\n");
		const span = collectMathSpans(text)[0];
		expect(calcBlockAfter(text, span)?.content).toBe("F = 1 [N]");
	});

	it("replaces and removes it, leaving the formula and the text around it", () => {
		const from = plain.indexOf("$$");
		const added = setCalcBlock(plain, from, "F = 1 [N]");
		const replaced = setCalcBlock(added, from, "F = 2 [N]\nA = 3 [mm^2]");
		expect(replaced).toContain("```mle-calc\nF = 2 [N]\nA = 3 [mm^2]\n```\n\nAfter");
		expect(setCalcBlock(replaced, from, null)).toBe(plain);
		expect(setCalcBlock(plain, from, undefined)).toBe(plain);
	});

	it("never writes a block for an inline formula", () => {
		const text = "Inline $a=1$ here.";
		expect(setCalcBlock(text, text.indexOf("$"), "a = 1")).toBe(text);
	});

	it("changes the formula and its block in one change", () => {
		const text = setCalcBlock(plain, plain.indexOf("$$"), "F = 1 [N]");
		const span = collectMathSpans(text)[0];
		const change = withCalc(text, replaceMath(text, span, "\\sigma=\\frac{F}{b h}"), "F = 1 [N]\nb = 2 [mm]");
		const after = applyChange(text, change);
		expect(after).toBe("Intro\n\n$$\n\\sigma=\\frac{F}{b h}\n$$\n```mle-calc\nF = 1 [N]\nb = 2 [mm]\n```\n\nAfter\n");
	});

	it("inserts a new formula with its block", () => {
		const text = "Line one\n\nLine two\n";
		const at = text.indexOf("\n\nLine two") + 1;
		const change = withCalc(text, insertNewMath(text, at, "x=2", "block"), "x [mm]");
		const after = applyChange(text, change);
		expect(findCalcUnits(after)).toHaveLength(1);
		expect(after).toContain("$$\nx=2\n$$\n```mle-calc\nx [mm]\n```");
		expect(after.startsWith("Line one\n")).toBe(true);
		expect(after.endsWith("Line two\n")).toBe(true);
	});

	it("keeps an existing block when the formula is edited in formula mode", () => {
		const text = setCalcBlock(plain, plain.indexOf("$$"), "F = 1 [N]");
		const span = collectMathSpans(text)[0];
		const after = applyChange(text, withCalc(text, replaceMath(text, span, "\\sigma=2"), undefined));
		expect(after).toContain("```mle-calc\nF = 1 [N]\n```");
	});

	it("finds the smallest change", () => {
		expect(diffChange("abcdef", "abXYef", 0)).toEqual({ from: 2, to: 4, insert: "XY", cursor: 0 });
		expect(diffChange("same", "same", 1)).toEqual({ from: 4, to: 4, insert: "", cursor: 1 });
	});
});

describe("templates", () => {
	it("every built-in template's variables are read as names, with units that are understood", () => {
		for (const template of BUILTIN_TEMPLATES) {
			const hints = templateHints(template);
			expect(hints.size, template.id).toBeGreaterThan(0);
			if (template.category === "mechanical") {
				for (const variable of template.variables) {
					if (variable.unit && !variable.unit.includes("rev")) {
						const units = [...hints.values()].map((hint) => hint.unit);
						expect(units.some((unit) => unit !== ""), `${template.id} ${variable.symbol}`).toBe(true);
					}
				}
			}
		}
	});

	it("every machine-design formula can be read for calculation, or says why not", () => {
		for (const template of BUILTIN_TEMPLATES.filter((each) => each.category === "mechanical")) {
			const statements = parseFormula(template.latex);
			for (const statement of statements) {
				if (statement.kind === "invalid") {
					// Only the integral definition of the moment of inertia can't be calculated.
					expect(template.id).toBe("mech.moment-of-inertia");
					expect(statement.issue).toEqual({ code: "unsupported", params: { detail: "integral" } });
				}
			}
		}
	});

	it("finds a template by its formula, ignoring spacing", () => {
		expect(findTemplate(BUILTIN_TEMPLATES, "\\sigma_t = \\frac{P}{A}")?.id).toBe("mech.tensile-stress");
		expect(findTemplate(BUILTIN_TEMPLATES, "x", "mech.torque")?.id).toBe("mech.torque");
		expect(findTemplate(BUILTIN_TEMPLATES, "\\sigma_t=\\frac{P}{2A}")).toBeUndefined();
	});

	// The templates named in the requirements, calculated with their own units.
	const hints = hintProvider(() => BUILTIN_TEMPLATES);
	const cases: [string, string, Record<string, string>][] = [
		["mech.tensile-stress", "P = 1000\nA = 100", { σ_t: "10 MPa" }],
		["mech.bending-stress", "M = 10000\nZ = 1000", { σ_b: "10 MPa" }],
		["mech.shear-stress", "F = 1000\nA = 50", { τ: "20 MPa" }],
		["mech.second-moment-rect", "b = 20\nh = 30", { I: "45000 mm^4" }],
		["mech.section-modulus-rect", "b = 20\nh = 30", { Z: "3000 mm^3" }],
		["mech.torsion-stress", "T = 100000\nd = 20", { τ: "63.66 MPa" }],
		["mech.deflection-cantilever", "P = 100\nL = 500\nE = 206000\nI = 45000", { δ_max: "0.4495 mm" }],
		["mech.euler-buckling", "E = 206000\nI = 45000\nL = 1000\nK = 2", { P_cr: "22873 N" }],
		["mech.torque", "F = 100\nr = 50 [mm]", { T: "5 N·m" }],
		["mech.coil-spring", "G = 78500\nd = 2\nD = 16\nN_a = 10", { k: "3.833 N/mm" }],
		["mech.bearing-life", "C = 10000\nP = 1000\np = 3\nn = 1000", { L_10: "1000", L_10h: "16667 h" }],
		["mech.power", "T = 10\nn = 1500", { P: "1571 W" }],
		["mech.angular-velocity", "n = 600\nr = 0.05\nd = 0.1", { ω: "62.83 rad/s", v: "3.142 m/s" }],
		// A template in SI units with inputs in mm: its Pa would read 1×10^7, so MPa.
		["mech.normal-stress", "F = 1000 [N]\nA = 100 [mm^2]", { σ: "10 MPa" }],
		["mech.thermal-expansion", "α = 0.0000117\nL_0 = 1000\nΔT = 50", { ΔL: "0.585 mm" }],
		["mech.thermal-stress", "E = 206000\nα = 0.0000117\nΔT = 50", { σ: "120.5 MPa" }],
		["mech.safety-factor", "σ_s = 240\nσ_a = 80", { S: "3" }],
	];
	for (const [id, block, expected] of cases) {
		it(`calculates ${id} with the template's units`, () => {
			const template = BUILTIN_TEMPLATES.find((each) => each.id === id);
			expect(template, id).toBeDefined();
			const data = parseCalcBlock(`${block}\n@template: ${id}`);
			const [result] = evaluateNote([{ latex: template!.latex, data }], { hints });
			const out: Record<string, string> = {};
			for (const statement of result.statements) {
				out[statement.key] = statement.value !== undefined ? quantityText(formatQuantity(statement.value, statement.unit, undefined, statement.unitFromHint === true)) : `!${statement.issue?.code}:${statement.issue?.params?.name ?? ""}`;
			}
			for (const [key, value] of Object.entries(expected)) {
				expect(out[key], `${id} ${key} in ${JSON.stringify(out)}`).toBe(value);
			}
		});
	}
});

describe("a unit given to a result calculated from plain numbers", () => {
	const calc = (...formulas: [string, string][]) => {
		const out = evaluateNote(formulas.map(([latex, block]) => ({ latex, data: parseCalcBlock(block) })));
		return out.map(({ statements: [statement] }) => {
			if (statement.value === undefined) {
				return `!${statement.issue?.code}`;
			}
			const formatted = formatQuantity(statement.value, statement.unit);
			return `${quantityText(formatted)}${formatted.unitProblem ? ` (${formatted.unitProblem})` : ""}`;
		});
	};

	it("is shown with the result", () => {
		expect(calc(["x^2+x+4", "x = 2\n#1 [mm]"])).toEqual(["10 mm"]);
		expect(calc(["y=x+4", "x = 2\ny [N]"])).toEqual(["6 N"]);
		expect(calc(["x^2+x+4", "x = 2"])).toEqual(["10"]);
	});

	it("goes with the value to the formulas below", () => {
		expect(calc(["y=2", "y [mm]"], ["A=y\\,b", "b = 3 [mm]"])).toEqual(["2 mm", "6 mm^2"]);
	});

	it("never hides a unit that doesn't fit, or units that cancel out", () => {
		expect(calc(["A=b\\,h", "b = 2 [mm]\nh = 3 [mm]\nA [N]"])).toEqual(["6 mm^2 (mismatch)"]);
		expect(calc(["e=\\frac{a}{b}", "a = 2 [mm]\nb = 4 [mm]\ne [mm]"])).toEqual(["0.5 (mismatch)"]);
		expect(calc(["r=\\frac{6\\,\\mathrm{mm}}{3\\,\\mathrm{mm}}", "r [mm]"])).toEqual(["2 (mismatch)"]);
		expect(calc(["x^2+x+4", "x = 2 [mm]\n#1 [mm]"])).toEqual(["!unitMismatch"]);
	});

	it("keeps percentages and angles as conversions", () => {
		expect(calc(["y=x", "x = 0.5\ny [%]"])).toEqual(["50 %"]);
		expect(calc(["y=x", "x = 1\ny [deg]"])).toEqual(["57.3 deg"]);
	});
});
