// Favorite formulas: kept in the plugin's data, listed, searched, sorted, exported and imported as
// JSON. Inserting one copies its LaTeX, so editing the inserted formula never changes the favorite.
// No Obsidian imports, so this is unit tested (tests/unit/favorites.test.ts).

export interface Favorite {
	id: string;
	name: string;
	latex: string;
	category: string;
	description: string;
	tags: string[];
	createdAt: number;
	updatedAt: number;
	useCount: number;
	lastUsedAt: number;
}

export type FavoriteInput = Pick<Favorite, "name" | "latex" | "category" | "description" | "tags">;
export type FavoriteSortMode = "manual" | "frequent" | "recent" | "name";

export const EXPORT_FORMAT = "mathlive-enhanced-favorites";
export const EXPORT_VERSION = 1;

export function newId(prefix = "fav"): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function cleanTags(tags: string[] | string): string[] {
	const list = Array.isArray(tags) ? tags : tags.split(/[,、\s]+/);
	const seen = new Set<string>();
	const result: string[] = [];
	for (const tag of list) {
		const clean = tag.trim().replace(/^#/, "");
		if (clean && !seen.has(clean.toLowerCase())) {
			seen.add(clean.toLowerCase());
			result.push(clean);
		}
	}
	return result;
}

export class FavoriteStore {
	constructor(
		private readonly list: () => Favorite[],
		private readonly setList: (favorites: Favorite[]) => void,
		private readonly save: () => Promise<void>,
		private readonly now: () => number = () => Date.now()
	) {}

	all(): Favorite[] {
		return this.list();
	}

	get(id: string): Favorite | undefined {
		return this.list().find((favorite) => favorite.id === id);
	}

	async add(input: FavoriteInput): Promise<Favorite> {
		const time = this.now();
		const favorite: Favorite = {
			id: newId(),
			name: input.name.trim() || input.latex.trim().slice(0, 40),
			latex: input.latex.trim(),
			category: input.category.trim(),
			description: input.description.trim(),
			tags: cleanTags(input.tags),
			createdAt: time,
			updatedAt: time,
			useCount: 0,
			lastUsedAt: 0,
		};
		this.setList([...this.list(), favorite]);
		await this.save();
		return favorite;
	}

	async update(id: string, input: Partial<FavoriteInput>): Promise<Favorite | undefined> {
		let updated: Favorite | undefined;
		this.setList(
			this.list().map((favorite) => {
				if (favorite.id !== id) {
					return favorite;
				}
				updated = {
					...favorite,
					...(input.name !== undefined ? { name: input.name.trim() || favorite.name } : {}),
					...(input.latex !== undefined ? { latex: input.latex.trim() } : {}),
					...(input.category !== undefined ? { category: input.category.trim() } : {}),
					...(input.description !== undefined ? { description: input.description.trim() } : {}),
					...(input.tags !== undefined ? { tags: cleanTags(input.tags) } : {}),
					updatedAt: this.now(),
				};
				return updated;
			})
		);
		await this.save();
		return updated;
	}

	async remove(id: string): Promise<void> {
		this.setList(this.list().filter((favorite) => favorite.id !== id));
		await this.save();
	}

	async duplicate(id: string, copySuffix: string): Promise<Favorite | undefined> {
		const index = this.list().findIndex((favorite) => favorite.id === id);
		if (index < 0) {
			return undefined;
		}
		const source = this.list()[index];
		const time = this.now();
		const copy: Favorite = { ...source, tags: [...source.tags], id: newId(), name: `${source.name}${copySuffix}`, createdAt: time, updatedAt: time, useCount: 0, lastUsedAt: 0 };
		const next = [...this.list()];
		next.splice(index + 1, 0, copy);
		this.setList(next);
		await this.save();
		return copy;
	}

	// Moves a favorite up (-1) or down (+1) in the manual order.
	async move(id: string, delta: number): Promise<void> {
		const next = [...this.list()];
		const index = next.findIndex((favorite) => favorite.id === id);
		const target = index + delta;
		if (index < 0 || target < 0 || target >= next.length) {
			return;
		}
		const [item] = next.splice(index, 1);
		next.splice(target, 0, item);
		this.setList(next);
		await this.save();
	}

	async markUsed(id: string): Promise<void> {
		const time = this.now();
		this.setList(this.list().map((favorite) => (favorite.id === id ? { ...favorite, useCount: favorite.useCount + 1, lastUsedAt: time } : favorite)));
		await this.save();
	}

	categories(): string[] {
		return Array.from(new Set(this.list().map((favorite) => favorite.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
	}

	recent(limit: number): Favorite[] {
		return this.list()
			.filter((favorite) => favorite.lastUsedAt > 0)
			.sort((a, b) => b.lastUsedAt - a.lastUsedAt)
			.slice(0, limit);
	}

	query(options: { text?: string; category?: string; sort?: FavoriteSortMode }): Favorite[] {
		const words = (options.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
		let result = this.list().filter((favorite) => {
			if (options.category && favorite.category !== options.category) {
				return false;
			}
			if (words.length === 0) {
				return true;
			}
			const haystack = [favorite.name, favorite.latex, favorite.category, favorite.description, ...favorite.tags].join("\n").toLowerCase();
			return words.every((word) => haystack.includes(word));
		});
		result = sortFavorites(result, options.sort ?? "manual");
		return result;
	}

	exportJson(): string {
		return JSON.stringify(
			{
				format: EXPORT_FORMAT,
				version: EXPORT_VERSION,
				exportedAt: new Date(this.now()).toISOString(),
				favorites: this.list().map(({ name, latex, category, description, tags }) => ({ name, latex, category, description, tags })),
			},
			null,
			2
		);
	}

	// Adds the favorites in an export. Ones with the same name and LaTeX as an existing favorite are
	// skipped, so importing twice adds nothing. Throws on text that is not an export.
	async importJson(text: string): Promise<{ added: number; skipped: number }> {
		const entries = parseFavoriteExport(text);
		const existing = new Set(this.list().map((favorite) => `${favorite.name}\u0000${favorite.latex}`));
		const time = this.now();
		const added: Favorite[] = [];
		let skipped = 0;
		for (const entry of entries) {
			const key = `${entry.name}\u0000${entry.latex}`;
			if (existing.has(key)) {
				skipped += 1;
				continue;
			}
			existing.add(key);
			added.push({ ...entry, id: newId(), createdAt: time, updatedAt: time, useCount: 0, lastUsedAt: 0 });
		}
		if (added.length > 0) {
			this.setList([...this.list(), ...added]);
			await this.save();
		}
		return { added: added.length, skipped };
	}
}

export function sortFavorites(list: Favorite[], mode: FavoriteSortMode): Favorite[] {
	const copy = [...list];
	switch (mode) {
		case "frequent":
			return copy.sort((a, b) => b.useCount - a.useCount || b.lastUsedAt - a.lastUsedAt);
		case "recent":
			return copy.sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.updatedAt - a.updatedAt);
		case "name":
			return copy.sort((a, b) => a.name.localeCompare(b.name));
		default:
			return copy;
	}
}

export class ImportError extends Error {}

export function parseFavoriteExport(text: string): FavoriteInput[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new ImportError("invalid-json");
	}
	const list = Array.isArray(data)
		? data
		: data && typeof data === "object" && Array.isArray((data as { favorites?: unknown }).favorites)
			? (data as { favorites: unknown[] }).favorites
			: null;
	if (!list) {
		throw new ImportError("not-an-export");
	}
	const result: FavoriteInput[] = [];
	for (const item of list) {
		if (!item || typeof item !== "object") {
			continue;
		}
		const entry = item as Record<string, unknown>;
		if (typeof entry.latex !== "string" || !entry.latex.trim()) {
			continue;
		}
		const latex = entry.latex.trim();
		result.push({
			name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : latex.slice(0, 40),
			latex,
			category: typeof entry.category === "string" ? entry.category.trim() : "",
			description: typeof entry.description === "string" ? entry.description.trim() : "",
			tags: Array.isArray(entry.tags) ? cleanTags(entry.tags.filter((tag): tag is string => typeof tag === "string")) : typeof entry.tags === "string" ? cleanTags(entry.tags) : [],
		});
	}
	return result;
}
