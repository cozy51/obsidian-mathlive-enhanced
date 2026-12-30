// Simulations in the real app: pasted blocks that work at once, sliders, graphs and animation, the
// editor window and templates, what is (and isn't) written to the note, and a clean end.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, fileText, noteText, placeCursor, PLUGIN_ID, resetApp, runCommand, setMode, setSettings, test } from "./fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHOTS = process.env.SCREENSHOT_DIR ?? path.join(ROOT, "test-results", "screenshots");

const NAPIER = `title: ネイピア数の収束
description: 分割回数を増やすとネイピア数 e に近づく様子を確認する

formula: (1+1/n)^n

variables:
  n:
    label: 分割回数
    min: 1
    max: 1000000
    default: 10
    step: 1
    scale: logarithmic
    integer: true
    presets: [1, 2, 5, 10, 100, 1000, 1000000]

reference:
  value: e
  label: ネイピア数

graph:
  enabled: true
  x: n
  xScale: logarithmic
  referenceLine: true
  currentPoint: true

display:
  formula: true
  result: true
  error: true
  relativeError: true
  achievementRate: true
  precision: 9`;

const COMPOUND = `title: 分割複利と連続複利

variables:
  n:
    label: 分割回数
    min: 1
    max: 365
    default: 4
    integer: true
    scale: logarithmic
  t:
    label: 経過時間
    min: 0
    max: 1
    default: 1
    step: 0.01
    unit: 年

series:
  - label: 分割複利
    formula: 100*(1+1/n)^floor(n*t)
    color: "#009688"
    type: step
  - label: 連続複利
    formula: 100*exp(t)
    color: "#F59E0B"
    lineStyle: dashed

graph:
  x: t
  currentPoint: true
  xLabel: 経過時間
  yLabel: 金額
  yUnit: 円

animation:
  enabled: true
  variable: t
  duration: 5000`;

const DEFLECTION = `title: 片持ち梁の先端たわみ
formula: F*L^3/(3*E*1000*I)
label: たわみ
unit: mm

variables:
  E:
    label: 縦弾性係数
    min: 10
    max: 250
    default: 206
    unit: GPa
    presets:
      - value: 70
        label: アルミ
      - value: 110
        label: チタン
      - value: 193
        label: ステンレス
      - value: 206
        label: 鋼
  F:
    label: 荷重
    min: 0
    max: 1000
    default: 500
    unit: "N"
  L:
    label: 長さ
    min: 100
    max: 1000
    default: 500
    unit: mm
  I:
    label: 断面二次モーメント
    min: 1000
    max: 100000
    default: 20000
    unit: mm^4
  allow:
    label: 許容たわみ
    min: 1
    max: 20
    default: 8
    unit: mm

limits:
  - label: 許容値
    value: allow

levels:
  - label: 目標範囲内
    max: allow*0.5      # 許容値の半分を設計目標とする
    color: "#16A34A"
  - label: 許容範囲内
    max: 許容値         # limits の label で、同じ値を使う
    color: "#D97706"
  - label: 許容値超過   # 条件なし = それ以外
    color: "#DC2626"

graph:
  x: L
  levelFill: true`;

const block = (yaml) => "```simulation\n" + yaml + "\n```\n";
// The cursor starts on the first line: in a block there, Live Preview would show its source.
const only = (yaml) => `冒頭\n\n${block(yaml)}`;
const sims = (page, scope = ".workspace-leaf.mod-active .cm-content") => page.locator(`${scope} .mle-sim-block`);
const result = (sim, index = 0) => sim.locator(".mle-sim-result-row.is-main .mle-sim-result-value, .mle-sim-result-table tbody .mle-sim-result-value:nth-child(2)").nth(index);
const slider = (sim, name) => sim.locator(`.mle-sim-control[data-variable="${name}"] .mle-sim-slider`);
const input = (sim, name) => sim.locator(`.mle-sim-control[data-variable="${name}"] .mle-sim-input`);

async function slide(target, share) {
	await target.evaluate((el, share) => {
		el.value = String(Math.round(Number(el.max) * share));
		el.dispatchEvent(new Event("input", { bubbles: true }));
	}, share);
}

async function openNote(page, obsidian, text) {
	// Values are kept while a note is open; each test starts afresh.
	await resetApp(page, obsidian.defaults, "空\n");
	await expect(page.locator(".cm-content .mle-sim-block")).toHaveCount(0);
	await page.evaluate((id) => {
		window.app.plugins.plugins[id].simulations.states.clear();
		return true;
	}, PLUGIN_ID);
	await resetApp(page, obsidian.defaults, text);
	await setSettings(page, { language: "ja" });
}

const editor = (page) => page.locator(".modal.mle-sim-editor-modal");

