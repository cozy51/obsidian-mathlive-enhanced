// Presets as one line of text for the form, "70=Aluminium, 206=Steel, 210", and back. A name with a
// comma or an equals sign stands in quotes. No Obsidian imports (tests/unit/simulation-levels.test.ts).

import { constantValue } from "./config";

const text = (value: unknown) => (typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "");

export function presetsText(presets: readonly unknown[]): string {
	return presets
		.map((each) => {
			if (typeof each !== "object" || each === null) {
				return text(each);
			}
			const { value, label } = each as { value?: unknown; label?: unknown };
			const name = text(label).trim();
			return name ? `${text(value)}=${/[,、，=＝"]/.test(name) ? `"${name.replace(/"/g, "”")}"` : name}` : text(value);
		})
		.join(", ");
}

// `ok` is false when a value is not a number; it is kept as typed all the same.
export function readPresets(line: string): { presets: unknown[]; ok: boolean } {
	let ok = true;
	const number = (typed: string): number | string => {
		const plain = typed.normalize("NFKC");
		ok &&= constantValue(plain) !== null;
		return Number.isFinite(Number(plain)) ? Number(plain) : plain;
	};
	const presets = Array.from(line.matchAll(/([^,、，=＝\s]+)\s*[=＝]\s*(?:"([^"]*)"|([^,、，]*))|[^,、，\s]+/g), ([part, value, quoted, name]) => {
		const label = (quoted ?? name ?? "").trim();
		return label ? { value: number(value), label } : number(value ?? part);
	});
	return { presets, ok };
}
