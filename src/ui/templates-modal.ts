// Formula templates: a list by category with search, and the chosen template's formula, what each
// variable means, and when the formula applies. Insert puts a copy into the note or the editor
// window. The user's own templates can be added, edited and deleted; a built-in one is edited as a
// copy and can be restored.

import { Modal, Notice, setIcon, setTooltip, Setting } from "obsidian";
import { pick, t, type MessageKey } from "../i18n";
import type { PluginHost } from "../host";
import {
	type FormulaTemplate,
	formatVariableLines,
	isBuiltinCategory,
	parseVariableLines,
	toEditable,
	type UserTemplate,
} from "../templates/store";
import { confirmDialog, copyText, renderPreview } from "./common";

export function categoryLabel(category: string): string {
	return isBuiltinCategory(category) ? t(`templates.category.${category}` as MessageKey) : category === "custom" ? t("templates.category.custom") : category;
}

export class TemplatesModal extends Modal {
	private search = "";
	private category = "";
	private selected: string | null = null;
	private tabsEl?: HTMLElement;
	private listEl?: HTMLElement;
	private detailEl?: HTMLElement;
	private restoreButton?: HTMLElement;

	constructor(
		private readonly host: PluginHost,
		private readonly onInsert: (latex: string) => void,
		private readonly options: { onOpenInEditor?: (latex: string) => void; onCalculate?: (template: FormulaTemplate) => void } = {}
	) {
		super(host.app);
	}

	onOpen() {
		this.modalEl.addClass("mle-list-modal", "mle-templates-modal");
		this.setTitle(t("templates.title"));
		const { contentEl } = this;
		const bar = contentEl.createDiv({ cls: "mle-list-bar" });
		const searchInput = bar.createEl("input", {
			cls: "mle-search",
			attr: { type: "search", placeholder: t("templates.searchPlaceholder"), "aria-label": t("templates.searchPlaceholder") },
		});
		searchInput.addEventListener("input", () => {
			this.search = searchInput.value;
			this.renderList();
		});
		const actions = bar.createDiv({ cls: "mle-list-actions" });
		const add = actions.createEl("button", { cls: "clickable-icon mle-tool-button", attr: { type: "button", "aria-label": t("templates.add") } });
		setIcon(add, "plus");
		setTooltip(add, t("templates.add"));
		add.addEventListener("click", () => this.openForm(null));
		this.restoreButton = actions.createEl("button", { cls: "mle-link-button", text: t("templates.restore"), attr: { type: "button" } });
		this.restoreButton.addEventListener("click", () => void (async () => {
			await this.host.templates.restoreBuiltins();
			new Notice(t("templates.restored"));
			this.refresh();
		})());

		this.tabsEl = contentEl.createDiv({ cls: "mle-category-tabs", attr: { role: "tablist" } });
		const panes = contentEl.createDiv({ cls: "mle-template-panes" });
		this.listEl = panes.createDiv({ cls: "mle-template-list", attr: { role: "listbox" } });
		this.detailEl = panes.createDiv({ cls: "mle-template-detail" });
		this.refresh();
		window.setTimeout(() => searchInput.focus(), 0);
	}

	private refresh() {
		this.restoreButton?.toggle(this.host.templates.hiddenCount() > 0);
		this.renderTabs();
		this.renderList();
	}

	private renderTabs() {
		const tabs = this.tabsEl;
		if (!tabs) {
			return;
		}
		tabs.empty();
		const categories = ["", ...this.host.templates.categories()];
		if (this.category && !categories.includes(this.category)) {
			this.category = "";
		}
		for (const category of categories) {
			const tab = tabs.createEl("button", {
				cls: "mle-category-tab",
				text: category ? categoryLabel(category) : t("templates.all"),
				attr: { type: "button", role: "tab", "data-category": category || "all" },
			});
			tab.toggleClass("is-active", category === this.category);
			tab.addEventListener("click", () => {
				this.category = category;
				this.renderTabs();
				this.renderList();
			});
		}
	}

