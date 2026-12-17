// Calculation blocks in notes: each ```mle-calc block is drawn as its formula's variables and results,
// in the reading view and in Live Preview. All blocks of a note are calculated together (results
// of one formula are used by the formulas below), and every block of a note is drawn again when the
// note changes, so changing a value updates every result that depends on it.

import { type App, type MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, setIcon, setTooltip, TFile } from "obsidian";
import { t } from "../i18n";
import { type CalcDisplay, parseCalcBlock, serializeCalcBlock } from "./calc-block";
import type { NumberFormat } from "./format";
import { type CalcBlockRange, evaluateNoteText, findCalcBlocks, type VariableHint } from "./note-model";
import { CalcPanel } from "../ui/calc-panel";
import { segmented } from "../ui/common";
import type { FormulaTemplate } from "../templates/store";
import type { PluginSettings } from "../settings";

export interface CalcRendererHost {
	app: App;
	settings: PluginSettings;
	numberFormat(): NumberFormat;
	calcTemplate(latex: string, id?: string): FormulaTemplate | undefined;
	calcHints(latex: string, id?: string): Map<string, VariableHint> | null;
	// Opens the editor window on the formula a calculation block belongs to.
	editCalcFormula(path: string, block: CalcBlockRange): void;
}

// The block with this content nearest to the expected place, or the one at that place.
function locate(blocks: CalcBlockRange[], content: string, ordinal: number): { block: CalcBlockRange; ordinal: number } | null {
	if (blocks[ordinal]?.content === content) {
		return { block: blocks[ordinal], ordinal };
	}
	let best = -1;
	blocks.forEach((block, index) => {
		if (block.content === content && (best < 0 || Math.abs(index - ordinal) < Math.abs(best - ordinal))) {
			best = index;
		}
	});
	if (best >= 0) {
		return { block: blocks[best], ordinal: best };
	}
	return blocks[ordinal] ? { block: blocks[ordinal], ordinal } : null;
}

export class CalcBlockRenderer {
	private readonly children = new Set<CalcBlockChild>();
	private readonly timers = new Map<string, number>();

	constructor(private readonly host: CalcRendererHost) {}

	// For registerMarkdownCodeBlockProcessor.
	process = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const child = new CalcBlockChild(el, this, ctx.sourcePath, source.replace(/\n$/, ""));
		const info = ctx.getSectionInfo(el);
		if (info) {
			const lines = info.text.split("\n");
			const offset = lines.slice(0, info.lineStart).reduce((sum, line) => sum + line.length + 1, 0);
			const blocks = findCalcBlocks(info.text);
			const index = blocks.findIndex((block) => block.from >= offset && block.from <= offset + (lines[info.lineStart]?.length ?? 0));
			child.ordinal = index >= 0 ? index : 0;
			child.initialText = info.text;
		}
		ctx.addChild(child);
	};

	register(child: CalcBlockChild) {
		this.children.add(child);
	}

	unregister(child: CalcBlockChild) {
		this.children.delete(child);
	}

	// Draws a note's blocks again a moment after it changes.
	schedule(path: string | undefined) {
		if (!path || ![...this.children].some((child) => child.path === path)) {
			return;
		}
		const pending = this.timers.get(path);
		if (pending !== undefined) {
			window.clearTimeout(pending);
		}
		this.timers.set(
			path,
			window.setTimeout(() => {
				this.timers.delete(path);
				void this.refresh(path);
			}, 250)
		);
	}

	async refresh(path: string) {
		const text = await this.noteText(path);
		if (text === null) {
			return;
		}
		for (const child of this.children) {
			if (child.path === path) {
				child.render(text);
			}
		}
	}

	refreshAll() {
		const paths = new Set([...this.children].map((child) => child.path));
		for (const path of paths) {
			void this.refresh(path);
		}
	}

	clear() {
		for (const timer of this.timers.values()) {
			window.clearTimeout(timer);
		}
		this.timers.clear();
	}

	// The note as it is now: from an open editor (which may not be saved yet), or from the file.
	async noteText(path: string): Promise<string | null> {
		const editor = this.editorFor(path);
		if (editor) {
			return editor.getValue();
		}
		const file = this.host.app.vault.getAbstractFileByPath(path);
		return file instanceof TFile ? this.host.app.vault.cachedRead(file) : null;
	}

	private editorFor(path: string) {
		let found: MarkdownView | null = null;
		this.host.app.workspace.iterateAllLeaves((leaf) => {
			if (!found && leaf.view instanceof MarkdownView && leaf.view.file?.path === path && leaf.view.getMode() === "source") {
				found = leaf.view;
			}
		});
		return (found as MarkdownView | null)?.editor ?? null;
	}

	// Replaces a block's lines, in the open editor (one undo step) or in the file.
	async writeBlock(path: string, expected: string, ordinal: number, content: string): Promise<boolean> {
		const replace = (text: string): string | null => {
			const found = locate(findCalcBlocks(text), expected, ordinal);
			if (!found || found.block.content !== expected) {
				return null;
			}
			const { block } = found;
			const body = content ? `${content}\n` : "";
			const end = block.contentTo === block.contentFrom ? block.contentFrom : block.contentTo + 1;
			return text.slice(0, block.contentFrom) + body + text.slice(end);
		};
		const editor = this.editorFor(path);
		if (editor) {
			const before = editor.getValue();
			const after = replace(before);
			if (after === null) {
				return false;
			}
			const found = locate(findCalcBlocks(before), expected, ordinal) as { block: CalcBlockRange };
			const end = found.block.contentTo === found.block.contentFrom ? found.block.contentFrom : found.block.contentTo + 1;
			editor.replaceRange(content ? `${content}\n` : "", editor.offsetToPos(found.block.contentFrom), editor.offsetToPos(end));
			return true;
		}
		const file = this.host.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			return false;
		}
		let ok = false;
		await this.host.app.vault.process(file, (text) => {
			const after = replace(text);
			ok = after !== null;
			return after ?? text;
		});
		return ok;
	}

	get settings(): PluginSettings {
		return this.host.settings;
	}

	get rendererHost(): CalcRendererHost {
		return this.host;
	}
}

