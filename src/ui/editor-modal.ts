// The editor window: a toolbar of structures and symbols at the top, the visual formula in the
// middle, its LaTeX below (each updates the other), and Confirm / Cancel / Copy at the bottom.
// Built on the original MathLive plugin's editor window, rewritten around EditTarget so it can
// insert, edit in place, or edit a note seen in the reading view.

import { Modal, Notice, Platform, Scope, setIcon, setTooltip } from "obsidian";
import type { MathfieldElement } from "mathlive";
import { pick, t, type MessageKey } from "../i18n";
import type { PluginHost } from "../host";
import type { EditTarget } from "../editor/edit-target";
import { toMathJaxLatex } from "../latex/mathjax-latex";
import { toEditorLatex, toNoteLatex } from "../latex/line-breaks";
import { structuralLatexError } from "../latex/validate";
import {
	closeMathfieldMenu,
	createMathfield,
	hideShownMenu,
	insertIntoMathfield,
	latexError,
	moveVirtualKeyboard,
} from "../mathlive/shared";
import type { EditorView } from "../settings";
import { confirmDialog, copyText, renderPreview, segmented } from "./common";
import { CalcPanel } from "./calc-panel";
import { type CalcData, type CalcVariable, emptyCalcData, parseCalcBlock, serializeCalcBlock } from "../calc/calc-block";
import { calcBlockAfter, type CalcInput, evaluateNote, findCalcBlocks, findCalcUnits } from "../calc/note-model";
import { blockFormulaAt } from "../calc/note-ops";
import { DEFAULT_FREQUENT, PALETTE, PALETTE_ITEMS, type PaletteItem } from "./palette";

// MathLive's syntax errors that make the LaTeX unusable. Others (such as a command MathLive doesn't
// know but MathJax does) are only shown as a warning.
const BLOCKING_MATHLIVE_ERRORS = new Set([
	"unbalanced-braces",
	"unbalanced-environment",
	"unbalanced-mode-shift",
	"missing-argument",
	"unexpected-end-of-string",
	"unexpected-delimiter",
]);

const HISTORY_LIMIT = 200;


// The editor window's height follows what it shows (a calculation's variables make it taller), up
// to the screen's height. A height the user dragged to is the least it opens with, never less than
// MIN_WINDOW_HEIGHT; MIN_WINDOW_HEIGHT_DRAG is the least it can be dragged to (px).
const MIN_WINDOW_HEIGHT = 480;
const MIN_WINDOW_HEIGHT_DRAG = 300;

export class MathEditorModal extends Modal {
	private mfe?: MathfieldElement;
	private latexInput?: HTMLTextAreaElement;
	private latexStatus?: HTMLElement;
	private previewEl?: HTMLElement;
	private toolbarEl?: HTMLElement;
	private bodyEl?: HTMLElement;
	private keyboardEl?: HTMLElement;
	private escapeScope?: Scope;
	private maximized = false;
	private maximizeButton?: HTMLElement;

	// The LaTeX that will be saved: from the visual editor after GUI edits, or exactly as typed
	// after edits in the LaTeX box, so hand-written LaTeX keeps its formatting.
	private latex: string;
	private inline: boolean;
	private latexValid = true;
	private view: EditorView;
	private fontSize: number;
	private showPreview: boolean;
	private showToolbar: boolean;
	private closingConfirmed = false;
	private busy = false;
	private history: string[] = [];
	private historyIndex = -1;
	private historyTimer: number | null = null;
	private previewTimer: number | null = null;
	private latexTimer: number | null = null;

	// Calculation mode: the formula with its variables and results.
	private calcMode = false;
	private calcData: CalcData = emptyCalcData();
	// The calculation block as it was when the window opened ("" when there was none).
	private calcAtOpen: string | null = null;
	private removeCalc = false;
	private calcTimer: number | null = null;
	private calcArea?: HTMLElement;
	private calcPanel?: CalcPanel;
	private removeNote?: HTMLElement;
	private modeSwitch?: { set(value: "formula" | "calc"): void; el: HTMLElement };
	private kindSwitch?: { set(value: "inline" | "block"): void };
	// The note around the formula, for values from the formulas above it.
	private calcNote: { text: string; from: number } | null = null;

	constructor(
		private readonly host: PluginHost,
		private readonly target: EditTarget,
		private readonly options: { calc?: boolean; templateId?: string } = {}
	) {
		super(host.app);
		this.latex = target.initialLatex;
		this.inline = target.inline;
		const settings = host.settings;
		this.view = settings.editorView;
		this.fontSize = settings.editorFontSize;
		this.showPreview = settings.showPreview;
		this.showToolbar = settings.showToolbar;
	}

	// LaTeX typed in the box that hasn't been read yet, or can't be, counts as a change too.
	private get changed(): boolean {
		return (
			this.latex !== this.target.initialLatex ||
			this.inline !== this.target.inline ||
			this.latexTimer !== null ||
			!this.latexValid ||
			this.calcArgument() !== undefined
		);
	}

