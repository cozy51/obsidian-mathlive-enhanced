import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { DISPLAY_DEFAULTS, parseSimulation } from "../../src/simulation/config";
import { applyBlockChange, findSimulationBlocks, insertBlock, locateBlock, replaceContent } from "../../src/simulation/blocks";
import { percentText, SimulationModel } from "../../src/simulation/model";
import { axisScale, axisTicks, linearTicks, samplePositions, tickText, toCsv, valueRange } from "../../src/simulation/plot";
import { builtinSimulations, localizeYaml, SimulationTemplateStore, starterSimulation, type UserSimulation } from "../../src/simulation/templates";
import { readRaw, updateYaml, withDefaults, writeRaw } from "../../src/simulation/yaml";

beforeAll(() => setLanguage("ja"));

// The two definitions of the feature's specification, word for word.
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

const keys = (source: string) => parseSimulation(source).problems.map((problem) => problem.key);

describe("reading a definition", () => {
	it("reads the convergence example completely", () => {
		const config = parseSimulation(NAPIER);
		expect(config.problems).toEqual([]);
		expect(config.unknown).toEqual([]);
		expect(config.variables[0]).toMatchObject({ key: "n", label: "分割回数", min: 1, max: 1_000_000, default: 10, integer: true, scale: "logarithmic", presets: [1, 2, 5, 10, 100, 1000, 1_000_000] });
		expect(config.graph).toMatchObject({ enabled: true, x: "n", xScale: "logarithmic", referenceLine: true, currentPoint: true });
		expect(config.precision).toEqual({ mode: "decimals", digits: 9 });
		expect(config.animation).toBeNull();
	});

	it("reads the comparison example completely", () => {
		const config = parseSimulation(COMPOUND);
		expect(config.problems).toEqual([]);
		expect(config.items.map(({ label, type, color, lineStyle }) => ({ label, type, color, lineStyle }))).toEqual([
			{ label: "分割複利", type: "step", color: "#009688", lineStyle: "solid" },
			{ label: "連続複利", type: "line", color: "#F59E0B", lineStyle: "dashed" },
		]);
		expect(config.animation).toMatchObject({ variable: "t", duration: 5000, loop: true, speed: 1 });
	});

	it("fills in everything a short definition leaves out", () => {
		const config = parseSimulation("formula: x^2\nvariables:\n  x: 3");
		expect(config.problems).toEqual([]);
		expect(config.variables[0]).toMatchObject({ default: 3, min: 0, max: 6 });
		expect(config.display).toEqual(DISPLAY_DEFAULTS);
		expect(config.graph).toMatchObject({ enabled: true, x: "x" });
	});

	it("takes variables as a list, constants as numbers and short forms", () => {
		const config = parseSimulation("series:\n  - sin(x)\nvariables:\n  - name: x\n    max: 2*pi\nreference: 1\ngraph: false\nanimation: true");
		expect(config.problems).toEqual([]);
		expect(config.variables[0].max).toBeCloseTo(2 * Math.PI);
		expect(config.reference?.source).toBe("1");
		expect(config.graph.enabled).toBe(false);
		expect(config.animation?.variable).toBe("x");
	});

	it("names the line and the reason of a mistake", () => {
		const undefinedName = parseSimulation("formula: a*x\nvariables:\n  x: 1").problems[0];
		expect(undefinedName).toMatchObject({ key: "sim.error.undefined", line: 1, params: { names: "a" } });
		expect(parseSimulation("formula: x\nvariables:\n  x:\n    min: 5\n    max: 1").problems[0]).toMatchObject({ key: "sim.error.range", params: { name: "x" } });
		expect(parseSimulation("formula: x\nvariables:\n  x:\n    scale: curved").problems[0]).toMatchObject({ key: "sim.error.choice", line: 4 });
	});

	it.each([
		["formula: x\nvariables:\n\tx: 1", "sim.yaml.tab"],
		["title: a: b", "sim.yaml.colon"],
		["a: 1\na: 2", "sim.yaml.duplicate"],
		['title: "abc', "sim.yaml.missingChar"],
		["", "sim.yaml.empty"],
		["- 1\n- 2", "sim.yaml.notMap"],
		["formula: x", "sim.error.noVariables"],
		["variables:\n  x: 1", "sim.error.noFormula"],
		["formula: x\nvariables:\n  x:\n    min: 0\n    scale: log", "sim.error.logRange"],
		['formula: "\\frac{1}{x}"\nvariables:\n  x: 1', "sim.error.latexQuotes"],
		["formula: (x\nvariables:\n  x: 1", "sim.error.formula"],
		["formula: x\nvariables:\n  x: 1\ngraph:\n  x: y", "sim.error.unknownVariable"],
	])("reports %j", (source, key) => {
		expect(keys(source)).toContain(key);
	});

	it("never throws, whatever is in the block", () => {
		const pieces = ["formula:", "variables:", "  x:", "    min: ", "[", "{", "}", "]", ": ", "- ", "'", '"', "&a", "*a", "!!js/function", "null", "NaN", "1e999", "\\frac", "\t", "\n", "x^", "series:", "graph: 3", "display: []", "animation: {variable: 5}", "constructor", "__proto__: 1"];
		let seed = 7;
		const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
		for (let run = 0; run < 3000; run += 1) {
			const source = Array.from({ length: 1 + Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)] + (next() < 0.4 ? "\n" : "")).join("");
			const config = parseSimulation(source);
			if (!config.problems.some((problem) => problem.fatal)) {
				new SimulationModel(config).results();
			}
		}
	});

	it("keeps unknown settings, and says which they are", () => {
		expect(parseSimulation(`${NAPIER}\nfuture: 1`).unknown).toEqual(["future"]);
	});
});

