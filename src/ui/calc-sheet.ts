// A calculation in a note, drawn the way a worksheet reads (Mathcad-style): the formula itself,
// with its results after "=", and in the full view the values it uses as "x := 245". Nothing else is
// shown until it is needed: two small icons when the pointer or the focus is on the formula, a
// muted icon only where something can't be calculated, and a value's input box only while it is
// being changed. The note's formula above the block is hidden by the stylesheet, so the formula is
// never shown twice.

import { setIcon, setTooltip } from "obsidian";
import { t } from "../i18n";
import type { CalcData, CalcDisplay } from "../calc/calc-block";
import { formatQuantity, type NumberFormat, quantityLatex, quantityText } from "../calc/format";
import type { Expr, Statement } from "../calc/latex-parser";
import type { StatementResult, UnitResult, VariableRow } from "../calc/note-model";
import { unitTextToLatex } from "../calc/units";
import { issueSeverity, issueText, type Severity } from "./calc-panel";
import { renderPreview } from "./common";

export type CalcAlign = "center" | "left";

export interface CalcSheetHooks {
	format(): NumberFormat;
	// A value and its unit, changed in place (Enter or leaving the box).
	onValue(name: string, value: string, unit: string): void;
	onEdit(): void;
	onMenu(anchor: HTMLElement, event?: MouseEvent): void;
}

export interface CalcSheetView {
	result: UnitResult | null;
	// The formula as written in the note.
	latex: string;
	data: CalcData;
	display: CalcDisplay;
	align: CalcAlign;
	// The formula's number among the note's calculations ("from formula 2").
	numberOf: (index: number) => number;
	// Instead of the calculation, such as "no formula before this block".
	message?: string;
}

const ISSUE_ICONS: Record<Exclude<Severity, "ok">, string> = { pending: "circle-dashed", warning: "triangle-alert", error: "circle-alert" };

// LaTeX for showing a formula: ":=" written as one relation symbol that MathJax always knows.
export function sheetLatex(latex: string): string {
	return latex.replace(/\\coloneqq(?![A-Za-z])|\\coloneq(?![A-Za-z])|\\eqqcolon(?![A-Za-z])|:=/g, "\\mathrel{:=}");
}

// A definition that only gives a value ("x := 3", "F = 1500 N"): its value is not shown again.
function isLiteral(expr: Expr): boolean {
	switch (expr.type) {
		case "num":
		case "unit":
			return true;
		case "neg":
			return isLiteral(expr.arg);
		case "bin":
			return expr.op === "*" && isLiteral(expr.left) && isLiteral(expr.right);
		default:
			return false;
	}
}

// A statement as written, without a trailing "=" (the result goes there).
function statementLatex(statement: Statement): string {
	return sheetLatex(statement.source.trim().replace(/(?:\\[,;:!]|\\q?quad|\s)*=(?:\\[,;:!]|\s)*$/, ""));
}

// A value as typed ("1500", "1.5e3", "1,500") in LaTeX.
function typedNumberLatex(text: string): string {
	const match = /^([-+]?[\d.,]+)[eE]([-+]?\d+)$/.exec(text.trim());
	if (match) {
		return `${match[1]}\\times10^{${Number(match[2])}}`;
	}
	return text.trim().replace(/,/g, "{,}");
}

function severityOf(statement: StatementResult): Severity {
	if (statement.value === undefined) {
		return statement.issue ? issueSeverity(statement.issue) : "error";
	}
	return statement.warnings.length > 0 ? "warning" : "ok";
}

export class CalcSheet {
	private readonly actionsEl: HTMLElement;
	private readonly bodyEl: HTMLElement;
	private editing: { name: string; finish(save: boolean): void } | null = null;
	private pending: CalcSheetView | null = null;
	// The problems whose words are shown, kept open when the block is drawn again.
	private openFlags = new Set<string>();
	private readonly flagCounts = new Map<string, number>();

