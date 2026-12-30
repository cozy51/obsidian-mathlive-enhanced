# シミュレーションのサンプル

このファイルを Obsidian の保管庫にコピーして開くと、すべてのブロックがそのまま動きます(MathLive Enhanced 1.2.0 以降)。
スライダーを動かしてもこのノートは書き換わりません。

## ネイピア数の収束

n を大きくすると e = 2.718281828… に近づきます。n = 1 で 2、n = 10 で 2.593742460、n = 1000000 で 2.718280469 です。

```simulation
title: ネイピア数の収束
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
  precision: 9
```

## 分割複利と連続複利

2 つの数式を 1 つのグラフで比べます。▶ で時間が進みます。

```simulation
title: 分割複利と連続複利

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
  duration: 5000
```

## ばねの荷重(目標値との比較)

```simulation
title: ばねの荷重
description: たわみを変えて、目標の荷重になる位置を探す
formula: F = k*x
label: 荷重
unit: N
variables:
  k: {label: ばね定数, min: 1, max: 50, default: 12, step: 0.5, unit: N/mm}
  x: {label: たわみ, min: 0, max: 30, default: 10, step: 0.1, unit: mm}
reference:
  value: 200
  label: 目標荷重
graph:
  x: x
display:
  error: true
  achievementRate: true
```

## 丸棒の引張応力(許容値の線とプリセットのみの変数)

```simulation
title: 丸棒の引張応力と許容応力
description: 規格の直径から選び、引張応力が許容範囲(緑)に入る太さを探す
formula: sigma = F*1000/(pi/4*d^2)
label: 引張応力
unit: MPa

variables:
  d:
    label: 直径
    min: 10
    max: 36
    default: 20
    unit: mm
    presets: [10, 12, 16, 20, 24, 30, 36]
    presetOnly: true
  F:
    label: 引張荷重
    min: 1
    max: 200
    default: 40
    step: 1
    unit: kN
  sigma_y:
    label: 降伏点
    min: 100
    max: 1000
    default: 235
    step: 5
    unit: MPa
  S:
    label: 安全率
    min: 1
    max: 5
    default: 1.5
    step: 0.1

limits:
  - label: 降伏点
    value: sigma_y
    color: "#D97706"
    lineStyle: solid
  - label: 許容応力
    value: sigma_y/S
    color: "#DC2626"
    fill: below

levels:
  - label: 許容範囲内
    max: 許容応力
    color: "#16A34A"
  - label: 許容応力超過
    max: 降伏点
    color: "#D97706"
  - label: 降伏点超過
    color: "#DC2626"

graph:
  x: d
  yLabel: 引張応力

display:
  formulaCollapsed: false
  thousandsSeparator: true
```

## プリセットの名称と計算結果の判定

材質のボタンを押すと、次のように変わります。

| 材質 | 結果 | 判定名 | 結果・マーカー・縦線と、その背景の色 |
| --- | --- | --- | --- |
| 鋼 206 / ステンレス 193 | 5.057 / 5.397 mm | 目標範囲内 | 緑 |
| チタン 110 | 9.47 mm | 許容範囲内 | オレンジ |
| アルミ 70 | 14.88 mm | 許容値超過 | 赤 |

```simulation
title: 動作確認：プリセットの名称と判定
description: 材質を選ぶと、判定名・結果の色・グラフの現在値マーカーが一緒に変わる
formula: F*L^3/(3*E*1000*I)
label: 先端のたわみ
unit: mm

variables:
  E:
    label: 縦弾性係数
    min: 10
    max: 250
    default: 206
    step: 1
    unit: GPa
    presets:
      - value: 70
        label: アルミ
      - value: 110
        label: チタン
      - value: 193
        label: ステンレス
      - value: 206
        label: 鋼
  L:
    label: 長さ
    min: 100
    max: 1000
    default: 500
    step: 10
    unit: mm
  F:
    label: 荷重
    min: 0
    max: 1000
    default: 500
    step: 10
    unit: "N"
  I:
    label: 断面二次モーメント
    min: 1000
    max: 100000
    default: 20000
    step: 1000
    unit: mm^4
  delta_allow:
    label: 許容たわみ
    min: 1
    max: 30
    default: 12
    step: 0.5
    unit: mm

limits:
  - label: 許容値
    value: delta_allow
    color: "#DC2626"

levels:
  - label: 目標範囲内
    max: delta_allow*0.5
    color: "#16A34A"
  - label: 許容範囲内
    max: delta_allow
    color: "#D97706"
  - label: 許容値超過
    color: "#DC2626"

graph:
  x: L
  levelFill: true
  xLabel: 長さ
  yLabel: たわみ
```

## 減衰振動

```simulation
title: 減衰振動
formula: A*exp(-zeta*omega*t)*cos(omega*sqrt(1-zeta^2)*t)
label: 変位
unit: mm
variables:
  t: {label: 時間, min: 0, max: 10, default: 0, step: 0.01, unit: s}
  A: {label: 振幅, min: 1, max: 20, default: 10, unit: mm}
  zeta: {label: 減衰比, min: 0, max: 0.95, default: 0.1, step: 0.01}
  omega: {label: 固有角振動数, min: 1, max: 20, default: 6, unit: rad/s}
graph:
  x: t
animation:
  variable: t
  duration: 10000
  loop: false
```

## 条件で変わる式(荷重の切り替え)

```simulation
title: 段階的な荷重
formula: "if(x < a, k*x, k*a + 0.2*k*(x - a))"
variables:
  x: {label: 変位, min: 0, max: 20, default: 8, step: 0.1, unit: mm}
  a: {label: 切り替わる変位, min: 1, max: 15, default: 10, step: 0.5, unit: mm}
  k: {label: 剛性, min: 1, max: 100, default: 20, unit: N/mm}
unit: N
graph:
  x: x
```

