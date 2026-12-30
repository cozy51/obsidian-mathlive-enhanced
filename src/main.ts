// MathLive Enhanced: a visual formula editor for Obsidian, with a Japanese interface, templates and
// favorites, that works fully offline. A fork of the MathLive plugin by Dan Zilberman
// (https://github.com/danzilberdan/obsidian-mathlive, MIT): its in-place formula editors, MathLive
// setup and LaTeX handling are kept; its account, cloud scanning and AI features are removed.

import {
	type Editor,
	MarkdownView,
	Menu,
	type MenuItem,
	Notice,
	Plugin,
	type WorkspaceWindow,
	getLanguage as obsidianGetLanguage,
} from "obsidian";
import type { EditorView as CMEditorView } from "@codemirror/view";
import { createInlineMathEditorExtension } from "./editor/live-preview-widgets";
import {
	LATEX_SUITE_ID,
	QUICK_LATEX_ID,
	isPluginEnabled,
	setActiveShorthands,
	shorthandSourceExtension,
} from "./editor/shorthands";
import { FormulaClickHandler, readingViewPostProcessor, spanAtCursor } from "./editor/click-handlers";
import { EditorTarget, type EditTarget, FileTarget, fileFromPath, isQuotedBlock } from "./editor/edit-target";
import { FavoriteStore } from "./favorites/store";
import type { PluginHost } from "./host";
import { getLanguage, resolveLanguage, setLanguage, t } from "./i18n";
import { collectMathSpans, findMathAt, type MathSpan } from "./latex/math-ranges";
import { applyChange, convertMath, deleteMath, duplicateMath, insertNewMath, type TextChange } from "./latex/note-ops";
import { applyKeyboardLayouts, applyMathliveLanguage, resetKeyboardLayouts } from "./mathlive/l10n";
import {
	ensureMathfieldElementRegistered,
	fitVirtualKeyboardSpace,
	isMathliveLoaded,
	registerMathliveFonts,
	releaseVirtualKeyboardFrom,
	showMenuBelow,
	stopWatchingKeyboardTaps,
	styleVirtualKeyboardInPopout,
} from "./mathlive/shared";
import { recognizeClipboardImage } from "./recognition/local";
import {
	DEFAULT_SETTINGS,
	normalizeSettings,
	ORIGINAL_PLUGIN_ID,
	type PluginSettings,
	settingsFromOriginal,
} from "./settings";
import { TemplateStore } from "./templates/store";
import { clearPreviewCache, copyText } from "./ui/common";
import { MathEditorModal } from "./ui/editor-modal";
import { FavoriteFormModal, FavoritesModal } from "./ui/favorites-modal";
import { HelpModal } from "./ui/help-modal";
import { MathLiveEnhancedSettingTab } from "./ui/settings-tab";
import { TemplatesModal } from "./ui/templates-modal";
import { CALC_BLOCK_LANGUAGE } from "./calc/calc-block";
import type { NumberFormat } from "./calc/format";
import type { CalcBlockRange, VariableHint } from "./calc/note-model";
import { formulaBefore } from "./calc/note-model";
import { withCalc } from "./calc/note-ops";
import { CalcBlockRenderer } from "./calc/note-renderer";
import { findTemplate, templateHints } from "./calc/template-hints";
import type { FormulaTemplate } from "./templates/store";
import { findSimulationBlocks, insertBlock } from "./simulation/blocks";
import { SIMULATION_LANGUAGE } from "./simulation/config";
import { SimulationTemplateStore, starterSimulation } from "./simulation/templates";
import { SimulationBlocks, type SimulationPlace } from "./ui/sim-block";
import { SimulationEditorModal, type SimulationEditorOptions } from "./ui/sim-editor-modal";
import { SimulationTemplatesModal } from "./ui/sim-templates-modal";

const BODY_CLASSES = ["mle-widgets-inline", "mle-widgets-block", "mle-editing-inline", "mle-editing-block"];

export default class MathLiveEnhancedPlugin extends Plugin implements PluginHost {
	settings: PluginSettings = normalizeSettings(null);
	favorites!: FavoriteStore;
	templates!: TemplateStore;
	simulationTemplates!: SimulationTemplateStore;
	private ribbonEl: HTMLElement | null = null;
	private lastNoteView: MarkdownView | null = null;
	// Switched from a note's ⋯ menu, not saved: notes show raw LaTeX instead of editors.
	private showRawLatex = false;
	private simulationLook = "";
	private clickHandler!: FormulaClickHandler;
	private calcRenderer!: CalcBlockRenderer;
	private simulations!: SimulationBlocks;