	constructor(
		private readonly el: HTMLElement,
		private readonly hooks: CalcSheetHooks
	) {
		el.addClass("mle-calc-sheet");
		this.actionsEl = el.createDiv({ cls: "mle-calc-actions" });
		const edit = this.actionButton("pencil", t("calc.edit"), "mle-calc-edit");
		edit.addEventListener("click", () => this.hooks.onEdit());
		const more = this.actionButton("more-horizontal", t("calc.more"), "mle-calc-more");
		more.addEventListener("click", (event) => this.hooks.onMenu(more, event));
		this.bodyEl = el.createDiv({ cls: "mle-calc-body" });
		// A double click on the formula edits it, as on other formulas in the note.
		this.bodyEl.addEventListener("dblclick", (event) => {
			if (!(event.target as HTMLElement).closest(".mle-calc-value, input")) {
				this.hooks.onEdit();
			}
		});
	}

	private actionButton(icon: string, label: string, cls: string): HTMLElement {
		const button = this.actionsEl.createEl("button", { cls: `clickable-icon mle-calc-action ${cls}`, attr: { type: "button", "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		return button;
	}

	update(view: CalcSheetView) {
		// Never redrawn under a value being typed: the new view waits for the edit to end.
		if (this.editing) {
			this.pending = view;
			return;
		}
		this.pending = null;
		const el = this.el;
		el.dataset.display = view.display;
		el.dataset.align = view.align;
		const body = this.bodyEl;
		body.empty();
		const wasOpen = this.openFlags;
		this.openFlags = new Set();
		this.flagCounts.clear();
		if (view.message || !view.result) {
			if (view.latex.trim()) {
				this.renderFormula(body.createDiv({ cls: "mle-calc-lines" }), view.latex);
			}
			if (view.message) {
				body.createDiv({ cls: "mle-calc-note", text: view.message });
			}
			return;
		}
		if (view.display === "full") {
			this.renderDefinitions(body, view.result.rows, view, wasOpen);
		}
		const lines = body.createDiv({ cls: "mle-calc-lines" });
		if (view.display === "formula") {
			this.renderFormula(lines, view.latex);
			return;
		}
		this.renderResults(lines, view.result, view, wasOpen);
	}

	private math(parent: HTMLElement, latex: string, cls = "mle-calc-math"): HTMLElement {
		const span = parent.createSpan({ cls });
		renderPreview(span, `\\displaystyle ${latex}`);
		return span;
	}

	private renderFormula(parent: HTMLElement, latex: string) {
		const line = parent.createDiv({ cls: "mle-calc-line" });
		this.math(line, sheetLatex(latex.trim()));
	}

	// "x := 245", one line per value the formula uses, with ":=" in one column.
	private renderDefinitions(parent: HTMLElement, rows: VariableRow[], view: CalcSheetView, wasOpen: ReadonlySet<string>) {
		const inputs = rows.filter((row) => row.role === "input");
		if (inputs.length === 0) {
			return;
		}
		const grid = parent.createDiv({ cls: "mle-calc-defs" });
		for (const row of inputs) {
			this.renderDefinition(grid, row, view, wasOpen);
		}
	}

	private renderDefinition(grid: HTMLElement, row: VariableRow, view: CalcSheetView, wasOpen: ReadonlySet<string>) {
		const own = row.source === "own" || row.source === "missing" || row.source === undefined;
		const def = grid.createDiv({ cls: `mle-calc-def is-${row.source ?? "missing"}`, attr: { "data-name": row.name } });
		this.math(def, row.latex, "mle-calc-math mle-calc-def-name");
		this.math(def, own ? "\\mathrel{:=}" : "=", "mle-calc-math mle-calc-def-op");
		const value = def.createSpan({
			cls: "mle-calc-value",
			attr: { role: "button", tabindex: "0", "aria-label": t("calc.editValue", { name: row.name }) },
		});
		const saved = row.saved?.value.trim() ?? "";
		const unit = (row.saved?.unit.trim() || row.hint?.unit || "").trim();
		if (own && saved) {
			this.math(value, unit ? `${typedNumberLatex(saved)}\\ ${unitTextToLatex(unit)}` : typedNumberLatex(saved));
		} else if (!own && row.value !== undefined) {
			const formatted = formatQuantity(row.value, row.unit, this.hooks.format(), !row.saved?.unit.trim());
			this.math(value, quantityLatex(formatted));
			const from = row.fromUnit !== undefined ? view.numberOf(row.fromUnit) : 0;
			const where = row.source === "forward" ? "calc.source.forward" : row.source === "constant" ? "calc.source.constant" : "calc.source.inherited";
			setTooltip(value, t(where, { n: String(from) }));
		} else {
			value.addClass("is-empty");
			value.createSpan({ cls: "mle-calc-placeholder", text: "?" });
			if (unit) {
				this.math(value, unitTextToLatex(unit), "mle-calc-math mle-calc-placeholder-unit");
			}
		}
		const problem = row.issue ?? row.warnings[0];
		if (problem) {
			this.flag(def, `value:${row.name}`, issueSeverity(problem), [issueText(problem)], wasOpen);
		}
		const start = () => this.startEditing(value, row, saved, unit, own ? "" : (value.textContent ?? ""));
		value.addEventListener("click", start);
		value.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				start();
			}
		});
	}

