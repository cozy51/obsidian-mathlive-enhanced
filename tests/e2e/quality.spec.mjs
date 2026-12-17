// Offline behaviour, long notes, themes and screenshots for the documentation.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { confirmButton, editorModal, expect, noteText, PLUGIN_ID, placeCursor, resetApp, runCommand, setMode, setSettings, test, typeLatex } from "./fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHOTS = process.env.SCREENSHOT_DIR ?? path.join(ROOT, "test-results", "screenshots");

test.describe("offline", () => {
	test("the plugin makes no network requests while it is used", async ({ page, obsidian }) => {
		obsidian.requests.length = 0;
		await setSettings(page, { language: "ja" });
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		await page.locator(".mle-editor-modal .mle-toolbar-tab").nth(3).click();
		await page.locator(".mle-editor-modal [data-action='editor.toggleKeyboard']").click();
		await page.waitForTimeout(500);
		await typeLatex(page, "\\int_0^1 x\\,dx");
		await confirmButton(page).click();
		await runCommand(page, "open-templates");
		await page.keyboard.press("Escape");
		await runCommand(page, "open-favorites");
		await page.keyboard.press("Escape");
		await runCommand(page, "open-help");
		await page.keyboard.press("Escape");
		await setMode(page, "preview");
		await page.waitForTimeout(500);
		// Obsidian itself may check for updates; nothing may come from the plugin.
		const fromPlugin = obsidian.requests.filter((url) => !/obsidian\.md|gvt1\.com|googleapis/.test(url));
		expect(fromPlugin).toEqual([]);
	});

	test("the bundle contains no service addresses", async ({ page }) => {
		const source = await page.evaluate(async () => {
			const adapter = window.app.vault.adapter;
			return adapter.read(`${window.app.vault.configDir}/plugins/mathlive-enhanced/main.js`);
		});
		for (const banned of ["mathlive.danz.blog", "api.mathpix", "googleapis.com/oauth", "accounts.google.com", "stripe", "posthog", "sentry.io", "mixpanel"]) {
			expect(source.includes(banned), banned).toBe(false);
		}
	});
});

