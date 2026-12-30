// Names of presets, and what the result means.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../src/i18n";
import { parseSimulation, type SimLevel } from "../../src/simulation/config";
import { SimulationModel } from "../../src/simulation/model";
import { presetsText, readPresets } from "../../src/simulation/preset-text";
import { readRaw, updateYaml, withDefaults } from "../../src/simulation/yaml";

vi.mock("../../src/ui/calc-panel", () => ({ issueText: (issue: { code: string }) => issue.code }));
import { diagnose } from "../../src/ui/sim-text";

beforeAll(() => setLanguage("ja"));

const model = (yaml: string) => new SimulationModel(parseSimulation(yaml));
const clean = { errors: [], warnings: [] };

describe("named presets", () => {
	const yaml = (presets: string, more = "") => `formula: E\nvariables:\n  E: {min: 10, max: 250, default: 206, presets: ${presets}${more}}`;

	it("are as before without names", () => {
		const [variable] = parseSimulation(yaml("[70, 206]")).variables;
		expect(variable).toMatchObject({ presets: [70, 206], presetLabels: ["", ""] });
		expect(model(yaml("[70, 206]")).presetLabel("E")).toBe("");
	});

	it("mix with plain numbers, and name the current value", () => {
		const source = yaml("[{value: 70, label: アルミ}, 100, {value: 200+6, label: 鋼}, {value: 206, label: 別の鋼}, {value: 210}]");
		expect(diagnose(source)).toEqual(clean);
		const running = model(source);
		expect(running.config.variables[0]).toMatchObject({ presets: [70, 100, 206, 206, 210], presetLabels: ["アルミ", "", "鋼", "別の鋼", ""] });
		expect(running.presetLabel("E")).toBe("鋼");
		running.set("E", 100);
		expect(running.presetLabel("E")).toBe("");
		running.set("E", 70);
		expect(running.presetLabel("E")).toBe("アルミ");
	});

	it("keep their names when one is out of range or wrong, also with presetOnly", () => {
		const source = yaml("[{value: 5, label: 範囲外}, {label: 値なし}, {value: 70, label: アルミ, note: x}, {value: 206, label: 鋼}]", ", presetOnly: true");
		const running = model(source);
		expect(running.config.variables[0]).toMatchObject({ presets: [70, 206], presetLabels: ["アルミ", "鋼"], presetOnly: true });
		expect(diagnose(source).errors).toHaveLength(1);
		expect(diagnose(source).warnings).toEqual([expect.stringContaining("プリセット 5 は範囲外"), expect.stringContaining("variables.E.presets.2.note")]);
		running.set("E", 100);
		expect(running.presetLabel("E")).toBe("アルミ");
	});

	it.each([
		["1, 2、5 10", [1, 2, 5, 10], "1, 2, 5, 10"],
		["70=アルミ, 100, 206＝鋼 S45C", [{ value: 70, label: "アルミ" }, 100, { value: 206, label: "鋼 S45C" }], "70=アルミ, 100, 206=鋼 S45C"],
		['70="A, B=C", 2*pi=一周', [{ value: 70, label: "A, B=C" }, { value: "2*pi", label: "一周" }], '70="A, B=C", 2*pi=一周'],
		["70 = アルミ , 80=", [{ value: 70, label: "アルミ" }, 80], "70=アルミ, 80"],
		["", [], ""],
	])("are one line in the form: %s", (typed, presets, text) => {
		expect(readPresets(typed)).toEqual({ presets, ok: true });
		expect(presetsText(presets)).toBe(text);
		expect(readPresets(text).presets).toEqual(presets);
	});

	it("say when a value isn't one", () => {
		expect(readPresets("70=アルミ, 鋼").ok).toBe(false);
		expect(readPresets("鋼=206").ok).toBe(false);
	});
});

