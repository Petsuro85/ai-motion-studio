# 動きの部品（motion_kit.js）

HTML制作のときに読む。作品フォルダの `motion_kit.js`（ひな形からのコピー。作品では変更しない）が、動きの計算をまとめて持っている。ひな形の `index.html` では、すでに次の1行で使える状態になっている。

```js
const { clamp, lerp, seg, ease, spring, interp, win, stagger, hit, cycle, scenes, transition, mixColor, rand, noise, wiggle } = MotionKit;
```

**作品の中で `clamp`・`lerp`・イージング・ばね・乱数を書き直さない。** 作品ごとに書くと、名前も曲がり方もばらばらになり、動きの質感がそろわない。足りない動きは作品用の補助関数として、この部品を組み合わせて作る。

曲線の形と動きは `styles/motion_samples.html`（ダブルクリックで開く）で見比べられる。

## 古い作品（motion_kit.js が無い作品）

場面を足すなどで動きを書くときは、ひな形の `motion_kit.js` を作品フォルダにコピーし、`index.html` の `<script src="sound_kit.js"></script>`（無ければ `scene_data.js`）の次に `<script src="motion_kit.js"></script>` を足す。作品に `clamp`・`lerp`・`seg` などが既にあるときは、上の1行をそのまま足すと名前がぶつかって動かなくなる。既存の関数はそのままにし、使う部品だけ `const M = MotionKit;` として `M.spring(…)` のように呼ぶ（既存の動きの見た目を変えないため、書き換えは頼まれたときだけ）。

## 基本の書き方

動きは「いつ（seg）」「どう曲がるか（ease）」「どこからどこへ（lerp）」の3つに分けて書く。

```js
const p = ease.outCubic(seg(t, 1.0, 1.6));   // 1.0〜1.6秒で 0→1。終わりをゆっくり
const x = lerp(-200, W / 2, p);              // 画面の左外から中央へ
ctx.globalAlpha = p;
```

| 部品 | 使い方 | 返すもの |
|---|---|---|
| `seg(t, a, b)` | t が a→b のどこか | 0〜1（外側は 0 か 1） |
| `lerp(a, b, u)` | a と b の間 | 数 |
| `clamp(x, a=0, b=1)` | 範囲に収める | 数 |
| `remap(x, a, b, c, d, e)` | x が a→b のとき c→d（イージング e を通す） | 数 |
| `interp(t, [秒…], [値…], { ease })` | キーフレーム。値は数か `[x, y]` など。ease は1つか区間ごとの配列 | 数か配列 |
| `win(t, a, b, 入り=0.3, 出=0.3)` | a〜b の間だけ見える（入りと出をなめらかに） | 0〜1 |
| `stagger(t, i, start, dur, gap, e)` | i 番目を gap 秒ずつ遅らせて dur 秒で 0→1（1字ずつ・1つずつ出す） | 0〜1 |
| `hit(t, 秒か秒の配列, dur=0.3)` | 出来事の直後に 1、dur 秒で 0 に戻る（拍・衝撃で弾ませる） | 0〜1 |
| `cycle(t, 周期, ずらし=0)` | 周期でくり返す（回転・点滅） | 0〜1 |
| `mixColor(色a, 色b, u)` | 2色の間（`#rgb`・`#rrggbb`・`#rrggbbaa`・`rgb()`） | `"rgb(…)"` |

## イージングの選び方

`ease.名前(x)` は 0〜1 を受け取り、0 で 0・1 で 1 を返す。

| 場面 | 使う | 理由 |
|---|---|---|
| 画面に入ってくる・現れる | `outCubic`（標準）・`outQuart`・`outExpo`（勢いよく） | 速く入って、ゆっくり止まると自然に見える |
| 画面から出ていく・消える | `inCubic`・`inQuart` | ゆっくり動き出して、速く去る |
| 画面の中で場所を移す・カメラを動かす | `inOutCubic`・`inOutSine`（穏やか） | 動き出しも止まりもなめらか |
| ポップに飛び出す | `outBack`（少し行き過ぎて戻る）・`ease.back(3)`（もっと行き過ぎる） | 元気・楽しさ |
| 弾む・落ちて跳ねる | `outBounce` | 床に落ちる物 |
| びよんと揺れて止まる | `outElastic` か `spring(…, "bouncy")` | ゴム・ばねの感じ |
| ずっと同じ速さ（回転・流れる背景・時計） | `linear` | 一定であることが自然な動き |
| コマ撮り風・カクカク | `ease.steps(n)` | 手作り感 |
| デザインツールの曲線をそのまま | `ease.bezier(x1, y1, x2, y2)` | CSS の cubic-bezier と同じ値 |

