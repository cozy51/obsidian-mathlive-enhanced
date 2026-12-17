// The editor window's toolbar: buttons by category, each putting a structure or symbol into the
// formula, like a word processor's equation tools. `insert` uses MathLive's placeholders: #@ takes
// the selected part of the formula, #? is a box to fill in, which Tab moves between.
// `preview` is what the button shows (drawn by Obsidian's MathJax); names are translated, LaTeX
// and symbols are not.

import type { LocalizedText } from "../i18n";
import type { MessageKey } from "../i18n";

export interface PaletteItem {
	id: string;
	insert: string;
	preview: string;
	name: LocalizedText;
}

export interface PaletteCategory {
	id: string;
	label: MessageKey;
	items: PaletteItem[];
}

const B = "\\square";

function item(id: string, insert: string, preview: string, ja: string, en: string): PaletteItem {
	return { id, insert, preview, name: { ja, en } };
}

// A symbol that inserts itself.
function sym(id: string, latex: string, ja: string, en: string): PaletteItem {
	return { id, insert: latex, preview: latex, name: { ja, en } };
}

const STRUCTURES: PaletteItem[] = [
	item("frac", "\\frac{#@}{#?}", `\\frac{${B}}{${B}}`, "分数", "Fraction"),
	item("dfrac", "\\dfrac{#@}{#?}", `\\dfrac{${B}}{${B}}`, "分数（大）", "Display fraction"),
	item("slash", "#@/#?", `${B}/${B}`, "斜線の分数", "Slash fraction"),
	item("sup", "#@^{#?}", `${B}^{${B}}`, "累乗・上付き", "Power / superscript"),
	item("sub", "#@_{#?}", `${B}_{${B}}`, "下付き", "Subscript"),
	item("subsup", "#@_{#?}^{#?}", `${B}_{${B}}^{${B}}`, "上付き＋下付き", "Sub- and superscript"),
	item("sq", "#@^2", `${B}^2`, "2乗", "Square"),
	item("sqrt", "\\sqrt{#@}", `\\sqrt{${B}}`, "平方根", "Square root"),
	item("nroot", "\\sqrt[#?]{#@}", `\\sqrt[${B}]{${B}}`, "n乗根", "n-th root"),
	item("paren", "\\left(#@\\right)", `\\left(${B}\\right)`, "丸括弧", "Parentheses"),
	item("bracket", "\\left[#@\\right]", `\\left[${B}\\right]`, "角括弧", "Brackets"),
	item("brace", "\\left\\{#@\\right\\}", `\\left\\{${B}\\right\\}`, "波括弧", "Braces"),
	item("abs", "\\left|#@\\right|", `\\left|${B}\\right|`, "絶対値", "Absolute value"),
	item("norm", "\\left\\Vert#@\\right\\Vert", `\\left\\Vert ${B}\\right\\Vert`, "ノルム", "Norm"),
	item("floor", "\\left\\lfloor#@\\right\\rfloor", `\\lfloor ${B}\\rfloor`, "床関数", "Floor"),
	item("ceil", "\\left\\lceil#@\\right\\rceil", `\\lceil ${B}\\rceil`, "天井関数", "Ceiling"),
	item("vec", "\\vec{#@}", `\\vec{${B}}`, "ベクトル（矢印）", "Vector arrow"),
	item("bold-vec", "\\boldsymbol{#@}", "\\boldsymbol{a}", "ベクトル（太字）", "Bold vector"),
	item("hat", "\\hat{#@}", `\\hat{${B}}`, "ハット", "Hat"),
	item("bar", "\\overline{#@}", `\\overline{${B}}`, "上線（平均など）", "Overline (mean, …)"),
	item("dot", "\\dot{#@}", `\\dot{${B}}`, "時間微分（ドット）", "Dot (time derivative)"),
	item("ddot", "\\ddot{#@}", `\\ddot{${B}}`, "2階時間微分", "Double dot"),
	item("tilde", "\\tilde{#@}", `\\tilde{${B}}`, "チルダ", "Tilde"),
	item("underbrace", "\\underbrace{#@}_{#?}", `\\underbrace{${B}}_{${B}}`, "下中括弧", "Underbrace"),
];

