// Simulation templates: the built-in ones and the user's own (kept in the plugin's settings as the
// YAML itself). Built-in texts are written once with both languages, {{日本語|English}}, and become
// plain YAML in the plugin's language when used. No Obsidian imports
// (tests/unit/simulation-config.test.ts).

import { getLanguage, type Language } from "../i18n";
import { newId } from "../favorites/store";
import { parseSimulation } from "./config";
import { readRaw, updateYaml } from "./yaml";

export const SIMULATION_CATEGORIES = ["math", "engineering"] as const;
export type SimulationCategory = (typeof SIMULATION_CATEGORIES)[number] | "custom";

export interface UserSimulation {
	id: string;
	source: string;
}

export interface SimulationTemplate {
	id: string;
	category: SimulationCategory;
	builtin: boolean;
	title: string;
	description: string;
	source: string;
}

interface Builtin {
	id: string;
	category: SimulationCategory;
	yaml: string;
}

const BUILTINS: Builtin[] = [
	{
		id: "napier",
		category: "math",
		yaml: `title: {{ネイピア数の収束|Convergence to Euler's number}}
description: {{分割回数を増やすとネイピア数 e に近づく様子を確認する|More compounding steps bring the value closer to e}}
formula: (1+1/n)^n

variables:
  n:
    label: {{分割回数|Steps}}
    min: 1
    max: 1000000
    default: 10
    step: 1
    scale: logarithmic
    integer: true
    presets: [1, 2, 5, 10, 100, 1000, 1000000]

reference:
  value: e
  label: {{ネイピア数|Euler's number}}

graph:
  enabled: true
  x: n
  xScale: logarithmic
  referenceLine: true
  currentPoint: true

animation:
  variable: n
  duration: 6000

display:
  formula: true
  result: true
  error: true
  relativeError: true
  achievementRate: true
  precision: 9`,
	},
	{
		id: "compound",
		category: "math",
		yaml: `title: {{分割複利と連続複利|Compound and continuous growth}}
description: {{年率 100 % を n 回に分けて複利計算した金額と、連続複利の比較|100 % a year paid in n parts, compared with continuous growth}}

variables:
  n:
    label: {{分割回数|Payments a year}}
    min: 1
    max: 365
    default: 4
    integer: true
    scale: logarithmic
    presets: [1, 2, 4, 12, 365]
  t:
    label: {{経過時間|Time}}
    min: 0
    max: 1
    default: 1
    step: 0.01
    unit: {{年|yr}}

series:
  - label: {{分割複利|Compound}}
    formula: 100*(1+1/n)^floor(n*t)
    color: "#009688"
    type: step
  - label: {{連続複利|Continuous}}
    formula: 100*exp(t)
    color: "#F59E0B"
    lineStyle: dashed

graph:
  x: t
  currentPoint: true
  xLabel: {{経過時間|Time}}
  yLabel: {{金額|Amount}}
  yUnit: {{円|$}}

animation:
  enabled: true
  variable: t
  duration: 5000`,
	},
	{
		id: "exp-log",
		category: "math",
		yaml: `title: {{指数関数と対数関数|Exponential and logarithm}}
description: {{底 a を変えて、y = x に対称な 2 つの曲線を比べる|Two curves that mirror each other in y = x}}

variables:
  a:
    label: {{底|Base}}
    min: 1.1
    max: 5
    default: 2
    step: 0.1
    presets: [1.5, 2, 3, 5]
  x:
    label: x
    min: -4
    max: 6
    default: 2
    step: 0.1

series:
  - label: {{指数関数 a^x|Exponential a^x}}
    formula: a^x
  - label: {{対数関数 log_a x|Logarithm log_a x}}
    formula: ln(x)/ln(a)
  - label: y = x
    formula: x
    color: gray
    lineStyle: dashed

graph:
  x: x
  xLabel: x
  yLabel: y
  yMin: -6
  yMax: 8

animation:
  enabled: true
  variable: x`,
	},
	{
		id: "trig",
		category: "math",
		yaml: `title: {{三角関数|Sine wave}}
description: {{振幅・周波数・位相を変えて波形の変化を見る|How amplitude, frequency and phase shape the wave}}

variables:
  A:
    label: {{振幅|Amplitude}}
    min: 0
    max: 3
    default: 1
    step: 0.1
  k:
    label: {{角周波数|Angular frequency}}
    min: 0.5
    max: 5
    default: 1
    step: 0.1
  phi:
    label: {{位相|Phase}}
    min: -3.14
    max: 3.14
    default: 0
    step: 0.01
    unit: rad
  x:
    label: {{角度|Angle}}
    min: 0
    max: 12.56
    default: 1.57
    step: 0.01
    unit: rad

series:
  - label: {{正弦波|Sine}}
    formula: A*sin(k*x+phi)
  - label: {{余弦波|Cosine}}
    formula: A*cos(k*x+phi)
    lineStyle: dashed

graph:
  x: x
  yLabel: y
  yMin: -3.2
  yMax: 3.2

animation:
  enabled: true
  variable: x
  duration: 6000`,
	},
	{
		id: "tangent",
		category: "math",
		yaml: `title: {{微分と接線|Derivative and tangent}}
description: {{接点 a を動かして、接線の傾き（微分係数）の変化を見る|Move the point a and watch the slope of the tangent}}

variables:
  a:
    label: {{接点の x 座標|Point of contact}}
    min: -2.5
    max: 2.5
    default: 1
    step: 0.05
    presets: [-1, 0, 1, 2]
  x:
    label: x
    min: -3
    max: 3
    default: 1
    step: 0.05

series:
  - label: {{関数 x³ − 3x|Function x³ − 3x}}
    formula: x^3-3x
  - label: {{接線|Tangent}}
    formula: (3a^2-3)*(x-a)+a^3-3a
    lineStyle: dashed
  - label: {{傾き（微分係数）|Slope}}
    formula: diff(x^3-3x, x)
    lineStyle: dotted

graph:
  x: x
  yLabel: y
  yMin: -8
  yMax: 8

animation:
  enabled: true
  variable: a`,
	},
	{
		id: "integral",
		category: "math",
		yaml: `title: {{定積分と面積|Integral and area}}
description: {{区間を n 個の長方形に分けた面積の和が、定積分に近づく|The sum of n rectangles approaches the integral}}

variables:
  n:
    label: {{分割数|Rectangles}}
    min: 1
    max: 200
    default: 8
    integer: true
    scale: logarithmic
    presets: [1, 2, 4, 8, 16, 50, 200]
  b:
    label: {{積分の上端|Upper limit}}
    min: 0.5
    max: 3
    default: 2
    step: 0.1

series:
  - label: {{長方形の和|Sum of rectangles}}
    formula: sum((k*b/n)^2*b/n, k, 1, n)
    type: scatter

reference:
  value: integral(x^2, x, 0, b)
  label: {{定積分 ∫x²dx|Integral of x²}}

graph:
  x: n
  yLabel: {{面積|Area}}

display:
  error: true
  relativeError: true

animation:
  enabled: true
  variable: n`,
	},
	{
		id: "taylor",
		category: "math",
		yaml: `title: {{テイラー展開|Taylor series}}
description: {{項の数を増やすと、多項式が sin x に近づく範囲が広がる|More terms follow sin x further from zero}}

variables:
  N:
    label: {{項の数|Terms}}
    min: 1
    max: 12
    default: 3
    integer: true
    presets: [1, 2, 3, 5, 8, 12]
  x:
    label: x
    min: -10
    max: 10
    default: 2
    step: 0.1
    unit: rad

series:
  - label: sin x
    formula: sin(x)
  - label: {{テイラー展開|Taylor series}}
    formula: sum((-1)^k*x^(2k+1)/factorial(2k+1), k, 0, N-1)
    lineStyle: dashed

graph:
  x: x
  yLabel: y
  yMin: -3
  yMax: 3

animation:
  enabled: true
  variable: N
  duration: 8000`,
	},
	{
		id: "normal",
		category: "math",
		yaml: `title: {{正規分布|Normal distribution}}
description: {{平均と標準偏差を変えて、標準正規分布と比べる|A mean and spread of your own beside the standard one}}

variables:
  mu:
    label: {{平均|Mean}}
    min: -3
    max: 3
    default: 1
    step: 0.1
  sigma:
    label: {{標準偏差|Standard deviation}}
    min: 0.3
    max: 3
    default: 0.8
    step: 0.1
    presets: [0.5, 1, 2]
  x:
    label: x
    min: -6
    max: 6
    default: 1
    step: 0.1

series:
  - label: {{設定した分布|Your distribution}}
    formula: exp(-(x-mu)^2/(2*sigma^2))/(sigma*sqrt(2*pi))
  - label: {{標準正規分布|Standard normal}}
    formula: exp(-x^2/2)/sqrt(2*pi)
    color: gray
    lineStyle: dashed

graph:
  x: x
  yLabel: {{確率密度|Density}}

animation:
  enabled: true
  variable: x`,
	},
	{
		id: "hooke",
		category: "engineering",
		yaml: `title: {{フックの法則|Hooke's law}}
description: {{ひずみと応力の関係。縦弾性係数を変えて材料を比べる|Stress from strain, for materials of different stiffness}}
formula: sigma = E*1000*epsilon/100
label: {{応力|Stress}}
unit: MPa

variables:
  epsilon:
    label: {{ひずみ|Strain}}
    min: 0
    max: 0.2
    default: 0.1
    step: 0.005
    unit: "%"
  E:
    label: {{縦弾性係数|Young's modulus}}
    min: 10
    max: 250
    default: 206
    step: 1
    unit: GPa
    presets: [70, 110, 193, 206]

graph:
  x: epsilon
  yLabel: {{応力|Stress}}

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: epsilon`,
	},
	{
		id: "spring",
		category: "engineering",
		yaml: `title: {{ばねの荷重と変位|Coil spring load and deflection}}
description: {{圧縮コイルばねの荷重。線径・平均径・有効巻数を変えて比べる|Load on a compression spring from its wire, diameter and coils}}
formula: P = G*1000*d^4/(8*N*D^3)*x
label: {{荷重|Load}}
unit: "N"

variables:
  x:
    label: {{たわみ|Deflection}}
    min: 0
    max: 30
    default: 10
    step: 0.5
    unit: mm
  d:
    label: {{線径|Wire diameter}}
    min: 0.5
    max: 6
    default: 2
    step: 0.1
    unit: mm
  D:
    label: {{コイル平均径|Mean coil diameter}}
    min: 5
    max: 60
    default: 16
    step: 0.5
    unit: mm
  N:
    label: {{有効巻数|Active coils}}
    min: 2
    max: 20
    default: 6
    step: 0.5
  G:
    label: {{横弾性係数|Shear modulus}}
    min: 40
    max: 90
    default: 78.5
    step: 0.5
    unit: GPa
    presets: [68.5, 78.5]

graph:
  x: x
  yLabel: {{荷重|Load}}

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: x`,
	},
	{
		id: "cantilever",
		category: "engineering",
		yaml: `title: {{片持ち梁のたわみ|Cantilever deflection}}
description: {{先端に集中荷重を受ける長方形断面の片持ち梁のたわみ曲線|Shape of a rectangular cantilever with a load at its end}}
formula: y = if(x <= L, F*x^2*(3*L-x)/(6*E*1000*(b*h^3/12)), F*L^2*(3*x-L)/(6*E*1000*(b*h^3/12)))
label: {{たわみ|Deflection}}
unit: mm

variables:
  F:
    label: {{荷重|Load}}
    min: 0
    max: 1000
    default: 200
    step: 10
    unit: "N"
  L:
    label: {{荷重点までの長さ|Distance to the load}}
    min: 100
    max: 1000
    default: 500
    step: 10
    unit: mm
  b:
    label: {{断面の幅|Width}}
    min: 5
    max: 100
    default: 30
    step: 1
    unit: mm
  h:
    label: {{断面の高さ|Height}}
    min: 5
    max: 100
    default: 20
    step: 1
    unit: mm
  E:
    label: {{縦弾性係数|Young's modulus}}
    min: 10
    max: 250
    default: 206
    step: 1
    unit: GPa
    presets:
      - {value: 70, label: {{アルミ|Aluminium}}}
      - {value: 110, label: {{チタン|Titanium}}}
      - {value: 193, label: {{ステンレス|Stainless}}}
      - {value: 206, label: {{鋼|Steel}}}
  x:
    label: {{固定端からの距離|Distance from the wall}}
    min: 0
    max: 1000
    default: 500
    step: 10
    unit: mm
  delta_allow:
    label: {{許容たわみ|Allowed deflection}}
    min: 1
    max: 20
    default: 5
    step: 0.5
    unit: mm

limits:
  - label: {{許容値|Allowed}}
    value: delta_allow
    color: "#DC2626"

levels:
  - label: {{目標範囲内|On target}}
    max: delta_allow*0.5
    color: "#16A34A"
  - label: {{許容範囲内|Within the allowed value}}
    max: delta_allow
    color: "#D97706"
  - label: {{許容値超過|Above the allowed value}}
    color: "#DC2626"

graph:
  x: x
  levelFill: true
  yLabel: {{たわみ|Deflection}}

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: F`,
	},
	{
		id: "rod",
		category: "engineering",
		yaml: `title: {{丸棒の引張応力と許容応力|Tensile stress in a round bar}}
description: {{規格の直径から選び、引張応力が許容範囲(緑の範囲)に入る太さを探す|Choose a standard diameter that keeps the stress in the allowed range (green)}}
formula: sigma = F*1000/(pi/4*d^2)
label: {{引張応力|Tensile stress}}
unit: MPa

variables:
  d:
    label: {{直径|Diameter}}
    min: 10
    max: 36
    default: 20
    unit: mm
    presets: [10, 12, 16, 20, 24, 30, 36]
    presetOnly: true
  F:
    label: {{引張荷重|Load}}
    min: 1
    max: 200
    default: 40
    step: 1
    unit: kN
  sigma_y:
    label: {{降伏点|Yield stress}}
    min: 100
    max: 1000
    default: 235
    step: 5
    unit: MPa
  S:
    label: {{安全率|Safety factor}}
    min: 1
    max: 5
    default: 1.5
    step: 0.1

limits:
  - label: {{降伏点|Yield stress}}
    value: sigma_y
    color: "#D97706"
    lineStyle: solid
  - label: {{許容応力|Allowed stress}}
    value: sigma_y/S
    color: "#DC2626"

levels:
  - label: {{許容範囲内|Allowed}}
    max: {{許容応力|Allowed stress}}
    color: "#16A34A"
  - label: {{許容応力超過|Above the allowed stress}}
    max: {{降伏点|Yield stress}}
    color: "#D97706"
  - label: {{降伏点超過|Above the yield stress}}
    color: "#DC2626"

graph:
  x: d
  levelFill: true
  yLabel: {{引張応力|Tensile stress}}

display:
  formulaCollapsed: false
  thousandsSeparator: true`,
	},
	{
		id: "bolt",
		category: "engineering",
		yaml: `title: {{ボルトの引張応力|Tensile stress in a bolt}}
description: {{並目ねじの有効断面積から引張応力を求め、許容応力と比べる|Stress on a coarse thread's stress area against the allowed one}}
formula: sigma = F*1000/(pi/4*(d-0.9382*p)^2)
label: {{引張応力|Tensile stress}}
unit: MPa

variables:
  F:
    label: {{軸力|Axial load}}
    min: 0
    max: 100
    default: 15
    step: 0.5
    unit: kN
  d:
    label: {{呼び径|Nominal diameter}}
    min: 3
    max: 36
    default: 10
    step: 1
    unit: mm
    presets: [6, 8, 10, 12, 16, 20]
  p:
    label: {{ピッチ|Pitch}}
    min: 0.5
    max: 4
    default: 1.5
    step: 0.05
    unit: mm
    presets: [1, 1.25, 1.5, 1.75, 2, 2.5]
  a:
    label: {{許容応力|Allowed stress}}
    min: 50
    max: 900
    default: 400
    step: 10
    unit: MPa

reference:
  value: a
  label: {{許容応力|Allowed stress}}

graph:
  x: F
  yLabel: {{引張応力|Tensile stress}}

display:
  achievementRate: true
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: F`,
	},
	{
		id: "friction",
		category: "engineering",
		yaml: `title: {{摩擦力|Friction on a slope}}
description: {{斜面の物体に働く、滑り落とす力と最大静止摩擦力の比較|When does a body on a slope begin to slide?}}

variables:
  theta:
    label: {{斜面の角度|Slope}}
    min: 0
    max: 90
    default: 20
    step: 1
    unit: "°"
  mu:
    label: {{静止摩擦係数|Friction coefficient}}
    min: 0
    max: 1.2
    default: 0.5
    step: 0.01
    presets: [0.1, 0.2, 0.5, 0.8]
  m:
    label: {{質量|Mass}}
    min: 1
    max: 100
    default: 10
    step: 1
    unit: kg

series:
  - label: {{滑り落とす力|Force down the slope}}
    formula: m*9.80665*sin(theta*pi/180)
    unit: "N"
  - label: {{最大静止摩擦力|Greatest friction}}
    formula: mu*m*9.80665*cos(theta*pi/180)
    lineStyle: dashed
    unit: "N"

graph:
  x: theta
  yLabel: {{力|Force}}
  yUnit: "N"

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: theta`,
	},
	{
		id: "acceleration",
		category: "engineering",
		yaml: `title: {{等加速度運動|Constant acceleration}}
description: {{初速度と加速度から、時間ごとの位置と速度を求める|Position and speed over time}}

variables:
  v0:
    label: {{初速度|Initial speed}}
    min: -20
    max: 20
    default: 0
    step: 0.5
    unit: m/s
  a:
    label: {{加速度|Acceleration}}
    min: -10
    max: 10
    default: 2
    step: 0.1
    unit: m/s²
    presets: [-9.8, 1, 2, 9.8]
  t:
    label: {{時間|Time}}
    min: 0
    max: 10
    default: 5
    step: 0.1
    unit: s

series:
  - label: {{位置 (m)|Position (m)}}
    formula: v0*t+1/2*a*t^2
    unit: m
  - label: {{速度 (m/s)|Speed (m/s)}}
    formula: v0+a*t
    lineStyle: dashed
    unit: m/s

graph:
  x: t

display:
  precision: 2

animation:
  enabled: true
  variable: t
  duration: 5000`,
	},
	{
		id: "oscillation",
		category: "engineering",
		yaml: `title: {{単振動|Simple harmonic motion}}
description: {{ばねと質量から決まる固有振動の時間変化|Free vibration of a mass on a spring}}
formula: x = A*cos(sqrt(k/m)*t)
label: {{変位|Displacement}}
unit: mm

variables:
  A:
    label: {{振幅|Amplitude}}
    min: 0
    max: 50
    default: 20
    step: 1
    unit: mm
  k:
    label: {{ばね定数|Spring constant}}
    min: 1
    max: 200
    default: 40
    step: 1
    unit: N/m
  m:
    label: {{質量|Mass}}
    min: 0.1
    max: 10
    default: 1
    step: 0.1
    unit: kg
  t:
    label: {{時間|Time}}
    min: 0
    max: 5
    default: 0
    step: 0.01
    unit: s

graph:
  x: t
  yLabel: {{変位|Displacement}}

display:
  precision: 3

animation:
  enabled: true
  variable: t
  duration: 5000`,
	},
	{
		id: "damped",
		category: "engineering",
		yaml: `title: {{減衰振動|Damped vibration}}
description: {{減衰比を変えて、振動が収まる様子を見る（ζ < 1）|How the damping ratio settles the vibration (ζ < 1)}}

variables:
  zeta:
    label: {{減衰比|Damping ratio}}
    min: 0
    max: 0.99
    default: 0.1
    step: 0.01
    presets: [0.02, 0.1, 0.3, 0.7]
  omega:
    label: {{固有角振動数|Natural frequency}}
    min: 1
    max: 20
    default: 6
    step: 0.5
    unit: rad/s
  A:
    label: {{初期変位|Initial displacement}}
    min: 0
    max: 20
    default: 10
    step: 0.5
    unit: mm
  t:
    label: {{時間|Time}}
    min: 0
    max: 5
    default: 0.5
    step: 0.01
    unit: s

series:
  - label: {{変位|Displacement}}
    formula: A*exp(-zeta*omega*t)*(cos(omega*sqrt(1-zeta^2)*t)+zeta/sqrt(1-zeta^2)*sin(omega*sqrt(1-zeta^2)*t))
    unit: mm
  - label: {{包絡線|Envelope}}
    formula: A/sqrt(1-zeta^2)*exp(-zeta*omega*t)
    color: gray
    lineStyle: dashed
    unit: mm

graph:
  x: t
  yLabel: {{変位|Displacement}}
  yUnit: mm
  points: 600

display:
  precision: 3

animation:
  enabled: true
  variable: t
  duration: 5000`,
	},
	{
		id: "resonance",
		category: "engineering",
		yaml: `title: {{共振特性|Resonance}}
description: {{振動数比と減衰比から求める、強制振動の振幅倍率|How much a driven vibration is magnified}}
formula: M = 1/sqrt((1-r^2)^2+(2*zeta*r)^2)
label: {{振幅倍率|Magnification}}

variables:
  r:
    label: {{振動数比 ω/ωₙ|Frequency ratio ω/ωₙ}}
    min: 0
    max: 3
    default: 0.8
    step: 0.01
    presets: [0.5, 1, 1.41, 2]
  zeta:
    label: {{減衰比|Damping ratio}}
    min: 0.02
    max: 1
    default: 0.1
    step: 0.01
    presets: [0.05, 0.1, 0.2, 0.5, 0.71]

reference:
  value: 1
  label: {{静的なたわみ|Static deflection}}

graph:
  x: r
  yLabel: {{振幅倍率|Magnification}}
  points: 600

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: r`,
	},
	{
		id: "expansion",
		category: "engineering",
		yaml: `title: {{熱膨張|Thermal expansion}}
description: {{温度変化による部品の伸び。材料ごとの線膨張係数で比べる|How much a part grows with temperature}}
formula: DeltaL = alpha*10^(-6)*L*DeltaT
label: {{伸び|Growth}}
unit: mm

variables:
  L:
    label: {{元の長さ|Length}}
    min: 10
    max: 3000
    default: 1000
    step: 10
    unit: mm
  DeltaT:
    label: {{温度変化|Temperature change}}
    min: -100
    max: 300
    default: 50
    step: 1
    unit: K
  alpha:
    label: {{線膨張係数|Expansion coefficient}}
    min: 0.5
    max: 30
    default: 11.8
    step: 0.1
    unit: "×10⁻⁶/K"
    presets: [11.8, 17.3, 23.6]

graph:
  x: DeltaT
  yLabel: {{伸び|Growth}}

display:
  precision: 4

animation:
  enabled: true
  variable: DeltaT`,
	},
	{
		id: "cooling",
		category: "engineering",
		yaml: `title: {{ニュートンの冷却則|Newton's law of cooling}}
description: {{物体の温度が周囲の温度に近づいていく様子|A body's temperature nears that of its surroundings}}
formula: T = Ta+(T0-Ta)*exp(-k*t)
label: {{温度|Temperature}}
unit: "°C"

variables:
  T0:
    label: {{初期温度|Initial temperature}}
    min: 0
    max: 300
    default: 90
    step: 1
    unit: "°C"
  Ta:
    label: {{周囲温度|Surroundings}}
    min: -20
    max: 50
    default: 20
    step: 1
    unit: "°C"
  k:
    label: {{冷却定数|Cooling constant}}
    min: 0.005
    max: 0.5
    default: 0.05
    step: 0.005
    unit: 1/min
  t:
    label: {{経過時間|Time}}
    min: 0
    max: 120
    default: 15
    step: 1
    unit: min

reference:
  value: Ta
  label: {{周囲温度|Surroundings}}

graph:
  x: t
  yLabel: {{温度|Temperature}}

display:
  error: true
  precision: 1

animation:
  enabled: true
  variable: t
  duration: 6000`,
	},
];

