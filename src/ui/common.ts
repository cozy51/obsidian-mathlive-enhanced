// Small pieces shared by the plugin's windows: a yes/no question, formula previews drawn by
// Obsidian's own MathJax (the same drawing the note will show, and offline), and copying.

import { type App, finishRenderMath, loadMathJax, Modal, Notice, renderMath, Setting } from "obsidian";
import { t } from "../i18n";

export function confirmDialog(
	app: App,
	options: { title: string; message: string; confirm: string; cancel?: string; danger?: boolean }
): Promise<boolean> {
	return new Promise((resolve) => {
		let answered = false;
		const modal = new (class extends Modal {
			onOpen() {
				this.modalEl.addClass("mle-confirm-modal");
				this.setTitle(options.title);
				this.contentEl.createEl("p", { text: options.message });
				new Setting(this.contentEl)
					.addButton((button) =>
						button.setButtonText(options.cancel ?? t("common.cancel")).onClick(() => {
							answered = true;
							resolve(false);
							this.close();
						})
					)
					.addButton((button) => {
						button.setButtonText(options.confirm).onClick(() => {
							answered = true;
							resolve(true);
							this.close();
						});
						if (options.danger) {
							// setDestructive() needs Obsidian 1.13; the class works on every version.
							button.buttonEl.addClass("mod-warning");
						} else {
							button.setCta();
						}
					});
			}
			onClose() {
				this.contentEl.empty();
				if (!answered) {
					resolve(false);
				}
			}
		})(app);
		modal.open();
	});
}

// Drawn formulas by LaTeX, so a list or toolbar shown again doesn't draw them again.
const previewCache = new Map<string, HTMLElement>();
const PREVIEW_CACHE_LIMIT = 600;
let finishScheduled = false;

// Draws LaTeX into the element with Obsidian's MathJax. Never throws: LaTeX MathJax can't draw shows
// as plain text.
let mathJaxReady: Promise<void> | null = null;

function mathJaxLoaded(): boolean {
	return typeof (window as unknown as { MathJax?: { tex2chtml?: unknown } }).MathJax?.tex2chtml === "function";
}

// Obsidian loads MathJax the first time it draws a formula, which may not have happened yet when a
// window of this plugin opens (formulas in Live Preview are editors, not MathJax).
export function ensureMathJax(): Promise<void> {
	if (mathJaxLoaded()) {
		return Promise.resolve();
	}
	mathJaxReady ??= loadMathJax().catch((error) => {
		mathJaxReady = null;
		console.warn("MathLive Enhanced: couldn't load MathJax", error);
	});
	return mathJaxReady;
}

export function renderPreview(container: HTMLElement, latex: string, display = false) {
	container.empty();
	if (!mathJaxLoaded()) {
		// Draw it as soon as MathJax is there; until then the LaTeX stands in.
		const standIn = container.createSpan({ cls: "mle-preview-fallback", text: latex });
		void ensureMathJax().then(() => {
			// Unless something else was drawn there meanwhile.
			if (standIn.parentElement === container && mathJaxLoaded()) {
				renderPreview(container, latex, display);
			}
		});
		return;
	}
	const key = `${display ? "D" : "I"}${latex}`;
	const cached = previewCache.get(key);
	if (cached) {
		container.appendChild(cached.cloneNode(true));
		return;
	}
	try {
		const rendered = renderMath(latex, display);
		container.appendChild(rendered);
		if (previewCache.size >= PREVIEW_CACHE_LIMIT) {
			const first = previewCache.keys().next().value as string | undefined;
			if (first !== undefined) {
				previewCache.delete(first);
			}
		}
		previewCache.set(key, rendered.cloneNode(true) as HTMLElement);
		if (!finishScheduled) {
			finishScheduled = true;
			window.setTimeout(() => {
				finishScheduled = false;
				void finishRenderMath();
			}, 0);
		}
	} catch (error) {
		container.createSpan({ cls: "mle-preview-fallback", text: latex });
		console.warn("MathLive Enhanced: couldn't draw", latex, error);
	}
}

export function clearPreviewCache() {
	previewCache.clear();
}

// True when it was copied.
export async function copyText(text: string, message = t("notice.latexCopied")): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		new Notice(message);
		return true;
	} catch (error) {
		console.error("MathLive Enhanced: couldn't copy", error);
		new Notice(t("notice.copyFailed"));
		return false;
	}
}

// A labelled segmented switch, like [GUI | LaTeX | Both].
export function segmented<T extends string>(
	parent: HTMLElement,
	options: { value: T; label: string }[],
	current: T,
	onChange: (value: T) => void,
	cls = ""
): { set(value: T): void; el: HTMLElement } {
	const el = parent.createDiv({ cls: `mle-segmented ${cls}`.trim(), attr: { role: "radiogroup" } });
	const buttons = new Map<T, HTMLButtonElement>();
	const set = (value: T) => {
		for (const [key, button] of buttons) {
			button.toggleClass("is-active", key === value);
			button.setAttr("aria-checked", key === value ? "true" : "false");
		}
	};
	for (const option of options) {
		const button = el.createEl("button", { text: option.label, attr: { type: "button", role: "radio", "data-value": option.value } });
		button.addEventListener("click", () => {
			set(option.value);
			onChange(option.value);
		});
		buttons.set(option.value, button);
	}
	set(current);
	return { set, el };
}
