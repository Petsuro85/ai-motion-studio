# Three.js・3D の作品

新規作成の承認後、docs/create.md と一緒に読む。ここに書いていないこと（scene.json・確認・承認・書き出し）は docs/create.md に従う。

## 1. 始め方

- 作品フォルダは `_project_template_3d/` を scene_data.js も含めてコピーして作る（2D の `_project_template/` に後から足さない）。
- 中身：`assets/three_bundle.js`（three.js r170 ＋ 部品）、`assets/three_LICENSE.txt`（MIT。消さない）、`index.html`（3D の土台・ブルーム・見本の立方体）。
- 見本の立方体と粒（`buildWorld()`・`updateWorld()` の中身）は消して、作品の世界を書く。`render(t)`・`post()`・`load()` の形はそのまま使う。

## 2. 読み込み

- `<script src="assets/three_bundle.js"></script>`（sound_kit.js の後。ひな形に入っている）。使うときは `const T3 = window.THREE`。
- ES モジュール（`import`・`<script type="module">`）はダブルクリックで開いた HTML（file://）で動かないので使わない。CDN の three も使わない（r160 以降は1ファイル版が無い。ネットが無いと開けない）。
- `OrbitControls`（マウスで視点を回す部品）は動画では使わない（カメラは t から決める）。古い作品との互換のために入れてある。
- bundle に入っている部品：`GLTFLoader`・`OrbitControls`・`RoomEnvironment`・`EffectComposer`・`RenderPass`・`UnrealBloomPass`・`OutputPass`・`ShaderPass`・`FontLoader`・`TextGeometry`・`RoundedBoxGeometry`・`mergeGeometries`。ほかの部品が要るときは作品で作り直さず、利用者に確認してテンプレート側の bundle を作り直す（作り方は `_project_template_3d/assets/README.md`）。

## 3. 描き方の基本形（ひな形のとおり）

- WebGL は JavaScript の中だけのキャンバス `glc` に描き、`ctx.drawImage(glc, 0, 0, W, H)` で #cv に写す。文字は 2D でその上に重ねる（キャンバスは #cv の1枚だけ、確認用の表示を描かない決まりは同じ）。
- `new THREE.WebGLRenderer({ canvas: glc, preserveDrawingBuffer: true })`・`setPixelRatio(1)`・`setSize(W, H, false)`。
- シーン・素材・シェーダーの組み立ては `load()` で1回だけ。最後に `R.compile(S3, cam)`（最初のコマでの引っかかりを防ぐ）。`R.compile` は見えている物（`visible`）しか組み立てないので、ひな形は隠れている物を一度見える状態にしてから呼ぶ。さらに compile は描き方の準備しかしない（形を GPU へ送る・影の描き方・ガラス用の下地は初めて描くコマで行われ、実例で 21〜57ms の引っかかり）ので、続けて画面の外の物も含めて一度全部を描いておく（実例で最も遅いコマが 15ms に。代わりに読み込み直後の1コマが約70ms になるが、再生前なので問題ない）。場面ごとに `visible` を切り替える作品でも、この準備を消さない。
- `render(t)`：`updateWorld(t)` → シーンを `FX.main` へ描く → `post(flash)`（ブルームと仕上げ）→ `drawImage(glc)` → 2D の文字。
- ブルームの強さ・露出などは index.html の `LOOK` で調整する。場面の区切りの秒は scene.json の `timeline`（`TL`）に置く。曲の小節に合わせるなら `MUSIC[0].barAt(n)` で決めてよい。

## 4. 同じ t は同じコマ

- 位置・回転・色・シェーダーの `uTime` はすべて t から決める。`THREE.Clock`・`clock.getDelta()`・`requestAnimationFrame` の経過時間を使わない。
- `InstancedMesh` の行列・色は毎コマ t から全部作り直す（前のコマの値に足さない）。
- 粒などの乱数は番号から作る（`rand(i)`。docs/motion.md）。`Math.random()` を使わない。
- `AnimationMixer`（GLB の動き）は毎コマ `mixer.setTime(t)`。`update(dt)` を積み重ねない。
- 公式の `EffectComposer` を使う場合は `composer.render(0)`（引数を省くと内部の時計を読む）。`UnrealBloomPass` は同じ t で同じコマになることを確かめてある。ひな形は自作のブルーム（`post()`）で、こちらを基本にする。

