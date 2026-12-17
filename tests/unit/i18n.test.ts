import { describe, expect, it } from "vitest";
import { allResources, pick, resolveLanguage, setLanguage, t } from "../../src/i18n";
import { en } from "../../src/i18n/locales/en";
import { ja } from "../../src/i18n/locales/ja";

const placeholders = (text: string) => (text.match(/\{[a-z]+\}/gi) ?? []).sort();

describe("resources", () => {
	it("has the same keys in every language", () => {
		expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
	});

	it("has no empty strings", () => {
		for (const [language, resource] of Object.entries(allResources())) {
			for (const [key, value] of Object.entries(resource)) {
				expect(value.trim(), `${language}:${key}`).not.toBe("");
			}
		}
	});

	it("uses the same {placeholders} in both languages", () => {
		for (const key of Object.keys(en) as (keyof typeof en)[]) {
			expect(placeholders(ja[key]), key).toEqual(placeholders(en[key]));
		}
	});

	it("is really Japanese", () => {
		// Every Japanese string except brand names and symbols has Japanese characters in it.
		const exceptions = new Set(["editor.viewGui", "editor.viewLatex", "editor.latexLabel", "favorites.fieldLatex", "ribbon.title", "settings.languageEn", "settings.viewGui", "settings.viewLatex", "editor.titleFormat"]);
		for (const [key, value] of Object.entries(ja)) {
			if (exceptions.has(key)) {
				continue;
			}
			expect(/[\u3040-\u30ff\u4e00-\u9fff]/.test(value), key).toBe(true);
		}
	});
});

describe("resolveLanguage", () => {
	it("follows Obsidian on auto", () => {
		expect(resolveLanguage("auto", "ja")).toBe("ja");
		expect(resolveLanguage("auto", "en")).toBe("en");
		expect(resolveLanguage("auto", "fr")).toBe("en");
	});

	it("uses an explicit choice", () => {
		expect(resolveLanguage("ja", "en")).toBe("ja");
		expect(resolveLanguage("en", "ja")).toBe("en");
	});
});

describe("t", () => {
	it("switches language and fills placeholders", () => {
		setLanguage("ja");
		expect(t("common.cancel")).toBe("キャンセル");
		expect(t("favorites.useCount", { count: 3 })).toBe("3 回使用");
		setLanguage("en");
		expect(t("common.cancel")).toBe("Cancel");
		expect(t("favorites.useCount", { count: 3 })).toBe("used 3×");
	});

	it("picks localized text", () => {
		setLanguage("ja");
		expect(pick({ ja: "応力", en: "Stress" })).toBe("応力");
		setLanguage("en");
		expect(pick({ ja: "応力", en: "Stress" })).toBe("Stress");
		expect(pick("plain")).toBe("plain");
		expect(pick(undefined)).toBe("");
	});
});
