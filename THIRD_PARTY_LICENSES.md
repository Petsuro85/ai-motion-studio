# 第三者のライセンス

このテンプレート本体（道具・手順書・設定）は MIT License です（[`LICENSE`](LICENSE)）。
下の書体・ライブラリは、それぞれの作者のもので、それぞれのライセンスに従います。

## 同梱している書体（`fonts/`）

すべて SIL Open Font License 1.1 です。書体ごとのライセンス文は `fonts/LICENSE_<書体名>.txt` にあります。

Bangers・Bebas Neue・Dela Gothic One・Klee One・Mochiy Pop One・Montserrat・Noto Sans JP・Playfair Display・Space Mono・Teko・Zen Maru Gothic・Zen Old Mincho

## 同梱しているライブラリ

| ライブラリ | 版 | ライセンス | 場所 | ライセンス文 |
|---|---|---|---|---|
| [three.js](https://threejs.org)（本体と examples の部品） | r170 | MIT | `_project_template_3d/assets/three_bundle.js` | `_project_template_3d/assets/three_LICENSE.txt` |
| [Paper.js](http://paperjs.org) | 0.17.0 | MIT | `libs/paper-core.min.js` | `libs/paper_LICENSE.txt` |
| [Rough.js](https://roughjs.com) | 4.6.6 | MIT | `libs/rough.js` | `libs/rough_LICENSE.txt` |
| [simplex-noise](https://github.com/jwagner/simplex-noise.js) | 4.0.3 | MIT | `libs/simplex_noise.js` | `libs/simplex_noise_LICENSE.txt` |
| [flubber](https://github.com/veltman/flubber) | 0.4.2 | MIT | `libs/flubber.min.js` | `libs/flubber_LICENSE.txt` |

作品にライブラリをコピーするとき（`tools/add_lib.mjs`）は、ライセンス文も一緒にコピーされます。

## `npm install` で入るライブラリ（このフォルダには同梱していません）

| ライブラリ | 版 | ライセンス | 使いみち |
|---|---|---|---|
| [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | 5.x | GPL-3.0-or-later | MP4 の書き出し（FFmpeg の実行ファイルを入れる） |
| [opentype.js](https://github.com/opentypejs/opentype.js) | 2.0.0 | MIT | 書体の輪郭の読み取り |
| [puppeteer-core](https://github.com/puppeteer/puppeteer) | 25.x | Apache-2.0 | ブラウザでの検査・書き出し |
| [wawoff2](https://github.com/fontello/wawoff2) | 2.0.1 | MIT | 書体ファイル（WOFF2）の展開 |

ライセンス文は、`npm install` のあと `node_modules/<ライブラリ名>/` の中にあります。

FFmpeg は GPL のソフトです。このテンプレートは FFmpeg を別のプログラムとして呼び出すだけで、FFmpeg の実行ファイルはこのリポジトリに含めていません。
`node_modules/` を入れたまま（FFmpeg の実行ファイルごと）このフォルダを他の人に配るときは、FFmpeg のライセンス（GPL）に従ってください。
