import { setMode, confirmButton, editorModal, expect, latexInput, noteText, PLUGIN_ID, placeCursor, runCommand, setSettings, test, typeLatex } from "./fixtures.mjs";

// Draws LaTeX with Obsidian's own MathJax, as notes are drawn, and returns what failed.
async function renderFailures(page, list) {
	// Obsidian loads MathJax the first time it draws a formula: the reading view does that.
	await setMode(page, "preview");
	await expect(page.locator(".markdown-reading-view mjx-container").first()).toBeVisible();
	await expect.poll(() => page.evaluate(() => typeof window.MathJax?.tex2chtml)).toBe("function");
	return page.evaluate(async (list) => {
		// Obsidian's renderMath() is MathJax's tex2chtml with Obsidian's own extensions loaded.
		const host = document.body.createDiv();
		const failures = [];
		for (const [name, latex] of list) {
			const el = window.MathJax.tex2chtml(latex, { display: true });
			host.appendChild(el);
			// Syntax errors become <mjx-merror>; unknown commands are drawn as red text.
			const error = el.querySelector("mjx-merror")?.getAttribute("data-mjx-error");
			const unknown = [...el.querySelectorAll("mjx-mtext[style*='color: red']")].map((e) => e.getAttribute("data-latex") ?? "").find((macro) => /^\\[a-zA-Z]+$/.test(macro));
			if (error || unknown) {
				failures.push(`${name}: ${latex} → ${error ?? `unknown ${unknown}`}`);
			}
		}
		host.remove();
		return failures;
	}, list);
}

test.describe("templates", () => {
	test("every built-in template, variable and unit draws without a MathJax error", async ({ page }) => {
		const list = await page.evaluate((id) => {
			const plugin = window.app.plugins.plugins[id];
			const out = [];
			for (const template of plugin.templates.all()) {
				out.push([template.id, template.latex]);
				for (const variable of template.variables) {
					out.push([`${template.id} symbol`, variable.symbol]);
					if (variable.unit) {
						out.push([`${template.id} unit`, variable.unit]);
					}
				}
			}
			return out;
		}, PLUGIN_ID);
		expect(list.length).toBeGreaterThan(150);
		// The check itself catches an unknown command.
		const failures = await renderFailures(page, [...list, ["sanity", "\\notACommand{x}"]]);
		expect(failures).toHaveLength(1);
		expect(failures[0]).toMatch(/^sanity/);
	});

	test("every template is accepted by the visual editor", async ({ page }) => {
		const failures = await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			const field = document.createElement("math-field");
			document.body.appendChild(field);
			const out = [];
			for (const template of plugin.templates.all()) {
				field.setValue(template.latex, { silenceNotifications: true });
				const back = field.getValue("latex-expanded");
				if (!back || back.includes("\\error") || /\\textcolor\{red\}/.test(back)) {
					out.push(`${template.id}: ${back}`);
				}
			}
			field.remove();
			return out;
		}, PLUGIN_ID);
		expect(failures).toEqual([]);
	});

	test("search and insert a template into the note", async ({ page }) => {
		await setSettings(page, { language: "ja" });
		await placeCursor(page, "Plain paragraph without math.", 29);
		await page.evaluate(() => {
			window.app.workspace.activeEditor.editor.replaceSelection("\n\n");
			return true;
		});
		await runCommand(page, "open-templates");
		const modal = page.locator(".mle-templates-modal");
		await expect(modal).toBeVisible();
		await modal.locator(".mle-search").fill("オーム");
		await expect(modal.locator(".mle-template-row")).toHaveCount(1);
		await modal.locator(".mle-template-row").first().click();
		await expect(modal.locator(".mle-detail-title")).toHaveText("オームの法則");
		await expect(modal.locator(".mle-variable-table tr")).toHaveCount(4);
		await modal.locator(".mle-detail-buttons .mle-insert-button").click();
		await expect(modal).toHaveCount(0);
		expect(await noteText(page)).toContain("Plain paragraph without math.\n\n$$\nV=I\\,R\n$$");
	});

	test("the mechanical design category lists the machine design formulas", async ({ page }) => {
		await setSettings(page, { language: "ja" });
		await runCommand(page, "open-templates");
		const modal = page.locator(".mle-templates-modal");
		await modal.locator(".mle-category-tab", { hasText: "機械設計" }).click();
		const names = await modal.locator(".mle-template-row .mle-template-name").allTextContents();
		for (const name of ["曲げ応力", "ねじり応力", "オイラーの座屈荷重", "安全率", "線膨張"]) {
			expect(names.join("|"), name).toContain(name);
		}
		await page.keyboard.press("Escape");
	});

	test("a template opened in the editor window can be changed before inserting", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "open-templates");
		const modal = page.locator(".mle-templates-modal");
		await modal.locator(".mle-search").fill("Newton");
		await modal.locator(".mle-template-row").first().click();
		await modal.locator(".mle-detail-more [aria-label='Open in editor'], .mle-detail-buttons button", { hasText: /Open in editor/ }).first().click();
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("F=m\\,a");
		await typeLatex(page, "F=ma");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("$F=ma$Plain paragraph");
	});

	test("user templates can be added, edited and deleted; built-ins hidden and restored", async ({ page }) => {
		const result = await page.evaluate(async (id) => {
			const store = window.app.plugins.plugins[id].templates;
			const added = await store.addUser({ name: "My formula", latex: "a=b", category: "Mine", description: "", variables: [], conditions: "", tags: [] });
			await store.update(added.id, { name: "My formula", latex: "a=c", category: "Mine", description: "", variables: [], conditions: "", tags: [] });
			const edited = store.get(added.id).latex;
			await store.remove(added.id);
			const gone = store.get(added.id) === undefined;
			await store.remove("phys.ohm");
			const hidden = !store.all().some((template) => template.id === "phys.ohm");
			await store.restoreBuiltins();
			const restored = store.all().some((template) => template.id === "phys.ohm");
			return { edited, gone, hidden, restored };
		}, PLUGIN_ID);
		expect(result).toEqual({ edited: "a=c", gone: true, hidden: true, restored: true });
	});
});

