# video_embed_guide.md — 動画（MP4）をモーショングラフィックに組み込むときの手引き（AI エージェント向け）

動画素材をモーショングラフィックの中で使い、最後に1本の MP4 にするときは、このファイルを読んでから作業する。
2026-10-01 の技術検証（踊る人物の5秒の MP4 を使用）で確かめた方法と、つまずいた点をまとめてある。

| やり方 | 向いている使い方 | 検証の結果 |
|---|---|---|
| **A. そのまま組み込む** | 動画を四角い窓・画面の一部として見せる。色を変える・荒いドット・左右反転・分割・タイル | 成功。HTML と MP4 が1コマもずれない |
| **B. 背景を消して組み込む**（透明付き＝アルファ） | 人物だけが画面を動き回る・物の後ろを通る・増える・輪になって回る | 成功。透明な所は MP4 でも背景になる |

どちらも `tools/export.mjs` は**変えずに**書き出せる。使う道具：

| 道具 | 役目 |
|---|---|
| `tools/video_to_js.mjs` | 動画を base64 の js にする（HTML をダブルクリックで開いても読めるように） |
| `tools/make_alpha.py` | 動画の背景を AI で消し、透明付き WebM と js を作る（B のとき） |

---

## 1. 組み込みの仕組み（A・B 共通）

コマを描く関数は同期で1コマを描く決まりなので、`<video>` を毎コマ動かして待つやり方は使えない。**読み込み時（ひな形の `load()` の中）に全コマを画像として取り出しておき、`render(t)` では時刻に合うコマを描くだけ**にする。

- 作品ごとに書くのは `render(t)`（ひな形の「作品ごとに書く」部分）。`renderAt(t)` は共通の仕組みにある入口で、確認・書き出しの道具やスライダーから呼ばれ、中で `render(t)` を呼ぶ。`renderAt` は書き換えない。

**先にメモリを見積もる**（低スペックの PC が多いため。取り出したコマはすべてメモリに載る）：

- 1本あたり `幅 × 高さ × 4バイト × 取り出す fps × 使う秒数`。例：1920×1080・30fps・10秒は約 2.5GB で、多くの PC で動かない。
- 作品で使う動画をすべて足し、**合計 500MB 以下**を目安にする。超えるときは、ユーザーに聞く前に AI が次の順で減らす。
  0. 透明を使わない動画（A）で、画面いっぱいに映す・長い（10秒を超える）ときは、先に下の「長い動画は JPEG にして持つ」を使う（コマを縮めずに済む。768×432・25fps・24秒で約800MB → 数十MB）。
  1. `width` を画面に映す大きさまで縮める（画面の半分に映すなら 960 など）。
  2. `from`・`to` で、実際に使う区間だけを取り出す。
  3. `fps` を下げる（元が 30fps でも、24 や 15 で足りることが多い）。
- 減らした結果（幅・区間・fps・見積もりの MB）は、作品の README の「素材」表に書く。

1. 動画を作品の `assets/` に置き、js にする：`node tools/video_to_js.mjs <作品名>/assets/<動画>.mp4`
   - `assets/<動画>_video.js` ができ、中身は `window.VIDEO_B64["<動画>"] = { mime, data }`。
   - `fetch` は `file://`（ダブルクリックで開いたとき）で使えないため、js にして `<script src>` で読む。
2. `index.html` の `<head>` に `<script src="assets/<動画>_video.js"></script>` を入れ、下のコードを「作品ごとに書く」部分に貼る。
3. `load(progress)` の中で `V = await loadVideoFrames('<動画>', { fps: 24, width: 960, onProgress: (i, n) => progress('動画を読み込み中… ' + i + '/' + n) })` を呼ぶ。
4. `render(t)` の中で `ctx.drawImage(videoFrame(V, t - 開始秒), x, y, w, h)` のように描く。

