// Runs first (files run in name order in one Obsidian instance): with every formula in the note an
// editor, Obsidian has not loaded MathJax yet when the editor window first opens.
import { editorModal, expect, placeCursor, runCommand, test } from "./fixtures.mjs";

test("the first editor window draws its toolbar and preview even before MathJax was loaded", async ({ page }) => {
	const loadedBefore = await page.evaluate(() => typeof window.MathJax?.tex2chtml === "function");
	test.info().annotations.push({ type: "MathJax loaded before", description: String(loadedBefore) });
	await placeCursor(page, "$\\sigma", 2);
	await runCommand(page, "edit-math");
	await expect(editorModal(page)).toBeVisible();
	await page.locator(".mle-editor-modal [data-action='editor.togglePreview']").click();
	await expect(page.locator(".mle-editor-modal .mle-palette-button mjx-container").first()).toBeVisible();
	await expect(page.locator(".mle-editor-modal .mle-preview-fallback")).toHaveCount(0);
	await expect(page.locator(".mle-editor-modal .mle-preview mjx-container")).toBeVisible();
	await page.locator(".mle-editor-modal .mle-cancel").click();
});