describe("what the result means", () => {
	const BASE = "formula: x\nvariables:\n  x: {min: -10, max: 100, default: 1}\n  allow: {min: 0, max: 100, default: 20}\n";
	const LEVELS = `levels:\n  - {label: 目標範囲内, max: allow*0.5, color: "#16A34A"}\n  - {label: 許容範囲内, max: allow, color: "#D97706"}\n  - {label: 許容値超過, color: "#DC2626"}`;
	const name = (level: SimLevel | "unknown" | null | undefined) => (typeof level === "object" ? (level?.label ?? null) : level);
	const at = (running: SimulationModel, x: number) => {
		running.set("x", x);
		return name(running.results()[0].level);
	};

	it("is nothing when not written", () => {
		expect(parseSimulation(BASE).levels).toEqual([]);
		expect(model(BASE).results()[0].level).toBeNull();
	});

	it("is the first level that fits, with the thresholds included, and follows the variables", () => {
		expect(diagnose(BASE + LEVELS)).toEqual(clean);
		const running = model(BASE + LEVELS);
		expect([-5, 10, 10.001, 20, 20.001].map((x) => at(running, x))).toEqual(["目標範囲内", "目標範囲内", "許容範囲内", "許容範囲内", "許容値超過"]);
		running.set("allow", 50);
		expect(at(running, 20.001)).toBe("目標範囲内");
		expect(running.results()[0].level).toMatchObject({ color: "#16A34A" });
	});

	it("takes lower thresholds, both together, and may leave a gap", () => {
		const running = model(`${BASE}levels: [{label: 中央, min: 3, max: 5}, {label: 大, min: 10}]`);
		expect([2, 3, 5, 6, 10].map((x) => at(running, x))).toEqual([null, "中央", "中央", null, "大"]);
		// Rounding doesn't decide.
		expect(at(model(`${BASE.replace("formula: x", "formula: x*3")}levels: [{label: 以下, max: 0.3}]`), 0.1)).toBe("以下");
	});

	it("reuses limits and the reference by name", () => {
		const source = `${BASE}reference: {value: 5, label: 目標}\nlimits: [{label: 許容値, value: allow/2, fill: below}]\nlevels: [{label: a, max: 目標}, {label: b, max: 許容値}, {label: c}]`;
		expect(diagnose(source)).toEqual(clean);
		const running = model(source);
		expect([5, 6, 10, 11].map((x) => at(running, x))).toEqual(["a", "b", "b", "c"]);
		// A variable of that name comes first.
		expect(at(model(`${BASE}limits: [{label: allow, value: 1}]\nlevels: [{label: 内, max: allow}]`), 15)).toBe("内");
	});

	it("never names a level after a threshold that can't be calculated", () => {
		const running = model(`${BASE}levels: [{label: a, max: 0}, {label: b, max: 1/(allow-20)}, {label: c}]`);
		expect(at(running, -1)).toBe("a");
		expect(at(running, 5)).toBe("unknown");
		running.set("allow", 21);
		expect(at(running, 5)).toBe("c");
		expect(diagnose(`${BASE}levels: [{label: b, max: 1/(allow-20)}]`).warnings).toEqual(["初期値のとき、しきい値（levels）を計算できないため、計算結果を判定できません。"]);
	});

	it("explains mistakes, and the simulation goes on", () => {
		const source = `${BASE}levels:\n  - {label: a, max: 許容}\n  - {label: b, color: "#12"}\n  - {label: c, min: k, when: 1}\n  - 5`;
		const { errors, warnings } = diagnose(source);
		expect(errors.map((error) => error.slice(0, 4))).toEqual(["6 行目", "7 行目", "7 行目", "8 行目", "9 行目"]);
		expect(errors[2]).toContain("levels の 2 番目に条件（max または min）がない");
		expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining("levels.2.when")]));
		expect(model(source).results()[0]).toMatchObject({ result: { value: 1 }, level: "unknown" });
		expect(diagnose(`${BASE}levels: 許容`).errors).toEqual([expect.stringContaining("levels は")]);
		expect(diagnose(`${BASE}levels: [${"{max: 1}, ".repeat(13)}]`).errors).toEqual([expect.stringContaining("計算結果の意味付けが多すぎます（最大 12）")]);
	});

	it.each([
		["a condition under another name", "[{label: 範囲内, value: allow}, {label: 超過}]"],
		["one written as a comparison", '[{label: 範囲内, condition: "<= allow"}, {label: 超過}]'],
		["the same in the only entry", "[{label: 範囲内, value: allow}]"],
		["the one for the rest first", "[{label: 超過}, {label: 範囲内, max: allow}]"],
	])("never takes a misread entry for one that fits: %s", (_name, levels) => {
		const source = `${BASE}levels: ${levels}`;
		expect(at(model(source), 50)).toBe("unknown");
		expect(diagnose(source).errors).toEqual([expect.stringContaining("levels の 1 番目に条件")]);
	});

	it("says which settings are ignored, with the line", () => {
		const { problems } = parseSimulation(`${BASE}judgement:\n  - {label: 範囲内, max: allow}\nfoo: 1`);
		expect(problems).toEqual([{ key: "sim.error.unknownSettings", params: { names: "judgement, foo" }, severity: "warning", line: 6 }]);
	});

	it("is judged for each formula, and not where there is no result", () => {
		const running = model(`formula: x\nseries: [1/x, 50]\nvariables: {x: {min: 0, max: 9, default: 0}}\nlevels: [{label: 小, max: 10}, {label: 大}]`);
		expect(running.results().map(({ level }) => name(level))).toEqual(["小", null, "大"]);
	});
});

describe("in and out of the form", () => {
	it("nothing is lost", () => {
		const yaml = `formula: x
variables:
  x:
    min: 0
    max: 10
    default: 4
    presets:
      - 1 # 最小
      - value: 4
        label: 標準
levels:
  - label: 良い # 目標
    max: 5
    color: "#16A34A"
  - label: 悪い`;
		const raw = readRaw(yaml) ?? {};
		expect(updateYaml(yaml, raw)).toBe(yaml);
		const levels = raw.levels as Record<string, unknown>[];
		expect(updateYaml(yaml, { ...raw, levels: [{ ...levels[0], max: 6 }, levels[1]] })).toBe(yaml.replace("max: 5", "max: 6"));
		expect(withDefaults(yaml, new Map([["x", 1]]))).toBe(yaml.replace("default: 4", "default: 1"));
		const variables = raw.variables as Record<string, Record<string, unknown>>;
		const presets = readPresets(`${presetsText(variables.x.presets as unknown[])}, 9=最大`).presets;
		const next = updateYaml(yaml, { ...raw, variables: { x: { ...variables.x, presets } } });
		expect(parseSimulation(next).variables[0]).toMatchObject({ presets: [1, 4, 9], presetLabels: ["", "標準", "最大"] });
	});
});