## 5. 色の扱い

- `THREE.Color` に入れた16進の色は自動で線形の値になる。ShaderMaterial の出力も線形のまま。
- ひな形は `R.toneMapping = NoToneMapping` で描き、`post()` の最後の1回だけでトーンマップと sRGB 変換をする。ここ以外で色変換を重ねない（二重にかかると白っぽく浅い色になる）。公式の部品なら最後に `OutputPass` を1つ。
- 白い閃光などは **sRGB に変換した後**で混ぜる（`post(flash)`。変換前に混ぜると画面全体が灰色になる）。
- 光（ライト）の数や種類、影を落とすかどうかを途中で変えると、素材の描き方が作り直されてそのコマで引っかかる。場面ごとの光も最初から全部置いておき、`intensity`（強さ）を0にして消す（`visible = false` にしない）。
- 光らせたい物は色を1より大きく（`col("point", 4)` や `color.multiplyScalar(3)`）し、`toneMapped: false` にするとブルームに乗る。光らせない物は色の強さを1以下にする。

## 5-2. 仕上げを足す（色ずれ・走査線など）

- `post()` の後に重ねる。`post(flash, FX.out)` で結果をレンダーターゲットに書き、その上に自作の ShaderPass をかけて glc へ描く。
  - `load()` の中：`FX.out = new T3.WebGLRenderTarget(W, H, { depthBuffer: false }); FX.fx = new T3.ShaderPass(MY_FX); FX.fx.renderToScreen = true;`（`MY_FX` は `tDiffuse` を読む `{ uniforms, vertexShader, fragmentShader }`）
  - `render(t)` の中：`post(st.flash, FX.out); FX.fx.uniforms.uAmt.value = …; FX.fx.render(R, null, FX.out);`
  - 効果が0のコマは `post(st.flash)` だけにして省く。乱れ方の乱数はコマ番号（`Math.floor(t * FPS)` など）から作る。
- 結果は sRGB に変換済みなので、ここでは色変換をしない。

## 6. 映り込み

- 金属・ガラスには周りの景色が要る。手早くは `PMREMGenerator(R).fromScene(new THREE.RoomEnvironment(), 0.04).texture` を `scene.environment` に入れる（ひな形のとおり）。
- 作品の色で統一したいときは、空の球と色の光の板（`MeshBasicMaterial` に強い色）を置いた小さなシーンを作り、それを `fromScene(envScene, 0.02, 0.1, 100)` に渡す（例：`complete/threejs_showcase/` の `load()`）。far（4つ目の値。初期値100）より遠い物は写らない。

## 7. よくある失敗（実例）

- 加算合成の粒（`Points`・`AdditiveBlending`）が明るい太陽や空と重なると白く飛ぶ → その場面だけ太陽を暗くする、粒を空の暗い所へ置く。
- 粒が出始める瞬間（半径が小さい）に核が強く光る → 不透明度も t でフェードインする。
- 細かい骨組み（wireframe）を明るい色にするとブルームで塊になる → 骨組みは発光させない（色の強さ1以下）、分割を粗くする。
- 奥へ進むカメラで次の展示へ移るとき、手前の展示を突き抜ける → 移動中だけカメラを持ち上げて飛び越える。
- 毎コマ変わる粒状ノイズ（フィルムグレイン）は MP4 の容量を大きく増やす（実例 30秒で 84.8MB）→ 弱くするか使わない。ひな形には入れていない。
- 画像テクスチャを使うと、file:// で開いたときにキャンバスが読めなくなる（`getImageData`・確認道具が失敗する）ことがある → テクスチャはキャンバスで作るか、作品の画像を js に埋め込む（`tools/video_to_js.mjs` と同じ方法）。
- snapshot の「描く順番で見た目が変わりました」が 2D の文字の影（`shadowBlur`）付近だけの小さな違いで出ることがある → 道具は小さな違いを数えないようにしてある。出たときは本当に t 以外に頼っていないか確かめる。

## 8. 重さの目安

