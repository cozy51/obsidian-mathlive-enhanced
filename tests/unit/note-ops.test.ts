import { describe, expect, it } from "vitest";
import { findMathAt } from "../../src/latex/math-ranges";
import { applyChange, convertMath, deleteMath, duplicateMath, insertNewMath, replaceMath } from "../../src/latex/note-ops";

function span(text: string, offset: number) {
	const found = findMathAt(text, offset);
	if (!found) {
		throw new Error("no formula");
	}
	return found;
}

describe("replaceMath", () => {
	it("changes only the chosen formula among identical ones", () => {
		const text = "A $x$ B $x$ C";
		const result = applyChange(text, replaceMath(text, span(text, 9), "y"));
		expect(result).toBe("A $x$ B $y$ C");
	});

	it("keeps the rest of the note byte for byte", () => {
		const text = "# Title\n\nSome *text* $a$ and more.\n\n$$\nb\n$$\n\nEnd";
		const result = applyChange(text, replaceMath(text, span(text, 22), "c"));
		expect(result).toBe("# Title\n\nSome *text* $c$ and more.\n\n$$\nb\n$$\n\nEnd");
	});

	it("keeps a block formula's layout", () => {
		const text = "$$\na\n$$";
		expect(applyChange(text, replaceMath(text, span(text, 3), "b"))).toBe("$$\nb\n$$");
		const oneLine = "$$a$$";
		expect(applyChange(oneLine, replaceMath(oneLine, span(oneLine, 2), "b"))).toBe("$$b$$");
	});
});

describe("convertMath", () => {
	it("turns inline math into a block on its own lines", () => {
		const text = "Here $a$ there";
		const result = applyChange(text, convertMath(text, span(text, 6)));
		expect(result).toContain("$$\na\n$$");
		expect(result.startsWith("Here")).toBe(true);
		expect(result.endsWith("there")).toBe(true);
	});

	it("turns a block into inline math", () => {
		const text = "$$\na\n$$";
		expect(applyChange(text, convertMath(text, span(text, 3)))).toBe("$a$");
	});
});

describe("duplicateMath", () => {
	it("duplicates inline and block formulas", () => {
		const inline = "x $a$ y";
		expect(applyChange(inline, duplicateMath(inline, span(inline, 3)))).toBe("x $a$ $a$ y");
		const block = "$$\na\n$$";
		expect(applyChange(block, duplicateMath(block, span(block, 3)))).toBe("$$\na\n$$\n$$\na\n$$");
	});
});

describe("deleteMath", () => {
	it("removes an inline formula and one space", () => {
		const text = "x $a$ y";
		expect(applyChange(text, deleteMath(text, span(text, 3)))).toBe("x y");
	});

	it("removes a block formula's lines", () => {
		const text = "before\n$$\na\n$$\nafter";
		expect(applyChange(text, deleteMath(text, span(text, 10)))).toBe("before\nafter");
	});
});

describe("insertNewMath", () => {
	it("puts a block on an empty line and inline math in text", () => {
		expect(applyChange("", insertNewMath("", 0, "a", "auto"))).toBe("$$\na\n$$");
		expect(applyChange("text ", insertNewMath("text ", 5, "a", "auto"))).toBe("text $a$");
	});

	it("respects an explicit kind", () => {
		expect(applyChange("", insertNewMath("", 0, "a", "inline"))).toBe("$a$");
		const result = applyChange("text", insertNewMath("text", 4, "a", "block"));
		expect(result).toBe("text\n$$\na\n$$");
	});

	it("puts the cursor after the formula", () => {
		const change = insertNewMath("ab", 1, "x", "inline");
		expect(change.cursor).toBe(1 + "$x$".length);
	});
});