	onOpen() {
		const { modalEl, contentEl } = this;
		modalEl.addClass("mle-editor-modal");
		this.containerEl.addClass("mle-editor-container");
		const settings = this.host.settings;
		if (settings.rememberWindowSize && settings.windowWidth > 0 && settings.windowHeight > 0) {
			modalEl.style.width = `${Math.min(settings.windowWidth, window.innerWidth - 16)}px`;
			// The least height, not a fixed one: the window still grows with its content (a
			// calculation's variable table). Never less than the usual minimum, never taller than the
			// screen, even if the screen gets smaller while the window is open.
			modalEl.style.minHeight = `min(${Math.max(settings.windowHeight, MIN_WINDOW_HEIGHT)}px, calc(100vh - 16px))`;
		}
		this.maximized = settings.rememberWindowSize && settings.windowMaximized;
		modalEl.toggleClass("is-maximized", this.maximized);
		this.titleEl.setText(this.titleText());
		this.loadCalc();

		this.buildHeader(contentEl);
		this.toolbarEl = contentEl.createDiv({ cls: "mle-toolbar" });
		this.buildToolbar();
		this.bodyEl = contentEl.createDiv({ cls: "mle-editor-body" });
		this.buildMathfield(this.bodyEl);
		this.buildLatexBox(this.bodyEl);
		this.previewEl = this.bodyEl.createDiv({ cls: "mle-preview", attr: { "aria-label": t("editor.preview") } });
		this.buildCalcArea(this.bodyEl);
		this.buildFooter(contentEl);
		this.buildResizeHandles(modalEl);

		// The math keyboard opens at the bottom of this window's screen.
		this.keyboardEl = this.containerEl.createDiv({ cls: "mle-virtual-keyboard" });
		moveVirtualKeyboard(this.keyboardEl);

		this.scope.register(["Mod"], "Enter", () => {
			void this.confirm();
			return false;
		});
		// Escape closes MathLive's menus first, then asks before discarding changes.
		const escape = new Scope(this.scope);
		escape.register([], "Escape", () => {
			if (hideShownMenu()) {
				return false;
			}
			if (this.mfe && closeMathfieldMenu(this.mfe)) {
				return false;
			}
			void this.cancel();
			return false;
		});
		this.app.keymap.pushScope(escape);
		this.escapeScope = escape;

		this.applyView();
		this.applyFontSize();
		this.recordHistory(true);
		this.updatePreview();
		this.applyCalcMode();
		this.focusWhenShown(true);
		if (settings.showKeyboardOnOpen) {
			window.setTimeout(() => window.mathVirtualKeyboard?.show(), 150);
		}
	}

	private titleText(): string {
		const kind = this.inline ? t("editor.kindInline") : t("editor.kindBlock");
		const action = this.target.isNew ? t("editor.titleNew") : t("editor.titleEdit");
		const where = this.target.location ? ` — ${this.target.location}` : "";
		return t("editor.titleFormat", { action, kind }) + where;
	}

	// ---------------------------------------------------------------- header

	private buildHeader(parent: HTMLElement) {
		const header = parent.createDiv({ cls: "mle-editor-header" });

		this.modeSwitch = segmented<"formula" | "calc">(
			header,
			[
				{ value: "formula", label: t("editor.modeFormula") },
				{ value: "calc", label: t("editor.modeCalc") },
			],
			this.calcMode ? "calc" : "formula",
			(value) => {
				this.calcMode = value === "calc";
				if (this.calcMode && this.inline) {
					// Calculations are block formulas.
					this.inline = false;
					this.kindSwitch?.set("block");
					this.titleEl.setText(this.titleText());
					this.updatePreview();
				}
				this.applyCalcMode();
			},
			"mle-mode-switch"
		);
		setTooltip(this.modeSwitch.el, t("editor.modeSwitch"));

		this.kindSwitch = segmented(
			header,
			[
				{ value: "inline", label: t("editor.kindInline") },
				{ value: "block", label: t("editor.kindBlock") },
			],
			this.inline ? "inline" : "block",
			(value) => {
				this.inline = value === "inline";
				if (this.inline && this.calcMode) {
					this.calcMode = false;
					this.modeSwitch?.set("formula");
					this.applyCalcMode();
				}
				this.titleEl.setText(this.titleText());
				this.updatePreview();
			},
			"mle-kind-switch"
		);

		segmented<EditorView>(
			header,
			[
				{ value: "gui", label: t("editor.viewGui") },
				{ value: "latex", label: t("editor.viewLatex") },
				{ value: "both", label: t("editor.viewBoth") },
			],
			this.view,
			(value) => {
				this.view = value;
				this.applyView();
				this.rememberView();
			},
			"mle-view-switch"
		);

		const tools = header.createDiv({ cls: "mle-header-tools" });
		this.iconButton(tools, "panel-top", "editor.toggleToolbar", () => {
			this.showToolbar = !this.showToolbar;
			this.applyView();
			this.rememberView();
		});
		this.iconButton(tools, "keyboard", "editor.toggleKeyboard", () => {
			const keyboard = window.mathVirtualKeyboard;
			if (!keyboard) {
				return;
			}
			if (keyboard.visible) {
				keyboard.hide();
			} else {
				this.mfe?.focus();
				keyboard.show();
			}
		});
		this.iconButton(tools, "eye", "editor.togglePreview", () => {
			this.showPreview = !this.showPreview;
			this.applyView();
			this.updatePreview();
			this.rememberView();
		});
		this.iconButton(tools, "zoom-out", "editor.zoomOut", () => this.zoom(-2));
		this.iconButton(tools, "zoom-in", "editor.zoomIn", () => this.zoom(2));
		tools.createDiv({ cls: "mle-separator" });
		this.iconButton(tools, "layout-template", "editor.templates", () =>
			this.host.pickTemplate((latex) => this.insertLatex(latex))
		);
		this.iconButton(tools, "star", "editor.favorites", () => this.host.pickFavorite((latex) => this.insertLatex(latex)));
		this.iconButton(tools, "bookmark-plus", "editor.addFavorite", () => {
			if (!this.latex.trim()) {
				new Notice(t("notice.emptyFormula"));
				return;
			}
			this.host.addFavorite(this.latex);
		}, "mle-add-favorite");
		if (this.host.recognitionEnabled()) {
			this.iconButton(tools, "scan-text", "editor.recognize", () => void this.recognize());
		}
		this.iconButton(tools, "circle-help", "editor.help", () => this.host.openHelp());
		this.maximizeButton = this.iconButton(
			tools,
			this.maximized ? "minimize-2" : "maximize-2",
			this.maximized ? "editor.restoreSize" : "editor.maximize",
			() => this.setMaximized(!this.maximized),
			"mle-maximize"
		);
	}

