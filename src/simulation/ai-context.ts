// The text a user hands to any AI so that it can write or change a simulation's YAML. It stands
// alone: the AI needs no web access and no knowledge of this plugin. Settings, limits, functions and
// examples come from what the plugin itself uses (spec.ts, expression.ts, templates.ts), and
// docs/simulation-yaml.md is the same text (tests/unit/simulation-ai.test.ts). Nothing is sent
// anywhere: the text only goes to the clipboard. No Obsidian imports.

import { FORMULA_FUNCTIONS, FORMULA_OPERATORS, MAX_FORMULA_LENGTH, type Usage } from "./expression";
import { aboutText, type Bilingual, type Field, say, type Section, SECTIONS, SPEC } from "./spec";
import { builtinSimulations } from "./templates";

// Between them: a reference, a logarithmic scale and presets; units; several formulas; allowed values,
// presets only, separated thousands and folded formulas.
export const EXAMPLE_IDS = ["napier", "hooke", "compound", "rod"] as const;

const TYPES: Record<Exclude<Field["type"], readonly string[]>, Bilingual> = {
	text: ["文字", "text"],
	number: ["数値", "number"],
	integer: ["整数", "whole number"],
	boolean: ["true / false", "true / false"],
	formula: ["数式", "formula"],
	variable: ["変数名", "variable name"],
	numbers: ["数値の一覧", "list of numbers"],
	color: ["色", "colour"],
	map: ["設定のまとまり", "map"],
	list: ["一覧", "list"],
};

const HEADINGS: Record<Section, Bilingual> = {
	"": ["最上位の項目", "Top level"],
	variables: ["variables: 変数ごとの設定", "variables: settings of each variable"],
	series: ["series: 比較する数式ごとの設定", "series: settings of each formula compared"],
	reference: ["reference: 基準値", "reference: the value to compare with"],
	limits: ["limits: 許容値・規格値(グラフの水平線)", "limits: allowed values (horizontal lines in the graph)"],
	graph: ["graph: グラフ", "graph"],
	display: ["display: 表示項目と表示精度", "display: what to show, and precision"],
	animation: ["animation: アニメーション", "animation"],
};

const bullets = (lines: Bilingual[]) => lines.map((line) => `- ${say(line)}`).join("\n");

function typeText({ type, range }: Field): string {
	const text = typeof type === "string" ? say(TYPES[type]) : type.map((word) => `\`${word}\``).join(" / ");
	return range ? `${text} (${range[0]}〜${range[1]})` : text;
}

function fallbackText({ fallback, required }: Field): string {
	if (required) {
		return say(["**必須**", "**required**"]);
	}
	return fallback === undefined ? say(["なし", "none"]) : typeof fallback === "object" ? say(fallback) : `\`${fallback}\``;
}

function settingsTable(section: Section): string {
	const rows = Object.entries(SPEC[section]).map(([key, field]) => `| \`${key}\` | ${typeText(field)} | ${fallbackText(field)} | ${aboutText(field)} |`);
	return `${say(["| 項目 | 型・使える値 | 省略時 | 内容 |", "| Setting | Type or values | If left out | Meaning |"])}\n| --- | --- | --- | --- |\n${rows.join("\n")}`;
}

function usageTable(usages: readonly Usage[]): string {
	return `${say(["| 書き方 | 内容 |", "| Written | Meaning |"])}\n| --- | --- |\n${usages.map(({ usage, about }) => `| \`${usage}\` | ${say(about)} |`).join("\n")}`;
}

// The settings. `level` is the Markdown level of its headings.
export function yamlSpec(level = 3): string {
	const notes = bullets([
		["字下げは半角スペース 2 つ。タブは使えない。", "Indent with two spaces, never tabs."],
		["数値の項目には `2*pi` のような定数の式も書ける。", "A number may also be a formula of constants, such as `2*pi`."],
		["`: ` や ` #` を含む値、`%` `|` `[` `{` `*` `&` `!` `@` `-` などの記号で始まる値は `\"…\"` で囲む(例: `unit: \"%\"`)。", "Quote values that contain `: ` or ` #`, or start with a sign such as `%` `|` `[` `{` `*` `&` `!` `@` `-` (for example `unit: \"%\"`)."],
		["変数名は英字かギリシャ文字で始め、文字・数字・`_` だけを使う(例: `k`, `omega_n`, `sigma`)。`pi` と関数名は使えない。日本語の名前は `label` に書く。", "A variable name starts with a Latin or Greek letter and holds only letters, digits and `_` (`k`, `omega_n`, `sigma`). `pi` and names of functions can't be used. Put readable names in `label`."],
		["`x0` と `x_0`、`omega` と `ω` は同じ変数になる。", "`x0` and `x_0`, and `omega` and `ω`, are the same variable."],
		["数式で使う変数はすべて `variables` に定義する。固定の値は、数式に直接書くか変数にする。", "Define every variable of the formulas in `variables`. Write fixed values into the formula, or make them variables."],
	]);
	const sections = SECTIONS.map((section) => `${"#".repeat(level)} ${say(HEADINGS[section])}\n\n${settingsTable(section)}`);
	return `${notes}\n\n${sections.join("\n\n")}`;
}

