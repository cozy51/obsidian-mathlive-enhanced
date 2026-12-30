// Clicks on formulas that open the editor window:
//  - Live Preview with Obsidian's drawing ("rendered" mode): a click or double-click on a formula;
//  - source mode (and Live Preview's raw LaTeX): Ctrl/Cmd+click inside $…$;
//  - the reading view: a double-click (by default) on a formula, which edits the note file.
// One listener per window, on the capture phase, so no per-formula listeners are left behind.

import { EditorView } from "@codemirror/view";
import { type App, type MarkdownPostProcessorContext, MarkdownView, Notice, Platform, TFile } from "obsidian";
import { t } from "../i18n";
import { collectMathSpans, findMathAt, type MathSpan } from "../latex/math-ranges";
import type { ClickTrigger, PluginSettings } from "../settings";
import { isQuotedBlock } from "./edit-target";

export interface ClickHooks {
	app: App;
	getSettings: () => PluginSettings;
	isActive: () => boolean;
	// Opens the editor window on a formula in an open note.
	editInEditor: (view: MarkdownView, span: MathSpan) => void;
	// Opens the editor window on a formula in a note file (reading view).
	editInFile: (file: TFile, source: string, span: MathSpan) => void;
}

function matches(trigger: ClickTrigger, event: MouseEvent): boolean {
	const mod = Platform.isMacOS ? event.metaKey : event.ctrlKey;
	switch (trigger) {
		case "click":
			return event.type === "click" && event.detail === 1 && !mod && !event.shiftKey && !event.altKey;
		case "dblclick":
			return event.type === "dblclick";
		case "mod-click":
			return event.type === "click" && mod;
		default:
			return false;
	}
}

// Reading view sections that have formulas, with what Obsidian knows about where they came from.
const sections = new WeakMap<HTMLElement, MarkdownPostProcessorContext>();

export function readingViewPostProcessor(el: HTMLElement, ctx: MarkdownPostProcessorContext) {
	if (el.querySelector(".math") || el.hasClass("math")) {
		sections.set(el, ctx);
	}
}

function markdownViewFor(app: App, el: Element): MarkdownView | null {
	let found: MarkdownView | null = null;
	app.workspace.iterateAllLeaves((leaf) => {
		if (!found && leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(el)) {
			found = leaf.view;
		}
	});
	return found;
}

export class FormulaClickHandler {
	constructor(private readonly hooks: ClickHooks) {}

	// Registered with registerDomEvent for each window's document.
	handle = (event: MouseEvent) => {
		if (!this.hooks.isActive() || event.button !== 0) {
			return;
		}
		const target = event.target as HTMLElement | null;
		if (!target?.closest || target.closest(".mle-calc-block, .mle-sim-block")) {
			return;
		}
		const settings = this.hooks.getSettings();
		const reading = target.closest(".markdown-reading-view, .markdown-preview-view:not(.markdown-rendered.cm-embed-block)");
		const math = target.closest<HTMLElement>(".math");
		if (reading && math && !target.closest(".cm-editor")) {
			if (matches(settings.readingModeClick, event)) {
				this.stop(event);
				this.fromReadingView(math);
			}
			return;
		}
		const editor = target.closest<HTMLElement>(".cm-editor");
		if (!editor) {
			return;
		}
		// Formulas drawn by Obsidian in Live Preview.
		if (math && settings.livePreviewMode === "rendered" && !target.closest(".mle-widget")) {
			if (matches(settings.livePreviewClick, event)) {
				this.stop(event);
				this.fromEditor(math, event, true);
			}
			return;
		}
		// LaTeX typed in the note.
		if (target.closest(".cm-content") && matches(settings.sourceModeClick, event)) {
			const opened = this.fromEditor(target, event, false);
			if (opened) {
				this.stop(event);
			}
		}
	};

	private stop(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
	}

	private fromEditor(el: HTMLElement, event: MouseEvent, rendered: boolean): boolean {
		const cm = EditorView.findFromDOM(el);
		const view = markdownViewFor(this.hooks.app, el);
		if (!cm || !view) {
			return false;
		}
		let position: number | null;
		if (rendered) {
			try {
				position = cm.posAtDOM(el);
			} catch {
				position = cm.posAtCoords({ x: event.clientX, y: event.clientY });
			}
		} else {
			position = cm.posAtCoords({ x: event.clientX, y: event.clientY });
		}
		if (position === null) {
			return false;
		}
		const text = cm.state.doc.toString();
		const span = findMathAt(text, position) ?? (rendered ? findMathAt(text, position + 1) : null);
		if (!span) {
			return false;
		}
		this.hooks.editInEditor(view, span);
		return true;
	}

	private fromReadingView(math: HTMLElement) {
		let section: HTMLElement | null = math;
		let ctx: MarkdownPostProcessorContext | undefined;
		while (section && !(ctx = sections.get(section))) {
			section = section.parentElement;
		}
		const view = markdownViewFor(this.hooks.app, math);
		const file = view?.file;
		const info = section && ctx ? ctx.getSectionInfo(section) : null;
		if (!section || !info || !(file instanceof TFile)) {
			new Notice(t("notice.readingViewUnknown"));
			return;
		}
		// The section's text, by its lines in the note as it was drawn.
		const lines = info.text.split("\n");
		const start = lines.slice(0, info.lineStart).reduce((sum, line) => sum + line.length + 1, 0);
		const sectionText = lines.slice(info.lineStart, info.lineEnd + 1).join("\n");
		const spans = collectMathSpans(sectionText);
		const drawn = Array.from(section.querySelectorAll<HTMLElement>(".math")).filter((el) => !el.parentElement?.closest(".math"));
		const index = drawn.indexOf(math.closest(".math") as HTMLElement);
		// Only when every drawn formula matches one in the text can this one be told apart from
		// others with the same LaTeX.
		if (index < 0 || spans.length !== drawn.length) {
			new Notice(t("notice.readingViewAmbiguous"));
			return;
		}
		const local = spans[index];
		if (isQuotedBlock(local)) {
			new Notice(t("notice.quotedBlock"));
			return;
		}
		const span: MathSpan = { ...local, from: local.from + start, to: local.to + start, innerFrom: local.innerFrom + start, innerTo: local.innerTo + start };
		this.hooks.editInFile(file, info.text, span);
	}
}

export function spanAtCursor(text: string, from: number, to: number): MathSpan | null {
	if (from === to) {
		return findMathAt(text, from);
	}
	return collectMathSpans(text).find((span) => (from <= span.from && to >= span.to) || (from >= span.from && to <= span.to)) ?? null;
}
