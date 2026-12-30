// Calculation (Mathcad-style) features in the real app: the editor window's calculation mode, the
// calculation blocks in the note, several formulas sharing variables, errors, and what is saved.
import { cancelButton, confirmButton, editorModal, expect, fileText, placeCursor, PLUGIN_ID, resetApp, runCommand, setMode, setSettings, test, typeLatex } from "./fixtures.mjs";

const CALC_NOTE = [
	"# Calc",
	"",
	"$$",
	"A=b\\,h",
	"$$",
	"",
	"```mle-calc",
	"b = 10 [mm]",
	"h = 10 [mm]",
	"```",
	"",
	"$$",
	"\\sigma=\\frac{F}{A}",
	"$$",
	"",
	"```mle-calc",
	"F = 1000 [N]  // 荷重",
	"```",
	"",
	"$$",
	"q=\\frac{F}{c}",
	"$$",
	"",
	"```mle-calc",
	"c = 0",
	"```",
	"",
].join("\n");

const valueInput = (scope, name) => scope.locator(`.mle-calc-row[data-name="${name}"] input[data-field="value"]`);
const unitInput = (scope, name) => scope.locator(`.mle-calc-row[data-name="${name}"] input[data-field="unit"]`);
const result = (scope, key) => scope.locator(`.mle-calc-result[data-key="${key}"]`);

test.describe("calculation in the editor window", () => {
	test("calculates while typing and saves the formula with its calculation block", async ({ page }) => {
		await placeCursor(page, "Plain paragraph without math.", 29);
		await page.evaluate(() => {
			window.app.workspace.activeEditor.editor.replaceSelection("\n\n");
			return true;
		});
		await runCommand(page, "insert-calc");
		const modal = editorModal(page);
		await expect(modal).toBeVisible();
		await expect(modal.locator(".mle-mode-switch button[data-value='calc']")).toHaveAttribute("aria-checked", "true");
		await typeLatex(page, "\\sigma=\\frac{F}{A}");
		await expect(valueInput(modal, "F")).toBeVisible();
		await expect(valueInput(modal, "A")).toBeVisible();
		// Not entered yet: a calm "not entered" state, no error.
		await expect(result(modal, "σ")).toHaveClass(/is-pending/);
		await valueInput(modal, "F").fill("1000");
		await unitInput(modal, "F").fill("N");
		await valueInput(modal, "A").fill("100");
		await unitInput(modal, "A").fill("mm^2");
		await expect(result(modal, "σ")).toHaveAttribute("data-value", "10 MPa");
		await expect(result(modal, "σ")).toHaveClass(/is-ok/);
		await confirmButton(page).click();
		await expect(modal).toHaveCount(0);
		await expect.poll(() => fileText(page)).toContain("Plain paragraph without math.\n\n$$\n\\sigma=\\frac{F}{A}\n$$\n```mle-calc\n");
		const block = (await fileText(page)).split("```mle-calc\n")[1].split("```")[0];
		// The values as entered, with the template's descriptions; never the result.
		expect(block).toMatch(/^F = 1000 \[N\]/m);
		expect(block).toMatch(/^A = 100 \[mm\^2\]/m);
		expect(block).not.toContain("MPa");
		expect(block).not.toMatch(/^σ = /m);
	});

	test("a unit that does not fit is reported, never shown as a number", async ({ page }) => {
		await placeCursor(page, "Plain paragraph without math.", 29);
		await page.evaluate(() => {
			window.app.workspace.activeEditor.editor.replaceSelection("\n\n");
			return true;
		});
		await runCommand(page, "insert-calc");
		const modal = editorModal(page);
		await typeLatex(page, "s=a+b");
		await valueInput(modal, "a").fill("1");
		await unitInput(modal, "a").fill("mm");
		await valueInput(modal, "b").fill("2");
		await unitInput(modal, "b").fill("N");
		await expect(result(modal, "s")).toHaveClass(/is-error/);
		await expect(result(modal, "s")).not.toHaveAttribute("data-value", /.*/);
		await expect(result(modal, "s").locator(".mle-calc-message.is-error")).toHaveCount(1);
		await cancelButton(page).click();
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await expect(modal).toHaveCount(0);
	});
});

const line = (scope, key) => scope.locator(`.mle-calc-line[data-key="${key}"]`);
const noteValue = (scope, name) => scope.locator(`.mle-calc-def[data-name="${name}"] .mle-calc-value`);

async function chooseFromMenu(page, block, title) {
	await block.hover();
	await block.locator(".mle-calc-more").click();
	await page.locator(".menu .menu-item-title", { hasText: title }).first().click();
}

