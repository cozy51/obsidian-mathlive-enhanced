// What the editor window edits, and how its result goes back: a formula (or a new one) in an open
// editor, or a formula in a note file seen in the reading view. Both change exactly the formula
// that was opened: its place is checked again before writing, so another formula with the same
// LaTeX elsewhere in the note is never touched, and nothing is written when the formula can't be
// found where it was.

import { type App, type Editor, Notice, TFile } from "obsidian";
import { t } from "../i18n";
import { collectMathSpans, type MathSpan } from "../latex/math-ranges";
import { applyChange, deleteMath, insertNewMath, replaceMath, type TextChange } from "../latex/note-ops";
import type { InsertMode } from "../settings";
import { withCalc } from "../calc/note-ops";

export interface EditTarget {
	initialLatex: string;
	inline: boolean;
	isNew: boolean;
	// Where it is, for the window's title, such as the note's name in the reading view.
	location?: string;
	// `calc`: the formula's calculation block to write with it (content), remove (null), or leave
	// as it is (undefined).
	apply(latex: string, inline: boolean, calc?: string | null): Promise<boolean>;
	remove?(): Promise<boolean>;
	// The note's text and where the formula is (or will go), so a calculation can use the formulas
	// above it.
	calcContext?(): { text: string; from: number } | null;
}

// Formulas in a quote or callout carry the quote's "> " on each line; editing those as one block
// would lose it, so they are edited in the note itself.
export function isQuotedBlock(span: MathSpan): boolean {
	return !span.isInline && /\n\s*>/.test(span.latex);
}

function findAgain(text: string, original: MathSpan, originalText: string): MathSpan | null {
	const spans = collectMathSpans(text);
	const same = spans.find((span) => span.from === original.from && span.to === original.to && text.slice(span.from, span.to) === originalText);
	if (same) {
		return same;
	}
	// The note changed before the formula: the one formula with this exact text, if there is one.
	const matches = spans.filter((span) => text.slice(span.from, span.to) === originalText);
	return matches.length === 1 ? matches[0] : null;
}

// A formula in an open note (Live Preview or source mode), or a new one at the cursor.
export class EditorTarget implements EditTarget {
	readonly initialLatex: string;
	readonly isNew: boolean;
	inline: boolean;
	private readonly originalText: string;

	constructor(
		private readonly editor: Editor,
		private readonly span: MathSpan | null,
		private readonly insertAt: number,
		private readonly insertMode: InsertMode,
		initialLatex?: string
	) {
		this.isNew = span === null;
		this.initialLatex = span ? span.latex : initialLatex ?? "";
		this.originalText = span ? editor.getValue().slice(span.from, span.to) : "";
		if (span) {
			this.inline = span.isInline;
		} else if (insertMode === "auto") {
			const line = editor.getLine(editor.offsetToPos(insertAt).line);
			this.inline = line.trim().length > 0;
		} else {
			this.inline = insertMode === "inline";
		}
	}

	private change(change: TextChange) {
		const from = this.editor.offsetToPos(change.from);
		const to = this.editor.offsetToPos(change.to);
		const before = this.editor.getValue();
		this.editor.transaction({ changes: [{ from, to, text: change.insert }] }, "mathlive-enhanced");
		const after = applyChange(before, change);
		// The cursor goes right after the formula, in the text as it is now.
		this.editor.setCursor(this.editor.offsetToPos(Math.min(change.cursor, after.length)));
	}

	private current(): MathSpan | null {
		if (!this.span) {
			return null;
		}
		const found = findAgain(this.editor.getValue(), this.span, this.originalText);
		if (!found) {
			new Notice(t("notice.formulaMoved"));
		}
		return found;
	}

	async apply(latex: string, inline: boolean, calc?: string | null): Promise<boolean> {
		const text = this.editor.getValue();
		if (!this.span) {
			if (!latex.trim()) {
				return true;
			}
			this.change(withCalc(text, insertNewMath(text, this.insertAt, latex, inline ? "inline" : "block"), calc));
			return true;
		}
		if (latex === this.span.latex && inline === this.span.isInline && calc === undefined) {
			return true;
		}
		const span = this.current();
		if (!span) {
			return false;
		}
		const change = withCalc(text, replaceMath(text, span, latex, inline), calc);
		if (change.from !== change.to || change.insert) {
			this.change(change);
		}
		return true;
	}

	calcContext(): { text: string; from: number } {
		const text = this.editor.getValue();
		const span = this.span ? findAgain(text, this.span, this.originalText) : null;
		return { text, from: span ? span.from : this.insertAt };
	}

	async remove(): Promise<boolean> {
		const span = this.current();
		if (!span) {
			return false;
		}
		this.change(deleteMath(this.editor.getValue(), span));
		return true;
	}
}

// A formula in a note seen in the reading view. The file is only written when the edit is
// confirmed, and only if the formula is still where it was read.
export class FileTarget implements EditTarget {
	readonly isNew = false;
	readonly initialLatex: string;
	readonly inline: boolean;
	readonly location: string;
	private readonly originalText: string;

	constructor(
		private readonly app: App,
		private readonly file: TFile,
		private readonly sourceAtOpen: string,
		private readonly span: MathSpan
	) {
		this.initialLatex = span.latex;
		this.inline = span.isInline;
		this.location = file.basename;
		this.originalText = sourceAtOpen.slice(span.from, span.to);
	}

	private async process(make: (text: string, span: MathSpan) => TextChange): Promise<boolean> {
		let ok = false;
		await this.app.vault.process(this.file, (text) => {
			const span = text === this.sourceAtOpen ? this.span : findAgain(text, this.span, this.originalText);
			if (!span) {
				return text;
			}
			ok = true;
			return applyChange(text, make(text, span));
		});
		if (!ok) {
			new Notice(t("notice.formulaMoved"));
		}
		return ok;
	}

	apply(latex: string, inline: boolean, calc?: string | null): Promise<boolean> {
		if (latex === this.span.latex && inline === this.span.isInline && calc === undefined) {
			return Promise.resolve(true);
		}
		return this.process((text, span) => withCalc(text, replaceMath(text, span, latex, inline), calc));
	}

	calcContext(): { text: string; from: number } {
		return { text: this.sourceAtOpen, from: this.span.from };
	}

	remove(): Promise<boolean> {
		return this.process((text, span) => deleteMath(text, span));
	}
}

export function fileFromPath(app: App, path: string): TFile | null {
	const file = app.vault.getAbstractFileByPath(path);
	return file instanceof TFile ? file : null;
}
