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

test.describe("calculation blocks in the note", () => {
	test.beforeEach(async ({ page, obsidian }) => {
		await resetApp(page, obsidian.defaults, CALC_NOTE);
	});

	test("reading view shows results that use variables from formulas above", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		await expect(view.locator(".mle-calc-block")).toHaveCount(3);
		await expect(result(view, "A")).toHaveAttribute("data-value", "100 mm^2");
		await expect(result(view, "σ")).toHaveAttribute("data-value", "10 MPa");
		await expect(result(view, "q")).toHaveClass(/is-error/);
		await expect(result(view, "q")).not.toHaveAttribute("data-value", /.*/);
		// The variable list says where an input comes from.
		await expect(view.locator(".mle-calc-block").nth(1).locator(".mle-calc-row[data-name='A']")).toBeVisible();
	});

	test("changing a value in the note recalculates the formulas below and saves only the input", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const first = view.locator(".mle-calc-block").first();
		await valueInput(first, "b").fill("20");
		// Written on Enter (or when the box loses focus), not on every key.
		await valueInput(first, "b").press("Enter");
		await expect.poll(() => fileText(page)).toContain("b = 20 [mm]");
		await expect(result(view, "σ")).toHaveAttribute("data-value", "5 MPa");
		const text = await fileText(page);
		// Results are never written into the note.
		expect(text).not.toContain("5 MPa");
		expect(text).toContain("$$\n\\sigma=\\frac{F}{A}\n$$");
	});

	test("the display switch is saved in the block", async ({ page }) => {
		await setMode(page, "preview");
		const view = page.locator(".markdown-reading-view");
		const block = view.locator(".mle-calc-block").nth(1);
		await block.locator(".mle-calc-display-switch button[data-value='result']").click();
		await expect.poll(() => fileText(page)).toContain("@display: result");
		await expect(view.locator(".mle-calc-block").nth(1)).toHaveAttribute("data-display", "result");
	});

	test("Live Preview shows the blocks too, and the default display comes from the settings", async ({ page }) => {
		await setSettings(page, { calcDisplay: "formula" });
		await setMode(page, "source", false);
		await placeCursor(page, "# Calc", 0);
		const blocks = page.locator(".cm-content .mle-calc-block");
		await expect(blocks).toHaveCount(3);
		await expect(blocks.first()).toHaveAttribute("data-display", "formula");
	});

	test("without the plugin the block is a plain code block and the note is unchanged", async ({ page }) => {
		await page.evaluate((id) => window.app.plugins.disablePlugin(id), PLUGIN_ID);
		try {
			await setMode(page, "preview");
			const view = page.locator(".markdown-reading-view");
			await expect(view.locator(".mle-calc-block")).toHaveCount(0);
			await expect(view.locator("pre code").first()).toContainText("b = 10 [mm]");
			expect(await fileText(page)).toBe(CALC_NOTE);
		} finally {
			await page.evaluate((id) => window.app.plugins.enablePlugin(id), PLUGIN_ID);
			await expect.poll(() => page.evaluate((id) => Boolean(window.app.plugins.plugins[id]?._loaded), PLUGIN_ID)).toBe(true);
		}
	});
});
