// Simulation templates: a list with search, and the chosen one running. Insert puts a copy into the
// note; "edit and insert" opens it in the editor window first. The user's own templates are kept in
// the plugin's settings.

import { Modal, Notice, setIcon, setTooltip } from "obsidian";
import { type MessageKey, t } from "../i18n";
import type { NumberFormat } from "../calc/format";
import { SIMULATION_CATEGORIES, type SimulationTemplate, type SimulationTemplateStore, starterSimulation } from "../simulation/templates";
import { confirmDialog } from "./common";
import type { SimulationEditorHost } from "./sim-editor-modal";
import { SimulationEditorModal } from "./sim-editor-modal";
import { SimulationView } from "./sim-view";

export interface SimulationTemplatesHost extends SimulationEditorHost {
	simulationTemplates: SimulationTemplateStore;
	numberFormat(): NumberFormat;
}

export class SimulationTemplatesModal extends Modal {
	private search = "";
	private category = "";
	private selected: string | null = null;
	private tabsEl!: HTMLElement;
	private listEl!: HTMLElement;
	private detailEl!: HTMLElement;
	private view: SimulationView | null = null;

	constructor(
		private readonly host: SimulationTemplatesHost,
		private readonly onInsert: (source: string) => void,
		private readonly onEdit: (source: string) => void
	) {
		super(host.app);
	}

	onOpen() {
		this.modalEl.addClass("mle-list-modal", "mle-templates-modal", "mle-sim-templates-modal");
		this.setTitle(t("sim.templates.title"));
		const { contentEl } = this;
		const bar = contentEl.createDiv({ cls: "mle-list-bar" });
		const search = bar.createEl("input", {
			cls: "mle-search",
			attr: { type: "search", placeholder: t("templates.searchPlaceholder"), "aria-label": t("templates.searchPlaceholder") },
		});
		search.addEventListener("input", () => {
			this.search = search.value;
			this.renderList();
		});
		this.tool(bar.createDiv({ cls: "mle-list-actions" }), "plus", t("sim.templates.add"), () => this.edit(starterSimulation(), null));
		this.tabsEl = contentEl.createDiv({ cls: "mle-category-tabs", attr: { role: "tablist" } });
		const panes = contentEl.createDiv({ cls: "mle-template-panes" });
		this.listEl = panes.createDiv({ cls: "mle-template-list", attr: { role: "listbox" } });
		this.detailEl = panes.createDiv({ cls: "mle-template-detail" });
		this.renderTabs();
		this.renderList();
		window.setTimeout(() => search.focus(), 0);
	}

	private tool(parent: HTMLElement, icon: string, label: string, run: () => void) {
		const button = parent.createEl("button", { cls: "clickable-icon mle-tool-button", attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", run);
	}

	private renderTabs() {
		this.tabsEl.empty();
		for (const category of ["", ...SIMULATION_CATEGORIES, "custom"]) {
			const tab = this.tabsEl.createEl("button", {
				cls: "mle-category-tab",
				text: category ? t(`sim.templates.${category}` as MessageKey) : t("templates.all"),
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
		list.empty();
		const templates = this.host.simulationTemplates.search(this.search, this.category || undefined);
		if (templates.length === 0) {
			list.createDiv({ cls: "mle-empty", text: this.category === "custom" && !this.search ? t("sim.templates.noneYet") : t("templates.noMatch") });
			this.renderDetail(null);
			return;
		}
		if (!templates.some((template) => template.id === this.selected)) {
			this.selected = templates[0].id;
		}
		for (const template of templates) {
			const chosen = template.id === this.selected;
			const row = list.createDiv({
				cls: "mle-template-row",
				attr: { role: "option", tabindex: "0", "data-id": template.id, "aria-selected": chosen ? "true" : "false" },
			});
			row.toggleClass("is-selected", chosen);
			const name = row.createDiv({ cls: "mle-template-name" });
			name.createSpan({ text: template.title || t("sim.untitled") });
			if (!template.builtin) {
				name.createSpan({ cls: "mle-badge", text: t("templates.mine") });
			}
			const select = () => {
				if (this.selected === template.id) {
					return;
				}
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

	private renderDetail(template: SimulationTemplate | null) {
		this.view?.destroy();
		this.view = null;
		const detail = this.detailEl;
		detail.empty();
		if (!template) {
			return;
		}
		this.view = new SimulationView(detail.createDiv({ cls: "mle-sim-preview" }), { format: () => this.host.numberFormat() });
		this.view.load(template.source, { values: new Map(), collapsed: false });
		const buttons = detail.createDiv({ cls: "mle-detail-buttons" });
		buttons.createEl("button", { cls: "mod-cta mle-insert-button", text: t("common.insert"), attr: { type: "button" } }).addEventListener("click", () => this.insert(template));
		buttons.createEl("button", { cls: "mle-sim-edit-insert", text: t("sim.templates.editInsert"), attr: { type: "button" } }).addEventListener("click", () => {
			this.close();
			this.onEdit(template.source);
		});
		const more = buttons.createDiv({ cls: "mle-detail-more" });
		this.tool(more, "copy-plus", t("common.duplicate"), () => void (async () => {
			const copy = await this.host.simulationTemplates.duplicate(template, t("common.copySuffix"));
			this.show(copy.id);
		})());
		this.tool(more, "pencil", template.builtin ? t("templates.editCopy") : t("common.edit"), () => this.edit(template.source, template.builtin ? null : template.id));
		if (!template.builtin) {
			this.tool(more, "trash-2", t("common.delete"), () => void (async () => {
				const yes = await confirmDialog(this.app, {
					title: t("templates.deleteTitle"),
					message: t("templates.deleteMessage", { name: template.title || t("sim.untitled") }),
					confirm: t("common.delete"),
					danger: true,
				});
				if (yes) {
					await this.host.simulationTemplates.remove(template.id);
					this.selected = null;
					this.renderList();
				}
			})());
		}
	}

	private show(id: string) {
		this.selected = id;
		this.category = "custom";
		this.renderTabs();
		this.renderList();
		this.listEl.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
	}

	private edit(source: string, id: string | null) {
		new SimulationEditorModal(this.host, {
			source,
			title: t("sim.templates.editTitle"),
			saveText: t("common.save"),
			changed: false,
			onSave: async (next) => {
				if (id) {
					await this.host.simulationTemplates.update(id, next);
				} else {
					id = (await this.host.simulationTemplates.add(next)).id;
				}
				new Notice(t("templates.saved"));
				this.show(id);
				return true;
			},
		}).open();
	}

	private insert(template: SimulationTemplate) {
		this.close();
		this.onInsert(template.source);
	}

	onClose() {
		this.view?.destroy();
		this.view = null;
		this.contentEl.empty();
	}
}
