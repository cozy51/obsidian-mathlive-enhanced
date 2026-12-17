import { describe, expect, it } from "vitest";
import { structuralLatexError } from "../../src/latex/validate";

describe("structuralLatexError", () => {
	it("accepts valid LaTeX", () => {
		for (const latex of ["\\frac{a}{b}", "\\left(x\\right)", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "a\\{b\\}", "x^2", "\\text{応力}"]) {
			expect(structuralLatexError(latex), latex).toBeNull();
		}
	});

	it("reports what is wrong", () => {
		expect(structuralLatexError("\\frac{a}{b")?.code).toBe("unbalanced-braces");
		expect(structuralLatexError("a}")?.code).toBe("unexpected-close-brace");
		expect(structuralLatexError("\\left(x")?.code).toBe("unbalanced-left-right");
		expect(structuralLatexError("\\begin{matrix}a")?.code).toBe("unbalanced-environment");
		expect(structuralLatexError("a$b")?.code).toBe("dollar-in-math");
		expect(structuralLatexError("x^")?.code).toBe("dangling-script");
	});
});
