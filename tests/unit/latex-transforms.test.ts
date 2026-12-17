import { describe, expect, it } from "vitest";
import { hasTopLevelLineBreak, toEditorLatex, toNoteLatex } from "../../src/latex/line-breaks";
import { toMathJaxLatex } from "../../src/latex/mathjax-latex";

describe("line breaks", () => {
	it("detects top-level line breaks", () => {
		expect(hasTopLevelLineBreak("a\\\\b")).toBe(true);
		expect(hasTopLevelLineBreak("\\begin{matrix}a\\\\b\\end{matrix}")).toBe(false);
	});

	it("round-trips a multi-line formula through the editor", () => {
		const note = "a=b\\\\c=d";
		expect(toNoteLatex(toEditorLatex(note), note).replace(/\s+/g, "")).toBe(note);
	});
});

describe("toMathJaxLatex", () => {
	it("leaves plain LaTeX alone", () => {
		expect(toMathJaxLatex("\\frac{a}{b}")).toBe("\\frac{a}{b}");
	});
});
