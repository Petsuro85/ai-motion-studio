# 既存作品の軽微な編集

1. 作品のscene.jsonとこの文書だけを読む。src/・index.html・共通ツール・制作指示の全文を読まない。
2. 自然言語の指示から該当する値を変更する。文言はtext、色はcolors、尺（秒）はduration、書体・文字サイズはstyleとfonts、素材パスはimages。音（曲のスタイル・盛り上がり・効果音の秒・音量）はaudioで、docs/sound.mdの「言い換え」の表で直す所を決める。designは決定済みのスタイル・動きの記録であり、軽微な編集では維持する。カタログを読まない。
3. AIが `npm run validate -- <作品名>` を実行する。検証済みデータがscene_data.jsに反映される（scene.jsonにtextPathsがある作品は、文字のパス assets/text_paths.js も作り直される）。生成JSは直接編集しない。
4. AIが `node tools/snapshot.mjs <作品名> 秒 秒 …` を実行し、review/frames/sheet.pngを見て文字の重なり・はみ出しと尺を確認する。必要なコマだけ実寸で見る。
5. 作品READMEの「確認の記録」と状態の該当箇所だけを読み更新する。変更後はHTML確認中に戻し、以前のMP4承認を引き継がない。
6. index.htmlをダブルクリックして「▶ 再生」で確認できることを伝える。MP4は明示承認後のみ。

- 利用者にJSON編集・コマンド・Git操作を求めない。検証失敗は日本語で説明し、AIが修正する。
- duration×fpsは整数。尺を変えたら終盤と最後のコマ、音の余韻も確認する（audio の music.to・score.to・cues の秒が新しい尺に収まるか。検証が知らせる）。
- scene.jsonにintent、作品にvisual.jsonがある場合、変更に関係する値も合わせて直す。尺・タイミングならintentのatとvisual.jsonのbefore・after、色ならcolor、位置・大きさならrect。利用者の指示で変わった値だけを直し、指示と関係なく不一致になったら検査を緩めず描画側を調べる（項目の意味はdocs/intent.md・docs/visual.md）。
- 音を変えたら `node tools/audio_check.mjs <作品名>` を実行し、「直すこと」を0にする。
- fontsは読み込みに使う書体・太さの一覧。styleの書体と太さも登録する。未収録書体は確認なしで追加しない。
- imagesは作品内のassets/のパス。欠落素材は仮の表示として報告し、出典・許可はREADMEの素材欄で確認する。
- 設定で表せない演出変更や新しい場面はdocs/create.mdへ進む。そのときだけ関連する描画部分を読む。
- scene.jsonがない従来作品は自動移行しない。該当設定の周辺だけを読み修正する。設定外出しを依頼されたらdocs/create.mdの「HTMLの作り方」に従い、変更前後を比較する。
- 詳細な書き出しはdocs/render.md。スキルが読まれない環境でもこの手順を使う。

Windowsでnpm.ps1の実行が禁止されている場合、AIが `node tools/validate.mjs <作品名>` を使う。利用者の設定変更は不要。