```js
// 動画のコマを先に取り出す（load の中で1回だけ呼ぶ）
//   name：tools/video_to_js.mjs で付けた名前　fps：取り出す速さ（元の動画に合わせる）
//   width：取り出す幅（省略すると元の大きさ。メモリ節約のため、画面に映す大きさにする）
//   from・to：使う区間（元の動画の秒。省略すると全部）。返り値のコマの 0 秒目は from の位置
//   timeout：1回の待ち時間の上限（ミリ秒）。低スペックの PC で足りないときだけ増やす
async function loadVideoFrames(name, { fps = 24, width, from = 0, to, timeout = 20000, onProgress } = {}) {
  const src = window.VIDEO_B64 && window.VIDEO_B64[name];
  if (!src) throw new Error(`動画「${name}」の js が読み込まれていません`);
  const bytes = Uint8Array.from(atob(src.data), c => c.charCodeAt(0));
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = URL.createObjectURL(new Blob([bytes], { type: src.mime }));
  // 動画の知らせ（読み込めた・移動できた）を待つ。エラーや時間切れは、動画名とコマ番号付きで失敗にする
  const wait = (ev, what) => new Promise((ok, ng) => {
    const end = (f) => (x) => { clearTimeout(timer); v.removeEventListener(ev, onOk); v.removeEventListener('error', onErr); f(x); };
    const onOk = end(ok), onErr = end(() => ng(new Error(`動画「${name}」の${what}に失敗しました（Chrome か Edge で開いてください）`)));
    const timer = setTimeout(end(() => ng(new Error(`動画「${name}」の${what}が ${timeout / 1000} 秒たっても終わりません`))), timeout);
    v.addEventListener(ev, onOk); v.addEventListener('error', onErr);
  });
  try {
    await wait('loadeddata', '読み込み');
    const w = width || v.videoWidth, h = Math.round(w * v.videoHeight / v.videoWidth);
    const end = Math.min(to ?? v.duration, v.duration), n = Math.floor((end - from) * fps), frames = [];
    if (n <= 0) throw new Error(`動画「${name}」の from・to が範囲の外です（長さ ${v.duration.toFixed(2)} 秒）`);
    for (let i = 0; i < n; i++) {
      const seeked = wait('seeked', `${i + 1}コマ目の取り出し`);
      v.currentTime = from + (i + 0.5) / fps;
      await seeked;
      frames.push(await createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }));
      if (onProgress) onProgress(i + 1, n);
    }
    // 透明付きの動画なら、四隅が透明かどうか（Safari などは透明が消えて false になる）
    // 人物が四隅にかかる動画では、透明に対応していても false になるので、そのときは使わない
    const k = document.createElement('canvas'); k.width = w; k.height = h;
    const kx = k.getContext('2d', { willReadFrequently: true }); kx.drawImage(frames[0], 0, 0);
    const cornersClear = [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]].every(([x, y]) => kx.getImageData(x, y, 1, 1).data[3] < 30);
    return { frames, fps, duration: n / fps, width: w, height: h, cornersClear, bytes };
  } finally {
    URL.revokeObjectURL(v.src);
  }
}
// 動画の vt 秒目のコマ（範囲の外は最初・最後のコマ）
const videoFrame = (V, vt) => V.frames[Math.min(V.frames.length - 1, Math.max(0, Math.floor(vt * V.fps)))];
// 行って戻る再生（ループのつなぎ目でコマが飛ばない）
const pingpong = (V, x) => { const d = V.duration, m = ((x % (2 * d)) + 2 * d) % (2 * d); return m < d ? m : 2 * d - m - 0.001; };
```

このコードは、ヘッドレス Chrome で MP4（H.264）と透明付き WebM（VP9）の両方を確かめてある（全コマの取り出し・四隅の透明の判定・音の取り出し）。

### 長い動画は JPEG にして持つ（透明を使わないとき）

`loadVideoFrames` は全コマを生のまま持つので、長い動画ではメモリが足りなくなる。透明を使わない動画は、取り出したコマを JPEG にして持つ。描くときにブラウザが自動で戻すので、`render(t)` の書き方は同じ（`ctx.drawImage(V[i], …)`）。1コマ描くのに数ミリ秒増えるが、同じ t は同じコマのまま。2026-10-30 の `complete/mixed_reality_crosswalk`（768×432・600コマ）で、ダブルクリックで開いた Chrome でも読み込み・書き出しができることを確かめてある。

