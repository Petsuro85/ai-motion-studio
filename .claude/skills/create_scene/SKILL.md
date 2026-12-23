---
name: create_scene
description: 新しい動画を作るとき、または既存動画に設定にない場面・演出を足すときに使う。
---

新規作品：まずdocs/create_hearing.mdを読み、聞き取り→演出の設計（自分で選びたい場合や希望が不明なら段階式ヒアリング）→表現方法の検討→作品フォルダ作成→配色（tools/palette.mjsで直近3作品と重ならないか確かめる）→音→注文書の順に進める。
表現方法の検討ではdocs/expression_proposals.mdを読み、要件に合うときだけPaper.js・Rough.js・Three.jsなどを使う案を候補や構成に含める。毎回の提案や機能紹介は不要で、追加提案0件も可。利用者には技術名や公式作例名を出さず、何がどう動くかを伝える。立体が効果的なら3Dの明示がなくても提案し、方式を決めてからひな形を選ぶ。
おまかせの範囲は題材から設計し、見せ場と理由を注文書で一括提案する。明示的に抽選を希望された項目だけtools/style_choice.mjsで抽選し、結果を伝えて固定する。
選択はscene.jsonのdesignに記録する。掛け合わせは利用者の同意を得て2つまで。
「この内容でHTMLを作って」の承認後に初めてdocs/create.mdとdocs/motion.md（動きの部品）を読み、制作に入る。立体（3D）の作品は作品フォルダを_project_template_3d/から作り、HTML制作ではdocs/threejs.mdも読む。
既存作品への場面追加はdesignを維持し、追加内容を会話で確認してからdocs/create.mdの該当箇所で進める。新しい演出の提案を求められたときはdocs/expression_proposals.mdも参照し、既存のひな形を勝手に入れ替えない。
利用者の操作を増やさない。記録を更新し、MP4は現在の内容への明示承認後のみ。

HTML制作では docs/intent.md に従い、注文書の見せ場の予定秒を実装前に scene.intent に記録する。描画関数で実際の状態から window.motionMark?.() を呼び、snapshot の検査結果を確認する。
主要な見せ場は docs/visual.md に従って visual.json に登録し、node tools/check.mjs <作品名> --strict で画面と破壊テストを確認する（静止画など前後差を意図しない作品は登録せず --strict を外す）。review/quality/index.html を見て構図・緩急・視線誘導・題材固有の演出を時刻付きで評価する。
