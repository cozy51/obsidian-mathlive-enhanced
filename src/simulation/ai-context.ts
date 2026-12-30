// The text a user hands to any AI so that it can write or change a simulation's YAML. It stands
// alone: the AI needs no web access and no knowledge of this plugin. Settings, limits, functions and
// examples come from what the plugin itself uses (spec.ts, expression.ts, templates.ts), and
// docs/simulation-yaml.md is the same text (tests/unit/simulation-ai.test.ts). Nothing is sent
// anywhere: the text only goes to the clipboard. No Obsidian imports.

import { FORMULA_FUNCTIONS, FORMULA_OPERATORS, MAX_FORMULA_LENGTH, type Usage } from "./expression";
import { aboutText, type Bilingual, type Field, say, type Section, SECTIONS, SPEC } from "./spec";
import { builtinSimulations } from "./templates";

// Between them: a reference, a logarithmic scale and presets; several formulas; named presets with the
// meaning of the result; allowed values, presets only, separated thousands and folded formulas.
export const EXAMPLE_IDS = ["napier", "compound", "cantilever", "rod"] as const;

const TYPES: Record<Exclude<Field["type"], readonly string[]>, Bilingual> = {
	text: ["文字", "text"],
	number: ["数値", "number"],
	integer: ["整数", "whole number"],
	boolean: ["true / false", "true / false"],
	formula: ["数式", "formula"],
	variable: ["変数名", "variable name"],
	presets: ["数値、または {value, label} の一覧", "list of numbers or {value, label}"],
	threshold: ["数値・数式・limits や reference の label", "number, formula, or a label of limits or reference"],
	color: ["色", "colour"],
	map: ["設定のまとまり", "map"],
	list: ["一覧", "list"],
};