全部の名前：`linear`、`in/out/inOut` ＋ `Quad`・`Cubic`・`Quart`・`Quint`・`Sine`・`Expo`・`Circ`・`Back`（例：`outQuint`。Back は `inBack`・`outBack`・`inOutBack`）、`outElastic`、`outBounce`、`smooth`、`smoother`。作る道具は `bezier`・`back(s)`・`steps(n)`・`reverse(f)`（in と out を入れ替える）。

- **`linear` で出入りさせない。** 機械的で安っぽく見えるいちばんの原因。
- 強さは Sine ＜ Quad ＜ Cubic ＜ Quart ＜ Quint ＜ Expo の順。迷ったら Cubic。高級・静かな作品は Sine〜Cubic、勢いのある作品は Quart〜Expo。
- 1つの作品では、出入りに使うイージングを2〜3種に絞る（質感がそろう）。
- スタイルのカタログ（`presets.easing`）の `easeInOutSine` などは、`ease.inOutSine` のように先頭の ease を外した名前で呼ぶ。

## ばね（spring）

物理のばねの動き。行き過ぎて戻る・揺れて止まるなど、イージングより「物」らしく見える。

```js
const s = spring(t - 2.0, "bouncy");                 // 2.0秒から動き始める。0→1（行き過ぎると 1 を超える）
const scale = lerp(0, 1, s);
const y = spring(t - 3, { from: H, to: H / 2, stiffness: 200, damping: 15 });   // 値を直接
const next = 2.0 + springTime("bouncy");             // ほぼ止まる秒（次の動きを始める目安）
```

| 名前 | 感じ | 止まるまで |
|---|---|---|
| `default` | ほどよく1回行き過ぎる | 約0.9秒 |
| `soft` | ふわっと、行き過ぎずに止まる | 約0.8秒 |
| `snappy` | きびきび止まる（文字・UI向け） | 約0.4秒 |
| `bouncy` | ぽよんと何度か跳ねる（ポップな出現） | 約1.2秒 |
| `heavy` | 重い物がゆっくり落ち着く | 約1.7秒 |

細かく決めるときは `{ stiffness, damping, mass, velocity, from, to }`。stiffness（硬さ）を上げると速く、damping（止める力）を下げるとよく揺れ、mass（重さ）を上げるとゆったりする。

- ばねは尺を秒で指定できない。場面の区切りに間に合うかは `springTime` で確かめる。
- 行き過ぎで 1 を超えるので、透明度に使うときは `clamp` する（大きさ・位置にはそのまま使ってよい）。

## 場面と切り替え

場面が2つ以上ある作品は、場面ごとに描く関数を分け、`SC.render` で描く。区切りの切り替え（ディゾルブ・ワイプなど）を毎回手で書かない。

```js
const SC = scenes(scene.timeline.scenes, DURATION);   // 例：[0, 4, 8]（場面の区切りの秒）
// 場面ごとに描く関数。c に描く（作品の ctx ではない）。s.local は場面の頭からの秒、s.p は場面の中の 0〜1
function sceneIntro(c, s) { c.fillStyle = scene.colors.background; c.fillRect(0, 0, W, H); … }
function sceneMain(c, s) { … }
function sceneLogo(c, s) { … }
const SCENES = [sceneIntro, sceneMain, sceneLogo];
const CUTS = [{ kind: "slide", dir: "left" }, { kind: "iris", dur: 0.8, align: "start" }];   // 1つ目・2つ目の区切りの切り替え

function render(t) {
  SC.render(ctx, t, SCENES, CUTS);
}
```

**場面を描く関数の決まり**

