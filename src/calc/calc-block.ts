// The calculation settings of one formula, kept in the note as a code block right after the formula:
//
//   $$
//   \sigma=\frac{F}{A}
//   $$
//   ```mle-calc
//   F = 1000 [N]  // 荷重
//   A = 100 [mm^2]  // 断面積
//   σ [MPa]  // 応力
//   ```
//
// The formula itself stays standard LaTeX between $$, so it shows (and prints) without the plugin, on
// GitHub and in any Markdown viewer; the block shows as readable text. If the block is damaged, the
// formula is untouched, and lines that can't be read are kept as they are. Results are never stored:
// they are always calculated again from the formula and these values.
//
// Line by line:
//   name = value [unit]  // description   an input value (the unit is optional)
//   name [unit]  // description           the unit to show a result in, or an input's unit
//   @display: formula | result | full     what the note shows under the formula
//   @template: mech.tensile-stress        the template the formula came from
//
// No Obsidian imports (tests/unit/calc-block.test.ts).

export const CALC_BLOCK_LANGUAGE = "mle-calc";

export type CalcDisplay = "formula" | "result" | "full";

export interface CalcVariable {
	name: string;
	// The value as typed ("1000", "2.5e3"), or "" when it has none here.
	value: string;
	unit: string;
	description: string;
}

export interface CalcData {
	variables: CalcVariable[];
	display?: CalcDisplay;
	template?: string;
	// Lines that couldn't be read, kept so nothing the user wrote is lost.
	extra: string[];
}

export function emptyCalcData(): CalcData {
	return { variables: [], extra: [] };
}

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?/;

export function parseCalcBlock(text: string): CalcData {
	const data = emptyCalcData();
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line) {
			continue;
		}
		if (line.startsWith("@")) {
			const match = /^@(\w+)\s*:?\s*(.*)$/.exec(line);
			const key = match?.[1];
			const value = match?.[2].trim() ?? "";
			if (key === "display" && (value === "formula" || value === "result" || value === "full")) {
				data.display = value;
				continue;
			}
			if (key === "template" && value) {
				data.template = value;
				continue;
			}
			data.extra.push(raw);
			continue;
		}
		const variable = parseVariableLine(line);
		if (variable) {
			const existing = data.variables.findIndex((each) => each.name === variable.name);
			if (existing >= 0) {
				// The later line wins, as when the block is read from top to bottom.
				data.variables[existing] = variable;
			} else {
				data.variables.push(variable);
			}
		} else {
			data.extra.push(raw);
		}
	}
	return data;
}

function parseVariableLine(line: string): CalcVariable | null {
	let body = line;
	let description = "";
	const comment = line.indexOf("//");
	if (comment >= 0) {
		description = line.slice(comment + 2).trim();
		body = line.slice(0, comment).trim();
	}
	const nameMatch = /^([^\s=[\]]+)\s*/.exec(body);
	if (!nameMatch) {
		return null;
	}
	const name = nameMatch[1];
	let rest = body.slice(nameMatch[0].length);
	let value = "";
	let unit = "";
	if (rest.startsWith("=")) {
		rest = rest.slice(1).trim();
		const bracket = rest.indexOf("[");
		const valuePart = (bracket >= 0 ? rest.slice(0, bracket) : rest).trim();
		if (bracket >= 0) {
			const close = rest.indexOf("]", bracket);
			if (close < 0 || rest.slice(close + 1).trim()) {
				return null;
			}
			unit = rest.slice(bracket + 1, close).trim();
			value = valuePart;
		} else {
			// "1000 N": the number, then the unit.
			const number = NUMBER.exec(valuePart);
			if (number) {
				value = number[0];
				unit = valuePart.slice(number[0].length).trim();
			} else {
				value = valuePart;
			}
		}
	} else if (rest.startsWith("[")) {
		const close = rest.indexOf("]");
		if (close < 0 || rest.slice(close + 1).trim()) {
			return null;
		}
		unit = rest.slice(1, close).trim();
	} else if (rest) {
		return null;
	}
	return { name, value, unit, description };
}

// Whether a value as typed is a number this calculator reads.
export function parseValue(value: string): number | null {
	const text = value.trim().replace(/,/g, "");
	const match = NUMBER.exec(text);
	if (!match || match[0].length !== text.length) {
		return null;
	}
	const number = Number(text);
	return Number.isFinite(number) ? number : null;
}

export function serializeCalcBlock(data: CalcData): string {
	const lines: string[] = [];
	for (const variable of data.variables) {
		const name = variable.name.trim();
		if (!name) {
			continue;
		}
		const value = variable.value.trim();
		const unit = variable.unit.trim();
		const description = variable.description.replace(/\r?\n/g, " ").trim();
		if (!value && !unit && !description) {
			continue;
		}
		let line = name;
		if (value) {
			line += ` = ${value}`;
		}
		if (unit) {
			line += ` [${unit}]`;
		}
		if (description) {
			line += `  // ${description}`;
		}
		lines.push(line);
	}
	if (data.display) {
		lines.push(`@display: ${data.display}`);
	}
	if (data.template) {
		lines.push(`@template: ${data.template}`);
	}
	lines.push(...data.extra);
	return lines.join("\n");
}

export function wrapCalcBlock(content: string): string {
	return "```" + CALC_BLOCK_LANGUAGE + "\n" + (content ? `${content}\n` : "") + "```";
}
