// Playwright fixtures: one Obsidian instance per worker, and a clean note and settings before
// every test. Every http(s) request the app makes is recorded, so tests can check that the plugin
// never goes online.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";
import { launchObsidian, PLUGIN_ID } from "./obsidian.mjs";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
export const NOTE_TEXT = fs.readFileSync(path.join(FIXTURES, "Test.md"), "utf8");
export { PLUGIN_ID };

export const test = base.extend({
	obsidian: [
		async ({}, use) => {
			const obsidian = await launchObsidian();
			const requests = [];
			obsidian.context.on("request", (request) => {
				const url = request.url();
				if (/^(https?|wss?):/i.test(url) && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
					requests.push(url);
				}
			});
			const defaults = await obsidian.page.evaluate((id) => JSON.parse(JSON.stringify(window.app.plugins.plugins[id].settings)), PLUGIN_ID);
			await use({ ...obsidian, defaults, requests });
			await obsidian.close();
		},
		{ scope: "worker", timeout: 180_000 },
	],

	page: async ({ obsidian }, use) => {
		const { page, defaults } = obsidian;
		const errors = [];
		const onPageError = (error) => {
			if (String(error.stack).includes(`plugin:${PLUGIN_ID}`)) {
				errors.push(error.stack);
			}
		};
		const onConsole = (message) => {
			if (message.type() === "error" && message.text().includes(PLUGIN_ID)) {
				errors.push(message.text());
			}
		};
		page.on("pageerror", onPageError);
		page.on("console", onConsole);
		await resetApp(page, defaults);
		await use(page);
		page.off("pageerror", onPageError);
		page.off("console", onConsole);
		expect(errors, "the plugin threw errors").toEqual([]);
	},
});

export { expect };

export async function resetApp(page, defaults, text = NOTE_TEXT) {
	await page.evaluate(() => {
		window.app.setting?.close();
		document.querySelectorAll(".notice").forEach((notice) => notice.remove());
		window.mathVirtualKeyboard?.hide();
		return true;
	});
	await expect(async () => {
		if ((await page.locator(".modal-container, .menu").count()) > 0) {
			await page.keyboard.press("Escape");
			await page.evaluate(() => {
				document.querySelectorAll(".modal-container .mle-confirm-modal button:not(.mod-cta):not(.mod-warning)").forEach((b) => b.click());
				return true;
			});
		}
		await expect(page.locator(".modal-container, .menu")).toHaveCount(0, { timeout: 1000 });
	}).toPass({ timeout: 15_000 });

	await page.evaluate(
		async ({ text, defaults, id }) => {
			const app = window.app;
			app.changeTheme("moonstone");
			const plugin = app.plugins.plugins[id];
			if (plugin.showRawLatex) {
				plugin.toggleRawLatex();
			}
			plugin.settings = JSON.parse(JSON.stringify(defaults));
			await plugin.saveSettings();
			plugin.applyLanguage?.();
			plugin.refreshEditors?.();
			const file = app.vault.getAbstractFileByPath("Test.md");
			const leaf = app.workspace.getLeaf(false);
			await leaf.openFile(file, { state: { mode: "source", source: false } });
			app.workspace.setActiveLeaf(leaf, { focus: true });
			const editor = leaf.view.editor;
			editor.setValue(text);
			editor.setCursor({ line: 0, ch: 0 });
			await leaf.view.save();
			return true;
		},
		{ text, defaults, id: PLUGIN_ID }
	);
	// A save left over from the previous test can land after the one above
	// on a slow machine: wait until the file on disk holds the note, saving again if not.
	await expect(async () => {
		const onDisk = await page.evaluate(async (text) => {
			const app = window.app;
			const view = app.workspace.getMostRecentLeaf()?.view;
			const current = await app.vault.adapter.read("Test.md");
			if (current !== text) {
				view?.editor?.setValue(text);
				await view?.save();
			}
			return current;
		}, text);
		expect(onDisk).toBe(text);
	}).toPass({ timeout: 10_000, intervals: [200, 300, 500] });
}

// Helpers shared by the specs.

export const noteText = (page) => page.evaluate(() => window.app.workspace.activeEditor.editor.getValue());

export const fileText = (page) => page.evaluate(() => window.app.vault.adapter.read("Test.md"));

export const setSettings = (page, values) =>
	page.evaluate(
		async ({ values, id }) => {
			const plugin = window.app.plugins.plugins[id];
			Object.assign(plugin.settings, values);
			await plugin.saveSettings();
			plugin.applyLanguage?.();
			plugin.refreshEditors?.();
			return true;
		},
		{ values, id: PLUGIN_ID }
	);

export const runCommand = (page, command) => page.evaluate((id) => window.app.commands.executeCommandById(id), `${PLUGIN_ID}:${command}`);

// Puts the cursor at the n-th occurrence of `text` in the note, `offset` characters into it.
export const placeCursor = (page, text, offset = 1, occurrence = 0) =>
	page.evaluate(
		({ text, offset, occurrence }) => {
			const editor = window.app.workspace.activeEditor.editor;
			const value = editor.getValue();
			let index = -1;
			for (let i = 0; i <= occurrence; i++) {
				index = value.indexOf(text, index + 1);
			}
			if (index < 0) {
				throw new Error(`"${text}" not found`);
			}
			editor.setCursor(editor.offsetToPos(index + offset));
			editor.focus();
			return true;
		},
		{ text, offset, occurrence }
	);

export const setMode = (page, mode, source = false) =>
	page.evaluate(
		async ({ mode, source }) => {
			const leaf = window.app.workspace.getLeaf(false);
			await leaf.setViewState({ ...leaf.getViewState(), state: { ...leaf.getViewState().state, mode, source } });
			return true;
		},
		{ mode, source }
	);

export const editorModal = (page) => page.locator(".modal.mle-editor-modal");
export const latexInput = (page) => page.locator(".mle-editor-modal .mle-latex-input");
export const confirmButton = (page) => page.locator(".mle-editor-modal .mle-confirm");
export const cancelButton = (page) => page.locator(".mle-editor-modal .mle-cancel");

// Replaces the LaTeX in the editor window's LaTeX box, as typing would.
export async function typeLatex(page, latex) {
	const input = latexInput(page);
	await input.fill(latex);
	await input.dispatchEvent("input");
}

export const modalLatex = (page) => page.evaluate(() => document.querySelector("#mle-editor-field")?.getValue?.("latex-expanded") ?? null);