- **渡された `c` に描く。** 切り替えの最中は、前後の場面を別のキャンバスに描いてから重ねる。作品の `ctx` に直接描くと、その場面だけ切り替えからはみ出す。
- **背景も場面の中で塗る**（`c.fillRect(0, 0, W, H)`）。塗らない所は切り替えの最中に透けて、MP4 では黒になる。
- `c` の状態（色・変形・透明度）は、関数を抜けると元に戻る。前の場面の設定を引き継がない。
- 切り替えの最中、前の場面は区切りを過ぎても描かれる（`s.local` が場面の長さを超える）。後の場面は区切りより前から描かれる（`s.local` がマイナス）。動きを `seg`・`ease` で書いていれば、自然に始まりと終わりの形で止まる。

**切り替えの書き方**：`{ kind, dur, align, ease, … }` か、kind の名前だけ（`"fade"`）。`null` はその区切りで切り替えない（ぱっと替わる）。

| kind | 見え方 | 指定できること |
|---|---|---|
| `fade` | 前の絵に後の絵が溶け込む（ディゾルブ） | |
| `dip` | いったん1色になってから後の絵（暗転・白転） | `color`（初期値 黒） |
| `slide` | 前の絵を押し出して後の絵が入る | `dir` |
| `cover` | 前の絵の上に後の絵がすべり込む（前の絵は少し暗く沈む） | `dir` |
| `wipe` | 境目が横切って後の絵に替わる | `dir`・`soft`（境目のぼかし 0〜1） |
| `iris` | 円が広がって後の絵が現れる | `x`・`y`（中心。0〜1）・`soft` |
| `zoom` | 前の絵が手前に飛び、後の絵が奥から寄ってくる | `color`（すき間の色） |
| `blur` | 前の絵がぼけて消え、後の絵がぼけた状態から合う | `amount`（ぼかしの強さ。初期値 24px） |
| `blinds` | 細い帯ごとに少しずつずれて替わる | `dir`・`count`（帯の数。初期値 8） |
| `cut` | 真ん中でぱっと替わる | |

- `dir` は「絵が動く向き」：`left`（初期値）・`right`・`up`・`down`。`left` なら後の絵が右から入ってくる。
- `dur`：切り替えの秒（初期値 0.6）。`align`：`center`（区切りをまたぐ。初期値）・`start`（区切りから始める）・`end`（区切りで終える）。前後の場面からはみ出すとエラーになる。
- `ease`：進み方。初期値は fade・dip・blur が `ease.inOutSine`、ほかは `ease.inOutCubic`。
- 見た目は `styles/motion_samples.html` の「場面の切り替え」で見比べられる。

**選び方**

- 1つの作品で使う切り替えは1〜2種にそろえる。区切りごとに全部違うと落ち着かない。
- 落ち着いた・上品な作品：`fade`・`dip`・`blur`。勢いのある作品：`slide`・`wipe`・`zoom`。ポップ・にぎやか：`iris`・`blinds`・`cover`。
- 曲の区切りに合わせる切り替えは `align: "end"`（区切りの瞬間に替わり終わる）か `"start"`（区切りの瞬間に動き出す）にすると、拍に乗る。
- 「芯のアイデア」（ひとつの形が姿を変えて全場面をつなぐ）でつなぐ区切りは、切り替えを使わず `null` にし、場面の中の動きでつなぐ。

**自分で組み立てるとき**：`transition(ctx, k, 前を描く関数, 後を描く関数, { kind, … })` で、k（0〜1）の進み具合を自分で決めて重ねられる。k は `SC.cut(t, i, dur, align)` で求める。場面の中の秒だけ欲しいときは `SC.at(t)`（`{ i, start, end, dur, local, p }`）。

## モーションブラー（速い動きのぶれ）

速く動く物に、カメラで撮ったようなぶれを付ける。作品の `render(t)` は変えず、scene.json に1行足すだけ。

```json
"motionBlur": { "samples": 8, "shutter": 0.5 }
```