```js
// 動画のコマを JPEG の画像にして持つ（load の中で1回だけ）。返り値は画像の一覧（i 番目＝(i+0.5)/fps 秒）
async function loadVideoJpegs(name, { fps, from = 0, count, quality = 0.92, onProgress } = {}) {
  const src = window.VIDEO_B64 && window.VIDEO_B64[name];
  if (!src) throw new Error(`動画「${name}」の js が読み込まれていません`);
  const bytes = Uint8Array.from(atob(src.data), (c) => c.charCodeAt(0));
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  v.src = URL.createObjectURL(new Blob([bytes], { type: src.mime }));
  const wait = (ev) => new Promise((ok, ng) => {
    const timer = setTimeout(() => ng(new Error(`動画「${name}」の読み込みが終わりません`)), 20000);
    v.addEventListener(ev, () => { clearTimeout(timer); ok(); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(timer); ng(new Error(`動画「${name}」を読めませんでした（Chrome か Edge で開いてください）`)); }, { once: true });
  });
  await wait("loadeddata");
  const n = count ?? Math.floor((v.duration - from) * fps);
  const k = document.createElement("canvas"); k.width = v.videoWidth; k.height = v.videoHeight;
  const kx = k.getContext("2d"), out = [];
  for (let i = 0; i < n; i++) {
    const s = wait("seeked"); v.currentTime = from + (i + 0.5) / fps; await s;
    kx.drawImage(v, 0, 0);
    const blob = await new Promise((ok) => k.toBlob(ok, "image/jpeg", quality));
    const im = new Image(); im.src = URL.createObjectURL(blob); await im.decode();
    out.push(im);
    if (onProgress) onProgress(i + 1, n);
  }
  URL.revokeObjectURL(v.src);
  return out;
}
```

- 動画の大きさのまま持ち、描くときに画面へ広げる（`ctx.imageSmoothingQuality = "high"`）。
- 読み込みは1コマずつ移動して取り出すので、600コマで十数秒〜数十秒かかる。`onProgress` で再生ボタンに進み具合を出す。
- 実写に 3D を重ねる（地面に立たせる）ときは docs/threejs.md の 10.。

### 知っておくこと

- **Blob URL を使う理由**：同じ出どころ扱いになり、Canvas が汚れない（tainted にならない）ので、書き出しの `toDataURL` が通る。
- **取り出す速さ**：元の動画が約 24fps なら 24 で取り出す（`ffmpeg -i` の `tbr` を見る）。書き出しは 30fps なので、同じコマが2回続く所が出る（HTML でも同じ。元の動画の動きの細かさのまま）。
- **コマの時刻が少し不ぞろいな動画**がある（1コマ抜けていて 23.8fps と表示される、など）。一定の間隔で取り出せば問題ない。
- **メモリ**：1コマ＝幅×高さ×4バイト。720×960 なら約 2.8MB で、5秒（120コマ）なら約 330MB。見積もりと減らし方は、この章の最初の「先にメモリを見積もる」に従う。
- **読み込み時間**：MP4（H.264）は 120コマで約1秒、透明付き WebM（VP9）は約10秒。`onProgress` から `progress()` を呼んで、再生ボタンに「動画を読み込み中… 30/120」と出す。
- **元の動画の音**：返り値の `bytes` を `ac.decodeAudioData(V.bytes.buffer.slice(0))` に渡すと取り出せる（OfflineAudioContext でも可）。`buildAudio` の中で、動画を映し始める秒に合わせて `AudioBufferSource.start()` すれば MP4 にも入る。使うかどうかはユーザーに確認する。
  - `buildAudio` は同期の関数なので、音の取り出し（`decodeAudioData`）は `load()` の中で済ませておき、取り出した音を `buildAudio` で使う（例：`snd = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(V.bytes.buffer.slice(0))`）。
  - 動画とは別の音のファイル（BGM・効果音）は、docs/sound.md の「用意した音のファイルを使う」の手順で読む。