describe("a running simulation", () => {
	it("gives the convergence example's values", () => {
		const model = new SimulationModel(parseSimulation(NAPIER));
		const at = (n: number) => {
			model.set("n", n);
			return model.results()[0];
		};
		expect(at(1).result?.value).toBe(2);
		expect(at(10).result?.value.toFixed(9)).toBe("2.593742460");
		expect(at(1_000_000).result?.value.toFixed(9)).toBe("2.718280469");
		expect(at(10).relativeError).toBeCloseTo(0.0458, 4);
		expect(at(10).achievementRate).toBeCloseTo(0.9542, 4);
	});

	it("moves a logarithmic whole-number slider over the whole range", () => {
		const model = new SimulationModel(parseSimulation(NAPIER));
		expect(model.valueAt("n", 0)).toBe(1);
		expect(model.valueAt("n", 0.5)).toBe(1000);
		expect(model.valueAt("n", 1)).toBe(1_000_000);
		model.set("n", 1000);
		expect(model.position("n")).toBeCloseTo(0.5);
	});

	it("keeps values within limits and whole", () => {
		const model = new SimulationModel(parseSimulation(COMPOUND));
		expect(model.set("n", 12.4)).toBe(12);
		expect(model.set("n", 1e9)).toBe(365);
		expect(model.set("n", Number.NaN)).toBe(365);
		expect(model.set("t", -1)).toBe(0);
	});

	it("draws curves with gaps where nothing can be calculated", () => {
		const model = new SimulationModel(parseSimulation("series: [1/x, sqrt(x)]\nvariables:\n  x: {min: -1, max: 1}\ngraph: {points: 201}"));
		const { curves } = model.curves(axisScale("linear", -1, 1));
		expect(curves[0].filter((point) => Number.isNaN(point.y))).toHaveLength(1);
		expect(curves[1].filter((point) => Number.isNaN(point.y))).toHaveLength(100);
		// Drawing the graph doesn't move the variable.
		expect(model.get("x")).toBe(-1);
	});

	it("writes the formula with its values", () => {
		const config = parseSimulation(NAPIER);
		const model = new SimulationModel(config);
		expect(model.substitution(config.items[0])).toBe("\\left(1+\\frac{1}{10}\\right)^{10}");
	});

	it("doesn't round a share up to 100 %", () => {
		expect(percentText(0.9999995)).toBe("99.99995 %");
		expect(percentText(1)).toBe("100 %");
		expect(percentText(Number.NaN)).toBe("—");
	});
});