	// ---------------------------------------------------------------- window size

	private setMaximized(maximized: boolean) {
		this.maximized = maximized;
		this.modalEl.toggleClass("is-maximized", maximized);
		const button = this.maximizeButton;
		if (button) {
			const label = t(maximized ? "editor.restoreSize" : "editor.maximize");
			setIcon(button, maximized ? "minimize-2" : "maximize-2");
			button.setAttr("aria-label", label);
			setTooltip(button, label);
		}
		if (this.host.settings.rememberWindowSize) {
			this.host.settings.windowMaximized = maximized;
			void this.host.saveSettings();
		}
	}

	// A grip in the corner and a bar along the bottom edge to drag the window's size, easier to
	// find and to catch than the browser's own small resize corner.
	private buildResizeHandles(modalEl: HTMLElement) {
		const start = (event: PointerEvent, horizontal: boolean) => {
			if (event.button !== 0) {
				return;
			}
			event.preventDefault();
			if (this.maximized) {
				this.setMaximized(false);
			}
			const handle = event.currentTarget as HTMLElement;
			handle.setPointerCapture(event.pointerId);
			const rect = modalEl.getBoundingClientRect();
			const startX = event.clientX;
			const startY = event.clientY;
			const dragged: { width?: number; height?: number } = {};
			// The window stays centred, so it grows by twice the distance dragged.
			const move = (moveEvent: PointerEvent) => {
				const height = Math.min(Math.max(rect.height + 2 * (moveEvent.clientY - startY), MIN_WINDOW_HEIGHT_DRAG), window.innerHeight - 16);
				// The least height: content that needs more still gets it.
				modalEl.style.minHeight = `min(${Math.round(height)}px, calc(100vh - 16px))`;
				dragged.height = height;
				if (horizontal) {
					const width = Math.min(Math.max(rect.width + 2 * (moveEvent.clientX - startX), 320), window.innerWidth - 16);
					modalEl.style.width = `${Math.round(width)}px`;
					dragged.width = width;
				}
			};
			const end = () => {
				handle.removeEventListener("pointermove", move);
				handle.removeEventListener("pointerup", end);
				handle.removeEventListener("pointercancel", end);
				this.rememberSize(dragged);
			};
			handle.addEventListener("pointermove", move);
			handle.addEventListener("pointerup", end);
			handle.addEventListener("pointercancel", end);
		};
		const edge = modalEl.createDiv({ cls: "mle-resize-edge", attr: { "aria-hidden": "true" } });
		edge.addEventListener("pointerdown", (event) => start(event, false));
		const grip = modalEl.createDiv({ cls: "mle-resize-grip", attr: { "aria-hidden": "true" } });
		setIcon(grip, "grip");
		setTooltip(grip, t("editor.resize"));
		grip.addEventListener("pointerdown", (event) => start(event, true));
	}

