import { describe, expect, it } from "vitest";
import { DEFAULT_FREQUENT, PALETTE, PALETTE_ITEMS } from "../../src/ui/palette";
import { structuralLatexError } from "../../src/latex/validate";
import { en } from "../../src/i18n/locales/en";

describe("palette", () => {
	it("has unique ids, names in both languages and valid LaTeX", () => {
		const ids = new Set<string>();
		for (const category of PALETTE) {
			expect(category.label in en, category.label).toBe(true);
			for (const item of category.items) {
				expect(ids.has(item.id), item.id).toBe(false);
				ids.add(item.id);
				expect(item.name.ja && item.name.en, item.id).toBeTruthy();
				expect(structuralLatexError(item.preview), `${item.id} preview`).toBeNull();
				// Placeholders are MathLive's, not LaTeX, so check the insert with them filled.
				expect(structuralLatexError(item.insert.replace(/#[@?]/g, "x")), `${item.id} insert`).toBeNull();
			}
		}
	});

	it("covers the requested structures", () => {
		for (const id of ["frac", "sup", "sub", "sqrt", "nroot", "paren", "abs", "sum", "int-def", "lim", "pmatrix22", "vec", "dydx", "pfpx", "sin", "log"]) {
			expect(PALETTE_ITEMS.has(id), id).toBe(true);
		}
	});

	it("only lists existing items as frequent", () => {
		for (const id of DEFAULT_FREQUENT) {
			expect(PALETTE_ITEMS.has(id), id).toBe(true);
		}
	});
});
