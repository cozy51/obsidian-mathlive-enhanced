// What a formula template says about its variables, as starting values for a calculation: each
// variable's description and unit. Templates are only read here, never changed. No Obsidian imports
// (tests/unit/calc-templates.test.ts).

import { pick } from "../i18n";
import type { FormulaTemplate } from "../templates/store";
import { parseVariableName } from "./latex-parser";
import type { VariableHints } from "./note-model";
import { latexUnitToText } from "./units";

// "a,\ b" in a template's variable list means two variables with the same meaning.
function splitSymbols(symbol: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = "";
	for (const char of symbol) {
		if (char === "{") {
			depth += 1;
		} else if (char === "}") {
			depth -= 1;
		}
		if (char === "," && depth === 0) {
			parts.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	parts.push(current);
	return parts.map((part) => part.replace(/^(\\[ ,;:]|\s)+|(\\[ ,;:]|\s)+$/g, "").trim()).filter(Boolean);
}

export function templateHints(template: FormulaTemplate): VariableHints {
	const hints: VariableHints = new Map();
	// rpm formulas ("2\pi n/60") convert min⁻¹ to s⁻¹ with the number 60: calculated with
	// numbers in the template's units (see VariableHints).
	hints.numeric = /\b60\b/.test(template.latex) && template.variables.some((variable) => /min\^\{?-1/.test(variable.unit ?? ""));
	for (const variable of template.variables) {
		for (const symbol of splitSymbols(variable.symbol)) {
			const parsed = parseVariableName(symbol);
			if (parsed && !hints.has(parsed.name)) {
				hints.set(parsed.name, { description: pick(variable.meaning), unit: latexUnitToText(variable.unit ?? "") });
			}
		}
	}
	return hints;
}

// LaTeX without spacing, for recognizing a template's formula after small edits to spacing.
export function normalizeLatex(latex: string): string {
	return latex.replace(/\\[,;:! ]|\\q?quad|\s+/g, "");
}

// The template a formula came from: the one named in its calculation block, or one with exactly
// the same formula.
export function findTemplate(templates: FormulaTemplate[], latex: string, id?: string): FormulaTemplate | undefined {
	if (id) {
		const named = templates.find((template) => template.id === id);
		if (named) {
			return named;
		}
	}
	const normalized = normalizeLatex(latex);
	return templates.find((template) => normalizeLatex(template.latex) === normalized);
}

// Hints for evaluateNote: from the template named in the block or with the same formula.
export function hintProvider(templates: () => FormulaTemplate[]): (latex: string, id: string | undefined) => VariableHints | null {
	return (latex, id) => {
		const template = findTemplate(templates(), latex, id);
		return template ? templateHints(template) : null;
	};
}