	// A value and its unit typed in place: Enter or leaving the boxes keeps them, Esc doesn't.
	private startEditing(target: HTMLElement, row: VariableRow, value: string, unit: string, shown: string) {
		if (this.editing) {
			this.editing.finish(true);
		}
		target.empty();
		target.addClass("is-editing");
		const valueInput = target.createEl("input", {
			cls: "mle-calc-edit-value",
			attr: { type: "text", inputmode: "decimal", spellcheck: "false", autocomplete: "off", "aria-label": t("calc.editValue", { name: row.name }), placeholder: shown || "0" },
		});
		valueInput.value = value;
		const unitInput = target.createEl("input", {
			cls: "mle-calc-edit-unit",
			attr: { type: "text", spellcheck: "false", autocomplete: "off", "aria-label": t("calc.editUnit", { name: row.name }), placeholder: t("calc.unitShort") },
		});
		unitInput.value = row.saved?.unit.trim() ?? "";
		if (!unitInput.value && row.hint?.unit) {
			unitInput.placeholder = row.hint.unit;
		}
		const fit = (input: HTMLInputElement) => {
			input.style.width = `${Math.max(2, (input.value || input.placeholder).length + 1)}ch`;
		};
		fit(valueInput);
		fit(unitInput);
		let done = false;
		const finish = (save: boolean) => {
			if (done) {
				return;
			}
			done = true;
			this.editing = null;
			const newValue = valueInput.value.trim();
			const newUnit = unitInput.value.trim();
			if (save && (newValue !== value || newUnit !== (row.saved?.unit.trim() ?? ""))) {
				this.hooks.onValue(row.name, newValue, newUnit);
			}
			const next = this.pending;
			if (next) {
				this.update(next);
			} else {
				target.removeClass("is-editing");
				target.empty();
				this.math(target, newValue ? (newUnit || unit ? `${typedNumberLatex(newValue)}\\ ${unitTextToLatex(newUnit || unit)}` : typedNumberLatex(newValue)) : "?");
			}
		};
		this.editing = { name: row.name, finish };
		for (const input of [valueInput, unitInput]) {
			input.addEventListener("input", () => fit(input));
			input.addEventListener("keydown", (event) => {
				event.stopPropagation();
				if (event.key === "Enter") {
					event.preventDefault();
					finish(true);
				} else if (event.key === "Escape") {
					event.preventDefault();
					finish(false);
				}
			});
			input.addEventListener("blur", () => {
				// Moving between the value and its unit is still the same edit.
				window.setTimeout(() => {
					if (!target.contains(target.doc.activeElement)) {
						finish(true);
					}
				}, 0);
			});
		}
		valueInput.focus();
		valueInput.select();
	}

