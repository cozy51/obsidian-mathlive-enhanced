// Simulation blocks in notes: each ```simulation block becomes a working simulation, in Live
// Preview, the reading view and embedded notes. Every block is its own simulation, and nothing a
// reader does (sliders, animation, folding) changes the note: only "save the current values as the
// starting values" and the editor window write to it.

import { type App, type Editor, type MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, Menu, Notice, TFile } from "obsidian";
import { t } from "../i18n";
import type { NumberFormat } from "../calc/format";
import { applyBlockChange, findSimulationBlocks, locateBlock, replaceContent, sameContent } from "../simulation/blocks";
import { withDefaults } from "../simulation/yaml";
import { copyText } from "./common";
import { SimulationView, type SimViewState } from "./sim-view";

export interface SimulationPlace {
	path: string;
	source: string;
	// Which of the note's simulations, for two with the same definition.
	ordinal: number;
}

export interface SimulationHost {
	app: App;
	numberFormat(): NumberFormat;
	editSimulation(place: SimulationPlace): void;
	registerSimulationTemplate(source: string): void;
}

// Values kept for blocks that Obsidian draws again, such as when scrolling a long note.
const STATE_LIMIT = 100;

export class SimulationBlocks {
	private readonly children = new Set<SimulationBlockChild>();
	private readonly states = new Map<string, SimViewState>();

	constructor(readonly host: SimulationHost) {}

	// For registerMarkdownCodeBlockProcessor.
	process = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const definition = source.replace(/\n$/, "");
		let ordinal = 0;
		const info = ctx.getSectionInfo(el);
		if (info) {
			const start = info.text.split("\n").slice(0, info.lineStart).reduce((sum, line) => sum + line.length + 1, 0);
			// The first block with this definition from the section's start on (a callout has several lines).
			const index = findSimulationBlocks(info.text).findIndex((block) => block.to >= start && sameContent(block.content, definition));
			ordinal = Math.max(0, index);
		}
		ctx.addChild(new SimulationBlockChild(el, this, { path: ctx.sourcePath, source: definition, ordinal }));
	};

	add(child: SimulationBlockChild) {
		this.children.add(child);
	}

	remove(child: SimulationBlockChild) {
		this.children.delete(child);
	}

	private stateKey({ path, source, ordinal }: SimulationPlace): string {
		return `${path}\n${ordinal}\n${source}`;
	}

	remember(place: SimulationPlace, state: SimViewState) {
		const key = this.stateKey(place);
		this.states.delete(key);
		this.states.set(key, state);
		if (this.states.size > STATE_LIMIT) {
			this.states.delete(this.states.keys().next().value as string);
		}
	}

	recall(place: SimulationPlace): SimViewState | undefined {
		return this.states.get(this.stateKey(place));
	}

	// A note opened again later starts from its own starting values.
	forgetClosedNotes() {
		if (this.states.size === 0) {
			return;
		}
		const open = new Set([...this.children].map((child) => child.place.path));
		this.host.app.workspace.iterateAllLeaves((leaf) => {
			const path = (leaf.view.getState() as { file?: unknown }).file;
			if (typeof path === "string") {
				open.add(path);
			}
		});
		for (const key of this.states.keys()) {
			if (!open.has(key.slice(0, key.indexOf("\n")))) {
				this.states.delete(key);
			}
		}
	}

	// Draws every simulation again (language or number settings changed), with its current values.
	refreshAll() {
		for (const child of this.children) {
			child.refresh();
		}
	}

	// The plugin is turned off: ends every simulation and leaves its definition as text.
	clear() {
		for (const child of [...this.children]) {
			child.end();
		}
		this.children.clear();
		this.states.clear();
	}

	private editorFor(path: string): Editor | null {
		let found: MarkdownView | null = null;
		this.host.app.workspace.iterateAllLeaves((leaf) => {
			if (!found && leaf.view instanceof MarkdownView && leaf.view.file?.path === path && leaf.view.getMode() === "source") {
				found = leaf.view;
			}
		});
		return (found as MarkdownView | null)?.editor ?? null;
	}

	// Replaces a block's definition, in the open editor (one undo step) or in the file. False when the
	// note no longer has the block as it was.
	async write({ path, source, ordinal }: SimulationPlace, content: string): Promise<boolean> {
		const change = (text: string) => {
			const block = locateBlock(findSimulationBlocks(text), source, ordinal);
			return block ? replaceContent(block, content) : null;
		};
		const editor = this.editorFor(path);
		if (editor) {
			const found = change(editor.getValue());
			if (found) {
				editor.replaceRange(found.insert, editor.offsetToPos(found.from), editor.offsetToPos(found.to), "mathlive-enhanced");
			}
			return found !== null;
		}
		const file = this.host.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			return false;
		}
		let written = false;
		await this.host.app.vault.process(file, (text) => {
			const found = change(text);
			written = found !== null;
			return found ? applyBlockChange(text, found) : text;
		});
		return written;
	}
}

