// The calculation panel: a formula's variables (description, value, unit, where the value comes
// from) and its results. The same panel is used in the editor window (updated as you type) and
// under the formula in the note. Inputs are kept while the panel updates, so typing is never
// interrupted.

import { setIcon, setTooltip } from "obsidian";
import { pick, t, type MessageKey } from "../i18n";
import type { CalcDisplay } from "../calc/calc-block";
import type { Issue } from "../calc/latex-parser";
import { formatQuantity, type NumberFormat, quantityLatex, quantityText } from "../calc/format";
import type { StatementResult, UnitResult, VariableRow } from "../calc/note-model";
import { dimensionKey } from "../calc/units";
import type { FormulaTemplate } from "../templates/store";
import { renderPreview } from "./common";

export type Severity = "ok" | "pending" | "warning" | "error";

const PENDING = new Set(["undefined", "incomplete"]);
const WARNINGS = new Set(["forwardReference", "redefined", "chainMismatch", "resultUnitMismatch"]);

export function issueSeverity(issue: Issue): Severity {
	if (PENDING.has(issue.code)) {
		return "pending";
	}
	return WARNINGS.has(issue.code) ? "warning" : "error";
}

function dimensionWord(value: string): string {
	return value.startsWith("dim:") ? t(`calc.dim.${value.slice(4)}` as MessageKey) : value;
}

export function issueText(issue: Issue): string {
	const params: Record<string, string> = { detail: "", name: "", left: "", right: "", fn: "", path: "", dim: "", ...(issue.params ?? {}) };
	if (issue.code === "unsupported") {
		params.detail = t(`calc.feature.${params.detail || "function"}` as MessageKey);
	}
	if (issue.code === "unitMismatch" || issue.code === "exponentUnit" || issue.code === "functionUnit" || issue.code === "resultUnitMismatch") {
		params.left = dimensionWord(params.left);
		params.right = dimensionWord(params.right);
		params.dim = dimensionWord(params.dim);
		if (issue.code !== "resultUnitMismatch") {
			params.detail = dimensionWord(params.detail);
		}
	}
	if (issue.code === "syntax" && !params.detail) {
		return t("calc.issue.incomplete");
	}
	return t(`calc.issue.${issue.code}` as MessageKey, params);
}

const ICONS: Record<Severity, string> = { ok: "circle-check", pending: "circle-dashed", warning: "triangle-alert", error: "circle-x" };

function statusIcon(parent: HTMLElement, severity: Severity) {
	const icon = parent.createSpan({ cls: `mle-calc-icon is-${severity}`, attr: { "aria-label": t(`calc.status.${severity}` as MessageKey) } });
	setIcon(icon, ICONS[severity]);
	return icon;
}

export interface CalcPanelHooks {
	// Inputs can be changed (the editor window and the note's full view).
	editable: boolean;
	// Report each keystroke (the editor window) or only finished edits (the note).
	live: boolean;
	onChange(name: string, field: "value" | "unit" | "description", value: string): void;
	format(): NumberFormat;
}

export interface CalcPanelView {
	result: UnitResult | null;
	display: CalcDisplay;
	template?: FormulaTemplate;
	// A message instead of results, such as "no formula before this block".
	message?: string;
	// The formula's number among the note's calculations, for "from formula 2 above".
	numberOf?: (index: number) => number;
}

interface RowElements {
	row: HTMLElement;
	description?: HTMLInputElement;
	value?: HTMLInputElement;
	unit?: HTMLInputElement;
	status: HTMLElement;
	symbol: HTMLElement;
	symbolLatex: string;
}

export class CalcPanel {
	readonly el: HTMLElement;
	private templateEl: HTMLElement;
	private messageEl: HTMLElement;
	private variablesEl: HTMLElement;
	private resultsEl: HTMLElement;
	private rowsBody: HTMLElement | null = null;
	private rowKeys = "";
	private rows = new Map<string, RowElements>();
	private resultKeys = "";
	private results = new Map<string, { el: HTMLElement; math: HTMLElement; unit?: HTMLInputElement; description?: HTMLInputElement; message: HTMLElement; icon: HTMLElement; mathLatex: string }>();

