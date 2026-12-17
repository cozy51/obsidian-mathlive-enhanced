// Changes to formulas in a note's text: replace, duplicate, delete, and switch between inline and
// block. Each returns one text change, so the caller applies it with the editor (one undo step) or
// with Vault.process (the reading view). Pure functions, unit tested in tests/unit/note-ops.test.ts.

import { toNoteLatex } from "./line-breaks";
import { type MathSpan, wrapMath } from "./math-ranges";

export interface TextChange {
	from: number;
	to: number;
	insert: string;
	// Where the cursor goes afterwards, as an offset in the new text.
	cursor: number;
}

function lineStartOf(text: string, offset: number): number {
	return text.lastIndexOf("\n", offset - 1) + 1;
}

function lineEndOf(text: string, offset: number): number {
	const end = text.indexOf("\n", offset);
	return end === -1 ? text.length : end;
}

// Whether the formula is the only thing on its lines.
export function standsAlone(text: string, span: { from: number; to: number }): boolean {
	const start = lineStartOf(text, span.from);
	const end = lineEndOf(text, span.to);
	return text.slice(start, span.from).trim() === "" && text.slice(span.to, end).trim() === "";
}

// Puts new LaTeX into the formula, keeping its delimiters and, for a block, its line layout.
export function replaceMath(text: string, span: MathSpan, latex: string, inline = span.isInline): TextChange {
	if (inline === span.isInline) {
		const insert = span.isInline ? latex.replace(/\s*\n\s*/g, " ").trim() : toNoteLatex(latex, span.latex);
		return { from: span.innerFrom, to: span.innerTo, insert, cursor: span.innerFrom + insert.length + (span.isInline ? 1 : 2) };
	}
	return convertMath(text, span, latex);
}

// Inline to block or back. A block takes lines of its own; an inline formula goes where the block
// was, joined to the text around it when the block stood alone.
export function convertMath(text: string, span: MathSpan, latex = span.latex): TextChange {
	if (span.isInline) {
		const block = wrapMath(latex, false);
		const start = lineStartOf(text, span.from);
		const end = lineEndOf(text, span.to);
		const before = text.slice(start, span.from);
		const after = text.slice(span.to, end);
		if (before.trim() === "" && after.trim() === "") {
			return { from: span.from, to: span.to, insert: block, cursor: span.from + block.length };
		}
		// In a line of text: the block goes on its own lines between the text before and after.
		const head = before.trim() === "" ? "" : "\n";
		const tail = after.trim() === "" ? "" : "\n";
		const fromAt = before.trim() === "" ? span.from : span.from - (before.length - before.trimEnd().length);
		const toAt = after.trim() === "" ? span.to : span.to + (after.length - after.trimStart().length);
		const insert = `${head}${block}${tail}`;
		return { from: fromAt, to: toAt, insert, cursor: fromAt + head.length + block.length };
	}
	const inline = wrapMath(latex, true);
	return { from: span.from, to: span.to, insert: inline, cursor: span.from + inline.length };
}

// A copy right after the formula: on the next lines for a block, after a space for inline math.
export function duplicateMath(text: string, span: MathSpan): TextChange {
	const original = text.slice(span.from, span.to);
	if (span.isInline) {
		const insert = ` ${original}`;
		return { from: span.to, to: span.to, insert, cursor: span.to + insert.length };
	}
	const insert = `\n${original}`;
	return { from: span.to, to: span.to, insert, cursor: span.to + insert.length };
}

// Removes the formula. A block that stood alone takes its line break with it, so no empty line
// is left behind; inline math takes one space next to it, so no double space is left.
export function deleteMath(text: string, span: MathSpan): TextChange {
	let from = span.from;
	let to = span.to;
	if (!span.isInline && standsAlone(text, span)) {
		from = lineStartOf(text, span.from);
		to = lineEndOf(text, span.to);
		if (to < text.length) {
			to += 1;
		} else if (from > 0) {
			from -= 1;
		}
	} else if (span.isInline) {
		if (text[to] === " " && (from === 0 || text[from - 1] === " " || text[from - 1] === "\n")) {
			to += 1;
		} else if (text[from - 1] === " " && (to === text.length || text[to] === "\n" || /[.,;:!?)]/.test(text[to] ?? ""))) {
			from -= 1;
		}
	}
	return { from, to, insert: "", cursor: from };
}

// A new formula at the cursor: a block on its own lines on an empty line or when asked for, inline
// math in a line of text.
export function insertNewMath(
	text: string,
	offset: number,
	latex: string,
	mode: "inline" | "block" | "auto"
): TextChange {
	const start = lineStartOf(text, offset);
	const end = lineEndOf(text, offset);
	const lineEmpty = text.slice(start, end).trim() === "";
	const inline = mode === "inline" || (mode === "auto" && !lineEmpty);
	if (inline) {
		const insert = wrapMath(latex, true);
		return { from: offset, to: offset, insert, cursor: offset + insert.length };
	}
	const block = wrapMath(latex, false);
	if (lineEmpty) {
		return { from: start, to: end, insert: block, cursor: start + block.length };
	}
	// In a line of text: the block goes on the lines after it.
	const insert = `\n${block}`;
	return { from: end, to: end, insert, cursor: end + insert.length };
}

export function applyChange(text: string, change: TextChange): string {
	return text.slice(0, change.from) + change.insert + text.slice(change.to);
}
