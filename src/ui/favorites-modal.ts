// Favorite formulas: search, filter by category, sort, insert with one click, and add, edit,
// duplicate, delete, reorder, export and import. Inserting copies the LaTeX, so the favorite stays
// as it was whatever happens to the inserted formula.

import { Modal, Notice, setIcon, setTooltip, Setting } from "obsidian";
import { t } from "../i18n";
import type { PluginHost } from "../host";
import { type Favorite, type FavoriteInput, type FavoriteSortMode, ImportError } from "../favorites/store";
import { confirmDialog, copyText, renderPreview } from "./common";

export class FavoritesModal extends Modal {
	private search = "";
	private category = "";
	private listEl?: HTMLElement;
	private recentEl?: HTMLElement;
	private categorySelect?: HTMLSelectElement;

	constructor(
		private readonly host: PluginHost,
		// What a click on Insert does: into the note at its cursor, or into the editor window.
		private readonly onInsert: (latex: string) => void,
		private readonly options: { pickOnly?: boolean } = {}
	) {
		super(host.app);
	}

	onOpen() {
		this.modalEl.addClass("mle-list-modal", "mle-favorites-modal");
		this.setTitle(t("favorites.title"));
		const { contentEl } = this;

		const bar = contentEl.createDiv({ cls: "mle-list-bar" });
		const searchInput = bar.createEl("input", {
			cls: "mle-search",
			attr: { type: "search", placeholder: t("favorites.searchPlaceholder"), "aria-label": t("favorites.searchPlaceholder") },
		});
		searchInput.addEventListener("input", () => {
			this.search = searchInput.value;
			this.renderList();
		});
		this.categorySelect = bar.createEl("select", { cls: "dropdown mle-category-select", attr: { "aria-label": t("favorites.category") } });
		this.categorySelect.addEventListener("change", () => {
			this.category = this.categorySelect?.value ?? "";
			this.renderList();
		});
		const sort = bar.createEl("select", { cls: "dropdown mle-sort-select", attr: { "aria-label": t("favorites.sort") } });
		const sorts: [FavoriteSortMode, string][] = [
			["manual", t("favorites.sortManual")],
			["frequent", t("favorites.sortFrequent")],
			["recent", t("favorites.sortRecent")],
			["name", t("favorites.sortName")],
		];
		for (const [value, label] of sorts) {
			sort.createEl("option", { value, text: label });
		}
		sort.value = this.host.settings.favoriteSort;
		sort.addEventListener("change", () => {
			this.host.settings.favoriteSort = sort.value as FavoriteSortMode;
			void this.host.saveSettings();
			this.renderList();
		});

		const actions = bar.createDiv({ cls: "mle-list-actions" });
		this.toolButton(actions, "plus", t("favorites.add"), () =>
			new FavoriteFormModal(this.host, null, async (input) => {
				await this.host.favorites.add(input);
				this.refresh();
			}).open()
		);
		if (!this.options.pickOnly) {
			this.toolButton(actions, "download", t("favorites.export"), () => void this.exportFavorites());
			this.toolButton(actions, "upload", t("favorites.import"), () => this.importFavorites());
		}

		this.recentEl = contentEl.createDiv({ cls: "mle-recent" });
		this.listEl = contentEl.createDiv({ cls: "mle-list", attr: { role: "list" } });
		this.refresh();
		window.setTimeout(() => searchInput.focus(), 0);
	}

