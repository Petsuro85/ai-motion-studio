# AI作業の入口

- 利用者は非エンジニア。自然言語の指示を受け、AIが編集・検証・インストール・書き出しを行う。
- Git・ターミナル・JSON編集を利用者に求めない。エラーと結果は日本語で説明し、専門用語は一言添える。AIにできないことだけ1つずつ頼む。
- 軽微な編集ではsrc/・index.html・共通ツールを読まない。scene.jsonとdocs/edit.mdだけを読む（記録・承認欄は該当箇所のみ）。
- scene.jsonが正本。scene_data.jsは検証で自動生成。利用者はindex.htmlをダブルクリックして再生する。
- 新規制作は注文書を提示し「この内容でHTMLを作って」の承認後のみ。
- MP4は明示承認後のみ。「いいね」は承認ではない。修正後は再確認・再承認。MP4を直接編集しない。
- 同じ時刻は同じ描画。前のコマ・現在時刻・Math.random()に依存しない。
- Windows/Mac共通。コピー・フォルダ作成はNode.jsかファイル操作機能。AIが実行するコマンドにも`&&`・`$PWD`・`sed`を使わない（WindowsのPowerShellで動かない。1つずつ実行する）。名前は英小文字のスネークケース。
- 制作では作品外・ひな形・fonts・toolsを勝手に変更しない。common_assetsは追加のみ。出典と使用許可を確認する。
- 直下READMEとPROMPT_TEMPLATE.mdは変更しない（作品の一覧は直下READMEに書かず、works_indexで作る）。
- 書体は../fonts/fonts.cssのみ（complete/の作品は../../fonts/fonts.css）。未収録書体の追加前に確認する。

## 配置と出力

- _project_template/：新規作品にコピーするひな形（scene_data.jsも含む）。3Dの作品は_project_template_3d/（three.js入り）。
- 作品/scene.json：文言・配色・尺・書体・素材パス。
- 作品/index.html：再生と描画。作品/assets/：素材。作品/sound_kit.js：音の部品、作品/motion_kit.js：動きの部品（どちらもひな形からのコピー。作品では変更しない）。
- 作品/review/frames/：確認画像とsheet.png。
- 作品/export/*.mp4：承認後の出力。命名規則はdocs/render.md。
- complete/作品/：MP4を書き出した完成作品。初めてMP4を書き出したら`node tools/complete.mjs <作品名>`で移す。修正はcomplete/の中で行い、戻さない。道具には`complete/<作品名>`で渡す。
- 作品/README.md：AIが状態・作成日・変更・素材・承認・結果を記録。状態と作成日はworks_indexと配色の偏りの判定が読むので必ず書く。
- works_index.html：作品一覧の画面（固定のファイル。作品制作では変更しない）。works_index/data.js・works_index.md：一覧のデータとAI用の表（自動生成。手で直さない）。MP4を書き出した後・complete/へ移した後・作品のREADMEの状態を変えた後に`node tools/works_index.mjs`で作り直す。作品を探すときはworks_index.mdを読む。表示された注意（作成日がない等）は利用者に伝える。
- scene.schema.json、tools/：検証・反映・確認・書き出し。

## 必要な作業だけ読む

- 文言修正：docs/edit.md。スキル：.claude/skills/edit_text/SKILL.md
- 色・書体・尺・素材変更：docs/edit.md。スキル：.claude/skills/edit_style/SKILL.md
- 新規作品：まずdocs/create_hearing.md（聞き取り〜注文書）。任された演出は題材から設計する。抽選は明示希望時のみ。表現方法を検討するときはdocs/expression_proposals.md（要件に合う場合だけ形の変化・手描き・立体などを、見た目の言葉で提案。ひな形は方式を決めてから選ぶ）。HTML制作の承認後にdocs/create.mdとdocs/motion.md（動きの部品）。スキル：.claude/skills/create_scene/SKILL.md
- 既存作品への場面追加・設定にない演出：docs/create.md（動きはdocs/motion.mdの「古い作品」も）。
- 形そのものが変わる動き（くっつく・ちぎれる・くり抜き・形から形への変形）・手描きの線：docs/motion.mdの「形が変わる動き・手描きの線」。2次元・3次元のゆらぎ（流れ・輪郭のうねり）：docs/motion.mdの「乱数・ゆらぎ」。文字を線で描く・輪郭に分ける・手描きや変形にする：docs/motion.mdの「文字をパスにする」（scene.jsonのtextPaths）。ライブラリはlibs/から`node tools/add_lib.mjs`で作品に入れる。
- Three.js・3D の作品：docs/threejs.md（新規作成の承認後、docs/create.md と一緒に読む）。実写の地面に3Dを立たせるときは同じ文書の10.（追跡は tools/track_plane.py）。
- styles/のカタログはdocs/create_hearing.mdに従う新規作成時だけ読む。軽微な編集では読まない。
- MP4書き出し：docs/render.md。スキル：.claude/skills/render_mp4/SKILL.md
- 音（曲・効果音を付ける・直す）：docs/sound.md。scene.jsonのaudioが正本。自由作曲はscore、自動伴奏はmusic、効果音はcues。確認はtools/audio_check.mjs。
- 動画・背景除去・動画の元の音：video_embed_guide.mdの必要な部分。

スキルが自動で読まれない環境でも上の文書を使う。詳細を一括で読まない。

テンプレート自体（_project_template/・_project_template_3d/・tools/）を直したときは `npm run test:all`（単体テストとブラウザ系テスト）で回帰テストをする。
2D・3D のひな形で共通の部分（motion_kit.js・sound_kit.js・index.html の `@kit:…:begin`〜`end` の間）は kits/ が正本。kits/ を直してから `node tools/sync_kits.mjs --apply` で両方へ写す（ひな形の写しを直接直すと npm test で止まる）。