test.describe("in the note", () => {
	test("the pasted convergence example works at once", async ({ page, obsidian }) => {
		await openNote(page, obsidian, `# メモ\n\n${block(NAPIER)}\nあと\n`);
		const sim = sims(page).first();
		await expect(sim.locator(".mle-sim-title")).toHaveText("ネイピア数の収束");
		await expect(result(sim)).toHaveText("2.593742460");
		await expect(sim.locator(".mle-sim-formula math-field").first()).toBeVisible();
		await expect(sim.locator(".mle-sim-curve path")).toHaveCount(1);
		await expect(sim.locator(".mle-sim-reference")).toHaveCount(1);

		const marker = sim.locator(".mle-sim-marker").first();
		const before = Number(await marker.getAttribute("cx"));
		await sim.locator(".mle-sim-preset", { hasText: /^1$/ }).click();
		await expect(result(sim)).toHaveText("2.000000000");
		await sim.locator(".mle-sim-preset", { hasText: "1000000" }).click();
		await expect(result(sim)).toHaveText("2.718280469");
		// Graph, slider, number and formula follow.
		expect(Number(await marker.getAttribute("cx"))).toBeGreaterThan(before + 100);
		await expect(input(sim, "n")).toHaveValue("1000000");
		expect(await slider(sim, "n").evaluate((el) => el.value === el.max)).toBe(true);
		await slide(slider(sim, "n"), 0.5);
		await expect(input(sim, "n")).toHaveValue("1000");
		await expect(result(sim)).toHaveText("2.716923932");

		// Typed numbers: powers of ten and full-width digits; out of range goes to the limit.
		for (const [typed, shown] of [["1e6", "1000000"], ["２０", "20"], ["-5", "1"], ["abc", "1"]]) {
			await input(sim, "n").fill(typed);
			await input(sim, "n").press("Enter");
			await expect(input(sim, "n")).toHaveValue(shown);
		}
		await sim.locator(".mle-sim-reset").click();
		await expect(result(sim)).toHaveText("2.593742460");
		// None of it was written to the note.
		expect(await noteText(page)).toBe(`# メモ\n\n${block(NAPIER)}\nあと\n`);
	});

	test("several formulas and variables; every block is its own", async ({ page, obsidian }) => {
		await openNote(page, obsidian, `冒頭\n\n${block(COMPOUND)}\n文\n\n${block(COMPOUND)}`);
		await expect(sims(page)).toHaveCount(2);
		const [first, second] = [sims(page).nth(0), sims(page).nth(1)];
		await expect(result(first, 0)).toHaveText("244.1");
		await expect(result(first, 1)).toHaveText("271.8");
		await expect(first.locator(".mle-sim-legend-item")).toHaveCount(2);
		const curve = await first.locator(".mle-sim-curve.is-step path").getAttribute("d");
		await input(first, "n").fill("12");
		await input(first, "n").press("Enter");
		await expect(result(first, 0)).toHaveText("261.3");
		// n is a parameter of the curve; t, on the axis, only moves the marker.
		expect(await first.locator(".mle-sim-curve.is-step path").getAttribute("d")).not.toBe(curve);
		await expect(result(second, 0)).toHaveText("244.1");
		// Hiding a curve from the legend.
		await first.locator(".mle-sim-legend-item").first().click();
		await expect(first.locator(".mle-sim-curve")).toHaveCount(1);
	});

	test("a slider moves neither the cursor nor the scroll position", async ({ page, obsidian }) => {
		await openNote(page, obsidian, `先頭の行\n\n${"行\n\n".repeat(6)}${block(NAPIER)}\n${"行\n\n".repeat(30)}`);
		await placeCursor(page, "先頭の行", 2);
		const sim = sims(page).first();
		await slider(sim, "n").scrollIntoViewIfNeeded();
		const state = () =>
			page.evaluate(() => {
				const { editor } = window.app.workspace.activeEditor;
				return { cursor: editor.getCursor(), top: Math.round(document.querySelector(".cm-scroller").scrollTop) };
			});
		await page.waitForTimeout(300);
		const before = await state();
		const box = await slider(sim, "n").boundingBox();
		await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 8 });
		await page.mouse.up();
		await expect(input(sim, "n")).not.toHaveValue("10");
		await page.keyboard.press("ArrowRight");
		expect(await state()).toEqual(before);
		await expect(sims(page).first()).toBeVisible();
	});

	test("works in the reading view and embedded in another note", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(NAPIER));
		await setMode(page, "preview");
		const reading = sims(page, ".markdown-reading-view");
		await expect(result(reading.first())).toHaveText("2.593742460");
		await slide(slider(reading.first(), "n"), 1);
		await expect(result(reading.first())).toHaveText("2.718280469");
		await reading.first().locator(".mle-sim-reset").click();
		await page.evaluate(async () => {
			const { app } = window;
			const file = app.vault.getAbstractFileByPath("Host.md") ?? (await app.vault.create("Host.md", "![[Test]]\n"));
			await app.workspace.getLeaf(false).openFile(file, { state: { mode: "preview" } });
			return true;
		});
		const embedded = sims(page, ".markdown-embed");
		await expect(result(embedded.first())).toHaveText("2.593742460");
		await slide(slider(embedded.first(), "n"), 0);
		await expect(result(embedded.first())).toHaveText("2.000000000");
	});

	test("two panes of one note run independently", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(NAPIER));
		await page.evaluate(async () => {
			const { app } = window;
			const leaf = app.workspace.getLeaf("split");
			await leaf.openFile(app.vault.getAbstractFileByPath("Test.md"), { state: { mode: "source", source: false } });
			return true;
		});
		const all = page.locator(".cm-content .mle-sim-block");
		await expect(all).toHaveCount(2);
		await slide(slider(all.nth(0), "n"), 0);
		await expect(result(all.nth(0))).toHaveText("2.000000000");
		await expect(result(all.nth(1))).toHaveText("2.593742460");
		// Each fits its pane.
		for (const index of [0, 1]) {
			expect(await all.nth(index).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
		}
		await page.evaluate(() => {
			window.app.workspace.activeLeaf.detach();
			return true;
		});
	});

	test("errors are explained in Japanese and break nothing", async ({ page, obsidian }) => {
		await openNote(page, obsidian, `冒頭\n\n${block("title: 壊れた例\nformula: a*x\nvariables:\n  x: 1")}\n${block("title: \"閉じていない")}\n${block("formula: 1/x\nvariables:\n  x: {min: -1, max: 1, default: 0}")}`);
		await expect(sims(page)).toHaveCount(3);
		await expect(sims(page).nth(0).locator(".mle-sim-problems")).toContainText("2 行目: 数式で使われている変数が定義されていません: a");
		await expect(sims(page).nth(1).locator(".mle-sim-problems")).toContainText("閉じる記号");
		await expect(result(sims(page).nth(2))).toContainText("ゼロで割");
		await expect(sims(page).nth(2).locator(".mle-sim-curve path")).toHaveCount(1);
	});

	test("the animation plays, follows the slider, pauses and stops", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(COMPOUND));
		const sim = sims(page).first();
		const value = async () => Number(await input(sim, "t").inputValue());
		await sim.locator(".mle-sim-play").click();
		// It starts at the end of the range, and so begins again from its start.
		await expect.poll(async () => (await value()) > 0.05 && (await value()) < 0.9).toBe(true);
		// Moving the slider by hand: it goes on from there.
		await slide(slider(sim, "t"), 0.5);
		await expect.poll(value).toBeGreaterThan(0.5);
		await sim.locator(".mle-sim-play").click();
		await expect(sim.locator(".mle-sim-play")).not.toHaveClass(/is-playing/);
		await page.waitForTimeout(100);
		const paused = await value();
		await page.waitForTimeout(300);
		expect(await value()).toBe(paused);
		// Stop: back to the value before playing.
		await sim.locator(".mle-sim-stop").click();
		await expect(input(sim, "t")).toHaveValue("1");
		expect(await noteText(page)).toBe(only(COMPOUND));
	});

	test("zoom, the readout under the pointer, and export of the graph", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(COMPOUND));
		const sim = sims(page).first();
		const svg = sim.locator(".mle-sim-svg");
		await svg.scrollIntoViewIfNeeded();
		await svg.hover();
		await expect(sim.locator(".mle-sim-tooltip")).toHaveClass(/is-visible/);
		await expect(sim.locator(".mle-sim-tooltip-row")).toHaveCount(2);
		const curve = await sim.locator(".mle-sim-curve.is-line path").getAttribute("d");
		await sim.locator(".mle-sim-tool[aria-label='拡大']").click();
		await expect(svg).toHaveClass(/is-zoomed/);
		expect(await sim.locator(".mle-sim-curve.is-line path").getAttribute("d")).not.toBe(curve);
		await svg.dblclick();
		await expect(svg).not.toHaveClass(/is-zoomed/);

		for (const kind of ["PNG", "SVG", "CSV"]) {
			await sim.locator(".mle-sim-more").click();
			await page.locator(".menu .menu-item", { hasText: kind }).click();
			await expect(page.locator(".notice", { hasText: `.${kind.toLowerCase()}` })).toBeVisible();
		}
		const files = await page.evaluate(async () => {
			const { adapter } = window.app.vault;
			const read = async (kind) => {
				const file = window.app.vault.getFiles().find((each) => each.extension === kind);
				return { path: file.path, size: file.stat.size, text: kind === "png" ? "" : await adapter.read(file.path) };
			};
			const found = { png: await read("png"), svg: await read("svg"), csv: await read("csv") };
			for (const { path } of Object.values(found)) {
				await adapter.remove(path);
			}
			return found;
		});
		expect(files.png.size).toBeGreaterThan(5000);
		expect(files.svg.text).toContain("分割複利と連続複利");
		expect(files.svg.text).not.toMatch(/var\(|class=/);
		expect(files.csv.text.split("\r\n")[0]).toContain("経過時間 [年],分割複利 [円],連続複利 [円]");
		expect(files.csv.text.split("\r\n").length).toBeGreaterThan(200);
	});

	test("the point is dragged on the graph, and presets glide", async ({ page, obsidian }) => {
		const note = only("formula: x^2\nunit: mm^2\nvariables:\n  x: {min: 0, max: 10, default: 2, step: 0.5, presets: [4]}");
		await openNote(page, obsidian, note);
		const sim = sims(page).first();
		await expect(result(sim)).toHaveText("4 mm²");
		const svg = sim.locator(".mle-sim-svg");
		await svg.scrollIntoViewIfNeeded();
		const marker = sim.locator(".mle-sim-marker");
		const centre = async () => {
			const box = await marker.boundingBox();
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		const from = await centre();
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + 60, from.y, { steps: 4 });
		await expect(svg).toHaveClass(/is-moving/);
		await page.mouse.move(from.x + 5000, from.y, { steps: 4 });
		// Beyond the edge is the edge; slider, number and result follow.
		await expect(result(sim)).toHaveText("100 mm²");
		await page.mouse.move(from.x + 60, from.y, { steps: 4 });
		await page.mouse.up();
		await expect(svg).not.toHaveClass(/is-moving/);
		const value = Number(await input(sim, "x").inputValue());
		expect(value).toBeGreaterThan(2);
		expect(value).toBeLessThan(10);
		expect((value * 2) % 1).toBe(0);
		await page.mouse.move(from.x + 120, from.y);
		await expect(input(sim, "x")).toHaveValue(String(value));
		// Zoomed in, a drag away from the point moves the picture instead.
		await sim.locator(".mle-sim-tool[aria-label='拡大']").click();
		const box = await svg.boundingBox();
		await page.mouse.move(box.x + box.width - 40, box.y + 60);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 90, box.y + 60, { steps: 3 });
		await page.mouse.up();
		await expect(input(sim, "x")).toHaveValue(String(value));
		// A preset passes through values on its way, and ends exactly on its own.
		await sim.evaluate((el) => {
			const cell = el.querySelector(".mle-sim-result-value");
			window.seen = new Set();
			new MutationObserver(() => window.seen.add(cell.textContent)).observe(cell, { childList: true, characterData: true, subtree: true });
		});
		await sim.locator(".mle-sim-reset").click();
		await expect(result(sim)).toHaveText("4 mm²");
		await sim.locator(".mle-sim-preset").click();
		await expect(result(sim)).toHaveText("16 mm²");
		expect(await page.evaluate(() => window.seen.size)).toBeGreaterThan(3);
		// A slider moved during the glide has the last word.
		await sim.locator(".mle-sim-reset").click();
		await slide(slider(sim, "x"), 1);
		await page.waitForTimeout(400);
		await expect(input(sim, "x")).toHaveValue("10");
		expect(await noteText(page)).toBe(note);
	});

	test("playing right after a preset starts from the preset, not from halfway to it", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only("formula: x\nvariables:\n  x: {min: 0, max: 10, default: 2, presets: [10]}\nanimation: {duration: 60000, loop: false}"));
		const sim = sims(page).first();
		await expect(input(sim, "x")).toHaveValue("2");
		await sim.evaluate((el) => {
			el.querySelector(".mle-sim-preset").click();
			el.querySelector(".mle-sim-play").click();
		});
		await page.waitForTimeout(500);
		// The preset is the end of the range, so it plays from the beginning.
		await expect(sim.locator(".mle-sim-play")).toHaveClass(/is-playing/);
		expect(Number(await input(sim, "x").inputValue())).toBeLessThan(1);
		await sim.locator(".mle-sim-stop").click();
		await expect(input(sim, "x")).toHaveValue("10");
	});

	const ROD = `title: 丸棒の引張応力
formula: sigma = F*1000/(pi/4*d^2)
label: 引張応力
unit: MPa
variables:
  d: {label: 直径, min: 10, max: 36, default: 20, unit: mm, presets: [10, 12, 16, 20, 24, 30, 36], presetOnly: true}
  F: {label: 荷重, min: 1, max: 2000, default: 40, step: 1, unit: kN}
  S: {label: 安全率, min: 1, max: 5, default: 2, step: 0.1}
limits:
  - {label: 降伏点, value: 235, color: "#D97706", lineStyle: solid}
  - {label: 許容応力, value: 235/S, color: "#DC2626"}
graph: {x: d}
animation: {variable: d, duration: 700, loop: false}
display: {precision: 2, thousandsSeparator: true}`;

	test("allowed values are lines that follow the variables, also when zoomed", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(ROD));
		const sim = sims(page).first();
		const lines = sim.locator(".mle-sim-limit-line");
		const names = sim.locator(".mle-sim-limit-text");
		const at = (index) => lines.nth(index).evaluate((el) => Number(el.getAttribute("y1")));
		await expect(names).toHaveText(["降伏点 235 MPa", "許容応力 117.5 MPa"]);
		await expect(lines.nth(0)).toHaveCSS("stroke", "rgb(217, 119, 6)");
		await expect(lines.nth(0)).toHaveAttribute("stroke-dasharray", "none");
		await expect(lines.nth(1)).toHaveAttribute("stroke-dasharray", "7 4");
		expect(await at(1)).toBeGreaterThan(await at(0));
		const gap = (await at(1)) - (await at(0));
		await input(sim, "S").fill("4");
		await input(sim, "S").press("Enter");
		await expect(names.nth(1)).toHaveText("許容応力 58.75 MPa");
		expect((await at(1)) - (await at(0))).toBeGreaterThan(gap);
		// Beyond the curve the range grows with them.
		await input(sim, "S").fill("1");
		await input(sim, "S").press("Enter");
		await input(sim, "F").fill("1");
		await input(sim, "F").press("Enter");
		const inside = async (index) => {
			const height = await sim.locator(".mle-sim-svg").evaluate((el) => el.clientHeight);
			return (await at(index)) > 5 && (await at(index)) < height - 20;
		};
		await expect.poll(() => inside(0)).toBe(true);
		// Two lines at one place: neither name covers the other.
		await expect(names).toHaveText(["降伏点 235 MPa", "許容応力 235 MPa"]);
		const boxes = await names.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
		expect(boxes[0].right <= boxes[1].left || boxes[1].right <= boxes[0].left || boxes[0].bottom <= boxes[1].top + 3 || boxes[1].bottom <= boxes[0].top + 3).toBe(true);

		// The readout has them too, and zooming keeps the lines at their values.
		const svg = sim.locator(".mle-sim-svg");
		await svg.scrollIntoViewIfNeeded();
		const frame = await svg.boundingBox();
		await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
		await expect(sim.locator(".mle-sim-tooltip-row.is-limit")).toHaveText(["降伏点235.00 MPa", "許容応力235.00 MPa"]);
		const before = await at(0);
		await sim.locator(".mle-sim-graph-tools button").nth(2).click();
		await expect(sim.locator(".mle-sim-svg")).toHaveClass(/is-zoomed/);
		await expect(lines).toHaveCount(2);
		expect(await at(0)).not.toBe(before);
		await sim.locator(".mle-sim-graph-tools button").nth(0).click();
		expect(await at(0)).toBe(before);

		// A limit equal to the result goes through the point on the curve, before and after zooming. The
		// exported graph has the lines too, in their own colours.
		await openNote(page, obsidian, only(ROD.replace("value: 235, color: \"#D97706\"", "value: F*1000/(pi/4*d^2)")));
		await expect(lines).toHaveCount(2);
		const point = () => sim.locator(".mle-sim-marker").first().evaluate((el) => Number(el.getAttribute("cy")));
		expect(Math.abs((await at(0)) - (await point()))).toBeLessThan(0.1);
		const whole = await at(0);
		await sim.locator(".mle-sim-tool[aria-label='拡大']").click();
		expect(await at(0)).not.toBe(whole);
		expect(Math.abs((await at(0)) - (await point()))).toBeLessThan(0.1);
		await sim.locator(".mle-sim-more").click();
		await page.locator(".menu .menu-item", { hasText: "SVG" }).click();
		await expect(page.locator(".notice", { hasText: ".svg" })).toBeVisible();
		const exported = await page.evaluate(async () => {
			const file = window.app.vault.getFiles().find((each) => each.extension === "svg");
			const text = await window.app.vault.adapter.read(file.path);
			await window.app.vault.adapter.remove(file.path);
			return text;
		});
		expect(exported).toContain("許容応力 117.5 MPa");
		expect(exported).toContain("rgb(220, 38, 38)");
		expect(exported).not.toMatch(/var\(|class=/);
	});

	test("a limit that can't be drawn is explained, and set ranges come first", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(`formula: k*x
variables: {k: {min: 0, max: 10, default: 5}, x: {min: 1, max: 10, default: 5}}
graph: {x: x, yMin: 1, yMax: 20, yScale: logarithmic}
limits: [{label: 高い値, value: 500}, {label: 差, value: k-5}, {label: 商, value: 1/(k-5)}, {label: 横軸, value: x}]`));
		const sim = sims(page).first();
		const note = sim.locator(".mle-sim-graph-note");
		await expect(note).toContainText("「差」の線を表示できません。対数軸では 0 以下の値を表示できません。");
		await expect(note).toContainText("「商」の線を表示できません。");
		await expect(sim.locator(".mle-sim-limit-text")).toHaveText(["横軸 5"]);
		// A limit on the horizontal axis's own variable moves with the point.
		await input(sim, "x").fill("8");
		await input(sim, "x").press("Enter");
		await expect(sim.locator(".mle-sim-limit-text")).toHaveText(["横軸 8"]);
		await input(sim, "k").fill("7");
		await input(sim, "k").press("Enter");
		await expect(note).toHaveText("");
		await expect(sim.locator(".mle-sim-limit-line")).toHaveCount(4);
		await expect(result(sim)).toHaveText("56");
	});

	test("the allowed range is shaded behind everything, and follows variables, zoom and size", async ({ page, obsidian }) => {
		const graph = (limits, more = "") => only(`formula: k*x
variables: {k: {min: 0, max: 10, default: 5}, x: {min: 1, max: 10, default: 5}}
graph: {x: x${more}}
animation: {variable: k, duration: 1500, loop: false}
limits: [${limits}]`);
		const sim = sims(page).first();
		const area = sim.locator(".mle-sim-allowed");
		const note = sim.locator(".mle-sim-graph-note");
		// The area, the plot and the lines, in the picture's own units.
		const read = () => sim.evaluate((el) => {
			const number = (each, name) => Number(each.getAttribute(name));
			const rect = el.querySelector(".mle-sim-allowed");
			const clip = el.querySelector("clipPath rect");
			return {
				top: rect && number(rect, "y"),
				bottom: rect && number(rect, "y") + number(rect, "height"),
				wide: rect && number(rect, "x") === number(clip, "x") && number(rect, "width") === number(clip, "width"),
				plotTop: number(clip, "y") + 1,
				plotBottom: number(clip, "y") + number(clip, "height") - 1,
				lines: [...el.querySelectorAll(".mle-sim-limit-line")].map((line) => number(line, "y1")),
			};
		});
		const close = (a, b) => expect(Math.abs(a - b)).toBeLessThan(0.1);
		// The graph is drawn in the frame after a change.
		const drawn = () => page.evaluate(() => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve(true)))));
		const set = async (name, value) => {
			await input(sim, name).fill(value);
			await input(sim, name).press("Enter");
			await drawn();
		};

		await openNote(page, obsidian, graph("{value: 20}"));
		await expect(sim.locator(".mle-sim-limit-line")).toHaveCount(1);
		await expect(area).toHaveCount(0);

		await openNote(page, obsidian, graph("{value: 20, fill: below}, {value: 10, fill: none}"));
		await expect(area).toHaveCount(1);
		let now = await read();
		close(now.top, now.lines[0]);
		close(now.bottom, now.plotBottom);
		expect(now.wide).toBe(true);
		await expect(area).toHaveCSS("fill-opacity", "0.15");
		// Right after the definitions: grid, curves, lines, marks and names all come later.
		expect(await area.evaluate((el) => el.previousElementSibling.tagName + el.nextElementSibling.getAttribute("class"))).toBe("defsmle-sim-grid");

		await openNote(page, obsidian, graph("{value: 20, fill: above}"));
		await expect(area).toHaveCount(1);
		now = await read();
		close(now.top, now.plotTop);
		close(now.bottom, now.lines[0]);

		await openNote(page, obsidian, graph("{value: 8*k, fill: below}, {value: 60, fill: below}, {value: 20, fill: above}, {value: 5, fill: above}"));
		await expect(area).toHaveCount(1);
		const within = async () => {
			const at = await read();
			close(at.top, Math.max(at.plotTop, Math.min(at.plotBottom, at.lines[0])));
			close(at.bottom, Math.max(at.plotTop, Math.min(at.plotBottom, at.lines[2])));
			return at;
		};
		now = await within();
		await set("k", "4");
		expect((await within()).top).not.toBe(now.top);
		await sim.locator(".mle-sim-tool[aria-label='拡大']").click();
		await expect(sim.locator(".mle-sim-svg")).toHaveClass(/is-zoomed/);
		await within();
		await sim.locator(".mle-sim-svg").dblclick();
		await sim.evaluate((el) => el.setCssStyles({ width: "380px" }));
		await drawn();
		expect((await within()).wide).toBe(true);
		// The wrong way round, equal, and right again.
		await set("k", "2");
		await expect(area).toHaveCount(0);
		await expect(note).toHaveText("下限が上限より大きいため、許容範囲がありません。");
		await set("k", "2.5");
		await expect(area).toHaveCount(0);
		await expect(note).toHaveText("");
		const seen = await sim.evaluate(async (el) => {
			const found = new Set();
			el.querySelector(".mle-sim-play").click();
			const start = performance.now();
			while (performance.now() - start < 1300) {
				found.add(el.querySelector(".mle-sim-allowed")?.getAttribute("height"));
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
			return found.size;
		});
		expect(seen).toBeGreaterThan(5);

		// One that can't be calculated: no half of the range.
		await openNote(page, obsidian, graph("{label: 上限, value: 100/(k-5), fill: below}, {value: 10, fill: above}"));
		await expect(note).toContainText("計算できない許容値があるため、許容範囲を塗りつぶしていません。");
		await expect(area).toHaveCount(0);
		await set("k", "7");
		await expect(area).toHaveCount(1);
		await expect(note).toHaveText("");

		// Logarithmic: only the positive part, and a set range is kept.
		await openNote(page, obsidian, graph("{value: 20, fill: below}, {value: k-5, fill: above}", ", yScale: logarithmic, yMin: 1, yMax: 100"));
		await expect(area).toHaveCount(1);
		now = await read();
		close(now.top, now.lines[0]);
		close(now.bottom, now.plotBottom);
		close(now.top, now.plotBottom - (now.plotBottom - now.plotTop) * (Math.log10(20) / 2));
		await openNote(page, obsidian, graph("{value: 500, fill: above}", ", yMin: 0, yMax: 100"));
		await expect(sim.locator(".mle-sim-curve")).toHaveCount(1);
		await expect(area).toHaveCount(0);
	});

	test("presets only: slider, keys, number box, graph and animation", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(ROD));
		const sim = sims(page).first();
		const allowed = ["10", "12", "16", "20", "24", "30", "36"];
		const d = input(sim, "d");
		await expect(slider(sim, "d")).toHaveAttribute("max", "6");
		await slide(slider(sim, "d"), 5 / 6);
		await expect(d).toHaveValue("30");
		await slider(sim, "d").press("ArrowLeft");
		await expect(d).toHaveValue("24");
		await d.fill("17");
		await d.press("Enter");
		await expect(d).toHaveValue("16");
		await d.press("ArrowUp");
		await expect(d).toHaveValue("20");
		await d.blur();
		const svg = sim.locator(".mle-sim-svg");
		await svg.scrollIntoViewIfNeeded();
		const frame = await svg.boundingBox();
		await page.mouse.move(frame.x + frame.width * 0.3, frame.y + 60);
		await page.mouse.down();
		for (let share = 0.3; share < 0.95; share += 0.05) {
			await page.mouse.move(frame.x + frame.width * share, frame.y + 60);
			await page.waitForTimeout(20);
			expect(allowed).toContain(await d.inputValue());
		}
		await page.mouse.up();
		await sim.locator('.mle-sim-control[data-variable="d"] .mle-sim-preset').first().click();
		await expect(d).toHaveValue("10");
		await page.waitForTimeout(350);
		const seen = await sim.evaluate(async (el) => {
			const box = el.querySelector('[data-variable="d"] .mle-sim-input');
			const found = new Set();
			el.querySelector(".mle-sim-play").click();
			const start = performance.now();
			while (performance.now() - start < 1200) {
				found.add(box.value);
				await new Promise((resolve) => requestAnimationFrame(resolve));
			}
			return [...found];
		});
		expect(seen.every((value) => allowed.includes(value))).toBe(true);
		expect(seen.length).toBeGreaterThan(4);
		await expect(d).toHaveValue("36");
	});

	test("presets have names, and the result a meaning with its colour", async ({ page, obsidian }) => {
		const text = (more = "") => `formula: F/E
label: たわみ
unit: mm
variables:
  E: {min: 10, max: 250, default: 206, unit: GPa, presets: [{value: 70, label: アルミ}, {value: 110, label: "とても長い名称のチタン合金 Ti-6Al-4V"}, 193, {value: 206, label: 鋼}]}
  F: {min: 0, max: 5000, default: 1000}
  allow: {min: 0, max: 20, default: 10}
limits:
  - {label: 許容値, value: allow, fill: below}
levels:
  - {label: 目標範囲内, max: allow*0.5, color: "#16A34A"}
  - {label: 許容範囲内, max: 許容値, color: "#D97706"}
  - {label: 許容値超過, color: "#DC2626"}${more}`;
		await openNote(page, obsidian, only(text()));
		const sim = sims(page).first();
		const control = sim.locator('.mle-sim-control[data-variable="E"]');
		const name = control.locator(".mle-sim-preset-name");
		const level = sim.locator(".mle-sim-level");
		const marker = sim.locator(".mle-sim-marker");
		await expect(control.locator(".mle-sim-preset")).toHaveText(["アルミ70", "とても長い名称のチタン合金 Ti-6Al-4V110", "193", "鋼206"]);
		await expect(name).toHaveText("鋼");
		await expect(level).toHaveText("目標範囲内");
		await expect(result(sim)).toHaveCSS("color", "rgb(22, 163, 74)");
		await expect(marker).toHaveCSS("fill", "rgb(22, 163, 74)");
		await control.locator(".mle-sim-preset").nth(1).click();
		await expect(name).toContainText("チタン合金");
		await expect(level).toHaveText("許容範囲内");
		await expect(marker).toHaveCSS("fill", "rgb(217, 119, 6)");
		// Neither the name nor the number is cut off, however narrow.
		for (const width of ["900px", "600px", "420px", "300px"]) {
			await sim.evaluate((el, width) => el.setCssStyles({ width }), width);
			expect(await control.evaluate((el) => {
				const right = el.getBoundingClientRect().right + 1;
				return [...el.querySelectorAll("*")].every((each) => each.getBoundingClientRect().right <= right || each.closest(".mle-sim-slider"));
			})).toBe(true);
			expect(await control.locator(".mle-sim-preset-name, .mle-sim-input").evaluateAll((all) => all.every((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1))).toBe(true);
			// The slider stays where it is when the name changes.
			const top = () => control.evaluate((el) => el.querySelector(".mle-sim-slider").getBoundingClientRect().top - el.getBoundingClientRect().top);
			const before = await top();
			await control.locator(".mle-sim-preset").nth(3).click();
			await expect(name).toHaveText("鋼");
			expect(await top()).toBe(before);
			await control.locator(".mle-sim-preset").nth(1).click();
			await expect(name).toContainText("チタン合金");
		}
		await sim.evaluate((el) => el.setCssStyles({ width: "" }));
		await control.locator(".mle-sim-preset").nth(0).click();
		await expect(level).toHaveText("許容値超過");
		await expect(result(sim)).toHaveCSS("color", "rgb(220, 38, 38)");
		await expect(marker).toHaveCSS("fill", "rgb(220, 38, 38)");
		// The threshold follows its variable; a value that isn't a preset has no name.
		await input(sim, "allow").fill("20");
		await input(sim, "allow").press("Enter");
		await expect(level).toHaveText("許容範囲内");
		await input(sim, "E").fill("200");
		await input(sim, "E").press("Enter");
		await expect(name).toHaveText("");
		await expect(level).toHaveText("目標範囲内");
		expect(await noteText(page)).toBe(only(text()));

		// Several formulas: each its own. A threshold that can't be calculated stops nothing.
		await openNote(page, obsidian, only("series: [{label: a, formula: x}, {label: b, formula: 20*x}]\nvariables: {x: {min: 0, max: 9, default: 1}, k: {min: 0, max: 9, default: 1}}\nlevels: [{label: 小, max: 10/k, color: \"#16A34A\"}, {label: 大, color: \"#DC2626\"}]"));
		await expect(level).toHaveText(["小", "大"]);
		await expect(marker.nth(1)).toHaveCSS("fill", "rgb(220, 38, 38)");
		await input(sim, "k").fill("0");
		await input(sim, "k").press("Enter");
		await expect(level).toHaveText(["判定できません", "判定できません"]);
		await expect(result(sim, 1)).toHaveText(/^20/);

		// Settings that don't exist are named, and a misread condition is no "all is well".
		await openNote(page, obsidian, only("formula: x\nvariables: {x: {min: 0, max: 9, default: 9}}\njudgement: [{label: 内, max: 5}]"));
		await expect(sim.locator(".mle-sim-problems")).toContainText("judgement");
		await openNote(page, obsidian, only("formula: x\nvariables: {x: {min: 0, max: 9, default: 9}}\nlevels: [{label: 内, value: 5, color: \"#16A34A\"}, {label: 外, color: \"#DC2626\"}]"));
		await expect(level).toHaveText("判定できません");
		await expect(sim.locator(".mle-sim-problems")).toContainText("max または min");
		await expect(result(sim)).toHaveCSS("color", await sim.evaluate((el) => getComputedStyle(el).color));

		// The sample in the documents does what it says there.
		const sample = readFileSync(path.join(ROOT, "docs/samples/simulation.md"), "utf8").match(/```simulation\n(title: 動作確認[\s\S]*?)\n```/)[1];
		await openNote(page, obsidian, only(sample));
		for (const [index, value, text, color] of [[3, "5.057", "目標範囲内", "rgb(22, 163, 74)"], [2, "5.397", "目標範囲内", "rgb(22, 163, 74)"], [1, "9.47", "許容範囲内", "rgb(217, 119, 6)"], [0, "14.88", "許容値超過", "rgb(220, 38, 38)"]]) {
			await control.locator(".mle-sim-preset").nth(index).click();
			await expect(level).toHaveText(text);
			await expect(result(sim)).toContainText(value);
			await expect(result(sim)).toHaveCSS("color", color);
			await expect(marker).toHaveCSS("fill", color);
		}
		await expect(sim.locator(".mle-sim-problems")).toHaveCount(0);

		// Without the new settings: as before.
		await openNote(page, obsidian, only("formula: x\nvariables: {x: {min: 0, max: 9, default: 1, presets: [1, 2]}}"));
		await expect(sim.locator(".mle-sim-preset")).toHaveText(["1", "2"]);
		await expect(sim.locator(".mle-sim-preset-name, .mle-sim-level, .mle-sim-result-meaning, .has-level")).toHaveCount(0);
	});

	test("the ranges of the judgement colour the graph, as the result is judged", async ({ page, obsidian }) => {
		const G = "#16A34A", O = "#D97706", R = "#DC2626";
		const rgb = { [G]: "rgb(22, 163, 74)", [O]: "rgb(217, 119, 6)", [R]: "rgb(220, 38, 38)" };
		const text = (levels, more = "", graph = "levelFill: true") => `formula: x\nvariables: {x: {min: 0, max: 100, default: 0, step: 1}, a: {min: 0, max: 50, default: 20}}\n${more}levels: [${levels}]\ngraph: {x: x, ${graph}}`;
		const sim = sims(page).first();
		const areas = sim.locator(".mle-sim-level-area");
		const drawn = () => page.evaluate(() => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve(true)))));
		const set = async (name, value) => {
			await input(sim, name).fill(String(value));
			await input(sim, name).press("Enter");
			await drawn();
		};
		// The colours of the result, the point, its line and the area behind it.
		const read = () => sim.evaluate((el) => {
			const style = (selector, key) => getComputedStyle(el.querySelector(selector))[key];
			const marker = el.querySelector(".mle-sim-marker");
			const at = Number(marker.getAttribute("cy"));
			const behind = [...el.querySelectorAll(".mle-sim-level-area")].filter((area) => {
				const top = Number(area.getAttribute("y"));
				return at >= top - 0.1 && at <= top + Number(area.getAttribute("height")) + 0.1;
			}).map((area) => getComputedStyle(area).fill);
			return { name: el.querySelector(".mle-sim-level").textContent, result: style(".is-main .mle-sim-result-value", "color"), marker: style(".mle-sim-marker", "fill"), line: style(".mle-sim-position", "stroke"), behind };
		});
		const agrees = async (value, name, color) => {
			await set("x", value);
			const now = await read();
			expect(now, String(value)).toMatchObject({ name, result: rgb[color], marker: rgb[color], line: rgb[color] });
			expect(now.behind, String(value)).toContain(rgb[color]);
		};

		// Several steps, thresholds included. The limits' own shading gives way; their lines stay.
		await openNote(page, obsidian, only(text(`{label: 目標, max: a, color: "${G}"}, {label: 許容, max: 限界, color: "${O}"}, {label: 超過, color: "${R}"}`, "limits: [{label: 限界, value: 2*a, fill: below}]\n")));
		await expect(areas).toHaveCount(3);
		await expect(sim.locator(".mle-sim-allowed")).toHaveCount(0);
		await expect(sim.locator(".mle-sim-limit-line")).toHaveCount(1);
		await expect(sim.locator(".mle-sim-level-text")).toHaveText(["目標", "許容", "超過"]);
		await expect(areas.first()).toHaveCSS("fill-opacity", "0.15");
		for (const [value, name, color] of [[5, "目標", G], [20, "目標", G], [21, "許容", O], [40, "許容", O], [41, "超過", R], [90, "超過", R]]) {
			await agrees(value, name, color);
		}
		await set("a", 48);
		await agrees(90, "許容", O);
		// Lower values, a range, and overlaps.
		await openNote(page, obsidian, only(text(`{label: 十分, min: 60, color: "${G}"}, {label: 注意, min: 30, color: "${O}"}, {label: 不足, color: "${R}"}`)));
		for (const [value, name, color] of [[60, "十分", G], [59, "注意", O], [30, "注意", O], [29, "不足", R]]) {
			await agrees(value, name, color);
		}
		await openNote(page, obsidian, only(text(`{label: 適正, min: 40, max: 60, color: "${G}"}, {label: 範囲外, color: "${R}"}`)));
		await expect(areas).toHaveCount(3);
		for (const [value, name, color] of [[39, "範囲外", R], [40, "適正", G], [60, "適正", G], [61, "範囲外", R]]) {
			await agrees(value, name, color);
		}
		await openNote(page, obsidian, only(text(`{label: 先, min: 40, max: 70, color: "${G}"}, {label: 後, min: 20, max: 50, color: "${O}"}`)));
		await agrees(45, "先", G);
		await agrees(30, "後", O);
		await set("x", 90);
		expect((await read()).behind).toEqual([]);
		// What can't be judged isn't shaded, and that is said.
		await openNote(page, obsidian, only(text(`{label: 確か, max: 10, color: "${G}"}, {label: 不明, max: 100/(a-20), color: "${O}"}, {label: 残り, color: "${R}"}`)));
		await expect(areas).toHaveCount(1);
		await expect(sim.locator(".mle-sim-graph")).toContainText("判定できない範囲は塗りつぶしていません");
		await set("a", 22);
		await expect(areas).toHaveCount(3);
		// Without the setting nothing changes.
		await openNote(page, obsidian, only(text(`{label: 内, max: 50, color: "${G}"}, {label: 外, color: "${R}"}`, "limits: [{value: 50, fill: below}]\n", "grid: true")));
		await expect(sim.locator(".mle-sim-allowed")).toHaveCount(1);
		await expect(sim.locator(".mle-sim-level-area, .mle-sim-level-text")).toHaveCount(0);
	});

	test("thousands are separated for the eye only, and the formula folds", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(`${ROD.replace("default: 40", "default: 1500")}`));
		const sim = sims(page).first();
		await expect(result(sim)).toHaveText("4,774.65 MPa");
		expect(Number(await result(sim).getAttribute("data-value"))).toBeCloseTo((1500 * 1000) / (Math.PI * 100), 9);
		await expect(input(sim, "F")).toHaveValue("1500");
		const formulas = sim.locator(".mle-sim-formulas");
		const fold = sim.locator(".mle-sim-formula-fold");
		await expect(formulas).toBeVisible();
		await expect(fold).toHaveAttribute("aria-expanded", "true");
		await fold.click();
		await expect(formulas).toBeHidden();
		await expect(fold).toHaveText("数式");
		// Calculation and graph go on while it is folded, and it is up to date when opened.
		await input(sim, "F").fill("1600");
		await input(sim, "F").press("Enter");
		await expect(result(sim)).toHaveText("5,092.96 MPa");
		await fold.click();
		await expect(formulas).toBeVisible();
		await expect.poll(() => sim.locator(".mle-sim-substitution math-field").evaluate((el) => el.value)).toContain("1600");

		await openNote(page, obsidian, only("formula: x^2\nvariables: {x: 3}\ndisplay: {formulaCollapsed: true, substitution: false}"));
		await expect(result(sims(page).first())).toHaveText("9");
		await expect(sims(page).first().locator(".mle-sim-formulas")).toBeHidden();
		await sims(page).first().locator(".mle-sim-formula-fold").click();
		await expect(sims(page).first().locator(".mle-sim-formulas math-field")).toHaveCount(1);
		await expect(sims(page).first().locator(".mle-sim-formulas math-field")).toBeVisible();
		await openNote(page, obsidian, only("formula: x^2\nvariables: {x: 3}\ndisplay: {formula: false, substitution: false, formulaCollapsed: true}"));
		await expect(result(sims(page).first())).toHaveText("9");
		await expect(sims(page).first().locator(".mle-sim-formula-area")).toHaveCount(0);
	});

	test("only “save current values” writes to the note", async ({ page, obsidian }) => {
		const text = `前\n\n${block(COMPOUND)}\n後\n`;
		await openNote(page, obsidian, text);
		const sim = sims(page).first();
		await input(sim, "n").fill("12");
		await input(sim, "n").press("Enter");
		await slide(slider(sim, "t"), 0.5);
		await expect(input(sim, "t")).toHaveValue("0.5");
		await sim.locator(".mle-sim-more").click();
		await page.locator(".menu .menu-item", { hasText: "現在値を初期値として保存" }).click();
		const expected = text.replace("default: 4", "default: 12").replace("default: 1\n", "default: 0.5\n");
		await expect.poll(() => noteText(page)).toBe(expected);
		await expect(input(sims(page).first(), "n")).toHaveValue("12");
		// The same from the reading view, which has no editor.
		await setMode(page, "preview");
		const reading = sims(page, ".markdown-reading-view").first();
		await slide(slider(reading, "t"), 1);
		await reading.locator(".mle-sim-more").click();
		await page.locator(".menu .menu-item", { hasText: "現在値を初期値として保存" }).click();
		await expect.poll(() => fileText(page)).toBe(expected.replace("default: 0.5\n", "default: 1\n"));
	});

	test("folds, and keeps its values when Obsidian draws it again", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(NAPIER));
		await sims(page).first().locator(".mle-sim-fold").click();
		await expect(sims(page).first().locator(".mle-sim-body")).toBeHidden();
		await sims(page).first().locator(".mle-sim-fold").click();
		await sims(page).first().locator(".mle-sim-preset", { hasText: /^100$/ }).click();
		await expect(result(sims(page).first())).toHaveText("2.704813829");
		await setSettings(page, { language: "en" });
		await expect(sims(page).first().locator(".mle-sim-reset")).toHaveText("Reset");
		await expect(input(sims(page).first(), "n")).toHaveValue("100");
	});

	test("nothing goes on after the note is closed or the plugin turned off", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only(COMPOUND));
		const running = () =>
			page.evaluate(
				() =>
					new Promise((resolve) => {
						// Counts the animation frames asked for in a while.
						const original = window.requestAnimationFrame;
						let count = 0;
						window.requestAnimationFrame = (callback) => {
							if (/player/.test(String(callback)) || /last/.test(String(callback))) {
								count += 1;
							}
							return original.call(window, callback);
						};
						setTimeout(() => {
							window.requestAnimationFrame = original;
							resolve(count);
						}, 400);
					})
			);
		await sims(page).first().locator(".mle-sim-play").click();
		expect(await running()).toBeGreaterThan(3);
		await page.evaluate(async () => {
			const { app } = window;
			const file = app.vault.getAbstractFileByPath("Other.md") ?? (await app.vault.create("Other.md", "別のノート\n"));
			await app.workspace.getLeaf(false).openFile(file);
			return true;
		});
		await expect(page.locator(".mle-sim-block")).toHaveCount(0);
		expect(await running()).toBe(0);

		await openNote(page, obsidian, only(COMPOUND));
		await sims(page).first().locator(".mle-sim-play").click();
		expect(await running()).toBeGreaterThan(3);
		await page.evaluate(async (id) => {
			await window.app.plugins.disablePlugin(id);
			return true;
		}, PLUGIN_ID);
		await expect(page.locator(".mle-sim")).toHaveCount(0);
		expect(await running()).toBe(0);
		await page.evaluate(async (id) => {
			await window.app.plugins.enablePlugin(id);
			return true;
		}, PLUGIN_ID);
		await expect.poll(() => page.evaluate((id) => Boolean(window.app.plugins.plugins[id]?.simulationTemplates), PLUGIN_ID)).toBe(true);
	});

	test("stays offline", async ({ obsidian }) => {
		expect(obsidian.requests.filter((url) => !/obsidian\.md|google|gvt1/.test(url))).toEqual([]);
	});
});