	private toolButton(parent: HTMLElement, icon: string, label: string, onClick: () => void | Promise<void>) {
		const button = parent.createEl("button", { cls: "clickable-icon mle-tool-button", attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", () => void onClick());
		return button;
	}

	private refresh() {
		this.renderCategories();
		this.renderRecent();
		this.renderList();
	}

	private renderCategories() {
		const select = this.categorySelect;
		if (!select) {
			return;
		}
		select.empty();
		select.createEl("option", { value: "", text: t("favorites.allCategories") });
		for (const category of this.host.favorites.categories()) {
			select.createEl("option", { value: category, text: category });
		}
		if (this.category && !this.host.favorites.categories().includes(this.category)) {
			this.category = "";
		}
		select.value = this.category;
	}

	private renderRecent() {
		const el = this.recentEl;
		if (!el) {
			return;
		}
		el.empty();
		const recent = this.host.favorites.recent(this.host.settings.recentLimit);
		if (recent.length === 0) {
			el.hide();
			return;
		}
		el.show();
		el.createDiv({ cls: "mle-recent-label", text: t("favorites.recent") });
		const row = el.createDiv({ cls: "mle-recent-row" });
		for (const favorite of recent) {
			const chip = row.createEl("button", { cls: "mle-recent-chip", attr: { type: "button", "aria-label": favorite.name } });
			setTooltip(chip, favorite.name);
			renderPreview(chip, favorite.latex);
			chip.addEventListener("click", () => void this.insert(favorite));
		}
	}

	private renderList() {
		const list = this.listEl;
		if (!list) {
			return;
		}
		list.empty();
		const favorites = this.host.favorites.query({ text: this.search, category: this.category, sort: this.host.settings.favoriteSort });
		if (favorites.length === 0) {
			list.createDiv({
				cls: "mle-empty",
				text: this.host.favorites.all().length === 0 ? t("favorites.empty") : t("favorites.noMatch"),
			});
			return;
		}
		const manual = this.host.settings.favoriteSort === "manual" && !this.search && !this.category;
		for (const favorite of favorites) {
			this.renderItem(list, favorite, manual);
		}
	}

	private renderItem(list: HTMLElement, favorite: Favorite, canReorder: boolean) {
		const item = list.createDiv({ cls: "mle-list-item", attr: { role: "listitem", "data-id": favorite.id } });
		const main = item.createDiv({ cls: "mle-list-main" });
		main.addEventListener("click", () => void this.insert(favorite));
		setTooltip(main, t("favorites.clickToInsert"));
		const head = main.createDiv({ cls: "mle-list-head" });
		head.createSpan({ cls: "mle-list-name", text: favorite.name });
		if (favorite.category) {
			head.createSpan({ cls: "mle-badge", text: favorite.category });
		}
		for (const tag of favorite.tags) {
			head.createSpan({ cls: "mle-tag", text: `#${tag}` });
		}
		if (favorite.useCount > 0) {
			head.createSpan({ cls: "mle-list-count", text: t("favorites.useCount", { count: favorite.useCount }) });
		}
		renderPreview(main.createDiv({ cls: "mle-list-preview" }), favorite.latex, true);
		if (favorite.description) {
			main.createDiv({ cls: "mle-list-desc", text: favorite.description });
		}

		const buttons = item.createDiv({ cls: "mle-list-buttons" });
		const insert = buttons.createEl("button", { cls: "mod-cta mle-insert-button", text: t("common.insert"), attr: { type: "button" } });
		insert.addEventListener("click", () => void this.insert(favorite));
		this.toolButton(buttons, "pencil", t("common.edit"), () =>
			new FavoriteFormModal(this.host, favorite, async (input) => {
				await this.host.favorites.update(favorite.id, input);
				this.refresh();
			}).open()
		);
		this.toolButton(buttons, "copy-plus", t("common.duplicate"), async () => {
			await this.host.favorites.duplicate(favorite.id, t("common.copySuffix"));
			this.refresh();
		});
		this.toolButton(buttons, "clipboard-copy", t("editor.copyLatex"), () => void copyText(favorite.latex));
		if (canReorder) {
			this.toolButton(buttons, "arrow-up", t("common.moveUp"), async () => {
				await this.host.favorites.move(favorite.id, -1);
				this.renderList();
			});
			this.toolButton(buttons, "arrow-down", t("common.moveDown"), async () => {
				await this.host.favorites.move(favorite.id, 1);
				this.renderList();
			});
		}
		this.toolButton(buttons, "trash-2", t("common.delete"), async () => {
			const yes = await confirmDialog(this.app, {
				title: t("favorites.deleteTitle"),
				message: t("favorites.deleteMessage", { name: favorite.name }),
				confirm: t("common.delete"),
				danger: true,
			});
			if (yes) {
				await this.host.favorites.remove(favorite.id);
				this.refresh();
			}
		});
	}

	private async insert(favorite: Favorite) {
		await this.host.favorites.markUsed(favorite.id);
		this.close();
		this.onInsert(favorite.latex);
	}

	private async exportFavorites() {
		const json = this.host.favorites.exportJson();
		const folder = this.app.fileManager.getNewFileParent("").path;
		const stamp = new Date().toISOString().slice(0, 10);
		let path = `${folder === "/" ? "" : `${folder}/`}mathlive-enhanced-favorites-${stamp}.json`;
		for (let n = 2; this.app.vault.getAbstractFileByPath(path); n += 1) {
			path = path.replace(/(-\d+)?\.json$/, `-${n}.json`);
		}
		try {
			await this.app.vault.create(path, json);
			new Notice(t("favorites.exported", { path }));
		} catch (error) {
			console.error("MathLive Enhanced: export failed", error);
			await copyText(json, t("favorites.exportCopied"));
		}
	}

	private importFavorites() {
		const input = this.contentEl.createEl("input", { attr: { type: "file", accept: ".json,application/json" }, cls: "mle-hidden-input" });
		input.addEventListener("change", () => void (async () => {
			const file = input.files?.[0];
			input.remove();
			if (!file) {
				return;
			}
			try {
				const result = await this.host.favorites.importJson(await file.text());
				new Notice(t("favorites.imported", { added: result.added, skipped: result.skipped }));
				this.refresh();
			} catch (error) {
				new Notice(error instanceof ImportError ? t("favorites.importInvalid") : t("favorites.importFailed"));
			}
		})());
		input.click();
	}

	onClose() {
		this.contentEl.empty();
	}
}

// Add or edit a favorite: name, LaTeX (with a preview), category, description and tags.
export class FavoriteFormModal extends Modal {
	constructor(
		private readonly host: PluginHost,
		private readonly favorite: Favorite | null,
		private readonly onSave: (input: FavoriteInput) => Promise<void>,
		private readonly initialLatex = ""
	) {
		super(host.app);
	}

	onOpen() {
		this.modalEl.addClass("mle-form-modal");
		this.setTitle(this.favorite ? t("favorites.editTitle") : t("favorites.addTitle"));
		const input: FavoriteInput = {
			name: this.favorite?.name ?? "",
			latex: this.favorite?.latex ?? this.initialLatex,
			category: this.favorite?.category ?? "",
			description: this.favorite?.description ?? "",
			tags: [...(this.favorite?.tags ?? [])],
		};
		const { contentEl } = this;
		const preview = contentEl.createDiv({ cls: "mle-form-preview" });
		const updatePreview = () => renderPreview(preview, input.latex || "\\square", true);
		updatePreview();

		new Setting(contentEl).setName(t("favorites.fieldName")).addText((text) =>
			text
				.setPlaceholder(t("favorites.fieldNamePlaceholder"))
				.setValue(input.name)
				.onChange((value) => (input.name = value))
		);
		new Setting(contentEl).setName(t("favorites.fieldLatex")).addTextArea((text) => {
			text.setValue(input.latex).onChange((value) => {
				input.latex = value;
				updatePreview();
			});
			text.inputEl.addClass("mle-code-input");
			text.inputEl.rows = 3;
		});
		const categories = this.host.favorites.categories();
		new Setting(contentEl).setName(t("favorites.fieldCategory")).setDesc(categories.length ? t("favorites.fieldCategoryDesc", { list: categories.join("、") }) : "").addText((text) =>
			text
				.setPlaceholder(t("favorites.fieldCategoryPlaceholder"))
				.setValue(input.category)
				.onChange((value) => (input.category = value))
		);
		new Setting(contentEl).setName(t("favorites.fieldDescription")).addTextArea((text) =>
			text.setValue(input.description).onChange((value) => (input.description = value))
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
						new Notice(this.favorite ? t("favorites.saved") : t("favorites.added", { name: input.name || input.latex.slice(0, 30) }));
						this.close();
					})
			);
	}

	onClose() {
		this.contentEl.empty();
	}
}
