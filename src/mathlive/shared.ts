import type { MathfieldElement } from "mathlive";
import { type Menu, Notice } from "obsidian";
import { FONT_FILES } from "./fonts";
import { attachShorthands } from "../editor/shorthands";

// Loading MathLive, creating formula fields and keeping its one shared math keyboard working across
// windows. Taken from the original MathLive plugin (mathlive-shared.ts); its image scanning, which
// needed the cloud service, is gone.

type MathfieldElementCtor = typeof import("mathlive")["MathfieldElement"];
let mathfieldElementCtor: MathfieldElementCtor | null = null;
let mathliveLoadPromise: Promise<MathfieldElementCtor> | null = null;
const fontDocuments = new WeakSet<Document>();

// Registers MathLive's bundled fonts with the FontFace API. MathLive skips its own font
// loading because styles.css sets --ML__static-fonts.
export function registerMathliveFonts(doc: Document) {
	if (fontDocuments.has(doc)) {
		return;
	}
	fontDocuments.add(doc);

	for (const [family, source, styleName, weight] of FONT_FILES) {
		const face = new FontFace(family, `url("${source}") format("woff2")`, {
			display: "swap",
			style: styleName,
			weight,
		});
		doc.fonts.add(face);
	}
}

function shouldSuppressMathliveImportError(args: unknown[]): boolean {
	const [firstArg] = args;

	if (Array.isArray(firstArg)) {
		return firstArg.some(
			(entry) =>
				typeof entry === "string" &&
				(entry.includes("getFileUrl") ||
					entry.includes("node_modules/mathlive/dist/mathlive") ||
					// In a production build the stack only names the plugin's bundle.
					entry.includes("plugin:mathlive-enhanced"))
		);
	}

	if (typeof firstArg === "string") {
		return (
			firstArg.includes("Can't use relative paths to specify assets location") ||
			firstArg.includes('Invalid URL "./fonts"') ||
			firstArg.includes("source file location could not be determined")
		);
	}

	return false;
}

async function loadMathfieldElement(): Promise<MathfieldElementCtor> {
	if (mathfieldElementCtor) {
		return mathfieldElementCtor;
	}

	if (!mathliveLoadPromise) {
		const originalConsoleError = console.error;
		console.error = (...args: unknown[]) => {
			if (shouldSuppressMathliveImportError(args)) {
				return;
			}
			originalConsoleError(...args);
		};

		mathliveLoadPromise = import(
			/* webpackMode: "eager" */ "mathlive"
		)
			.then((mathliveModule) => {
				mathfieldElementCtor = mathliveModule.MathfieldElement;
				return mathfieldElementCtor;
			})
			.finally(() => {
				console.error = originalConsoleError;
			});
	}

	return mathliveLoadPromise;
}


export interface MathfieldConfig {
	initialValue: string;
	inline: boolean;
	id?: string;
	onInput?: (value: string) => void;
}

export async function ensureMathfieldElementRegistered(doc: Document = activeDocument) {
	const loaded = await loadMathfieldElement();
	registerMathliveFonts(doc);

	if (customElements.get("math-field") === undefined) {
		customElements.define("math-field", loaded);
	}

	// After the plugin is disabled and enabled again (or updated), the tag stays bound to the
	// class from the first load, and only that class can be constructed.
	const MathfieldElement = customElements.get("math-field") as MathfieldElementCtor;
	MathfieldElement.fontsDirectory = null;
	MathfieldElement.soundsDirectory = null;
	mathfieldElementCtor = MathfieldElement;
}


export function isMathliveLoaded(): boolean {
	return mathfieldElementCtor !== null;
}


// Shows a menu under the button that opened it. A formula with focus keeps Escape to itself, so
// listen for it before the formula does, or the menu can't be closed from the keyboard.
// `alignStart` lines the menu up with the button's left edge instead of starting at its right.
let shownMenu: Menu | null = null;

// Hides the menu showMenuBelow last opened, if it is still open. Obsidian hands a just-opened menu
// the keyboard a moment later, so an Escape pressed in between reaches the window under it.
export function hideShownMenu(): boolean {
	if (!shownMenu) {
		return false;
	}
	shownMenu.hide();
	return true;
}