	// "σ = F/A = 6 MPa": each part of the formula with its value after "=".
	private renderResults(parent: HTMLElement, result: UnitResult, view: CalcSheetView, wasOpen: ReadonlySet<string>) {
		const format = this.hooks.format();
		const visible = result.statements.filter(
			(statement) => !(view.display === "full" && statement.statement.kind === "define" && statement.issue === undefined && statement.statement.rhs.length === 1 && isLiteral(statement.statement.rhs[0]) && statement.warnings.length === 0 && !statement.unitAdded)
		);
		if (visible.length === 0) {
			this.renderFormula(parent, view.latex);
			return;
		}
		for (const statement of visible) {
			const severity = severityOf(statement);
			const line = parent.createDiv({ cls: `mle-calc-line is-${severity}`, attr: { "data-key": statement.key } });
			const literal = statement.statement.kind === "define" && statement.statement.rhs.length === 1 && isLiteral(statement.statement.rhs[0]);
			const messages: string[] = [];
			if (statement.statement.kind === "invalid") {
				this.math(line, sheetLatex(statement.statement.source));
			} else if (literal && statement.value !== undefined) {
				// "y = 2" with a unit given for y: "y = 2 mm".
				this.math(line, statement.unitAdded ? `${statementLatex(statement.statement)}\\ ${unitTextToLatex(statement.unit)}` : statementLatex(statement.statement));
			} else {
				this.math(line, `${statementLatex(statement.statement)}=`);
				if (statement.value !== undefined) {
					const saved = view.data.variables.find((each) => each.name === statement.key)?.unit.trim() ?? "";
					const formatted = formatQuantity(statement.value, saved || statement.unit, format, !saved && statement.unitFromHint === true);
					this.math(line, quantityLatex(formatted), "mle-calc-math mle-calc-result-value");
					line.dataset.value = quantityText(formatted);
					if (formatted.unitProblem) {
						messages.push(
							issueText(
								formatted.unitProblem === "unknown"
									? { code: "unknownUnit", params: { detail: saved || statement.unit } }
									: { code: "resultUnitMismatch", params: { detail: saved || statement.unit, dim: "" } }
							)
						);
					}
				} else {
					line.createSpan({ cls: "mle-calc-placeholder", text: "?" });
				}
			}
			if (statement.issue) {
				messages.push(issueText(statement.issue));
			}
			messages.push(...statement.warnings.map((warning) => issueText(warning)));
			if (messages.length > 0) {
				const shown: Severity = severity === "ok" ? "warning" : severity;
				line.removeClass("is-ok");
				line.addClass(`is-${shown}`);
				this.flag(line, `line:${statement.key}`, shown, messages, wasOpen);
			}
		}
	}

	// A small icon where something needs attention; its words on hover, and under the line on click.
	private flag(parent: HTMLElement, key: string, severity: Severity, messages: string[], wasOpen: ReadonlySet<string>) {
		if (severity === "ok") {
			return;
		}
		// The same name can be defined twice, and lines that can't be read have no name.
		const nth = this.flagCounts.get(key) ?? 0;
		this.flagCounts.set(key, nth + 1);
		const id = `${key}:${nth}`;
		const text = messages.join("\n");
		const button = parent.createEl("button", {
			cls: `clickable-icon mle-calc-flag is-${severity}`,
			attr: { type: "button", "aria-label": `${t(`calc.status.${severity}`)}: ${text}`, "aria-expanded": "false" },
		});
		setIcon(button, ISSUE_ICONS[severity]);
		setTooltip(button, text);
		let detail: HTMLElement | null = null;
		const open = () => {
			this.openFlags.add(id);
			detail = parent.insertAdjacentElement("afterend", createDiv({ cls: `mle-calc-detail is-${severity}` })) as HTMLElement;
			for (const message of messages) {
				detail.createDiv({ text: message });
			}
			button.setAttr("aria-expanded", "true");
		};
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			if (detail) {
				this.openFlags.delete(id);
				detail.remove();
				detail = null;
				button.setAttr("aria-expanded", "false");
				return;
			}
			open();
		});
		if (wasOpen.has(id)) {
			open();
		}
	}
}