- 書き出しと snapshot でだけかかる。ダブルクリックの再生ではかからない（毎コマ何回も描くと再生が間に合わないため）。かかり具合は `node tools/snapshot.mjs <作品名> 秒 …` のコマで確かめる。
- `samples`：1コマを何回描いて重ねるか（2〜32。初期値 8）。とても速い動き（1コマで物の幅より大きく動く）で、ぶれが何重かに分かれて見えたら 16 にする。
- `shutter`：1コマのうちシャッターが開いている割合（0〜1。初期値 0.5＝映画の標準）。大きいほど長くぶれる。
- 書き出しは samples 回ほど描くぶん遅くなる（8回で約2〜3倍）。止まっている物はぶれないので、ゆっくりした作品には付けない。
- 向いている作品：速い移動・回転・カメラの振り・`slide`・`zoom` の切り替えが多い作品。静かな作品・文字を読ませる作品には付けない。

## 乱数・ゆらぎ

`Math.random()` は使わない（同じ秒で毎回違う絵になる）。

| 部品 | 使い方 |
|---|---|
| `rand(番号, salt=0)` | 番号（整数）から 0〜1 の乱数。同じ番号なら同じ値。1つの物に複数の乱数が要るときは salt を変える（`rand(i)`・`rand(i, 1)`） |
| `noise(x, seed=0)` | なめらかなゆらぎ（-1〜1）。x が 1 増えるごとに次の山・谷へ |
| `wiggle(t, 回数=2, 幅=1, seed=0)` | 手持ちカメラのような揺れ。1秒に「回数」ほど、±幅の範囲 |

```js
for (let i = 0; i < 80; i++) {
  const x = rand(i) * W, y = rand(i, 1) * H, r = 2 + rand(i, 2) * 6;   // 粒の位置と大きさは番号から
  …
}
ctx.translate(wiggle(t, 1.5, 6), wiggle(t, 1.5, 6, 3));               // 画面全体をゆらす（x と y で seed を変える）
```

### 場所でも変わるゆらぎ（simplex-noise）

`noise` は1つの数（時刻など）に沿ったゆらぎ。**場所と時刻の両方**で変わるゆらぎ（流れる粒・輪郭が続いてうねる・水面や煙のような模様）は simplex-noise を使う。入れ方：`node tools/add_lib.mjs <作品名> simplex`。

```js
const N = SimplexNoise.create(12345);    // render の外で1回。seed（整数）が同じなら同じゆらぎ
N.noise2D(x, y)  N.noise3D(x, y, t)  N.noise4D(x, y, z, t)   // どれも -1〜1
// 輪郭が続いてうねる丸：円の上の点 (cos, sin) と時刻で取る（つなぎ目ができない）
const r = R + 50 * N.noise3D(Math.cos(a) * 0.9, Math.sin(a) * 0.9, t * 0.35);
// 粒の流れ：場所と時刻で向きを決める（近くの粒が同じ流れに乗る）
const ang = N.noise3D(x * 0.002, y * 0.002, time * 0.12) * Math.PI * 2;
```

- 座標に掛ける数（0.002 など）が小さいほど大きくゆるやかな模様、時刻に掛ける数が小さいほどゆっくり変わる。
- 流れに乗って動く粒は、前のコマの位置を覚えない。生まれた時刻から決まった刻み（1/30秒）で動きを足し直して今の位置を求め、寿命で生まれ直させる（例：`complete/lib_compare_a1/`）。粒の数×寿命のコマ数が計算量になる。
- `SimplexNoise.createNoise3D()` を乱数なしで呼ぶとエラー（省くと毎回違う値になるため）。ふつうは `create(seed)` を使う。

## 曲の拍に合わせる

```js
const kicks = MUSIC[0]?.kicks() || [];          // render の外で1回だけ作る（拍の秒の一覧）
const pump = 1 + 0.06 * hit(t, kicks, 0.25);   // 拍のたびに少し大きくなって戻る
```

## 形が変わる動き・手描きの線（Paper.js・Rough.js）

位置・回転・大きさではなく、**形そのもの**が変わる動き（くっつく・ちぎれる・くり抜きが広がる）と、**手描きの線**（描き進める・線がわずかに描き替わる）に使う。部品は `libs/shape_kit.js`（ShapeKit）。使わない作品には入れない。

**入れ方**：`node tools/add_lib.mjs <作品名> shape_kit rough`（形だけなら `shape_kit`。complete/ の作品は `complete/<作品名>`）。作品の `assets/` にコピーされるので、表示された `<script>` の行を index.html の `motion_kit.js` の後に足し、作品の README の「素材」表に「Paper.js 0.17.0・Rough.js 4.6.6（MIT）」と書く。

