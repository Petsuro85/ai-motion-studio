// libs/shape_kit.js（Paper.js・Rough.js の部品）を、add_lib.mjs で入れた検証用の作品として、ダブルクリックと同じ条件の Chrome で確かめる
// （Chrome が必要なので npm test とは別に実行。使い方：node tests/shape_kit_browser.mjs）
// - 同じ t は同じ絵（順に描いても逆順に描いても、別のページでも同じ）。線のゆらぎで絵は時刻とともに変わる
// - seed を options に入れない make はエラー。作り置きは上限を超えず、Paper.js の画面に形が溜まらない（1000コマ）
// - くり抜きの切り替えは端（k = 0・1）で前・後の絵と同じ。メタボールは離れるとちぎれる
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';
import { addLibs } from '../tools/add_lib.mjs';

const base = mkdtempSync(join(tmpdir(), 'motion_shape_kit_'));
const W = 480, H = 270;
const page = (cacheLimit) => `<!doctype html><meta charset="utf-8"><canvas id="cv" width="${W}" height="${H}"></canvas>
<script src="assets/paper-core.min.js"></script><script src="assets/rough.js"></script><script src="assets/shape_kit.js"></script>
<script>
const ctx = document.getElementById("cv").getContext("2d", { willReadFrequently: true });
const SK = ShapeKit.create({ width: ${W}, height: ${H}, cacheLimit: ${cacheLimit} });
const ring = (seed, G) => G.circle(0, 0, 160, { seed, stroke: "#fd3", strokeWidth: 3, fill: "#c33", fillStyle: "hachure", roughness: 1.6 });
const A = (c) => { c.fillStyle = "#123"; c.fillRect(0, 0, ${W}, ${H}); c.fillStyle = "#fd3"; c.fillRect(40, 40, 120, 80); };
const B = (c) => { c.fillStyle = "#eee"; c.fillRect(0, 0, ${W}, ${H}); c.fillStyle = "#25c"; c.beginPath(); c.arc(330, 150, 60, 0, 7); c.fill(); };
const hole = (k) => SK.P.Path.Circle(SK.pt(${W / 2}, ${H / 2}), k * 300).unite(SK.P.Path.Star(SK.pt(${W / 2}, ${H / 2}), 6, k * 120, k * 320));
window.draw = (t) => {
  const k = Math.min(Math.max((t - 1) / 2, 0), 1);
  SK.cutout(ctx, k, A, B, hole);
  const balls = [{ x: 140, y: 150, r: 46 }, { x: 140 + 90 + 110 * Math.sin(t * 2), y: 150, r: 30 }, { x: 140, y: 150 - 80 * Math.cos(t), r: 22 }];
  SK.metaballs(ctx, balls, "#f60", { alpha: 0.9 });
  ctx.save(); ctx.translate(360, 150); ctx.scale(0.5, 0.5);
  SK.roughDraw(ctx, SK.roughParts("ring", SK.boil(t), ring), { lineK: Math.min(t / 2, 1), fillK: Math.min(t / 3, 1), outline: "#fd3", box: { x: -80, y: -80, w: 160, h: 160 }, sweep: 120 });
  ctx.restore();
  SK.scribble(ctx, t, "under", (seed, G) => G.linearPath([[-100, 0], [0, 4], [100, -2]], { seed, stroke: "#fff", strokeWidth: 3 }), 240, 240, Math.min(t, 1));
  return document.getElementById("cv").toDataURL();
};
window.pix = () => Array.from(ctx.getImageData(0, 0, ${W}, ${H}).data);
</script>`;
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  const dir = join(base, 'kit_check'); mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), page(400));
  mkdirSync(join(base, 'libs')); for (const f of ['paper-core.min.js', 'paper_LICENSE.txt', 'rough.js', 'rough_LICENSE.txt', 'shape_kit.js']) writeFileSync(join(base, 'libs', f), (await import('node:fs')).readFileSync(join(root, 'libs', f)));
  const added = addLibs('kit_check', ['shape_kit', 'rough'], { base });
  assert.deepEqual(added.missing, [], 'index.html の script の行が add_lib の案内と一致');

  const open = async (file = 'index.html') => {
    const p = await browser.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message)); p.on('requestfailed', (r) => errors.push('読み込めない：' + r.url()));
    await p.goto(pathToFileURL(join(dir, file)).href); p.errors = errors; return p;
  };
  const p1 = await open(), p2 = await open();
  const times = Array.from({ length: 16 }, (_, i) => i * 0.29);
  const fwd = []; for (const t of times) fwd.push(await p1.evaluate((t) => draw(t), t));
  for (const [i, t] of [...times.entries()].reverse()) assert.equal(await p1.evaluate((t) => draw(t), t), fwd[i], `${t.toFixed(2)}秒が描く順番で変わりました`);
  for (const [i, t] of [...times.entries()].reverse()) assert.equal(await p2.evaluate((t) => draw(t), t), fwd[i], `${t.toFixed(2)}秒が別のページで変わりました`);
  assert.equal(new Set(fwd).size, fwd.length, '時刻が変われば絵も変わる');
  assert.notEqual(await p1.evaluate(() => draw(3.5)), await p1.evaluate(() => draw(3.5 + 1 / 8)), '線のゆらぎ（1/8秒ごと）で描き替わる');

  // くり抜きの端・メタボール・seed の省略
  const r = await p1.evaluate(() => {
    const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const x = c2.getContext('2d', { willReadFrequently: true });
    const same = (k, f) => { SK.cutout(ctx, k, A, B, hole); const a = cv.toDataURL(); f(x); return a === c2.toDataURL(); };
    const mid = (() => { SK.cutout(ctx, 0.5, A, B, hole); const m = cv.toDataURL(); A(x); const a = c2.toDataURL(); B(x); return m !== a && m !== c2.toDataURL(); })();
    let seedErr = '', returnErr = '';
    try { SK.roughParts('noseed', 0, (seed, G) => G.circle(0, 0, 10, { stroke: '#fff' })); } catch (e) { seedErr = e.message; }
    try { SK.roughParts('nothing', 0, () => null); } catch (e) { returnErr = e.message; }
    return { k0: same(0, A), k1: same(1, B), mid, near: !!SK.metaBridge({ x: 0, y: 0, r: 20 }, { x: 50, y: 0, r: 20 }), far: SK.metaBridge({ x: 0, y: 0, r: 20 }, { x: 200, y: 0, r: 20 }), seedErr, returnErr };
  });
  assert.ok(r.k0 && r.k1, 'くり抜きの端は前・後の絵と同じ'); assert.ok(r.mid, 'くり抜きの途中は前とも後とも違う');
  assert.equal(r.near, true); assert.equal(r.far, null, '離れるとちぎれる');
  assert.match(r.seedErr, /seed を options に入れてください/); assert.match(r.returnErr, /Rough\.js の形/);

  // 半透明のメタボールは重なりも同じ濃さ。くり抜きの前の絵の translate は窓・後の絵・呼び出し後に漏れない
  const r2 = await p1.evaluate(() => {
    const a = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.save(); ctx.translate(10, 0); ctx.globalAlpha = 0.8;
    SK.metaballs(ctx, [{ x: 100, y: 100, r: 40 }, { x: 150, y: 100, r: 40 }], '#f60', { alpha: 0.625 });
    ctx.restore();
    const alone = a(80, 100), overlap = a(135, 100), outside = a(5, 5);
    ctx.clearRect(0, 0, cv.width, cv.height);
    SK.metaballs(ctx, [{ x: 100, y: 100, r: 40 }, { x: 150, y: 100, r: 40 }], 'rgba(255,0,0,0.5)');
    const rgbaAlone = a(70, 100), rgbaOverlap = a(125, 100), rgbaRed = ctx.getImageData(70, 100, 1, 1).data[0];
    ctx.clearRect(0, 0, cv.width, cv.height);
    const shifted = (c) => { c.translate(30, 0); c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); };
    const after = (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 1, cv.height); };
    const win = () => SK.P.Path.Rectangle(SK.pt(0, 0), SK.pt(20, cv.height));
    SK.cutout(ctx, 0.5, shifted, after, win);
    const leftPx = Array.from(ctx.getImageData(0, 10, 1, 1).data), leak = ctx.getTransform().e;
    return { alone, overlap, outside, rgbaAlone, rgbaOverlap, rgbaRed, leftPx, leak };
  });
  assert.ok(Math.abs(r2.alone - 128) <= 2 && Math.abs(r2.overlap - r2.alone) <= 2 && r2.outside === 0, `半透明のメタボールの濃さ：単独 ${r2.alone}・重なり ${r2.overlap}`);
  assert.ok(Math.abs(r2.rgbaAlone - 128) <= 2 && Math.abs(r2.rgbaOverlap - r2.rgbaAlone) <= 2 && r2.rgbaRed === 255, `半透明の色のメタボールの濃さ：単独 ${r2.rgbaAlone}・重なり ${r2.rgbaOverlap}・赤 ${r2.rgbaRed}`);
  assert.deepEqual(r2.leftPx, [255, 255, 255, 255], 'くり抜きの窓と後の絵は前の絵の translate でずれない');
  assert.equal(r2.leak, 0, 'くり抜きの後に座標変換が残らない');

  // 1000コマ：作り置きは上限まで、Paper.js の画面に形は溜まらない。上限で捨てても、描き直せば同じ絵
  writeFileSync(join(dir, 'small.html'), page(5));
  const p3 = await open('small.html');
  const first = await p3.evaluate(() => draw(0.4));
  const sizes = await p3.evaluate(() => { let max = 0; for (let i = 0; i < 1000; i++) { draw(i / 30); max = Math.max(max, SK.cacheSize()); } return { max, project: SK.projectSize() }; });
  assert.ok(sizes.max <= 5, `作り置きが上限を超えました（${sizes.max}）`); assert.equal(sizes.project, 0);
  assert.equal(await p3.evaluate(() => draw(0.4)), first, '作り置きを捨てた後も同じ絵');
  assert.equal(await p1.evaluate(() => draw(0.4)), first, '上限が違っても同じ絵');

  // rough.js を読み込まない作品で手描きの部品を呼ぶと、日本語で案内する
  writeFileSync(join(dir, 'no_rough.html'), page(400).replace('<script src="assets/rough.js"></script>', ''));
  const p4 = await open('no_rough.html');
  assert.match(await p4.evaluate(() => { try { draw(1); return ''; } catch (e) { return e.message; } }), /Rough\.js（rough\.js）が読み込まれていません/);

  for (const p of [p1, p2, p3]) assert.deepEqual(p.errors, []);
  console.log('一致：同じ t は順番・ページ・作り置きの上限によらず同じ絵。くり抜きの端・メタボールのちぎれ・seed 省略の検出・1000コマで作り置きは上限内・Paper.js に形が溜まらない。file:// で読み込みエラーなし');
} finally {
  await browser.close();
  rmSync(base, { recursive: true, force: true });
}