// What "new simulation" starts from.
const STARTER = `title: {{新しいシミュレーション|New simulation}}
formula: a*x^2

variables:
  x:
    min: -5
    max: 5
    default: 1
    step: 0.1
  a:
    label: {{係数|Coefficient}}
    min: -3
    max: 3
    default: 1
    step: 0.1

graph:
  x: x`;

export function localizeYaml(yaml: string, language: Language = getLanguage()): string {
	return yaml.replace(/\{\{([^|{}]*)\|([^{}]*)\}\}/g, (_match, ja: string, en: string) => {
		const text = language === "ja" ? ja : en;
		// Quoted only where YAML would read the text as something else.
		return /[:#]|^[-?@`"'%&*!|>[\]{},]|^$/.test(text) ? JSON.stringify(text) : text;
	});
}

export function starterSimulation(): string {
	return localizeYaml(STARTER);
}

export function builtinSimulations(language?: Language): SimulationTemplate[] {
	return BUILTINS.map(({ id, category, yaml }) => describe(id, category, true, localizeYaml(yaml, language)));
}

function describe(id: string, category: SimulationCategory, builtin: boolean, source: string): SimulationTemplate {
	const raw = readRaw(source) ?? {};
	const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");
	return { id, category, builtin, title: text(raw.title), description: text(raw.description), source };
}

export class SimulationTemplateStore {
	constructor(
		private readonly user: () => UserSimulation[],
		private readonly setUser: (list: UserSimulation[]) => void,
		private readonly save: () => Promise<void>
	) {}

	all(): SimulationTemplate[] {
		const own = this.user().filter((each) => typeof each?.id === "string" && typeof each.source === "string");
		return [...builtinSimulations(), ...own.map((each) => describe(each.id, "custom", false, each.source))];
	}

	search(text: string, category?: string): SimulationTemplate[] {
		const words = text.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
		return this.all().filter((template) => {
			const found = `${template.title} ${template.description} ${template.source}`.normalize("NFKC").toLowerCase();
			return (!category || template.category === category) && words.every((word) => found.includes(word));
		});
	}

	async add(source: string): Promise<SimulationTemplate> {
		const entry = { id: newId(), source: source.replace(/\s+$/, "") };
		this.setUser([...this.user(), entry]);
		await this.save();
		return describe(entry.id, "custom", false, entry.source);
	}

	async update(id: string, source: string) {
		this.setUser(this.user().map((each) => (each.id === id ? { ...each, source: source.replace(/\s+$/, "") } : each)));
		await this.save();
	}

	async remove(id: string) {
		this.setUser(this.user().filter((each) => each.id !== id));
		await this.save();
	}

	// A copy under a name of its own.
	async duplicate(template: SimulationTemplate, suffix: string): Promise<SimulationTemplate> {
		const raw = readRaw(template.source);
		return this.add(raw ? updateYaml(template.source, { ...raw, title: `${parseSimulation(template.source).title}${suffix}` }) : template.source);
	}
}