export function showMenuBelow(menu: Menu, button: HTMLElement, alignStart = false) {
	const doc = button.doc;
	shownMenu = menu;
	const closeOnEscape = (event: KeyboardEvent) => {
		if (event.key !== "Escape") {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		menu.hide();
	};
	doc.addEventListener("keydown", closeOnEscape, true);
	button.setAttr("aria-expanded", "true");
	button.parentElement?.addClass("mle-menu-open");
	menu.onHide(() => {
		button.parentElement?.removeClass("mle-menu-open");
		if (shownMenu === menu) {
			shownMenu = null;
		}
		doc.removeEventListener("keydown", closeOnEscape, true);
		button.setAttr("aria-expanded", "false");
	});

	const rect = button.getBoundingClientRect();
	const width = alignStart ? undefined : rect.width;
	menu.showAtPosition({ x: rect.left, y: rect.bottom + (alignStart ? 4 : 0), width }, doc);
}

// MathLive has one virtual keyboard. When it moves to another container while it is showing, the
// space it made at the bottom of the old one stays behind, so close it first.
export function moveVirtualKeyboard(container: HTMLElement) {
	const keyboard = window.mathVirtualKeyboard;
	if (keyboard.container === container) {
		return;
	}
	if (keyboard.visible) {
		try {
			keyboard.hide();
		} catch (error) {
			// Its window has closed. Moving it still has to happen, or the keyboard button stops
			// working everywhere (#23): the move drops the old keyboard, and the next one is new.
			console.warn("MathLive: couldn't close the math keyboard", error);
		}
	}
	keyboard.container = container;
}

// MathLive's keyboard can't be closed once its window is gone, and then stops opening anywhere
// (#23). So move it back to the main window when a popout window closes.
export function releaseVirtualKeyboardFrom(doc: Document, mainContainer: HTMLElement) {
	if (window.mathVirtualKeyboard.container?.doc === doc) {
		moveVirtualKeyboard(mainContainer);
	}
}

type PopoutWindow = Window & { CSSStyleSheet: typeof CSSStyleSheet };
const cssText = (sheet: CSSStyleSheet) => Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");

// MathLive styles each formula with stylesheets made in the main window, which a popout window
// can't use, so formulas there drew without their layout: the ☰ button covered the keyboard
// button (#23). Formulas in a popout get copies made in that window.
let mathfieldCss: string[] | undefined;
const popoutStylesheets = new WeakMap<Window, CSSStyleSheet[]>();

function styleMathfieldInPopout(mfe: MathfieldElement) {
	const win = mfe.win as PopoutWindow;
	if (win === window || !mfe.shadowRoot || !mathfieldElementCtor) {
		return;
	}
	// A formula that was never in a popout still has MathLive's own stylesheets.
	mathfieldCss ??= Array.from(new mathfieldElementCtor().shadowRoot?.adoptedStyleSheets ?? [], cssText);
	let sheets = popoutStylesheets.get(win);
	if (!sheets) {
		sheets = mathfieldCss.map((css) => {
			const sheet = new win.CSSStyleSheet();
			sheet.replaceSync(css);
			return sheet;
		});
		popoutStylesheets.set(win, sheets);
	}
	mfe.shadowRoot.adoptedStyleSheets = sheets;
}

// On touch screens a full-line formula's buttons get a row of their own under it (styles.css).
// That makes the formula 100px tall, where MathLive stacks its keyboard and ☰ buttons, so keep
// them side by side on that row.
let togglesInRowSheet: CSSStyleSheet | undefined;

function keepTogglesInRow(mfe: MathfieldElement) {
	if (mfe.win !== window || !mfe.shadowRoot) {
		return;
	}
	if (!togglesInRowSheet) {
		togglesInRowSheet = new CSSStyleSheet();
		togglesInRowSheet.replaceSync(
			"@media (pointer: coarse) { .ML__toggles--vertical { flex-direction: row; align-items: flex-start; gap: 4px; } }"
		);
	}
	const sheets = mfe.shadowRoot.adoptedStyleSheets;
	if (!sheets.includes(togglesInRowSheet)) {
		mfe.shadowRoot.adoptedStyleSheets = [...sheets, togglesInRowSheet];
	}
}

// MathLive draws the tooltips of its keyboard and ☰ buttons with CSS inside the math-field, above
// the button, so inside a note the line above or the edge of the editor cuts them off. Hide those and
// show a tooltip that looks like Obsidian's, on top of everything. Obsidian's own tooltips can't be
// used: it finds what the pointer is over and when it leaves from events on the page, which only see
// the math-field, not the buttons inside it. The text is MathLive's, read on each hover, so it is in
// the language set for MathLive.
const TOGGLE_PARTS = ["virtual-keyboard-toggle", "menu-toggle"];
const TOOLTIP_DELAY = 700;
const TOOLTIP_GAP = 8;
let noToggleTooltipSheet: CSSStyleSheet | undefined;

function useObsidianTooltipsOnToggles(mfe: MathfieldElement) {
	const root = mfe.shadowRoot;
	if (!root || root.querySelector("[data-mle-tooltip]")) {
		return;
	}
	// A constructed sheet only works in the document that made it, so popout windows get their own.
	const win = mfe.win as Window & { CSSStyleSheet: typeof CSSStyleSheet };
	const sheet = win === window ? (noToggleTooltipSheet ??= new CSSStyleSheet()) : new win.CSSStyleSheet();
	if (sheet.cssRules.length === 0) {
		sheet.replaceSync(TOGGLE_PARTS.map((part) => `[part="${part}"]::after`).join(", ") + " { display: none !important; }");
	}
	if (!root.adoptedStyleSheets.includes(sheet)) {
		root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
	}

	let tooltip: HTMLElement | null = null;
	let timer: number | null = null;
	const hide = () => {
		if (timer !== null) {
			win.clearTimeout(timer);
			timer = null;
		}
		tooltip?.remove();
		tooltip = null;
	};
	const show = (toggle: HTMLElement) => {
		hide();
		const text = toggle.getAttribute("data-tooltip");
		if (!text || !toggle.isConnected) {
			return;
		}
		const doc = toggle.ownerDocument;
		tooltip = doc.body.createDiv({ cls: "tooltip mod-top mle-toggle-tooltip", text });
		tooltip.createDiv("tooltip-arrow");
		// Measure it at the top left corner, where nothing squeezes it, and keep that width.
		tooltip.setCssStyles({ left: "0px", top: "0px" });
		const target = toggle.getBoundingClientRect();
		const box = tooltip.getBoundingClientRect();
		tooltip.setCssStyles({ width: `${Math.ceil(box.width)}px` });
		const width = doc.body.clientWidth;
		// Obsidian's tooltip CSS centers the tooltip on `left`, so `left` is the middle of the button.
		const half = box.width / 2;
		const left = Math.min(Math.max(target.left + target.width / 2, TOOLTIP_GAP + half), width - half - TOOLTIP_GAP);
		let top = target.top - TOOLTIP_GAP - box.height;
		if (top < TOOLTIP_GAP) {
			// No room above: show it below instead.
			top = target.bottom + TOOLTIP_GAP;
			tooltip.removeClass("mod-top");
		}
		tooltip.setCssStyles({ left: `${left}px`, top: `${top}px` });
	};
	for (const part of TOGGLE_PARTS) {
		const toggle = root.querySelector<HTMLElement>(`[part="${part}"]`);
		if (!toggle) {
			continue;
		}
		toggle.dataset.mleTooltip = "";
		toggle.addEventListener("pointerenter", (event: PointerEvent) => {
			if (event.pointerType === "touch") {
				return;
			}
			hide();
			timer = win.setTimeout(() => {
				timer = null;
				show(toggle);
			}, TOOLTIP_DELAY);
		});
		toggle.addEventListener("pointerleave", hide);
		toggle.addEventListener("pointerdown", hide);
	}
	// The widget can be replaced while the pointer is on it (typing, a change to the note).
	mfe.addEventListener("unmount", hide);
}

// MathLive makes room for its keyboard by adding the keyboard's height to the main window's bottom
// padding, and puts back what was there when the keyboard closes. When a close is missed, the blank
// strip stays, and the next keyboard adds its height on top of it. So after every change, make the
// padding exactly the room the keyboard showing now needs, or none.
export function fitVirtualKeyboardSpace() {
	const keyboard = window.mathVirtualKeyboard as typeof window.mathVirtualKeyboard & {
		originalContainerBottomPadding?: string | null;
	};
	const body = window.document.body;
	keyboard.originalContainerBottomPadding = "";
	const plate = keyboard.visible && keyboard.container === body ? body.querySelector<HTMLElement>(".ML__keyboard .MLK__plate") : null;
	const space = plate ? `${Math.max(plate.offsetHeight - 1, 0)}px` : "";
	if (body.style.paddingBottom !== space) {
		body.style.paddingBottom = space;
	}
}

// The math keyboard's stylesheets go on the main window's document, so a keyboard shown in a
// popout window gets copies in that window's document.
export function styleVirtualKeyboardInPopout() {
	const keyboard = window.mathVirtualKeyboard;
	const doc = keyboard.container?.doc;
	const mainDoc = window.document;
	if (!keyboard.visible || !doc || doc === mainDoc) {
		return;
	}
	const win = doc.win as PopoutWindow;
	const present = new Set(Array.from(doc.adoptedStyleSheets, cssText));
	const copies: CSSStyleSheet[] = [];
	for (const sheet of mainDoc.adoptedStyleSheets) {
		const css = cssText(sheet);
		if (present.has(css)) {
			continue;
		}
		const copy = new win.CSSStyleSheet();
		copy.replaceSync(css);
		copies.push(copy);
		present.add(css);
	}
	if (copies.length > 0) {
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, ...copies];
	}
}

