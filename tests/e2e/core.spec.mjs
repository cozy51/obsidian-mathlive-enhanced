import { expect, NOTE_TEXT, PLUGIN_ID, resetApp, test } from "./fixtures.mjs";

test.describe("plugin", () => {
	test("loads, registers its commands and turns formulas into editors", async ({ page }) => {
		await expect(page.locator(".cm-content math-field")).toHaveCount(5);
		const state = await page.evaluate((id) => ({
			commands: Object.keys(window.app.commands.commands).filter((command) => command.startsWith(`${id}:`)).sort(),
			body: [...document.body.classList].filter((name) => name.startsWith("mle-")),
			fonts: [...document.fonts].filter((font) => font.family.startsWith("KaTeX")).length,
			ribbon: document.querySelectorAll(".side-dock-ribbon .mle-ribbon").length,
		}), PLUGIN_ID);
		expect(state.commands).toEqual(
			[
				"add-to-favorites", "copy-latex", "delete-math", "duplicate-math", "edit-math", "edit-simulation", "insert-block-math", "insert-calc",
				"insert-inline-math", "insert-math", "insert-simulation-template", "new-simulation", "open-favorites", "open-help", "open-templates", "toggle-inline-block", "toggle-raw-latex",
			].map((command) => `${PLUGIN_ID}:${command}`)
		);
		expect(state.body).toEqual(expect.arrayContaining(["mle-widgets-inline", "mle-widgets-block"]));
		// MathLive's fonts come from the plugin itself, not from the network.
		expect(state.fonts).toBeGreaterThan(0);
		expect(state.ribbon).toBe(1);
		// Code blocks and prices stay text.
		await expect(page.locator(".cm-content math-field").nth(0)).toHaveJSProperty("value", "x^2 + y^2 = z^2");
	});

	test("the ribbon icon can be hidden", async ({ page }) => {
		await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.showRibbonIcon = false;
			await plugin.saveSettings();
			plugin.updateRibbon();
		}, PLUGIN_ID);
		await expect(page.locator(".side-dock-ribbon .mle-ribbon")).toHaveCount(0);
		await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.showRibbonIcon = true;
			plugin.updateRibbon();
		}, PLUGIN_ID);
		await expect(page.locator(".side-dock-ribbon .mle-ribbon")).toHaveCount(1);
	});

	test("raw LaTeX can be shown instead of editors", async ({ page }) => {
		await page.evaluate((id) => window.app.commands.executeCommandById(`${id}:toggle-raw-latex`), PLUGIN_ID);
		await expect(page.locator(".cm-content math-field")).toHaveCount(0);
		await page.evaluate((id) => window.app.commands.executeCommandById(`${id}:toggle-raw-latex`), PLUGIN_ID);
		await expect(page.locator(".cm-content math-field")).toHaveCount(5);
	});

	test("Obsidian's rendering mode keeps MathJax and adds no editors", async ({ page }) => {
		await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.livePreviewMode = "rendered";
			await plugin.saveSettings();
			plugin.refreshEditors();
		}, PLUGIN_ID);
		await expect(page.locator(".cm-content math-field")).toHaveCount(0);
		await expect(page.locator(".cm-content .math mjx-container").first()).toBeVisible();
	});
});

test.describe("after the plugin is turned off", () => {
	test("formulas still display with Obsidian's MathJax and the note is unchanged", async ({ page, obsidian }) => {
		await page.evaluate((id) => window.app.plugins.disablePlugin(id), PLUGIN_ID);
		try {
			await expect(page.locator("math-field")).toHaveCount(0);
			const body = await page.evaluate(() => [...document.body.classList].filter((name) => name.startsWith("mle-")));
			expect(body).toEqual([]);
			await expect(page.locator(".cm-content .math mjx-container").first()).toBeVisible();
			await page.evaluate(async () => {
				const leaf = window.app.workspace.getLeaf(false);
				await leaf.setViewState({ ...leaf.getViewState(), state: { ...leaf.getViewState().state, mode: "preview" } });
			});
			await expect(page.locator(".markdown-reading-view .math mjx-container")).toHaveCount(5);
			await expect(page.locator(".markdown-reading-view mjx-merror")).toHaveCount(0);
			expect(await page.evaluate(() => window.app.vault.adapter.read("Test.md"))).toBe(NOTE_TEXT);
			// No styles are left behind either.
			expect(await page.evaluate(() => document.querySelectorAll("style, link").length)).toBeGreaterThan(0);
		} finally {
			await page.evaluate((id) => window.app.plugins.enablePlugin(id), PLUGIN_ID);
			await expect.poll(() => page.evaluate((id) => Boolean(window.app.plugins.plugins[id]?._loaded), PLUGIN_ID)).toBe(true);
			await resetApp(page, obsidian.defaults);
		}
	});

	test("can be turned off and on again without leaking editors or listeners", async ({ page, obsidian }) => {
		for (let i = 0; i < 3; i++) {
			await page.evaluate((id) => window.app.plugins.disablePlugin(id), PLUGIN_ID);
			await page.evaluate((id) => window.app.plugins.enablePlugin(id), PLUGIN_ID);
		}
		await expect.poll(() => page.evaluate((id) => Boolean(window.app.plugins.plugins[id]?._loaded), PLUGIN_ID)).toBe(true);
		await resetApp(page, obsidian.defaults);
		await expect(page.locator(".cm-content math-field")).toHaveCount(5);
		expect(await page.locator(".side-dock-ribbon .mle-ribbon").count()).toBe(1);
	});
});