// What formulas may use.
export function formulaSpec(level = 3): string {
	const notes = bullets([
		["`y = a*x^2` のように左辺に名前を書ける。ただし、その名前をほかの数式から使うことはできない。", "A formula may name its result, as in `y = a*x^2`, but other formulas can't use that name."],
		["掛け算は `k*x` と書く。`kx` は「kx」という 1 つの変数になる。", "Write `k*x`: `kx` is one variable called kx."],
		["角度はラジアン。度の変数を使うときは `sin(theta*pi/180)` のように換算する。", "Angles are in radians. For a variable in degrees write `sin(theta*pi/180)`."],
		["単位は表示だけで、自動では換算しない。GPa と MPa、mm と m などの換算は数式の中に書く。", "Units are only shown, never converted. Put conversions such as GPa to MPa into the formula."],
		["条件は `if( , , )` で書く。`? :` は YAML の `: ` と紛らわしいので使わない。", "Write conditions with `if( , , )`, not `? :`, which YAML can misread."],
		["ゼロ除算・定義域外・桁あふれの点は計算できず、グラフの線が切れる。", "Division by zero, values outside a function's domain and overflow give no result, and a gap in the graph."],
		[`1 つの数式は ${MAX_FORMULA_LENGTH} 文字まで。`, `A formula has at most ${MAX_FORMULA_LENGTH} characters.`],
		["LaTeX(`'\\frac{a}{b}'`。必ず `'…'` で囲む)も読めるが、下の文字の書き方が確実。", "LaTeX is read too (`'\\frac{a}{b}'`, always in `'…'`), but the plain form below is safer."],
	]);
	const head = "#".repeat(level);
	return `${notes}\n\n${head} ${say(["演算子と定数", "Operators and constants"])}\n\n${usageTable(FORMULA_OPERATORS)}\n\n${head} ${say(["関数(これ以外は使えない)", "Functions (there are no others)"])}\n\n${usageTable(FORMULA_FUNCTIONS)}`;
}

export function yamlExamples(level = 3): string {
	const all = builtinSimulations();
	return EXAMPLE_IDS.map((id) => {
		const example = all.find((each) => each.id === id);
		return example ? `${"#".repeat(level)} ${example.title}\n\n${fenced(example.source)}` : "";
	}).join("\n\n");
}

