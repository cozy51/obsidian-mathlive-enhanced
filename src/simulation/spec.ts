// What the YAML of a simulation may hold: every setting with its type, default, limits and a short
// explanation. This table is the only list of settings. config.ts reads by it (a setting not listed
// here is reported as unknown), and the text for an AI (ai-context.ts) and docs/simulation-yaml.md
// are written from it, so none of them can fall behind the others. No Obsidian imports.

import { getLanguage, type MessageKey, t } from "../i18n";

export type ScaleType = "linear" | "logarithmic";
export type SeriesType = "line" | "scatter" | "bar" | "step";
export type LineStyle = "solid" | "dashed" | "dotted";
// The side of a limit that is allowed.
export type LimitFill = "none" | "below" | "above";
export type ControlType = "both" | "slider" | "input";

export const SCALE_TYPES: readonly ScaleType[] = ["linear", "logarithmic"];
export const SERIES_TYPES: readonly SeriesType[] = ["line", "scatter", "bar", "step"];
export const LINE_STYLES: readonly LineStyle[] = ["solid", "dashed", "dotted"];
export const LIMIT_FILLS: readonly LimitFill[] = ["none", "below", "above"];
export const CONTROL_TYPES: readonly ControlType[] = ["both", "slider", "input"];
export const PRECISION_MODES = ["decimals", "significant"] as const;

export const DISPLAY_KEYS = [
	"title",
	"description",
	"formula",
	"substitution",
	"controls",
	"presets",
	"result",
	"reference",
	"error",
	"relativeError",
	"achievementRate",
	"graph",
	"reset",
	"animation",
	"formulaCollapsed",
	"thousandsSeparator",
] as const;
export type DisplayKey = (typeof DISPLAY_KEYS)[number];

export const DISPLAY_DEFAULTS: Record<DisplayKey, boolean> = {
	title: true,
	description: true,
	formula: true,
	substitution: true,
	controls: true,
	presets: true,
	result: true,
	reference: true,
	error: false,
	relativeError: false,
	achievementRate: false,
	graph: true,
	reset: true,
	animation: true,
	formulaCollapsed: false,
	thousandsSeparator: false,
};

export const LIMITS = {
	variables: 30,
	series: 12,
	// Lines of allowed values ("limits").
	limits: 12,
	// Meanings of the result ("levels").
	levels: 12,
	points: 2000,
	bars: 60,
	presets: 24,
	source: 50_000,
	duration: [200, 600_000],
	speed: [0.05, 16],
	height: [120, 1200],
	lineWidth: [0.5, 8],
	digits: [0, 12],
	precision: [0, 15],
} as const;

export const DEFAULTS = { duration: 5000, speed: 1, height: 260, points: 300, lineWidth: 3, limitWidth: 2 } as const;

// ---------------------------------------------------------------- texts in both languages

export type Bilingual = readonly [ja: string, en: string];

export function say([ja, en]: Bilingual): string {
	return getLanguage() === "ja" ? ja : en;
}

// ---------------------------------------------------------------- the settings

export type FieldType = "text" | "number" | "integer" | "boolean" | "formula" | "variable" | "presets" | "threshold" | "color" | "map" | "list";

export interface Field {
	// One of the listed words, or a kind of value.
	type: FieldType | readonly string[];
	about: Bilingual | MessageKey;
	// What it is when left out. None: nothing, or worked out as `about` says.
	fallback?: string | number | boolean | Bilingual;
	range?: readonly [number, number];
	required?: boolean;
}

const AUTO: Bilingual = ["自動", "automatic"];

const LINE_FIELDS: Record<string, Field> = {
	type: { type: SERIES_TYPES, fallback: "line", about: [`グラフの種類。順に折れ線・散布図・棒・階段状。bar は最大 ${LIMITS.bars} 本`, `line, points, bars (at most ${LIMITS.bars}) or steps`] },
	color: { type: "color", fallback: AUTO, about: ["線の色。\"#009688\" のように必ず引用符で囲む", "colour, always quoted: \"#009688\""] },
	lineStyle: { type: LINE_STYLES, fallback: "solid", about: ["実線・破線・点線", "solid, dashed or dotted line"] },
	lineWidth: { type: "number", fallback: DEFAULTS.lineWidth, range: LIMITS.lineWidth, about: ["線の太さ", "line width"] },
};

