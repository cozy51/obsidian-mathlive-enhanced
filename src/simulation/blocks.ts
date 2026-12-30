// Finding and changing ```simulation blocks in a note's text. No Obsidian imports
// (tests/unit/simulation-config.test.ts).

import { SIMULATION_LANGUAGE } from "./config";

export interface SimulationBlock {
	// The whole block, from the opening fence to the end of the closing one.
	from: number;
	to: number;
	// The definition's lines, with what stands before each of them ("> " in a callout).
	contentFrom: number;
	contentTo: number;
	prefix: string;
	content: string;
}

export interface BlockChange {
	from: number;
	to: number;
	insert: string;
}

const PREFIX = /^(?:[ \t]*>[ \t]?)*[ \t]*/;

export function findSimulationBlocks(text: string): SimulationBlock[] {
	const blocks: SimulationBlock[] = [];
	let offset = 0;
	let open: { marker: string; length: number; from: number; contentFrom: number; prefix: string; lines: string[]; ours: boolean } | null = null;
	for (const rawLine of text.split("\n")) {
		const line = rawLine.replace(/\r$/, "");
		const end = offset + rawLine.length;
		if (open) {
			const closing = /^(`{3,}|~{3,})\s*$/.exec(line.replace(PREFIX, ""));
			if (closing && closing[1][0] === open.marker && closing[1].length >= open.length) {
				if (open.ours) {
					blocks.push({
						from: open.from,
						to: offset + line.length,
						contentFrom: open.contentFrom,
						contentTo: offset,
						prefix: open.prefix,
						content: open.lines.join("\n"),
					});
				}
				open = null;
			} else {
				open.lines.push(unprefixed(line, open.prefix));
			}
		} else {
			const prefix = PREFIX.exec(line)?.[0] ?? "";
			const opening = /^(`{3,}|~{3,})\s*([^\s`]*)/.exec(line.slice(prefix.length));
			if (opening) {
				open = {
					marker: opening[1][0],
					length: opening[1].length,
					from: offset + prefix.length,
					contentFrom: Math.min(end + 1, text.length),
					prefix,
					lines: [],
					ours: opening[2].toLowerCase() === SIMULATION_LANGUAGE,
				};
			}
		}
		offset = end + 1;
	}
	return blocks;
}

function unprefixed(line: string, prefix: string): string {
	if (line.startsWith(prefix)) {
		return line.slice(prefix.length);
	}
	// "> " on the fence and ">" on an empty line.
	const short = prefix.trimEnd();
	return short && line.startsWith(short) ? line.slice(short.length) : line;
}

export const sameContent = (a: string, b: string) => a.replace(/\s+$/, "") === b.replace(/\s+$/, "");

// The block with this content at (or nearest to) the expected place. Null when the note no longer
// has it, so another simulation is never written over.
export function locateBlock(blocks: SimulationBlock[], content: string, ordinal: number): SimulationBlock | null {
	let best = -1;
	blocks.forEach((block, index) => {
		if (sameContent(block.content, content) && (best < 0 || Math.abs(index - ordinal) < Math.abs(best - ordinal))) {
			best = index;
		}
	});
	return best < 0 ? null : blocks[best];
}

export function replaceContent(block: SimulationBlock, content: string): BlockChange {
	const lines = content.replace(/\s+$/, "").split("\n");
	const insert = lines.map((line) => (line ? `${block.prefix}${line}` : block.prefix.trimEnd())).join("\n");
	return { from: block.contentFrom, to: block.contentTo, insert: `${insert}\n` };
}

export function wrapSimulation(content: string): string {
	return "```" + SIMULATION_LANGUAGE + `\n${content.replace(/\s+$/, "")}\n` + "```";
}

// A new block on lines of its own at the cursor, with an empty line around it.
export function insertBlock(text: string, offset: number, content: string): BlockChange & { cursor: number } {
	const lineEnd = text.indexOf("\n", offset);
	const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
	const end = lineEnd < 0 ? text.length : lineEnd;
	const emptyLine = text.slice(lineStart, end).trim() === "";
	const from = emptyLine ? lineStart : end;
	const before = text.slice(0, from);
	const after = text.slice(end);
	const lead = before.trim() === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
	const tail = after.startsWith("\n\n") ? "" : after === "" ? "\n" : after.startsWith("\n") ? "\n" : "\n\n";
	const insert = `${lead}${wrapSimulation(content)}${tail}`;
	// On the line after the block: with the cursor in it, Live Preview would show its source.
	return { from, to: end, insert, cursor: from + insert.length - tail.length + 1 };
}

export function applyBlockChange(text: string, change: BlockChange): string {
	return text.slice(0, change.from) + change.insert + text.slice(change.to);
}
