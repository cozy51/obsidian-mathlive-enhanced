<!-- このファイルは src/simulation/spec.ts などから自動生成しています。直接編集せず、`npx vitest run -u` で更新してください。 -->

# シミュレーションの YAML 仕様

`simulation` コードブロックに書く YAML の仕様です。プラグインの検証処理と「AI用コンテキスト」も、同じ定義を使っています。操作方法は [ユーザーマニュアル](user-manual.md#6-シミュレーション) を参照してください。

## YAML の仕様

- 字下げは半角スペース 2 つ。タブは使えない。
- 数値の項目には `2*pi` のような定数の式も書ける。
- `: ` や ` #` を含む値、`%` `|` `[` `{` `*` `&` `!` `@` `-` などの記号で始まる値は `"…"` で囲む(例: `unit: "%"`)。
- 変数名は英字かギリシャ文字で始め、文字・数字・`_` だけを使う(例: `k`, `omega_n`, `sigma`)。`pi` と関数名は使えない。日本語の名前は `label` に書く。
- `x0` と `x_0`、`omega` と `ω` は同じ変数になる。
- 数式で使う変数はすべて `variables` に定義する。固定の値は、数式に直接書くか変数にする。

### 最上位の項目

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `title` | 文字 | なし | タイトル |
| `description` | 文字 | なし | 説明(1〜2 文) |
| `formula` | 数式 | series があれば省略可 | 主となる数式。formula と series の少なくとも一方が必須 |
| `label` | 文字 | なし | formula の結果の名前 |
| `unit` | 文字 | なし | 結果の単位。series と縦軸の単位の既定値にもなる |
| `variables` | 設定のまとまり | **必須** | 変数。「変数名: 設定」の形で最大 30 個 |
| `series` | 一覧 | なし | 比較する数式の一覧。最大 12 個 |
| `reference` | 設定のまとまり | なし | 結果と比べる基準値 |
| `limits` | 一覧 | なし | 許容値・規格値・目標値の一覧。グラフに水平線で示す。最大 12 個 |
| `levels` | 一覧 | なし | 計算結果の意味付け。しきい値で分類し、名称と色で示す。最大 12 個 |
| `graph` | 設定のまとまり | なし | グラフの設定。graph: false で非表示 |
| `display` | 設定のまとまり | なし | 表示する項目と桁数 |
| `animation` | 設定のまとまり | なし | アニメーション。書いたときだけ有効 |
| `collapsed` | true / false | `false` | 最初から折りたたむ |

### variables: 変数ごとの設定

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `name` | 文字 | なし | variables を一覧(- name: x)で書くときの変数名。通常は使わない |
| `label` | 文字 | 変数名 | 表示名 |
| `min` | 数値 | 自動 | 最小値 |
| `max` | 数値 | 自動 | 最大値。min より大きくする |
| `default` | 数値 | `min` | 初期値。min〜max の範囲内にする |
| `step` | 数値 | 範囲の約 1/100 | 刻み幅。0 より大きくする |
| `unit` | 文字 | なし | 単位。表示だけで、換算はしない |
| `digits` | 整数 (0〜12) | 自動 | 変数の値の小数点以下の桁数 |
| `integer` | true / false | `false` | 整数だけにする |
| `scale` | `linear` / `logarithmic` | `linear` | スライダーの目盛り。logarithmic は min が 0 より大きいときだけ |
| `presets` | 数値、または {value, label} の一覧 | なし | ワンタップで選べる値。例: [1, 10, 100]。名称を付ける項目は {value, label} で書く。min〜max の範囲内で最大 24 個 |
| `presetOnly` | true / false | `false` | true なら、スライダー・数値入力・アニメーションのすべてで presets の値だけを使う(step は無視)。presets が必須で、default も presets の値にする |
| `control` | `both` / `slider` / `input` | `both` | 操作方法。両方・スライダーのみ・数値入力のみ |

### variables の presets: 名称を付けるプリセット

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `value` | 数値 | **必須** | 値 |
| `label` | 文字 | なし | 名称(材質名・規格名など)。短くする。ボタンと、同じ値のときの現在値に出る |

- 材質名や規格名を表示したいときに使う。例: `presets: [{value: 70, label: アルミ}, {value: 193, label: ステンレス}, {value: 206, label: 鋼}, 210]`。名称のない数値も混ぜられる。

### series: 比較する数式ごとの設定

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `label` | 文字 | 数式 1 など | 凡例に出る名前 |
| `formula` | 数式 | **必須** | 数式 |
| `unit` | 文字 | 全体の unit | 結果の単位 |
| `type` | `line` / `scatter` / `bar` / `step` | `line` | グラフの種類。順に折れ線・散布図・棒・階段状。bar は最大 60 本 |
| `color` | 色 | 自動 | 線の色。"#009688" のように必ず引用符で囲む |
| `lineStyle` | `solid` / `dashed` / `dotted` | `solid` | 実線・破線・点線 |
| `lineWidth` | 数値 (0.5〜8) | `3` | 線の太さ |

### reference: 基準値

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `value` | 数式 | **必須** | 基準値。数値・定数(e, pi)・変数を使った数式 |
| `label` | 文字 | なし | 基準値の名前 |

### limits: 許容値・規格値(グラフの水平線と許容範囲)

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `label` | 文字 | 規格値1 など | 線の名前。値とともにグラフに出る |
| `value` | 数式 | **必須** | 値。数値、または変数を使った数式。単位は縦軸と同じ。数式は変数の現在値で計算し、横軸の変数を使っても水平線になる |
| `color` | 色 | 赤 | 線の色。"#009688" のように必ず引用符で囲む |
| `lineStyle` | `solid` / `dashed` / `dotted` | `dashed` | 実線・破線・点線 |
| `lineWidth` | 数値 (0.5〜8) | `2` | 線の太さ |
| `fill` | `none` / `below` / `above` | `none` | 許容範囲の塗りつぶし。`below` は線より下、`above` は線より上を許容範囲とし、すべてを同時に満たす範囲だけを薄い緑で塗る。`none` は線だけ |

- 上限規制: `- {label: 許容上限, value: 0.5, fill: below}` は 0.5 以下を塗る。
- 下限規制: `- {label: 必要安全率, value: 1.5, fill: above}` は 1.5 以上を塗る。
- 上下限規制: `- {label: 許容上限, value: 10.2, fill: below}` と `- {label: 許容下限, value: 9.8, fill: above}` を並べると、9.8〜10.2 だけを塗る。
- 許容値と目標値の併用: `- {label: 許容たわみ量, value: delta_allow, fill: below}` と `- {label: 設計目標値, value: delta_allow*0.5, color: "#16A34A"}` では、目標値は線だけになる。
- `below` が複数なら最も小さい値以下、`above` が複数なら最も大きい値以上になる。下限が上限より大きいとき、または計算できない条件があるときは塗らずに警告を出す。
- `fill` を省略すると水平線だけになる。

### levels: 計算結果の判定(判定名と色分け)

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `label` | 文字 | なし | 名称。計算結果の横に出る |
| `max` | 数値・数式・limits や reference の label | なし | 結果がこの値以下のときに当てはまる |
| `min` | 数値・数式・limits や reference の label | なし | 結果がこの値以上のときに当てはまる |
| `color` | 色 | 通常の文字色 | 結果の文字とグラフの現在位置の色。"#16A34A" のように必ず引用符で囲む |

- 判定・合否・OK/NG・色分けの要求には、最上位の `levels` を使う。結果の横の判定名、結果の文字の色、グラフの現在値マーカーと縦線の色がすべて連動する。`graph` に `levelFill: true` を書くと、グラフの背景も同じ条件と色で塗り分ける。同じ条件をほかの場所に書く必要はない。`limits` は線と塗りつぶしだけで、結果の色は変えない。`levels` がないと、許容値を超えても結果は通常の色(緑)のまま。
- 条件は `max`(以下)と `min`(以上)だけで書く。`value`・`condition`・`when`・`name` などの項目や、`"<= 5"` のような比較の式は使えない。
- 上から順に調べ、最初に当てはまった項目を使う。`max` と `min` を両方書くと、両方を満たすとき。どちらもちょうどの値を含む。どちらも省略できるのは最後の項目だけで、「それ以外」を表す。
- 小さいほどよい量: `- {label: 目標範囲内, max: delta_allow*0.5, color: "#16A34A"}`、`- {label: 許容範囲内, max: delta_allow, color: "#D97706"}`、`- {label: 許容値超過, color: "#DC2626"}` の順に並べる。
- 大きいほどよい量(安全率など): `- {label: 十分, min: 1.5, color: "#16A34A"}`、`- {label: 不足, color: "#DC2626"}`。
- 範囲内だけがよい量: `- {label: 適正, min: 9.8, max: 10.2, color: "#16A34A"}`、`- {label: 範囲外, color: "#DC2626"}`。
- `levels` があるときの塗りつぶしは `levelFill: true` で行い、`limits` には `fill` を書かない(線だけにする)。`color` のない項目と、計算できない範囲は塗らない。
- `limits` や `reference` に同じ値があるときは、その `label` だけを書いて再利用できる(例: `max: 許容応力`。`許容応力*0.5` のような式の中では使えない)。線・塗りつぶしと判定の値がそろう。
- すべての数式の結果に同じ条件を使う。意味や単位の違う数式が混ざるときは使わない。

### graph: グラフ

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `enabled` | true / false | `true` | グラフを表示する |
| `x` | 変数名 | アニメーションの変数、なければ最初の変数 | 横軸にする変数 |
| `type` | `line` / `scatter` / `bar` / `step` | `line` | formula の線の設定。グラフの種類。順に折れ線・散布図・棒・階段状。bar は最大 60 本 |
| `color` | 色 | 自動 | formula の線の設定。線の色。"#009688" のように必ず引用符で囲む |
| `lineStyle` | `solid` / `dashed` / `dotted` | `solid` | formula の線の設定。実線・破線・点線 |
| `lineWidth` | 数値 (0.5〜8) | `3` | formula の線の設定。線の太さ |
| `xScale` | `linear` / `logarithmic` | 横軸の変数の scale | 横軸の目盛り。logarithmic は範囲が 0 より大きいときだけ |
| `yScale` | `linear` / `logarithmic` | `linear` | 縦軸の目盛り。logarithmic は範囲が 0 より大きいときだけ |
| `xLabel` | 文字 | 横軸の変数の label | 横軸の名前 |
| `yLabel` | 文字 | なし | 縦軸の名前 |
| `xUnit` | 文字 | 横軸の変数の unit | 横軸の単位 |
| `yUnit` | 文字 | 全体の unit | 縦軸の単位 |
| `xMin` | 数値 | 横軸の変数の min | 横軸の最小値 |
| `xMax` | 数値 | 横軸の変数の max | 横軸の最大値 |
| `yMin` | 数値 | 自動 | 縦軸の最小値 |
| `yMax` | 数値 | 自動 | 縦軸の最大値 |
| `height` | 数値 (120〜1200) | `260` | 高さ(px) |
| `points` | 整数 (2〜2000) | `300` | 描画点数 |
| `legend` | true / false | 数式が 2 つ以上なら true | 凡例を表示する |
| `grid` | true / false | `true` | グリッドを表示する |
| `referenceLine` | true / false | reference があれば true | 基準値の線を表示する |
| `currentPoint` | true / false | `true` | 現在の値の点を表示する |
| `currentLine` | true / false | `true` | 現在の値の縦線を表示する |
| `levelFill` | true / false | `false` | true なら、`levels` の判定範囲を判定色の薄い色で縦軸方向に塗り分け、範囲の中に判定名を出す。`limits` の `fill` は使わない |
| `zoom` | true / false | `true` | 拡大・縮小できるようにする |

### display: 表示項目と表示精度

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `title` | true / false | `true` | タイトル |
| `description` | true / false | `true` | 説明 |
| `formula` | true / false | `true` | 数式 |
| `substitution` | true / false | `true` | 値を代入した数式 |
| `controls` | true / false | `true` | 変数の操作 |
| `presets` | true / false | `true` | プリセット |
| `result` | true / false | `true` | 計算結果 |
| `reference` | true / false | `true` | 基準値 |
| `error` | true / false | `false` | 基準値との差 |
| `relativeError` | true / false | `false` | 相対誤差 |
| `achievementRate` | true / false | `false` | 到達率 |
| `graph` | true / false | `true` | グラフ |
| `reset` | true / false | `true` | 初期化ボタン |
| `animation` | true / false | `true` | アニメーション操作 |
| `formulaCollapsed` | true / false | `false` | 数式と代入式を最初は折りたたむ。クリックで開ける |
| `thousandsSeparator` | true / false | `false` | 計算結果とグラフの数値を 14,207 のように 3 桁ごとに区切る |
| `precision` | 整数 (0〜15) | プラグインの設定 | 計算結果の桁数 |
| `precisionMode` | `decimals` / `significant` | `decimals` | 桁数の数え方。小数点以下・有効数字 |

### animation: アニメーション

| 項目 | 型・使える値 | 省略時 | 内容 |
| --- | --- | --- | --- |
| `enabled` | true / false | `true` | アニメーションを使う |
| `variable` | 変数名 | graph.x、なければ最初の変数 | 動かす変数。通常は graph.x と同じにする |
| `duration` | 数値 (200〜600000) | `5000` | 端から端までの時間(ミリ秒) |
| `loop` | true / false | `true` | くり返す |
| `speed` | 数値 (0.05〜16) | `1` | 再生速度の倍率 |

## 数式・関数の仕様

- `y = a*x^2` のように左辺に名前を書ける。ただし、その名前をほかの数式から使うことはできない。
- 掛け算は `k*x` と書く。`kx` は「kx」という 1 つの変数になる。
- 角度はラジアン。度の変数を使うときは `sin(theta*pi/180)` のように換算する。
- 単位は表示だけで、自動では換算しない。GPa と MPa、mm と m などの換算は数式の中に書く。
- 条件は `if( , , )` で書く。`? :` は YAML の `: ` と紛らわしいので使わない。
- ゼロ除算・定義域外・桁あふれの点は計算できず、グラフの線が切れる。
- 1 つの数式は 2000 文字まで。
- LaTeX(`'\frac{a}{b}'`。必ず `'…'` で囲む)も読めるが、下の文字の書き方が確実。

### 演算子と定数

| 書き方 | 内容 |
| --- | --- |
| `a + b - c` | 足し算・引き算 |
| `a * b / c` | 掛け算・割り算。左から順に計算 |
| `x^2` | 累乗。-x^2 は -(x^2) |
| `2(x + 1)` | 掛け算の省略。1/2x は 1/(2x) になるので、* を省略しない方が確実 |
| `n!` | 階乗 |
| `x < a` | 比較。< <= > >= == != が使える。条件の中で使う |
| `pi` | 円周率 |
| `e` | ネイピア数。同じ名前の変数を定義すると変数になる |

### 関数(これ以外は使えない)

| 書き方 | 内容 |
| --- | --- |
| `sin(x)` | 正弦(角度はラジアン) |
| `cos(x)` | 余弦(ラジアン) |
| `tan(x)` | 正接(ラジアン) |
| `asin(x)` | 逆正弦。結果はラジアン |
| `acos(x)` | 逆余弦。結果はラジアン |
| `atan(x)` | 逆正接。結果はラジアン |
| `atan2(y, x)` | 点 (x, y) の角度(ラジアン) |
| `sinh(x)` | 双曲線正弦 |
| `cosh(x)` | 双曲線余弦 |
| `tanh(x)` | 双曲線正接 |
| `exp(x)` | e の x 乗 |
| `ln(x)` | 自然対数(x > 0) |
| `log(x), log(x, a)` | 常用対数、a を底とする対数(x > 0)。自然対数ではない |
| `log2(x)` | 2 を底とする対数(x > 0) |
| `sqrt(x)` | 平方根(x ≧ 0) |
| `cbrt(x)` | 立方根 |
| `root(x, n)` | n 乗根 |
| `abs(x)` | 絶対値 |
| `floor(x)` | 切り捨て |
| `ceil(x)` | 切り上げ |
| `round(x)` | 四捨五入 |
| `sign(x)` | 符号(-1, 0, 1) |
| `mod(a, b)` | a を b で割った余り |
| `factorial(n)` | 階乗。n! とも書ける |
| `min(a, b, c)` | 最小値 |
| `max(a, b, c)` | 最大値 |
| `if(x < a, b, c)` | 条件が成り立てば b、そうでなければ c |
| `if(x > 0 and x < a, b, c)` | かつ |
| `if(x < 0 or x > a, b, c)` | または |
| `if(not x > a, b, c)` | 否定 |
| `sum(1/k, k, 1, n)` | 総和。式, 動かす文字, 始まり, 終わり。最大 20000 項 |
| `integral(t^2, t, a, b)` | 数値積分。式, 積分変数, 下端, 上端 |
| `diff(x^2, x)` | その点での微分係数。式, 変数 |

## 記述例

### ネイピア数の収束

```yaml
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

animation:
  variable: n
  duration: 6000

display:
  formula: true
  result: true
  error: true
  relativeError: true
  achievementRate: true
  precision: 9
```

### 分割複利と連続複利

```yaml
title: 分割複利と連続複利
description: 年率 100 % を n 回に分けて複利計算した金額と、連続複利の比較

variables:
  n:
    label: 分割回数
    min: 1
    max: 365
    default: 4
    integer: true
    scale: logarithmic
    presets: [1, 2, 4, 12, 365]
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

### 片持ち梁のたわみ

```yaml
title: 片持ち梁のたわみ
description: 先端に集中荷重を受ける長方形断面の片持ち梁のたわみ曲線
formula: y = if(x <= L, F*x^2*(3*L-x)/(6*E*1000*(b*h^3/12)), F*L^2*(3*x-L)/(6*E*1000*(b*h^3/12)))
label: たわみ
unit: mm

variables:
  F:
    label: 荷重
    min: 0
    max: 1000
    default: 200
    step: 10
    unit: "N"
  L:
    label: 荷重点までの長さ
    min: 100
    max: 1000
    default: 500
    step: 10
    unit: mm
  b:
    label: 断面の幅
    min: 5
    max: 100
    default: 30
    step: 1
    unit: mm
  h:
    label: 断面の高さ
    min: 5
    max: 100
    default: 20
    step: 1
    unit: mm
  E:
    label: 縦弾性係数
    min: 10
    max: 250
    default: 206
    step: 1
    unit: GPa
    presets:
      - {value: 70, label: アルミ}
      - {value: 110, label: チタン}
      - {value: 193, label: ステンレス}
      - {value: 206, label: 鋼}
  x:
    label: 固定端からの距離
    min: 0
    max: 1000
    default: 500
    step: 10
    unit: mm
  delta_allow:
    label: 許容たわみ
    min: 1
    max: 20
    default: 5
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
  x: x
  levelFill: true
  yLabel: たわみ

display:
  precision: 4
  precisionMode: significant

animation:
  enabled: true
  variable: F
```

### 丸棒の引張応力と許容応力

```yaml
title: 丸棒の引張応力と許容応力
description: 規格の直径から選び、引張応力が許容範囲(緑の範囲)に入る太さを探す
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
  levelFill: true
  yLabel: 引張応力

display:
  formulaCollapsed: false
  thousandsSeparator: true
```
