# assets/

この作品で使う素材（画像・ロゴ・音声など）を置く。書体は `../fonts/` のものを使う。

- 使い回す素材は `../../common_assets/` から AI がここにコピーする
- ユーザーがここに直接入れてもよい（ファイル名は自由）。AI が英小文字のスネークケースに付け直す

- ファイル名は英小文字のスネークケース（例：`product_main.png`）
- 切り抜き画像は背景透明の PNG、ロゴは SVG が扱いやすい
- 社外から取った素材は、作品の `README.md` の「素材」表に出典と使用許可の有無を書く

## 3D の部品（ひな形から入っているもの。作品では変更しない）

- `three_bundle.js`：three.js r170 を1つのファイル（`window.THREE`）にまとめたもの。ダブルクリックで開いた HTML（file://）でも読めるよう、モジュールではなく通常の script にしてある
  - 本体のほかに入っている部品：`GLTFLoader`・`OrbitControls`・`RoomEnvironment`・`EffectComposer`・`RenderPass`・`UnrealBloomPass`・`OutputPass`・`ShaderPass`・`FontLoader`・`TextGeometry`・`RoundedBoxGeometry`・`mergeGeometries`
- `three_LICENSE.txt`：three.js の使用許可（MIT）。`three_bundle.js` と一緒に置いておく
- `three_bundle_entry.js`：`three_bundle.js` の作り方（作品からは読み込まない）

作り直し方（部品を足したいとき。テンプレート側で行い、作品の中では作り直さない）：作業用フォルダで `npm i three@0.170.0 esbuild` → `three_bundle_entry.js` を置いて部品を足す → `npx esbuild three_bundle_entry.js --bundle --minify --format=iife --legal-comments=none --outfile=three_bundle.js`
