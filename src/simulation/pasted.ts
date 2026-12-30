// The YAML in what was copied from an AI's answer: the YAML alone, or the answer with the YAML in a
// Markdown code block. No Obsidian imports (tests/unit/simulation-ai.test.ts).

import { isKnown } from "./spec";

export type PastedYaml =
	| { yaml: string; fenced: boolean }
	// "none": no simulation in it. "several": more than one, so which is meant can't be told.
	| { problem: "none" | "several" };

const INFO_LINE = /^(?:ya?ml|simulation)$/i;

function codeBlocks(lines: string[]): string[] {
	const blocks: string[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		const open = /^([ \t]*)(`{3,}|~{3,})([^`]*)$/.exec(lines[index]);
		if (!open) {
			continue;
		}
		const [, indent, fence] = open;
		const body: string[] = [];
		for (index += 1; index < lines.length; index += 1) {
			const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(lines[index]);
			if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
				break;
			}
			// A code block inside a list is indented as a whole.
			body.push(lines[index].startsWith(indent) ? lines[index].slice(indent.length) : lines[index]);
		}
		blocks.push(body.join("\n"));
	}
	return blocks;
}

function topKeys(text: string): string[] {
	return Array.from(text.matchAll(/^["']?(\w+)["']?[ \t]*:(?=\s|$)/gm), (match) => match[1]).filter((key) => isKnown("", key));
}

function clean(text: string): string {
	const lines = text.split("\n");
	while (lines.length > 0 && !lines[0].trim()) {
		lines.shift();
	}
	const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)?.[0].length ?? 0));
	return lines.map((line) => line.slice(Number.isFinite(indent) ? indent : 0)).join("\n").trimEnd();
}

export function pastedYaml(text: string): PastedYaml {
	const lines = text
		.replace(/^\ufeff/, "")
		.replace(/\r\n?/g, "\n")
		.split("\n")
		// Copied from a web page, the indentation may be non-breaking spaces.
		.map((line) => line.replace(/^[ \u00a0]+/, (space) => " ".repeat(space.length)));
	const blocks = codeBlocks(lines);
	if (blocks.length > 0) {
		const settings = blocks.map(clean).filter((block) => topKeys(block).length > 0);
		// An answer may also quote a part ("variables: …") before the whole.
		const whole = settings.filter((block) => topKeys(block).some((key) => key === "formula" || key === "series"));
		const found = [...new Set(whole.length > 0 ? whole : settings)];
		return found.length === 1 ? { yaml: found[0], fenced: true } : { problem: found.length > 1 ? "several" : "none" };
	}
	// "yaml" above it is the code block's caption, selected with the text.
	const start = lines.findIndex((line) => line.trim());
	if (start >= 0 && INFO_LINE.test(lines[start].trim())) {
		lines.splice(0, start + 1);
	}
	const yaml = clean(lines.join("\n"));
	return topKeys(yaml).length > 0 ? { yaml, fenced: false } : { problem: "none" };
}