- **分身・ループ**：同じコマの配列を、時刻をずらして何度でも描ける。繰り返すときは `pingpong` にすると、つなぎ目でコマが飛ばない。GIF のように見せたいときは、わざと 6〜12fps に間引いてカクカクさせる。動画の一部（例：0〜1秒）だけを繰り返すなら、コマの番号を `Math.floor(t * fps) % コマ数` にする。
- **色を変える**：単色で塗った上に `globalCompositeOperation = 'luminosity'` で動画を描くと、その色の単色になる。荒いドットは小さい Canvas に描いてから `imageSmoothingEnabled = false` で拡大する。
- **透明付きの動画を光らせる**：`ctx.shadowColor` と `ctx.shadowBlur` を付けて `drawImage` すると、人物の形にそって光る。

---

## 2. 背景を消して透明付きの動画にする（B のとき）

```text
python3 tools/make_alpha.py <作品名>/assets/<動画>.mp4 --human-head
```

- `assets/<動画>_alpha.webm`（透明付き WebM）と `assets/<動画>_alpha_video.js` ができる。HTML では `loadVideoFrames('<動画>_alpha')` で読む。
- `--human-head`：人物・キャラクターのとき付ける（理由は下の「つまずいた点」1）。物（商品など）のときは付けない。
- 途中の PNG を残して見たいときは `--work <作業用フォルダ>`（作品フォルダの外の、AI の作業用フォルダにする）。

### 準備（そのパソコンで初めてのときだけ）

- Python 3 と部品：`pip install "rembg[cpu]" numpy pillow`（Windows では `py -m pip install "rembg[cpu]" numpy pillow`）。
  - **Mac で確認済み・Windows は未確認**。Windows で動かないときは、エラーの内容をユーザーに伝え、作品の README に記録する。
- AI のモデルは初回に自動でダウンロードされ、ホームフォルダの `.u2net/` に入る（birefnet-general-lite 約 224MB、u2net_human_seg 約 176MB）。
- WebM にする ffmpeg は、`npm install` で入るもの（libvpx-vp9 入り）を道具が自動で使う。

### かかる時間

- **1コマ約4秒**（Apple M3 Pro・CPU、birefnet-general-lite）。5秒・24fps（120コマ）で約8分。長い動画は比例して延びる（1秒あたり約1.6分）。
- 時間がかかるので、AI はバックグラウンドで実行し、待つ間に HTML を書く。始める前に、だいたいの時間をユーザーに伝える。

### AI モデルの選び方（検証で3コマを比べた結果）

| モデル | 結果 |
|---|---|
| `birefnet-general-lite`（**基本はこれ**。`make_alpha.py` の初期値） | 白い顔・尾羽のすき間・手まで残る。いちばんきれい |
| `u2net_human_seg`（人物用） | 人の頭の形を丸ごと残すのが得意。ただし、すき間に背景が残る（羽の間が白いまま） |
| `isnet-general-use` | 白い部分まで消えた。使えなかった |

うまくいかないときは、**代表的な3コマ**（最初・中ほど・ポーズが大きく違うコマ）で `--model` を変えて試し、暗い色の上に重ねて目で比べてから、全コマを処理する。

### つまずいた点と直し方（`make_alpha.py` に入れてある）

1. **背景と似た色の部分が消えて穴があく**（いちばん大事）
   - 検証では、白〜薄い灰色の被り物の側面が、ベージュの背景と色が近いため消えた。AI は色の差で人物と背景を見分けるため。
   - 白黒のマスク画像だけでは気づきにくい。**暗い背景に置き、大きく拡大して**見る。光るふちどり（`shadowBlur`）をかけると、穴から光が透けて見えるので見つけやすい。
   - 直し方：頭（人物の上 20〜26%）だけ `u2net_human_seg` の結果と重ねて（大きいほうを取って）穴をふさぐ → `--human-head`。体の部分に穴があるときは、この方法では直らないので、ユーザーに伝えて撮り直しや別の動画を相談する。
2. **ふちに背景の色が残る**：半透明のふちに元の背景色が混ざり、暗い背景の上で白っぽい縁になる。半透明の所の色から背景の色（そのコマの背景部分の中央値）の分を差し引いて取り除く。
3. **rembg の出力は透明な所の色が消えている**：色は元のコマから取り、透明度だけ AI の結果を使う（`only_mask=True`）。
4. **切り抜き**：全コマで透明でない範囲を合わせた四角で切り抜く（コマごとに切ると、動いた範囲が保てない）。幅と高さは偶数にする。
5. **WebM の作り方**：`-c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -metadata:s:v:0 alpha_mode=1`。ffmpeg で読み直して確かめるときは、入力の前に `-c:v libvpx-vp9` を付ける（付けないと透明が読めない）。