- Mac・1080p の実測：透過ガラス＋影＋6万粒＋自作ブルームで1コマ 8〜12ms。書き出しは1コマずつなので、再生が重くても MP4 には影響しない。
- シーンの描画は `FX.main`（4倍アンチエイリアス）。重すぎるときは `rt(W, H, 4)` の 4 を 2 か 0 にする。

## 9. 参考作品（読むのは必要な部分だけ）

- `complete/threejs_showcase/`：全部入り（映り込みの自作・影・ガラス・6万粒・カメラの道すじ・線で描き出す文字 `drawLineText`）。
- `complete/three_shader_logo/`：シェーダー中心。

## 10. 実写に重ねる（動く実写の地面に 3D を立たせる）

実写の動画の上に 3D・2D を重ね、路面や床に立っているように見せるとき。参考作品：`complete/mixed_reality_crosswalk/`（横断歩道の実写×メンフィスの立体・紙人形・文字の札）。

### 10-1. 素材を決める（先に利用者へ伝える）

- **三脚で固定した動画がいちばん楽**（追跡が要らない。10-3 の calib だけで済む）。手持ち・ドローンは追跡が要り、手間と失敗が増える。
- 地面に**大きさの分かる直線**（横断歩道の縞・床のタイル・白線・机の縁）が写っていると、カメラの位置を求められる。
- 同じ模様のくり返し（縞・タイル）は、追跡が「1つ隣」に合うことがある（道具が自動で直すが、確認画像は必ず見る）。
- 動く人や車が多いほど追跡はずれやすい。地面が画面の半分以上写っている動画を選ぶ。
- 実写の人が 3D の前を横切る表現は、人の切り抜き（video_embed_guide.md の 2.）が別に要る。

### 10-2. 追跡してカメラの動きを作る（`tools/track_plane.py`）

準備：`pip install opencv-python numpy scipy`（Windows は `py -m pip install …`）。**Mac で確認済み・Windows は未確認**。まず `python3 tools/track_plane.py --selftest` が「合格」になるか見る。

1. 基準のコマ（初期値は使う範囲の真ん中）の目盛り付き拡大画像を作る：
   `python3 tools/track_plane.py <作品>/assets/<動画>.mp4 --to 24 --pick <AIの作業用フォルダ>`
2. 拡大画像を見て、地面の**4点以上**の画素（元の動画の画素）と、その点の地面での位置（m）を `calib.json` に書く（作業用フォルダに置く。作品には入れなくてよい）：
   ```json
   { "image": [[5, 406], [424.5, 391.5], [520, 92], [259, 97]],
     "ground": [[-6.0, -2.6], [0.7, -2.3], [4.0, 12.0], [-4.0, 12.0]],
     "extent": [[-6, 6], [-2.5, 14]] }
   ```
   - ground は「X＝右、Y＝奥」（m）。縞の幅・周期（横断歩道は周期0.9m・幅0.45m）など、大きさの分かる物の角を選ぶ。奥の点は、縞の向き（消失点）を延ばして決めてもよい。
   - extent は確認画像の方眼と、カメラ推定に使う地面の範囲（写っている地面より少し内側）。
3. 追跡して書き出す（768×432・600コマで約25分。バックグラウンドで実行し、始める前に利用者へ時間を伝える）：
   `python3 tools/track_plane.py <作品>/assets/<動画>.mp4 --to 24 --calib <calib.json> --out <作品>/assets/camera_track.js --check <作業用フォルダ>/track_check.png`
   - `--fov`：カメラの横の画角（度。初期値46）。分からなければそのまま。立体が縦や横に伸びて見えるときだけ 35〜60 で変えて見比べる。
   - 表示の「補いの変形のゆがみ」が 1.15 を超えたら、--fov を変えるか calib の点を測り直す。
4. `track_check.png` を見る：桃色・水色の方眼が地面の模様（縞の縁など）にぴったり沿っているか。ずれたコマがあれば、そのコマ番号と症状を作品 README に書き、使う範囲（--from・--to）を変えるか、calib の点を足す。
5. 作品の README の「素材」に camera_track.js と、使った calib の値・--fov を書く（作り直せるように）。

### 10-3. HTML の作り方

重ね順：① 実写（2D の #cv）→ ② 地面に塗る 2D（別のシーンを描いて乗算で重ねる。任意）→ ③ 3D（透明な背景で重ねる）→ ④ 画面に貼る 2D（文字・効果線）。

