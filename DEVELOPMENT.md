# 開発者向けドキュメント / Development

## 必要なもの

- Node.js 22 以上(CI は 22.x)
- npm
- UI テストを Linux の画面なし環境で動かす場合は `xvfb-run`

## セットアップ

```bash
npm install
```

保管庫にシンボリックリンクを作って、ビルド結果を直接読み込ませます。

```bash
npm run link-vault -- "/path/to/YourVault"
```

```bash
npm run dev
```

`/path/to/YourVault/.obsidian/plugins/mathlive-enhanced` がこのリポジトリを指すリンクになります。保管庫で「MathLive Enhanced」を有効にし、再ビルド後はプラグインを再読み込みしてください(Hot Reload プラグインも使えます)。

## スクリプト

| コマンド | 内容 |
| --- | --- |
| `npm run build` | 本番ビルド(`main.js` を生成) |
| `npm run dev` | 開発ビルド(監視モード) |
| `npm run lint` | 型チェック(tsc)と ESLint(Obsidian 公式ルール `eslint-plugin-obsidianmd`、警告 0 件) |
| `npm test` | ユニットテスト(Vitest) |
| `npm run test:e2e` | ビルド後、実物の Obsidian(Linux AppImage)を起動して UI テスト(Playwright) |
| `npm run check:offline` | `main.js` にネットワーク通信につながるコードがないか検査 |
| `npm run check:mobile` | Electron なし(モバイル相当)で `main.js` が読み込めるか検査 |

UI テストは初回に Obsidian の AppImage を `.obsidian-cache/` にダウンロードします(`OBSIDIAN_VERSION` で版を指定、既定 1.14.5)。スクリーンショットは `test-results/screenshots/` に保存されます。

## 構成

