// libs/ の simplex-noise（2次元・3次元のゆらぎ）と flubber（形から形への変形）を、add_lib.mjs で入れた検証用の作品として
// ダブルクリックと同じ条件の Chrome で確かめる（Chrome が必要なので npm test とは別に実行。使い方：node tests/noise_morph_browser.mjs）
// - 同じ seed・同じ t は同じ絵（順に描いても逆順でも別のページでも）。seed が違えばゆらぎも違う
// - 乱数なし・seed なしの呼び方はエラー（Math.random に頼らせない）
// - flubber の変形は k = 0・1 で元の形・行き先の形そのもの。途中は両方と違う
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';
import { addLibs, LIBS } from '../tools/add_lib.mjs';

const base = mkdtempSync(join(tmpdir(), 'motion_noise_morph_'));
const W = 480, H = 270;
const html = `<!doctype html><meta charset="utf-8"><canvas id="cv" width="${W}" height="${H}"></canvas>
<script src="assets/paper-core.min.js"></script><script src="assets/simplex_noise.js"></script><script src="assets/flubber.min.js"></script><script src="assets/shape_kit.js"></script>
<script>
const ctx = document.getElementById("cv").getContext("2d", { willReadFrequently: true });   // CPU で描く（GPU は読み込み直後と後で端の画素がまれに変わり、比べる試験が不安定になる）
const SK = ShapeKit.create({ width: ${W}, height: ${H} });
const N = SimplexNoise.create(4242);
const circle = SK.P.Path.Circle({ center: SK.pt(330, 135), radius: 90, insert: false });
const star = SK.P.Path.Star({ center: SK.pt(330, 135), points: 5, radius1: 45, radius2: 110, insert: false });
const morph = flubber.interpolate(circle.pathData, star.pathData, { maxSegmentLength: 8 });
window.draw = (t) => {
  ctx.fillStyle = "#111"; ctx.fillRect(0, 0, ${W}, ${H});
  const blob = new SK.P.Path({ closed: true });
  for (let k = 0; k < 120; k++) { const a = k / 120 * Math.PI * 2, r = 80 + 30 * N.noise3D(Math.cos(a), Math.sin(a), t * 0.4); blob.add(SK.pt(120 + Math.cos(a) * r, 135 + Math.sin(a) * r)); }
  SK.fill(ctx, blob, "#ff7a1a");
  SK.fill(ctx, morph((Math.sin(t) + 1) / 2), "#3d6bff", { rule: "nonzero" });
  return document.getElementById("cv").toDataURL();
};
window.facts = () => {
  const a = SimplexNoise.create(7), b = SimplexNoise.create(7), c = SimplexNoise.create(8);
  const err = (f) => { try { f(); return ""; } catch (e) { return e.message; } };
  return {
    same: a.noise2D(0.3, 0.7) === b.noise2D(0.3, 0.7) && a.noise4D(1, 2, 3, 4) === b.noise4D(1, 2, 3, 4),
    differ: a.noise3D(0.3, 0.7, 0.1) !== c.noise3D(0.3, 0.7, 0.1),
    range: Array.from({ length: 2000 }, (_, i) => N.noise3D(i * 0.137, i * 0.071, i * 0.013)).every((v) => v >= -1 && v <= 1),
    noRandom: err(() => SimplexNoise.createNoise3D()), noSeed: err(() => SimplexNoise.create()),
    withRandom: typeof SimplexNoise.createNoise2D(SimplexNoise.seeded(1)),
    k0: morph(0) === circle.pathData, k1: morph(1) === star.pathData, mid: morph(0.5) !== circle.pathData && morph(0.5) !== star.pathData,
  };
};
</script>`;
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  mkdirSync(join(base, 'libs'));
  for (const n of ['paper', 'simplex', 'flubber', 'shape_kit']) for (const f of LIBS[n].files) writeFileSync(join(base, 'libs', f), readFileSync(join(root, 'libs', f)));
  const dir = join(base, 'nm_check'); mkdirSync(dir); writeFileSync(join(dir, 'index.html'), html);
  assert.deepEqual(addLibs('nm_check', ['shape_kit', 'simplex', 'flubber'], { base }).missing, [], 'script の行が add_lib の案内と一致');

  const open = async () => {
    const p = await browser.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message)); p.on('requestfailed', (r) => errors.push('読み込めない：' + r.url()));
    await p.goto(pathToFileURL(join(dir, 'index.html')).href); p.errors = errors; return p;
  };
  const p1 = await open(), p2 = await open();
  const times = Array.from({ length: 16 }, (_, i) => i * 0.37);
  const fwd = []; for (const t of times) fwd.push(await p1.evaluate((t) => draw(t), t));
  for (const [i, t] of [...times.entries()].reverse()) {
    assert.equal(await p1.evaluate((t) => draw(t), t), fwd[i], `${t.toFixed(2)}秒が描く順番で変わりました`);
    assert.equal(await p2.evaluate((t) => draw(t), t), fwd[i], `${t.toFixed(2)}秒が別のページで変わりました`);
  }
  assert.equal(new Set(fwd).size, fwd.length, '時刻が変われば絵も変わる');
  const f = await p1.evaluate(() => facts());
  assert.ok(f.same, '同じ seed は同じ値'); assert.ok(f.differ, '違う seed は違う値'); assert.ok(f.range, '値は -1〜1');
  assert.match(f.noRandom, /乱数（関数）を渡してください/); assert.match(f.noSeed, /seed（数）を渡してください/); assert.equal(f.withRandom, 'function');
  assert.ok(f.k0 && f.k1, '変形の端は元の形・行き先の形そのもの'); assert.ok(f.mid, '変形の途中は両方と違う');
  for (const p of [p1, p2]) assert.deepEqual(p.errors, []);
  console.log('一致：simplex-noise は同じ seed・同じ t で同じ絵（順番・ページによらない）、seed 違いで違う値、値は -1〜1、乱数・seed なしはエラー。flubber の変形は端で元・行き先の形そのもの。file:// で読み込みエラーなし');
} finally {
  await browser.close();
  rmSync(base, { recursive: true, force: true });
}