test.describe("making and editing", () => {
	test("a new simulation from the form", async ({ page, obsidian }) => {
		await openNote(page, obsidian, "最初の行\n\n最後の行\n");
		await placeCursor(page, "最初の行", 4);
		await runCommand(page, "new-simulation");
		const modal = editor(page);
		await expect(modal).toBeVisible();
		const section = (key) => modal.locator(`.mle-sim-section[data-section="${key}"]`);
		await section("basic").locator("input[type=text]").first().fill("ばね");
		// The text form and MathLive's field follow each other.
		await modal.locator("[data-formula='main'] .mle-sim-formula-field > input").fill("F = k*x");
		await expect.poll(() => modal.locator("[data-formula='main'] math-field").evaluate((field) => field.value)).toMatch(/^F=k\s*\\?,?\s*x$/);
		// k isn't defined yet: one click adds it.
		await section("variables").locator(".mle-sim-missing-name").click();
		await expect(section("variables").locator("tbody[data-variable='k']")).toHaveCount(1);
		const row = section("variables").locator("tbody[data-variable='k'] tr").first();
		await row.locator("input").nth(1).fill("ばね定数");
		await row.locator("input").nth(4).fill("5");
		await row.locator("input").nth(6).fill("N/mm");
		// The unused variable a goes, and k moves up.
		await section("variables").locator("tbody[data-variable='a'] [aria-label='削除']").click();
		await section("variables").locator("tbody[data-variable='k'] [aria-label='上へ移動']").click();
		await expect(modal.locator(".mle-sim-preview .mle-sim-result-row.is-main .mle-sim-result-value")).toHaveText("5");
		await modal.locator(".mle-sim-save").click();
		await expect(modal).toHaveCount(0);
		const text = await noteText(page);
		expect(text).toMatch(/^最初の行\n\n```simulation\ntitle: ばね\nformula: F = k\*x\n/);
		expect(text.indexOf("  k:")).toBeLessThan(text.indexOf("  x:"));
		expect(text).toMatch(/```\n\n最後の行\n$/);
		await expect(sims(page).first().locator(".mle-sim-title")).toHaveText("ばね");
	});

	test("editing keeps comments, order and unknown settings", async ({ page, obsidian }) => {
		const yaml = `# 自分用のメモ\ntitle: 試験 # 仮の名前\nformula: a*x^2\nvariables:\n  x: {min: 0, max: 10, default: 2}\n  a:\n    default: 3 # 係数\n    myTag: 残す\nfuture:\n  setting: 1`;
		await openNote(page, obsidian, only(yaml));
		await sims(page).first().locator(".mle-sim-edit").click();
		const modal = editor(page);
		await expect(modal.locator(".mle-sim-problems")).toContainText("future");
		await modal.locator("tbody[data-variable='a'] tr").first().locator("input").nth(4).fill("4");
		await modal.locator(".mle-sim-save").click();
		await expect(modal).toHaveCount(0);
		await expect.poll(() => noteText(page)).toBe(only(yaml.replace("default: 3", "default: 4")));
		await expect(result(sims(page).first())).toHaveText("16");

		// The command edits the note's only simulation from anywhere; YAML and form show the same.
		await runCommand(page, "edit-simulation");
		await modal.locator(".mle-segmented button[data-value='yaml']").click();
		const area = modal.locator(".mle-sim-yaml");
		await expect(area).toHaveValue(yaml.replace("default: 3", "default: 4"));
		await area.fill(yaml.replace("title: 試験", "title: 本番"));
		await modal.locator(".mle-segmented button[data-value='form']").click();
		await expect(modal.locator(".mle-sim-section[data-section='basic'] input[type=text]").first()).toHaveValue("本番");
		// Unsaved changes are asked about.
		await modal.locator(".modal-title").click();
		await page.keyboard.press("Escape");
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await expect(modal).toHaveCount(0);
		expect(await noteText(page)).toContain("title: 試験");
	});

	test("allowed values, presets only and the display settings in the form", async ({ page, obsidian }) => {
		const text = "formula: k*x\nvariables:\n  k: {min: 1, max: 50, default: 12}\n  x:\n    min: 0\n    max: 30\n    default: 10\n    presets: [0, 10, 20]\nlimits:\n  - value: 90 # 規格 B\n    lineWidth: 4";
		await openNote(page, obsidian, block(text));
		await runCommand(page, "edit-simulation");
		await expect(editor(page)).toBeVisible();
		const section = (name) => editor(page).locator(`.mle-sim-section[data-section='${name}']`);
		const cards = section("limits").locator(".mle-sim-card");
		await expect(cards).toHaveCount(1);
		await cards.nth(0).locator("input").nth(0).fill("許容下限");
		await section("limits").locator(".mle-sim-add-limit").click();
		await expect(cards).toHaveCount(2);
		// The new line starts at the result.
		await expect(cards.nth(1).locator("input").nth(1)).toHaveValue("120");
		await cards.nth(1).locator("input").nth(0).fill("許容上限");
		await cards.nth(1).locator("input").nth(1).fill("15*k");
		await cards.nth(1).locator("select").nth(0).selectOption("dotted");
		await expect(cards.nth(1).locator("select").nth(1)).toHaveValue("none");
		await cards.nth(1).locator("select").nth(1).selectOption({ label: "水平線より下" });
		await cards.nth(0).locator("select").nth(1).selectOption({ label: "水平線より上" });
		await expect(editor(page).locator(".mle-sim-preview .mle-sim-allowed")).toHaveCount(1);
		await cards.nth(1).locator("input[type=text]").nth(2).fill("#D97706");
		await expect(editor(page).locator(".mle-sim-preview .mle-sim-limit-text")).toHaveText(["許容下限 90", "許容上限 180"]);
		await section("variables").locator("tbody[data-variable='x'] [data-setting='presetOnly']").check();
		await expect(editor(page).locator('.mle-sim-preview [data-variable="x"] .mle-sim-slider')).toHaveAttribute("max", "2");
		await section("display").locator("summary").click();
		await section("display").locator("[data-setting='display.thousandsSeparator']").check();
		await section("display").locator("[data-setting='display.formulaCollapsed']").check();
		await expect(editor(page).locator(".mle-sim-preview .mle-sim-formulas")).toBeHidden();
		// There and back: YAML, form, note.
		await editor(page).locator(".mle-segmented button", { hasText: "YAML" }).click();
		const yaml = await editor(page).locator("textarea.mle-sim-yaml").inputValue();
		for (const part of ["label: 許容下限", "lineWidth: 4", "value: 15*k", "lineStyle: dotted", "fill: below", "fill: above", 'color: "#D97706"', "presetOnly: true", "thousandsSeparator: true", "formulaCollapsed: true"]) {
			expect(yaml).toContain(part);
		}
		await editor(page).locator(".mle-segmented button", { hasText: "フォーム" }).click();
		await expect(cards.nth(1).locator("input").nth(1)).toHaveValue("15*k");
		await expect(cards.nth(1).locator("select").nth(1)).toHaveValue("below");
		await cards.nth(1).locator("input").nth(0).fill("許容上限値");
		await cards.nth(0).locator("button[aria-label='削除']").click();
		await expect(cards).toHaveCount(1);
		await editor(page).locator(".mle-sim-save").click();
		await expect(editor(page)).toHaveCount(0);
		const saved = await noteText(page);
		expect(saved).not.toContain("許容下限");
		expect(saved).toContain('limits:\n  - value: 15*k\n    label: 許容上限値\n    lineStyle: dotted\n    fill: below\n    color: "#D97706"');
	});

	test("names of presets and the meaning of the result in the form", async ({ page, obsidian }) => {
		const text = "formula: 1000/E\nvariables:\n  E:\n    min: 10\n    max: 250\n    default: 206 # 鋼\n    presets: [70, 206]\nlimits:\n  - label: 許容値\n    value: 5\n    fill: below";
		await openNote(page, obsidian, block(text));
		await runCommand(page, "edit-simulation");
		await expect(editor(page)).toBeVisible();
		const section = (name) => editor(page).locator(`.mle-sim-section[data-section='${name}']`);
		const preview = editor(page).locator(".mle-sim-preview");
		const presets = section("variables").locator("input.is-presets");
		await expect(presets).toHaveValue("70, 206");
		await presets.fill("70=アルミ, 100, 206=鋼");
		await expect(preview.locator(".mle-sim-preset")).toHaveText(["アルミ70", "100", "鋼206"]);
		await expect(preview.locator(".mle-sim-preset-name")).toHaveText("鋼");
		// Out of the way until it is wanted, then two levels on the limit's sides.
		await expect(section("levels")).not.toHaveAttribute("open", "");
		await section("levels").locator("summary").click();
		await section("levels").locator(".mle-sim-add-level").click();
		const cards = section("levels").locator(".mle-sim-card");
		await expect(cards).toHaveCount(2);
		await expect(cards.nth(0).locator("input[type=text]").nth(1)).toHaveValue("許容値");
		await expect(preview.locator(".mle-sim-level")).toHaveText("範囲内");
		// What was typed just before a button is pressed stays.
		await cards.nth(0).locator("input[type=text]").nth(0).fill("合格");
		await expect(cards.locator(".mle-sim-card-order")).toHaveText(["判定順 1", "判定順 2（その他）"]);
		const fill = () => section("levels").locator("[data-setting='graph.levelFill']");
		await expect(fill()).not.toBeChecked();
		await fill().check();
		await expect(preview.locator(".mle-sim-level-area")).toHaveCount(2);
		await expect(section("limits")).toContainText("ここの塗りつぶしは使われません");
		await fill().uncheck();
		await expect(preview.locator(".mle-sim-level-area")).toHaveCount(0);
		await expect(preview.locator(".mle-sim-allowed")).toHaveCount(1);
		await fill().check();
		await section("levels").locator(".mle-sim-add-level").click();
		await expect(cards).toHaveCount(3);
		await expect(cards.nth(0).locator("input[type=text]").nth(0)).toHaveValue("合格");
		await cards.nth(0).locator("input[type=text]").nth(0).fill("適合");
		await cards.nth(0).locator("button[aria-label='下へ移動']").click();
		await expect(cards.nth(1).locator("input[type=text]").nth(0)).toHaveValue("適合");
		await cards.nth(1).locator("button[aria-label='上へ移動']").click();
		await expect(cards.nth(0).locator("input[type=text]").nth(0)).toHaveValue("適合");
		await cards.nth(1).locator("input[type=text]").nth(0).fill("注意");
		await cards.nth(1).locator("input[type=text]").nth(1).fill("許容値*2");
		await expect(preview.locator(".mle-sim-problems")).toBeVisible();
		await cards.nth(1).locator("input[type=text]").nth(1).fill("2*5");
		await expect(preview.locator(".mle-sim-problems")).toHaveCount(0);
		await editor(page).locator(".mle-segmented button", { hasText: "YAML" }).click();
		await editor(page).locator(".mle-segmented button", { hasText: "フォーム" }).click();
		await expect(presets).toHaveValue("70=アルミ, 100, 206=鋼");
		await expect(cards.nth(1).locator("input[type=text]").nth(1)).toHaveValue("2*5");
		await cards.nth(0).locator("input[type=text]").nth(0).fill("良い");
		await editor(page).locator(".mle-sim-save").click();
		await expect(editor(page)).toHaveCount(0);
		const saved = await noteText(page);
		expect(saved).toContain("default: 206 # 鋼\n    presets:\n      - value: 70\n        label: アルミ\n      - 100\n      - value: 206\n        label: 鋼\n");
		expect(saved).toContain('levels:\n  - label: 良い\n    max: 許容値\n    color: "#16A34A"\n  - max: 2*5\n    color: "#D97706"\n    label: 注意\n  - label: 範囲外\n    color: "#DC2626"');
		expect(saved).toContain("graph:\n  levelFill: true");
	});

	test("typing in MathLive's field changes the definition", async ({ page, obsidian }) => {
		await openNote(page, obsidian, only("formula: x^2\nvariables:\n  x: {min: 1, max: 10, default: 4}"));
		await sims(page).first().locator(".mle-sim-edit").click();
		const modal = editor(page);
		await modal.locator("[data-formula='main'] math-field").evaluate((field) => {
			field.focus();
			field.executeCommand("selectAll");
			field.insert("\\frac{\\sqrt{x}}{2}");
			field.dispatchEvent(new Event("input", { bubbles: true }));
		});
		await expect(modal.locator("[data-formula='main'] .mle-sim-formula-field > input")).toHaveValue("sqrt(x)/2");
		await modal.locator(".mle-sim-save").click();
		await expect.poll(() => noteText(page)).toContain("formula: sqrt(x)/2\n");
		await expect(result(sims(page).first())).toHaveText("1");
	});

	test("templates: insert, save one's own, edit and delete it", async ({ page, obsidian }) => {
		await openNote(page, obsidian, "文\n");
		await runCommand(page, "insert-simulation-template");
		const modal = page.locator(".mle-sim-templates-modal");
		await expect(modal.locator(".mle-template-row")).toHaveCount(20);
		// Every template runs.
		for (const row of await modal.locator(".mle-template-row").all()) {
			await row.click();
			await expect(modal.locator(".mle-sim-result-value").first()).toHaveText(/\d/);
			await expect(modal.locator(".mle-sim-curve").first()).toBeAttached();
			await expect(modal.locator(".mle-sim-problems")).toHaveCount(0);
		}
		await modal.locator(".mle-search").fill("片持ち梁");
		await modal.locator(".mle-insert-button").click();
		await expect(sims(page).first().locator(".mle-sim-title")).toHaveText("片持ち梁のたわみ");

		await sims(page).first().locator(".mle-sim-more").click();
		await page.locator(".menu .menu-item", { hasText: "テンプレートとして登録" }).click();
		await runCommand(page, "insert-simulation-template");
		await modal.locator(".mle-category-tab[data-category='custom']").click();
		await expect(modal.locator(".mle-template-row")).toHaveCount(1);
		await modal.locator(".mle-detail-more [aria-label='編集']").click();
		await editor(page).locator(".mle-sim-section[data-section='basic'] input[type=text]").first().fill("自分の梁");
		await editor(page).locator(".mle-sim-save").click();
		await expect(modal.locator(".mle-template-row")).toHaveText(/自分の梁/);
		await modal.locator(".mle-detail-more [aria-label='削除']").click();
		await page.locator(".mle-confirm-modal button.mod-warning").click();
		await expect(modal.locator(".mle-template-row")).toHaveCount(0);
	});
});

