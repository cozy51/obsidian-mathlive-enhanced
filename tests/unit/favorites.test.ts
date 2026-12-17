import { describe, expect, it } from "vitest";
import { EXPORT_FORMAT, FavoriteStore, ImportError, cleanTags, parseFavoriteExport, sortFavorites, type Favorite } from "../../src/favorites/store";

function makeStore() {
	let list: Favorite[] = [];
	let clock = 1000;
	const store = new FavoriteStore(
		() => list,
		(next) => (list = next),
		async () => {},
		() => clock++
	);
	return { store, list: () => list };
}

const input = (name: string, latex: string, category = "", tags: string[] = []) => ({ name, latex, category, description: "", tags });

describe("FavoriteStore", () => {
	it("adds, edits, duplicates, moves and deletes", async () => {
		const { store, list } = makeStore();
		const a = await store.add(input("A", "a"));
		const b = await store.add(input("B", "b"));
		await store.update(a.id, { latex: "a^2", tags: ["x", "x", " y "] });
		expect(store.get(a.id)).toMatchObject({ latex: "a^2", tags: ["x", "y"] });
		const copy = await store.duplicate(a.id, " (copy)");
		expect(list().map((f) => f.name)).toEqual(["A", "A (copy)", "B"]);
		await store.move(b.id, -1);
		expect(list().map((f) => f.name)).toEqual(["A", "B", "A (copy)"]);
		await store.remove(copy!.id);
		expect(list().map((f) => f.name)).toEqual(["A", "B"]);
	});

	it("tracks use for recent and frequent ordering", async () => {
		const { store } = makeStore();
		const a = await store.add(input("A", "a"));
		const b = await store.add(input("B", "b"));
		await store.markUsed(a.id);
		await store.markUsed(b.id);
		await store.markUsed(a.id);
		expect(store.recent(5).map((f) => f.name)).toEqual(["A", "B"]);
		expect(sortFavorites(store.all(), "frequent").map((f) => f.name)).toEqual(["A", "B"]);
		expect(store.get(a.id)?.useCount).toBe(2);
	});

	it("filters by text, tag and category", async () => {
		const { store } = makeStore();
		await store.add(input("曲げ応力", "\\sigma=M/Z", "材料力学", ["beam"]));
		await store.add(input("Ohm", "V=IR", "電気"));
		expect(store.query({ text: "曲げ" }).map((f) => f.name)).toEqual(["曲げ応力"]);
		expect(store.query({ text: "beam" }).map((f) => f.name)).toEqual(["曲げ応力"]);
		expect(store.query({ category: "電気" }).map((f) => f.name)).toEqual(["Ohm"]);
		expect(store.categories()).toEqual(["材料力学", "電気"].sort((a, b) => a.localeCompare(b)));
	});

	it("exports and imports JSON without duplicates", async () => {
		const first = makeStore();
		await first.store.add(input("A", "a", "c", ["t"]));
		const json = first.store.exportJson();
		expect(JSON.parse(json).format).toBe(EXPORT_FORMAT);

		const second = makeStore();
		expect(await second.store.importJson(json)).toEqual({ added: 1, skipped: 0 });
		expect(await second.store.importJson(json)).toEqual({ added: 0, skipped: 1 });
		expect(second.list()[0]).toMatchObject({ name: "A", latex: "a", category: "c", tags: ["t"] });
	});

	it("rejects files that are not favorites", () => {
		expect(() => parseFavoriteExport("not json")).toThrow(ImportError);
		expect(() => parseFavoriteExport("{\"format\":\"other\"}")).toThrow(ImportError);
	});

	it("cleans tags", () => {
		expect(cleanTags("a, b,,#c ,a")).toEqual(["a", "b", "c"]);
	});
});