```js
const SK = ShapeKit.create({ width: W, height: H });   // render の外で1回だけ
const { P, pt } = SK;                                     // Paper.js（形の計算）と点
```

| 部品 | 使い方 |
|---|---|
| `SK.fill(ctx, 形, 色, { alpha })`・`SK.stroke(ctx, 形, 色, 太さ, { alpha, dash })` | Paper.js の形を作品の ctx に描く |
| `SK.clip(ctx, 形, c => …)` | 形の内側だけに描く（形の窓から別の絵を見せる） |
| `SK.cutout(ctx, k, 前を描く, 後を描く, k => 形)` | くり抜きの切り替え。前の絵に形の窓を開けて後の絵を見せる。k は 0〜1（`SC.cut` などで求める）。形は k = 1 で画面を覆う大きさにする |
| `SK.metaballs(ctx, [{x, y, r}, …], 色, { v, reach })` | メタボール。円どうしが近いと橋でつながり、離れるとちぎれる。半透明（`{ alpha }`・`"rgba(…)"` の色）でも重なりは濃くならない。`SK.metaBridge(円1, 円2)` で橋の形だけも取れる |
| `SK.roughParts(名前, SK.boil(t), (seed, G) => G.circle(0, 0, 200, { seed, … }))` | 手描きの形を作る（作り置きされる）。**受け取った seed を必ず options に入れる**（入れないとエラー） |
| `SK.roughDraw(ctx, 部品, { lineK, fillK, outline, box, sweep })` | 手描きの形を描く。`lineK`：輪郭を描き進める割合、`fillK`：塗りを `box` の左から広げる割合、`outline`：輪郭の線の色（塗りの線と見分ける）、`sweep`：閉じた輪郭を原点のまわりに描き進める半径 |
| `SK.scribble(ctx, t, 名前, make, x, y, k, { outline })` | 下線・囲みなどの書き込みを x・y を中心に k まで描き進める。線はゆらぐ |
| `SK.boil(t, { fps: 8, n: 3 })` | 線のゆらぎの番号。1秒に fps 回、n 種類の描き方を順に切り替える |

**形から形への変形（flubber）**：丸 → 星 → ロゴのように、形をなめらかに変える。点の対応を自動で合わせるので、途中でねじれたり縮んだりしにくい。入れ方：`node tools/add_lib.mjs <作品名> flubber`（ShapeKit と一緒に使うなら `shape_kit flubber`）。

```js
// render の外で1回だけ作る（作るのが重い）。形は Paper.js の形の pathData か、SVG のパス文字列
const toStar = flubber.interpolate(circle.pathData, star.pathData, { maxSegmentLength: 8 });
// render の中：k（0〜1）を渡すとその時点の形（パス文字列）が返る
SK.fill(ctx, toStar(ease.inOutCubic(seg(t, 1, 2.5))), scene.colors.accent, { rule: "nonzero" });   // ShapeKit なしなら ctx.fill(new Path2D(…))
```

- `maxSegmentLength` を小さくするほどなめらか（重くなる）。8〜10 が目安。
- 1つの輪郭どうしで変える。**穴のある形（ドーナツ・文字の「ロ」など）は外側だけで補間され、最初と最後のコマで穴が急に現れる。** 穴は別の形として透明度で出し入れする。
- 1つの形を何個かに分ける・何個かを1つにまとめるときは `flubber.separate(1つ, [何個か])`・`flubber.combine([何個か], 1つ)`（返すのは関数の一覧）。

### 文字をパスにする（textPaths）

`fillText` は文字を塗るだけ。文字の**輪郭を線で描き進める・点やはらいなど文字の中の輪郭を1つずつ動かす・Rough.js で手描きにする・flubber で別の文字や形に変える**ときは、文字をパスにする。書体（`fonts/`）から1文字ずつ取り出すので、見た目と字送りは `fillText` と同じ。

1. scene.json に `textPaths` を書く（`key` は `text` の名前。書体と太さは `fonts/` に入っているもの）。
   ```json
   "textPaths": [{ "key": "title", "font": "Noto Sans JP", "weight": 900, "size": 160, "letterSpacing": 0, "lineHeight": 1.3 }]
   ```
