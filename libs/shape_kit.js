/* ShapeKit — 形が変わる動き（Paper.js）と手描きの線（Rough.js）を render(t) で使うための薄い部品集
 * 使い方は ../docs/motion.md の「形が変わる動き」。作品へは node tools/add_lib.mjs <作品名> shape_kit で入れる
 *
 * 決まりごと（同じ t なら同じ絵にするため）
 * - Paper.js は形の計算だけに使う。画面（view）・onFrame は使わない。描くのは作品の ctx（pathData → Path2D）
 * - 作った形は Paper.js の画面に溜めない（insertItems = false）。毎コマ作って捨ててよい
 * - Rough.js の形は make(seed) で作り、渡された seed を必ず options に入れる（入れないと毎回違う線になるのでエラーにする）
 * - 手描きの線の作り置きは件数に上限がある（古いものから捨てる）。捨てても作り直せば同じ線になる
 */
(function (root) {
  "use strict";
  const keySeed = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 100000; };
  const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

  function create({ width, height, cacheLimit = 400 } = {}) {
    if (!root.paper) throw new Error("ShapeKit：Paper.js（paper-core.min.js）が読み込まれていません。shape_kit.js より前に読み込んでください");
    if (!(width > 0 && height > 0)) throw new Error("ShapeKit.create：width と height（作品の大きさ）を渡してください");
    const P = new root.paper.PaperScope();
    P.setup(new P.Size(width, height));
    P.settings.insertItems = false;
    const pt = (x, y) => new P.Point(x, y);
    const path2d = (item) => new Path2D(typeof item === "string" ? item : item.pathData);

    // ---------- 描く ----------
    function fill(c, item, color, { alpha = 1, rule = "evenodd" } = {}) {
      if (!item || alpha <= 0) return;
      c.save(); c.globalAlpha *= alpha; c.fillStyle = color; c.fill(path2d(item), rule); c.restore();
    }
    function stroke(c, item, color, width, { alpha = 1, dash = null, cap = "round", join = "round" } = {}) {
      if (!item || alpha <= 0 || width <= 0) return;
      c.save(); c.globalAlpha *= alpha; c.strokeStyle = color; c.lineWidth = width; c.lineCap = cap; c.lineJoin = join;
      if (dash) c.setLineDash(dash);
      c.stroke(path2d(item)); c.restore();
    }
    // item の形の内側だけに draw(c) を描く（くり抜き・形の窓から次の場面を見せる、など）
    function clip(c, item, draw, { rule = "evenodd" } = {}) {
      if (!item) return;
      c.save(); c.clip(path2d(item), rule); draw(c); c.restore();
    }
    // くり抜きの切り替え：前の絵の上に、shape(k) の形の窓を開けて後の絵を見せる（k：0〜1。0 で前の絵、1 で後の絵）
    // shape(k) は Paper.js の形を返す。k = 1 で画面を覆う大きさにすること（覆いきらないと前の絵が残る）
    // 前・後の絵はそれぞれ save/restore で包む（前の絵の translate などが窓の位置や後の絵に漏れないように）
    function cutout(c, k, drawBefore, drawAfter, shape) {
      const isolated = (draw) => { c.save(); try { draw(c); } finally { c.restore(); } };
      if (k <= 0) { isolated(drawBefore); return; }
      if (k >= 1) { isolated(drawAfter); return; }
      isolated(drawBefore); clip(c, shape(k), () => isolated(drawAfter), { rule: "nonzero" });
    }

    // ---------- メタボール（公式作例 Meta Balls の方式） ----------
    // 2つの円 {x, y, r} の間に、距離に応じたベジェ曲線の「橋」を作る。離れすぎると null（ちぎれる）
    // v：橋の太さ（0〜1。大きいほど太い）。rate：橋の曲がり具合（取っ手の長さ）。reach：半径の和の何倍まで離れてもつながるか
    function metaBridge(b1, b2, { v = 0.5, rate = 2.4, reach = 2.4 } = {}) {
      const dx = b2.x - b1.x, dy = b2.y - b1.y, d = Math.hypot(dx, dy), r1 = b1.r, r2 = b2.r;
      if (!(r1 > 0 && r2 > 0) || d > (r1 + r2) * reach || d <= Math.abs(r1 - r2)) return null;
      const acos = (x) => Math.acos(clamp(x, -1, 1));
      let u1 = 0, u2 = 0;
      if (d < r1 + r2) { u1 = acos((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d)); u2 = acos((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d)); }
      const a = Math.atan2(dy, dx), a2 = acos((r1 - r2) / d), PI = Math.PI;
      const a1a = a + u1 + (a2 - u1) * v, a1b = a - u1 - (a2 - u1) * v;
      const a2a = a + PI - u2 - (PI - u2 - a2) * v, a2b = a - PI + u2 + (PI - u2 - a2) * v;
      const V = (ang, len) => pt(Math.cos(ang) * len, Math.sin(ang) * len);
      const c1 = pt(b1.x, b1.y), c2 = pt(b2.x, b2.y);
      const p1a = c1.add(V(a1a, r1)), p1b = c1.add(V(a1b, r1)), p2a = c2.add(V(a2a, r2)), p2b = c2.add(V(a2b, r2));
      const total = r1 + r2;
      const k = Math.min(v * rate, p1a.subtract(p2a).length / total) * Math.min(1, (d * 2) / total);
      const path = new P.Path({ segments: [p1a, p2a, p2b, p1b], closed: true });
      const sg = path.segments, h = PI / 2;
      sg[0].handleOut = V(a1a - h, r1 * k); sg[1].handleIn = V(a2a + h, r2 * k);
      sg[2].handleOut = V(a2b - h, r2 * k); sg[3].handleIn = V(a1b + h, r1 * k);
      return path;
    }
    // 円の一覧をメタボールとして塗る（すべての組の橋＋円）
    // 半透明（alpha・ctx の globalAlpha・"rgba(…)" などの半透明の色・グラデーション）のとき：円と橋を別々に塗ると重なりだけ濃くなるので、
    // 作業用の canvas に形全体を不透明で塗り、形の内側を color で1回だけ塗り替えてから、透明度を掛けて重ねる
    let layer = null;
    function metaballs(c, balls, color, { alpha = 1, v, rate, reach } = {}) {
      if (alpha <= 0) return;
      const shapes = (g) => {
        for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) { const br = metaBridge(balls[i], balls[j], { v, rate, reach }); if (br) g.fill(path2d(br)); }
        for (const b of balls) if (b.r > 0) { g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill(); }
      };
      const a = c.globalAlpha * alpha;
      c.save(); c.fillStyle = color; const solid = typeof c.fillStyle === "string" && c.fillStyle.startsWith("#"); c.restore();   // 不透明な色は "#rrggbb" に直る
      if ((a >= 1 && solid) || !c.canvas) { c.save(); c.globalAlpha = a; c.fillStyle = color; shapes(c); c.restore(); return; }
      const w = c.canvas.width, h = c.canvas.height, T = c.getTransform();
      layer ??= document.createElement("canvas");
      if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
      // willReadFrequently：GPU とCPU の描画が途中で切り替わって縁の濃さが変わらないよう、常にCPUで描く（同じ t は同じ絵）
      const g = layer.getContext("2d", { willReadFrequently: true });
      g.globalCompositeOperation = "source-over"; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
      g.setTransform(T); g.fillStyle = "#000"; shapes(g);
      // 形の内側だけを color に塗り替える（画面全体の四角を、作品の座標のまま塗る＝グラデーションの位置もずれない）
      g.globalCompositeOperation = "source-in"; g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(0, 0, w, h);
      g.setTransform(T); g.fillStyle = color; g.fill();
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = a; c.drawImage(layer, 0, 0); c.restore();
    }

    // ---------- 手描きの線（Rough.js） ----------
    let RG = null;
    const generator = () => {
      if (!root.rough) throw new Error("ShapeKit：Rough.js（rough.js）が読み込まれていません。手描きの線を使うときは add_lib.mjs で rough も入れてください");
      return (RG ??= root.rough.generator());
    };
    // 線のゆらぎ：1秒に fps 回、n 種類の描き方を順に切り替える番号（時刻だけで決まる）
    const boil = (t, { fps = 8, n = 3 } = {}) => Math.floor(t * fps + 1e-6) % n;
    const cache = new Map();
    // key：形の名前（作品の中で重ならない名前）。variant：ゆらぎの番号（boil(t)）。make(seed, G)：Rough.js の形を返す
    // （G は Rough.js の generator。例：(seed, G) => G.circle(0, 0, 200, { seed, stroke: "#fff" })）
    // 返すもの：描く部品の一覧（Path2D・線の色と太さ・塗り・線の長さ）。roughDraw に渡す
    function roughParts(key, variant, make) {
      const k = `${key}#${variant}`;
      let v = cache.get(k);
      if (v) { cache.delete(k); cache.set(k, v); return v; }   // 使ったものを新しい側へ
      const G = generator(), seed = 1 + keySeed(key) + variant * 7919;
      const dr = make(seed, G);
      if (!dr || !dr.options) throw new Error(`ShapeKit.roughParts「${key}」：make は Rough.js の形（G.circle(…) など）を返してください`);
      if (dr.options.seed !== seed) throw new Error(`ShapeKit.roughParts「${key}」：make(seed) で受け取った seed を options に入れてください（例：{ seed, … }）。入れないと毎回違う線になります`);
      v = G.toPaths(dr).map((p) => {
        const item = P.PathItem.create(p.d), lens = (item.children || [item]).map((x) => x.length);
        return { p2d: new Path2D(p.d), stroke: p.stroke, sw: p.strokeWidth, fill: p.fill, len: Math.max(1, ...lens) };
      });
      cache.set(k, v);
      while (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
      return v;
    }
    // lineK：輪郭を描き進める割合（0〜1）。fillK：塗りを左から広げる割合（box の範囲で）。outline：輪郭の線の色（make で指定した stroke）。
    //   Rough.js の塗り（ハッチング）も線でできているので、outline を省くと塗りも輪郭として扱う（fillK・box が効かない）
    // sweep：輪郭を原点のまわりに時計回りで描き進める半径。Rough.js の輪郭は短い線の集まりなので、
    //   破線（setLineDash）で描き進めると全部が同時に少しずつ出て点線に見える。閉じた形の輪郭には sweep を使う
    function roughDraw(c, parts, { lineK = 1, fillK = 1, outline, box, alpha = 1, sweep = 0 } = {}) {
      if (alpha <= 0) return;
      c.save(); c.globalAlpha *= alpha; c.lineCap = "round"; c.lineJoin = "round";
      for (const p of parts) {
        const isLine = (outline == null || p.stroke === outline) && (!p.fill || p.fill === "none");
        const k = isLine ? lineK : fillK;
        if (k <= 0) continue;
        c.save();
        if (!isLine && k < 1 && box) { c.beginPath(); c.rect(box.x, box.y, box.w * k, box.h); c.clip(); }
        if (isLine && k < 1 && sweep) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, sweep, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.closePath(); c.clip(); }
        if (p.fill && p.fill !== "none") { c.fillStyle = p.fill; c.fill(p.p2d); }
        if (p.stroke && p.stroke !== "none") {
          c.strokeStyle = p.stroke; c.lineWidth = p.sw;
          if (isLine && k < 1 && !sweep) c.setLineDash([p.len * k, p.len + 10]);
          c.stroke(p.p2d);
        }
        c.restore();
      }
      c.restore();
    }
    // 書き込み（手描きの下線・囲みなど）を x・y を中心に、k（0〜1）まで描き進める。線はゆらぐ
    function scribble(c, t, key, make, x, y, k, { alpha = 1, outline, sweep = 0, boilFps, boilN } = {}) {
      if (k <= 0 || alpha <= 0) return;
      c.save(); c.translate(x, y);
      roughDraw(c, roughParts(key, boil(t, { fps: boilFps, n: boilN }), make), { lineK: k, outline, alpha, sweep });
      c.restore();
    }

    return {
      P, pt, path2d, fill, stroke, clip, cutout, metaBridge, metaballs,
      boil, roughParts, roughDraw, scribble, keySeed,
      cacheSize: () => cache.size,
      // 確かめ用：Paper.js の画面に溜まった形の数（insertItems = false なので 0 のまま）
      projectSize: () => P.project.activeLayer.children.length,
    };
  }
  root.ShapeKit = { version: "1.0.0", create };
})(typeof window !== "undefined" ? window : globalThis);