	constructor(
		parent: HTMLElement,
		private readonly hooks: CalcPanelHooks
	) {
		this.el = parent.createDiv({ cls: "mle-calc-panel", attr: { "aria-label": t("calc.title") } });
		this.templateEl = this.el.createDiv({ cls: "mle-calc-template" });
		this.messageEl = this.el.createDiv({ cls: "mle-calc-message-box", attr: { "aria-live": "polite" } });
		this.variablesEl = this.el.createDiv({ cls: "mle-calc-section mle-calc-variables" });
		this.resultsEl = this.el.createDiv({ cls: "mle-calc-section mle-calc-results" });
	}

	update(view: CalcPanelView) {
		this.el.dataset.display = view.display;
		this.renderTemplate(view.template);
		this.messageEl.empty();
		this.messageEl.toggle(Boolean(view.message));
		if (view.message) {
			this.messageEl.setText(view.message);
		}
		const result = view.result;
		const showVariables = view.display === "full" && result !== null && result.rows.length > 0;
		this.variablesEl.toggle(showVariables);
		this.resultsEl.toggle(view.display !== "formula" && result !== null);
		if (!result) {
			return;
		}
		if (showVariables) {
			this.renderVariables(result.rows, view);
		}
		this.renderResults(result.statements, result.rows, view);
	}

	private renderTemplate(template: FormulaTemplate | undefined) {
		const el = this.templateEl;
		el.empty();
		el.toggle(Boolean(template));
		if (!template) {
			return;
		}
		el.createSpan({ cls: "mle-calc-template-name", text: t("calc.template", { name: pick(template.name) }) });
		const conditions = pick(template.conditions);
		if (conditions) {
			const details = el.createEl("details", { cls: "mle-calc-conditions" });
			details.createEl("summary", { text: t("calc.conditions") });
			details.createDiv({ text: conditions });
		}
	}

	// ---------------------------------------------------------------- variables

	private renderVariables(rows: VariableRow[], view: CalcPanelView) {
		const keys = rows.map((row) => `${row.role}:${row.name}`).join("|");
		if (keys !== this.rowKeys || !this.rowsBody) {
			this.buildVariableTable(rows);
			this.rowKeys = keys;
		}
		for (const row of rows) {
			const elements = this.rows.get(row.name);
			if (elements) {
				this.updateRow(elements, row, view);
			}
		}
	}

	private buildVariableTable(rows: VariableRow[]) {
		const el = this.variablesEl;
		el.empty();
		this.rows.clear();
		el.createDiv({ cls: "mle-calc-heading", text: t("calc.variables") });
		const table = el.createEl("table", { cls: "mle-calc-table" });
		const head = table.createEl("thead").createEl("tr");
		head.createEl("th", { cls: "mle-calc-col-symbol", text: t("calc.colSymbol") });
		head.createEl("th", { cls: "mle-calc-col-description", text: t("calc.colDescription") });
		head.createEl("th", { cls: "mle-calc-col-value", text: t("calc.colValue") });
		head.createEl("th", { cls: "mle-calc-col-unit", text: t("calc.colUnit") });
		head.createEl("th", { cls: "mle-calc-col-status", text: t("calc.colStatus") });
		this.rowsBody = table.createEl("tbody");
		for (const row of rows) {
			if (row.role === "result") {
				continue;
			}
			const tr = this.rowsBody.createEl("tr", { cls: `mle-calc-row is-${row.role}`, attr: { "data-name": row.name } });
			const symbol = tr.createEl("td", { cls: "mle-calc-symbol" });
			const elements: RowElements = { row: tr, status: tr.createEl("td"), symbol, symbolLatex: "" };
			// Cells in column order: symbol, description, value, unit, status.
			elements.status.remove();
			const descriptionCell = tr.createEl("td", { cls: "mle-calc-description" });
			const valueCell = tr.createEl("td", { cls: "mle-calc-value" });
			const unitCell = tr.createEl("td", { cls: "mle-calc-unit" });
			elements.status = tr.createEl("td", { cls: "mle-calc-status" });
			if (this.hooks.editable && row.role === "input") {
				elements.description = this.input(descriptionCell, row.name, "description", t("calc.descPlaceholder"), "mle-calc-input-description");
				elements.value = this.input(valueCell, row.name, "value", t("calc.valuePlaceholder"), "mle-calc-input-value");
				elements.value.inputMode = "decimal";
				elements.unit = this.input(unitCell, row.name, "unit", t("calc.unitPlaceholder"), "mle-calc-input-unit");
			}
			this.rows.set(row.name, elements);
		}
	}

