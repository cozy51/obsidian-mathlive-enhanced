import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, normalizeSettings, settingsFromOriginal } from "../../src/settings";

describe("normalizeSettings", () => {
	it("returns defaults for missing or broken data", () => {
		expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
		expect(normalizeSettings("junk")).toEqual(DEFAULT_SETTINGS);
	});

	it("keeps valid values and drops wrong ones", () => {
		const result = normalizeSettings({ language: "ja", editorFontSize: "big", recentLimit: 9999, favorites: "x", unknown: 1, showRibbonIcon: false });
		expect(result.language).toBe("ja");
		expect(result.showRibbonIcon).toBe(false);
		expect(result.editorFontSize).toBe(DEFAULT_SETTINGS.editorFontSize);
		expect(result.recentLimit).toBe(DEFAULT_SETTINGS.recentLimit);
		expect(result.favorites).toEqual([]);
		expect("unknown" in result).toBe(false);
	});

	it("does not share default arrays between calls", () => {
		const a = normalizeSettings({});
		a.favorites.push({} as never);
		expect(normalizeSettings({}).favorites).toEqual([]);
	});

	it("is offline and account-free by default", () => {
		expect(DEFAULT_SETTINGS.enableLocalRecognition).toBe(false);
		expect(JSON.stringify(DEFAULT_SETTINGS)).not.toMatch(/token|account|credit|login/i);
	});
});

describe("settingsFromOriginal", () => {
	it("takes over matching settings only", () => {
		const result = settingsFromOriginal({ enableInlineMathWidgets: false, shorthands: "a:::b;", accountToken: "secret", enableInlineEditorMode: false });
		expect(result).toEqual({ enableInlineMathWidgets: false, shorthands: "a:::b;", livePreviewMode: "rendered" });
	});
});