- `LOOK.overlay = true`（3D の背景が透明になる）。`<script src="assets/camera_track.js"></script>` を足す。
- 実写は video_embed_guide.md の 1.（長い動画は「JPEG にして持つ」）で読み、`render(t)` の最初に描く。コマ番号は `fi = Math.min(TRACK.pos.length - 1, Math.floor(t * TRACK.fps))` で、実写とカメラで同じ番号を使う。
- カメラと描く範囲（`load()` の中）：
  ```js
  const TR = window.TRACK, VW = TR.w, VH = TR.h;
  const REG = { x: -0.15 * VW, y: -0.12 * VH, w: 1.3 * VW, h: 1.24 * VH };   // 補いの変形で端が欠けないよう、実写より広く描く
  const RS = W / VW * 0.65;                                                   // 描く細かさ。実写がやわらかいときは少し粗くするとなじむ
  cam = new T3.PerspectiveCamera(TR.fovY, VW / VH, 0.1, 300);
  cam.setViewOffset(VW, VH, REG.x, REG.y, REG.w, REG.h);
  buildPost(Math.round(REG.w * RS), Math.round(REG.h * RS));                  // buildWorld() のあと（ひな形の buildPost() を置き換える）
  ```
- 毎コマ（`render(t)` の最初）：
  ```js
  function setCamera(fi) {
    cam.position.fromArray(TR.pos[fi]); cam.quaternion.fromArray(TR.quat[fi]); cam.updateMatrixWorld(true);
    // 画面の位置 → 描いた絵の位置 ＝（絵の範囲へ）×（補いの変形 H）×（画面の位置 → 実写の画素）
    const A = new T3.Matrix3().set(VW, 0, 0, 0, -VH, VH, 0, 0, 1);
    const B = new T3.Matrix3().set(1 / REG.w, 0, -REG.x / REG.w, 0, -1 / REG.h, 1 + REG.y / REG.h, 0, 0, 1);
    FX.comp.uniforms.uWarp.value.copy(B).multiply(new T3.Matrix3().set(...TR.H[fi])).multiply(A);
  }
  ```
  `render(t)`：`setCamera(fi)` → 実写を描く → `updateWorld(t)` → シーンを `FX.main` へ → `post()` → `ctx.drawImage(glc, 0, 0, W, H)` → 2D。周辺を暗くするのは最後に 2D で全体へかける（overlay のときシェーダーでは暗くしない）。
- 影：見えない路面 `new T3.Mesh(new T3.PlaneGeometry(60, 60), new T3.ShadowMaterial({ opacity: 0.5 }))`（`rotation.x = -Math.PI / 2`・`receiveShadow = true`）。太陽（DirectionalLight）は実写の影の向きに合わせ、`castShadow`。足元には、円のぼかしを描いた板（黒・`depthWrite: false`）を置き、浮くと薄くすると接地して見える。
- 地面に塗る 2D（縞を塗るなど）：塗る板だけの別シーンを、同じカメラ・同じ `post()` で描き、`ctx.globalCompositeOperation = "multiply"` で重ねてから `"source-over"` に戻す。白い塗装だけ色になり、上を歩く人は塗られない。
- 2D の絵を 3D の中に立てる（紙人形・文字の札）：キャンバスに描いて `CanvasTexture`（`colorSpace = T3.SRGBColorSpace`）にし、`PlaneGeometry` の板に貼る。`MeshBasicMaterial({ map, transparent: true, alphaTest: 0.5, side: T3.DoubleSide })`・`castShadow = true` で、絵の形の影が落ち、立体と前後に重なる。動く絵は毎コマ t から描き直して `texture.needsUpdate = true`。カメラに向けるときは `rotation.y = Math.atan2(cam.position.x - x, cam.position.z - z)`。
- 3D の出来事に 2D（効果線など）を合わせる：`p.clone().project(cam)` で描いた範囲の位置（-1〜1）にし、REG の画素へ直してから `TR.H[fi]` の逆で実写の画素へ、`W / VW` 倍で画面の位置へ。
- 確かめる：3D を描かず、地面に 1m 方眼の線だけを描いた版で `snapshot.mjs` を撮り、実写の模様に沿うか見てから作り込む。