// On phones and tablets a tap on the math keyboard, above all on its 123 / abc / αβγ tabs, could
// take the focus from the formula, so the next key went nowhere. The keyboard's taps are watched in
// every window a formula is edited in, and a formula that loses the focus during one takes it back.
const KEYBOARD_TAP_MS = 800;
let lastKeyboardTap = 0;
const keyboardTapWatchers = new Map<Document, () => void>();

function watchKeyboardTaps(doc: Document) {
	if (keyboardTapWatchers.has(doc)) {
		return;
	}
	const onTap = (event: Event) => {
		const target = event.target as Element | null;
		if (!target?.closest?.(".ML__keyboard")) {
			return;
		}
		lastKeyboardTap = Date.now();
		// MathLive switches tabs on pointerdown. The touch and mouse events after it would move the
		// focus to the tab, which can't hold it.
		if (event.type !== "pointerdown" && target.closest("[data-layer]")) {
			event.preventDefault();
		}
	};
	const options = { capture: true, passive: false };
	for (const type of ["pointerdown", "touchstart", "mousedown"]) {
		doc.addEventListener(type, onTap, options);
	}
	keyboardTapWatchers.set(doc, () => {
		for (const type of ["pointerdown", "touchstart", "mousedown"]) {
			doc.removeEventListener(type, onTap, options);
		}
	});
}