// A fence longer than any in the text.
function fenced(source: string, info = "yaml"): string {
	const longest = Math.max(2, ...(source.match(/`+/g) ?? []).map((run) => run.length));
	const fence = "`".repeat(longest + 1);
	return `${fence}${info}\n${source.replace(/\n+$/, "")}\n${fence}`;
}

export interface AiContextOptions {
	version: string;
	// What the user wants, in their own words.
	request: string;
}

export interface AiFixOptions extends AiContextOptions {
	source: string;
	errors: string[];
	warnings: string[];
}

function instructions(fix: boolean): string {
	const task: Bilingual[] = fix
		? [
				["あなたの仕事は、「現在の YAML」をユーザーの要求に基づいて修正・改善すること。", "Your task is to change the current YAML below as the user asks."],
				["「検証結果」にエラーや警告があれば、あわせて直す。", "Also put right any errors and warnings listed below."],
				["要求と関係のない設定・コメント・並び順は変えない。変更した部分だけでなく YAML の全文を出力する。", "Leave settings, comments and order that the request doesn't concern as they are. Give the whole YAML, not only the changes."],
			]
		: [["あなたの仕事は、ユーザーの要求に基づいてシミュレーションの YAML を生成すること。", "Your task is to write the YAML of a simulation from the user's request."]];
	return bullets([
		...task,
		["この文書の仕様に厳密に従う。書かれていない項目・値・関数は存在しないものとして扱い、使わない。", "Follow this document strictly. Settings, values and functions it doesn't list do not exist: never use them."],
		["数式・変数・単位の整合性を確認する。必要な単位換算は数式に含める。", "Check that formulas, variables and units agree, and put unit conversions into the formulas."],
		["各変数に現実的な `min`・`max`・`default`・`step` を設定する。", "Give each variable a realistic `min`, `max`, `default` and `step`."],
		["変数の範囲全体で、ゼロ除算や定義域外の計算が起きないようにする。", "Avoid division by zero and values outside a function's domain over the whole range."],
		["変化が分かりやすい変数を横軸にし、軸の名前と単位を付ける。縦軸は 1 本なので、大きさや単位の違う量を 1 つのグラフに混ぜない。", "Put the most telling variable on the horizontal axis, with labels and units. There is one vertical axis: don't mix quantities of different size or unit."],
	]);
}

function output(): string {
	return bullets([
		["YAML の全文を、```yaml のコードブロック 1 つだけで出力する。そのまま YAML タブに貼り付けられる形にする。", "Give the whole YAML in exactly one ```yaml code block, ready to paste into the YAML tab."],
		["コードブロックの中に説明文や省略(`...`)を入れない。", "Put no explanations and no omissions (`...`) inside it."],
		["仮定した値や式の適用条件があれば、コードブロックの外に短く書く。", "Mention assumed values and the formula's conditions briefly, outside the code block."],
		["この仕様で実現できない要求は、存在しない項目で代用せず、できないことをコードブロックの外で伝える。", "If something can't be done within this specification, say so outside the code block instead of inventing settings."],
		["出力の前に確認する: 数式の変数がすべて定義されている / `min` < `max` / `default` と `presets` が範囲内 / `presetOnly: true` の変数に `presets` があり、`default` がその中の値 / `graph.x` と `animation.variable` が定義済みの変数 / 使う項目と関数がすべて仕様にある。", "Check before answering: every variable is defined; `min` < `max`; `default` and `presets` are within the range; a variable with `presetOnly: true` has `presets`, and its `default` is one of them; `graph.x` and `animation.variable` are defined variables; every setting and function is in the specification."],
	]);
}

function build(sections: [Bilingual, string][]): string {
	return `${sections.map(([title, body], index) => `## ${index + 1}. ${say(title)}\n\n${body}`).join("\n\n")}\n`;
}

const list = (texts: string[]) => (texts.length > 0 ? texts.map((text) => `- ${text}`).join("\n") : `- ${say(["なし", "none"])}`);

function context({ version, request }: AiContextOptions, fix: AiFixOptions | null): string {
	const about = say([
		`MathLive Enhanced ${version} は Obsidian のプラグイン。\`simulation\` コードブロックに書いた YAML から、変数をスライダー・数値入力・プリセットで動かし、計算結果とグラフの変化をその場で見るシミュレーションを作る。複数の数式の比較、基準値との差、アニメーション、許容値の水平線に対応する。許容値(\`limits\`)は線を引くだけで、OK / NG の判定や範囲の塗りつぶしはできない。計算は実数だけで、微分方程式の数値解法・行列・乱数・複数のグラフには対応しない。`,
		`MathLive Enhanced ${version} is an Obsidian plugin. From the YAML in a \`simulation\` code block it makes a simulation: variables move with sliders, number boxes and presets, and the result and a graph follow at once. It can compare several formulas, show the difference from a reference, animate a variable, and draw allowed values as horizontal lines. Allowed values (\`limits\`) are only lines: there is no pass/fail judgement and no shaded range. It works with real numbers only: no differential equation solving, matrices, random numbers or second graph.`,
	]);
	const given: [Bilingual, string][] = fix
		? [
				[["現在の YAML", "Current YAML"], fenced(fix.source)],
				[["検証結果", "Problems found"], `${say(["エラー:", "Errors:"])}\n\n${list(fix.errors)}\n\n${say(["警告:", "Warnings:"])}\n\n${list(fix.warnings)}`],
			]
		: [];
	return build([
		[["AI への指示", "Instructions for the AI"], instructions(fix !== null)],
		[["プラグインの概要とバージョン", "The plugin and its version"], about],
		[["YAML の仕様", "The YAML"], yamlSpec()],
		[["数式・関数の仕様", "Formulas and functions"], formulaSpec()],
		[["正常な YAML の記述例", "Working examples"], yamlExamples()],
		[["出力形式と制約事項", "Form of the answer"], output()],
		...given,
		[fix ? ["ユーザーの要求(修正したい内容)", "The user's request (what to change)"] : ["ユーザーの要求(作りたい内容)", "The user's request (what to make)"], request.trim()],
	]);
}

export function aiContext(options: AiContextOptions): string {
	return context(options, null);
}

export function aiFixContext(options: AiFixOptions): string {
	return context(options, options);
}