test("simulations look right in both themes, wide and narrow", async ({ page, obsidian }) => {
	await openNote(page, obsidian, only(COMPOUND));
	// Room for the wide layout.
	await page.evaluate(() => {
		window.app.workspace.leftSplit.collapse();
		window.app.vault.setConfig("readableLineLength", false);
		return true;
	});
	for (const theme of ["moonstone", "obsidian"]) {
		await page.evaluate((theme) => {
			window.app.changeTheme(theme);
			return true;
		}, theme);
		for (const width of ["narrow", "wide"]) {
			const sim = sims(page).first();
			await sim.evaluate((el, width) => {
				el.setCssStyles({ width: width === "narrow" ? "420px" : "" });
			}, width);
			await page.waitForTimeout(300);
			const layout = await sim.evaluate((el) => {
				const side = el.querySelector(".mle-sim-side").getBoundingClientRect();
				const graph = el.querySelector(".mle-sim-graph").getBoundingClientRect();
				return { beside: graph.left >= side.right, fits: el.scrollWidth <= el.clientWidth + 1, curve: getComputedStyle(el.querySelector(".mle-sim-axis-title")).fill, background: getComputedStyle(el).backgroundColor };
			});
			expect(layout.beside).toBe(width === "wide");
			expect(layout.fits).toBe(true);
			expect(layout.curve).not.toBe(layout.background);
			await sim.screenshot({ path: path.join(SHOTS, `${theme === "obsidian" ? "dark" : "light"}-simulation-${width}.png`) });
		}
	}
	await page.evaluate(() => {
		window.app.changeTheme("moonstone");
		window.app.workspace.leftSplit.expand();
		window.app.vault.setConfig("readableLineLength", true);
		return true;
	});
	await sims(page).first().locator(".mle-sim-edit").click();
	await expect(editor(page).locator(".mle-sim-curve")).toHaveCount(2);
	await page.waitForTimeout(500);
	await page.screenshot({ path: path.join(SHOTS, "light-simulation-editor.png") });
	await page.keyboard.press("Escape");
	await expect(editor(page)).toHaveCount(0);
	await runCommand(page, "insert-simulation-template");
	await page.locator(".mle-sim-templates-modal .mle-template-row[data-id='rod']").click();
	await expect(page.locator(".mle-sim-templates-modal .mle-sim-limit-line")).toHaveCount(2);
	await page.waitForTimeout(500);
	await page.locator(".mle-sim-templates-modal .mle-sim-graph").screenshot({ path: path.join(SHOTS, "light-simulation-limits.png") });
	await page.locator(".mle-sim-templates-modal .mle-template-row[data-id='damped']").click();
	await page.waitForTimeout(500);
	await page.screenshot({ path: path.join(SHOTS, "light-simulation-templates.png") });
	await page.keyboard.press("Escape");
	await expect(page.locator(".mle-sim-templates-modal")).toHaveCount(0);
	await openNote(page, obsidian, only(DEFLECTION));
	await page.evaluate(() => {
		window.app.workspace.leftSplit.collapse();
		window.app.vault.setConfig("readableLineLength", false);
		return true;
	});
	await expect(sims(page).first().locator(".mle-sim-level")).toHaveText("許容範囲内");
	await page.waitForTimeout(500);
	await sims(page).first().screenshot({ path: path.join(SHOTS, "light-simulation-levels.png") });
	await page.evaluate(() => window.app.changeTheme("obsidian"));
	await page.waitForTimeout(300);
	await sims(page).first().screenshot({ path: path.join(SHOTS, "dark-simulation-levels.png") });
	await page.evaluate(() => {
		window.app.changeTheme("moonstone");
		window.app.workspace.leftSplit.expand();
		window.app.vault.setConfig("readableLineLength", true);
		return true;
	});
	await runCommand(page, "insert-simulation-template");
	await page.locator(".mle-sim-templates-modal .mle-template-row[data-id='damped']").click();
	await page.waitForTimeout(500);
	// Long formulas scroll by themselves, not the whole preview: narrow enough for any font.
	await page.locator(".mle-sim-templates-modal .mle-template-detail").evaluate((el) => el.setCssStyles({ width: "340px", flex: "none" }));
	await page.waitForTimeout(300);
	const wide = await page.locator(".mle-sim-templates-modal").evaluate((el) =>
		[...el.querySelectorAll("*")].filter((each) => /auto|scroll/.test(getComputedStyle(each).overflowX) && each.scrollWidth > each.clientWidth + 1).map((each) => each.className)
	);
	expect(wide.length).toBeGreaterThan(0);
	expect(wide.filter((name) => !name.includes("mle-static-math"))).toEqual([]);
});