// When the plugin unloads.
export function stopWatchingKeyboardTaps() {
	for (const stop of keyboardTapWatchers.values()) {
		stop();
	}
	keyboardTapWatchers.clear();
}

function keepFocusOnKeyboardTaps(mfe: MathfieldElement) {
	mfe.addEventListener("focus", () => watchKeyboardTaps(mfe.doc));
	mfe.addEventListener("blur", () => {
		if (Date.now() - lastKeyboardTap > KEYBOARD_TAP_MS || !window.mathVirtualKeyboard.visible || !mfe.isConnected) {
			return;
		}
		const selection = mfe.selection;
		mfe.focus();
		mfe.selection = selection;
	});
}

// MathLive reads shortcuts such as Ctrl+Z by the key's place on a US keyboard, so on a German
// keyboard Ctrl+Z redid and Ctrl+Y undid (#92). Undo, redo and select all, when their key types a
// different letter than the US key in that place, are handed to MathLive again as that letter's
// key. Keyboards that don't type Latin letters keep MathLive's US places, as other apps do.
const LETTER_SHORTCUTS = /^[azyAZY]$/;
function useTypedLettersForShortcuts(mfe: MathfieldElement) {
	mfe.addEventListener(
		"keydown",
		(event: KeyboardEvent) => {
			if (!event.isTrusted || !(event.ctrlKey || event.metaKey) || !LETTER_SHORTCUTS.test(event.key)) {
				return;
			}
			const typed = `Key${event.key.toUpperCase()}`;
			// MathLive's own text box inside the formula.
			const target = event.composedPath()[0] as HTMLElement | undefined;
			if (!/^Key[A-Z]$/.test(event.code) || event.code === typed || !target || target === mfe) {
				return;
			}

			event.preventDefault();
			event.stopImmediatePropagation();
			target.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: event.key,
					code: typed,
					ctrlKey: event.ctrlKey,
					metaKey: event.metaKey,
					altKey: event.altKey,
					shiftKey: event.shiftKey,
					repeat: event.repeat,
					bubbles: true,
					cancelable: true,
					composed: true,
				})
			);
		},
		true
	);
}