class SimulationBlockChild extends MarkdownRenderChild {
	private view: SimulationView | null = null;

	constructor(
		containerEl: HTMLElement,
		private readonly blocks: SimulationBlocks,
		readonly place: SimulationPlace
	) {
		super(containerEl);
	}

	onload() {
		this.blocks.add(this);
		const el = this.containerEl;
		el.addClass("mle-sim-block");
		// Clicks and swipes stay in the simulation: they would move the cursor into the block's source in
		// Live Preview, or open a sidebar on phones.
		for (const type of ["mousedown", "click", "dblclick"] as const) {
			this.registerDomEvent(el, type, (event) => event.stopPropagation());
		}
		for (const type of ["touchstart", "touchmove"] as const) {
			this.registerDomEvent(
				el,
				type,
				(event) => {
					if ((event.target as HTMLElement).closest?.(".mle-sim-slider, .mle-sim-svg.is-zoomed")) {
						event.stopPropagation();
					}
				},
				{ passive: true }
			);
		}
		this.registerDomEvent(el, "keydown", (event) => {
			if (!event.ctrlKey && !event.metaKey && !event.altKey) {
				event.stopPropagation();
			}
		});
		this.view = new SimulationView(el, {
			format: () => this.blocks.host.numberFormat(),
			onEdit: () => this.blocks.host.editSimulation(this.place),
			onMenu: (anchor, event) => this.menu(anchor, event),
		});
		this.view.load(this.place.source, this.blocks.recall(this.place));
	}

	onunload() {
		if (this.view) {
			this.blocks.remember(this.place, this.view.state());
			this.view.destroy();
			this.view = null;
		}
		this.blocks.remove(this);
	}

	refresh() {
		this.view?.load(this.place.source, this.view.state());
	}

	end() {
		this.view?.destroy();
		this.view = null;
		this.containerEl.removeClass("mle-sim-block");
		this.containerEl.createEl("pre").createEl("code", { text: this.place.source });
	}

	private menu(anchor: HTMLElement, event: MouseEvent) {
		const { view } = this;
		if (!view) {
			return;
		}
		const menu = new Menu();
		const add = (title: string, icon: string, run: () => void, enabled = true) =>
			menu.addItem((item) => item.setTitle(title).setIcon(icon).setDisabled(!enabled).onClick(run));
		add(t("sim.edit"), "pencil", () => this.blocks.host.editSimulation(this.place));
		add(t("sim.menu.saveDefaults"), "save", () => void this.saveDefaults(), view.canSaveDefaults);
		menu.addSeparator();
		add(t("sim.menu.png"), "image", () => void this.exportFile("png"), view.hasGraph);
		add(t("sim.menu.svg"), "file-image", () => void this.exportFile("svg"), view.hasGraph);
		add(t("sim.menu.csv"), "table", () => void this.exportFile("csv"), view.hasGraph);
		menu.addSeparator();
		add(t("sim.menu.copyYaml"), "clipboard-copy", () => void copyText("```simulation\n" + this.place.source + "\n```", t("sim.menu.copied")));
		add(t("sim.menu.template"), "layout-template", () => this.blocks.host.registerSimulationTemplate(this.place.source));
		if (event.detail > 0) {
			menu.showAtMouseEvent(event);
		} else {
			const rect = anchor.getBoundingClientRect();
			menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.doc);
		}
	}

	private async saveDefaults() {
		const values = this.view?.state().values;
		const next = values ? withDefaults(this.place.source, values) : null;
		const ok = next !== null && (await this.blocks.write(this.place, next));
		new Notice(ok ? t("sim.savedDefaults") : t("sim.blockMoved"));
	}

	private async exportFile(kind: "png" | "svg" | "csv") {
		const { view } = this;
		const { app } = this.blocks.host;
		if (!view) {
			return;
		}
		try {
			const data = kind === "png" ? await view.exportPng() : kind === "svg" ? view.exportSvg() : view.exportCsv();
			if (data === null) {
				new Notice(t("sim.exportFailed"));
				return;
			}
			const name = (view.title || t("sim.untitled")).replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "simulation";
			const path = await app.fileManager.getAvailablePathForAttachment(`${name}.${kind}`, this.place.path);
			if (typeof data === "string") {
				await app.vault.create(path, data);
			} else {
				await app.vault.createBinary(path, data);
			}
			new Notice(t("sim.exported", { path }));
		} catch (error) {
			console.error("MathLive Enhanced: export failed", error);
			new Notice(t("sim.exportFailed"));
		}
	}
}
