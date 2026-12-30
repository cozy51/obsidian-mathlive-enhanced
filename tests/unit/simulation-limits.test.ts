// Allowed values, variables that take only their presets, separated thousands and folded formulas.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { formatNumber } from "../../src/calc/format";
import { setLanguage } from "../../src/i18n";
import { parseSimulation } from "../../src/simulation/config";
import { SimulationModel } from "../../src/simulation/model";
import { allowedRange, tickText } from "../../src/simulation/plot";
import { readRaw, updateYaml, withDefaults } from "../../src/simulation/yaml";

vi.mock("../../src/ui/calc-panel", () => ({ issueText: (issue: { code: string }) => issue.code }));
import { diagnose, limitWarnings } from "../../src/ui/sim-text";

beforeAll(() => setLanguage("ja"));

const BASE = "formula: k*x\nvariables:\n  k: {min: 1, max: 50, default: 10}\n  x: {min: 0, max: 20, default: 5}\ngraph: {x: x}\n";
const errors = (yaml: string) => diagnose(yaml).errors;

describe("allowed values", () => {
	it("are read with their defaults, and are none when not written", () => {
		expect(parseSimulation(BASE).limits).toEqual([]);
		const config = parseSimulation(`${BASE}limits:\n  - label: 許容上限\n    value: 150\n    color: "#DC2626"\n    lineStyle: dotted\n    lineWidth: 3\n  - value: 100`);
		expect(config.problems).toEqual([]);
		expect(config.unknown).toEqual([]);
		expect(config.limits).toMatchObject([
			{ label: "許容上限", source: "150", color: "#DC2626", lineStyle: "dotted", lineWidth: 3 },
			{ label: "", source: "100", color: "var(--mle-sim-limit)", lineStyle: "dashed", lineWidth: 2, fill: "none" },
		]);
	});

	it("follow the variables they use", () => {
		const model = new SimulationModel(parseSimulation(`${BASE}limits: [{value: 150}, {value: 20*k}]`));
		expect(model.limitValues().map((each) => each?.value)).toEqual([150, 200]);
		expect(model.limitsMove).toBe(false);
		model.set("k", 3);
		expect(model.limitValues().map((each) => each?.value)).toEqual([150, 60]);
		expect(new SimulationModel(parseSimulation(`${BASE}limits: [{value: 2*x}]`)).limitsMove).toBe(true);
	});

	it("change nothing about the reference and the results", () => {
		const text = `${BASE}reference: {value: 100}\n`;
		const plain = new SimulationModel(parseSimulation(text)).results()[0];
		const limited = new SimulationModel(parseSimulation(`${text}limits: [{value: k}]`)).results()[0];
		expect({ ...limited, item: null }).toEqual({ ...plain, item: null });
	});

	it("say what is wrong with them, and the rest still works", () => {
		const list = `${BASE}limits:\n  - value: k*z\n  - label: 空\n  - value: "2*("\n  - value: 70`;
		expect(errors(list)).toEqual([
			"7 行目: 数式で使われている変数が定義されていません: z",
			expect.stringMatching(/^8 行目: limits の 2 番目に値/),
			expect.stringMatching(/^9 行目: limits\.2\.value の数式を計算できません/),
		]);
		const model = new SimulationModel(parseSimulation(list));
		expect(model.limitValues().map((each) => each?.value ?? null)).toEqual([null, null, null, 70]);
		expect(model.results()[0].result?.value).toBe(50);
		expect(errors(`${BASE}limits: 150`)).toEqual([expect.stringContaining("limits は「- value: 150」の形")]);
		expect(errors(`${BASE}limits: [${"{value: 1}, ".repeat(13)}]`)).toEqual([expect.stringContaining("許容値・規格値が多すぎます（最大 12）")]);
		expect(diagnose(`${BASE}limits: [{value: 1, judge: true}]`).warnings).toEqual([expect.stringContaining("limits.0.judge")]);
	});

	it("warn when a line can't be drawn", () => {
		expect(diagnose(`${BASE}limits: [{label: 上限, value: 1/(k-10)}]`).warnings).toEqual(["「上限」の線を表示できません。divByZero"]);
		const model = new SimulationModel(parseSimulation(`${BASE.replace("{x: x}", "{x: x, yScale: logarithmic}")}limits: [{value: k-10}, {value: 5}]`));
		expect(limitWarnings(model)).toEqual(["「規格値1」の線を表示できません。対数軸では 0 以下の値を表示できません。"]);
		model.set("k", 11);
		expect(limitWarnings(model)).toEqual([]);
	});
});

