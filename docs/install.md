# インストールガイド

MathLive Enhanced は Obsidian のコミュニティプラグインです。動作には Obsidian 1.8.7 以降が必要です(動作確認は 1.14.5)。

インストール後はすべての機能がオフラインで使えます。アカウント登録やログインは不要です。

## 方法 1: GitHub Releases から手動でインストール

1. [Releases ページ](https://github.com/cozy51/obsidian-mathlive-enhanced/releases) を開き、最新版の次のファイルをダウンロードします。
   - `main.js`
   - `manifest.json`
   - `styles.css`

   (3 ファイルをまとめた `mathlive-enhanced-<版>.zip` もあります。)
2. 数式を使いたい保管庫のフォルダを開きます。Obsidian の **設定 → ファイルとリンク** の下や、保管庫一覧の「フォルダで表示」から開けます。
3. 保管庫の中の `.obsidian/plugins/` に `mathlive-enhanced` というフォルダを作り、ダウンロードした 3 ファイルを入れます。

   ```
   保管庫/
     .obsidian/
       plugins/
         mathlive-enhanced/
           main.js
           manifest.json
           styles.css
   ```

   `.obsidian` は隠しフォルダです。Windows のエクスプローラーでは「表示 → 隠しファイル」、macOS の Finder では `Cmd+Shift+.` で表示できます。
4. Obsidian を開き、**設定 → コミュニティプラグイン** で「制限モード」をオフにします(初回のみ)。
5. 「インストール済みプラグイン」の一覧で **MathLive Enhanced** をオンにします。一覧に出ない場合は、一覧の上の再読み込みボタンを押すか Obsidian を再起動してください。

## 方法 2: リポジトリの ZIP からインストール(ビルド不要)

`main` ブランチの直下には、ビルド済みの `main.js` と `manifest.json`・`styles.css` を常に最新の状態で置いています。ビルドは不要です。

1. [リポジトリのページ](https://github.com/cozy51/obsidian-mathlive-enhanced) で **Code → Download ZIP** を押してダウンロードし、展開します。
2. 展開したフォルダ(`obsidian-mathlive-enhanced-main`)の直下にある次の 3 ファイルを、保管庫の `.obsidian/plugins/mathlive-enhanced/` に入れます。ほかのファイルやフォルダは不要です。
   - `main.js`
   - `manifest.json`
   - `styles.css`
3. 方法 1 の手順 4・5 と同じく、プラグインを有効にします。

## 方法 3: BRAT でインストール

1. コミュニティプラグイン [BRAT](https://github.com/TfTHacker/obsidian42-brat) をインストールして有効にします。
2. コマンドパレットで「BRAT: Add a beta plugin for testing」を実行し、`cozy51/obsidian-mathlive-enhanced` を入力します。
3. **設定 → コミュニティプラグイン** で MathLive Enhanced をオンにします。

BRAT を使うと、新しい版が出たときに自動で更新できます。

## アップデート

手動の場合は、同じフォルダの 3 ファイルを新しい版で上書きし、プラグインをオフ → オンにする(または Obsidian を再起動する)だけです。設定・お気に入り・自作テンプレート(`data.json`)はそのまま引き継がれます。

## 元の MathLive プラグインを使っている場合

- 本プラグインは別のプラグイン ID(`mathlive-enhanced`)なので、元のプラグイン(`mathlive`)とは別に入ります。
- 元のプラグインで作ったノートは変換不要です。数式は標準の `$...$` / `$$...$$` のままです。
- 両方を有効にすると、本プラグインはノート内のエディタ表示を元のプラグインに譲ります(設定 → 詳細 → 「元の MathLive プラグインに譲る」)。本プラグインだけを使う場合は、元のプラグインをオフにしてください。
- 元のプラグインの設定(ノート内エディタ・短縮入力)は、**設定 → 詳細 → 「元の MathLive プラグインの設定」→ 取り込む** でコピーできます。

## アンインストール

**設定 → コミュニティプラグイン** でオフにし、ゴミ箱アイコンで削除します。ノートの数式は標準の LaTeX なので、削除後も Obsidian の標準機能でそのまま表示されます。

## 対応環境

| 環境 | 状況 |
| --- | --- |
| Linux(デスクトップ) | 実物の Obsidian 1.14.5 上で自動 UI テスト済み |
| Windows | **未確認**(実機での確認は未実施) |
| macOS | **未確認**(実機での確認は未実施) |
| iOS / iPadOS / Android | **未確認**。モバイルで読み込めること(Electron 非依存)のみ自動検査済み |