test.describe("working with an AI", () => {
	const HOOKE = "title: フックの法則\nformula: F = k*x\nunit: N\nvariables:\n  k: {label: ばね定数, min: 1, max: 50, default: 12}\n  x: {label: 伸び, min: 0, max: 30, default: 10}\ngraph:\n  x: x";
	const answer = (yaml) => `作成しました。\n\n\`\`\`yaml\n${yaml}\n\`\`\`\n\n仮定: 弾性範囲内です。`;
	const clipboard = (page, text) => page.evaluate((text) => (text === undefined ? window.require("electron").clipboard.readText() : (window.require("electron").clipboard.writeText(text), "")), text);
	const area = (page) => editor(page).locator("textarea.mle-sim-yaml");
	const tab = (page, name) => editor(page).locator(".mle-segmented button", { hasText: name }).click();
	const press = (page, name) => editor(page).locator(`.mle-sim-ai-${name}`).click();
	const notice = (page, text) => expect(page.locator(".notice", { hasText: text }).last()).toBeVisible();
	const value = (page) => editor(page).locator(".mle-sim-preview .mle-sim-result-row.is-main .mle-sim-result-value");
	const confirm = (page) => page.locator(".modal.mle-confirm-modal");
	const dialog = (page) => page.locator(".modal.mle-ai-request-modal");
	const request = (page) => dialog(page).locator("textarea");
	const inDialog = (page, name) => dialog(page).locator(`.mle-ai-request-${name}`);

	async function openYaml(page, obsidian, command, text) {
		await page.evaluate(() => ["new", "fix"].forEach((kind) => window.app.saveLocalStorage(`mathlive-enhanced-ai-request-${kind}`, null)));
		await openNote(page, obsidian, text);
		if (command === "new-simulation") {
			await placeCursor(page, "行", 1);
		}
		await runCommand(page, command);
		await expect(editor(page)).toBeVisible();
		await tab(page, "YAML");
		await expect(area(page)).toBeVisible();
	}

	test("the context is copied, and an answer becomes a simulation in the note", async ({ page, obsidian }) => {
		await openYaml(page, obsidian, "new-simulation", "行\n");
		await expect(editor(page).locator(".mle-sim-ai-button")).toHaveText(["AI用コンテキストをコピー", "AI修正用コンテキストをコピー", "YAMLを貼り付け"]);
		await press(page, "copy");
		await request(page).fill("ばねの伸びと力の関係を見たい。\n伸びは 0〜30 mm。");
		await inDialog(page, "copy").click();
		await notice(page, "AI用コンテキストをコピーしました");
		await expect(dialog(page)).toHaveCount(0);
		const version = await page.evaluate((id) => window.app.plugins.manifests[id].version, PLUGIN_ID);
		const context = await clipboard(page);
		expect(context).toContain(`MathLive Enhanced ${version}`);
		expect(context.endsWith("ユーザーの要求(作りたい内容)\n\nばねの伸びと力の関係を見たい。\n伸びは 0〜30 mm。\n")).toBe(true);
		// Pasting the context itself changes nothing.
		const before = await area(page).inputValue();
		await press(page, "paste");
		await notice(page, "複数の YAML があります");
		expect(await area(page).inputValue()).toBe(before);

		// The untouched starting example is replaced without a question.
		await clipboard(page, answer(HOOKE));
		await press(page, "paste");
		await notice(page, "YAML を貼り付けました");
		await expect(area(page)).toHaveValue(HOOKE);
		await expect(value(page)).toHaveText("120 N");
		// The form has it too, and changes made there go back into the YAML.
		await tab(page, "フォーム");
		const row = editor(page).locator(".mle-sim-section[data-section='variables'] tbody[data-variable='k'] tr").first();
		await expect(row.locator("input").nth(1)).toHaveValue("ばね定数");
		await row.locator("input").nth(4).fill("5");
		await expect(value(page)).toHaveText("50 N");
		await tab(page, "YAML");
		await expect(area(page)).toHaveValue(HOOKE.replace("default: 12", "default: 5"));
		await page.waitForTimeout(500);
		await editor(page).screenshot({ path: path.join(SHOTS, "light-simulation-ai.png") });
		await editor(page).locator(".mle-sim-save").click();
		await expect(editor(page)).toHaveCount(0);
		expect(await noteText(page)).toContain(`\`\`\`simulation\n${HOOKE.replace("default: 12", "default: 5")}\n\`\`\``);
	});

	test("the request is asked for, kept for each kind, cleared, and not lost when copying fails", async ({ page, obsidian }) => {
		await openYaml(page, obsidian, "edit-simulation", block(NAPIER));
		await clipboard(page, "もとの内容");
		await press(page, "copy");
		await expect(dialog(page).locator(".modal-title")).toHaveText("AI用コンテキストの作成");
		await expect(dialog(page)).toContainText("作りたいシミュレーション");
		await expect(request(page)).toHaveAttribute("placeholder", /片持ち梁の先端荷重/);
		await expect(request(page)).toBeFocused();
		// Nothing to copy yet.
		await expect(inDialog(page, "copy")).toBeDisabled();
		await expect(inDialog(page, "clear")).toBeDisabled();
		await page.keyboard.type("  ");
		await page.keyboard.press("Control+Enter");
		await expect(inDialog(page, "copy")).toBeDisabled();
		await expect(dialog(page)).toHaveCount(1);
		expect(await clipboard(page)).toBe("もとの内容");

		// Enter alone is a new line; a long text can be pasted.
		const long = `片持ち梁\nたわみ\n${"条件を詳しく書く。".repeat(2000)}`;
		await clipboard(page, long);
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.press("ControlOrMeta+v");
		await expect(request(page)).toHaveValue(long);
		await page.keyboard.press("Enter");
		await page.keyboard.type("以上");
		await expect(request(page)).toHaveValue(`${long}\n以上`);
		await request(page).fill("片持ち梁のたわみを、荷重と長さを変えながら確認したい。\n材質は鋼とアルミを比べたい。");
		await dialog(page).screenshot({ path: path.join(SHOTS, "light-simulation-ai-request.png") });

		// Copying fails: the text stays.
		const kept = await request(page).inputValue();
		await page.evaluate(() => {
			window.mleWrite = navigator.clipboard.writeText;
			navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
			window.mleError = console.error;
			console.error = () => {};
		});
		try {
			await inDialog(page, "copy").click();
			await notice(page, "クリップボードにコピーできませんでした");
			await expect(request(page)).toHaveValue(kept);
		} finally {
			await page.evaluate(() => {
				delete navigator.clipboard.writeText;
				if (navigator.clipboard.writeText !== window.mleWrite) {
					navigator.clipboard.writeText = window.mleWrite;
				}
				console.error = window.mleError;
			});
		}
		// Escape closes only this window; the text is there again, also in another editor window.
		await request(page).focus();
		await page.keyboard.press("Escape");
		await expect(dialog(page)).toHaveCount(0);
		await expect(area(page)).toHaveValue(NAPIER);
		await press(page, "fix");
		await expect(dialog(page).locator(".modal-title")).toHaveText("AI修正用コンテキストの作成");
		await expect(request(page)).toHaveValue("");
		await request(page).fill("基準線を追加");
		await inDialog(page, "cancel").click();
		await editor(page).locator(".mle-sim-editor-buttons button", { hasText: "キャンセル" }).click();
		// Asking the AI changed nothing, so closing doesn't ask.
		await expect(editor(page)).toHaveCount(0);
		await runCommand(page, "edit-simulation");
		await tab(page, "YAML");
		await press(page, "copy");
		await expect(request(page)).toHaveValue(kept);
		await inDialog(page, "clear").click();
		await expect(request(page)).toHaveValue("");
		await expect(request(page)).toBeFocused();
		await expect(inDialog(page, "copy")).toBeDisabled();
		await page.keyboard.press("Escape");
		await press(page, "copy");
		await expect(request(page)).toHaveValue("");
		await page.keyboard.press("Escape");
		await press(page, "fix");
		await expect(request(page)).toHaveValue("基準線を追加");
		// Kept on this device only, not in the settings.
		expect(await page.evaluate((id) => JSON.stringify(window.app.plugins.plugins[id].settings), PLUGIN_ID)).not.toContain("基準線を追加");
		await inDialog(page, "clear").click();
		await inDialog(page, "cancel").click();
	});

	test("replacing asks first, and mistakes are shown and handed on", async ({ page, obsidian }) => {
		const text = `秘密のメモ\n\n${block(NAPIER)}`;
		await openYaml(page, obsidian, "edit-simulation", text);
		const bad = HOOKE.replace("k*x", "k*z").replace("graph:", "graph3d: true\ngraph:");
		await clipboard(page, answer(bad));
		await press(page, "paste");
		await expect(confirm(page)).toContainText("1 件の誤りがあります");
		await confirm(page).locator("button", { hasText: "キャンセル" }).click();
		await expect(area(page)).toHaveValue(NAPIER);
		await press(page, "paste");
		await confirm(page).locator("button", { hasText: "置き換える" }).click();
		await expect(area(page)).toHaveValue(bad);
		await notice(page, "1 件の誤りがあります");
		await expect(editor(page).locator(".mle-sim-preview .mle-sim-problems")).toContainText("2 行目: 数式で使われている変数が定義されていません: z");
		await expect(editor(page).locator(".mle-sim-problems")).toContainText("graph3d");

		await press(page, "fix");
		await expect(dialog(page)).toContainText("修正・改善したい内容");
		await request(page).fill("変数を直し、基準線を追加して");
		await page.keyboard.press("Control+Enter");
		await notice(page, "AI修正用コンテキストをコピーしました");
		const context = await clipboard(page);
		expect(context).toContain(bad);
		expect(context).toContain("- 2 行目: 数式で使われている変数が定義されていません: z");
		expect(context).toContain("graph3d");
		expect(context).not.toContain("秘密のメモ");
		expect(context.endsWith("ユーザーの要求(修正したい内容)\n\n変数を直し、基準線を追加して\n")).toBe(true);
		await expect(area(page)).toHaveValue(bad);

		// The corrected answer, pasted into the box by hand.
		await clipboard(page, answer(HOOKE));
		await area(page).focus();
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.press("ControlOrMeta+v");
		await expect(area(page)).toHaveValue(HOOKE);
		await expect(value(page)).toHaveText("120 N");
		await expect(editor(page).locator(".mle-sim-preview .mle-sim-problems")).toHaveCount(0);
		// Nothing is written before saving.
		expect(await noteText(page)).toBe(text);
		await editor(page).locator(".mle-sim-editor-buttons button", { hasText: "キャンセル" }).click();
		await confirm(page).locator(".mod-warning").click();
		await expect(editor(page)).toHaveCount(0);
	});
});