```
src/
  main.ts                    プラグイン本体: コマンド、メニュー、リボン、設定の読み書き、各機能の接続
  settings.ts                設定の型・既定値・検証(normalizeSettings)・元プラグインからの取り込み
  host.ts                    UI から見たプラグインのインターフェース
  i18n/                      多言語対応
    index.ts                 t()、言語の判定(自動/日本語/English)
    locales/en.ts, ja.ts     文言リソース(キーは型で一致を保証)
  latex/
    math-ranges.ts           ノート中の $…$ / $$…$$ の検出(コード・エスケープ・Obsidian の規則に準拠)
    note-ops.ts              数式の置換・変換・複製・削除・挿入(テキスト変更として計算)
    validate.ts              LaTeX の構造チェック(括弧・\left\right・環境など)
    line-breaks.ts           複数行数式の変換(元プラグインから)
    mathjax-latex.ts         MathJax 向け LaTeX 変換(元プラグインから)
  mathlive/
    shared.ts                MathLive の遅延読み込み・フォント登録・仮想キーボード(元プラグインから)
    fonts.ts                 同梱フォント(woff2 をバンドルに内包、通信なし)
    l10n.ts                  MathLive 自体の UI の日本語化と工学用キーボード
  editor/
    live-preview-widgets.ts  ライブプレビューのノート内エディタ(元プラグインの CodeMirror 拡張を改修)
    click-handlers.ts        閲覧モード/ソースモード/Obsidian 表示モードのクリックで編集
    edit-target.ts           編集対象(エディタ上の数式/閲覧モードのファイル上の数式)の書き戻し
    shorthands.ts            短縮入力(元プラグインから)
  calc/                      計算(Mathcad 型)。Obsidian に依存しない純粋な関数(ui/ と note-renderer.ts 以外)
    latex-parser.ts          LaTeX → 構文木(トークナイザ + 再帰下降パーサ、変数名の規則、未対応機能の判定)
    evaluate.ts              構文木の評価(単位・次元・ゼロ除算・定義域のチェック)
    mathjs.ts                math.js の必要部分だけのインスタンス
    units.ts                 単位の読み取り(許可リスト方式)、換算、次元、表示単位の決定
    format.ts                有効数字 / 小数点以下の桁数での表示
    calc-block.ts            ```mle-calc``` ブロックの読み書き
    note-model.ts            ノート全体の計算(数式と計算ブロックの対応、定義の解決、循環参照の検出)
    note-ops.ts              計算ブロックの追加・更新・削除(テキスト変更として計算)
    template-hints.ts        テンプレートの変数の説明・単位を計算に使う
    note-renderer.ts         ノート上の計算ブロックの表示と書き戻し(Obsidian 依存)
  simulation/                シミュレーション(```simulation``` ブロック)。Obsidian に依存しない純粋な関数
    expression.ts            文字の数式と LaTeX → 構文木、構文木 → LaTeX / 文字(LaTeX は calc/latex-parser.ts を共用)
    compile.ts               構文木 → 関数(クロージャの組み立て。桁落ちを避ける変形、計算量の上限)
    spec.ts                  YAML の全設定項目の表(型・既定値・制約・説明)。検証・AI 用コンテキスト・仕様書の元
    ai-context.ts            AI に渡すコンテキストと docs/simulation-yaml.md の文章
    pasted.ts                AI の回答から YAML を取り出す
    config.ts                YAML → 設定(既定値・検証・行番号つきの問題)
    yaml.ts                  設定の書き戻し(変わった行だけ。コメント・順序・未知の設定を保持)
    blocks.ts                ノート中のブロックの検出と置き換え(テキスト変更として計算)
    model.ts                 現在の値、結果、誤差、曲線の計算
    plot.ts                  目盛り・軸の範囲・標本点・CSV
    templates.ts             組み込みテンプレート(19 種)と登録したもの
  favorites/store.ts         お気に入りの保存・検索・並べ替え・JSON 入出力
  templates/
    builtin.ts               組み込みテンプレート(52 種)
    store.ts                 テンプレートの管理(組み込みの非表示・コピー編集・自作)
  recognition/local.ts       任意のローカル数式認識(既定オフ)
  ui/                        エディタウィンドウ、ツールバー定義、テンプレート/お気に入り/ヘルプ画面、設定タブ
    sim-view.ts              シミュレーションの表示と操作、アニメーション、書き出し
    sim-graph.ts             SVG のグラフ(外部ライブラリなし)
    sim-text.ts              計算できない理由などの文言
    sim-block.ts             コードブロックの登録、値の記憶、ノートへの書き込み(Obsidian 依存)
    ai-request-modal.ts      AI への要求の入力とコピー(入力内容は端末内に保持)
    sim-editor-modal.ts      作成・編集ウィンドウ
    sim-templates-modal.ts   シミュレーションテンプレートの一覧
tests/
  unit/                      Vitest
  e2e/                       Playwright + 実物の Obsidian
```

## 設計上の方針

- **ノートには標準 LaTeX のみ**。独自のマークアップやメタデータは書き込みません。
- **書き換えは最小限**。数式の内側だけを置き換え、改行やインデント・前後のテキストは変えません。編集エディタからの変更はノートの Undo 1 回分です。
- **同じ数式が複数あっても取り違えない**。開いた時点の位置で数式を特定し、確定時に同じ位置・同じ内容であることを確認します。見つからなければ書き込みません(閲覧モードからのファイル編集も同様に検証)。
- **遅延読み込み**。MathLive はレイアウト完了後に読み込み、MathJax はプレビューが必要になって初めて読み込みます。
- **後始末**。イベントは `registerDomEvent` などで登録し、無効化時に CSS クラス・リボン・エディタをすべて外します(UI テストで有効/無効の繰り返しを検証)。
- **クラス名は `mle-` 接頭辞**。元のプラグイン(`mathlive-*`)と同時に入れても衝突しません。
- **通信しない**。`check:offline` が CI で `main.js` を検査します。
- **計算は eval を使わない**。LaTeX を独自のパーサで構文木にしてから評価します。数値と単位の演算には math.js(必要な関数だけを `create` で取り込み、`predictable: true`)を使います。単位は `units.ts` の許可リストにあるものだけを受け付け、知らない単位を別の単位と取り違えないようにしています。
- **計算結果はノートに書かない**。保存するのは入力値・表示単位・説明だけで、結果は表示のたびに計算し直します。
- **シミュレーションも eval を使わない**。構文木から関数を組み立て(`new Function` も使いません)、総和や積分には計算量の上限を設けます。
- **スライダーではノートを書き換えない**。書き込みは「現在値を初期値として保存」と編集ウィンドウの保存だけで、変わった行だけを変更します。
- **文言はリソースに集約**。UI 文字列は `src/i18n/locales/*.ts` 以外に書かず、`ja` は `en` と同じキーを持つことを型とテストで保証します。

