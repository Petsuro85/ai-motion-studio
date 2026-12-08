---
name: create_scene
description: 新しい動画を作るとき、または既存動画に設定にない場面・演出を足すときに使う。
---

新規作品：まずdocs/create_hearing.mdを読み、聞き取り→段階式ヒアリング（カテゴリ→選んだカテゴリのファイルだけ→動き。各段階におまかせ）→表現方法の検討→作品フォルダ作成→配色（tools/palette.mjsで直近3作品と重ならないか確かめる）→音→注文書の順に進める。
表現方法の検討ではdocs/expression_proposals.mdを読み、要件に合うときだけPaper.js・Rough.js・Three.jsなどを使う案を候補や構成に含める。毎回の提案や機能紹介は不要で、追加提案0件も可。利用者には技術名や公式作例名を出さず、何がどう動くかを伝える。立体が効果的なら3Dの明示がなくても提案し、方式を決めてからひな形を選ぶ。
おまかせはtools/style_choice.mjsで抽選し、選ばれた名前と説明を伝える。結果は固定する。
選択はscene.jsonのdesignに記録する。掛け合わせは利用者が望んだときだけ2つまで。
「この内容でHTMLを作って」の承認後に初めてdocs/create.mdとdocs/motion.md（動きの部品）を読み、制作に入る。立体（3D）の作品は作品フォルダを_project_template_3d/から作り、HTML制作ではdocs/threejs.mdも読む。
既存作品への場面追加はdesignを維持し、追加内容を会話で確認してからdocs/create.mdの該当箇所で進める。新しい演出の提案を求められたときはdocs/expression_proposals.mdも参照し、既存のひな形を勝手に入れ替えない。
利用者の操作を増やさない。記録を更新し、MP4は現在の内容への明示承認後のみ。