export function createMathfield(config: MathfieldConfig): MathfieldElement {
	if (!mathfieldElementCtor) {
		throw new Error("MathLive was not initialized before creating a math-field.");
	}

	const mfe = new mathfieldElementCtor();
	// styles.css targets this class, since the scorecard's CSS check rejects the math-field type selector.
	mfe.addClass("mle-field");
	if (config.id) {
		mfe.id = config.id;
	}
	mfe.defaultMode = config.inline ? "inline-math" : "math";
	mfe.value = config.initialValue;
	mfe.addEventListener("mount", () => {
		styleMathfieldInPopout(mfe);
		useObsidianTooltipsOnToggles(mfe);
		if (!config.inline && !config.id) {
			keepTogglesInRow(mfe);
		}
	});
	closeMenuFromOutside(mfe);
	switchTextModeWithQuote(mfe);
	attachShorthands(mfe);
	keepFocusOnKeyboardTaps(mfe);
	useTypedLettersForShortcuts(mfe);

	if (!config.inline) {
		// Enter starts a new line. MathLive does that itself inside \displaylines and environments
		// such as matrices; elsewhere it does nothing, and then the new line is added here. Adding
		// it after MathLive already had made every Enter after the first add two lines (#93).
		let valueBeforeEnter: string | null = null;
		const isPlainEnter = (event: KeyboardEvent) =>
			event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
		mfe.addEventListener(
			"keydown",
			(event: KeyboardEvent) => {
				valueBeforeEnter = isPlainEnter(event) ? mfe.value : null;
			},
			true
		);
		mfe.addEventListener("keydown", (event: KeyboardEvent) => {
			if (!isPlainEnter(event) || valueBeforeEnter === null) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			if (mfe.value === valueBeforeEnter) {
				mfe.executeCommand("addRowAfter");
			}
			valueBeforeEnter = null;
		});
	}

	if (config.onInput) {
		mfe.addEventListener("input", () => {
			config.onInput?.(mfe.value);
		});
	}

	return mfe;
}

// A formula drawn by MathLive for reading only: no caret, keyboard or menu. `set` changes it in
// place, cheaply enough for a slider. Until MathLive has loaded the LaTeX stands in.
export interface StaticMath {
	el: HTMLElement;
	set(latex: string): void;
}

export function createStaticMath(parent: HTMLElement, cls = ""): StaticMath {
	const el = parent.createDiv({ cls: `mle-static-math ${cls}`.trim() });
	let latex = "";
	let mfe: MathfieldElement | null = null;
	const build = () => {
		if (!mathfieldElementCtor || mfe) {
			return;
		}
		el.empty();
		const field = new mathfieldElementCtor();
		field.addClass("mle-field");
		field.readOnly = true;
		field.tabIndex = -1;
		field.mathVirtualKeyboardPolicy = "manual";
		field.value = latex;
		field.addEventListener("mount", () => styleMathfieldInPopout(field));
		el.appendChild(field);
		mfe = field;
	};
	if (mathfieldElementCtor) {
		build();
	} else {
		void ensureMathfieldElementRegistered().then(build, () => undefined);
	}
	return {
		el,
		set(next: string) {
			if (next === latex) {
				return;
			}
			latex = next;
			if (mfe) {
				mfe.setValue(next, { silenceNotifications: true });
			} else {
				el.setText(next);
			}
		},
	};
}