	async onload() {
		await this.loadSettings();
		this.favorites = new FavoriteStore(
			() => this.settings.favorites,
			(list) => (this.settings.favorites = list),
			() => this.saveSettings()
		);
		this.templates = new TemplateStore(
			() => this.settings.userTemplates,
			(list) => (this.settings.userTemplates = list),
			() => this.settings.hiddenBuiltinTemplates,
			(ids) => (this.settings.hiddenBuiltinTemplates = ids),
			() => this.settings.showBuiltinTemplates,
			() => this.saveSettings()
		);
		this.simulationTemplates = new SimulationTemplateStore(
			() => this.settings.userSimulations,
			(list) => (this.settings.userSimulations = list),
			() => this.saveSettings()
		);
		setLanguage(resolveLanguage(this.settings.language, this.obsidianLanguage()));
		this.applyShorthands();

		this.registerCommands();
		this.registerMenus();
		this.updateRibbon();

		this.registerEditorExtension(
			createInlineMathEditorExtension({
				getSettings: () => this.settings,
				isActive: () => isMathliveLoaded() && !this.showRawLatex && !this.conflictBlocks(),
				openEditorWindow: (view, position) => this.openEditorAtPosition(view, position),
				showFormulaMenu: (view, position, anchor) => this.showWidgetMenu(view, position, anchor),
			})
		);
		this.registerEditorExtension(shorthandSourceExtension());
		this.registerMarkdownPostProcessor(readingViewPostProcessor);

		// Calculations: ```mle-calc blocks under formulas, calculated again whenever the note changes.
		this.calcRenderer = new CalcBlockRenderer(this);
		this.registerMarkdownCodeBlockProcessor(CALC_BLOCK_LANGUAGE, this.calcRenderer.process);
		this.registerEvent(this.app.workspace.on("editor-change", (_editor, info) => this.calcRenderer.schedule(info.file?.path)));
		this.registerEvent(this.app.vault.on("modify", (file) => this.calcRenderer.schedule(file.path)));

		// Simulations: ```simulation blocks, each on its own.
		this.simulations = new SimulationBlocks(this);
		this.registerMarkdownCodeBlockProcessor(SIMULATION_LANGUAGE, this.simulations.process);
		this.registerEvent(this.app.workspace.on("layout-change", () => this.simulations.forgetClosedNotes()));

		this.clickHandler = new FormulaClickHandler({
			app: this.app,
			getSettings: () => this.settings,
			isActive: () => !this.conflictBlocks(),
			editInEditor: (view, span) => this.editSpan(view.editor, span),
			editInFile: (file, source, span) => this.openEditor(new FileTarget(this.app, file, source, span)),
		});
		this.listenForClicks(activeDocument);

		this.addSettingTab(new MathLiveEnhancedSettingTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				if (leaf?.view instanceof MarkdownView) {
					this.lastNoteView = leaf.view;
				}
			})
		);
		this.registerEvent(
			this.app.workspace.on("window-open", (workspaceWindow: WorkspaceWindow) => {
				registerMathliveFonts(workspaceWindow.doc);
				this.listenForClicks(workspaceWindow.doc);
				this.updateBodyClasses();
			})
		);
		this.registerEvent(
			this.app.workspace.on("window-close", (workspaceWindow: WorkspaceWindow) => {
				if (isMathliveLoaded()) {
					releaseVirtualKeyboardFrom(workspaceWindow.doc, this.app.workspace.containerEl.doc.body);
				}
			})
		);

		// MathLive loads once the workspace is ready, so Obsidian's start isn't held up by it.
		this.app.workspace.onLayoutReady(() => void this.loadMathlive());
	}

	private async loadMathlive() {
		try {
			await ensureMathfieldElementRegistered();
		} catch (error) {
			console.error("MathLive Enhanced: MathLive couldn't load", error);
			new Notice(t("notice.mathliveLoadFailed"));
			return;
		}
		const keyboard = window.mathVirtualKeyboard;
		keyboard.addEventListener("virtual-keyboard-toggle", styleVirtualKeyboardInPopout);
		keyboard.addEventListener("virtual-keyboard-toggle", fitVirtualKeyboardSpace);
		keyboard.addEventListener("geometrychange", fitVirtualKeyboardSpace);
		this.register(() => {
			keyboard.removeEventListener("virtual-keyboard-toggle", styleVirtualKeyboardInPopout);
			keyboard.removeEventListener("virtual-keyboard-toggle", fitVirtualKeyboardSpace);
			keyboard.removeEventListener("geometrychange", fitVirtualKeyboardSpace);
		});
		this.applyLanguage();
		this.lastNoteView = this.app.workspace.getActiveViewOfType(MarkdownView);
		this.warnAboutConflict();
		this.refreshEditors();
	}

	onunload() {
		this.calcRenderer?.clear();
		this.simulations?.clear();
		stopWatchingKeyboardTaps();
		resetKeyboardLayouts();
		clearPreviewCache();
		for (const doc of this.openDocuments()) {
			doc.body.removeClasses(BODY_CLASSES);
			doc.body.style.removeProperty("--mle-widget-scale");
		}
		this.app.workspace.updateOptions();
	}

	// ---------------------------------------------------------------- settings

	private obsidianLanguage(): string {
		return obsidianGetLanguage();
	}

	async loadSettings() {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.applyShorthands();
		this.refreshEditors();
		this.calcRenderer?.refreshAll();
		this.refreshSimulations();
	}

	async resetSettings() {
		// Favorites and the user's templates are kept: only settings go back to their defaults.
		const keep = {
			favorites: this.settings.favorites,
			userTemplates: this.settings.userTemplates,
			hiddenBuiltinTemplates: this.settings.hiddenBuiltinTemplates,
			userSimulations: this.settings.userSimulations,
		};
		this.settings = { ...normalizeSettings(DEFAULT_SETTINGS), ...keep };
		await this.saveSettings();
		this.applyLanguage();
		this.updateRibbon();
		new Notice(t("settings.resetAllDone"));
	}

	applyLanguage() {
		const language = resolveLanguage(this.settings.language, this.obsidianLanguage());
		setLanguage(language);
		if (isMathliveLoaded()) {
			const ctor = customElements.get("math-field") as unknown as typeof import("mathlive").MathfieldElement | undefined;
			if (ctor) {
				applyMathliveLanguage(ctor, language);
			}
			applyKeyboardLayouts(language, this.settings.useJapaneseKeyboardLayouts);
		}
		this.updateRibbon();
		this.app.workspace.updateOptions();
		this.calcRenderer?.refreshAll();
		this.refreshSimulations();
	}

	// Simulations show words and numbers; other settings leave them alone, so a running animation
	// isn't stopped by an unrelated save.
	private refreshSimulations() {
		const look = JSON.stringify([getLanguage(), this.numberFormat()]);
		if (this.simulationLook !== look) {
			this.simulationLook = look;
			this.simulations?.refreshAll();
		}
	}

	applyAppearance() {
		for (const doc of this.openDocuments()) {
			doc.body.style.setProperty("--mle-widget-scale", `${this.settings.widgetFontScale / 100}`);
		}
	}

	private applyShorthands() {
		setActiveShorthands({
			preset: this.settings.shorthandPreset,
			custom: this.settings.shorthands,
			inSourceMode: () => this.shorthandsInSourceMode(),
		});
	}

	private shorthandsInSourceMode(): boolean {
		if (this.conflictBlocks()) {
			return false;
		}
		const mode = this.settings.shorthandsInSource;
		if (mode !== "auto") {
			return mode === "on";
		}
		return !isPluginEnabled(this.app, QUICK_LATEX_ID) && !isPluginEnabled(this.app, LATEX_SUITE_ID);
	}

	// Rebuilds the formula editors in open notes after a settings change.
	refreshEditors() {
		this.updateBodyClasses();
		this.applyAppearance();
		this.app.workspace.updateOptions();
	}

	async importOriginalSettings(): Promise<boolean> {
		const path = `${this.app.vault.configDir}/plugins/${ORIGINAL_PLUGIN_ID}/data.json`;
		try {
			if (!(await this.app.vault.adapter.exists(path))) {
				return false;
			}
			const imported = settingsFromOriginal(JSON.parse(await this.app.vault.adapter.read(path)));
			if (Object.keys(imported).length === 0) {
				return false;
			}
			Object.assign(this.settings, imported);
			await this.saveSettings();
			return true;
		} catch (error) {
			console.warn("MathLive Enhanced: couldn't read the original plugin's settings", error);
			return false;
		}
	}

	// ---------------------------------------------------------------- the original plugin

	originalPluginEnabled(): boolean {
		return isPluginEnabled(this.app, ORIGINAL_PLUGIN_ID);
	}

	// Both plugins would put an editor on every formula, so with the original one on, this one's
	// in-note editors step aside (unless turned off in Advanced). Commands and windows still work.
	private conflictBlocks(): boolean {
		return this.settings.disableWhenOriginalEnabled && this.originalPluginEnabled();
	}

	private warnAboutConflict() {
		if (!this.originalPluginEnabled() || this.settings.conflictNoticeShown) {
			return;
		}
		this.settings.conflictNoticeShown = true;
		void this.saveSettings();
		new Notice(t("notice.conflict"), 15000);
	}

	// ---------------------------------------------------------------- commands and menus

	private registerCommands() {
		this.addCommand({
			id: "insert-math",
			name: t("command.insert"),
			editorCallback: (editor) => this.openForCursor(editor, this.settings.defaultInsertMode),
		});
		this.addCommand({
			id: "insert-inline-math",
			name: t("command.insertInline"),
			editorCallback: (editor) => this.openForCursor(editor, "inline", true),
		});
		this.addCommand({
			id: "insert-block-math",
			name: t("command.insertBlock"),
			editorCallback: (editor) => this.openForCursor(editor, "block", true),
		});
		this.addCommand({
			id: "insert-calc",
			name: t("command.insertCalc"),
			editorCallback: (editor) => this.openCalcForCursor(editor),
		});
		this.addCommand({
			id: "edit-math",
			name: t("command.edit"),
			editorCallback: (editor) => {
				const span = this.spanAt(editor);
				if (!span) {
					new Notice(t("notice.noFormulaAtCursor"));
					return;
				}
				this.editSpan(editor, span);
			},
		});
		this.addCommand({
			id: "open-templates",
			name: t("command.templates"),
			callback: () => this.openTemplates(),
		});
		this.addCommand({
			id: "open-favorites",
			name: t("command.favorites"),
			callback: () => this.openFavorites(),
		});
		this.addCommand({
			id: "add-to-favorites",
			name: t("command.addFavorite"),
			editorCallback: (editor) => {
				const span = this.spanAt(editor);
				const latex = span?.latex.trim() ?? editor.getSelection().trim();
				if (!latex) {
					new Notice(t("notice.noFormulaAtCursor"));
					return;
				}
				this.addFavorite(latex);
			},
		});
		this.addCommand({
			id: "new-simulation",
			name: t("command.simNew"),
			editorCallback: (editor) => this.newSimulation(editor),
		});
		this.addCommand({
			id: "edit-simulation",
			name: t("command.simEdit"),
			callback: () => void this.editSimulationAtCursor(),
		});
		this.addCommand({
			id: "insert-simulation-template",
			name: t("command.simTemplate"),
			callback: () => this.openSimulationTemplates(),
		});
		this.addCommand({
			id: "copy-latex",
			name: t("command.copyLatex"),
			editorCallback: (editor) => {
				const span = this.spanAt(editor);
				if (!span) {
					new Notice(t("notice.noFormulaAtCursor"));
					return;
				}
				void copyText(span.latex.trim());
			},
		});
		this.addCommand({
			id: "toggle-inline-block",
			name: t("command.convert"),
			editorCallback: (editor) => this.withSpan(editor, (span) => this.applyToEditor(editor, convertMath(editor.getValue(), span))),
		});
		this.addCommand({
			id: "duplicate-math",
			name: t("command.duplicate"),
			editorCallback: (editor) => this.withSpan(editor, (span) => this.applyToEditor(editor, duplicateMath(editor.getValue(), span))),
		});
		this.addCommand({
			id: "delete-math",
			name: t("command.delete"),
			editorCallback: (editor) =>
				this.withSpan(editor, (span) => {
					this.applyToEditor(editor, deleteMath(editor.getValue(), span));
					new Notice(t("notice.deleted"));
				}),
		});
		this.addCommand({
			id: "toggle-raw-latex",
			name: t("command.toggleRaw"),
			callback: () => this.toggleRawLatex(),
		});
		this.addCommand({
			id: "open-help",
			name: t("command.help"),
			callback: () => this.openHelp(),
		});
		if (this.settings.enableLocalRecognition) {
			this.addCommand({
				id: "recognize-clipboard",
				name: t("command.recognize"),
				editorCallback: async (editor) => {
					const latex = await this.recognizeClipboardImage();
					if (latex) {
						this.openForCursor(editor, this.settings.defaultInsertMode, true, latex);
					}
				},
			});
		}
	}

	private registerMenus() {
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor) => {
				if (!this.settings.showContextMenu) {
					return;
				}
				const span = this.spanAt(editor);
				if (span) {
					this.addFormulaItems(menu, editor, span, "mathlive-enhanced");
				}
				menu.addItem((item) =>
					item
						.setTitle(t("menu.insert"))
						.setIcon("sigma")
						.setSection("mathlive-enhanced")
						.onClick(() => this.openForCursor(editor, this.settings.defaultInsertMode, true))
				);
				menu.addItem((item) =>
					item
						.setTitle(t("menu.templates"))
						.setIcon("layout-template")
						.setSection("mathlive-enhanced")
						.onClick(() => this.openTemplates(editor))
				);
				menu.addItem((item) =>
					item
						.setTitle(t("menu.favorites"))
						.setIcon("star")
						.setSection("mathlive-enhanced")
						.onClick(() => this.openFavorites(editor))
				);
			})
		);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, _file, source) => {
				if (source !== "more-options") {
					return;
				}
				menu.addItem((item) =>
					item
						.setTitle(this.showRawLatex ? t("menu.showEditors") : t("menu.showRaw"))
						.setIcon(this.showRawLatex ? "sigma" : "code")
						.setSection("view")
						.onClick(() => this.toggleRawLatex())
				);
			})
		);
	}

	// Edit, copy, duplicate, delete, switch inline/block and add to favorites, for one formula.
	private addFormulaItems(menu: Menu, editor: Editor, span: MathSpan, section: string) {
		const add = (title: string, icon: string, run: () => void) =>
			menu.addItem((item: MenuItem) => item.setTitle(title).setIcon(icon).setSection(section).onClick(run));
		add(t("menu.edit"), "pencil", () => this.editSpan(editor, span));
		add(t("menu.calc"), "calculator", () => this.editSpan(editor, span, { calc: true }));
		add(t("menu.copyLatex"), "clipboard-copy", () => void copyText(span.latex.trim()));
		add(t("menu.duplicate"), "copy-plus", () => this.applyToEditor(editor, duplicateMath(editor.getValue(), span)));
		add(span.isInline ? t("menu.toBlock") : t("menu.toInline"), "arrow-left-right", () =>
			this.applyToEditor(editor, convertMath(editor.getValue(), span))
		);
		add(t("menu.addFavorite"), "star", () => this.addFavorite(span.latex.trim()));
		add(t("menu.delete"), "trash-2", () => {
			this.applyToEditor(editor, deleteMath(editor.getValue(), span));
			new Notice(t("notice.deleted"));
		});
	}

	updateRibbon() {
		this.ribbonEl?.remove();
		this.ribbonEl = null;
		if (!this.settings.showRibbonIcon) {
			return;
		}
		this.ribbonEl = this.addRibbonIcon("sigma", t("ribbon.title"), (event) => {
			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle(t("menu.insert"))
					.setIcon("sigma")
					.onClick(() => {
						const editor = this.noteEditor();
						if (editor) {
							this.openForCursor(editor, this.settings.defaultInsertMode, true);
						} else {
							new Notice(t("notice.openNoteFirst"));
						}
					})
			);
			menu.addItem((item) => item.setTitle(t("menu.templates")).setIcon("layout-template").onClick(() => this.openTemplates()));
			menu.addItem((item) => item.setTitle(t("menu.favorites")).setIcon("star").onClick(() => this.openFavorites()));
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t("menu.simNew"))
					.setIcon("chart-spline")
					.onClick(() => {
						const editor = this.noteEditor();
						if (editor) {
							this.newSimulation(editor);
						} else {
							new Notice(t("notice.openNoteFirst"));
						}
					})
			);
			menu.addItem((item) => item.setTitle(t("menu.simTemplates")).setIcon("layout-template").onClick(() => this.openSimulationTemplates()));
			menu.addSeparator();
			menu.addItem((item) => item.setTitle(t("menu.help")).setIcon("circle-help").onClick(() => this.openHelp()));
			menu.showAtMouseEvent(event);
		});
		this.ribbonEl.addClass("mle-ribbon");
	}

	private listenForClicks(doc: Document) {
		this.registerDomEvent(doc, "click", this.clickHandler.handle, { capture: true });
		this.registerDomEvent(doc, "dblclick", this.clickHandler.handle, { capture: true });
	}

	// ---------------------------------------------------------------- opening the editor window

	private noteEditor(): Editor | null {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.lastNoteView;
		return view?.file && view.containerEl.isConnected ? view.editor : null;
	}

	private spanAt(editor: Editor): MathSpan | null {
		const from = editor.posToOffset(editor.getCursor("from"));
		const to = editor.posToOffset(editor.getCursor("to"));
		return spanAtCursor(editor.getValue(), from, to);
	}

	private withSpan(editor: Editor, run: (span: MathSpan) => void) {
		const span = this.spanAt(editor);
		if (!span) {
			new Notice(t("notice.noFormulaAtCursor"));
			return;
		}
		run(span);
	}

	// The formula at the cursor or in the selection, or a new one. A selection that isn't a formula
	// becomes the new formula's LaTeX.
	openForCursor(editor: Editor, mode: PluginSettings["defaultInsertMode"], preferNew = false, initialLatex?: string) {
		const span = initialLatex === undefined ? this.spanAt(editor) : null;
		if (span && !preferNew) {
			this.editSpan(editor, span);
			return;
		}
		if (span && preferNew) {
			// Inside a formula, "insert" edits it rather than nesting $…$ in it.
			this.editSpan(editor, span);
			return;
		}
		const selection = editor.getSelection();
		const from = editor.posToOffset(editor.getCursor("from"));
		if (selection && initialLatex === undefined) {
			this.openEditor(new SelectionTarget(editor, from, selection, mode));
			return;
		}
		this.openEditor(new EditorTarget(editor, null, editor.posToOffset(editor.getCursor()), mode, initialLatex));
	}

	editSpan(editor: Editor, span: MathSpan, options: { calc?: boolean } = {}) {
		if (isQuotedBlock(span)) {
			new Notice(t("notice.quotedBlock"));
			return;
		}
		this.openEditor(new EditorTarget(editor, span, span.from, "auto"), options);
	}

	// A new formula for calculation at the cursor (or the formula there, in calculation mode).
	openCalcForCursor(editor: Editor, initialLatex?: string, templateId?: string) {
		const span = initialLatex === undefined ? this.spanAt(editor) : null;
		if (span) {
			this.editSpan(editor, span, { calc: true });
			return;
		}
		this.openEditor(new EditorTarget(editor, null, editor.posToOffset(editor.getCursor()), "block", initialLatex), { calc: true, templateId });
	}

	openEditor(target: EditTarget, options: { calc?: boolean; templateId?: string } = {}) {
		if (!isMathliveLoaded()) {
			new Notice(t("notice.mathliveLoading"));
			void this.loadMathlive().then(() => {
				if (isMathliveLoaded()) {
					new MathEditorModal(this, target, options).open();
				}
			});
			return;
		}
		new MathEditorModal(this, target, options).open();
	}

	// ---------------------------------------------------------------- calculation

	calcTemplate(latex: string, id?: string): FormulaTemplate | undefined {
		const named = id ? this.templates.get(id) : undefined;
		return named ?? findTemplate(this.templates.all(), latex);
	}

	calcHints(latex: string, id?: string): Map<string, VariableHint> | null {
		const template = this.calcTemplate(latex, id);
		return template ? templateHints(template) : null;
	}

	numberFormat(): NumberFormat {
		const settings = this.settings;
		return settings.calcRounding === "decimals"
			? { mode: "decimals", digits: settings.calcDecimalPlaces }
			: { mode: "significant", digits: settings.calcSignificantDigits };
	}

	// The plugin's settings, for the digits and rounding of results.
	openCalcSettings() {
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	// Opens the editor window on the formula a calculation block in a note belongs to.
	editCalcFormula(path: string, block: CalcBlockRange) {
		let view: MarkdownView | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (!view && leaf.view instanceof MarkdownView && leaf.view.file?.path === path && leaf.view.getMode() === "source") {
				view = leaf.view;
			}
		});
		const editorView = view as MarkdownView | null;
		if (editorView) {
			const text = editorView.editor.getValue();
			const span = formulaBefore(text, block);
			if (span) {
				this.editSpan(editorView.editor, span, { calc: true });
				return;
			}
		}
		const file = fileFromPath(this.app, path);
		if (!file) {
			return;
		}
		void this.app.vault.cachedRead(file).then((text) => {
			const span = formulaBefore(text, block);
			if (span) {
				this.openEditor(new FileTarget(this.app, file, text, span), { calc: true });
			} else {
				new Notice(t("calc.noFormula"));
			}
		});
	}

	private markdownViewFor(dom: HTMLElement): MarkdownView | null {
		let found: MarkdownView | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (!found && leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(dom)) {
				found = leaf.view;
			}
		});
		return found;
	}

	private spanFromWidget(view: CMEditorView, position: number): { editor: Editor; span: MathSpan } | null {
		const markdown = this.markdownViewFor(view.dom);
		if (!markdown) {
			return null;
		}
		const span = findMathAt(markdown.editor.getValue(), position);
		return span ? { editor: markdown.editor, span } : null;
	}

	private openEditorAtPosition(view: CMEditorView, position: number) {
		const found = this.spanFromWidget(view, position);
		if (found) {
			this.editSpan(found.editor, found.span);
		}
	}

	private showWidgetMenu(view: CMEditorView, position: number, anchor: HTMLElement) {
		const found = this.spanFromWidget(view, position);
		if (!found) {
			return;
		}
		const menu = new Menu();
		this.addFormulaItems(menu, found.editor, found.span, "formula");
		showMenuBelow(menu, anchor);
	}

	// One change to the note, as one undo step, with the cursor after it.
	private applyToEditor(editor: Editor, change: TextChange) {
		const before = editor.getValue();
		editor.transaction({ changes: [{ from: editor.offsetToPos(change.from), to: editor.offsetToPos(change.to), text: change.insert }] }, "mathlive-enhanced");
		const after = applyChange(before, change);
		editor.setCursor(editor.offsetToPos(Math.min(change.cursor, after.length)));
	}

	private insertIntoNote(latex: string, editor?: Editor | null) {
		const target = editor ?? this.noteEditor();
		if (!target) {
			void copyText(latex, t("notice.copiedNoNote"));
			return;
		}
		const offset = target.posToOffset(target.getCursor());
		const text = target.getValue();
		// Inside a formula: the LaTeX goes in as it is.
		if (findMathAt(text, offset) && collectMathSpans(text).some((span) => offset > span.from && offset < span.to)) {
			this.applyToEditor(target, { from: offset, to: offset, insert: latex, cursor: offset + latex.length });
			return;
		}
		this.applyToEditor(target, insertNewMath(text, offset, latex, this.settings.defaultInsertMode));
	}

	// ---------------------------------------------------------------- PluginHost

	openTemplates(editor?: Editor | null) {
		new TemplatesModal(this, (latex) => this.insertIntoNote(latex, editor), {
			onOpenInEditor: (latex) => {
				const target = editor ?? this.noteEditor();
				if (!target) {
					new Notice(t("notice.openNoteFirst"));
					return;
				}
				this.openForCursor(target, this.settings.defaultInsertMode, true, latex);
			},
			onCalculate: (template) => {
				const target = editor ?? this.noteEditor();
				if (!target) {
					new Notice(t("notice.openNoteFirst"));
					return;
				}
				this.openCalcForCursor(target, template.latex, template.id);
			},
		}).open();
	}

	openFavorites(editor?: Editor | null) {
		new FavoritesModal(this, (latex) => this.insertIntoNote(latex, editor)).open();
	}

	pickTemplate(onPick: (latex: string) => void) {
		new TemplatesModal(this, onPick).open();
	}

	pickFavorite(onPick: (latex: string) => void) {
		new FavoritesModal(this, onPick, { pickOnly: true }).open();
	}

	addFavorite(latex: string) {
		new FavoriteFormModal(
			this,
			null,
			async (input) => {
				await this.favorites.add(input);
			},
			latex
		).open();
	}

	openHelp() {
		new HelpModal(this.app).open();
	}

	recognitionEnabled(): boolean {
		return this.settings.enableLocalRecognition && this.settings.localRecognitionUrl.trim().length > 0;
	}

	async recognizeClipboardImage(): Promise<string | null> {
		if (!this.recognitionEnabled()) {
			new Notice(t("recognition.disabled"));
			return null;
		}
		return recognizeClipboardImage(this.settings.localRecognitionUrl.trim());
	}

	// ---------------------------------------------------------------- simulations

	// The window needs MathLive for its formula fields.
	private openSimulationEditor(options: SimulationEditorOptions) {
		const open = () => new SimulationEditorModal(this, options).open();
		if (isMathliveLoaded()) {
			open();
			return;
		}
		new Notice(t("notice.mathliveLoading"));
		void this.loadMathlive().then(() => {
			if (isMathliveLoaded()) {
				open();
			}
		});
	}

	private insertSimulation(editor: Editor, source: string) {
		this.applyToEditor(editor, insertBlock(editor.getValue(), editor.posToOffset(editor.getCursor("to")), source));
	}

	newSimulation(editor: Editor, source = starterSimulation()) {
		this.openSimulationEditor({
			source,
			title: t("sim.editor.newTitle"),
			saveText: t("common.insert"),
			changed: false,
			onSave: async (next) => {
				this.insertSimulation(editor, next);
				return true;
			},
		});
	}

	editSimulation(place: SimulationPlace) {
		this.openSimulationEditor({
			source: place.source,
			title: t("sim.editor.editTitle"),
			saveText: t("common.save"),
			changed: false,
			onSave: async (next) => {
				if (next === place.source) {
					return true;
				}
				const written = await this.simulations.write(place, next);
				if (!written) {
					new Notice(t("sim.blockMoved"));
				}
				return written;
			},
		});
	}

	// The simulation at the cursor, or the note's only one.
	private async editSimulationAtCursor() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file) {
			new Notice(t("notice.openNoteFirst"));
			return;
		}
		const blocks = findSimulationBlocks(view.editor.getValue());
		const cursor = view.editor.posToOffset(view.editor.getCursor());
		const at = view.getMode() === "source" ? blocks.findIndex((block) => cursor >= block.from && cursor <= block.to) : -1;
		const index = at >= 0 ? at : blocks.length === 1 ? 0 : -1;
		if (index < 0) {
			new Notice(blocks.length === 0 ? t("sim.noneInNote") : t("sim.noneAtCursor"));
			return;
		}
		this.editSimulation({ path: view.file.path, source: blocks[index].content, ordinal: index });
	}

	openSimulationTemplates() {
		const target = () => {
			const editor = this.noteEditor();
			if (!editor) {
				new Notice(t("notice.openNoteFirst"));
			}
			return editor;
		};
		new SimulationTemplatesModal(
			this,
			(source) => {
				const editor = target();
				if (editor) {
					this.insertSimulation(editor, source);
				}
			},
			(source) => {
				const editor = target();
				if (editor) {
					this.newSimulation(editor, source);
				}
			}
		).open();
	}

	registerSimulationTemplate(source: string) {
		void this.simulationTemplates.add(source).then((template) => new Notice(t("sim.templates.registered", { name: template.title || t("sim.untitled") })));
	}

	// ---------------------------------------------------------------- display

	toggleRawLatex() {
		this.showRawLatex = !this.showRawLatex;
		this.refreshEditors();
	}

	private updateBodyClasses() {
		const on = this.settings.livePreviewMode === "widgets" && !this.showRawLatex && !this.conflictBlocks() && !this.settings.editOnlyAtCursor;
		for (const doc of this.openDocuments()) {
			doc.body.toggleClass("mle-widgets-inline", on && this.settings.enableInlineMathWidgets);
			doc.body.toggleClass("mle-widgets-block", on && this.settings.enableBlockMathWidgets);
		}
	}

	private openDocuments(): Document[] {
		const docs = new Set<Document>([this.app.workspace.containerEl.doc]);
		this.app.workspace.iterateAllLeaves((leaf) => {
			docs.add(leaf.view.containerEl.doc);
		});
		return Array.from(docs);
	}
}

