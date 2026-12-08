# review/

ユーザーに HTML を確認してもらうための資料を置く。

- 要所のコマ画像：`node tools/snapshot.mjs <作品名> 秒 秒 …` で `frames/` にできる（`sheet.png`＝秒入りの一覧、`t_002.50.png`＝実寸の1コマ）
- MP4 の書き出し後に `--compare` を付けると、MP4 の同じコマが `frames/mp4_002.50.png` にでき、HTML と同じか比べられる
- `frames/` は作り直せるので、git には残さない
- 指摘と承認は、作品の `README.md` の「確認の記録」に書く
