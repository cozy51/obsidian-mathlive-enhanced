// MathLive's own words (its ☰ menu, the math keyboard's tooltips) in Japanese, and a math keyboard
// page for engineering: units, derivatives and common structures with Japanese tooltips.
// MathLive has no Japanese strings of its own, so they are added here.

import type { MathfieldElement, VirtualKeyboardLayout } from "mathlive";
import type { Language } from "../i18n";

const JA_STRINGS: Record<string, string> = {
	"keyboard.tooltip.symbols": "記号",
	"keyboard.tooltip.greek": "ギリシャ文字",
	"keyboard.tooltip.numeric": "数字と演算",
	"keyboard.tooltip.alphabetic": "アルファベット",
	"tooltip.copy to clipboard": "クリップボードにコピー",
	"tooltip.cut to clipboard": "切り取り",
	"tooltip.paste from clipboard": "貼り付け",
	"tooltip.redo": "やり直し",
	"tooltip.toggle virtual keyboard": "数式キーボードの表示切り替え",
	"tooltip.menu": "メニュー",
	"tooltip.undo": "元に戻す",
	"menu.borders": "括弧の種類",
	"menu.insert matrix": "行列を挿入",
	"menu.array.add row above": "上に行を追加",
	"menu.array.add row below": "下に行を追加",
	"menu.array.add column after": "右に列を追加",
	"menu.array.add column before": "左に列を追加",
	"menu.array.delete row": "行を削除",
	"menu.array.delete rows": "選択した行を削除",
	"menu.array.delete column": "列を削除",
	"menu.array.delete columns": "選択した列を削除",
	"menu.mode": "入力モード",
	"menu.mode-math": "数式",
	"menu.mode-text": "テキスト",
	"menu.mode-latex": "LaTeX",
	"menu.insert": "挿入",
	"menu.insert.abs": "絶対値",
	"menu.insert.abs-template": "\\left|x\\right|",
	"menu.insert.nth-root": "n乗根",
	"menu.insert.nth-root-template": "\\sqrt[n]{x}",
	"menu.insert.log-base": "底が a の対数",
	"menu.insert.log-base-template": "\\log_a(x)",
	"menu.insert.heading-calculus": "微分積分",
	"menu.insert.derivative": "微分",
	"menu.insert.derivative-template": "\\dfrac{\\mathrm{d}}{\\mathrm{d}x}f(x)\\bigm|_{x=a}",
	"menu.insert.nth-derivative": "n階微分",
	"menu.insert.nth-derivative-template": "\\dfrac{\\mathrm{d}^n}{\\mathrm{d}x^n}f(x)\\bigm|_{x=a}",
	"menu.insert.integral": "積分",
	"menu.insert.integral-template": "$\\int_a^b f(x)\\,\\mathrm{d}x$",
	"menu.insert.sum": "総和",
	"menu.insert.sum-template": "$\\sum_{i=1}^n x_i$",
	"menu.insert.product": "総乗",
	"menu.insert.product-template": "\\prod_{i=1}^n x_i",
	"menu.insert.heading-complex-numbers": "複素数",
	"menu.insert.modulus": "絶対値",
	"menu.insert.modulus-template": "\\lvert z \\rvert",
	"menu.insert.argument": "偏角",
	"menu.insert.argument-template": "\\arg(z)",
	"menu.insert.real-part": "実部",
	"menu.insert.real-part-template": "\\Re(z)",
	"menu.insert.imaginary-part": "虚部",
	"menu.insert.imaginary-part-template": "\\Im(z)",
	"menu.insert.conjugate": "共役",
	"menu.insert.conjugate-template": "\\overline{z}",
	"tooltip.blackboard": "黒板太字",
	"tooltip.bold": "太字",
	"tooltip.italic": "斜体",
	"tooltip.fraktur": "フラクトゥール",
	"tooltip.script": "スクリプト体",
	"tooltip.caligraphic": "カリグラフィー体",
	"tooltip.typewriter": "等幅",
	"tooltip.roman-upright": "立体（ローマン）",
	"tooltip.row-by-col": "%@ × %@",
	"menu.font-style": "書体",
	"menu.accent": "アクセント",
	"menu.decoration": "装飾",
	"menu.color": "文字色",
	"menu.background-color": "背景色",
	"menu.cut": "切り取り",
	"menu.copy": "コピー",
	"menu.copy-as-latex": "LaTeXとしてコピー",
	"menu.copy-as-typst": "Typstとしてコピー",
	"menu.copy-as-ascii-math": "ASCII Mathとしてコピー",
	"menu.copy-as-mathml": "MathMLとしてコピー",
	"menu.paste": "貼り付け",
	"menu.select-all": "すべて選択",
	"color.red": "赤",
	"color.orange": "オレンジ",
	"color.yellow": "黄",
	"color.lime": "黄緑",
	"color.green": "緑",
	"color.teal": "青緑",
	"color.cyan": "シアン",
	"color.blue": "青",
	"color.indigo": "藍",
	"color.purple": "紫",
	"color.magenta": "マゼンタ",
	"color.black": "黒",
	"color.dark-grey": "濃い灰色",
	"color.grey": "灰色",
	"color.light-grey": "薄い灰色",
	"color.white": "白",
};

type MathfieldStatics = typeof MathfieldElement;

