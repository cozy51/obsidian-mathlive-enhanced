// Messages about simulations, in the plugin's language.

import { type MessageKey, t } from "../i18n";
import type { Issue } from "../calc/latex-parser";
import type { NumberIssue } from "../simulation/compile";
import { parseSimulation, type SimItem, type SimLimit, type SimProblem } from "../simulation/config";
import { SimulationModel } from "../simulation/model";
import { issueText } from "./calc-panel";

const SUPERSCRIPTS: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

// A unit as it is read: mm^2 → mm².
export function unitText(unit: string): string {
	return unit.replace(/\^(-?\d+)/g, (_match, power: string) => Array.from(power, (char) => SUPERSCRIPTS[char]).join(""));
}

export function numberIssueText(issue: NumberIssue): string {
	return issue === "tooHeavy" ? t("sim.issue.tooHeavy") : issueText({ code: issue });
}

export function formulaIssueText(issue: Issue): string {
	if (issue.code === "undefined") {
		return t("sim.error.undefined", { names: issue.params?.name ?? "" });
	}
	return issueText(issue);
}

export function problemText(problem: SimProblem): string {
	const params = { ...problem.params };
	if (typeof params.issue === "string") {
		params.issue = formulaIssueText(JSON.parse(params.issue) as Issue);
	}
	if (params.what === "variables" || params.what === "series" || params.what === "limits" || params.what === "levels") {
		params.what = t(`sim.what.${params.what}` as MessageKey);
	}
	const text = t(problem.key, params);
	return problem.line === undefined ? text : t("sim.error.atLine", { line: problem.line, text });
}

// Everything found wrong with a definition, in words: for what is handed to an AI and when pasting.
export function diagnose(source: string): { errors: string[]; warnings: string[] } {
	const config = parseSimulation(source);
	const of = (severity: SimProblem["severity"]) => config.problems.filter((problem) => problem.severity === severity).map(problemText);
	const warnings = of("warning");
	if (config.variables.length > 0) {
		const model = new SimulationModel(config);
		model.results().forEach(({ item, result }, index) => {
			if (result?.issue) {
				warnings.push(t("sim.ai.startIssue", { name: itemLabel(item, index, config.title, config.items.length), issue: numberIssueText(result.issue) }));
			}
		});
		if (model.results().some((result) => result.level === "unknown")) {
			warnings.push(t("sim.levelProblem"));
		}
		if (config.graph.enabled) {
			warnings.push(...limitWarnings(model));
		}
	}
	return { errors: of("error"), warnings };
}

export function limitLabel(limit: SimLimit, index: number): string {
	return limit.label || t("sim.limitN", { n: index + 1 });
}

// Why allowed values can't be drawn at the moment. A mistake in the definition is reported there.
export function limitWarnings(model: SimulationModel, values = model.limitValues()): string[] {
	const { limits, graph } = model.config;
	// One shading at a time: with the levels' the limits' isn't there.
	const allowed = model.fillsLevels ? null : model.allowedRange(values);
	const bands = model.fillsLevels && model.levelBounds().some(({ min, max }) => Number.isNaN(min) || Number.isNaN(max));
	return values.flatMap((result, index) => {
		const reason = !result ? "" : result.issue ? numberIssueText(result.issue) : graph.yScale === "logarithmic" && result.value <= 0 ? t("sim.limitLog") : "";
		return reason ? [t("sim.limitHidden", { name: limitLabel(limits[index], index), reason })] : [];
	}).concat(allowed === "unknown" ? [t("sim.fillUnknown")] : allowed === "empty" ? [t("sim.fillEmpty")] : bands ? [t("sim.levelFillUnknown")] : []);
}

export function itemLabel(item: SimItem, index: number, title: string, count: number): string {
	return item.label || item.symbol?.name || (item.series === null && count === 1 ? title : "") || t("sim.formulaN", { n: index + 1 });
}