class CalcBlockChild extends MarkdownRenderChild {
	ordinal = 0;
	initialText: string | null = null;
	private panel: CalcPanel | null = null;
	private toolbar: HTMLElement | null = null;
	private displaySwitch: { set(value: CalcDisplay): void } | null = null;
	private block: CalcBlockRange | null = null;

	constructor(
		containerEl: HTMLElement,
		private readonly renderer: CalcBlockRenderer,
		readonly path: string,
		private source: string
	) {
		super(containerEl);
	}

	onload() {
		this.renderer.register(this);
		const el = this.containerEl;
		el.addClass("mle-calc-block");
		// Clicks on the panel's fields stay in the panel (in Live Preview they would otherwise
		// open the block's source).
		this.registerDomEvent(el, "mousedown", (event) => {
			if ((event.target as HTMLElement).closest("input, button, select, summary, .mle-calc-toolbar")) {
				event.stopPropagation();
			}
		});
		this.registerDomEvent(el, "click", (event) => {
			if ((event.target as HTMLElement).closest("input, button, select, summary, .mle-calc-toolbar")) {
				event.stopPropagation();
			}
		});
		this.buildToolbar();
		this.panel = new CalcPanel(el, {
			editable: true,
			live: false,
			onChange: (name, field, value) => void this.change(name, field, value),
			format: () => this.renderer.rendererHost.numberFormat(),
		});
		if (this.initialText !== null) {
			this.render(this.initialText);
			this.initialText = null;
		} else {
			void this.renderer.noteText(this.path).then((text) => {
				if (text !== null) {
					this.render(text);
				}
			});
		}
	}

	onunload() {
		this.renderer.unregister(this);
	}

	private data() {
		return parseCalcBlock(this.source);
	}

	private display(): CalcDisplay {
		return this.data().display ?? this.renderer.settings.calcDisplay;
	}

	private buildToolbar() {
		const bar = this.containerEl.createDiv({ cls: "mle-calc-toolbar" });
		bar.createSpan({ cls: "mle-calc-toolbar-title", text: t("calc.title") });
		this.displaySwitch = segmented<CalcDisplay>(
			bar,
			[
				{ value: "formula", label: t("calc.display.formula") },
				{ value: "result", label: t("calc.display.result") },
				{ value: "full", label: t("calc.display.full") },
			],
			this.display(),
			(value) => void this.setDisplay(value),
			"mle-calc-display-switch"
		);
		const edit = bar.createEl("button", { cls: "clickable-icon mle-calc-edit", attr: { type: "button", "aria-label": t("calc.edit") } });
		setIcon(edit, "pencil");
		setTooltip(edit, t("calc.edit"));
		edit.addEventListener("click", () => {
			if (this.block) {
				this.renderer.rendererHost.editCalcFormula(this.path, this.block);
			}
		});
		this.toolbar = bar;
	}

	render(text: string) {
		const panel = this.panel;
		if (!panel) {
			return;
		}
		const blocks = findCalcBlocks(text);
		const found = locate(blocks, this.source, this.ordinal);
		if (found) {
			this.ordinal = found.ordinal;
			this.block = found.block;
			this.source = found.block.content;
		}
		const display = this.display();
		this.displaySwitch?.set(display);
		this.containerEl.dataset.display = display;
		const host = this.renderer.rendererHost;
		const { units, results } = evaluateNoteText(text, { hints: (latex, id) => host.calcHints(latex, id) });
		const index = found ? units.findIndex((unit) => unit.block.from === found.block.from) : -1;
		if (index < 0) {
			panel.update({ result: null, display: "full", message: t("calc.noFormula") });
			return;
		}
		const unit = units[index];
		const data = this.data();
		panel.update({ result: results[index], display, template: host.calcTemplate(unit.math.latex, data.template) });
	}

	private async change(name: string, field: "value" | "unit" | "description", value: string) {
		const data = this.data();
		let variable = data.variables.find((each) => each.name === name);
		if (!variable) {
			variable = { name, value: "", unit: "", description: "" };
			data.variables.push(variable);
		}
		variable[field] = value.trim();
		await this.write(serializeCalcBlock(data));
	}

	private async setDisplay(display: CalcDisplay) {
		const data = this.data();
		data.display = display === this.renderer.settings.calcDisplay ? undefined : display;
		this.containerEl.dataset.display = display;
		await this.write(serializeCalcBlock(data));
	}

	private async write(content: string) {
		if (content === this.source) {
			return;
		}
		const old = this.source;
		if (await this.renderer.writeBlock(this.path, old, this.ordinal, content)) {
			this.source = content;
			void this.renderer.refresh(this.path);
		}
	}
}