test.describe("toolbar", () => {
	test("every toolbar button draws without a MathJax error", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		await expect(editorModal(page)).toBeVisible();
		const tabs = page.locator(".mle-editor-modal .mle-toolbar-tab");
		const count = await tabs.count();
		expect(count).toBeGreaterThanOrEqual(10);
		let buttons = 0;
		for (let i = 0; i < count; i++) {
			await tabs.nth(i).click();
			await expect(page.locator(".mle-editor-modal .mle-palette-button").first()).toBeVisible();
			await expect(page.locator(".mle-editor-modal .mle-palette-button mjx-merror")).toHaveCount(0);
			const unknown = await page.evaluate(() =>
				[...document.querySelectorAll(".mle-editor-modal .mle-palette-button mjx-mtext[style*='color: red']")]
					.map((e) => e.getAttribute("data-latex") ?? "")
					.filter((macro) => /^\\[a-zA-Z]+$/.test(macro))
			);
			expect(unknown).toEqual([]);
			await expect(page.locator(".mle-editor-modal .mle-palette-button .mle-preview-fallback")).toHaveCount(0);
			buttons += await page.locator(".mle-editor-modal .mle-palette-button").count();
		}
		expect(buttons).toBeGreaterThan(150);
		await page.locator(".mle-editor-modal .mle-cancel").click();
	});

	test("every toolbar insert is accepted by the visual editor", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		await expect(editorModal(page)).toBeVisible();
		const failures = await page.evaluate(async () => {
			const out = [];
			const field = document.querySelector("#mle-editor-field");
			for (const button of document.querySelectorAll(".mle-editor-modal .mle-toolbar-tab")) {
				button.click();
				await new Promise((resolve) => setTimeout(resolve, 30));
				for (const item of document.querySelectorAll(".mle-editor-modal .mle-palette-button")) {
					field.setValue("", { silenceNotifications: true });
					item.click();
					const value = field.getValue("latex-expanded");
					if (!value || value.includes("\\error")) {
						out.push(`${item.getAttribute("data-item")}: ${value}`);
					}
				}
			}
			return out;
		});
		expect(failures).toEqual([]);
		await page.locator(".mle-editor-modal .mle-cancel").click();
		const discard = page.locator(".mle-confirm-modal button.mod-warning");
		if (await discard.count()) {
			await discard.click();
		}
	});
});