### 透明付き WebM の注意

- **Safari は透明付き WebM（VP9）を透明のまま再生できない**。HTML の確認は Chrome か Edge で行い、ユーザーにもそう伝える。
- HTML では `cornersClear` が `false` のとき、再生ボタンに「このブラウザは透明な動画に対応していません。Chrome で開いてください」と出す（黙って四角いまま続けない）。
- 書き出した MP4 は透明を使わない普通の動画なので、どこでも再生できる。

---

## 3. HTML と MP4 が同じか確かめる

`tools/export.mjs` の表示（長さ・解像度・最大音量・容量）に加えて、次を行う。

- `node tools/snapshot.mjs <作品名> 秒 秒 … --compare` を実行する。動画が映っている秒を必ず入れる。
  - 道具は、HTML のコマと MP4 の n−1・n・n+1 番目のコマを比べ（PSNR という似ている度合いの数字）、**n 番目がいちばん近ければ OK** と表示する（検証では同じ番号で 38〜41dB、隣は 16〜35dB）。
  - 動画の部分だけを細かく比べたいときは、`review/frames/` の `t_<秒>.png`（HTML）と `mp4_<秒>.png`（MP4）を、両方同じ範囲で `crop` してから `ffmpeg -i a.png -i b.png -lavfi psnr -f null -` で比べる。
- 透明付きのときは、MP4 のコマを目で見て、透明だった所に黒や白の四角が出ていないか確かめる。
- 画面にコマの番号（例：「FRAME 092/121」）を小さく出しておくと、見比べが楽になる。

**つまずき**：Mac のターミナル（zsh）では、`TS="1 2 3"; node a.mjs $TS` のように変数に入れた一覧が**区切られず1つの値として渡る**。時刻は変数に入れず、`node tools/snapshot.mjs <作品名> 1 2 3` のようにそのまま並べて書く。

---

## 4. ユーザーに伝えること（撮影・素材の選び方）

背景を消す前提の動画は、撮り方で仕上がりと手間が大きく変わる。動画を新しく撮るなら、先に次を伝える。

- 人物と**はっきり違う色の無地の背景**（緑や青の布が理想。この場合は AI を使わず、ffmpeg の `chromakey` で「その色だけ消す」方法が使え、速く、髪の毛の先まできれい）
- **明るく、影が出にくい照明**。動きが速すぎてぶれないようにする
- **背景と同じ色の服や小物を使わない**（白い壁の前の白いシャツなど）

実写の地面に 3D を立たせる（追跡する）動画の選び方・撮り方は docs/threejs.md の 10-1.（三脚で固定がいちばん楽）。

人物の動画は AI が最も得意な対象なので、多くの場合きれいに消せる。ただし、髪の毛の先・背景と同じ色の服・ぶれ・人の重なりは、人物でも難しい。

---

## 5. 作業の順番（チェックリスト）

- [ ] 動画の長さ・大きさ・fps・音の有無を `ffmpeg -i` で確かめる（ffmpeg は `node_modules/ffmpeg-static/` にある）
- [ ] 元の音を使うか、ユーザーに確認する
- [ ] 動画を作品の `assets/` にコピーし、作品の README の「素材」表に出典を書く
- [ ] （背景を消すとき）時間の目安をユーザーに伝え、`tools/make_alpha.py` をバックグラウンドで実行 → 暗い背景の上で拡大して、穴とふちを確かめる
- [ ] （そのまま使うとき）`tools/video_to_js.mjs` で js にする
- [ ] HTML では `load()` の中で `loadVideoFrames` を呼び、読み込みの進み具合を `progress()` で再生ボタンに出す
- [ ] `node tools/snapshot.mjs` のコマ画像で確かめる（動画の上に文字や飾りが重なっていないか、透明の穴がないか）
- [ ] 承認後に `tools/export.mjs` で書き出し、`snapshot.mjs --compare`（3.）で HTML と比べる。結果を作品の README の「MP4 の書き出し」に書く
