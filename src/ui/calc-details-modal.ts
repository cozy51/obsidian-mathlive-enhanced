// A calculation's details, kept out of the note: every variable's description, value, unit and
// where its value comes from, and how each result is shown (unit, description). Opened from the
// calculation's "⋯" menu; changes are written to the note's calculation block as they are made.

import { type App, Modal } from "obsidian";
import { t } from "../i18n";
import type { CalcData } from "../calc/calc-block";
import type { NumberFormat } from "../calc/format";
import type { UnitResult } from "../calc/note-model";
import type { FormulaTemplate } from "../templates/store";
import { CalcPanel } from "./calc-panel";
import { renderPreview } from "./common";
import { sheetLatex } from "./calc-sheet";

export interface CalcDetailsHooks {
	format(): NumberFormat;
	onChange(name: string, field: "value" | "unit" | "description", value: string): void;
	openSettings(): void;
	onClose(): void;
}

export interface CalcDetailsView {
	result: UnitResult | null;
	latex: string;
	data: CalcData;
	template?: FormulaTemplate;
	numberOf: (index: number) => number;
}

export class CalcDetailsModal extends Modal {
	private panel: CalcPanel | null = null;
	private formulaEl: HTMLElement | null = null;
	private formulaLatex = "";

	constructor(
		app: App,
		private readonly hooks: CalcDetailsHooks,
		private view: CalcDetailsView,
		private readonly section: "variables" | "results"
	) {
		super(app);
	}

	onOpen() {
		this.modalEl.addClass("mle-calc-details-modal");
		this.titleEl.setText(t("calc.details.title"));
		const { contentEl } = this;
		this.formulaEl = contentEl.createDiv({ cls: "mle-calc-details-formula" });
		this.panel = new CalcPanel(contentEl, {
			editable: true,
			live: false,
			onChange: (name, field, value) => this.hooks.onChange(name, field, value),
			format: () => this.hooks.format(),
		});
		const footer = contentEl.createDiv({ cls: "mle-calc-details-footer" });
		footer.createSpan({ text: t("calc.details.digits") });
		const settings = footer.createEl("button", { text: t("calc.details.openSettings"), attr: { type: "button" } });
		settings.addEventListener("click", () => {
			this.close();
			this.hooks.openSettings();
		});
		this.update(this.view);
		window.setTimeout(() => {
			const target = contentEl.querySelector(this.section === "results" ? ".mle-calc-results" : ".mle-calc-variables");
			target?.scrollIntoView({ block: "start" });
			(target?.querySelector("input") as HTMLInputElement | null)?.focus();
		}, 0);
	}

	update(view: CalcDetailsView) {
		this.view = view;
		if (this.formulaEl && this.formulaLatex !== view.latex) {
			this.formulaLatex = view.latex;
			renderPreview(this.formulaEl, sheetLatex(view.latex), true);
		}
		this.panel?.update({ result: view.result, display: "full", template: view.template, numberOf: view.numberOf });
	}

	onClose() {
		this.contentEl.empty();
		this.panel = null;
		this.hooks.onClose();
	}
}
