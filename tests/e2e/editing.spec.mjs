import {
	cancelButton,
	confirmButton,
	editorModal,
	expect,
	fileText,
	latexInput,
	modalLatex,
	NOTE_TEXT,
	noteText,
	placeCursor,
	runCommand,
	setMode,
	setSettings,
	test,
	typeLatex,
} from "./fixtures.mjs";

test.describe("the editor window", () => {
	test("inserts a new block formula on an empty line", async ({ page }) => {
		await placeCursor(page, "Plain paragraph without math.", 29);
		await page.evaluate(() => {
			const editor = window.app.workspace.activeEditor.editor;
			editor.replaceSelection("\n\n");
			return true;
		});
		await runCommand(page, "insert-math");
		await expect(editorModal(page)).toBeVisible();
		await expect(confirmButton(page)).toContainText(/Insert|挿入/);
		await typeLatex(page, "\\frac{a}{b}");
		await expect.poll(() => modalLatex(page)).toBe("\\frac{a}{b}");
		await confirmButton(page).click();
		await expect(editorModal(page)).toHaveCount(0);
		expect(await noteText(page)).toContain("Plain paragraph without math.\n\n$$\n\\frac{a}{b}\n$$");
	});

	test("inserts inline math in a line of text with the inline command", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 5);
		await runCommand(page, "insert-inline-math");
		await typeLatex(page, "E=mc^2");
		await page.keyboard.press("Control+Enter");
		await expect(editorModal(page)).toHaveCount(0);
		expect(await noteText(page)).toContain("Plain$E=mc^2$ paragraph");
	});

	test("GUI typing updates the LaTeX box", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		const field = page.locator("#mle-editor-field");
		await expect(field).toBeVisible();
		await field.focus();
		await page.keyboard.type("x^2", { delay: 50 });
		await expect.poll(() => latexInput(page).inputValue()).toBe("x^2");
		await cancelButton(page).click();
		const discard = page.locator(".mle-confirm-modal button.mod-warning");
		if (await discard.count()) {
			await discard.click();
		}
	});

	test("Japanese text can be typed in a formula with the \" key", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		const field = page.locator("#mle-editor-field");
		await field.focus();
		await page.keyboard.type("F=", { delay: 40 });
		await page.keyboard.type('"', { delay: 40 });
		// Text from an input method arrives as inserted text, not as key presses.
		await page.keyboard.insertText("荷重");
		await page.keyboard.type('"', { delay: 40 });
		await page.keyboard.type("+1", { delay: 40 });
		await expect.poll(() => latexInput(page).inputValue()).toBe("F=\\text{荷重}+1");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("$F=\\text{荷重}+1$Plain paragraph");
	});

	test("a click puts the caret where it lands, and typing on opening never erases the formula", async ({ page }) => {
		await setSettings(page, { editorView: "gui" });
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		await expect(editorModal(page)).toBeVisible();
		const field = page.locator("#mle-editor-field");
		const state = () => page.evaluate(() => { const m = document.querySelector("#mle-editor-field"); return { value: m.value, collapsed: m.selection.ranges[0][0] === m.selection.ranges[0][1], position: m.position, end: m.lastOffset }; });
		// Opened with the caret at the end, nothing selected: a key adds to the formula.
		await expect.poll(state).toMatchObject({ collapsed: true });
		const opened = await state();
		expect(opened.position).toBe(opened.end);
		await page.keyboard.type("+1");
		await expect.poll(() => page.evaluate(() => document.querySelector("#mle-editor-field").value)).toBe("x^2+y^2=z^2+1");
		// A click near the start moves the caret there (Obsidian makes the app unselectable, which
		// MathLive takes as "ignore the mouse").
		const line = await page.evaluate(() => {
			const r = document.querySelector("#mle-editor-field").shadowRoot.querySelector(".ML__latex").getBoundingClientRect();
			return { x: r.left, y: r.top + r.height / 2 };
		});
		await page.mouse.click(line.x + 2, line.y);
		await expect.poll(async () => (await state()).position).toBe(0);
		await page.keyboard.type("w");
		await expect.poll(() => page.evaluate(() => document.querySelector("#mle-editor-field").value)).toBe("wx^2+y^2=z^2+1");
		await expect(field).toHaveCSS("user-select", "text");
		await cancelButton(page).click();
		const discard = page.locator(".mle-confirm-modal button.mod-warning");
		if (await discard.count()) {
			await discard.click();
		}
		await expect(editorModal(page)).toHaveCount(0);
	});

	test("edits only the chosen one of two identical formulas", async ({ page }) => {
		await placeCursor(page, "$a+b$", 2, 1);
		await runCommand(page, "edit-math");
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("a+b");
		await expect(confirmButton(page)).toContainText(/Apply|確定/);
		await typeLatex(page, "c+d");
		await confirmButton(page).click();
		await expect(editorModal(page)).toHaveCount(0);
		expect(await noteText(page)).toContain("Same formula twice: $a+b$ and again $c+d$ here.");
		// One undo in the note brings it back.
		await page.evaluate(() => {
			window.app.workspace.activeEditor.editor.undo();
			return true;
		});
		expect(await noteText(page)).toBe(NOTE_TEXT);
	});

	test("cancel asks before discarding and leaves the note alone", async ({ page }) => {
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		await typeLatex(page, "changed");
		await cancelButton(page).click();
		await expect(page.locator(".mle-confirm-modal")).toBeVisible();
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await expect(editorModal(page)).toHaveCount(0);
		expect(await noteText(page)).toBe(NOTE_TEXT);
	});

	test("invalid LaTeX shows an error and is never written", async ({ page }) => {
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		await typeLatex(page, "\\frac{a}{b");
		await expect(page.locator(".mle-latex-status.is-error")).toBeVisible();
		await confirmButton(page).click();
		await expect(editorModal(page)).toBeVisible();
		expect(await noteText(page)).toBe(NOTE_TEXT);
		// Fixing it makes it valid again.
		await typeLatex(page, "\\frac{a}{b}");
		await expect(page.locator(".mle-latex-status.is-error")).toHaveCount(0);
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("Inline math $\\frac{a}{b}$ in a sentence.");
	});

	test("undo and redo inside the window", async ({ page }) => {
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		await typeLatex(page, "a");
		await page.waitForTimeout(400);
		await typeLatex(page, "ab");
		await page.waitForTimeout(400);
		await page.locator(".mle-editor-modal .mle-undo").click();
		await expect(latexInput(page)).toHaveValue("a");
		await page.locator(".mle-editor-modal .mle-undo").click();
		await expect(latexInput(page)).toHaveValue("x^2 + y^2 = z^2");
		await page.locator(".mle-editor-modal .mle-redo").click();
		await expect(latexInput(page)).toHaveValue("a");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("Inline math $a$ in a sentence.");
	});

	test("switches a formula between inline and block", async ({ page }) => {
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		await page.locator(".mle-editor-modal .mle-kind-switch button[data-value='block']").click();
		await confirmButton(page).click();
		const text = await noteText(page);
		expect(text).toContain("$$\nx^2 + y^2 = z^2\n$$");
		expect(text).not.toContain("$x^2 + y^2 = z^2$ in");
	});

	test("view modes show the visual editor, LaTeX or both", async ({ page }) => {
		await placeCursor(page, "$x^2", 2);
		await runCommand(page, "edit-math");
		const field = page.locator("#mle-editor-field");
		for (const [mode, gui, latex] of [["gui", true, false], ["latex", false, true], ["both", true, true]]) {
			await page.locator(`.mle-editor-modal .mle-view-switch button[data-value='${mode}']`).click();
			await expect(field).toBeVisible({ visible: gui });
			await expect(latexInput(page)).toBeVisible({ visible: latex });
		}
		await cancelButton(page).click();
	});

	test("the toolbar inserts structures", async ({ page }) => {
		await placeCursor(page, "Plain paragraph", 0);
		await runCommand(page, "insert-inline-math");
		await page.locator(".mle-editor-modal .mle-palette-button[data-item='frac']").click();
		await expect.poll(() => latexInput(page).inputValue()).toMatch(/^\\frac\{.*\}\{.*\}$/);
		await page.locator(".mle-editor-modal .mle-toolbar-tab", { hasText: /Greek|ギリシャ/ }).click();
		await expect(page.locator(".mle-editor-modal .mle-palette-button[data-item='greek-alpha']")).toBeVisible();
		await cancelButton(page).click();
		const discard = page.locator(".mle-confirm-modal button.mod-warning");
		if (await discard.count()) {
			await discard.click();
		}
	});
});

