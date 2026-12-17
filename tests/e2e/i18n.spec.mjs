import { editorModal, expect, PLUGIN_ID, placeCursor, runCommand, setSettings, test } from "./fixtures.mjs";

const SECTIONS = {
	ja: ["一般", "言語", "エディタ", "ライブプレビュー", "外観", "数式キーボード", "クリック操作", "お気に入り", "テンプレート", "計算", "数式認識（任意）", "詳細"],
	en: ["General", "Language", "Editor window", "Live Preview", "Appearance", "Math keyboard", "Clicks on formulas", "Favorites", "Templates", "Calculation", "Formula recognition (optional)", "Advanced"],
};

async function openSettings(page) {
	await page.evaluate(() => {
		// Settings may open in a window of its own; the test reads it in the main window.
		window.app.setting.shouldUsePopout = () => false;
		window.app.setting.open();
		return true;
	});
	await expect(page.locator(".modal.mod-settings")).toBeVisible();
	await expect(async () => {
		await page.evaluate((id) => {
			window.app.setting.openTabById(id);
			return true;
		}, PLUGIN_ID);
		await expect(page.locator(".mle-settings")).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 10_000 });
}

async function closeSettings(page) {
	await page.evaluate(() => {
		window.app.setting.close();
		return true;
	});
}

for (const language of ["ja", "en"]) {
	test(`the whole UI is shown in ${language}`, async ({ page }) => {
		await setSettings(page, { language });
		await openSettings(page);
		const headings = await page.locator(".mle-settings .setting-item-heading .setting-item-name").allTextContents();
		expect(headings).toEqual(SECTIONS[language]);
		await closeSettings(page);

		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		await expect(editorModal(page)).toBeVisible();
		const texts = await page.evaluate(() => ({
			title: document.querySelector(".mle-editor-modal .modal-title").textContent,
			confirm: document.querySelector(".mle-editor-modal .mle-confirm").textContent,
			cancel: document.querySelector(".mle-editor-modal .mle-cancel").textContent,
			tabs: [...document.querySelectorAll(".mle-editor-modal .mle-toolbar-tab")].map((tab) => tab.textContent),
			labels: [...document.querySelectorAll(".mle-editor-modal [aria-label]")].map((el) => el.getAttribute("aria-label")),
		}));
		if (language === "ja") {
			expect(texts.title).toBe("新しい数式（インライン）");
			expect(texts.confirm).toMatch(/^挿入/);
			expect(texts.cancel).toBe("キャンセル");
			expect(texts.tabs[0]).toBe("よく使う");
			expect(texts.tabs).toContain("ギリシャ文字");
			expect(texts.labels).toContain("数式キーボードの表示/非表示");
		} else {
			expect(texts.title).toBe("New formula (Inline)");
			expect(texts.confirm).toMatch(/^Insert/);
			expect(texts.cancel).toBe("Cancel");
			expect(texts.tabs[0]).toBe("Frequent");
		}
		await page.locator(".mle-editor-modal .mle-cancel").click();

		await runCommand(page, "open-templates");
		await expect(page.locator(".mle-templates-modal")).toBeVisible();
		await expect(page.locator(".mle-templates-modal .mle-category-tab").nth(1)).toHaveText(language === "ja" ? "基本数学" : "Basic math");
		await page.keyboard.press("Escape");

		await runCommand(page, "open-favorites");
		await expect(page.locator(".mle-favorites-modal .mle-empty")).toContainText(language === "ja" ? "お気に入りはまだありません" : "No favorites yet");
		await page.keyboard.press("Escape");

		await runCommand(page, "open-help");
		await expect(page.locator(".mle-help-modal .modal-title")).toHaveText(language === "ja" ? "数式の書き方" : "How to write formulas");
		await page.keyboard.press("Escape");
	});
}

test("the language can be switched without restarting, and command names follow on reload", async ({ page }) => {
	await setSettings(page, { language: "ja" });
	await openSettings(page);
	await expect(page.locator(".mle-settings .setting-item-heading").first()).toHaveText("一般");
	// Change the language from the settings tab itself.
	const languageSelect = page.locator(".mle-settings .setting-item").filter({ has: page.locator(".setting-item-name", { hasText: /^表示言語$/ }) }).locator("select:visible").first();
	await languageSelect.selectOption("en");
	await expect(page.locator(".mle-settings .setting-item-heading").first()).toHaveText("General");
	await closeSettings(page);

	await page.evaluate(async (id) => {
		const plugin = window.app.plugins.plugins[id];
		plugin.settings.language = "ja";
		await plugin.saveSettings();
		await window.app.plugins.disablePlugin(id);
		await window.app.plugins.enablePlugin(id);
		return true;
	}, PLUGIN_ID);
	await expect.poll(() => page.evaluate((id) => window.app.commands.commands[`${id}:insert-math`]?.name, PLUGIN_ID)).toMatch(/数式を挿入$/);
	await setSettings(page, { language: "en" });
	await page.evaluate(async (id) => {
		await window.app.plugins.disablePlugin(id);
		await window.app.plugins.enablePlugin(id);
		return true;
	}, PLUGIN_ID);
	await expect.poll(() => page.evaluate((id) => window.app.commands.commands[`${id}:insert-math`]?.name, PLUGIN_ID)).toMatch(/Insert formula$/);
});

test("automatic language follows Obsidian's language", async ({ page }) => {
	const previous = await page.evaluate(() => window.localStorage.getItem("language"));
	try {
		for (const [obsidian, expected] of [["ja", "新しい数式（インライン）"], ["en", "New formula (Inline)"], ["fr", "New formula (Inline)"]]) {
			await page.evaluate(
				({ id, obsidian }) => {
					window.localStorage.setItem("language", obsidian);
					const plugin = window.app.plugins.plugins[id];
					plugin.settings.language = "auto";
					plugin.applyLanguage();
					return true;
				},
				{ id: PLUGIN_ID, obsidian }
			);
			await placeCursor(page, "Plain paragraph", 0);
			await runCommand(page, "insert-inline-math");
			await expect(page.locator(".mle-editor-modal .modal-title")).toHaveText(expected);
			await page.locator(".mle-editor-modal .mle-cancel").click();
			await expect(editorModal(page)).toHaveCount(0);
		}
	} finally {
		await page.evaluate((value) => {
			if (value === null) {
				window.localStorage.removeItem("language");
			} else {
				window.localStorage.setItem("language", value);
			}
			return true;
		}, previous);
	}
});
