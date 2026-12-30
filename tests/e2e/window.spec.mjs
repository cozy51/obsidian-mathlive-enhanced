// The editor window's size: tall enough by default, a button to enlarge it and handles to drag it.
import { editorModal, expect, placeCursor, resetApp, runCommand, setSettings, test, cancelButton, typeLatex } from "./fixtures.mjs";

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

	test("grows with a calculation's variables instead of scrolling, up to the screen's height", async ({ page }) => {
		await setSettings(page, { editorView: "both", windowWidth: 760, windowHeight: 480, windowMaximized: false });
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-calc");
		await expect(editorModal(page)).toBeVisible();
		await typeLatex(page, "s=a+b+c+d");
		await expect(page.locator(".mle-editor-modal .mle-calc-row")).toHaveCount(4);
		const viewport = await page.evaluate(() => window.innerHeight);
		// Taller than the usual 480 px, or as tall as the screen allows on a low screen.
		await expect.poll(() => height(page)).toBeGreaterThan(Math.min(480, viewport - 16 - 2));
		expect(await height(page)).toBeLessThanOrEqual(viewport - 16 + 1);
		const body = await page.evaluate(() => {
			const el = document.querySelector(".mle-editor-modal .mle-editor-body");
			return { scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY };
		});
		if ((await height(page)) < viewport - 16 - 1) {
			// Room to spare: everything shows without scrolling.
			expect(body.scroll).toBeLessThanOrEqual(body.client + 1);
		} else {
			// As tall as the screen (a low screen, as in CI): the rest scrolls inside the window.
			expect(["auto", "scroll"]).toContain(body.overflow);
		}
		await close(page);
		// The height it grew to is not remembered for the next formula.
		expect(await page.evaluate((id) => window.app.plugins.plugins[id].settings.windowHeight, "mathlive-enhanced")).toBe(480);
	});
});

// Focus rings, and the borders some themes draw as shadows, lie just outside a control: at the very
// edge of a scrolling box they are cut off.
test("no control sits flush against an edge that cuts it off", async ({ page, obsidian }) => {
	const cut = () =>
		page
			.locator(".modal")
			.last()
			.evaluate((root) => {
				const found = new Set();
				for (const el of root.querySelectorAll("button:not(.clickable-icon), input:not([type=checkbox]):not([type=range]), select, textarea")) {
					const box = el.getBoundingClientRect();
					if (box.width === 0) {
						continue;
					}
					for (let parent = el.parentElement; parent && root.contains(parent); parent = parent.parentElement) {
						if (getComputedStyle(parent).overflowX === "visible") {
							continue;
						}
						const outer = parent.getBoundingClientRect();
						const left = outer.left + parent.clientLeft;
						const room = { left: box.left - left, right: left + parent.clientWidth - box.right, top: parent.scrollTop === 0 ? box.top - outer.top - parent.clientTop : 9 };
						for (const [side, space] of Object.entries(room)) {
							// Further out is scrolled away, not cut.
							if (space > -1 && space < 2) {
								found.add(`${side}: ${el.className} in ${parent.className}`);
							}
						}
					}
				}
				return [...found];
			});
	for (const command of ["new-simulation", "insert-simulation-template", "insert-math", "open-templates"]) {
		await resetApp(page, obsidian.defaults, "行\n");
		await placeCursor(page, "行", 1);
		await runCommand(page, command);
		await expect(page.locator(".modal").last()).toBeVisible();
		await page.waitForTimeout(400);
		expect(await cut(), command).toEqual([]);
		if (command === "new-simulation") {
			await page.locator(".mle-sim-editor-modal .mle-segmented button", { hasText: "YAML" }).click();
			expect(await cut(), "YAML").toEqual([]);
			await page.locator(".mle-sim-ai-copy").click();
			expect(await cut(), "AI request").toEqual([]);
		}
	}
	await resetApp(page, obsidian.defaults, "行\n");
});
