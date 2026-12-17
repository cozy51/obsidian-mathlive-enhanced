// The original MathLive plugin ("mathlive") can be installed next to this one. Its real code isn't
// bundled here, so a stand-in with the same id checks how this plugin reacts to it.
import { expect, PLUGIN_ID, placeCursor, resetApp, runCommand, test } from "./fixtures.mjs";

test("with the original plugin enabled, in-note editors step aside and commands still work", async ({ page, obsidian }) => {
	await page.evaluate(async () => {
		const adapter = window.app.vault.adapter;
		const dir = `${window.app.vault.configDir}/plugins/mathlive`;
		await adapter.mkdir(dir);
		await adapter.write(`${dir}/manifest.json`, JSON.stringify({ id: "mathlive", name: "MathLive", version: "2.10.0", minAppVersion: "1.1.0", description: "stand-in", author: "test" }));
		await adapter.write(`${dir}/main.js`, 'const { Plugin } = require("obsidian"); module.exports = class extends Plugin { onload() {} };');
		await window.app.plugins.loadManifests();
		await window.app.plugins.enablePluginAndSave("mathlive");
		return true;
	});
	try {
		const ids = await page.evaluate(() => Object.keys(window.app.plugins.plugins));
		expect(ids).toEqual(expect.arrayContaining(["mathlive", PLUGIN_ID]));
		await page.evaluate((id) => {
			window.app.plugins.plugins[id].refreshEditors();
			return true;
		}, PLUGIN_ID);
		await expect(page.locator(".cm-content .mle-widget")).toHaveCount(0);
		// Obsidian's own rendering stays visible.
		await expect(page.locator(".cm-content .math mjx-container").first()).toBeVisible();
		// The windows still work.
		await placeCursor(page, "$\\sigma", 2);
		await runCommand(page, "edit-math");
		await expect(page.locator(".mle-editor-modal")).toBeVisible();
		await page.locator(".mle-editor-modal .mle-cancel").click();
		// CSS classes don't collide: nothing of the original's prefix is used here.
		const own = await page.evaluate(() => [...document.querySelectorAll("[class*='mathlive-'], [class*='obsidian-mathlive']")].length);
		expect(own).toBe(0);
	} finally {
		await page.evaluate(async () => {
			await window.app.plugins.disablePluginAndSave("mathlive");
			await window.app.vault.adapter.rmdir(`${window.app.vault.configDir}/plugins/mathlive`, true);
			return true;
		});
		await resetApp(page, obsidian.defaults);
	}
	await expect(page.locator(".cm-content .mle-widget")).toHaveCount(5);
});
