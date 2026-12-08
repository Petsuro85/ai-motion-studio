# fonts/

すべての作品で使える書体を、このフォルダに入れてある。インターネットにつながっていなくても、Windows でも Mac でも同じ見た目になる。

- 作品の `index.html` からは `<link rel="stylesheet" href="../fonts/fonts.css">` で読み込む
- 入っている書体（太さ）：
  - 日本語：Noto Sans JP（400・700・900／標準のゴシック）、Zen Old Mincho（400・700・900／明朝・上品）、Zen Maru Gothic（400・700・900／丸ゴシック・やさしい）、Dela Gothic One（400／極太の見出し）、Klee One（400・600／手書き風）、Mochiy Pop One（400／丸くて太いポップ）
  - 欧文：Teko（500・600・700／縦長の見出し）、Montserrat（400・700・900／定番のゴシック）、Bebas Neue（400／縦長の大文字。小文字が無く、小文字も大文字で表示される）、Bangers（400／アメコミのタイトル・擬音風の大文字）、Playfair Display（400・700／上品なセリフ）、Space Mono（400・700／等幅・タイプライター風）
- ライセンス：どれも SIL Open Font License 1.1（`LICENSE_*.txt`）。動画や社外向けの制作物に使ってよい
- 入手元：Fontsource（npm の @fontsource/*）の woff2。2026-10-01 に Mochiy Pop One、2026-10-06 に Zen Old Mincho 以降の8書体を追加、2026-11-06 に Bangers を追加
- scene.json で使うときは、`scene.schema.json` の fonts・style.fontFamily に登録済みの書体と太さから選ぶ
- ほかの書体を足すときは、商用利用できるライセンス（OFL など）か確かめてから、woff2 ファイル・`fonts.css`・`scene.schema.json` への追記を AI に頼む