	private renderList() {
		const list = this.listEl;
		if (!list) {
			return;
		}
		list.empty();
		const templates = this.host.templates.search(this.search, this.category || undefined);
		if (templates.length === 0) {
			list.createDiv({ cls: "mle-empty", text: t("templates.noMatch") });
			this.renderDetail(null);
			return;
		}
		if (!this.selected || !templates.some((template) => template.id === this.selected)) {
			this.selected = templates[0].id;
		}
		for (const template of templates) {
			const row = list.createDiv({
				cls: "mle-template-row",
				attr: { role: "option", tabindex: "0", "data-id": template.id, "aria-selected": template.id === this.selected ? "true" : "false" },
			});
			row.toggleClass("is-selected", template.id === this.selected);
			const name = row.createDiv({ cls: "mle-template-name" });
			name.createSpan({ text: pick(template.name) });
			if (!template.builtin) {
				name.createSpan({ cls: "mle-badge", text: t("templates.mine") });
			}
			if (!this.category) {
				row.createDiv({ cls: "mle-template-category", text: categoryLabel(template.category) });
			}
			const select = () => {
				this.selected = template.id;
				for (const each of Array.from(list.children)) {
					const isThis = (each as HTMLElement).dataset.id === template.id;
					each.toggleClass("is-selected", isThis);
					each.setAttribute("aria-selected", isThis ? "true" : "false");
				}
				this.renderDetail(template);
			};
			row.addEventListener("click", select);
			row.addEventListener("dblclick", () => this.insert(template));
			row.addEventListener("keydown", (event) => {
				if (event.key === "Enter") {
					this.insert(template);
				} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const next = (event.key === "ArrowDown" ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
					next?.focus();
					next?.click();
				}
			});
		}
		this.renderDetail(templates.find((template) => template.id === this.selected) ?? null);
	}

	private renderDetail(template: FormulaTemplate | null) {
		const detail = this.detailEl;
		if (!detail) {
			return;
		}
		detail.empty();
		if (!template) {
			return;
		}
		detail.createEl("h3", { cls: "mle-detail-title", text: pick(template.name) });
		renderPreview(detail.createDiv({ cls: "mle-detail-preview" }), template.latex, true);
		const description = pick(template.description);
		if (description) {
			detail.createEl("p", { cls: "mle-detail-desc", text: description });
		}
		if (template.variables.length > 0) {
			detail.createDiv({ cls: "mle-detail-heading", text: t("templates.variables") });
			const table = detail.createEl("table", { cls: "mle-variable-table" });
			const head = table.createEl("thead").createEl("tr");
			head.createEl("th", { text: t("templates.symbol") });
			head.createEl("th", { text: t("templates.meaning") });
			head.createEl("th", { text: t("templates.unit") });
			const body = table.createEl("tbody");
			for (const variable of template.variables) {
				const row = body.createEl("tr");
				renderPreview(row.createEl("td", { cls: "mle-variable-symbol" }), variable.symbol);
				row.createEl("td", { text: pick(variable.meaning) });
				const unit = row.createEl("td", { cls: "mle-variable-unit" });
				if (variable.unit) {
					renderPreview(unit, variable.unit);
				} else {
					unit.setText("—");
				}
			}
		}
		const conditions = pick(template.conditions);
		if (conditions) {
			detail.createDiv({ cls: "mle-detail-heading", text: t("templates.conditions") });
			detail.createDiv({ cls: "mle-detail-conditions", text: conditions });
		}
		const latex = detail.createEl("details", { cls: "mle-detail-latex" });
		latex.createEl("summary", { text: "LaTeX" });
		latex.createEl("code", { text: template.latex });

		const buttons = detail.createDiv({ cls: "mle-detail-buttons" });
		const insert = buttons.createEl("button", { cls: "mod-cta mle-insert-button", text: t("common.insert"), attr: { type: "button" } });
		insert.addEventListener("click", () => this.insert(template));
		if (this.options.onCalculate) {
			const calc = buttons.createEl("button", { cls: "mle-calc-insert-button", text: t("templates.insertCalc"), attr: { type: "button" } });
			calc.addEventListener("click", () => {
				this.close();
				this.options.onCalculate?.(template);
			});
		}
		if (this.options.onOpenInEditor) {
			const open = buttons.createEl("button", { text: t("templates.openInEditor"), attr: { type: "button" } });
			open.addEventListener("click", () => {
				this.close();
				this.options.onOpenInEditor?.(template.latex);
			});
		}
		const more = buttons.createDiv({ cls: "mle-detail-more" });
		const tool = (icon: string, label: string, onClick: () => void | Promise<void>) => {
			const button = more.createEl("button", { cls: "clickable-icon mle-tool-button", attr: { type: "button", "aria-label": label } });
			setIcon(button, icon);
			setTooltip(button, label);
			button.addEventListener("click", () => void onClick());
		};
		tool("star", t("templates.addFavorite"), () => this.host.addFavorite(template.latex));
		tool("clipboard-copy", t("editor.copyLatex"), () => void copyText(template.latex));
		tool("copy-plus", t("common.duplicate"), async () => {
			const copy = await this.host.templates.duplicate(template.id, t("common.copySuffix"));
			this.selected = copy?.id ?? this.selected;
			this.refresh();
		});
		tool("pencil", template.builtin ? t("templates.editCopy") : t("common.edit"), () => this.openForm(template));
		tool("trash-2", template.builtin ? t("templates.hide") : t("common.delete"), async () => {
			const yes = await confirmDialog(this.app, {
				title: template.builtin ? t("templates.hideTitle") : t("templates.deleteTitle"),
				message: template.builtin ? t("templates.hideMessage", { name: pick(template.name) }) : t("templates.deleteMessage", { name: pick(template.name) }),
				confirm: template.builtin ? t("templates.hide") : t("common.delete"),
				danger: true,
			});
			if (yes) {
				await this.host.templates.remove(template.id);
				this.selected = null;
				this.refresh();
			}
		});
	}