const LARGE_OPERATORS: PaletteItem[] = [
	item("sum", "\\sum_{#?}^{#?}#@", `\\sum_{${B}}^{${B}}`, "総和", "Sum"),
	item("sum-i", "\\sum_{i=1}^{n}#@", "\\sum_{i=1}^{n}", "総和（i=1〜n）", "Sum i=1..n"),
	item("prod", "\\prod_{#?}^{#?}#@", `\\prod_{${B}}^{${B}}`, "総乗", "Product"),
	item("int", "\\int #@\\,\\mathrm{d}#?", `\\int ${B}\\,\\mathrm{d}${B}`, "不定積分", "Indefinite integral"),
	item("int-def", "\\int_{#?}^{#?}#@\\,\\mathrm{d}#?", `\\int_{${B}}^{${B}}${B}\\,\\mathrm{d}${B}`, "定積分", "Definite integral"),
	item("iint", "\\iint_{#?}#@\\,\\mathrm{d}A", `\\iint_{${B}}${B}\\,\\mathrm{d}A`, "二重積分", "Double integral"),
	item("iiint", "\\iiint_{#?}#@\\,\\mathrm{d}V", `\\iiint_{${B}}${B}\\,\\mathrm{d}V`, "三重積分", "Triple integral"),
	item("oint", "\\oint_{#?}#@\\,\\mathrm{d}s", `\\oint_{${B}}${B}\\,\\mathrm{d}s`, "周回積分", "Contour integral"),
	item("lim", "\\lim_{#?\\to #?}#@", `\\lim_{${B}\\to ${B}}`, "極限", "Limit"),
	item("lim-inf", "\\lim_{x\\to\\infty}#@", "\\lim_{x\\to\\infty}", "極限（x→∞）", "Limit x→∞"),
	item("lim-0", "\\lim_{h\\to 0}#@", "\\lim_{h\\to 0}", "極限（h→0）", "Limit h→0"),
	item("max", "\\max_{#?}#@", `\\max_{${B}}`, "最大", "Maximum"),
	item("min", "\\min_{#?}#@", `\\min_{${B}}`, "最小", "Minimum"),
	item("bigcup", "\\bigcup_{#?}^{#?}#@", `\\bigcup_{${B}}^{${B}}`, "和集合（大）", "Big union"),
	item("bigcap", "\\bigcap_{#?}^{#?}#@", `\\bigcap_{${B}}^{${B}}`, "共通部分（大）", "Big intersection"),
];

