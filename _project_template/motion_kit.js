/* motion_kit.js — motion_graphics_template の動きの部品（外部ファイルなし・同じ t なら必ず同じ値）
 *
 * 使い方（index.html）：
 *   <script src="motion_kit.js"></script> を scene_data.js の後に足す（ひな形には入っている）
 *   const { clamp, lerp, seg, ease, spring, interp, win, stagger, hit, cycle, scenes, transition, mixColor, rand, noise, wiggle } = MotionKit;
 *   const p = ease.outCubic(seg(t, 1.0, 1.6));                       // 1.0〜1.6秒で 0→1、終わりをゆっくり
 *   const y = lerp(H + 100, H / 2, spring(t - 2.0, "bouncy"));       // 2.0秒から、ばねで跳ねて止まる
 *   scenes(starts, DURATION).render(ctx, t, [場面0, 場面1], ["fade"]);   // 場面を描き、区切りを切り替えでつなぐ
 * 選び方・一覧：../docs/motion.md。見本：styles/motion_samples.html
 * 作品の中で clamp・lerp・イージング・乱数を書き直さない（質感がそろわなくなる）。
 */
(function (root) {
"use strict";
const VERSION = "1.1.0";
const { PI, sin, cos, pow, sqrt, exp, abs, min, max, floor } = Math;

// ---------- 基本 ----------
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const lerp = (a, b, u) => a + (b - a) * u;
// t が a→b のどこか（0〜1、外側は 0 か 1）。a === b なら a で 0→1 に切り替わる
const seg = (t, a, b) => (b === a ? (t >= a ? 1 : 0) : clamp((t - a) / (b - a)));
// x が a→b のとき c→d（イージング e を通す）
const remap = (x, a, b, c, d, e) => lerp(c, d, (e || ease.linear)(seg(x, a, b)));

// ---------- イージング（0〜1 を受け取り、0 で 0・1 で 1 を返す。範囲外は切り詰める） ----------
const C1 = 1.70158, C2 = C1 * 1.525;
const pin = (f) => (x) => (x <= 0 ? 0 : x >= 1 ? 1 : f(x));
const inOutOf = (fin) => (x) => (x < 0.5 ? fin(2 * x) / 2 : 1 - fin(2 - 2 * x) / 2);
const powIn = (n) => (x) => pow(x, n);
const powOut = (n) => (x) => 1 - pow(1 - x, n);
const backIn = (s) => (x) => (s + 1) * x * x * x - s * x * x;
const backOut = (s) => (x) => 1 + (s + 1) * pow(x - 1, 3) + s * pow(x - 1, 2);
function bounceOut(x) {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
}
// CSS の cubic-bezier(x1, y1, x2, y2) と同じ曲線（デザインツールの値をそのまま使える）
function bezier(x1, y1, x2, y2) {
  if (![x1, x2].every((v) => v >= 0 && v <= 1)) throw new Error("bezier の x1・x2 は 0〜1 にしてください");
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (s) => ((ax * s + bx) * s + cx) * s, dX = (s) => (3 * ax * s + 2 * bx) * s + cx;
  return pin((x) => {
    let s = x;
    for (let i = 0; i < 8; i++) { const e = X(s) - x, d = dX(s); if (abs(e) < 1e-7) break; if (abs(d) < 1e-6) break; s -= e / d; }
    if (abs(X(s) - x) > 1e-5) { let lo = 0, hi = 1; s = x; for (let i = 0; i < 40; i++) { if (X(s) < x) lo = s; else hi = s; s = (lo + hi) / 2; } }
    return ((ay * s + by) * s + cy) * s;
  });
}
const ease = {
  linear: pin((x) => x),
  inQuad: pin(powIn(2)), outQuad: pin(powOut(2)), inOutQuad: pin(inOutOf(powIn(2))),
  inCubic: pin(powIn(3)), outCubic: pin(powOut(3)), inOutCubic: pin(inOutOf(powIn(3))),
  inQuart: pin(powIn(4)), outQuart: pin(powOut(4)), inOutQuart: pin(inOutOf(powIn(4))),
  inQuint: pin(powIn(5)), outQuint: pin(powOut(5)), inOutQuint: pin(inOutOf(powIn(5))),
  inSine: pin((x) => 1 - cos((x * PI) / 2)), outSine: pin((x) => sin((x * PI) / 2)), inOutSine: pin((x) => -(cos(PI * x) - 1) / 2),
  inExpo: pin((x) => pow(2, 10 * x - 10)), outExpo: pin((x) => 1 - pow(2, -10 * x)), inOutExpo: pin(inOutOf((x) => pow(2, 10 * x - 10))),
  inCirc: pin((x) => 1 - sqrt(1 - x * x)), outCirc: pin((x) => sqrt(1 - pow(x - 1, 2))), inOutCirc: pin(inOutOf((x) => 1 - sqrt(1 - x * x))),
  inBack: pin(backIn(C1)), outBack: pin(backOut(C1)), inOutBack: pin(inOutOf(backIn(C2))),
  outElastic: pin((x) => pow(2, -10 * x) * sin((x * 10 - 0.75) * ((2 * PI) / 3)) + 1),
  outBounce: pin(bounceOut),
  smooth: pin((x) => x * x * (3 - 2 * x)),                       // なめらかな S 字（smoothstep）
  smoother: pin((x) => x * x * x * (x * (x * 6 - 15) + 10)),     // さらになめらか（smootherstep）
  // 作る道具
  bezier,
  back: (s = C1) => pin(backOut(s)),                             // 行き過ぎの量を変えた outBack（s が大きいほど行き過ぎる）
  steps: (n) => pin((x) => floor(x * n) / n),                    // n 段のカクカク（コマ撮り風）
  reverse: (f) => (x) => 1 - f(1 - x),                           // in と out を入れ替える
};

// ---------- ばね ----------
// t：動き始めてからの秒（0 以下は from のまま）。opts は名前（下の SPRINGS）か { stiffness, damping, mass, velocity, from, to }
// 数式で解いているので、どの t から描いても同じ値になる（前のコマに頼らない）
const SPRINGS = {
  default: { stiffness: 100, damping: 10 },   // ほどよく1回行き過ぎる
  soft: { stiffness: 80, damping: 18 },       // ふわっと行き過ぎずに止まる
  snappy: { stiffness: 300, damping: 26 },    // きびきび止まる（UI・文字向け）
  bouncy: { stiffness: 220, damping: 9 },     // ぽよんと何度か跳ねる（ポップな出現）
  heavy: { stiffness: 60, damping: 13, mass: 2 },  // 重い物がゆっくり落ち着く
};
function springOpts(opts) {
  const o = typeof opts === "string" ? SPRINGS[opts] : opts || {};
  if (!o) throw new Error(`ばねの名前「${opts}」はありません（${Object.keys(SPRINGS).join("・")}）`);
  const s = { stiffness: 100, damping: 10, mass: 1, velocity: 0, from: 0, to: 1, ...o };
  if (!(s.stiffness > 0 && s.damping >= 0 && s.mass > 0)) throw new Error("ばねの stiffness・mass は正の数、damping は 0 以上にしてください");
  return s;
}
// 0→1 の進み具合（行き過ぎると 1 を超える）
function springUnit(t, s) {
  if (t <= 0) return 0;
  const w0 = sqrt(s.stiffness / s.mass), z = s.damping / (2 * sqrt(s.stiffness * s.mass)), x0 = -1, v0 = s.velocity;
  let x;
  if (z < 1) { const wd = w0 * sqrt(1 - z * z); x = exp(-z * w0 * t) * (x0 * cos(wd * t) + ((v0 + z * w0 * x0) / wd) * sin(wd * t)); }
  else if (z === 1) x = exp(-w0 * t) * (x0 + (v0 + w0 * x0) * t);
  else { const q = sqrt(z * z - 1), r1 = -w0 * (z - q), r2 = -w0 * (z + q), c2 = (v0 - r1 * x0) / (r2 - r1); x = (x0 - c2) * exp(r1 * t) + c2 * exp(r2 * t); }
  return 1 + x;
}
function spring(t, opts) { const s = springOpts(opts); return lerp(s.from, s.to, springUnit(t, s)); }
// ばねがほぼ止まるまでの秒（行き過ぎが tol 未満になる時刻）。次の動きを始める秒を決めるのに使う
function springTime(opts, tol = 0.005) {
  const s = springOpts(opts); let last = 0;
  for (let i = 1; i <= 2400; i++) { const t = i / 120; if (abs(1 - springUnit(t, s)) >= tol) last = t; }
  return Math.round(last * 1000) / 1000;
}

// ---------- キーフレーム ----------
// interp(t, [0, 1, 2], [0, 100, 40], { ease }) … 秒の並びと値の並びをつなぐ。値は数か数の配列（[x, y] など）
// ease は1つ（全区間）か、区間ごとの配列。範囲の外は端の値のまま
function interp(t, times, values, opts = {}) {
  if (times.length !== values.length || times.length < 2) throw new Error("interp の秒と値は同じ数（2つ以上）にしてください");
  for (let i = 1; i < times.length; i++) if (!(times[i] > times[i - 1])) throw new Error("interp の秒は小さい順に並べてください");
  let i = 0; while (i < times.length - 2 && t >= times[i + 1]) i++;
  const e = Array.isArray(opts.ease) ? opts.ease[i] || ease.linear : opts.ease || ease.linear;
  const u = e(seg(t, times[i], times[i + 1])), a = values[i], b = values[i + 1];
  return Array.isArray(a) ? a.map((v, k) => lerp(v, b[k], u)) : lerp(a, b, u);
}

// ---------- 出る・消える・ずらす ----------
// a〜b の間だけ見える（fadeIn 秒で 0→1、最後の fadeOut 秒で 1→0）。透明度や大きさに掛ける
function win(t, a, b, fadeIn = 0.3, fadeOut = 0.3, e = ease.inOutSine) {
  return min(fadeIn > 0 ? e(seg(t, a, a + fadeIn)) : t >= a ? 1 : 0, fadeOut > 0 ? 1 - e(seg(t, b - fadeOut, b)) : t < b ? 1 : 0);
}
// i 番目の要素の進み具合（start から gap 秒ずつ遅れて、dur 秒で 0→1）。文字を1字ずつ出すなど
const stagger = (t, i, start, dur, gap, e = ease.linear) => e(seg(t, start + i * gap, start + i * gap + dur));
// 出来事の秒（1つか配列）の直後に 1、dur 秒で 0 に戻る。曲の拍（MUSIC[0].kicks()）に合わせて弾ませるなど
function hit(t, times, dur = 0.3, e = ease.outCubic) {
  let v = 0;
  for (const a of [].concat(times)) if (t >= a && t < a + dur) v = max(v, 1 - e(seg(t, a, a + dur)));
  return v;
}
// period 秒でくり返す 0→1（回転・点滅など）
const cycle = (t, period, offset = 0) => (((t - offset) / period) % 1 + 1) % 1;

// ---------- 場面 ----------
// scenes([0, 4, 8], DURATION) … 場面の区切りの秒（scene.json の timeline.scenes）と全体の尺から
//   .at(t) → { i, start, end, dur, local（場面の中の秒）, p（場面の中の 0〜1） }
//   .cut(t, i, dur = 0.6, align = "center") → i 番目の区切り（i ≥ 1）をまたぐ切り替えの進み具合 0〜1
//       align："center"（区切りの dur/2 前から dur/2 後まで）・"start"（区切りから dur 秒）・"end"（区切りの dur 秒前から区切りまで）
//   .render(ctx, t, [場面0を描く関数, 場面1を描く関数, …], [1つ目の切り替え, 2つ目の切り替え, …])
//       場面を描き、区切りでは切り替え（下の TRANSITIONS）でつなぐ。切り替えは { kind, dur, align, ease, … } か kind の名前だけ。null は切り替えなし
//       描く関数は (c, s) => { … }。c に描く（作品の ctx ではない）。s は .at と同じ形で、その場面から見た秒
const windowOf = (b, dur, align) => (align === "start" ? [b, b + dur] : align === "end" ? [b - dur, b] : align === "center" || align === undefined ? [b - dur / 2, b + dur / 2] : null);
function scenes(starts, end) {
  if (!Array.isArray(starts) || !starts.length) throw new Error("scenes には区切りの秒の配列を渡してください（例：[0, 4, 8]）");
  const b = [...starts, end];
  for (let i = 1; i < b.length; i++) if (!(b[i] > b[i - 1])) throw new Error("scenes の区切りは小さい順で、最後の区切りは尺より前にしてください");
  const info = (i, t) => ({ i, start: b[i], end: b[i + 1], dur: b[i + 1] - b[i], local: t - b[i], p: seg(t, b[i], b[i + 1]), t });
  const self = {
    list: starts.map((s, i) => ({ i, start: s, end: b[i + 1], dur: b[i + 1] - s })),
    at(t) {
      let i = 0; while (i < starts.length - 1 && t >= starts[i + 1]) i++;
      const { t: _, ...rest } = info(i, t); return rest;
    },
    cut(t, i, dur = 0.6, align = "center") {
      if (!(i >= 1 && i < starts.length)) throw new Error(`cut の番号は 1〜${starts.length - 1} にしてください`);
      const w = windowOf(starts[i], dur, align);
      if (!w) throw new Error(`cut の align は center・start・end のどれかにしてください（今：${align}）`);
      return seg(t, w[0], w[1]);
    },
    render(ctx, t, draws, trans = []) {
      if (!Array.isArray(draws) || draws.length !== starts.length || draws.some((f) => typeof f !== "function")) throw new Error(`render には場面の数（${starts.length}）だけ描く関数を並べてください`);
      if (!Array.isArray(trans)) throw new Error("render の切り替えは、区切りごとの配列にしてください（例：[\"fade\", { kind: \"slide\", dir: \"left\" }]）");
      if (trans.length > starts.length - 1) throw new Error(`切り替えは区切りの数（${starts.length - 1}）までにしてください`);
      const ws = trans.map((x, k) => {
        if (x == null) return null;
        const spec = typeof x === "string" ? { kind: x } : x, i = k + 1, dur = spec.dur ?? 0.6;
        const w = windowOf(starts[i], dur, spec.align);
        if (!w) throw new Error(`${i}つ目の切り替えの align は center・start・end のどれかにしてください`);
        if (w[0] < b[i - 1] || w[1] > b[i + 1]) throw new Error(`${i}つ目の切り替え（${w[0].toFixed(2)}〜${w[1].toFixed(2)}秒）が、前後の場面からはみ出しています。dur を短くしてください`);
        return { i, w, spec };
      });
      for (const x of ws) if (x && t >= x.w[0] && t < x.w[1]) {
        const k = seg(t, x.w[0], x.w[1]);
        return transition(ctx, k, (c) => draws[x.i - 1](c, info(x.i - 1, t)), (c) => draws[x.i](c, info(x.i, t)), x.spec);
      }
      const { i } = self.at(t);
      ctx.save(); draws[i](ctx, info(i, t)); ctx.restore();
    },
  };
  return self;
}

// ---------- 切り替え ----------
// transition(ctx, k, 前を描く関数, 後を描く関数, { kind, … }) … k（0〜1）の進み具合で、前の絵から後の絵へ切り替える
//   k = 0 なら前の絵だけ、k = 1 なら後の絵だけをそのまま描く。途中は2枚を別のキャンバスに描いてから重ねる（ブラウザの中だけで使える）
//   dir（向き）は「絵が動く向き」：left・right・up・down。left なら後の絵が右から入ってくる
const TRANSITIONS = {
  fade: "前の絵に後の絵が溶け込む（ディゾルブ）",
  dip: "いったん1色（color。初期値 黒）になってから後の絵",
  slide: "前の絵を押し出して後の絵が入る（dir）",
  cover: "前の絵の上に後の絵がすべり込む（dir）",
  wipe: "境目が横切って後の絵に替わる（dir・soft：境目のぼかし 0〜1）",
  iris: "円が広がって後の絵が現れる（x・y：中心 0〜1・soft）",
  zoom: "前の絵が手前に飛び、後の絵が奥から寄ってくる",
  blur: "前の絵がぼけて消え、後の絵がぼけた状態から合う（amount：ぼかしの強さ px）",
  blinds: "細い帯ごとに少しずつずれて替わる（dir・count：帯の数）",
  cut: "真ん中でぱっと替わる（切り替えなし）",
};
const EASE_OF = { fade: "inOutSine", dip: "inOutSine", blur: "inOutSine", blinds: "inOutCubic" };
const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const BUF = new WeakMap();
let depth = 0;
function buffers(cv) {
  let list = BUF.get(cv); if (!list) BUF.set(cv, (list = []));
  let bf = list[depth];
  if (!bf || bf.w !== cv.width || bf.h !== cv.height) {
    if (typeof document === "undefined") throw new Error("切り替えはブラウザの中でだけ使えます");
    const mk = () => { const c = document.createElement("canvas"); c.width = cv.width; c.height = cv.height; return c.getContext("2d"); };
    bf = list[depth] = { w: cv.width, h: cv.height, a: mk(), b: mk(), m: mk() };
  }
  return bf;
}
function paint(c, fn) {
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.filter = "none";
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  if (fn) { depth++; try { fn(c); } finally { depth--; } }
  c.restore();
}
function transition(ctx, k, drawA, drawB, opts = {}) {
  const o = typeof opts === "string" ? { kind: opts } : opts, kind = o.kind ?? "fade";
  if (!TRANSITIONS[kind]) throw new Error(`切り替え「${kind}」はありません（${Object.keys(TRANSITIONS).join("・")}）`);
  if (o.dir !== undefined && !DIRS[o.dir]) throw new Error(`切り替えの dir は left・right・up・down のどれかにしてください（今：${o.dir}）`);
  const whole = (f) => { ctx.save(); f(ctx); ctx.restore(); };
  if (kind === "cut") return whole(k < 0.5 ? drawA : drawB);
  if (k <= 0) return whole(drawA);
  if (k >= 1) return whole(drawB);
  const e = (o.ease || ease[EASE_OF[kind] || "inOutCubic"])(k);
  const cv = ctx.canvas, W = cv.width, H = cv.height, bf = buffers(cv);
  paint(bf.a, drawA); paint(bf.b, drawB);
  const A = bf.a.canvas, B = bf.b.canvas, [dx, dy] = DIRS[o.dir || "left"];
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.filter = "none";
  ctx.clearRect(0, 0, W, H);
  const bg = () => { ctx.fillStyle = o.color ?? "#000"; ctx.fillRect(0, 0, W, H); };
  const masked = (shape) => {   // 後の絵を形（不透明の所だけ残す）で切り抜いて重ねる
    paint(bf.m, (m) => { m.drawImage(B, 0, 0); m.globalCompositeOperation = "destination-in"; shape(m); });
    ctx.drawImage(bf.m.canvas, 0, 0);
  };
  const soft = clamp(o.soft ?? 0);
  if (kind === "fade") { ctx.drawImage(A, 0, 0); ctx.globalAlpha = e; ctx.drawImage(B, 0, 0); }
  else if (kind === "dip") {
    ctx.drawImage(e < 0.5 ? A : B, 0, 0);
    ctx.globalAlpha = e < 0.5 ? e * 2 : (1 - e) * 2; bg();
  }
  else if (kind === "slide") { ctx.drawImage(A, dx * e * W, dy * e * H); ctx.drawImage(B, -dx * (1 - e) * W, -dy * (1 - e) * H); }
  else if (kind === "cover") {
    ctx.drawImage(A, dx * e * W * 0.25, dy * e * H * 0.25);   // 前の絵は少しだけ動いて暗くなる（奥行き）
    ctx.globalAlpha = 0.45 * e; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    ctx.drawImage(B, -dx * (1 - e) * W, -dy * (1 - e) * H);
  }
  else if (kind === "wipe") {
    ctx.drawImage(A, 0, 0);
    const L = dx ? W : H, s = max(1, soft * L * 0.5), front = e * (L + s);
    // 動く向きの逆側（後の絵が入ってくる側）から測った距離 u の点
    const P = (u) => (dx < 0 ? [W - u, 0] : dx > 0 ? [u, 0] : dy < 0 ? [0, H - u] : [0, u]);
    masked((m) => { const g = m.createLinearGradient(...P(front - s), ...P(front)); g.addColorStop(0, "#000"); g.addColorStop(1, "rgba(0,0,0,0)"); m.fillStyle = g; m.fillRect(0, 0, W, H); });
  }
  else if (kind === "iris") {
    ctx.drawImage(A, 0, 0);
    const cx = (o.x ?? 0.5) * W, cy = (o.y ?? 0.5) * H, far = max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
    const s = max(1, soft * far * 0.5), R = e * (far + s);
    masked((m) => { const g = m.createRadialGradient(cx, cy, max(0, R - s), cx, cy, max(R, 0.001)); g.addColorStop(0, "#000"); g.addColorStop(1, "rgba(0,0,0,0)"); m.fillStyle = g; m.fillRect(0, 0, W, H); });
  }
  else if (kind === "zoom") {
    bg();
    const drawScaled = (img, s, a) => { ctx.globalAlpha = a; ctx.drawImage(img, (W - W * s) / 2, (H - H * s) / 2, W * s, H * s); };
    drawScaled(B, lerp(0.85, 1, e), clamp(e * 2 - 0.2));
    drawScaled(A, lerp(1, 1.35, e), clamp(1 - e * 1.6));
  }
  else if (kind === "blur") {
    bg();
    const amt = o.amount ?? 24;
    // ぼかすと縁に画面の外（透明）が混ざって黒くにじむので、ぼかしの量だけ大きく描いて縁を外に出す
    const blurred = (img, px, alpha) => { const pad = px * 2; ctx.filter = `blur(${px.toFixed(2)}px)`; ctx.globalAlpha = alpha; ctx.drawImage(img, -pad, -pad, W + pad * 2, H + pad * 2); };
    blurred(A, e * amt, 1 - e); blurred(B, (1 - e) * amt, e);
  }
  else if (kind === "blinds") {
    ctx.drawImage(A, 0, 0);
    const n = max(1, Math.round(o.count ?? 8)), horiz = dx !== 0, size = (horiz ? H : W) / n, L = horiz ? W : H;
    for (let j = 0; j < n; j++) {
      const p = clamp((k - (j / n) * 0.5) / 0.5), q = (o.ease || ease.inOutCubic)(p), len = q * L;
      if (len <= 0) continue;
      const a = j * size, from = (dx < 0 || dy < 0) ? L - len : 0;   // 後の絵は入ってくる側から伸びる
      if (horiz) ctx.drawImage(B, from, a, len, size + 1, from, a, len, size + 1);
      else ctx.drawImage(B, a, from, size + 1, len, a, from, size + 1, len);
    }
  }
  ctx.restore();
}

// ---------- 色 ----------
function parseColor(c) {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 1];
  const s = String(c).trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    if (h.length !== 6 && h.length !== 8) throw new Error(`色「${c}」を読めません`);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
  }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); if (v.length >= 3) return [v[0], v[1], v[2], v[3] ?? 1]; }
  throw new Error(`色「${c}」を読めません（#rrggbb か rgb() で書いてください）`);
}
// 2色の間の色（u = 0 で a、1 で b）。"rgb(…)"（透明度があれば "rgba(…)"）を返す
function mixColor(a, b, u) {
  const A = parseColor(a), B = parseColor(b), k = clamp(u);
  const c = [0, 1, 2].map((i) => Math.round(lerp(A[i], B[i], k))), al = lerp(A[3], B[3], k);
  return al < 1 ? `rgba(${c.join(",")},${+al.toFixed(3)})` : `rgb(${c.join(",")})`;
}

// ---------- 乱数・ゆらぎ（毎回同じ値） ----------
// 番号 n（整数）と salt から 0〜1 の乱数。同じ番号なら必ず同じ値
function rand(n, salt = 0) {
  let h = (Math.imul(floor(n) | 0, 0x9e3779b1) ^ Math.imul((floor(salt) | 0) + 0x632be5ab, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// なめらかなゆらぎ（-1〜1）。x が 1 増えるごとに次の山・谷へ
function noise(x, seed = 0) {
  const i = floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(rand(i, seed) * 2 - 1, rand(i + 1, seed) * 2 - 1, u);
}
// 手持ちカメラのような揺れ：1秒に freq 回ほど、±amp の範囲で
const wiggle = (t, freq = 2, amp = 1, seed = 0) => amp * (noise(t * freq, seed) * 0.75 + noise(t * freq * 2.3, seed + 7) * 0.25);

root.MotionKit = { version: VERSION, clamp, lerp, seg, remap, ease, bezier, spring, springTime, springs: SPRINGS, interp, win, stagger, hit, cycle, scenes, transition, transitions: TRANSITIONS, mixColor, rand, noise, wiggle };
})(typeof window !== "undefined" ? window : globalThis);
