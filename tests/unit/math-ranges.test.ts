import { describe, expect, it } from "vitest";
import { collectMathSpans, findMathAt, findMathInSelection, maskCodeRegions, parseMathSelection, wrapMath } from "../../src/latex/math-ranges";

const latexOf = (text: string) => collectMathSpans(text).map((span) => [span.latex, span.isInline]);

describe("collectMathSpans", () => {
	it("finds inline and block formulas", () => {
		const text = "Stress $\\sigma = F/A$ in a bar.\n\n$$\nE = mc^2\n$$\n";
		expect(latexOf(text)).toEqual([
			["\\sigma = F/A", true],
			["\nE = mc^2\n", false],
		]);
	});

	it("follows Obsidian's rules for inline dollars", () => {
		// Prices: a space after the opening $ or before the closing one is not math.
		expect(latexOf("It costs $5 and $ 6 here")).toEqual([]);
		expect(latexOf("from $5 to $10")).toEqual([]);
		expect(latexOf("$x$ and $y$")).toEqual([
			["x", true],
			["y", true],
		]);
	});

	it("skips escaped dollars", () => {
		expect(latexOf("\\$x\\$ and $y$")).toEqual([["y", true]]);
	});

	it("ignores code blocks and inline code", () => {
		const text = "```\n$a$\n```\n`$b$` and $c$";
		expect(latexOf(text)).toEqual([["c", true]]);
	});

	it("does not run inline math across a blank line", () => {
		expect(latexOf("$a\n\nb$")).toEqual([]);
	});

	it("keeps single-line block formulas", () => {
		expect(latexOf("$$a+b$$")).toEqual([["a+b", false]]);
	});

	it("finds Japanese text inside formulas", () => {
		expect(latexOf("$\\text{応力} = F/A$")).toEqual([["\\text{応力} = F/A", true]]);
	});
});

describe("maskCodeRegions", () => {
	it("keeps the length so offsets still match", () => {
		const text = "a `x` b\n```\ncode\n```\n";
		expect(maskCodeRegions(text)).toHaveLength(text.length);
	});
});

describe("findMathAt", () => {
	const text = "x $a$ y $a$ z";
	it("tells identical formulas apart by position", () => {
		const first = findMathAt(text, 3);
		const second = findMathAt(text, 9);
		expect(first?.from).toBe(2);
		expect(second?.from).toBe(8);
		expect(first?.latex).toBe(second?.latex);
	});

	it("returns null outside formulas", () => {
		expect(findMathAt(text, 0)).toBeNull();
		expect(findMathAt(text, 6)).toBeNull();
	});

	it("covers the delimiters", () => {
		expect(findMathAt(text, 2)?.from).toBe(2);
		expect(findMathAt(text, 5)?.from).toBe(2);
	});
});

describe("findMathInSelection", () => {
	it("finds a formula inside the selection", () => {
		const text = "see $a+b$ here";
		expect(findMathInSelection(text, 0, text.length)?.latex).toBe("a+b");
	});
});

describe("parseMathSelection", () => {
	it("strips delimiters", () => {
		expect(parseMathSelection("$x^2$")).toMatchObject({ initialLatex: "x^2", isInline: true });
		expect(parseMathSelection("$$\nx^2\n$$")).toMatchObject({ isInline: false });
		expect(parseMathSelection("$$\nx^2\n$$").initialLatex.trim()).toBe("x^2");
		expect(parseMathSelection("x^2")).toMatchObject({ initialLatex: "x^2", isInline: null });
	});
});

describe("wrapMath", () => {
	it("wraps inline and block math", () => {
		expect(wrapMath("x", true)).toBe("$x$");
		expect(wrapMath("x", false)).toBe("$$\nx\n$$");
		expect(wrapMath("x", false, "$$y$$")).toBe("$$x$$");
	});

	it("never leaves a line break in inline math", () => {
		expect(wrapMath("a\n+b", true)).not.toContain("\n");
	});
});