const CALCULUS: PaletteItem[] = [
	item("ddx", "\\frac{\\mathrm{d}}{\\mathrm{d}#?}#@", `\\frac{\\mathrm{d}}{\\mathrm{d}${B}}`, "微分演算子", "Derivative operator"),
	item("dydx", "\\frac{\\mathrm{d}#@}{\\mathrm{d}#?}", `\\frac{\\mathrm{d}${B}}{\\mathrm{d}${B}}`, "微分（dy/dx）", "Derivative dy/dx"),
	item("d2ydx2", "\\frac{\\mathrm{d}^2#@}{\\mathrm{d}#?^2}", `\\frac{\\mathrm{d}^2${B}}{\\mathrm{d}${B}^2}`, "2階微分", "Second derivative"),
	item("dndx", "\\frac{\\mathrm{d}^{#?}#@}{\\mathrm{d}#?^{#?}}", `\\frac{\\mathrm{d}^n${B}}{\\mathrm{d}${B}^n}`, "n階微分", "n-th derivative"),
	item("pdx", "\\frac{\\partial}{\\partial #?}#@", `\\frac{\\partial}{\\partial ${B}}`, "偏微分演算子", "Partial operator"),
	item("pfpx", "\\frac{\\partial #@}{\\partial #?}", `\\frac{\\partial ${B}}{\\partial ${B}}`, "偏微分", "Partial derivative"),
	item("p2fpx2", "\\frac{\\partial^2 #@}{\\partial #?^2}", `\\frac{\\partial^2 ${B}}{\\partial ${B}^2}`, "2階偏微分", "Second partial"),
	item("p2fpxy", "\\frac{\\partial^2 #@}{\\partial #?\\,\\partial #?}", `\\frac{\\partial^2 ${B}}{\\partial ${B}\\partial ${B}}`, "混合偏微分", "Mixed partial"),
	item("prime", "#@'", `${B}'`, "プライム（f′）", "Prime"),
	item("dprime", "#@''", `${B}''`, "2階（f″）", "Double prime"),
	item("dx", "\\mathrm{d}#?", "\\mathrm{d}x", "微小量 d", "Differential d"),
	item("partial", "\\partial", "\\partial", "偏微分記号", "Partial"),
	item("nabla", "\\nabla", "\\nabla", "ナブラ", "Nabla"),
	item("grad", "\\nabla #@", `\\nabla ${B}`, "勾配", "Gradient"),
	item("divergence", "\\nabla\\cdot #@", `\\nabla\\cdot ${B}`, "発散", "Divergence"),
	item("rot", "\\nabla\\times #@", `\\nabla\\times ${B}`, "回転", "Curl"),
	item("laplace", "\\nabla^2 #@", `\\nabla^2 ${B}`, "ラプラシアン", "Laplacian"),
	item("delta", "\\Delta #@", `\\Delta ${B}`, "変化量 Δ", "Change Δ"),
	item("eval", "\\left.#@\\right|_{#?}", `\\left.${B}\\right|_{${B}}`, "代入（縦線）", "Evaluated at"),
];

const FUNCTIONS: PaletteItem[] = [
	item("sin", "\\sin #@", "\\sin", "正弦", "Sine"),
	item("cos", "\\cos #@", "\\cos", "余弦", "Cosine"),
	item("tan", "\\tan #@", "\\tan", "正接", "Tangent"),
	item("sin-theta", "\\sin\\theta", "\\sin\\theta", "sin θ", "sin θ"),
	item("cos-theta", "\\cos\\theta", "\\cos\\theta", "cos θ", "cos θ"),
	item("sin2", "\\sin^2 #@", "\\sin^2", "sin の2乗", "Sine squared"),
	item("arcsin", "\\sin^{-1} #@", "\\sin^{-1}", "逆正弦", "Inverse sine"),
	item("arccos", "\\cos^{-1} #@", "\\cos^{-1}", "逆余弦", "Inverse cosine"),
	item("arctan", "\\tan^{-1} #@", "\\tan^{-1}", "逆正接", "Inverse tangent"),
	item("sinh", "\\sinh #@", "\\sinh", "双曲線正弦", "Hyperbolic sine"),
	item("cosh", "\\cosh #@", "\\cosh", "双曲線余弦", "Hyperbolic cosine"),
	item("tanh", "\\tanh #@", "\\tanh", "双曲線正接", "Hyperbolic tangent"),
	item("log", "\\log #@", "\\log", "対数", "Logarithm"),
	item("ln", "\\ln #@", "\\ln", "自然対数", "Natural logarithm"),
	item("log10", "\\log_{10} #@", "\\log_{10}", "常用対数", "Common logarithm"),
	item("loga", "\\log_{#?} #@", `\\log_{${B}}`, "底つき対数", "Log base"),
	item("exp", "\\exp\\left(#@\\right)", "\\exp(\\,)", "指数関数", "Exponential"),
	item("ex", "\\mathrm{e}^{#?}", `\\mathrm{e}^{${B}}`, "e の累乗", "e to the power"),
	item("fx", "f\\left(#?\\right)", "f(x)", "関数 f(x)", "Function f(x)"),
	item("det", "\\det #@", "\\det", "行列式", "Determinant"),
	item("mod", "#@\\bmod #?", `${B}\\bmod ${B}`, "剰余", "Modulo"),
	item("gcd", "\\gcd\\left(#?,#?\\right)", "\\gcd(a,b)", "最大公約数", "GCD"),
];