## 文言の追加

1. `src/i18n/locales/en.ts` にキーと英語を追加します。
2. `src/i18n/locales/ja.ts` に同じキーで日本語を追加します(無いと型エラー)。
3. コードでは `t("キー")`、差し込みは `t("キー", { name })` と `{name}` を使います。

## テンプレートの追加

`src/templates/builtin.ts` に追加します。名前・説明・変数(記号、意味、単位)・適用条件を日英で書き、出典となる教科書等で式を確認してください。`tests/unit/templates.test.ts` が構造を、UI テストが MathJax での描画とエディタでの読み込みを全件検査します。

シミュレーションの YAML に設定項目を足すときは、`src/simulation/spec.ts` の表に型・省略時の値・説明を書きます(この表にない項目は「対応していない項目」として扱われます)。関数は `src/simulation/expression.ts` の表に説明つきで足します。AI 用コンテキストと `docs/simulation-yaml.md` はこの表から作られるので、変更後に `npx vitest run -u` を実行して仕様書を更新してください(古いままだとテストが失敗します)。

シミュレーションのテンプレートは `src/simulation/templates.ts` に YAML で追加します(`{{日本語|English}}` で日英を書き分け)。`tests/unit/simulation-config.test.ts` が両言語の全件を計算して検査します。

## ビルド済み main.js のコミット

`main.js` はリポジトリ直下にコミットしています。**Code → Download ZIP** でダウンロードした人が、ビルドせずに `main.js`・`manifest.json`・`styles.css` の 3 ファイルでインストールできるようにするためです。

- ソース(`src/`)・依存関係・ビルド設定を変えたら、`npm run build` を実行して `main.js` も一緒にコミットしてください。
- CI(`.github/workflows/ci.yml`)は、ビルド結果がコミット済みの `main.js` と一致するかを検査し、古ければ失敗します。
- `main` に push されると、`.github/workflows/update-build.yml` が再ビルドします。`main.js` が古ければ自動でコミットします(Dependabot の更新をマージした後など)。
- ビルドは同じ依存関係なら毎回同じ `main.js` を出力します(`npm ci` で `package-lock.json` どおりに入れてください)。

## 版の更新と配布

配布物は `main` ブランチ直下の `main.js`・`manifest.json`・`styles.css` です。BRAT は GitHub Releases からしか更新しないため、同じ 3 ファイルを `.github/workflows/update-build.yml` が自動で Release にします。**Release やタグを手で作る必要はありません。**

1. `manifest.json` の `version` と `versions.json` を更新します(`npm version <版>` で自動更新)。
2. `CHANGELOG.md` に `## [版] - 日付` の節を書きます(Release の説明になります)。`node scripts/release-notes.mjs` で確認できます。
3. `main` にマージすると、直下の 3 ファイルが最新版になり、その版の Release がなければ作られます。

版を上げずにマージした変更は Release になりません(BRAT には届きません)。利用者に届けたい変更では、必ず版を上げてください。`1.3.0-beta.1` のような版はプレリリースになります。
