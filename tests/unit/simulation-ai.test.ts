import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../src/i18n";
import { aiContext, aiFixContext, EXAMPLE_IDS, formulaSpec, yamlExamples, yamlSpec } from "../../src/simulation/ai-context";
import { parseSimulation } from "../../src/simulation/config";
import { FORMULA_FUNCTIONS, FORMULA_OPERATORS } from "../../src/simulation/expression";
import { SimulationModel } from "../../src/simulation/model";
import { pastedYaml } from "../../src/simulation/pasted";
import { SECTIONS, SPEC } from "../../src/simulation/spec";
import { builtinSimulations } from "../../src/simulation/templates";
import { readRaw, updateYaml } from "../../src/simulation/yaml";

vi.mock("../../src/ui/calc-panel", () => ({ issueText: (issue: { code: string }) => issue.code }));
import { diagnose } from "../../src/ui/sim-text";

beforeEach(() => setLanguage("ja"));
afterEach(() => setLanguage("en"));

const HOOKE = "title: フックの法則\nformula: F = k*x\nvariables:\n  k: {min: 1, max: 50, default: 12}\n  x: {min: 0, max: 30, default: 10}";
const fence = (yaml: string, info = "yaml") => `\`\`\`${info}\n${yaml}\n\`\`\``;

const REQUEST = "片持ち梁のたわみを確認したい。\n\n- 荷重: 0〜500 N\n- 材質: 鋼";

