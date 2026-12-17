// Finding $…$ and $$…$$ formulas in Markdown text. Pure functions without Obsidian, so they can be
// unit tested (tests/unit/math-ranges.test.ts).
//
// Most of this comes from the original MathLive plugin (mathlive-inline.ts / mathlive-shared.ts),
// moved here so the live preview widgets, the editor window, the reading view and the note
// operations all find formulas the same way.

export interface MathRange {
	// The LaTeX between the delimiters.
	from: number;
	to: number;
	isInline: boolean;
}

// A formula with its delimiters.
export interface MathSpan {
	from: number;
	to: number;
	isInline: boolean;
	// The LaTeX between the delimiters.
	latex: string;
	// Offsets of the LaTeX between the delimiters.
	innerFrom: number;
	innerTo: number;
}

export function isEscapedDollar(text: string, index: number): boolean {
	let backslashCount = 0;
	for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) {
		backslashCount += 1;
	}
	return backslashCount % 2 === 1;
}

// Replaces fenced code blocks and inline code with spaces, keeping every offset, so a `$`
// inside code never becomes a formula.
export function maskCodeRegions(doc: string): string {
	if (!doc.includes("`") && !doc.includes("~~~")) {
		return doc;
	}
	const chars = doc.split("");
	const blank = (from: number, to: number) => {
		for (let index = from; index < to; index += 1) {
			if (chars[index] !== "\n") {
				chars[index] = " ";
			}
		}
	};

	let fence: { marker: string; length: number } | null = null;
	for (let lineStart = 0; lineStart <= doc.length; ) {
		let lineEnd = doc.indexOf("\n", lineStart);
		if (lineEnd === -1) {
			lineEnd = doc.length;
		}
		const line = doc.slice(lineStart, lineEnd);

		if (fence) {
			const closing = /^[\s>]*(`{3,}|~{3,})\s*$/.exec(line);
			if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.length) {
				fence = null;
			}
			blank(lineStart, lineEnd);
		} else {
			const opening = /^[\s>]*(`{3,}|~{3,})/.exec(line);
			if (opening) {
				fence = { marker: opening[1][0], length: opening[1].length };
				blank(lineStart, lineEnd);
			} else {
				for (let index = 0; index < line.length; ) {
					if (line[index] !== "`") {
						index += 1;
						continue;
					}
					let runEnd = index;
					while (line[runEnd] === "`") {
						runEnd += 1;
					}
					const run = line.slice(index, runEnd);
					let close = line.indexOf(run, runEnd);
					while (close !== -1 && line[close + run.length] === "`") {
						close = line.indexOf(run, close + run.length + 1);
					}
					if (close === -1) {
						index = runEnd;
						continue;
					}
					blank(lineStart + index, lineStart + close + run.length);
					index = close + run.length;
				}
			}
		}

		lineStart = lineEnd + 1;
	}

	return chars.join("");
}

// Every formula in the text, in order, outside code.
export function collectMathRanges(source: string): MathRange[] {
	if (!source.includes("$")) {
		return [];
	}
	const doc = maskCodeRegions(source);
	const ranges: MathRange[] = [];
	let inlineStart: number | null = null;
	let blockStart: number | null = null;

	for (let index = 0; index < doc.length; ) {
		if (doc[index] !== "$" || isEscapedDollar(doc, index)) {
			// An inline formula never spans a blank line, like Obsidian's own parser.
			if (inlineStart !== null && doc[index] === "\n" && doc[index + 1] === "\n") {
				inlineStart = null;
			}
			index += 1;
			continue;
		}

		const isBlockDelimiter = doc[index + 1] === "$";
		if (blockStart !== null) {
			if (isBlockDelimiter) {
				ranges.push({ from: blockStart, to: index, isInline: false });
				blockStart = null;
				index += 2;
				continue;
			}
			index += 1;
			continue;
		}

		if (inlineStart !== null) {
			// Like Obsidian (and Pandoc), a closing $ follows something other than a space and
			// isn't followed by a digit, so "$5 and $10" is not a formula.
			if (index > inlineStart && !/\s/.test(doc[index - 1]) && !/\d/.test(doc[index + 1] ?? "")) {
				ranges.push({ from: inlineStart, to: index, isInline: true });
				inlineStart = null;
			}
			index += 1;
			continue;
		}

		if (isBlockDelimiter) {
			blockStart = index + 2;
			index += 2;
			continue;
		}

		// An opening $ is followed by something other than a space.
		if (index + 1 < doc.length && !/\s/.test(doc[index + 1])) {
			inlineStart = index + 1;
		}
		index += 1;
	}

	return ranges;
}