test.describe("favorites", () => {
	test("add from the editor window, then insert from the favorites list", async ({ page }) => {
		await setSettings(page, { language: "ja" });
		await placeCursor(page, "$\\sigma", 2);
		await runCommand(page, "edit-math");
		await expect(editorModal(page)).toBeVisible();
		await page.locator(".mle-editor-modal .mle-add-favorite").click();
		const form = page.locator(".mle-form-modal");
		await expect(form).toBeVisible();
		await form.locator(".setting-item", { hasText: "名前" }).locator("input").fill("垂直応力");
		await form.locator(".setting-item", { hasText: "カテゴリ" }).locator("input").fill("材料力学");
		await form.locator(".setting-item", { hasText: "タグ" }).locator("input").fill("応力, 基本");
		await form.locator("button.mod-cta").click();
		await expect(form).toHaveCount(0);
		await page.locator(".mle-editor-modal .mle-cancel").click();
		await expect(editorModal(page)).toHaveCount(0);

		const saved = await page.evaluate((id) => window.app.plugins.plugins[id].settings.favorites, PLUGIN_ID);
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject({ name: "垂直応力", latex: "\\sigma = \\frac{F}{A}", category: "材料力学", tags: ["応力", "基本"] });

		// Inserting copies it into the note; the favorite itself is not changed.
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "open-favorites");
		const modal = page.locator(".mle-favorites-modal");
		await modal.locator(".mle-search").fill("応力");
		await expect(modal.locator(".mle-list-item")).toHaveCount(1);
		await modal.locator(".mle-list-item .mle-insert-button").click();
		await expect(modal).toHaveCount(0);
		expect(await noteText(page)).toContain("$\\sigma = \\frac{F}{A}$Plain paragraph");
		const after = await page.evaluate((id) => window.app.plugins.plugins[id].settings.favorites[0], PLUGIN_ID);
		expect(after.useCount).toBe(1);
		expect(after.latex).toBe("\\sigma = \\frac{F}{A}");
	});

	test("export to a JSON file and import it back without duplicates", async ({ page }) => {
		const result = await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.favorites = [];
			await plugin.favorites.add({ name: "A", latex: "a", category: "c", description: "", tags: [] });
			await plugin.favorites.add({ name: "B", latex: "b", category: "", description: "", tags: [] });
			const json = plugin.favorites.exportJson();
			plugin.settings.favorites = [];
			const first = await plugin.favorites.importJson(json);
			const second = await plugin.favorites.importJson(json);
			return { first, second, names: plugin.favorites.all().map((f) => f.name) };
		}, PLUGIN_ID);
		expect(result).toEqual({ first: { added: 2, skipped: 0 }, second: { added: 0, skipped: 2 }, names: ["A", "B"] });

		await runCommand(page, "open-favorites");
		const modal = page.locator(".mle-favorites-modal");
		await modal.locator(".mle-list-actions button[aria-label='Export to JSON']").click();
		await expect.poll(() => page.evaluate(() => window.app.vault.getFiles().filter((file) => file.name.startsWith("mathlive-enhanced-favorites-")).length)).toBe(1);
		const exported = await page.evaluate(async () => {
			const file = window.app.vault.getFiles().find((f) => f.name.startsWith("mathlive-enhanced-favorites-"));
			const text = await window.app.vault.read(file);
			await window.app.vault.delete(file);
			return JSON.parse(text);
		});
		expect(exported.format).toBe("mathlive-enhanced-favorites");
		expect(exported.favorites.map((f) => f.name)).toEqual(["A", "B"]);
		await page.keyboard.press("Escape");
		await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.favorites = [];
			await plugin.saveSettings();
		}, PLUGIN_ID);
	});

	test("reorder, duplicate and delete in the list", async ({ page }) => {
		await page.evaluate(async (id) => {
			const plugin = window.app.plugins.plugins[id];
			plugin.settings.favorites = [];
			await plugin.favorites.add({ name: "First", latex: "1", category: "", description: "", tags: [] });
			await plugin.favorites.add({ name: "Second", latex: "2", category: "", description: "", tags: [] });
		}, PLUGIN_ID);
		await runCommand(page, "open-favorites");
		const modal = page.locator(".mle-favorites-modal");
		const names = () => modal.locator(".mle-list-name").allTextContents();
		await expect.poll(names).toEqual(["First", "Second"]);
		await modal.locator(".mle-list-item").nth(1).locator("button[aria-label='Move up']").click();
		await expect.poll(names).toEqual(["Second", "First"]);
		await modal.locator(".mle-list-item").nth(0).locator("button[aria-label='Duplicate']").click();
		await expect.poll(names).toEqual(["Second", "Second (copy)", "First"]);
		await modal.locator(".mle-list-item").nth(1).locator("button[aria-label='Delete']").click();
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await expect.poll(names).toEqual(["Second", "First"]);
		await page.keyboard.press("Escape");
	});
});