const HEADINGS: Record<Section, Bilingual> = {
	"": ["最上位の項目", "Top level"],
	variables: ["variables: 変数ごとの設定", "variables: settings of each variable"],
	presets: ["variables の presets: 名称を付けるプリセット", "presets of variables: naming a preset"],
	series: ["series: 比較する数式ごとの設定", "series: settings of each formula compared"],
	reference: ["reference: 基準値", "reference: the value to compare with"],
	limits: ["limits: 許容値・規格値(グラフの水平線と許容範囲)", "limits: allowed values (horizontal lines and the allowed range in the graph)"],
	levels: ["levels: 計算結果の判定(判定名と色分け)", "levels: judging the result (name and colour)"],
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

// How the sides of several limits work together.
function limitNotes(): string {
	return bullets([
		["上限規制: `- {label: 許容上限, value: 0.5, fill: below}` は 0.5 以下を塗る。", "Upper limit: `- {label: Upper, value: 0.5, fill: below}` shades 0.5 and below."],
		["下限規制: `- {label: 必要安全率, value: 1.5, fill: above}` は 1.5 以上を塗る。", "Lower limit: `- {label: Needed safety, value: 1.5, fill: above}` shades 1.5 and above."],
		["上下限規制: `- {label: 許容上限, value: 10.2, fill: below}` と `- {label: 許容下限, value: 9.8, fill: above}` を並べると、9.8〜10.2 だけを塗る。", "Both: `- {label: Upper, value: 10.2, fill: below}` and `- {label: Lower, value: 9.8, fill: above}` shade only 9.8 to 10.2."],
		["許容値と目標値の併用: `- {label: 許容たわみ量, value: delta_allow, fill: below}` と `- {label: 設計目標値, value: delta_allow*0.5, color: \"#16A34A\"}` では、目標値は線だけになる。", "Allowed value with a target: `- {label: Allowed, value: delta_allow, fill: below}` and `- {label: Target, value: delta_allow*0.5, color: \"#16A34A\"}`; the target is only a line."],
		["`below` が複数なら最も小さい値以下、`above` が複数なら最も大きい値以上になる。下限が上限より大きいとき、または計算できない条件があるときは塗らずに警告を出す。", "Of several `below` the smallest counts, of several `above` the largest. When the lower limit is above the upper one, or one can't be calculated, nothing is shaded and a warning is shown."],
		["`fill` を省略すると水平線だけになる。", "Without `fill` there is only the line."],
	]);
}

function presetNotes(): string {
	return bullets([
		["材質名や規格名を表示したいときに使う。例: `presets: [{value: 70, label: アルミ}, {value: 193, label: ステンレス}, {value: 206, label: 鋼}, 210]`。名称のない数値も混ぜられる。", "Use it to show names of materials or standards: `presets: [{value: 70, label: Aluminium}, {value: 193, label: Stainless}, {value: 206, label: Steel}, 210]`. Plain numbers can stand among them."],
	]);
}

function levelNotes(): string {
	return bullets([
		["判定・合否・OK/NG・色分けの要求には、最上位の `levels` を使う。結果の横の判定名、結果の文字の色、グラフの現在値マーカーと縦線の色がすべて連動する。`graph` に `levelFill: true` を書くと、グラフの背景も同じ条件と色で塗り分ける。同じ条件をほかの場所に書く必要はない。`limits` は線と塗りつぶしだけで、結果の色は変えない。`levels` がないと、許容値を超えても結果は通常の色(緑)のまま。", "For any request to judge the result (pass or fail, OK/NG, colours) use `levels` at the top level. The name beside the result, the colour of the result and that of the current point and its line in the graph all follow it. With `levelFill: true` in `graph` the background of the graph is shaded by the same conditions and colours. Never write the same conditions elsewhere. `limits` only draws lines and shading: without `levels` the result keeps its usual colour (green) even beyond them."],
		["条件は `max`(以下)と `min`(以上)だけで書く。`value`・`condition`・`when`・`name` などの項目や、`\"<= 5\"` のような比較の式は使えない。", "Conditions are written only with `max` (this or less) and `min` (this or more). There is no `value`, `condition`, `when` or `name`, and no comparison such as `\"<= 5\"`."],
		["上から順に調べ、最初に当てはまった項目を使う。`max` と `min` を両方書くと、両方を満たすとき。どちらもちょうどの値を含む。どちらも省略できるのは最後の項目だけで、「それ以外」を表す。", "The first entry that fits, from the top, is used. With both `max` and `min` both must hold. Both include the value itself. Only the last entry may leave out both; it is for everything else."],
		["小さいほどよい量: `- {label: 目標範囲内, max: delta_allow*0.5, color: \"#16A34A\"}`、`- {label: 許容範囲内, max: delta_allow, color: \"#D97706\"}`、`- {label: 許容値超過, color: \"#DC2626\"}` の順に並べる。", "The less the better: `- {label: On target, max: delta_allow*0.5, color: \"#16A34A\"}`, `- {label: Allowed, max: delta_allow, color: \"#D97706\"}`, `- {label: Too much, color: \"#DC2626\"}`, in this order."],
		["大きいほどよい量(安全率など): `- {label: 十分, min: 1.5, color: \"#16A34A\"}`、`- {label: 不足, color: \"#DC2626\"}`。", "The more the better (a safety factor): `- {label: Enough, min: 1.5, color: \"#16A34A\"}`, `- {label: Too little, color: \"#DC2626\"}`."],
		["範囲内だけがよい量: `- {label: 適正, min: 9.8, max: 10.2, color: \"#16A34A\"}`、`- {label: 範囲外, color: \"#DC2626\"}`。", "Only a range is good: `- {label: Fine, min: 9.8, max: 10.2, color: \"#16A34A\"}`, `- {label: Out of range, color: \"#DC2626\"}`."],
		["`levels` があるときの塗りつぶしは `levelFill: true` で行い、`limits` には `fill` を書かない(線だけにする)。`color` のない項目と、計算できない範囲は塗らない。", "With `levels`, shade by `levelFill: true` and leave `fill` out of `limits` (only lines). Entries without `color`, and ranges that can't be calculated, aren't shaded."],
		["`limits` や `reference` に同じ値があるときは、その `label` だけを書いて再利用できる(例: `max: 許容応力`。`許容応力*0.5` のような式の中では使えない)。線・塗りつぶしと判定の値がそろう。", "A value that is in `limits` or `reference` can be reused by its `label` alone (`max: Allowed stress`, never inside a formula), so that line, shading and meaning agree."],
		["すべての数式の結果に同じ条件を使う。意味や単位の違う数式が混ざるときは使わない。", "It applies to the results of all formulas alike: don't use it when they differ in meaning or unit."],
	]);
}

const NOTES: Partial<Record<Section, () => string>> = { presets: presetNotes, limits: limitNotes, levels: levelNotes };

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
	const sections = SECTIONS.map((section) => `${"#".repeat(level)} ${say(HEADINGS[section])}\n\n${settingsTable(section)}${NOTES[section] ? `\n\n${NOTES[section]()}` : ""}`);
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
		["出力の前に確認する: 数式の変数がすべて定義されている / `min` < `max` / `default` と `presets` が範囲内 / `presetOnly: true` の変数に `presets` があり、`default` がその中の値 / `graph.x` と `animation.variable` が定義済みの変数 / 判定や色分けの要求に `levels` で応え、最後以外の項目に `max` か `min` がある / 使う項目と関数がすべて仕様にある。", "Check before answering: every variable is defined; `min` < `max`; `default` and `presets` are within the range; a variable with `presetOnly: true` has `presets`, and its `default` is one of them; `graph.x` and `animation.variable` are defined variables; a request to judge or colour the result is met with `levels`, and all its entries but the last have `max` or `min`; every setting and function is in the specification."],
	]);
}

function build(sections: [Bilingual, string][]): string {
	return `${sections.map(([title, body], index) => `## ${index + 1}. ${say(title)}\n\n${body}`).join("\n\n")}\n`;
}

const list = (texts: string[]) => (texts.length > 0 ? texts.map((text) => `- ${text}`).join("\n") : `- ${say(["なし", "none"])}`);

function context({ version, request }: AiContextOptions, fix: AiFixOptions | null): string {
	const about = say([
		`MathLive Enhanced ${version} は Obsidian のプラグイン。\`simulation\` コードブロックに書いた YAML から、変数をスライダー・数値入力・プリセットで動かし、計算結果とグラフの変化をその場で見るシミュレーションを作る。複数の数式の比較、基準値との差、アニメーション、許容値の水平線と許容範囲の塗りつぶし、プリセットの名称、しきい値による計算結果の名称と色分け、判定範囲の塗り分けに対応する。曲線の交点の計算、しきい値以外の条件による判定、塗りつぶしの透明度の指定、曲線の間の塗りつぶしはできない。計算は実数だけで、微分方程式の数値解法・行列・乱数・複数のグラフには対応しない。`,
		`MathLive Enhanced ${version} is an Obsidian plugin. From the YAML in a \`simulation\` code block it makes a simulation: variables move with sliders, number boxes and presets, and the result and a graph follow at once. It can compare several formulas, show the difference from a reference, animate a variable, draw allowed values as horizontal lines, shade the allowed range, name presets, and name and colour the result by thresholds, and shade the graph by them. There is no calculation of intersections, no judgement by anything but thresholds, no setting for the opacity of the shading and no shading between curves. It works with real numbers only: no differential equation solving, matrices, random numbers or second graph.`,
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