	private insert(template: FormulaTemplate) {
		this.close();
		this.onInsert(template.latex);
	}

	private openForm(template: FormulaTemplate | null) {
		new TemplateFormModal(this.host, template, async (input) => {
			const saved = template ? await this.host.templates.update(template.id, input) : await this.host.templates.addUser(input);
			this.selected = saved.id;
			this.refresh();
		}).open();
	}

	onClose() {
		this.contentEl.empty();
	}
}

export class TemplateFormModal extends Modal {
	constructor(
		private readonly host: PluginHost,
		private readonly template: FormulaTemplate | null,
		private readonly onSave: (input: Omit<UserTemplate, "id">) => Promise<void>
	) {
		super(host.app);
	}

	onOpen() {
		this.modalEl.addClass("mle-form-modal");
		this.setTitle(this.template ? (this.template.builtin ? t("templates.editCopyTitle") : t("templates.editTitle")) : t("templates.addTitle"));
		const input: Omit<UserTemplate, "id"> = this.template
			? toEditable(this.template)
			: { category: "custom", name: "", latex: "", description: "", variables: [], conditions: "", tags: [] };
		const { contentEl } = this;
		if (this.template?.builtin) {
			contentEl.createEl("p", { cls: "mle-form-note", text: t("templates.builtinNote") });
		}
		const preview = contentEl.createDiv({ cls: "mle-form-preview" });
		const update = () => renderPreview(preview, input.latex || "\\square", true);
		update();
		new Setting(contentEl).setName(t("templates.fieldName")).addText((text) => text.setValue(input.name).onChange((value) => (input.name = value)));
		new Setting(contentEl).setName("LaTeX").addTextArea((text) => {
			text.setValue(input.latex).onChange((value) => {
				input.latex = value;
				update();
			});
			text.inputEl.addClass("mle-code-input");
			text.inputEl.rows = 3;
		});
		new Setting(contentEl)
			.setName(t("templates.fieldCategory"))
			.setDesc(t("templates.fieldCategoryDesc"))
			.addDropdown((dropdown) => {
				const options = new Set(["basic", "mechanical", "physics", "custom", ...this.host.templates.categories()]);
				if (input.category) {
					options.add(input.category);
				}
				for (const option of options) {
					dropdown.addOption(option, categoryLabel(option));
				}
				dropdown.setValue(input.category).onChange((value) => (input.category = value));
			})
			.addText((text) =>
				text.setPlaceholder(t("templates.fieldNewCategory")).onChange((value) => {
					if (value.trim()) {
						input.category = value.trim();
					}
				})
			);
		new Setting(contentEl).setName(t("templates.fieldDescription")).addTextArea((text) =>
			text.setValue(input.description).onChange((value) => (input.description = value))
		);
		new Setting(contentEl)
			.setName(t("templates.fieldVariables"))
			.setDesc(t("templates.fieldVariablesDesc"))
			.addTextArea((text) => {
				text.setValue(formatVariableLines(input.variables)).onChange((value) => (input.variables = parseVariableLines(value)));
				text.inputEl.rows = 5;
				text.inputEl.addClass("mle-code-input");
				text.setPlaceholder("\\sigma | 応力 | \\mathrm{MPa}");
			});
		new Setting(contentEl).setName(t("templates.fieldConditions")).addTextArea((text) =>
			text.setValue(input.conditions).onChange((value) => (input.conditions = value))
		);
		new Setting(contentEl).setName(t("favorites.fieldTags")).setDesc(t("favorites.fieldTagsDesc")).addText((text) =>
			text.setValue(input.tags.join(", ")).onChange((value) => (input.tags = value.split(/[,、]/)))
		);
		new Setting(contentEl)
			.addButton((button) => button.setButtonText(t("common.cancel")).onClick(() => this.close()))
			.addButton((button) =>
				button
					.setCta()
					.setButtonText(t("common.save"))
					.onClick(async () => {
						if (!input.latex.trim()) {
							new Notice(t("notice.emptyFormula"));
							return;
						}
						await this.onSave(input);
						new Notice(t("templates.saved"));
						this.close();
					})
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