describe("the allowed range", () => {
	const below = (value: number) => ({ fill: "below", value }) as const;
	const above = (value: number) => ({ fill: "above", value }) as const;
	const none = (value: number) => ({ fill: "none", value }) as const;

	it.each([
		["nothing", [], null],
		["only lines", [none(3), none(Number.NaN)], null],
		["an upper limit", [below(0.5)], { low: -Infinity, high: 0.5 }],
		["a lower limit", [above(1.5)], { low: 1.5, high: Infinity }],
		["both", [below(10.2), above(9.8)], { low: 9.8, high: 10.2 }],
		["several of each", [below(9), below(7), above(-2), above(1), below(8)], { low: 1, high: 7 }],
		["a target beside it", [below(4), none(2)], { low: -Infinity, high: 4 }],
		["a target that can't be calculated", [below(4), none(Number.NaN)], { low: -Infinity, high: 4 }],
		["limits the wrong way round", [below(1), above(2)], "empty"],
		["equal limits", [below(2), above(2)], { low: 2, high: 2 }],
		["limits equal but for rounding", [below(0.3), above(0.1 + 0.2)], { low: 0.3, high: 0.3 }],
		["a limit that can't be calculated", [below(1), above(Number.NaN)], "unknown"],
	] as const)("of %s", (_name, limits, range) => {
		expect(allowedRange(limits)).toEqual(range);
	});

	it("follows the variables, and says why there is none", () => {
		const model = new SimulationModel(parseSimulation(`${BASE}limits: [{value: 20*k, fill: below}, {value: 100, fill: above}, {value: 1/(k-10), fill: none}]`));
		expect(model.allowedRange()).toEqual({ low: 100, high: 200 });
		model.set("k", 7);
		expect(model.allowedRange()).toEqual({ low: 100, high: 140 });
		expect(limitWarnings(model)).toEqual([]);
		model.set("k", 3);
		expect(limitWarnings(model)).toEqual(["下限が上限より大きいため、許容範囲がありません。"]);
		const broken = `${BASE}limits: [{label: 上限, value: 1/(k-10), fill: below}, {value: 1, fill: above}]`;
		expect(diagnose(broken).warnings).toEqual(["「上限」の線を表示できません。divByZero", "計算できない許容値があるため、許容範囲を塗りつぶしていません。"]);
		// A formula that can't be read at all is no reason to show the other side alone.
		expect(new SimulationModel(parseSimulation(`${BASE}limits: [{value: k*z, fill: below}, {value: 1, fill: above}]`)).allowedRange()).toBe("unknown");
	});

	it("takes only the three words", () => {
		expect(errors(`${BASE}limits: [{value: 1, fill: between}]`)).toEqual([expect.stringMatching(/limits\.0\.fill の値「between」は使えません。使える値: none.*below.*above/)]);
		expect(diagnose(`${BASE}limits: [{value: 1, fill: below, fillColor: red}]`).warnings).toEqual([expect.stringContaining("limits.0.fillColor")]);
	});
});