const MATRICES: PaletteItem[] = [
	item("pmatrix22", "\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "行列 2×2（丸括弧）", "2×2 matrix (parentheses)"),
	item("pmatrix33", "\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}", "\\begin{pmatrix}\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\\\\\cdot&\\cdot&\\cdot\\end{pmatrix}", "行列 3×3", "3×3 matrix"),
	item("bmatrix22", "\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}", "\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}", "行列 2×2（角括弧）", "2×2 matrix (brackets)"),
	item("vmatrix22", "\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}", "\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}", "行列式 2×2", "2×2 determinant"),
	item("col2", "\\begin{pmatrix}#?\\\\#?\\end{pmatrix}", "\\begin{pmatrix}x\\\\y\\end{pmatrix}", "列ベクトル（2成分）", "Column vector (2)"),
	item("col3", "\\begin{pmatrix}#?\\\\#?\\\\#?\\end{pmatrix}", "\\begin{pmatrix}x\\\\y\\\\z\\end{pmatrix}", "列ベクトル（3成分）", "Column vector (3)"),
	item("row3", "\\begin{pmatrix}#?&#?&#?\\end{pmatrix}", "\\begin{pmatrix}x&y&z\\end{pmatrix}", "行ベクトル", "Row vector"),
	item("identity", "\\begin{pmatrix}1&0&0\\\\0&1&0\\\\0&0&1\\end{pmatrix}", "\\begin{pmatrix}1&0&0\\\\0&1&0\\\\0&0&1\\end{pmatrix}", "単位行列 3×3", "3×3 identity"),
	item("cases", "\\begin{cases}#?&#?\\\\#?&#?\\end{cases}", "\\begin{cases}a&x>0\\\\b&x\\le 0\\end{cases}", "場合分け", "Cases"),
	item("aligned", "\\begin{aligned}#?&=#?\\\\#?&=#?\\end{aligned}", "\\begin{aligned}a&=b\\\\c&=d\\end{aligned}", "揃えた複数行の式", "Aligned equations"),
	item("transpose", "#@^{\\mathsf{T}}", `${B}^{\\mathsf{T}}`, "転置", "Transpose"),
	item("inverse", "#@^{-1}", `${B}^{-1}`, "逆行列", "Inverse"),
	item("cdots", "\\cdots", "\\cdots", "横の点（中央）", "Centered dots"),
	item("vdots", "\\vdots", "\\vdots", "縦の点", "Vertical dots"),
	item("ddots", "\\ddots", "\\ddots", "斜めの点", "Diagonal dots"),
];

const GREEK: PaletteItem[] = [
	["alpha", "α", "アルファ"], ["beta", "β", "ベータ"], ["gamma", "γ", "ガンマ"], ["delta", "δ", "デルタ"],
	["epsilon", "ϵ", "イプシロン"], ["varepsilon", "ε", "イプシロン（異体）"], ["zeta", "ζ", "ゼータ"], ["eta", "η", "イータ"],
	["theta", "θ", "シータ"], ["vartheta", "ϑ", "シータ（異体）"], ["iota", "ι", "イオタ"], ["kappa", "κ", "カッパ"],
	["lambda", "λ", "ラムダ"], ["mu", "μ", "ミュー"], ["nu", "ν", "ニュー"], ["xi", "ξ", "クシー"],
	["pi", "π", "パイ"], ["rho", "ρ", "ロー"], ["sigma", "σ", "シグマ"], ["tau", "τ", "タウ"],
	["upsilon", "υ", "ウプシロン"], ["phi", "ϕ", "ファイ"], ["varphi", "φ", "ファイ（異体）"], ["chi", "χ", "カイ"],
	["psi", "ψ", "プサイ"], ["omega", "ω", "オメガ"],
	["Gamma", "Γ", "ガンマ（大文字）"], ["Delta", "Δ", "デルタ（大文字）"], ["Theta", "Θ", "シータ（大文字）"], ["Lambda", "Λ", "ラムダ（大文字）"],
	["Xi", "Ξ", "クシー（大文字）"], ["Pi", "Π", "パイ（大文字）"], ["Sigma", "Σ", "シグマ（大文字）"], ["Upsilon", "Υ", "ウプシロン（大文字）"],
	["Phi", "Φ", "ファイ（大文字）"], ["Psi", "Ψ", "プサイ（大文字）"], ["Omega", "Ω", "オメガ（大文字）"],
].map(([name, , ja]) => sym(`greek-${name}`, `\\${name}`, ja, name.charAt(0).toUpperCase() + name.slice(1)));

const RELATIONS: PaletteItem[] = [
	sym("eq", "=", "等しい", "Equals"),
	sym("neq", "\\neq", "等しくない", "Not equal"),
	sym("approx", "\\approx", "ほぼ等しい", "Approximately"),
	sym("simeq", "\\simeq", "近似的に等しい", "Asymptotically equal"),
	sym("equiv", "\\equiv", "恒等・合同", "Identical / congruent"),
	item("def", "\\mathrel{:=}", "\\mathrel{:=}", "定義", "Defined as"),
	sym("lt", "<", "より小さい", "Less than"),
	sym("gt", ">", "より大きい", "Greater than"),
	sym("le", "\\leq", "以下", "Less or equal"),
	sym("ge", "\\geq", "以上", "Greater or equal"),
	sym("ll", "\\ll", "非常に小さい", "Much less"),
	sym("gg", "\\gg", "非常に大きい", "Much greater"),
	sym("propto", "\\propto", "比例", "Proportional to"),
	sym("sim", "\\sim", "相似・程度", "Similar / of order"),
	sym("in", "\\in", "属する", "Element of"),
	sym("notin", "\\notin", "属さない", "Not an element of"),
	sym("subset", "\\subset", "部分集合", "Subset"),
	sym("subseteq", "\\subseteq", "部分集合（等号含む）", "Subset or equal"),
	sym("cup", "\\cup", "和集合", "Union"),
	sym("cap", "\\cap", "共通部分", "Intersection"),
	sym("emptyset", "\\emptyset", "空集合", "Empty set"),
	sym("forall", "\\forall", "すべての", "For all"),
	sym("exists", "\\exists", "存在する", "There exists"),
	sym("perp", "\\perp", "垂直", "Perpendicular"),
	sym("parallel", "\\parallel", "平行", "Parallel"),
];

const SYMBOLS: PaletteItem[] = [
	sym("plus", "+", "足す", "Plus"),
	sym("minus", "-", "引く", "Minus"),
	sym("pm", "\\pm", "プラスマイナス", "Plus-minus"),
	sym("mp", "\\mp", "マイナスプラス", "Minus-plus"),
	sym("times", "\\times", "掛ける", "Times"),
	sym("cdot", "\\cdot", "中黒（積）", "Dot product"),
	sym("div", "\\div", "割る", "Divide"),
	sym("ast", "\\ast", "アスタリスク", "Asterisk"),
	sym("circ", "\\circ", "合成", "Composition"),
	sym("infty", "\\infty", "無限大", "Infinity"),
	sym("degree", "^{\\circ}", "度（角度）", "Degree"),
	sym("angle", "\\angle", "角", "Angle"),
	sym("triangle", "\\triangle", "三角形", "Triangle"),
	sym("prime-sym", "^{\\prime}", "プライム", "Prime"),
	sym("hbar", "\\hbar", "エイチバー", "h-bar"),
	sym("ell", "\\ell", "筆記体のエル", "Script l"),
	sym("Re", "\\mathbb{R}", "実数全体", "Real numbers"),
	sym("Nat", "\\mathbb{N}", "自然数全体", "Natural numbers"),
	sym("Int", "\\mathbb{Z}", "整数全体", "Integers"),
	sym("Cpx", "\\mathbb{C}", "複素数全体", "Complex numbers"),
	sym("ldots", "\\ldots", "点々（下）", "Ellipsis"),
	sym("therefore", "\\therefore", "ゆえに", "Therefore"),
	sym("because", "\\because", "なぜならば", "Because"),
	sym("neg", "\\neg", "否定", "Not"),
	sym("land", "\\land", "かつ", "And"),
	sym("lor", "\\lor", "または", "Or"),
	sym("to", "\\to", "右矢印（写像）", "Maps to"),
	sym("gets", "\\leftarrow", "左矢印", "Left arrow"),
	sym("leftrightarrow", "\\leftrightarrow", "両矢印", "Left-right arrow"),
	sym("Rightarrow", "\\Rightarrow", "ならば", "Implies"),
	sym("Leftarrow", "\\Leftarrow", "逆向きのならば", "Implied by"),
	sym("Leftrightarrow", "\\Leftrightarrow", "同値", "If and only if"),
	sym("uparrow", "\\uparrow", "上矢印", "Up arrow"),
	sym("downarrow", "\\downarrow", "下矢印", "Down arrow"),
	sym("mapsto", "\\mapsto", "対応", "Maps to (element)"),
	sym("rightleftharpoons", "\\rightleftharpoons", "平衡", "Equilibrium"),
];

// Units are upright, after a thin space, as in technical writing.
function unit(id: string, latex: string, ja: string, en: string): PaletteItem {
	return { id: `unit-${id}`, insert: `\\,\\mathrm{${latex}}`, preview: `\\mathrm{${latex}}`, name: { ja, en } };
}

const UNITS: PaletteItem[] = [
	unit("mm", "mm", "ミリメートル", "Millimeter"),
	unit("m", "m", "メートル", "Meter"),
	unit("mm2", "mm^2", "平方ミリメートル", "Square millimeter"),
	unit("m2", "m^2", "平方メートル", "Square meter"),
	unit("mm4", "mm^4", "mm⁴（断面二次モーメント）", "mm⁴ (second moment)"),
	unit("kg", "kg", "キログラム", "Kilogram"),
	unit("s", "s", "秒", "Second"),
	unit("N", "N", "ニュートン", "Newton"),
	unit("kN", "kN", "キロニュートン", "Kilonewton"),
	unit("Nm", "N\\cdot m", "ニュートンメートル（トルク）", "Newton meter"),
	unit("Nmm", "N\\cdot mm", "N·mm", "Newton millimeter"),
	unit("Pa", "Pa", "パスカル", "Pascal"),
	unit("MPa", "MPa", "メガパスカル", "Megapascal"),
	unit("GPa", "GPa", "ギガパスカル", "Gigapascal"),
	unit("Nmm2", "N/mm^2", "N/mm²", "N/mm²"),
	unit("J", "J", "ジュール", "Joule"),
	unit("W", "W", "ワット", "Watt"),
	unit("kW", "kW", "キロワット", "Kilowatt"),
	unit("rpm", "min^{-1}", "毎分回転数", "Revolutions per minute"),
	unit("rads", "rad/s", "ラジアン毎秒", "Radian per second"),
	unit("ms", "m/s", "メートル毎秒", "Meter per second"),
	unit("ms2", "m/s^2", "メートル毎秒毎秒", "Meter per second squared"),
	unit("Hz", "Hz", "ヘルツ", "Hertz"),
	unit("K", "K", "ケルビン", "Kelvin"),
	{ id: "unit-degC", insert: "\\,{}^{\\circ}\\mathrm{C}", preview: "{}^{\\circ}\\mathrm{C}", name: { ja: "セルシウス度", en: "Degree Celsius" } },
	unit("V", "V", "ボルト", "Volt"),
	unit("A", "A", "アンペア", "Ampere"),
	{ id: "unit-ohm", insert: "\\,\\Omega", preview: "\\Omega", name: { ja: "オーム", en: "Ohm" } },
	unit("kgm3", "kg/m^3", "キログラム毎立方メートル", "Kilogram per cubic meter"),
	{ id: "unit-percent", insert: "\\,\\%", preview: "\\%", name: { ja: "パーセント", en: "Percent" } },
];

const TEXT: PaletteItem[] = [
	item("text", "\\text{#?}", "\\text{abc}", "テキスト（日本語可）", "Text (any language)"),
	item("text-ja", "\\text{#?}", "\\text{あ}", "日本語テキスト", "Japanese text"),
	item("mathrm", "\\mathrm{#@}", "\\mathrm{Ab}", "立体（ローマン）", "Upright"),
	item("mathbf", "\\mathbf{#@}", "\\mathbf{Ab}", "太字", "Bold"),
	item("boldsymbol", "\\boldsymbol{#@}", "\\boldsymbol{\\alpha}", "太字（記号）", "Bold symbol"),
	item("mathit", "\\mathit{#@}", "\\mathit{Ab}", "斜体", "Italic"),
	item("mathcal", "\\mathcal{#@}", "\\mathcal{L}", "筆記体", "Calligraphic"),
	item("mathbb", "\\mathbb{#@}", "\\mathbb{R}", "黒板太字", "Blackboard bold"),
	item("operatorname", "\\operatorname{#?}", "\\operatorname{rank}", "関数名（立体）", "Operator name"),
	sym("thinspace", "\\,", "小さい空白", "Thin space"),
	sym("space", "\\ ", "空白", "Space"),
	sym("quad", "\\quad", "広い空白", "Quad space"),
	sym("qquad", "\\qquad", "さらに広い空白", "Double quad"),
	item("cancel", "\\cancel{#@}", "\\cancel{x}", "打ち消し線", "Cancel"),
	item("boxed", "\\boxed{#@}", "\\boxed{x}", "枠囲み", "Boxed"),
	item("color", "\\textcolor{red}{#@}", "\\textcolor{red}{x}", "色（赤）", "Color (red)"),
];

export const PALETTE: PaletteCategory[] = [
	{ id: "structures", label: "toolbar.structures", items: STRUCTURES },
	{ id: "operators", label: "toolbar.largeOperators", items: LARGE_OPERATORS },
	{ id: "calculus", label: "toolbar.calculus", items: CALCULUS },
	{ id: "functions", label: "toolbar.functions", items: FUNCTIONS },
	{ id: "matrices", label: "toolbar.matrices", items: MATRICES },
	{ id: "greek", label: "toolbar.greek", items: GREEK },
	{ id: "relations", label: "toolbar.relations", items: RELATIONS },
	{ id: "symbols", label: "toolbar.symbols", items: SYMBOLS },
	{ id: "units", label: "toolbar.units", items: UNITS },
	{ id: "text", label: "toolbar.text", items: TEXT },
];

// "Frequently used": the buttons used most, topped up with these to start with.
export const DEFAULT_FREQUENT = ["frac", "sup", "sub", "sqrt", "paren", "abs", "sum", "int-def", "lim", "dydx", "pfpx", "sin", "log", "pmatrix22", "vec", "greek-alpha", "greek-theta", "greek-pi", "greek-sigma", "pm", "times", "le", "ge", "approx", "infty", "text"];

export const PALETTE_ITEMS: Map<string, PaletteItem> = new Map(PALETTE.flatMap((category) => category.items.map((entry) => [entry.id, entry] as const)));