test.describe("formula commands", () => {
	test("duplicate, convert and delete the formula at the cursor", async ({ page }) => {
		await placeCursor(page, "$\\sigma", 2);
		await runCommand(page, "duplicate-math");
		expect(await noteText(page)).toContain("$\\sigma = \\frac{F}{A}$ $\\sigma = \\frac{F}{A}$ です。");
		await page.evaluate(() => {
			window.app.workspace.activeEditor.editor.undo();
			return true;
		});
		await placeCursor(page, "$\\sigma", 2);
		await runCommand(page, "delete-math");
		const deleted = await noteText(page);
		expect(deleted).toContain("日本語の文中の数式 です。");
	});

	test("copies the LaTeX of the formula at the cursor", async ({ page }) => {
		await placeCursor(page, "$\\sigma", 2);
		await runCommand(page, "copy-latex");
		await expect.poll(() => page.evaluate(() => window.require("electron").clipboard.readText())).toBe("\\sigma = \\frac{F}{A}");
	});

	test("the right-click menu offers the formula actions", async ({ page }) => {
		await setMode(page, "source", true);
		const point = await page.evaluate(() => {
			const view = window.app.workspace.activeEditor.editor.cm;
			const index = view.state.doc.toString().indexOf("\\sigma") + 2;
			const rect = view.coordsAtPos(index);
			return { x: rect.left + 1, y: (rect.top + rect.bottom) / 2 };
		});
		await page.mouse.click(point.x, point.y);
		await page.mouse.click(point.x, point.y, { button: "right" });
		const menu = page.locator(".menu");
		await expect(menu).toBeVisible();
		for (const title of ["Edit formula", "Copy LaTeX", "Duplicate formula", "Make block formula", "Add to favorites", "Delete formula"]) {
			await expect(menu.locator(".menu-item", { hasText: title })).toHaveCount(1);
		}
		await menu.locator(".menu-item", { hasText: "Make block formula" }).click();
		await expect.poll(() => noteText(page)).toContain("$$\n\\sigma = \\frac{F}{A}\n$$");
	});
});

