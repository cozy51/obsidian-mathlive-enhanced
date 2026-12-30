// A short guide: how to write formulas without knowing LaTeX, the keys that help, and where the
// plugin's features are. Works offline; nothing is looked up online.

import { Modal, Platform } from "obsidian";
import { t, type MessageKey } from "../i18n";
import { renderPreview } from "./common";

const SECTIONS: { title: MessageKey; items: MessageKey[] }[] = [
	{ title: "help.startTitle", items: ["help.start1", "help.start2", "help.start3", "help.start4"] },
	{ title: "help.editTitle", items: ["help.edit1", "help.edit2", "help.edit3", "help.edit4", "help.edit5"] },
	{ title: "help.windowTitle", items: ["help.window1", "help.window2", "help.window3", "help.window4", "help.window5"] },
	{ title: "help.featuresTitle", items: ["help.features1", "help.features2", "help.features3", "help.features4"] },
	{ title: "help.calcTitle", items: ["help.calc1", "help.calc2", "help.calc3", "help.calc4"] },
	{ title: "help.simTitle", items: ["help.sim1", "help.sim2", "help.sim3", "help.sim4", "help.sim5"] },
	{ title: "help.storageTitle", items: ["help.storage1", "help.storage2"] },
];

// What to type in a formula, and what it becomes.
const TYPING: [string, string, MessageKey][] = [
	["/", "\\frac{a}{b}", "help.typeFraction"],
	["^", "x^{2}", "help.typePower"],
	["_", "x_{i}", "help.typeIndex"],
	["sqrt", "\\sqrt{x}", "help.typeSqrt"],
	["alpha", "\\alpha", "help.typeGreek"],
	["sum", "\\sum", "help.typeSum"],
	["int", "\\int", "help.typeIntegral"],
	["<=", "\\le", "help.typeLe"],
	["->", "\\to", "help.typeArrow"],
	['"', "\\text{あ}", "help.typeText"],
];

export class HelpModal extends Modal {
	onOpen() {
		this.modalEl.addClass("mle-help-modal");
		this.setTitle(t("help.title"));
		const { contentEl } = this;
		contentEl.createEl("p", { cls: "mle-help-intro", text: t("help.intro") });

		contentEl.createEl("h3", { text: t("help.typingTitle") });
		const table = contentEl.createEl("table", { cls: "mle-help-table" });
		const head = table.createEl("thead").createEl("tr");
		head.createEl("th", { text: t("help.typeKey") });
		head.createEl("th", { text: t("help.typeResult") });
		head.createEl("th", { text: t("help.typeMeaning") });
		const body = table.createEl("tbody");
		for (const [keys, latex, meaning] of TYPING) {
			const row = body.createEl("tr");
			row.createEl("td").createEl("kbd", { text: keys });
			renderPreview(row.createEl("td"), latex);
			row.createEl("td", { text: t(meaning) });
		}

		for (const section of SECTIONS) {
			contentEl.createEl("h3", { text: t(section.title) });
			const list = contentEl.createEl("ul");
			for (const item of section.items) {
				list.createEl("li", { text: t(item, { mod: Platform.isMacOS ? "Cmd" : "Ctrl" }) });
			}
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}