	private iconButton(parent: HTMLElement, icon: string, label: MessageKey, onClick: () => void, cls = ""): HTMLElement {
		// Divs, not buttons: Obsidian focuses a window's first button as it opens, which would take
		// the focus from the formula.
		const button = parent.createDiv({
			cls: `clickable-icon mle-icon-button ${cls}`.trim(),
			attr: { role: "button", tabindex: "0", "aria-label": t(label), "data-action": label },
		});
		setIcon(button, icon);
		setTooltip(button, t(label));
		button.addEventListener("mousedown", (event) => event.preventDefault());
		button.addEventListener("click", onClick);
		button.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				onClick();
			}
		});
		return button;
	}

	// ---------------------------------------------------------------- toolbar

	private buildToolbar() {
		const toolbar = this.toolbarEl;
		if (!toolbar) {
			return;
		}
		toolbar.empty();
		toolbar.toggleClass("is-compact", this.host.settings.compactToolbar);
		const tabs = toolbar.createDiv({ cls: "mle-toolbar-tabs", attr: { role: "tablist" } });
		const grid = toolbar.createDiv({ cls: "mle-toolbar-grid", attr: { role: "tabpanel" } });
		const categories = [{ id: "frequent", label: "toolbar.frequent" as MessageKey }, ...PALETTE.map((category) => ({ id: category.id, label: category.label }))];
		let active = categories.some((category) => category.id === this.host.settings.lastToolbarTab) ? this.host.settings.lastToolbarTab : "frequent";
		const tabButtons = new Map<string, HTMLElement>();
		const show = (id: string) => {
			active = id;
			for (const [key, tab] of tabButtons) {
				tab.toggleClass("is-active", key === id);
				tab.setAttr("aria-selected", key === id ? "true" : "false");
			}
			grid.empty();
			const items = id === "frequent" ? this.frequentItems() : PALETTE.find((category) => category.id === id)?.items ?? [];
			for (const item of items) {
				this.paletteButton(grid, item);
			}
		};
		for (const category of categories) {
			const tab = tabs.createEl("button", {
				cls: "mle-toolbar-tab",
				text: t(category.label),
				attr: { type: "button", role: "tab", "data-category": category.id },
			});
			tab.addEventListener("mousedown", (event) => event.preventDefault());
			tab.addEventListener("click", () => {
				show(category.id);
				if (this.host.settings.lastToolbarTab !== category.id) {
					this.host.settings.lastToolbarTab = category.id;
					void this.host.saveSettings();
				}
			});
			tabButtons.set(category.id, tab);
		}
		show(active);
	}

	private frequentItems(): PaletteItem[] {
		const usage = this.host.settings.paletteUsage;
		const used = Object.entries(usage)
			.filter(([id]) => PALETTE_ITEMS.has(id))
			.sort((a, b) => b[1] - a[1])
			.map(([id]) => id);
		const ids = [...new Set([...used.slice(0, 16), ...DEFAULT_FREQUENT])].slice(0, 30);
		return ids.map((id) => PALETTE_ITEMS.get(id)).filter((item): item is PaletteItem => Boolean(item));
	}

	private paletteButton(parent: HTMLElement, item: PaletteItem) {
		const name = pick(item.name);
		const button = parent.createEl("button", {
			cls: "mle-palette-button",
			attr: { type: "button", "aria-label": name, "data-item": item.id },
		});
		setTooltip(button, `${name}\n${item.insert.replace(/#@|#\?/g, "□")}`);
		renderPreview(button.createSpan({ cls: "mle-palette-preview" }), item.preview);
		button.addEventListener("mousedown", (event) => event.preventDefault());
		button.addEventListener("click", () => {
			this.insertPaletteItem(item);
		});
	}

	private insertPaletteItem(item: PaletteItem) {
		const mfe = this.mfe;
		if (!mfe) {
			return;
		}
		if (this.view === "latex") {
			// Typing LaTeX: the button's LaTeX goes in at the cursor of the LaTeX box.
			this.insertIntoLatexBox(item.insert.replace(/#@/g, "").replace(/#\?/g, ""));
		} else {
			mfe.focus();
			mfe.insert(item.insert, { format: "latex", selectionMode: "placeholder", focus: true, scrollIntoView: true });
			this.onMathfieldInput();
		}
		const usage = this.host.settings.paletteUsage;
		usage[item.id] = (usage[item.id] ?? 0) + 1;
		void this.host.saveSettings();
	}

	// ---------------------------------------------------------------- formula

	private buildMathfield(parent: HTMLElement) {
		const wrap = parent.createDiv({ cls: "mle-mathfield-wrap" });
		const mfe = createMathfield({
			initialValue: this.inline ? this.latex : toEditorLatex(this.latex),
			inline: false,
			id: "mle-editor-field",
		});
		mfe.defaultMode = "math";
		mfe.mathVirtualKeyboardPolicy = this.host.settings.keyboardPolicy;
		mfe.smartFence = true;
		mfe.setAttribute("aria-label", t("editor.formula"));
		mfe.addEventListener("input", () => this.onMathfieldInput());
		// MathLive selects the whole formula as it first takes the focus, so the first key typed
		// would replace it: put the caret at the end instead, once the focus has settled.
		mfe.addEventListener(
			"focus",
			() => {
				this.contentEl.win.requestAnimationFrame(() => {
					if (mfe.selection.ranges[0][0] !== mfe.selection.ranges[0][1]) {
						mfe.position = mfe.lastOffset;
					}
				});
			},
			{ once: true }
		);
		// Ctrl/Cmd+Enter confirms from inside the formula too; MathLive would take it otherwise.
		mfe.addEventListener(
			"keydown",
			(event: KeyboardEvent) => {
				if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
					event.preventDefault();
					event.stopPropagation();
					void this.confirm();
				}
			},
			{ capture: true }
		);
		wrap.appendChild(mfe);
		this.mfe = mfe;
	}

	private onMathfieldInput() {
		const mfe = this.mfe;
		if (!mfe) {
			return;
		}
		const value = toMathJaxLatex(mfe.value);
		this.latex = this.inline ? value : toNoteLatex(value, this.target.initialLatex);
		this.latexValid = true;
		if (this.latexInput && this.latexInput.doc.activeElement !== this.latexInput) {
			this.latexInput.value = this.latex;
		}
		this.setLatexStatus(null);
		this.scheduleHistory();
		this.schedulePreview();
		this.scheduleCalc();
	}

	// ---------------------------------------------------------------- LaTeX box

	private buildLatexBox(parent: HTMLElement) {
		const box = parent.createDiv({ cls: "mle-latex-box" });
		const label = box.createDiv({ cls: "mle-latex-label" });
		label.createSpan({ text: t("editor.latexLabel") });
		const copy = label.createEl("button", { cls: "mle-link-button", text: t("editor.copyLatex"), attr: { type: "button" } });
		copy.addEventListener("click", () => void copyText(this.latex));
		const input = box.createEl("textarea", {
			cls: "mle-latex-input",
			attr: { spellcheck: "false", autocapitalize: "off", autocomplete: "off", rows: "3", "aria-label": t("editor.latexLabel"), placeholder: t("editor.latexPlaceholder") },
		});
		input.value = this.latex;
		input.addEventListener("input", () => {
			if (this.latexTimer !== null) {
				window.clearTimeout(this.latexTimer);
			}
			this.latexTimer = window.setTimeout(() => {
				this.latexTimer = null;
				void this.onLatexInput();
			}, 250);
		});
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				void this.confirm();
			}
		});
		this.latexInput = input;
		this.latexStatus = box.createDiv({ cls: "mle-latex-status", attr: { "aria-live": "polite" } });
	}

	private insertIntoLatexBox(text: string) {
		const input = this.latexInput;
		if (!input) {
			return;
		}
		const start = input.selectionStart ?? input.value.length;
		const end = input.selectionEnd ?? input.value.length;
		input.setRangeText(text, start, end, "end");
		input.focus();
		void this.onLatexInput();
	}

	// LaTeX typed by hand goes to the visual editor only when it is valid; until then the formula
	// keeps its last good state and the box says what is wrong.
	private async onLatexInput() {
		const input = this.latexInput;
		if (!input) {
			return;
		}
		const text = input.value;
		const structural = structuralLatexError(text);
		if (structural) {
			this.latexValid = false;
			this.setLatexStatus(t(`latexError.${structural.code}` as MessageKey), "error");
			return;
		}
		let code: string | null = null;
		try {
			code = await latexError(text);
		} catch {
			code = null;
		}
		if (input.value !== text) {
			// Typed more while checking.
			return;
		}
		if (code && BLOCKING_MATHLIVE_ERRORS.has(code)) {
			this.latexValid = false;
			this.setLatexStatus(t("latexError.generic", { code }), "error");
			return;
		}
		this.latexValid = true;
		this.latex = this.inline ? text.replace(/\s*\n\s*/g, " ") : text;
		this.mfe?.setValue(this.inline ? text : toEditorLatex(text), { silenceNotifications: true });
		this.setLatexStatus(code ? t("latexWarning.unknown") : null, code ? "warning" : undefined);
		this.scheduleHistory();
		this.schedulePreview();
		this.scheduleCalc();
	}

	private setLatexStatus(message: string | null, kind?: "error" | "warning") {
		const status = this.latexStatus;
		if (!status) {
			return;
		}
		status.setText(message ?? "");
		status.toggleClass("is-error", kind === "error");
		status.toggleClass("is-warning", kind === "warning");
		this.latexInput?.toggleClass("has-error", kind === "error");
	}

	// ---------------------------------------------------------------- preview

	private schedulePreview() {
		if (!this.showPreview) {
			return;
		}
		if (this.previewTimer !== null) {
			window.clearTimeout(this.previewTimer);
		}
		this.previewTimer = window.setTimeout(() => {
			this.previewTimer = null;
			this.updatePreview();
		}, 150);
	}

	// What the note will show, drawn by Obsidian's MathJax.
	private updatePreview() {
		const preview = this.previewEl;
		if (!preview || !this.showPreview) {
			return;
		}
		if (!this.latex.trim()) {
			preview.empty();
			preview.createSpan({ cls: "mle-preview-empty", text: t("editor.previewEmpty") });
			return;
		}
		renderPreview(preview, this.latex, !this.inline);
	}


	// ---------------------------------------------------------------- calculation

	// The calculation block saved after the formula, if any, and the note around it.
	private loadCalc() {
		this.calcNote = this.target.calcContext?.() ?? null;
		const note = this.calcNote;
		if (note && !this.target.isNew) {
			const span = blockFormulaAt(note.text, note.from);
			const block = span ? calcBlockAfter(note.text, span, findCalcBlocks(note.text)) : null;
			if (block) {
				this.calcData = parseCalcBlock(block.content);
				this.calcAtOpen = block.content;
				this.calcMode = true;
			}
		}
		if (this.options.calc) {
			this.calcMode = true;
			this.inline = false;
		}
		if (this.options.templateId) {
			this.calcData.template = this.options.templateId;
		}
	}

	private buildCalcArea(parent: HTMLElement) {
		const area = parent.createDiv({ cls: "mle-calc-area" });
		const bar = area.createDiv({ cls: "mle-calc-bar" });
		bar.createDiv({ cls: "mle-calc-hint", text: t("calc.hint") });
		const remove = bar.createEl("button", { cls: "mle-link-button mle-calc-remove", text: t("calc.remove"), attr: { type: "button" } });
		this.removeNote = area.createDiv({ cls: "mle-calc-remove-note" });
		remove.addEventListener("click", () => {
			this.removeCalc = !this.removeCalc;
			remove.setText(this.removeCalc ? t("calc.removeUndo") : t("calc.remove"));
			this.updateRemoveNote();
		});
		remove.toggle(this.calcAtOpen !== null);
		this.calcPanel = new CalcPanel(area, {
			editable: true,
			live: true,
			onChange: (name, field, value) => this.onCalcInput(name, field, value),
			format: () => this.host.numberFormat(),
		});
		this.calcArea = area;
	}

	private updateRemoveNote() {
		const note = this.removeNote;
		if (!note) {
			return;
		}
		note.toggle(this.removeCalc);
		note.setText(this.removeCalc ? t("calc.removeOn") : "");
		this.calcPanel?.el.toggleClass("is-removed", this.removeCalc);
	}

	private applyCalcMode() {
		this.contentEl.toggleClass("mle-calc-mode", this.calcMode);
		this.calcArea?.toggle(this.calcMode);
		this.updateRemoveNote();
		if (this.calcMode) {
			this.updateCalc();
		}
	}

	private onCalcInput(name: string, field: "value" | "unit" | "description", value: string) {
		let variable = this.calcData.variables.find((each) => each.name === name);
		if (!variable) {
			variable = { name, value: "", unit: "", description: "" };
			this.calcData.variables.push(variable);
		}
		variable[field] = value;
		this.scheduleCalc();
	}

	private scheduleCalc() {
		if (!this.calcMode) {
			return;
		}
		if (this.calcTimer !== null) {
			window.clearTimeout(this.calcTimer);
		}
		// After a short pause, so a formula being typed isn't reported half-written.
		this.calcTimer = window.setTimeout(() => {
			this.calcTimer = null;
			this.updateCalc();
		}, 300);
	}

	// The note's calculations with this formula in its place, calculated together.
	private updateCalc() {
		const panel = this.calcPanel;
		if (!panel || !this.calcMode) {
			return;
		}
		const note = this.calcNote;
		const inputs: CalcInput[] = [];
		let index = 0;
		if (note) {
			const units = findCalcUnits(note.text);
			for (const unit of units) {
				if (unit.math.from === note.from && !this.target.isNew) {
					continue;
				}
				if (unit.math.from < note.from) {
					index += 1;
				}
				inputs.push({ latex: unit.math.latex, data: parseCalcBlock(unit.block.content) });
			}
		}
		const templateId = this.calcData.template;
		const template = this.host.calcTemplate(this.latex, templateId);
		const data: CalcData = { ...this.calcData, template: template?.id ?? templateId };
		inputs.splice(index, 0, { latex: this.latex, data });
		const results = evaluateNote(inputs, { hints: (latex, id) => this.host.calcHints(latex, id) });
		const result = results[index];
		// What a template says becomes the starting description and unit, saved with the values. A
		// result's unit stays a suggestion (see formatQuantity's `soft`).
		for (const row of result.rows) {
			if (row.role !== "unused" && row.hint && !this.calcData.variables.some((each) => each.name === row.name)) {
				this.calcData.variables.push({ name: row.name, value: "", unit: row.role === "input" ? row.hint.unit : "", description: row.hint.description });
			}
		}
		panel.update({ result, display: "full", template, numberOf: (unit) => (unit >= index ? unit + 1 : unit + 1) });
	}

	// What to write after the formula: the calculation block (calculation mode), its removal, or
	// nothing to change (undefined).
	private calcArgument(): string | null | undefined {
		if (this.removeCalc && this.calcAtOpen !== null) {
			return null;
		}
		if (!this.calcMode || this.inline) {
			return undefined;
		}
		const content = serializeCalcBlock(this.calcDataToSave());
		return content === this.calcAtOpen ? undefined : content;
	}

	// The values of the variables the formula uses now. Variables taken out of the formula while
	// editing are kept in the window (they come back if the formula does) but not saved.
	private calcDataToSave(): CalcData {
		const template = this.host.calcTemplate(this.latex, this.calcData.template);
		const results = evaluateNote([{ latex: this.latex, data: this.calcData }], { hints: (latex, id) => this.host.calcHints(latex, id) });
		const used = new Set(results[0].rows.filter((row) => row.role !== "unused").map((row) => row.name));
		for (const statement of results[0].statements) {
			if (statement.key) {
				used.add(statement.key);
			}
		}
		const variables: CalcVariable[] = this.calcData.variables.filter((variable) => used.has(variable.name));
		return { ...this.calcData, variables, template: template?.id ?? this.calcData.template };
	}

	// ---------------------------------------------------------------- footer

	private buildFooter(parent: HTMLElement) {
		const footer = parent.createDiv({ cls: "mle-editor-footer" });
		const left = footer.createDiv({ cls: "mle-footer-left" });
		this.iconButton(left, "undo-2", "editor.undo", () => this.undo(), "mle-undo");
		this.iconButton(left, "redo-2", "editor.redo", () => this.redo(), "mle-redo");
		this.iconButton(left, "copy", "editor.copyLatex", () => void copyText(this.latex), "mle-copy");
		if (!this.target.isNew && this.target.remove) {
			this.iconButton(left, "trash-2", "editor.delete", () => void this.deleteFormula(), "mle-delete");
		}
		const right = footer.createDiv({ cls: "mle-footer-right" });
		const cancel = right.createEl("button", { cls: "mle-cancel", text: t("common.cancel"), attr: { type: "button" } });
		cancel.addEventListener("click", () => void this.cancel());
		const confirm = right.createEl("button", { cls: "mod-cta mle-confirm", attr: { type: "button" } });
		confirm.createSpan({ text: this.target.isNew ? t("editor.insert") : t("editor.confirm") });
		if (!Platform.isMobile) {
			confirm.createEl("kbd", { cls: "mle-kbd", text: Platform.isMacOS ? "⌘↵" : "Ctrl+Enter" });
		}
		confirm.addEventListener("click", () => void this.confirm());
	}

	// ---------------------------------------------------------------- view

	private applyView() {
		this.contentEl.toggleClass("mle-view-gui", this.view === "gui");
		this.contentEl.toggleClass("mle-view-latex", this.view === "latex");
		this.contentEl.toggleClass("mle-view-both", this.view === "both");
		this.contentEl.toggleClass("mle-hide-toolbar", !this.showToolbar);
		this.contentEl.toggleClass("mle-show-preview", this.showPreview);
		if (this.view === "latex") {
			window.setTimeout(() => this.latexInput?.focus(), 0);
		}
	}

	private applyFontSize() {
		this.mfe?.style.setProperty("font-size", `${this.fontSize}px`);
		this.contentEl.style.setProperty("--mle-editor-font-size", `${this.fontSize}px`);
	}

	private zoom(delta: number) {
		this.fontSize = Math.max(12, Math.min(64, this.fontSize + delta));
		this.applyFontSize();
		if (this.host.settings.rememberViewSettings) {
			this.host.settings.editorFontSize = this.fontSize;
			void this.host.saveSettings();
		}
	}

	private rememberView() {
		if (!this.host.settings.rememberViewSettings) {
			return;
		}
		this.host.settings.editorView = this.view;
		this.host.settings.showPreview = this.showPreview;
		this.host.settings.showToolbar = this.showToolbar;
		void this.host.saveSettings();
	}

	// Only a size the user dragged to is remembered: the height the window grew to for one formula's
	// content is not a size to open every formula with.
	private rememberSize(dragged: { width?: number; height?: number }) {
		const settings = this.host.settings;
		if (!settings.rememberWindowSize) {
			return;
		}
		const width = Math.round(dragged.width ?? this.modalEl.offsetWidth);
		if (width > 200) {
			settings.windowWidth = width;
		}
		if (dragged.height !== undefined) {
			settings.windowHeight = Math.round(dragged.height);
		} else if (settings.windowHeight <= 0) {
			settings.windowHeight = MIN_WINDOW_HEIGHT;
		}
		void this.host.saveSettings();
	}

	// ---------------------------------------------------------------- history

	private scheduleHistory() {
		if (this.historyTimer !== null) {
			window.clearTimeout(this.historyTimer);
		}
		this.historyTimer = window.setTimeout(() => {
			this.historyTimer = null;
			this.recordHistory();
		}, 350);
	}

	private recordHistory(initial = false) {
		if (!initial && this.history[this.historyIndex] === this.latex) {
			return;
		}
		this.history = this.history.slice(0, this.historyIndex + 1);
		this.history.push(this.latex);
		if (this.history.length > HISTORY_LIMIT) {
			this.history.shift();
		}
		this.historyIndex = this.history.length - 1;
	}

	private undo() {
		if (this.historyTimer !== null) {
			window.clearTimeout(this.historyTimer);
			this.historyTimer = null;
			this.recordHistory();
		}
		if (this.historyIndex <= 0) {
			return;
		}
		this.historyIndex -= 1;
		this.setLatex(this.history[this.historyIndex]);
	}

	private redo() {
		if (this.historyIndex >= this.history.length - 1) {
			return;
		}
		this.historyIndex += 1;
		this.setLatex(this.history[this.historyIndex]);
	}

	private setLatex(latex: string) {
		this.latex = latex;
		this.latexValid = true;
		this.mfe?.setValue(this.inline ? latex : toEditorLatex(latex), { silenceNotifications: true });
		if (this.latexInput) {
			this.latexInput.value = latex;
		}
		this.setLatexStatus(null);
		this.schedulePreview();
		this.scheduleCalc();
	}

	// Puts LaTeX from a template, a favorite or a scan at the formula's cursor.
	insertLatex(latex: string) {
		const mfe = this.mfe;
		if (!mfe) {
			return;
		}
		insertIntoMathfield(mfe, latex);
		this.onMathfieldInput();
		this.focusWhenShown();
	}

	private async recognize() {
		const latex = await this.host.recognizeClipboardImage();
		if (latex) {
			this.insertLatex(latex);
		}
	}

	// ---------------------------------------------------------------- closing

	private async confirm() {
		if (this.busy) {
			return;
		}
		await this.flushLatexInput();
		if (!this.latexValid) {
			new Notice(t("notice.fixLatexFirst"));
			this.latexInput?.focus();
			return;
		}
		if (!this.target.isNew && !this.latex.trim() && this.target.remove) {
			await this.deleteFormula();
			return;
		}
		this.busy = true;
		try {
			const ok = await this.target.apply(this.latex, this.inline, this.calcArgument());
			if (ok) {
				this.closingConfirmed = true;
				this.close();
			}
		} catch (error) {
			console.error("MathLive Enhanced: couldn't save the formula", error);
			new Notice(t("notice.saveFailed"));
		} finally {
			this.busy = false;
		}
	}

	private async deleteFormula() {
		if (!this.target.remove) {
			return;
		}
		const yes = await confirmDialog(this.app, {
			title: t("confirm.deleteTitle"),
			message: t("confirm.deleteMessage"),
			confirm: t("common.delete"),
			danger: true,
		});
		if (!yes) {
			return;
		}
		if (await this.target.remove()) {
			this.closingConfirmed = true;
			this.close();
		}
	}

	// Reads LaTeX typed in the last moments, before the pause that would read it.
	private async flushLatexInput() {
		if (this.latexTimer !== null) {
			window.clearTimeout(this.latexTimer);
			this.latexTimer = null;
			await this.onLatexInput();
		}
	}

	private async cancel() {
		await this.flushLatexInput();
		if (this.changed && this.host.settings.confirmOnCancel) {
			const yes = await confirmDialog(this.app, {
				title: t("confirm.discardTitle"),
				message: t("confirm.discardMessage"),
				confirm: t("confirm.discard"),
				cancel: t("confirm.keepEditing"),
				danger: true,
			});
			if (!yes) {
				this.focusWhenShown();
				return;
			}
		}
		this.closingConfirmed = true;
		this.close();
	}

	// Closing by the window's ✕ or a click beside it counts as Cancel, so unsaved changes are asked
	// about first.
	close() {
		if (!this.closingConfirmed && this.changed && this.host.settings.confirmOnCancel) {
			void this.cancel();
			return;
		}
		super.close();
	}

	onClose() {
		void this.host.saveSettings();
		for (const timer of [this.historyTimer, this.previewTimer, this.latexTimer, this.calcTimer]) {
			if (timer !== null) {
				window.clearTimeout(timer);
			}
		}
		if (this.mfe) {
			closeMathfieldMenu(this.mfe);
		}
		if (this.escapeScope) {
			this.app.keymap.popScope(this.escapeScope);
		}
		try {
			window.mathVirtualKeyboard?.hide();
		} catch {
			// Its window has closed.
		}
		moveVirtualKeyboard(this.containerEl.doc.body);
		this.contentEl.empty();
	}

	// Obsidian focuses the window's first button as it opens, and MathLive can't take focus until
	// the window has finished appearing, so keep focusing the formula until it sticks. On opening,
	// the caret goes to the end: MathLive selects everything as it takes focus, and the first key
	// typed would replace the whole formula.
	private focusWhenShown(caretAtEnd = false) {
		const win = this.contentEl.win;
		const doc = this.contentEl.doc;
		const deadline = Date.now() + 1000;
		const tryFocus = () => {
			const target = this.view === "latex" ? this.latexInput : this.mfe;
			if (!target?.isConnected) {
				return;
			}
			if (doc.activeElement === target) {
				if (caretAtEnd && target === this.mfe && this.mfe) {
					this.mfe.position = this.mfe.lastOffset;
				}
				return;
			}
			const active = doc.activeElement;
			if (active && active !== doc.body && !this.modalEl.contains(active)) {
				return;
			}
			target.focus();
			// Once more after it took the focus, to put the caret at the end.
			if (Date.now() < deadline || doc.activeElement === target) {
				win.requestAnimationFrame(tryFocus);
			}
		};
		tryFocus();
	}
}
