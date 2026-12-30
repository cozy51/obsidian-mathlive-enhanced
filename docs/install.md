# インストールガイド

MathLive Enhanced は Obsidian のコミュニティプラグインです。動作には Obsidian 1.8.7 以降が必要です(動作確認は 1.14.5)。

インストール後はすべての機能がオフラインで使えます。アカウント登録やログインは不要です。

## インストール方法

`main` ブランチの直下に、ビルド済みの `main.js` と `manifest.json`・`styles.css` を常に最新の状態で置いています。ビルドは不要です。同じ 3 ファイルを、新しい版ごとに GitHub Releases にも自動で公開します。自動で更新したい場合は「BRAT で自動更新する」を使ってください。

1. 次の 3 ファイルをダウンロードします。どちらの方法でも同じファイルです。
   - **ファイルごとに**: [main.js](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/main.js)・[manifest.json](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/manifest.json)・[styles.css](https://github.com/cozy51/obsidian-mathlive-enhanced/raw/main/styles.css) を開いて保存します(GitHub のファイル画面では右上の「Download raw file」ボタン)。
   - **まとめて**: [リポジトリのページ](https://github.com/cozy51/obsidian-mathlive-enhanced) で **Code → Download ZIP** を押して展開し、展開したフォルダ(`obsidian-mathlive-enhanced-main`)の直下にある 3 ファイルを使います。ほかのファイルやフォルダは不要です。
2. 数式を使いたい保管庫のフォルダを開きます。Obsidian の **設定 → ファイルとリンク** の下や、保管庫一覧の「フォルダで表示」から開けます。
3. 保管庫の中の `.obsidian/plugins/` に `mathlive-enhanced` というフォルダを作り、3 ファイルを入れます。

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

## BRAT で自動更新する

[BRAT](https://github.com/TfTHacker/obsidian42-brat) は、コミュニティプラグインの一覧にないプラグインをインストール・更新するプラグインです(インターネット接続が必要です)。

1. Obsidian の **設定 → コミュニティプラグイン → 閲覧** で「BRAT」をインストールして有効にします。
2. BRAT の設定で **Add beta plugin** を選び、`cozy51/obsidian-mathlive-enhanced` を入力します。版は最新(Latest)を選びます。
3. BRAT の設定で起動時の自動更新をオンにするか、コマンドパレットの BRAT の更新コマンドで更新します。

すでに手動でインストールしている場合も、同じ手順で追加すれば BRAT で更新できるようになります。設定・お気に入り・自作テンプレート(`data.json`)は引き継がれますが、念のため `data.json` の控えを取っておくと安心です。

版を固定して追加した場合は更新されません。追加し直して最新(Latest)を選んでください。

## アップデート

BRAT を使っている場合は上の手順で更新されます。手動でインストールした場合:

同じ方法で最新の 3 ファイルをダウンロードして同じフォルダに上書きし、プラグインをオフ → オンにする(または Obsidian を再起動する)だけです。設定・お気に入り・自作テンプレート(`data.json`)はそのまま引き継がれます。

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
