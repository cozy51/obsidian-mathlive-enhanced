// Messages about simulations, in the plugin's language.

import { type MessageKey, t } from "../i18n";
import type { Issue } from "../calc/latex-parser";
import type { NumberIssue } from "../simulation/compile";
import type { SimItem, SimProblem } from "../simulation/config";
import { issueText } from "./calc-panel";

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
	if (params.what === "variables" || params.what === "series") {
		params.what = t(`sim.what.${params.what}` as MessageKey);
	}
	const text = t(problem.key, params);
	return problem.line === undefined ? text : t("sim.error.atLine", { line: problem.line, text });
}

export function itemLabel(item: SimItem, index: number, title: string, count: number): string {
	return item.label || item.symbol?.name || (item.series === null && count === 1 ? title : "") || t("sim.formulaN", { n: index + 1 });
}