test.describe("calculation blocks in the note", () => {
	test.beforeEach(async ({ page, obsidian }) => {
		await resetApp(page, obsidian.defaults, CALC_NOTE);
	});

	test("reading view shows each formula once, with its values and results in the formula's own place", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await expect(view.locator(".mle-calc-block")).toHaveCount(3);
		await expect(line(view, "A")).toHaveAttribute("data-value", "100 mm^2");
		await expect(line(view, "σ")).toHaveAttribute("data-value", "10 MPa");
		await expect(line(view, "q")).toHaveClass(/is-error/);
		await expect(line(view, "q")).not.toHaveAttribute("data-value", /.*/);
		// The note's own copy of the formula is hidden: it is shown once, by the calculation.
		for (const math of await view.locator(".math-block").all()) {
			await expect(math).toBeHidden();
		}
		// "b := 10 mm" and "A = 100 mm²" (from above) as math, not as a table.
		await expect(noteValue(view.locator(".mle-calc-block").first(), "b")).toBeVisible();
		await expect(view.locator(".mle-calc-block").nth(1).locator(".mle-calc-def[data-name='A'].is-inherited")).toHaveCount(1);
		await expect(view.locator(".mle-calc-block table, .mle-calc-block input")).toHaveCount(0);
		// Problems are a small icon, their words under the line on click.
		const flag = line(view, "q").locator(".mle-calc-flag");
		await expect(flag).toBeVisible();
		await flag.click();
		await expect(view.locator(".mle-calc-detail").first()).toBeVisible();
	});

	test("words opened under a problem stay open when the note is saved or its values change", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const block = view.locator(".mle-calc-block").nth(2);
		const flag = line(view, "q").locator(".mle-calc-flag");
		await flag.click();
		await expect(block.locator(".mle-calc-detail")).toBeVisible();
		// Saved with the same text: nothing is drawn again.
		await flag.evaluate((el) => (el.dataset.kept = "yes"));
		await page.evaluate(async () => {
			const file = window.app.vault.getAbstractFileByPath("Test.md");
			const modified = new Promise((resolve) => window.app.vault.on("modify", resolve));
			await window.app.vault.modify(file, await window.app.vault.read(file));
			await modified;
			// Longer than the renderer waits after a change.
			await new Promise((resolve) => window.setTimeout(resolve, 600));
		});
		await expect(flag).toHaveAttribute("data-kept", "yes");
		await expect(block.locator(".mle-calc-detail")).toBeVisible();
		// A value changed in another block: drawn again, with the words still open.
		await noteValue(view.locator(".mle-calc-block").first(), "b").click();
		const box = view.locator(".mle-calc-edit-value");
		await box.fill("20");
		await box.press("Enter");
		await expect(line(view, "σ")).toHaveAttribute("data-value", "5 MPa");
		await expect(flag).not.toHaveAttribute("data-kept", "yes");
		await expect(block.locator(".mle-calc-detail")).toHaveCount(1);
		await expect(flag).toHaveAttribute("aria-expanded", "true");
		// And still closed by a click.
		await flag.click();
		await expect(block.locator(".mle-calc-detail")).toHaveCount(0);
	});

	test("the pencil and the menu appear only on hover, without moving anything", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const block = view.locator(".mle-calc-block").first();
		const actions = block.locator(".mle-calc-actions");
		await view.locator("h1").hover();
		await expect(actions).toHaveCSS("opacity", "0");
		// Measured once the math has been drawn.
		await expect(block.locator("mjx-container").first()).toBeVisible();
		let before = null;
		await expect.poll(async () => {
			const box = await block.boundingBox();
			const same = JSON.stringify(box) === JSON.stringify(before);
			before = box;
			return same;
		}).toBe(true);
		await block.hover();
		await expect(actions).toHaveCSS("opacity", "1");
		expect(await block.boundingBox()).toEqual(before);
		// No background or frame of its own.
		await expect(block).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await expect(block).toHaveCSS("border-top-width", "0px");
	});

	test("a value clicked in the note is changed in place, recalculates the formulas below and saves only the input", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const first = view.locator(".mle-calc-block").first();
		await noteValue(first, "b").click();
		const box = first.locator(".mle-calc-edit-value");
		await expect(box).toBeFocused();
		await box.fill("20");
		await box.press("Enter");
		await expect.poll(() => fileText(page)).toContain("b = 20 [mm]");
		await expect(line(view, "σ")).toHaveAttribute("data-value", "5 MPa");
		await expect(first.locator(".mle-calc-edit-value")).toHaveCount(0);
		const text = await fileText(page);
		// Results are never written into the note.
		expect(text).not.toContain("5 MPa");
		expect(text).toContain("$$\n\\sigma=\\frac{F}{A}\n$$");
	});

	test("Esc leaves the value as it was", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const first = view.locator(".mle-calc-block").first();
		await noteValue(first, "h").click();
		await first.locator(".mle-calc-edit-value").fill("99");
		await first.locator(".mle-calc-edit-value").press("Escape");
		await expect(first.locator(".mle-calc-edit-value")).toHaveCount(0);
		expect(await fileText(page)).toBe(CALC_NOTE);
	});

	test("the display chosen in the ⋯ menu is saved in the block", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await chooseFromMenu(page, view.locator(".mle-calc-block").nth(1), /^(Formula \+ result|数式＋結果)$/);
		await expect.poll(() => fileText(page)).toContain("@display: result");
		const block = view.locator(".mle-calc-block").nth(1);
		await expect(block).toHaveAttribute("data-display", "result");
		await expect(block.locator(".mle-calc-defs")).toHaveCount(0);
		await chooseFromMenu(page, block, /^(Formula|数式のみ)$/);
		await expect.poll(() => fileText(page)).toContain("@display: formula");
		await expect(view.locator(".mle-calc-block").nth(1).locator(".mle-calc-result-value")).toHaveCount(0);
	});

	test("the ⋯ menu opens the details of the variables", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await chooseFromMenu(page, view.locator(".mle-calc-block").nth(1), /^(Variable details|変数の詳細設定)/);
		const modal = page.locator(".mle-calc-details-modal");
		await expect(modal).toBeVisible();
		await expect(modal.locator(".mle-calc-row[data-name='F'] input[data-field='description']")).toHaveValue("荷重");
		await page.keyboard.press("Escape");
		await expect(modal).toHaveCount(0);
	});

	test("Live Preview shows the formula once too, and the alignment and default display come from the settings", async ({ page }) => {
		await setSettings(page, { calcDisplay: "formula", calcAlign: "left" });
		await setMode(page, "source", false);
		await placeCursor(page, "# Calc", 0);
		const blocks = page.locator(".cm-content .mle-calc-block");
		await expect(blocks).toHaveCount(3);
		await expect(blocks.first()).toHaveAttribute("data-display", "formula");
		await expect(blocks.first()).toHaveAttribute("data-align", "left");
		await expect(page.locator(".cm-content > .math-block, .cm-content > .mle-widget").first()).toBeHidden();
	});

	test("without the plugin the block is a plain code block, the formula shows as usual and the note is unchanged", async ({ page }) => {
		await page.evaluate((id) => window.app.plugins.disablePlugin(id), PLUGIN_ID);
		try {
			await setMode(page, "preview");
			const view = page.locator(".markdown-reading-view");
			await expect(view.locator(".mle-calc-block")).toHaveCount(0);
			await expect(view.locator("pre code").first()).toContainText("b = 10 [mm]");
			await expect(view.locator(".math-block").first()).toBeVisible();
			expect(await fileText(page)).toBe(CALC_NOTE);
		} finally {
			await page.evaluate((id) => window.app.plugins.enablePlugin(id), PLUGIN_ID);
			await expect.poll(() => page.evaluate((id) => Boolean(window.app.plugins.plugins[id]?._loaded), PLUGIN_ID)).toBe(true);
		}
	});
});

