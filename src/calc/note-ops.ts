// Writing a formula's calculation block into the note text, next to the formula. Pure functions:
// they take and return text, so the editor applies the result as one change (one undo step) and the
// reading view applies it with Vault.process. No Obsidian imports (tests/unit/calc-note.test.ts).

import { collectMathSpans, type MathSpan } from "../latex/math-ranges";
import { applyChange, type TextChange } from "../latex/note-ops";
import { calcBlockAfter, findCalcBlocks } from "./note-model";
import { wrapCalcBlock } from "./calc-block";

// The block formula that starts at `from`, or else the first one that overlaps [from, to].
export function blockFormulaAt(text: string, from: number, to = from): MathSpan | null {
	const spans = collectMathSpans(text).filter((span) => !span.isInline);
	return spans.find((span) => span.from === from) ?? spans.find((span) => span.to > from && span.from <= Math.max(to, from)) ?? null;
}

// Sets (content), removes (null) or leaves (undefined) the calculation block of the block formula
// starting at `formulaFrom`.
export function setCalcBlock(text: string, formulaFrom: number, content: string | null | undefined, formulaTo = formulaFrom): string {
	if (content === undefined) {
		return text;
	}
	const span = blockFormulaAt(text, formulaFrom, formulaTo);
	if (!span) {
		return text;
	}
	const block = calcBlockAfter(text, span, findCalcBlocks(text));
	if (content === null) {
		if (!block) {
			return text;
		}
		// The block and the line break before it.
		const start = text.lastIndexOf("\n", block.from - 1);
		const from = start >= span.to ? start : block.from;
		return text.slice(0, from) + text.slice(block.to);
	}
	if (block) {
		const fenced = wrapCalcBlock(content);
		return text.slice(0, block.from) + fenced + text.slice(block.to);
	}
	const lineEnd = text.indexOf("\n", span.to);
	const at = lineEnd === -1 ? text.length : lineEnd;
	return `${text.slice(0, at)}\n${wrapCalcBlock(content)}${text.slice(at)}`;
}

// The smallest change that turns `before` into `after`.
export function diffChange(before: string, after: string, cursor: number): TextChange {
	let start = 0;
	const max = Math.min(before.length, after.length);
	while (start < max && before[start] === after[start]) {
		start += 1;
	}
	let endBefore = before.length;
	let endAfter = after.length;
	while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
		endBefore -= 1;
		endAfter -= 1;
	}
	return { from: start, to: endBefore, insert: after.slice(start, endAfter), cursor };
}

// Adds the calculation-block edit (see setCalcBlock) to a formula change, as one change.
export function withCalc(text: string, change: TextChange, calc: string | null | undefined): TextChange {
	if (calc === undefined) {
		return change;
	}
	const after = applyChange(text, change);
	const withBlock = setCalcBlock(after, change.from, calc, change.from + change.insert.length);
	if (withBlock === after) {
		return change;
	}
	return diffChange(text, withBlock, change.cursor);
}
