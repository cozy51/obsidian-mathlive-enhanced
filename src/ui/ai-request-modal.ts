// Asks what an AI should make or change, and copies that together with the context for the AI. What
// was written is kept on this device for the next time (Obsidian's local storage for this vault, not
// the settings, which may be synced); it goes nowhere but the clipboard.

import { type App, Modal, Platform } from "obsidian";
import { t } from "../i18n";
import { copyText } from "./common";

export type AiRequestKind = "new" | "fix";

const TEXTS = {
	new: { title: "sim.ai.askTitle", intro: "sim.ai.askIntro", label: "sim.ai.askLabel", placeholder: "sim.ai.askPlaceholder", copy: "sim.ai.copy", copied: "sim.ai.copied" },
	fix: { title: "sim.ai.fixTitle", intro: "sim.ai.fixIntro", label: "sim.ai.fixLabel", placeholder: "sim.ai.fixPlaceholder", copy: "sim.ai.copyFix", copied: "sim.ai.copiedFix" },
} as const;

const storageKey = (kind: AiRequestKind) => `mathlive-enhanced-ai-request-${kind}`;

export class AiRequestModal extends Modal {
	private area!: HTMLTextAreaElement;
	private copying = false;

	constructor(
		app: App,
		private readonly kind: AiRequestKind,
		// The whole text to copy, with the request in it.
		private readonly build: (request: string) => string
	) {
		super(app);
	}

	onOpen() {
		const texts = TEXTS[this.kind];
		this.modalEl.addClass("mle-ai-request-modal");
		this.setTitle(t(texts.title));
		const { contentEl } = this;
		contentEl.createEl("p", { cls: "mle-ai-request-intro", text: t(texts.intro) });
		const label = contentEl.createEl("label", { cls: "mle-ai-request-label", text: t(texts.label) });
		this.area = label.createEl("textarea", { cls: "mle-ai-request-text", attr: { rows: "8", placeholder: t(texts.placeholder) } });
		const saved: unknown = this.app.loadLocalStorage(storageKey(this.kind));
		this.area.value = typeof saved === "string" ? saved : "";

		const buttons = contentEl.createDiv({ cls: "mle-ai-request-buttons" });
		const clear = buttons.createEl("button", { cls: "mle-ai-request-clear", text: t("sim.ai.clear"), attr: { type: "button" } });
		buttons.createEl("button", { cls: "mle-ai-request-cancel", text: t("common.cancel"), attr: { type: "button" } }).addEventListener("click", () => this.close());
		const copy = buttons.createEl("button", { cls: "mod-cta mle-ai-request-copy", text: t(texts.copy), attr: { type: "button" } });
		if (!Platform.isMobile) {
			copy.createEl("kbd", { cls: "mle-kbd", text: Platform.isMacOS ? "⌘↵" : "Ctrl+Enter" });
		}
		const update = () => {
			clear.disabled = this.area.value === "";
			copy.disabled = this.area.value.trim() === "";
		};
		update();
		this.area.addEventListener("input", update);
		this.area.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
				event.preventDefault();
				void this.copy();
			}
		});
		clear.addEventListener("click", () => {
			this.area.value = "";
			update();
			this.area.focus();
		});
		copy.addEventListener("click", () => void this.copy());
		this.area.focus();
		this.area.setSelectionRange(this.area.value.length, this.area.value.length);
	}

	private async copy() {
		const request = this.area.value.trim();
		if (!request || this.copying) {
			return;
		}
		this.copying = true;
		try {
			// If it fails, the window stays open with the text in it.
			if (await copyText(this.build(request), t(TEXTS[this.kind].copied))) {
				this.close();
			}
		} finally {
			this.copying = false;
		}
	}

	onClose() {
		// Also when it was cancelled, so nothing written is lost.
		try {
			this.app.saveLocalStorage(storageKey(this.kind), this.area.value || null);
		} catch (error) {
			console.warn("MathLive Enhanced: couldn't keep the request", error);
		}
		this.contentEl.empty();
	}
}