test.describe("what is calculated is what is shown", () => {
	test("x^2+5x+3 with x = 245 shows 61253", async ({ page, obsidian }) => {
		await resetApp(page, obsidian.defaults, ["$$", "x^2+5x+3", "$$", "", "```mle-calc", "x = 245", "```", ""].join("\n"));
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await expect(view.locator(".mle-calc-result-value")).toContainText("61253");
	});

	test("units given to plain numbers are shown: values, results and definitions", async ({ page, obsidian }) => {
		const formula = (latex, block) => ["$$", latex, "$$", "", "```mle-calc", block, "@display: full", "```", ""].join("\n");
		await resetApp(page, obsidian.defaults, [formula("x^2+x+4", "x = 2\n#1 [mm]"), formula("y=2", "y [mm]"), formula("A=y\\,b", "b = 3 [mm]"), formula("w=k", "k = 50 [%]\nw [%]")].join("\n"));
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await expect(line(view, "#1")).toHaveAttribute("data-value", "10 mm");
		await expect(line(view, "#1").locator(".mle-calc-result-value")).toContainText("mm");
		await expect(line(view, "y")).toContainText("mm");
		await expect(noteValue(view, "b")).toContainText("mm");
		await expect(line(view, "A")).toHaveAttribute("data-value", "6 mm^2");
		await expect(noteValue(view, "k")).toContainText("%");
		await expect(line(view, "w")).toContainText("%");
		await expect(view.locator(".mle-calc-flag")).toHaveCount(0);
	});
});