	private input(parent: HTMLElement, name: string, field: "value" | "unit" | "description", placeholder: string, cls: string): HTMLInputElement {
		const input = parent.createEl("input", {
			cls: `mle-calc-input ${cls}`,
			attr: { type: "text", placeholder, spellcheck: "false", autocomplete: "off", "aria-label": `${name} ${placeholder}`, "data-field": field },
		});
		const report = () => this.hooks.onChange(name, field, input.value);
		if (this.hooks.live) {
			input.addEventListener("input", report);
		} else {
			input.addEventListener("change", report);
		}
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter" && !(event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				if (!this.hooks.live) {
					input.blur();
				}
			}
		});
		return input;
	}

	private setInput(input: HTMLInputElement | undefined, value: string) {
		if (input && input.doc.activeElement !== input && input.value !== value) {
			input.value = value;
		}
	}

	private updateRow(elements: RowElements, row: VariableRow, view: CalcPanelView) {
		if (elements.symbolLatex !== row.latex) {
			elements.symbolLatex = row.latex;
			renderPreview(elements.symbol, row.latex);
		}
		const format = this.hooks.format();
		const description = row.saved?.description ?? row.description;
		if (elements.description) {
			this.setInput(elements.description, description);
			elements.description.placeholder = row.hint?.description || t("calc.descPlaceholder");
		} else {
			elements.row.querySelector(".mle-calc-description")?.setText(row.description);
		}
		const unit = row.saved?.unit ?? row.unit;
		if (elements.unit) {
			this.setInput(elements.unit, unit);
			elements.unit.placeholder = row.hint?.unit || t("calc.unitPlaceholder");
		} else {
			elements.row.querySelector(".mle-calc-unit")?.setText(row.unit);
		}
		const valueText = row.saved?.value ?? "";
		let inherited = "";
		if (row.value !== undefined && row.source !== "own") {
			// A unit typed for this row is used as asked; a template's is only a suggestion.
			inherited = quantityText(formatQuantity(row.value, row.unit, format, !row.saved?.unit.trim()));
		}
		if (elements.value) {
			this.setInput(elements.value, valueText);
			elements.value.placeholder = inherited ? t("calc.inheritedPlaceholder", { value: inherited }) : t("calc.valuePlaceholder");
		} else {
			const cell = elements.row.querySelector(".mle-calc-value");
			cell?.setText(row.source === "own" ? valueText : inherited ? t("calc.inheritedPlaceholder", { value: inherited }) : "");
		}
		elements.row.className = `mle-calc-row is-${row.role} is-${row.source ?? "unused"}`;
		const status = elements.status;
		status.empty();
		const issue = row.issue ?? row.warnings[0];
		let severity: Severity = "ok";
		let text: string;
		if (row.role === "unused") {
			severity = "pending";
			text = t("calc.unused");
		} else if (issue) {
			severity = issueSeverity(issue);
			text = issueText(issue);
		} else {
			switch (row.source) {
				case "inherited":
				case "forward":
					text = t(`calc.source.${row.source}`, { n: String(view.numberOf ? view.numberOf(row.fromUnit ?? 0) : (row.fromUnit ?? 0) + 1) });
					if (row.source === "forward") {
						severity = "warning";
					}
					break;
				case "missing":
					severity = "pending";
					text = t("calc.source.missing");
					break;
				case "constant":
					text = t("calc.source.constant");
					break;
				default:
					text = t("calc.source.own");
			}
		}
		statusIcon(status, severity);
		status.createSpan({ cls: `mle-calc-status-text is-${severity}`, text });
		status.toggleClass("is-error", severity === "error");
	}

	// ---------------------------------------------------------------- results

	private renderResults(statements: StatementResult[], rows: VariableRow[], view: CalcPanelView) {
		const keys = statements.map((statement, index) => statement.key || `!${index}`).join("|");
		if (keys !== this.resultKeys) {
			this.buildResults(statements);
			this.resultKeys = keys;
		}
		const format = this.hooks.format();
		statements.forEach((statement, index) => {
			const elements = this.results.get(statement.key || `!${index}`);
			if (!elements) {
				return;
			}
			const row = rows.find((each) => each.role === "result" && each.name === statement.key);
			let severity: Severity;
			let math: string;
			const messages: { severity: Severity; text: string }[] = [];
			const savedUnit = row?.saved?.unit.trim() ?? "";
			const unitWanted = savedUnit || statement.unit;
			if (statement.value !== undefined) {
				const formatted = formatQuantity(statement.value, unitWanted, format, !savedUnit && statement.unitFromHint === true);
				math = `${statement.latex}=${quantityLatex(formatted)}`;
				severity = "ok";
				if (formatted.unitProblem) {
					severity = "warning";
					messages.push({
						severity: "warning",
						text:
							formatted.unitProblem === "unknown"
								? issueText({ code: "unknownUnit", params: { detail: unitWanted } })
								: issueText({ code: "resultUnitMismatch", params: { detail: unitWanted, dim: describe(statement.value) } }),
					});
				}
				elements.el.dataset.value = quantityText(formatted);
			} else {
				math = statement.statement.kind === "invalid" ? statement.latex : `${statement.latex}=\\;?`;
				severity = statement.issue ? issueSeverity(statement.issue) : "error";
				if (statement.issue) {
					messages.push({ severity, text: issueText(statement.issue) });
				}
				delete elements.el.dataset.value;
			}
			for (const warning of statement.warnings) {
				messages.push({ severity: "warning", text: issueText(warning) });
				if (severity === "ok") {
					severity = "warning";
				}
			}
			elements.el.className = `mle-calc-result is-${severity}`;
			elements.icon.empty();
			elements.icon.className = `mle-calc-icon is-${severity}`;
			elements.icon.setAttr("aria-label", t(`calc.status.${severity}`));
			setIcon(elements.icon, ICONS[severity]);
			setTooltip(elements.icon, t(`calc.status.${severity}`));
			if (elements.mathLatex !== math) {
				elements.mathLatex = math;
				renderPreview(elements.math, math);
			}
			this.setInput(elements.unit, unitWanted);
			if (elements.unit) {
				elements.unit.placeholder = row?.hint?.unit || t("calc.resultUnitPlaceholder");
			}
			if (elements.description) {
				this.setInput(elements.description, row?.saved?.description ?? row?.description ?? "");
				elements.description.placeholder = row?.hint?.description || t("calc.descPlaceholder");
			} else {
				elements.el.querySelector(".mle-calc-result-description")?.setText(row?.description ?? "");
			}
			elements.message.empty();
			for (const message of messages) {
				const line = elements.message.createDiv({ cls: `mle-calc-message is-${message.severity}` });
				line.setText(message.text);
			}
		});
	}

	private buildResults(statements: StatementResult[]) {
		const el = this.resultsEl;
		el.empty();
		this.results.clear();
		el.createDiv({ cls: "mle-calc-heading", text: t("calc.results") });
		if (statements.length === 0) {
			el.createDiv({ cls: "mle-calc-empty", text: t("calc.empty") });
			return;
		}
		statements.forEach((statement, index) => {
			const key = statement.key || `!${index}`;
			const item = el.createDiv({ cls: "mle-calc-result", attr: { "data-key": key } });
			const main = item.createDiv({ cls: "mle-calc-result-main" });
			const icon = statusIcon(main, "pending");
			const math = main.createDiv({ cls: "mle-calc-result-math" });
			let unit: HTMLInputElement | undefined;
			let description: HTMLInputElement | undefined;
			if (statement.key) {
				const extra = main.createDiv({ cls: "mle-calc-result-extra" });
				if (this.hooks.editable) {
					unit = this.input(extra, statement.key, "unit", t("calc.resultUnitPlaceholder"), "mle-calc-input-result-unit");
					setTooltip(unit, t("calc.resultUnit"));
					if (!statement.key.startsWith("#")) {
						description = this.input(extra, statement.key, "description", t("calc.descPlaceholder"), "mle-calc-input-description");
					}
				} else {
					extra.createSpan({ cls: "mle-calc-result-description" });
				}
			}
			const message = item.createDiv({ cls: "mle-calc-messages" });
			this.results.set(key, { el: item, math, unit, description, message, icon, mathLatex: "" });
		});
	}
}

function describe(value: Parameters<typeof dimensionKey>[0]): string {
	const key = dimensionKey(value);
	return key ? `dim:${key}` : "";
}
