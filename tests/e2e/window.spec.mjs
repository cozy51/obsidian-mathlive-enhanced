// The editor window's size: tall enough by default, a button to enlarge it and handles to drag it.
import { editorModal, expect, placeCursor, runCommand, setSettings, test, cancelButton } from "./fixtures.mjs";

const height = (page) => page.evaluate(() => document.querySelector(".modal.mle-editor-modal").getBoundingClientRect().height);
const fieldHeight = (page) => page.evaluate(() => document.querySelector("#mle-editor-field").getBoundingClientRect().height);

async function open(page) {
	await placeCursor(page, "Plain paragraph", 0);
	await runCommand(page, "insert-block-math");
	await expect(editorModal(page)).toBeVisible();
}

async function close(page) {
	await cancelButton(page).click();
	const discard = page.locator(".mle-confirm-modal button.mod-warning");
	if (await discard.count()) {
		await discard.click();
	}
	await expect(editorModal(page)).toHaveCount(0);
}

test.describe("the editor window's size", () => {
	test("opens tall enough, even after it was made small", async ({ page }) => {
		await setSettings(page, { editorView: "gui", windowWidth: 600, windowHeight: 200 });
		await open(page);
		const viewport = await page.evaluate(() => window.innerHeight);
		expect(await height(page)).toBeGreaterThanOrEqual(Math.min(480, viewport - 16) - 1);
		await close(page);
	});

	test("the enlarge button fills the screen, is remembered, and the formula grows with it", async ({ page }) => {
		await setSettings(page, { editorView: "gui" });
		await open(page);
		const before = await height(page);
		const fieldBefore = await fieldHeight(page);
		await page.locator(".mle-editor-modal .mle-maximize").click();
		await expect(editorModal(page)).toHaveClass(/is-maximized/);
		const viewport = await page.evaluate(() => window.innerHeight);
		await expect.poll(() => height(page)).toBeGreaterThan(viewport - 40);
		expect(await height(page)).toBeGreaterThan(before);
		expect(await fieldHeight(page)).toBeGreaterThan(fieldBefore);
		await close(page);
		await open(page);
		await expect(editorModal(page)).toHaveClass(/is-maximized/);
		await page.locator(".mle-editor-modal .mle-maximize").click();
		await expect(editorModal(page)).not.toHaveClass(/is-maximized/);
		await close(page);
	});

	test("dragging the bottom edge or the corner changes the size", async ({ page }) => {
		await setSettings(page, { editorView: "gui", windowWidth: 0, windowHeight: 0, windowMaximized: false });
		await open(page);
		const before = await height(page);
		const edge = await page.locator(".mle-editor-modal .mle-resize-edge").boundingBox();
		await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
		await page.mouse.down();
		await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 + 60, { steps: 5 });
		await page.mouse.up();
		expect(await height(page)).toBeGreaterThan(before + 60);
		const grip = await page.locator(".mle-editor-modal .mle-resize-grip").boundingBox();
		const width = await page.evaluate(() => document.querySelector(".modal.mle-editor-modal").getBoundingClientRect().width);
		await page.mouse.move(grip.x + 9, grip.y + 9);
		await page.mouse.down();
		await page.mouse.move(grip.x - 51, grip.y - 21, { steps: 5 });
		await page.mouse.up();
		const after = await page.evaluate(() => document.querySelector(".modal.mle-editor-modal").getBoundingClientRect().width);
		expect(after).toBeLessThan(width - 60);
		await close(page);
	});
});