describe("graph numbers", () => {
	it("finds round ticks", () => {
		expect(linearTicks(0, 1, 5).map((tick) => tick.value)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
		expect(axisTicks(axisScale("logarithmic", 1, 1e6), 10).filter((tick) => !tick.minor).map((tick) => tickText(tick.value))).toEqual(["1", "10", "100", "1000", "10,000", "100,000", "10⁶"]);
	});

	it("samples each whole number once", () => {
		const values = samplePositions(axisScale("logarithmic", 1, 1e6), 300, true);
		expect(values[0]).toBe(1);
		expect(values[values.length - 1]).toBe(1e6);
		expect(new Set(values).size).toBe(values.length);
		expect(values.every(Number.isInteger)).toBe(true);
	});

	it("isn't flattened by a pole", () => {
		const points = Array.from({ length: 200 }, (_, index) => ({ x: index, y: index === 100 ? 1e12 : Math.sin(index) }));
		expect(valueRange([points], "linear", [], false)[1]).toBeLessThan(100);
	});

	it("exports CSV that spreadsheets read safely", () => {
		expect(toCsv(["=x", 'a "b", c'], [[1, Number.NaN]])).toBe('\ufeff\'=x,"a ""b"", c"\r\n1,\r\n');
	});
});

describe("writing back", () => {
	it("changes nothing when nothing changed", () => {
		for (const source of [NAPIER, COMPOUND]) {
			expect(updateYaml(source, readRaw(source) ?? {})).toBe(source);
		}
	});

	it("touches only the changed line and keeps comments and unknown settings", () => {
		const source = "# 冒頭のメモ\ntitle: テスト # タイトル\nformula: 'x^2'\nvariables:\n  x:\n    default: 1 # 初期値\n    future: [a, b]\nmine:\n  keep: yes";
		const raw = readRaw(source) as { variables: { x: { default: number } } };
		raw.variables.x.default = 2.5;
		expect(updateYaml(source, raw)).toBe(source.replace("default: 1", "default: 2.5"));
	});

	it("saves the current values as starting values", () => {
		expect(withDefaults(COMPOUND, new Map([["n", 12], ["t", 1]]))).toBe(COMPOUND.replace("default: 4", "default: 12"));
		expect(withDefaults("formula: x\nvariables:\n  x: 3", new Map([["x", 5]]))).toBe("formula: x\nvariables:\n  x: 5");
	});

	it("writes LaTeX so that it is read back", () => {
		const raw = { formula: "\\frac{1}{n}", variables: { n: { default: 2 } } };
		expect(readRaw(writeRaw(raw))).toEqual(raw);
	});
});

describe("blocks in a note", () => {
	const note = ["# A", "```simulation", "formula: x", "```", "", "> [!note]", "> ```simulation", "> formula: y", "> ```", "", "````", "```simulation", "not one", "```", "````", "```simulation", "formula: x", "```"].join("\n");

	it("finds simulations, also in callouts, but not in other code", () => {
		expect(findSimulationBlocks(note).map((block) => block.content)).toEqual(["formula: x", "formula: y", "formula: x"]);
	});

	it("changes the right one of two equal blocks", () => {
		const blocks = findSimulationBlocks(note);
		const changed = applyBlockChange(note, replaceContent(locateBlock(blocks, "formula: x", 2)!, "formula: z"));
		expect(findSimulationBlocks(changed).map((block) => block.content)).toEqual(["formula: x", "formula: y", "formula: z"]);
	});

	it("keeps the callout's marks", () => {
		const blocks = findSimulationBlocks(note);
		const changed = applyBlockChange(note, replaceContent(blocks[1], "formula: y\ntitle: t"));
		expect(changed).toContain("> formula: y\n> title: t\n> ```");
	});

	it("never overwrites a block that has changed", () => {
		expect(locateBlock(findSimulationBlocks(note), "formula: q", 0)).toBeNull();
	});

	it("inserts a block on lines of its own", () => {
		const text = applyBlockChange("before\nafter", insertBlock("before\nafter", 3, "formula: x"));
		expect(text).toBe("before\n\n```simulation\nformula: x\n```\n\nafter");
		// The cursor goes to the line after the block, where the simulation is drawn at once.
		for (const [note, offset] of [["before\nafter", 3], ["", 0], ["a\n\nb", 2], ["a\n", 2]] as const) {
			const change = insertBlock(note, offset, "formula: x");
			const after = applyBlockChange(note, change);
			expect(after.slice(0, change.cursor)).toMatch(/\n```\n$/);
		}
	});
});

describe("templates", () => {
	it("all calculate, in both languages, without a problem", () => {
		for (const language of ["ja", "en"] as const) {
			const templates = builtinSimulations(language);
			expect(templates).toHaveLength(20);
			for (const template of templates) {
				const config = parseSimulation(template.source);
				expect(config.problems, template.id).toEqual([]);
				expect(config.unknown, template.id).toEqual([]);
				expect(template.source).not.toContain("{{");
				const model = new SimulationModel(config);
				for (const { result } of model.results()) {
					expect(result?.issue, template.id).toBeNull();
				}
				for (const curve of model.curves(axisScale(config.graph.xScale, config.graph.xMin ?? 0.5, config.graph.xMax ?? 1)).curves) {
					expect(curve.length, template.id).toBeGreaterThan(0);
				}
			}
		}
	});

	it("agree with hand calculations", () => {
		const result = (id: string) => new SimulationModel(parseSimulation(builtinSimulations().find((each) => each.id === id)!.source)).results()[0].result?.value ?? Number.NaN;
		expect(result("hooke")).toBeCloseTo(206, 9);
		// P = G d⁴ x / (8 N D³)
		expect(result("spring")).toBeCloseTo((78500 * 16 * 10) / (8 * 6 * 4096), 9);
		// y = F L³ / (3 E I)
		expect(result("cantilever")).toBeCloseTo((200 * 500 ** 3) / (3 * 206000 * ((30 * 20 ** 3) / 12)), 9);
		// M10×1.5: a stress area of 58.0 mm²
		expect(15000 / result("bolt")).toBeCloseTo(57.99, 1);
		expect(result("expansion")).toBeCloseTo(0.59, 9);
		expect(result("cooling")).toBeCloseTo(20 + 70 * Math.exp(-0.75), 9);
	});

	it("quotes a translated text that YAML would misread", () => {
		expect(localizeYaml("title: {{A: B|C}}", "ja")).toBe('title: "A: B"');
	});

	it("starts a new simulation without a problem", () => {
		expect(parseSimulation(starterSimulation()).problems).toEqual([]);
	});

	it("keeps the user's own", async () => {
		let list: UserSimulation[] = [];
		const store = new SimulationTemplateStore(() => list, (next) => (list = next), async () => {});
		const added = await store.add(NAPIER);
		expect(store.search("ネイピア", "custom").map((each) => each.id)).toEqual([added.id]);
		const copy = await store.duplicate(added, "（コピー）");
		expect(copy.title).toBe("ネイピア数の収束（コピー）");
		await store.update(copy.id, COMPOUND);
		await store.remove(added.id);
		expect(store.search("", "custom").map((each) => each.title)).toEqual(["分割複利と連続複利"]);
	});
});

it("the documentation's examples have no problem", () => {
	let found = 0;
	for (const file of ["README.md", "README.en.md", "docs/user-manual.md", "docs/samples/simulation.md"]) {
		for (const match of readFileSync(file, "utf8").matchAll(/^```simulation\n([\s\S]*?)^```$/gm)) {
			const config = parseSimulation(match[1]);
			expect([...config.problems, ...config.unknown], file).toEqual([]);
			expect(new SimulationModel(config).results()[0].result?.issue, file).toBeNull();
			found += 1;
		}
	}
	expect(found).toBe(10);
});