// The line of "formula" has no entry of its own, so its look is set in "graph".
const MAIN_LINE_FIELDS: Record<string, Field> = {};
for (const [key, field] of Object.entries(LINE_FIELDS)) {
	const [ja, en] = field.about as Bilingual;
	MAIN_LINE_FIELDS[key] = { ...field, about: [`formula の線の設定。${ja}`, `for formula's line: ${en}`] };
}

export const SECTIONS = ["", "variables", "presets", "series", "reference", "limits", "levels", "graph", "display", "animation"] as const;
export type Section = (typeof SECTIONS)[number];

export const SPEC: Record<Section, Record<string, Field>> = {
	"": {
		title: { type: "text", about: ["タイトル", "title"] },
		description: { type: "text", about: ["説明(1〜2 文)", "one or two sentences about it"] },
		formula: { type: "formula", fallback: ["series があれば省略可", "only with series"], about: ["主となる数式。formula と series の少なくとも一方が必須", "the main formula. formula or series is required"] },
		label: { type: "text", about: ["formula の結果の名前", "name of formula's result"] },
		unit: { type: "text", about: ["結果の単位。series と縦軸の単位の既定値にもなる", "unit of the result; also the default for series and the vertical axis"] },
		variables: { type: "map", required: true, about: [`変数。「変数名: 設定」の形で最大 ${LIMITS.variables} 個`, `the variables, as "name: settings", at most ${LIMITS.variables}`] },
		series: { type: "list", about: [`比較する数式の一覧。最大 ${LIMITS.series} 個`, `formulas to compare, at most ${LIMITS.series}`] },
		reference: { type: "map", about: ["結果と比べる基準値", "a value to compare the result with"] },
		limits: { type: "list", about: [`許容値・規格値・目標値の一覧。グラフに水平線で示す。最大 ${LIMITS.limits} 個`, `allowed, standard or target values, shown as horizontal lines in the graph, at most ${LIMITS.limits}`] },
		levels: { type: "list", about: [`計算結果の意味付け。しきい値で分類し、名称と色で示す。最大 ${LIMITS.levels} 個`, `what the result means: sorted by thresholds into names and colours, at most ${LIMITS.levels}`] },
		graph: { type: "map", about: ["グラフの設定。graph: false で非表示", "the graph. graph: false hides it"] },
		display: { type: "map", about: ["表示する項目と桁数", "what to show, and how many digits"] },
		animation: { type: "map", about: ["アニメーション。書いたときだけ有効", "the animation; only there when written"] },
		collapsed: { type: "boolean", fallback: false, about: ["最初から折りたたむ", "folded at first"] },
	},
	variables: {
		name: { type: "text", about: ["variables を一覧(- name: x)で書くときの変数名。通常は使わない", "the name, when variables is written as a list (- name: x). Not normally needed"] },
		label: { type: "text", fallback: ["変数名", "the name"], about: ["表示名", "name shown"] },
		min: { type: "number", fallback: AUTO, about: ["最小値", "lowest value"] },
		max: { type: "number", fallback: AUTO, about: ["最大値。min より大きくする", "highest value, more than min"] },
		default: { type: "number", fallback: "min", about: ["初期値。min〜max の範囲内にする", "starting value, from min to max"] },
		step: { type: "number", fallback: ["範囲の約 1/100", "about 1/100 of the range"], about: ["刻み幅。0 より大きくする", "step, more than 0"] },
		unit: { type: "text", about: ["単位。表示だけで、換算はしない", "unit; only shown, never converted"] },
		digits: { type: "integer", fallback: AUTO, range: LIMITS.digits, about: ["変数の値の小数点以下の桁数", "decimals shown for the variable"] },
		integer: { type: "boolean", fallback: false, about: ["整数だけにする", "whole numbers only"] },
		scale: { type: SCALE_TYPES, fallback: "linear", about: ["スライダーの目盛り。logarithmic は min が 0 より大きいときだけ", "the slider's scale; logarithmic needs min above 0"] },
		presets: { type: "presets", about: [`ワンタップで選べる値。例: [1, 10, 100]。名称を付ける項目は {value, label} で書く。min〜max の範囲内で最大 ${LIMITS.presets} 個`, `values to pick with one tap, such as [1, 10, 100], or {value, label} to name one; from min to max, at most ${LIMITS.presets}`] },
		presetOnly: { type: "boolean", fallback: false, about: ["true なら、スライダー・数値入力・アニメーションのすべてで presets の値だけを使う(step は無視)。presets が必須で、default も presets の値にする", "true: slider, number box and animation use only the values in presets (step is ignored). Needs presets, and a default that is one of them"] },
		control: { type: CONTROL_TYPES, fallback: "both", about: ["操作方法。両方・スライダーのみ・数値入力のみ", "slider and number, slider only, or number only"] },
	},
	presets: {
		value: { type: "number", required: true, about: ["値", "the value"] },
		label: { type: "text", about: ["名称(材質名・規格名など)。短くする。ボタンと、同じ値のときの現在値に出る", "its name (a material, a standard …), kept short. Shown on the button, and beside the current value when that is the same"] },
	},
	series: {
		label: { type: "text", fallback: ["数式 1 など", "Formula 1 and so on"], about: ["凡例に出る名前", "name in the legend"] },
		formula: { type: "formula", required: true, about: ["数式", "the formula"] },
		unit: { type: "text", fallback: ["全体の unit", "the top-level unit"], about: ["結果の単位", "unit of the result"] },
		...LINE_FIELDS,
	},
	reference: {
		value: { type: "formula", required: true, about: ["基準値。数値・定数(e, pi)・変数を使った数式", "the value: a number, a constant (e, pi) or a formula with variables"] },
		label: { type: "text", about: ["基準値の名前", "its name"] },
	},
	limits: {
		label: { type: "text", fallback: ["規格値1 など", "Limit 1 and so on"], about: ["線の名前。値とともにグラフに出る", "name of the line, shown in the graph with its value"] },
		value: { type: "formula", required: true, about: ["値。数値、または変数を使った数式。単位は縦軸と同じ。数式は変数の現在値で計算し、横軸の変数を使っても水平線になる", "the value: a number or a formula with variables, in the unit of the vertical axis. It is worked out at the current values, so the line is level even if it uses the variable of the horizontal axis"] },
		color: { type: "color", fallback: ["赤", "red"], about: LINE_FIELDS.color.about },
		lineStyle: { ...LINE_FIELDS.lineStyle, fallback: "dashed" },
		lineWidth: { ...LINE_FIELDS.lineWidth, fallback: DEFAULTS.limitWidth },
		fill: { type: LIMIT_FILLS, fallback: "none", about: ["許容範囲の塗りつぶし。`below` は線より下、`above` は線より上を許容範囲とし、すべてを同時に満たす範囲だけを薄い緑で塗る。`none` は線だけ", "shades the allowed range: `below` or `above` the line. Only the range that meets all of them is shaded, in light green. `none`: only the line"] },
	},
	levels: {
		label: { type: "text", about: ["名称。計算結果の横に出る", "the name, shown beside the result"] },
		max: { type: "threshold", about: ["結果がこの値以下のときに当てはまる", "applies when the result is this or less"] },
		min: { type: "threshold", about: ["結果がこの値以上のときに当てはまる", "applies when the result is this or more"] },
		color: { type: "color", fallback: ["通常の文字色", "the colour of normal text"], about: ["結果の文字とグラフの現在位置の色。\"#16A34A\" のように必ず引用符で囲む", "colour of the result and of the current point in the graph, always quoted: \"#16A34A\""] },
	},
	graph: {
		enabled: { type: "boolean", fallback: true, about: ["グラフを表示する", "show the graph"] },
		x: { type: "variable", fallback: ["アニメーションの変数、なければ最初の変数", "the animated variable, else the first one"], about: ["横軸にする変数", "variable on the horizontal axis"] },
		...MAIN_LINE_FIELDS,
		xScale: { type: SCALE_TYPES, fallback: ["横軸の変数の scale", "the variable's scale"], about: ["横軸の目盛り。logarithmic は範囲が 0 より大きいときだけ", "horizontal scale; logarithmic needs a range above 0"] },
		yScale: { type: SCALE_TYPES, fallback: "linear", about: ["縦軸の目盛り。logarithmic は範囲が 0 より大きいときだけ", "vertical scale; logarithmic needs a range above 0"] },
		xLabel: { type: "text", fallback: ["横軸の変数の label", "the variable's label"], about: ["横軸の名前", "name of the horizontal axis"] },
		yLabel: { type: "text", about: ["縦軸の名前", "name of the vertical axis"] },
		xUnit: { type: "text", fallback: ["横軸の変数の unit", "the variable's unit"], about: ["横軸の単位", "unit of the horizontal axis"] },
		yUnit: { type: "text", fallback: ["全体の unit", "the top-level unit"], about: ["縦軸の単位", "unit of the vertical axis"] },
		xMin: { type: "number", fallback: ["横軸の変数の min", "the variable's min"], about: ["横軸の最小値", "left end"] },
		xMax: { type: "number", fallback: ["横軸の変数の max", "the variable's max"], about: ["横軸の最大値", "right end"] },
		yMin: { type: "number", fallback: AUTO, about: ["縦軸の最小値", "bottom end"] },
		yMax: { type: "number", fallback: AUTO, about: ["縦軸の最大値", "top end"] },
		height: { type: "number", fallback: DEFAULTS.height, range: LIMITS.height, about: ["高さ(px)", "height in px"] },
		points: { type: "integer", fallback: DEFAULTS.points, range: [2, LIMITS.points], about: ["描画点数", "points drawn"] },
		legend: { type: "boolean", fallback: ["数式が 2 つ以上なら true", "true with two or more formulas"], about: ["凡例を表示する", "show the legend"] },
		grid: { type: "boolean", fallback: true, about: ["グリッドを表示する", "show the grid"] },
		referenceLine: { type: "boolean", fallback: ["reference があれば true", "true with a reference"], about: ["基準値の線を表示する", "show the reference as a line"] },
		currentPoint: { type: "boolean", fallback: true, about: ["現在の値の点を表示する", "mark the current value"] },
		currentLine: { type: "boolean", fallback: true, about: ["現在の値の縦線を表示する", "a vertical line at the current value"] },
		levelFill: { type: "boolean", fallback: false, about: ["true なら、`levels` の判定範囲を判定色の薄い色で縦軸方向に塗り分け、範囲の中に判定名を出す。`limits` の `fill` は使わない", "true: shades the ranges of `levels` along the vertical axis, each in its own light colour and with its name. `fill` of `limits` is then not used"] },
		zoom: { type: "boolean", fallback: true, about: ["拡大・縮小できるようにする", "allow zooming"] },
	},
	display: {
		...(Object.fromEntries(DISPLAY_KEYS.map((key) => [key, { type: "boolean", fallback: DISPLAY_DEFAULTS[key], about: `sim.show.${key}` }])) as Record<DisplayKey, Field>),
		formulaCollapsed: { type: "boolean", fallback: DISPLAY_DEFAULTS.formulaCollapsed, about: ["数式と代入式を最初は折りたたむ。クリックで開ける", "formula and formula with values folded at first; a click opens them"] },
		thousandsSeparator: { type: "boolean", fallback: DISPLAY_DEFAULTS.thousandsSeparator, about: ["計算結果とグラフの数値を 14,207 のように 3 桁ごとに区切る", "separate thousands in results and in the graph, as in 14,207"] },
		precision: { type: "integer", fallback: ["プラグインの設定", "the plugin's setting"], range: LIMITS.precision, about: ["計算結果の桁数", "digits of the results"] },
		precisionMode: { type: PRECISION_MODES, fallback: "decimals", about: ["桁数の数え方。小数点以下・有効数字", "count decimals, or significant digits"] },
	},
	animation: {
		enabled: { type: "boolean", fallback: true, about: ["アニメーションを使う", "use the animation"] },
		variable: { type: "variable", fallback: ["graph.x、なければ最初の変数", "graph.x, else the first variable"], about: ["動かす変数。通常は graph.x と同じにする", "the variable that moves; normally the same as graph.x"] },
		duration: { type: "number", fallback: DEFAULTS.duration, range: LIMITS.duration, about: ["端から端までの時間(ミリ秒)", "milliseconds from end to end"] },
		loop: { type: "boolean", fallback: true, about: ["くり返す", "repeat"] },
		speed: { type: "number", fallback: DEFAULTS.speed, range: LIMITS.speed, about: ["再生速度の倍率", "speed, as a multiple"] },
	},
};

export function isKnown(section: Section, key: string): boolean {
	return Object.keys(SPEC[section]).includes(key);
}

export function aboutText(field: Field): string {
	return typeof field.about === "string" ? t(field.about) : say(field.about);
}