describe("the context for an AI", () => {
	it.each(["ja", "en"] as const)("ends with the request as it was written, and leaves nothing to fill in (%s)", (language) => {
		setLanguage(language);
		const fix = aiFixContext({ version: "1", request: `\n${REQUEST}\n\n`, source: HOOKE, errors: [], warnings: [] });
		for (const [text, number] of [[aiContext({ version: "1", request: `\n${REQUEST}\n\n` }), 7], [fix, 9]] as const) {
			expect(text.slice(text.lastIndexOf("\n## ")).split("\n").slice(3).join("\n")).toBe(`${REQUEST}\n`);
			expect(text).toMatch(new RegExp(`\\n## ${number}\\. .*\\n\\n片持ち梁`));
			expect(text).not.toMatch(/書いてください|Write (?:the simulation|what)/);
		}
	});

	it("has the seven parts in order, the version, and stands alone", () => {
		const text = aiContext({ version: "9.8.7", request: REQUEST });
		expect(text.match(/^## .*$/gm)).toEqual([
			"## 1. AI への指示",
			"## 2. プラグインの概要とバージョン",
			"## 3. YAML の仕様",
			"## 4. 数式・関数の仕様",
			"## 5. 正常な YAML の記述例",
			"## 6. 出力形式と制約事項",
			"## 7. ユーザーの要求(作りたい内容)",
		]);
		expect(text).toContain("MathLive Enhanced 9.8.7");
		expect(text).not.toMatch(/https?:|undefined|\[object|\{\{/);
		expect(text.length).toBeLessThan(16_000);
	});

	it("lists every setting and function the plugin reads", () => {
		const text = aiContext({ version: "1", request: REQUEST });
		for (const section of SECTIONS) {
			for (const key of Object.keys(SPEC[section])) {
				expect(text).toContain(`| \`${key}\` |`);
			}
		}
		for (const { usage } of [...FORMULA_FUNCTIONS, ...FORMULA_OPERATORS]) {
			expect(text).toContain(`\`${usage}\``);
		}
	});

	it.each(["ja", "en"] as const)("gives only examples without any problem (%s)", (language) => {
		setLanguage(language);
		const blocks = Array.from(aiContext({ version: "1", request: REQUEST }).matchAll(/```yaml\n([\s\S]*?)\n```/g), (match) => match[1]);
		expect(blocks).toHaveLength(EXAMPLE_IDS.length);
		for (const block of blocks) {
			expect(diagnose(block)).toEqual({ errors: [], warnings: [] });
		}
	});

	it("shows functions and operators only as the plugin can calculate them", () => {
		const variables = "variables: {x: 2, y: 1, a: 3, b: 5, c: 7, n: 4}";
		for (const { usage } of [...FORMULA_FUNCTIONS, ...FORMULA_OPERATORS]) {
			for (const formula of usage.split(/, (?=log)/)) {
				// Inverse sine and cosine are defined up to 1.
				const yaml = `formula: "${formula}"\n${/^a(?:sin|cos)\(/.test(formula) ? variables.replace("x: 2", "x: 0.5") : variables}`;
				expect(parseSimulation(yaml).problems, formula).toEqual([]);
				expect(new SimulationModel(parseSimulation(yaml)).results()[0].result?.issue ?? null, formula).toBeNull();
			}
		}
	});

	it("tells the defaults that are really used", () => {
		const config = parseSimulation(`${HOOKE}\nseries: [k]\nanimation: {}\nlimits: [{value: 5}]`);
		const actual: Record<string, Record<string, unknown>> = {
			"": { collapsed: config.collapsed },
			variables: { ...config.variables[0] },
			series: { ...config.items[1] },
			limits: { ...config.limits[0] },
			graph: { ...config.items[0], ...config.graph },
			display: { ...config.display },
			animation: { ...config.animation },
		};
		let compared = 0;
		for (const [section, values] of Object.entries(actual)) {
			for (const [key, value] of Object.entries(values)) {
				const fallback = SPEC[section as keyof typeof SPEC][key]?.fallback;
				if ((typeof fallback === "number" || typeof fallback === "boolean" || typeof fallback === "string") && fallback !== "min") {
					expect(value, `${section}.${key}`).toBe(fallback);
					compared += 1;
				}
			}
		}
		expect(compared).toBeGreaterThan(30);
	});

	it("accepts every listed word, and nothing else, for settings with a choice", () => {
		const place: Record<string, (key: string, value: string) => string> = {
			variables: (key, value) => `formula: x\nvariables: {x: {min: 1, max: 9, ${key}: ${value}}}`,
			series: (key, value) => `series: [{formula: x, ${key}: ${value}}]\nvariables: {x: {min: 1, max: 9}}`,
			limits: (key, value) => `formula: x\nlimits: [{value: 5, ${key}: ${value}}]\nvariables: {x: {min: 1, max: 9}}`,
			graph: (key, value) => `formula: x\nvariables: {x: {min: 1, max: 9}}\ngraph: {${key}: ${value}}`,
			display: (key, value) => `formula: x\nvariables: {x: {min: 1, max: 9}}\ndisplay: {${key}: ${value}}`,
		};
		for (const [section, write] of Object.entries(place)) {
			for (const [key, field] of Object.entries(SPEC[section as keyof typeof SPEC])) {
				if (typeof field.type !== "string") {
					for (const word of field.type) {
						expect(parseSimulation(write(key, word)).problems, `${section}.${key}`).toEqual([]);
					}
					expect(parseSimulation(write(key, "zzz")).problems, `${section}.${key}`).toHaveLength(1);
				}
			}
		}
	});

	it("explains the allowed values, presets only, separators and folding, and what doesn't exist", () => {
		const text = aiContext({ version: "1", request: REQUEST });
		for (const part of ["### variables の presets: 名称を付けるプリセット", "{value: 206, label: 鋼}", "### levels: 計算結果の判定(判定名と色分け)", "判定・合否・OK/NG・色分けの要求には、最上位の `levels` を使う", "`value`・`condition`・`when`・`name` などの項目", "max: 許容応力", "min: 1.5, color", "塗りつぶしの透明度の指定", "`levelFill: true` を書くと、グラフの背景も同じ条件と色で塗り分ける", "  levelFill: true\n", "- {label: 適正, min: 9.8, max: 10.2", "### limits: 許容値・規格値", "| `fill` | `none` / `below` / `above` | `none` |", "value: 9.8, fill: above", "value: delta_allow*0.5", "value: 0.5, fill: below}", "presetOnly: true", "thousandsSeparator: true", "formulaCollapsed: false", "value: sigma_y/S"]) {
			expect(text).toContain(part);
		}
	});

	it("is the same text as the specification in docs/", async () => {
		// After a change to the settings: npx vitest run -u
		const doc = `<!-- このファイルは src/simulation/spec.ts などから自動生成しています。直接編集せず、\`npx vitest run -u\` で更新してください。 -->

# シミュレーションの YAML 仕様

\`simulation\` コードブロックに書く YAML の仕様です。プラグインの検証処理と「AI用コンテキスト」も、同じ定義を使っています。操作方法は [ユーザーマニュアル](user-manual.md#6-シミュレーション) を参照してください。

## YAML の仕様

${yamlSpec()}

## 数式・関数の仕様

${formulaSpec()}

## 記述例

${yamlExamples()}
`;
		await expect(doc).toMatchFileSnapshot("../../docs/simulation-yaml.md");
	});
});

describe("the context for a fix", () => {
	it("adds the YAML as it is, what is wrong with it, and nothing else", () => {
		const source = "# メモ\nformula: k*z\nvariables:\n  k: {min: 5, max: 1}\ngraph:\n  color3d: true";
		const text = aiFixContext({ version: "1", request: REQUEST, source, ...diagnose(source) });
		expect(text).toContain(`## 7. 現在の YAML\n\n\`\`\`yaml\n${source}\n\`\`\``);
		const problems = text.slice(text.indexOf("## 8."), text.indexOf("## 9."));
		expect(problems).toContain("4 行目: 変数「k」の範囲が正しくありません");
		expect(problems).toContain("2 行目: 数式で使われている変数が定義されていません: z");
		expect(problems.slice(problems.indexOf("警告:"))).toContain("graph.color3d");
		expect(text).toMatch(/## 9\. ユーザーの要求\(修正したい内容\)/);
	});

	it("works without errors, and with YAML that can't be read", () => {
		const fine = aiFixContext({ version: "1", request: REQUEST, source: HOOKE, ...diagnose(HOOKE) });
		expect(fine).toContain("エラー:\n\n- なし\n\n警告:\n\n- なし");
		const broken = "formula: [x";
		expect(diagnose(broken).errors.length).toBeGreaterThan(0);
		expect(diagnose("").errors.length).toBeGreaterThan(0);
		expect(aiFixContext({ version: "1", request: REQUEST, source: "description: |\n  ```\n  x\n  ```", errors: [], warnings: [] })).toContain("````yaml\ndescription: |");
	});

	it("warns when the starting values can't be calculated", () => {
		expect(diagnose("title: 逆数\nformula: 1/x\nvariables:\n  x: {min: 0, max: 5, default: 0}").warnings).toEqual(["初期値のとき「逆数」を計算できません。divByZero"]);
	});
});

describe("YAML pasted from an AI's answer", () => {
	it.each([
		["alone", HOOKE],
		["in a code block", fence(HOOKE)],
		["in a block without a language", fence(HOOKE, "")],
		["in a simulation block", fence(HOOKE, "simulation")],
		["with ~~~", `~~~yaml\n${HOOKE}\n~~~`],
		["with text around it", `こちらです。\n\n${fence(HOOKE)}\n\n- 補足: k はばね定数です。`],
		["with Windows line ends", fence(HOOKE).replace(/\n/g, "\r\n")],
		["with non-breaking spaces", HOOKE.replace(/^ {2}/gm, "\u00a0\u00a0")],
		["with the block's caption", `yaml\n${HOOKE}`],
		["without the closing fence", `\`\`\`yaml\n${HOOKE}`],
		["in a list", `1. 手順\n\n${fence(HOOKE).replace(/^/gm, "   ")}`],
		["after a part of it", `${fence("variables:\n  k: 1")}\n\n全文:\n\n${fence(HOOKE)}`],
		["beside other code", `${fence("npm install", "bash")}\n${fence(HOOKE)}`],
	])("is found %s", (_name, text) => {
		expect(pastedYaml(text)).toMatchObject({ yaml: HOOKE });
	});

	it("is refused when there is none, or more than one", () => {
		expect(pastedYaml("")).toEqual({ problem: "none" });
		expect(pastedYaml("申し訳ありませんが、できません。")).toEqual({ problem: "none" });
		expect(pastedYaml(fence("a: 1"))).toEqual({ problem: "none" });
		expect(pastedYaml(`${fence(HOOKE)}\n${fence(HOOKE.replace("12", "13"))}`)).toEqual({ problem: "several" });
		// The copied context itself, before asking an AI.
		expect(pastedYaml(aiContext({ version: "1", request: REQUEST }))).toEqual({ problem: "several" });
	});

	it("keeps broken YAML, so what is wrong can be shown", () => {
		const pasted = pastedYaml(fence("formula: k*x\nvariables:\n\tk: 1"));
		expect("yaml" in pasted && diagnose(pasted.yaml).errors[0]).toMatch(/^3 行目: 字下げにタブは使えません/);
	});

	it.each(["napier", "hooke", "cantilever", "spring", "bolt", "trig"])("goes in and through the form unchanged: %s", (id) => {
		const source = builtinSimulations("ja").find((each) => each.id === id)?.source ?? "";
		const pasted = pastedYaml(`どうぞ。\n\n${fence(source)}`);
		expect(pasted).toEqual({ yaml: source, fenced: true });
		expect(diagnose(source)).toEqual({ errors: [], warnings: [] });
		expect(updateYaml(source, readRaw(source) ?? {})).toBe(source);
	});
});