export function applyMathliveLanguage(ctor: MathfieldStatics, language: Language) {
	try {
		if (language === "ja") {
			ctor.strings = { ...ctor.strings, ja: { ...(ctor.strings.en ?? {}), ...JA_STRINGS } };
			ctor.locale = "ja";
		} else {
			ctor.locale = "en";
		}
	} catch (error) {
		console.warn("MathLive Enhanced: couldn't set MathLive's language", error);
	}
}

function key(latex: string, tooltip: string, label?: string): Partial<import("mathlive").VirtualKeyboardKeycap> {
	return label ? { latex, tooltip, label } : { latex, tooltip };
}

// A keyboard page for technical writing. Tooltips follow the plugin's language.
export function engineeringLayout(language: Language): VirtualKeyboardLayout {
	const ja = language === "ja";
	const tt = (jaText: string, enText: string) => (ja ? jaText : enText);
	return {
		id: "mle-engineering",
		label: ja ? "工学" : "Eng",
		tooltip: tt("工学・技術計算", "Engineering"),
		rows: [
			[
				key("\\frac{#@}{#?}", tt("分数", "Fraction")),
				key("#@^{#?}", tt("累乗", "Power")),
				key("#@_{#?}", tt("下付き", "Subscript")),
				key("\\sqrt{#@}", tt("平方根", "Square root")),
				key("\\sqrt[#?]{#@}", tt("n乗根", "n-th root")),
				key("\\left|#@\\right|", tt("絶対値", "Absolute value")),
				key("\\vec{#@}", tt("ベクトル", "Vector")),
				key("\\Delta", tt("変化量", "Delta")),
				key("\\pm", tt("プラスマイナス", "Plus-minus")),
				key("\\times", tt("掛ける", "Times")),
			],
			[
				key("\\frac{\\mathrm{d}#@}{\\mathrm{d}#?}", tt("微分", "Derivative"), "d/dx"),
				key("\\frac{\\partial #@}{\\partial #?}", tt("偏微分", "Partial derivative"), "∂/∂x"),
				key("\\int_{#?}^{#?}#@\\,\\mathrm{d}#?", tt("定積分", "Definite integral"), "∫"),
				key("\\sum_{#?}^{#?}#@", tt("総和", "Sum"), "∑"),
				key("\\lim_{#?\\to #?}#@", tt("極限", "Limit"), "lim"),
				key("\\sin", tt("正弦", "Sine")),
				key("\\cos", tt("余弦", "Cosine")),
				key("\\tan", tt("正接", "Tangent")),
				key("\\log", tt("対数", "Logarithm")),
				key("\\ln", tt("自然対数", "Natural logarithm")),
			],
			[
				key("\\sigma", tt("応力 σ", "Stress σ")),
				key("\\tau", tt("せん断応力 τ", "Shear stress τ")),
				key("\\varepsilon", tt("ひずみ ε", "Strain ε")),
				key("\\delta", tt("たわみ δ", "Deflection δ")),
				key("\\mu", tt("摩擦係数 μ", "Friction μ")),
				key("\\omega", tt("角速度 ω", "Angular velocity ω")),
				key("\\theta", tt("角度 θ", "Angle θ")),
				key("\\pi", tt("円周率 π", "Pi")),
				key("\\rho", tt("密度 ρ", "Density ρ")),
				key("\\alpha", tt("線膨張係数 α", "α")),
			],
			[
				key("\\,\\mathrm{mm}", tt("ミリメートル", "Millimeter"), "mm"),
				key("\\,\\mathrm{N}", tt("ニュートン", "Newton"), "N"),
				key("\\,\\mathrm{MPa}", tt("メガパスカル", "Megapascal"), "MPa"),
				key("\\,\\mathrm{N\\cdot m}", tt("ニュートンメートル", "Newton meter"), "N·m"),
				key("\\,\\mathrm{kW}", tt("キロワット", "Kilowatt"), "kW"),
				key("\\,\\mathrm{min^{-1}}", tt("毎分回転数", "rpm"), "min⁻¹"),
				key("\\,\\mathrm{kg}", tt("キログラム", "Kilogram"), "kg"),
				key("^{\\circ}", tt("度", "Degree"), "°"),
				key("\\text{#?}", tt("テキスト（日本語可）", "Text"), "Aあ"),
				"[backspace]",
			],
		],
	};
}

let keyboardLayoutsSet = false;

export function applyKeyboardLayouts(language: Language, engineering: boolean) {
	const keyboard = window.mathVirtualKeyboard;
	if (!keyboard) {
		return;
	}
	try {
		keyboard.layouts = engineering
			? ["numeric", engineeringLayout(language), "symbols", "alphabetic", "greek"]
			: ["numeric", "symbols", "alphabetic", "greek"];
		keyboardLayoutsSet = true;
	} catch (error) {
		console.warn("MathLive Enhanced: couldn't set the math keyboard's layouts", error);
	}
}

// On unload, the shared keyboard gets MathLive's defaults back, in case another plugin uses it.
export function resetKeyboardLayouts() {
	if (!keyboardLayoutsSet || !window.mathVirtualKeyboard) {
		return;
	}
	try {
		window.mathVirtualKeyboard.layouts = ["numeric", "symbols", "alphabetic", "greek"];
	} catch {
		// The keyboard is gone with its window.
	}
	keyboardLayoutsSet = false;
}