describe("a variable with only its presets", () => {
	const D = (more: string) => `formula: d\nvariables:\n  d: {min: 4, max: 12, default: 6, step: 1, presets: [8, 4, 5, 6, 12, 10], ${more}}`;

	it("is as before without the setting", () => {
		const model = new SimulationModel(parseSimulation(D("unit: mm")));
		expect(parseSimulation(D("unit: mm")).variables[0].presetOnly).toBe(false);
		expect(model.set("d", 7)).toBe(7);
		expect(model.choiceCount("d")).toBeNull();
	});

	it("takes no other value, wherever it comes from", () => {
		const model = new SimulationModel(parseSimulation(D("presetOnly: true")));
		const choices = [4, 5, 6, 8, 10, 12];
		expect(model.set("d", 7.1)).toBe(8);
		expect(model.set("d", 100)).toBe(12);
		expect(model.set("d", -3)).toBe(4);
		// Each place of the slider is a preset, in rising order.
		choices.forEach((value, index) => {
			expect(model.valueAt("d", index / 5)).toBe(value);
			expect(model.position("d", value)).toBeCloseTo(index / 5, 12);
		});
		// The animation reaches each, for equally long.
		const seen = Array.from({ length: 600 }, (_each, index) => model.valueAt("d", index / 600, false));
		expect(choices.map((value) => seen.filter((each) => each === value).length)).toEqual([100, 100, 100, 100, 100, 100]);
	});

	it.each([1, 2, 7, 24])("steps through %i presets without a gap", (count) => {
		const presets = Array.from({ length: count }, (_each, index) => 1 + index * 1.7);
		const model = new SimulationModel(parseSimulation(`formula: d\nvariables:\n  d: {min: 0, max: 100, presets: [${presets.join(", ")}], presetOnly: true}`));
		presets.forEach((value, index) => expect(model.valueAt("d", index / Math.max(1, count - 1))).toBe(value));
		expect(model.position("d", presets[count - 1])).toBe(count > 1 ? 1 : 0);
	});

	it("moves a starting value that is no preset, and says so", () => {
		const yaml = D("presetOnly: true").replace("default: 6", "default: 7.5");
		expect(parseSimulation(yaml).variables[0].default).toBe(8);
		expect(diagnose(yaml)).toEqual({ errors: [], warnings: ["3 行目: 変数「d」の初期値 7.5 はプリセットにないため、最も近い 8 にしました。"] });
		expect(diagnose(yaml.replace("default: 7.5, ", "")).warnings).toEqual([]);
	});

	it.each(["", "presets: [], ", "presets: [99], "])("needs presets (%s)", (presets) => {
		const yaml = `formula: d\nvariables:\n  d: {min: 4, max: 12, default: 7, ${presets}presetOnly: true}`;
		expect(errors(yaml)).toEqual(["3 行目: 変数「d」の presetOnly には、範囲内のプリセット（presets）が 1 つ以上必要です。"]);
		expect(new SimulationModel(parseSimulation(yaml)).set("d", 9)).toBe(9);
	});
});

describe("separated thousands", () => {
	const decimals = (digits: number) => ({ mode: "decimals", digits, thousands: true }) as const;
	const significant = (digits: number) => ({ mode: "significant", digits, thousands: true }) as const;

	it.each([
		[14207, significant(4), "14,207"],
		[1234567.89, decimals(2), "1,234,567.89"],
		[1234567.89, significant(9), "1,234,567.89"],
		[1234567.89, significant(4), "1,234,568"],
		[-14207.5, decimals(1), "-14,207.5"],
		[999, significant(4), "999"],
		[999.9996, decimals(3), "1,000.000"],
		[0.1234567, decimals(6), "0.123457"],
		[1e13, significant(4), "1×10^13"],
		[0, decimals(2), "0.00"],
	])("%d is %o", (value, format, text) => {
		expect(formatNumber(value, format).text).toBe(text);
	});

	it("change neither numbers without them nor the calculation", () => {
		expect(formatNumber(14207, { mode: "significant", digits: 4 })).toEqual({ text: "14207", latex: "14207" });
		expect(formatNumber(1234567.89, { mode: "significant", digits: 4 }).text).toBe("1.235×10^6");
		expect(formatNumber(14207, significant(4)).latex).toBe("14{,}207");
		expect(tickText(5000)).toBe("5000");
		expect(tickText(5000, true)).toBe("5,000");
		const text = `${BASE}display: {precision: 2, thousandsSeparator: true}`;
		const model = new SimulationModel(parseSimulation(text));
		expect(model.numberFormat({ mode: "significant", digits: 4 })).toEqual({ mode: "decimals", digits: 2, thousands: true });
		expect(model.results()[0].result).toEqual(new SimulationModel(parseSimulation(BASE)).results()[0].result);
	});
});

describe("in and out of the form", () => {
	it("nothing of the new settings is lost", () => {
		const yaml = `${BASE.replace("default: 5}", "default: 5, presets: [0, 5, 20], presetOnly: true}")}
limits:
  # 規格 A
  - label: 上限
    value: 20*k
    color: "#DC2626"
    lineStyle: dotted
    lineWidth: 3
    fill: below
  - value: 100
    fill: none

display:
  thousandsSeparator: true
  formulaCollapsed: true`;
		const raw = readRaw(yaml) ?? {};
		expect(updateYaml(yaml, raw)).toBe(yaml);
		const limits = raw.limits as Record<string, unknown>[];
		expect(updateYaml(yaml, { ...raw, limits: [{ ...limits[0], value: 180 }, limits[1]] })).toBe(yaml.replace("20*k", "180"));
		expect(withDefaults(yaml, new Map([["x", 20]]))).toBe(yaml.replace("default: 5,", "default: 20,"));
		expect(parseSimulation(yaml).display).toMatchObject({ thousandsSeparator: true, formulaCollapsed: true });
	});
});