2. `node tools/validate.mjs <作品名>` で `assets/text_paths.js` ができる（文言を直したときも validate で作り直される。作り直さずに書き出そうとすると道具が止まる）。
3. index.html の `scene_data.js` の後に `<script src="assets/text_paths.js"></script>` を足す。

```js
// render の外で1回：文字ごとの Path2D と輪郭の長さ（長さ・文字の中の輪郭 item.children は ShapeKit の Paper.js で取る）
const T = TEXT_PATHS.title;                 // { size, lineHeight, lines: [{ y, width, glyphs: [{ ch, x, adv, d }] }] }
const ox = W / 2 - T.lines[0].width / 2, by = H / 2 + T.size * 0.36;   // 横の真ん中・ベースライン
const GLYPHS = T.lines.flatMap((line) => line.glyphs.filter((g) => g.d).map((g) => ({ ...g, y: line.y, p2d: new Path2D(g.d), len: SK.P.PathItem.create(g.d).length })));
// render の中：輪郭を1文字ずつ線で描き進める
GLYPHS.forEach((g, i) => {
  const k = seg(t, 0.3 + i * 0.1, 1.3 + i * 0.1);
  ctx.save(); ctx.translate(ox + g.x, by + g.y);
  ctx.setLineDash([g.len * k, g.len]); ctx.stroke(g.p2d);
  ctx.restore();
});
```

- d は文字の原点（左端・ベースライン）が (0, 0)。`x` は行の左端から、`y` は1行目のベースラインからの位置（px）。
- 改行は文言の `\n`。自動の折り返しはしない。文字と文字の間隔の調整（カーニング）は同じ分割ファイルの文字どうしだけ効く（日本語ではほぼ影響なし）。
- Paper.js の形・長さ・文字の中の輪郭は、文字ごとに render の外で1回だけ作る（毎コマ作ると重い）。
- 穴のある文字（「口」「あ」「A」「8」など）を flubber で変形すると、途中で穴が消える（上の「形から形への変形」）。
- 書体に入っていない文字は validate がエラーにする。作例：`complete/lib_compare_a2/`（試作で作ったパスを使っている）。

```js
// 例：メタボールがちぎれた後、手描きの丸を描き進める
const balls = [{ x: 960, y: 540, r: 120 }, { x: 960 + 400 * ease.outCubic(seg(t, 0, 1.5)), y: 540, r: 60 }];
SK.metaballs(ctx, balls, scene.colors.accent);
ctx.save(); ctx.translate(960, 540);
SK.roughDraw(ctx, SK.roughParts("ring", SK.boil(t), (seed, G) => G.circle(0, 0, 360, { seed, stroke: "#fff", strokeWidth: 4, roughness: 1.6 })),
  { lineK: seg(t, 1.5, 2.5), outline: "#fff", sweep: 220 });
ctx.restore();
```

**守ること**

- Paper.js は形の計算だけに使う。`paper.view`・`onFrame`・`paper.setup(canvas)` は使わない（前のコマに頼る動きになり、書き出しで絵が変わる）。
- 形は `render(t)` の中で毎コマ作って捨ててよい（Paper.js の画面には溜まらない）。重い形（`unite` を何度も重ねる等）は、t によらない部分を render の外で1回だけ作る。
- 手描きの形の名前は作品の中で重ならないようにする（同じ名前・同じゆらぎ番号は同じ線になる）。名前と make の中身を変えたら名前も変える。
- 平らな絵を回して見せるより、`SK.boil(t)` で線をわずかに描き替える方が安っぽくならない。
- Rough.js の輪郭は短い線の集まり。閉じた形の輪郭を描き進めるときは `sweep` を使う（`lineK` だけだと点線のように見える）。
- 前のコマを覚えて動く表現（ひも・群れ・物理）は、t の式に置き換えるか、0秒から決まった刻みで計算し直すか、先に計算した位置を scene_data に入れる。
- 画像の画素を読む表現（ラスター）は、ダブルクリックで開くと動かない。Node で先にデータにしておく。
- 作例：`complete/paper_js_showcase/`（公式作例8つを動画にした技術検証。部品化の前の書き方なので、新しい作品では ShapeKit を使う）。