test.describe("long notes", () => {
	test("a note with 1,000 formulas stays responsive", async ({ page, obsidian }) => {
		const lines = [];
		for (let i = 0; i < 500; i++) {
			lines.push(`Line ${i}: inline $x_{${i}}^2 + \\alpha_${i}$ and $\\frac{${i}}{2}$ text.`, "");
			if (i % 50 === 0) {
				lines.push("$$", `\\sum_{k=0}^{${i}} k^2`, "$$", "");
			}
		}
		const text = lines.join("\n");
		const openTime = await page.evaluate(async (text) => {
			const start = performance.now();
			const editor = window.app.workspace.activeEditor.editor;
			editor.setValue(text);
			await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
			return performance.now() - start;
		}, text);
		// Typing in the note: time for 20 edits with the formulas around.
		const typing = await page.evaluate(async () => {
			const editor = window.app.workspace.activeEditor.editor;
			editor.setCursor({ line: 2, ch: 0 });
			const start = performance.now();
			for (let i = 0; i < 20; i++) {
				editor.replaceRange("a", editor.getCursor());
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
			return (performance.now() - start) / 20;
		});
		// Scrolling to the end and back.
		const scroll = await page.evaluate(async () => {
			const scroller = document.querySelector(".markdown-source-view .cm-scroller");
			const start = performance.now();
			for (let i = 0; i < 10; i++) {
				scroller.scrollTop = (scroller.scrollHeight * i) / 10;
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
			return performance.now() - start;
		});
		console.log(`long note: set ${Math.round(openTime)} ms, per keystroke ${typing.toFixed(1)} ms, 10 scroll steps ${Math.round(scroll)} ms`);
		test.info().annotations.push({ type: "performance", description: `set ${Math.round(openTime)} ms; keystroke ${typing.toFixed(1)} ms; scroll ${Math.round(scroll)} ms` });
		// Only the visible formulas become editors.
		const editors = await page.locator(".cm-content math-field").count();
		expect(editors).toBeLessThan(400);
		expect(typing).toBeLessThan(100);
		// Editing a formula deep in the note works.
		await placeCursor(page, "$\\frac{400}{2}$", 3);
		await runCommand(page, "edit-math");
		await typeLatex(page, "\\frac{400}{3}");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("Line 400: inline $x_{400}^2 + \\alpha_400$ and $\\frac{400}{3}$ text.");
		await resetApp(page, obsidian.defaults);
	});
});

test.describe("themes", () => {
	for (const theme of ["moonstone", "obsidian"]) {
		test(`${theme === "obsidian" ? "dark" : "light"} theme: note, editor window, templates`, async ({ page }) => {
			await page.setViewportSize?.({ width: 1280, height: 800 }).catch?.(() => {});
			await setSettings(page, { language: "ja", showPreview: true });
			await page.evaluate((theme) => {
				window.app.changeTheme(theme);
				return true;
			}, theme);
			const name = theme === "obsidian" ? "dark" : "light";
			await expect(page.locator(".cm-content math-field")).toHaveCount(5);
			await page.waitForTimeout(500);
			await page.screenshot({ path: path.join(SHOTS, `${name}-note.png`) });

			// Text stays readable: formula colour differs from its background.
			const colors = await page.evaluate(() => {
				const field = document.querySelector(".cm-content math-field");
				const style = getComputedStyle(field);
				return { color: style.color, background: getComputedStyle(document.querySelector(".markdown-source-view")).backgroundColor };
			});
			expect(colors.color).not.toBe(colors.background);

			await placeCursor(page, "$\\sigma", 2);
			await runCommand(page, "edit-math");
			await expect(editorModal(page)).toBeVisible();
			await page.waitForTimeout(500);
			await page.screenshot({ path: path.join(SHOTS, `${name}-editor.png`) });
			await page.locator(".mle-editor-modal .mle-cancel").click();

			await runCommand(page, "open-templates");
			await page.locator(".mle-templates-modal .mle-category-tab", { hasText: "機械設計" }).click();
			await page.locator(".mle-templates-modal .mle-template-row", { hasText: "曲げ応力" }).first().click();
			await page.waitForTimeout(300);
			await page.screenshot({ path: path.join(SHOTS, `${name}-templates.png`) });
			await page.keyboard.press("Escape");
		});
	}
});

test("settings and favorites screenshots", async ({ page }) => {
	await setSettings(page, { language: "ja" });
	await page.evaluate(async (id) => {
		const plugin = window.app.plugins.plugins[id];
		plugin.settings.favorites = [];
		await plugin.favorites.add({ name: "曲げ応力", latex: "\\sigma_b=\\frac{M}{Z}", category: "材料力学", description: "はりの最大曲げ応力", tags: ["応力"] });
		await plugin.favorites.add({ name: "ねじり応力", latex: "\\tau=\\frac{16T}{\\pi d^3}", category: "材料力学", description: "", tags: ["軸"] });
		await plugin.favorites.add({ name: "動力", latex: "P=\\frac{2\\pi nT}{60}", category: "動力", description: "", tags: [] });
		window.app.setting.shouldUsePopout = () => false;
		window.app.setting.open();
		return true;
	}, PLUGIN_ID);
	await expect(async () => {
		await page.evaluate((id) => {
			window.app.setting.openTabById(id);
			return true;
		}, PLUGIN_ID);
		await expect(page.locator(".mle-settings")).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 10_000 });
	await page.waitForTimeout(300);
	await page.screenshot({ path: path.join(SHOTS, "light-settings.png") });
	await page.evaluate(() => {
		window.app.setting.close();
		return true;
	});
	await runCommand(page, "open-favorites");
	await expect(page.locator(".mle-favorites-modal .mle-list-item")).toHaveCount(3);
	await page.waitForTimeout(300);
	await page.screenshot({ path: path.join(SHOTS, "light-favorites.png") });
	await page.keyboard.press("Escape");
	await page.evaluate(async (id) => {
		const plugin = window.app.plugins.plugins[id];
		plugin.settings.favorites = [];
		await plugin.saveSettings();
	}, PLUGIN_ID);
});