// MathLive puts an open ☰ or right-click menu inside a clear layer over the window, and removes
// both when the menu closes. A click on that layer is how MathLive itself closes the menu.
// Returns whether a menu was open.
export function closeMathfieldMenu(mfe: MathfieldElement): boolean {
	const layer = mfe.shadowRoot?.querySelector(".ui-menu-container")?.parentElement;
	layer?.dispatchEvent(new MouseEvent("click"));
	return Boolean(layer);
}

// Inside a note that layer only covers the formula, and once focus leaves the menu it doesn't hear
// Escape. So while a menu may be open, a click anywhere outside it or Escape closes it.
function closeMenuFromOutside(mfe: MathfieldElement) {
	let stop: (() => void) | null = null;
	const watch = () => {
		if (stop) {
			return;
		}
		const doc = mfe.doc;
		const onPointerDown = (event: PointerEvent) => {
			const path = event.composedPath();
			if (path.some((target) => (target as Element).classList?.contains("ui-menu-container"))) {
				return;
			}
			stop?.();
			// ☰ again closes the menu rather than opening it once more.
			const toggle = mfe.shadowRoot?.querySelector("[part=menu-toggle]");
			if (closeMathfieldMenu(mfe) && toggle && path.includes(toggle)) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") {
				return;
			}
			stop?.();
			// Only the menu closes, not the formula.
			if (closeMathfieldMenu(mfe)) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		doc.addEventListener("pointerdown", onPointerDown, true);
		doc.addEventListener("keydown", onKeyDown, true);
		stop = () => {
			doc.removeEventListener("pointerdown", onPointerDown, true);
			doc.removeEventListener("keydown", onKeyDown, true);
			stop = null;
		};
	};
	// MathLive stops these events inside the formula, so listen on the way in.
	mfe.addEventListener("pointerdown", watch, true);
	mfe.addEventListener("contextmenu", watch, true);
}


// Puts a formula at the cursor of a math field, or replaces it when the field is empty.
export function insertIntoMathfield(mathfield: MathfieldElement, latex: string) {
	if (!mathfield.value.trim()) {
		mathfield.value = latex;
		return;
	}
	mathfield.insert(latex, { insertionMode: "insertAfter", selectionMode: "after", format: "latex" });
}

// A notice with one button. Clicking the button closes the notice.
export function noticeWithButton(message: string, label: string, onClick: () => void, duration = 10000) {
	const notice = new Notice(message, duration);
	const button = notice.messageEl.createEl("button", { cls: "mle-notice-button", text: label });
	button.addEventListener("click", (event) => {
		event.stopPropagation();
		notice.hide();
		onClick();
	});
	return notice;
}

type MathliveModule = typeof import("mathlive");

let mathliveModule: MathliveModule | null = null;

async function loadModule(): Promise<MathliveModule> {
	if (!mathliveModule) {
		await loadMathfieldElement();
		mathliveModule = await import(/* webpackMode: "eager" */ "mathlive");
	}
	return mathliveModule;
}

// MathLive's syntax check, used before LaTeX typed by hand replaces the formula. Returns the first
// error's code, or null when the LaTeX is fine.
export async function latexError(latex: string): Promise<string | null> {
	const module = await loadModule();
	const errors = module.validateLatex(latex);
	return errors.length > 0 ? errors[0].code : null;
}


// " switches between math and text (for words, including Japanese, in a formula). MathLive does
// this only for US keyboard layouts; on others, such as the Japanese one, " would be typed as a
// character. Handled before MathLive sees the key, so it works the same on every layout.
function switchTextModeWithQuote(mfe: MathfieldElement) {
	mfe.addEventListener(
		"keydown",
		(event: KeyboardEvent) => {
			if (event.key !== '"' || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
				return;
			}
			const mode = mfe.mode;
			if (mode !== "math" && mode !== "text") {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			mfe.executeCommand(["switchMode", mode === "math" ? "text" : "math", "", ""]);
		},
		true
	);
}
