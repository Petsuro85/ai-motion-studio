# 編集コンテキスト削減の改修結果

## 実装

- scene.jsonへ画面サイズ・fps・尺・全表示文言・色・書体と太さ・文字サイズ・時間表示の位置・素材パスを外出し。
- scene.schema.jsonを追加。追加依存なしの検証器で、このschemaが使うtype・required・additionalProperties・enum・minimum・exclusiveMinimum・multipleOf・pattern・minItems・itemsを検証する。一般のJSON Schemaの全機能を実装するものではない。schema拡張時に新しいキーワードを使う場合は検証器も拡張する。
- 尺×fpsと書体登録の整合性も確認し、日本語で項目名と理由を出す。
- AIがnpm run validate -- 作品名を実行するとscene_data.jsを生成。確認・書き出しツールでも自動検証・反映する。JSONをブラウザから直接読む方式を避け、file://でのダブルクリック再生を維持。
- AGENTS.mdを33行の目次にし、docs/edit.md・create.md・render.mdへ分割。CLAUDE.mdの既存参照はそのまま利用。
- .claude/skills/に文言編集、スタイル・尺編集、新規場面、MP4書き出しの4スキル。自動読込がない環境でも文書から実行可能。
- 既存作品がscene.jsonを持たない場合は従来動作を維持。今回リポジトリに作品はなく、ひな形のみが移行対象。

## 確認

- node --test tests/scene.test.mjs：2テスト成功。文言・色・尺の反映、不正な型・色・尺・幅・素材パス・書体登録・未知項目・JSON構文を検証。失敗時は生成済みJSを変更しない。
- node tests/render_equivalence.mjs：改修前ひな形（tests/baseline.html）と全300コマ＋終点のPNGデータが完全一致。10秒・1920×1080・30fpsと無音の音声データが一致。
- 1280×590の画面でキャンバス全体が収まることを確認。
- 実際のMP4ファイルは生成していない。書き出しの入力となる全コマ・音声と設定の一致を確認した。同じエンコーダーを利用するがMP4ファイル自体のバイト比較は行っていない。
- 追加依存なし。背景除去・サーバー対応は対象外。

## AIが読むファイルと行数

比較対象は今回のひな形での軽微な編集。空行・コメントを含み、末尾の空行は除く。作品記録の必要箇所は両方とも別枠。

| 状態 | 必要なファイル | 合計 |
|---|---|---|
| 改修前 | AGENTS.md 168行＋index.html 168行 | 336行 |
| 改修後・常時指示込み | AGENTS.md 33行＋docs/edit.md 18行＋scene.json 19行 | 70行 |
| 改修後・編集本文のみ | docs/edit.md 18行＋scene.json 19行 | 37行 |

常時指示込みで約79%の行数削減。実トークン数や課金額はモデル・自動読込・会話履歴によって異なるため未計測。スキルが読み込まれる環境では短い該当スキル分が加わる。

## 利用者の操作変更

変更なし。Git・ターミナル・JSON編集を求めない。zip配布・各PCでの既存npm install・HTMLのダブルクリック・再生・自然言語での修正・承認後のMP4書き出しを維持。
AI側のみ検証・生成の工程を追加。配布時にはscene.json、scene_data.js、schema、docs、.claude/skillsも含め、node_modulesは含めない。
Windowsのnpm.ps1実行制限がある環境ではAIがnode tools/validate.mjsを使い、利用者の設定変更は不要。