// The selected text, which isn't a formula, made into one.
class SelectionTarget implements EditTarget {
	readonly isNew = true;
	readonly initialLatex: string;
	inline: boolean;

	constructor(
		private readonly editor: Editor,
		private readonly from: number,
		private readonly text: string,
		mode: PluginSettings["defaultInsertMode"]
	) {
		this.initialLatex = text.trim();
		this.inline = mode === "inline" || (mode === "auto" && !text.includes("\n"));
	}

	calcContext(): { text: string; from: number } {
		return { text: this.editor.getValue(), from: this.from };
	}

	async apply(latex: string, inline: boolean, calc?: string | null): Promise<boolean> {
		const current = this.editor.getValue().slice(this.from, this.from + this.text.length);
		if (current !== this.text) {
			new Notice(t("notice.formulaMoved"));
			return false;
		}
		const wrapped = inline ? `$${latex.replace(/\s*\n\s*/g, " ").trim()}$` : `$$\n${latex.trim()}\n$$`;
		const before = this.editor.getValue();
		const change: TextChange = withCalc(
			before,
			{ from: this.from, to: this.from + this.text.length, insert: latex.trim() ? wrapped : "", cursor: this.from + wrapped.length },
			latex.trim() ? calc : undefined
		);
		this.editor.transaction(
			{ changes: [{ from: this.editor.offsetToPos(change.from), to: this.editor.offsetToPos(change.to), text: change.insert }] },
			"mathlive-enhanced"
		);
		this.editor.setCursor(this.editor.offsetToPos(Math.min(change.cursor, applyChange(before, change).length)));
		return true;
	}
}
