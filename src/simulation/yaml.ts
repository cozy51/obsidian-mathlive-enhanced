// Writing a simulation back to its YAML. Only what changed is touched, so comments, order, quoting
// and settings this version doesn't know stay as the user wrote them, and a Git diff shows just the
// change. No Obsidian imports (tests/unit/simulation-config.test.ts).

import { type Document, isMap, isPair, isScalar, isSeq, Pair, parseDocument, Scalar, type YAMLMap } from "yaml";

export type RawSimulation = Record<string, unknown>;

const isRaw = (value: unknown): value is RawSimulation => typeof value === "object" && value !== null && !Array.isArray(value);

function same(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

// The definition as plain values, for the editor window. Empty when it can't be read.
export function readRaw(source: string): RawSimulation | null {
	const doc = parseDocument(source);
	if (doc.errors.length > 0) {
		return null;
	}
	const value: unknown = doc.toJS({ maxAliasCount: 50 });
	if (value === null || value === undefined) {
		return {};
	}
	return isRaw(value) ? value : null;
}

const OUTPUT = { lineWidth: 0, flowCollectionPadding: false } as const;

function text(doc: Document): string {
	return doc.toString(OUTPUT).replace(/\n+$/, "");
}

export function writeRaw(raw: RawSimulation): string {
	return updateYaml("", raw);
}

// `source` with its values changed to `next`.
export function updateYaml(source: string, next: RawSimulation): string {
	const doc = parseDocument(source);
	if (doc.errors.length > 0 || !isMap(doc.contents)) {
		doc.contents = doc.createNode({}) as never;
		doc.errors.length = 0;
	}
	merge(doc, doc.contents, next, true);
	return text(doc);
}

function keyOf(pair: unknown): string {
	const key = isPair(pair) ? pair.key : null;
	return String(isScalar(key) ? key.value : key);
}

function create(doc: Document, value: unknown): unknown {
	const node = doc.createNode(value);
	// Short lists of numbers read best on one line: presets: [1, 2, 5].
	const tidy = (each: unknown) => {
		if (isSeq(each)) {
			if (each.items.length > 0 && each.items.every(isScalar)) {
				each.flow = true;
			} else {
				each.items.forEach(tidy);
			}
		} else if (isMap(each)) {
			each.items.forEach((pair) => tidy(pair.value));
		} else if (isScalar(each) && typeof each.value === "string" && each.value.includes("\\")) {
			// LaTeX is safest in single quotes, where a backslash is only a backslash.
			each.type = each.value.includes("\n") ? Scalar.BLOCK_LITERAL : Scalar.QUOTE_SINGLE;
		}
	};
	tidy(node);
	return node;
}

function merge(doc: Document, map: YAMLMap, next: RawSimulation, top = false) {
	const keys = Object.keys(next).filter((key) => next[key] !== undefined);
	map.items = map.items.filter((pair) => keys.includes(keyOf(pair)));
	for (const key of keys) {
		const pair = map.items.find((each) => keyOf(each) === key);
		const value = next[key];
		if (!pair) {
			const added = new Pair(doc.createNode(key), create(doc, value) as never);
			if (top && isRaw(value) && map.items.length > 0) {
				(added.key as Scalar).spaceBefore = true;
			}
			map.items.push(added);
			continue;
		}
		const node: unknown = pair.value;
		const current: unknown = isMap(node) || isSeq(node) || isScalar(node) ? node.toJS(doc) : node;
		if (same(current, value)) {
			continue;
		}
		if (isMap(node) && isRaw(value)) {
			merge(doc, node, value);
		} else if (isSeq(node) && Array.isArray(value) && !node.flow && node.items.length === value.length && value.every(isRaw) && node.items.every(isMap)) {
			node.items.forEach((item, index) => merge(doc, item, value[index]));
		} else if (isScalar(node) && (typeof value === "string" || typeof value === "number" || typeof value === "boolean")) {
			// The same node keeps its comment and, for texts, its quotes.
			const wasText = typeof node.value === "string";
			node.value = value;
			delete node.source;
			delete node.format;
			if (typeof value === "string" && value.includes("\\") && !value.includes("\n")) {
				node.type = Scalar.QUOTE_SINGLE;
			} else if (!wasText || typeof value !== "string") {
				node.type = undefined;
			}
		} else {
			pair.value = create(doc, value);
		}
	}
	// The order of the variables is the order of the controls.
	const order = new Map(keys.map((key, index) => [key, index]));
	const existing = map.items.map(keyOf);
	if (!same(existing, keys)) {
		map.items.sort((a, b) => (order.get(keyOf(a)) ?? 0) - (order.get(keyOf(b)) ?? 0));
	}
}

// New starting values, by variable name as written: for "save the current values".
export function withDefaults(source: string, values: ReadonlyMap<string, number>): string | null {
	const raw = readRaw(source);
	if (!raw) {
		return null;
	}
	const set = (entry: unknown, value: number): unknown => (isRaw(entry) ? { ...entry, default: value } : { default: value });
	if (Array.isArray(raw.variables)) {
		raw.variables = raw.variables.map((entry: unknown) => {
			const value = isRaw(entry) && typeof entry.name === "string" ? values.get(entry.name.trim()) : undefined;
			return value === undefined ? entry : set(entry, value);
		});
	} else if (isRaw(raw.variables)) {
		const next: RawSimulation = {};
		for (const [key, entry] of Object.entries(raw.variables)) {
			const value = values.get(key);
			next[key] = value === undefined ? entry : isRaw(entry) ? set(entry, value) : value;
		}
		raw.variables = next;
	}
	return updateYaml(source, raw);
}