export function toSpan(source: string, range: MathRange): MathSpan {
	const delimiter = range.isInline ? 1 : 2;
	return {
		from: range.from - delimiter,
		to: range.to + delimiter,
		isInline: range.isInline,
		latex: source.slice(range.from, range.to),
		innerFrom: range.from,
		innerTo: range.to,
	};
}

export function collectMathSpans(source: string): MathSpan[] {
	return collectMathRanges(source).map((range) => toSpan(source, range));
}

// The formula around an offset, delimiters included. An offset on a delimiter counts as inside,
// and an offset just after the closing delimiter too, so the cursor right after `$x$` finds it.
export function findMathAt(source: string, offset: number): MathSpan | null {
	for (const span of collectMathSpans(source)) {
		if (offset >= span.from && offset <= span.to) {
			// Right after one formula and right before the next: the one the cursor is in wins.
			if (offset === span.to) {
				continue;
			}
			return span;
		}
	}
	for (const span of collectMathSpans(source)) {
		if (offset === span.to) {
			return span;
		}
	}
	return null;
}

// The formula that a selection covers or is inside.
export function findMathInSelection(source: string, from: number, to: number): MathSpan | null {
	if (from === to) {
		return findMathAt(source, from);
	}
	for (const span of collectMathSpans(source)) {
		const covers = from <= span.from && to >= span.to;
		const inside = from >= span.from && to <= span.to;
		if (covers || inside) {
			return span;
		}
	}
	return null;
}

// Which of the formulas in the text this one is, counting from 0, so the same formula can be
// found again after the text changed elsewhere (the reading view edits by this index).
export function indexOfSpan(source: string, span: { from: number; to: number }): number {
	return collectMathSpans(source).findIndex((each) => each.from === span.from && each.to === span.to);
}

// What the editor window was opened on: the formula's LaTeX, and how to put the edited LaTeX
// back around the text that was selected with it.
export interface ParsedSelection {
	initialLatex: string;
	isInline: boolean | null;
	wrap: (latex: string, inline: boolean) => string;
}

// A selection may be bare LaTeX, a formula with its delimiters, or text with a formula in it.
export function parseMathSelection(selectionText: string): ParsedSelection {
	const spans = collectMathSpans(selectionText);
	if (spans.length > 0) {
		const span = spans[0];
		const before = selectionText.slice(0, span.from);
		const after = selectionText.slice(span.to);
		return {
			initialLatex: span.latex,
			isInline: span.isInline,
			wrap: (latex, inline) => before + wrapMath(latex, inline, span.latex) + after,
		};
	}
	return {
		initialLatex: selectionText,
		isInline: null,
		wrap: (latex, inline) => wrapMath(latex, inline),
	};
}

// The formula with its delimiters. A block keeps its own lines: `$$\nx\n$$` when the original had
// them, or when it is new.
export function wrapMath(latex: string, inline: boolean, original?: string): string {
	if (inline) {
		return `$${latex.replace(/\s*\n\s*/g, " ").trim()}$`;
	}
	const trimmed = latex.trim();
	if (original !== undefined && !original.includes("\n")) {
		return `$$${trimmed}$$`;
	}
	return `$$\n${trimmed}\n$$`;
}