test.describe("other views", () => {
	test("double-click in the reading view edits that formula in the file", async ({ page }) => {
		await setMode(page, "preview");
		const formulas = page.locator(".markdown-reading-view .math");
		await expect(formulas).toHaveCount(5);
		// The second of the two identical formulas.
		await formulas.nth(2).dblclick();
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("a+b");
		await typeLatex(page, "a-b");
		await confirmButton(page).click();
		await expect(editorModal(page)).toHaveCount(0);
		await expect.poll(() => fileText(page)).toBe(NOTE_TEXT.replace("again $a+b$", "again $a-b$"));
	});

	test("cancelling in the reading view does not touch the file", async ({ page }) => {
		await setMode(page, "preview");
		await page.locator(".markdown-reading-view .math").nth(0).dblclick();
		await typeLatex(page, "zzz");
		await cancelButton(page).click();
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await page.waitForTimeout(500);
		expect(await fileText(page)).toBe(NOTE_TEXT);
	});

	test("Ctrl+click in source mode opens the formula", async ({ page }) => {
		await setMode(page, "source", true);
		const line = page.locator(".cm-content .cm-line", { hasText: "Inline math" });
		await expect(line).toBeVisible();
		const box = await page.evaluate(() => {
			const view = window.app.workspace.activeEditor.editor.cm;
			const index = view.state.doc.toString().indexOf("y^2");
			const rect = view.coordsAtPos(index);
			return { x: rect.left + 2, y: (rect.top + rect.bottom) / 2 };
		});
		await page.mouse.move(box.x, box.y);
		await page.keyboard.down("Control");
		await page.mouse.click(box.x, box.y);
		await page.keyboard.up("Control");
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("x^2 + y^2 = z^2");
		await typeLatex(page, "x^3");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("Inline math $x^3$ in a sentence.");
	});

	test("in Obsidian's rendering mode a click on a formula opens it", async ({ page }) => {
		await setSettings(page, { livePreviewMode: "rendered", livePreviewClick: "click" });
		const formula = page.locator(".cm-content .math", { has: page.locator("mjx-container") }).nth(1);
		await expect(formula).toBeVisible();
		await formula.click();
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("a+b");
		await typeLatex(page, "b+a");
		await confirmButton(page).click();
		expect(await noteText(page)).toContain("Same formula twice: $b+a$ and again $a+b$ here.");
	});

	test("a widget's expand button opens the editor window on that formula", async ({ page }) => {
		const widget = page.locator(".cm-content .mle-widget.mle-inline").nth(2);
		await widget.locator("math-field").hover({ position: { x: 4, y: 4 } });
		await widget.locator(".mle-widget-expand-button").click();
		await expect(editorModal(page)).toBeVisible();
		await expect(latexInput(page)).toHaveValue("a+b");
		await typeLatex(page, "a\\cdot b");
		await confirmButton(page).click();
		await expect.poll(() => noteText(page)).toContain("Same formula twice: $a+b$ and again $a\\cdot b$ here.");
	});
});

test("the keyboard and menu buttons of a formula show their tooltips in full, above the formula", async ({ page }) => {
	await setSettings(page, { language: "ja" });
	const field = page.locator(".cm-content math-field").nth(3);
	await field.click();
	for (const [part, text] of [
		["virtual-keyboard-toggle", "数式キーボードの表示切り替え"],
		["menu-toggle", "メニュー"],
	]) {
		const toggle = field.locator(`[part=${part}]`);
		// MathLive's own tooltip, drawn inside the formula where the line above cuts it off, is off.
		await expect.poll(() => toggle.evaluate((el) => getComputedStyle(el, "::after").display)).toBe("none");
		await toggle.hover();
		const tooltip = page.locator("body > .mle-toggle-tooltip");
		await expect(tooltip).toHaveText(text);
		const [tip, button] = await Promise.all([tooltip.boundingBox(), toggle.boundingBox()]);
		// One line, entirely above the button and centered on it.
		expect(tip.height).toBeLessThan(40);
		expect(tip.y + tip.height).toBeLessThanOrEqual(button.y);
		expect(tip.y).toBeGreaterThanOrEqual(0);
		expect(Math.abs(tip.x + tip.width / 2 - (button.x + button.width / 2))).toBeLessThan(2);
		// Leaving the button, onto the formula, takes the tooltip away.
		await field.hover({ position: { x: 10, y: 10 } });
		await expect(tooltip).toHaveCount(0);
	}
});
