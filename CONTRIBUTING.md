# コントリビューション / Contributing

不具合の報告、機能の提案、プルリクエストを歓迎します。Bug reports, ideas and pull requests are welcome, in Japanese or English.

## 不具合の報告

Issue の「不具合の報告」テンプレートを使い、Obsidian とプラグインの版、OS、再現手順、期待した動作を書いてください。編集していた LaTeX やスクリーンショットがあると助かります。

## プルリクエスト

1. [DEVELOPMENT.md](DEVELOPMENT.md) に従ってビルドし、テスト用の保管庫で動作を確認します。
2. 1 つのプルリクエストは 1 つの修正・機能にまとめます。
3. `npm run lint`・`npm test`・`npm run build`・`npm run check:offline` がすべて通ることを確認します。
   ソースを変えた場合は、`npm run build` で作り直した `main.js` も一緒にコミットしてください(CI が一致を検査します)。
4. 機能を追加・変更したら `tests/e2e/` に UI テストを追加し、`npm run test:e2e` を実行します。
5. UI の文言は `src/i18n/locales/` の日英両方に追加します。

コードは [Obsidian のプラグインガイドライン](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines) に従います。外部サービスとの通信・テレメトリ・アカウント機能は追加しません。
