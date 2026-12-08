// 切り替え（motion_kit.js の transition・scenes.render）を Chrome で実際に描いて確かめる（Chrome が必要なので npm test とは別に実行）
// - 端（k = 0・1）は前・後の絵とまったく同じ。端のすぐ近くは前・後の絵とほぼ同じ（飛びがない）
// - 途中は前とも後とも違う。同じ k は描く順番を変えても同じ絵
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';

const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<canvas id="cv" width="320" height="180"></canvas>');
  await page.addScriptTag({ content: readFileSync(join(root, 'kits/motion_kit.js'), 'utf8') });
  await page.evaluate(() => {
    const cv = document.getElementById('cv'), ctx = cv.getContext('2d', { willReadFrequently: true });
    // 前の絵：赤い地に黄色い丸（作品の ctx ではなく、渡された c に描く）。後の絵：青い地に白い四角と斜めの帯
    window.A = (c) => { c.fillStyle = '#c33'; c.fillRect(0, 0, 320, 180); c.fillStyle = '#fd3'; c.beginPath(); c.arc(100, 90, 50, 0, 7); c.fill(); };
    window.B = (c) => { c.fillStyle = '#25c'; c.fillRect(0, 0, 320, 180); c.fillStyle = '#fff'; c.fillRect(180, 40, 90, 90); c.strokeStyle = '#0c8'; c.lineWidth = 14; c.beginPath(); c.moveTo(0, 180); c.lineTo(320, 0); c.stroke(); };
    window.shot = (k, opts) => { ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 320, 180); MotionKit.transition(ctx, k, A, B, opts); return ctx.getImageData(0, 0, 320, 180).data; };
    window.pure = (f) => { ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 320, 180); ctx.save(); f(ctx); ctx.restore(); return ctx.getImageData(0, 0, 320, 180).data; };
    // 2枚の絵の違い（0〜255 の平均）
    window.diff = (p, q) => { let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / p.length; };
  });
  const cases = [];
  for (const kind of Object.keys(await page.evaluate(() => MotionKit.transitions))) {
    if (['slide', 'cover', 'wipe', 'blinds'].includes(kind)) for (const dir of ['left', 'right', 'up', 'down']) cases.push({ kind, dir });
    else cases.push({ kind });
  }
  cases.push({ kind: 'wipe', dir: 'left', soft: 0.5 }, { kind: 'iris', x: 0.2, y: 0.8, soft: 0.3 }, { kind: 'dip', color: '#ffffff' });
  for (const opts of cases) {
    const name = JSON.stringify(opts);
    const r = await page.evaluate((o) => {
      const a = pure(A), b = pure(B);
      const k0 = diff(shot(0, o), a), k1 = diff(shot(1, o), b);
      const near0 = diff(shot(0.01, o), a), near1 = diff(shot(0.99, o), b);
      const mid1 = shot(0.5, o); shot(0.2, o); shot(0.8, o); const mid2 = shot(0.5, o);
      return { k0, k1, near0, near1, same: diff(mid1, mid2), fromA: diff(mid1, a), fromB: diff(mid1, b) };
    }, opts);
    assert.equal(r.k0, 0, `${name}：k=0 が前の絵と違う`);
    assert.equal(r.k1, 0, `${name}：k=1 が後の絵と違う`);
    assert.equal(r.same, 0, `${name}：同じ k で描く順番により絵が変わった`);
    if (opts.kind !== 'cut') {
      assert.ok(r.near0 < 4, `${name}：k=0.01 で前の絵から飛んでいる（${r.near0.toFixed(2)}）`);
      assert.ok(r.near1 < 4, `${name}：k=0.99 で後の絵へ飛んでいる（${r.near1.toFixed(2)}）`);
      assert.ok(r.fromA > 5 && r.fromB > 5, `${name}：k=0.5 が前か後の絵のまま（前と ${r.fromA.toFixed(1)}・後と ${r.fromB.toFixed(1)}）`);
    }
  }
  // scenes.render：場面3つ・切り替え2つを1コマずつ描き、区切りの前後で飛びがないか
  const jumps = await page.evaluate(() => {
    const cv = document.getElementById('cv'), ctx = cv.getContext('2d', { willReadFrequently: true }), SC = MotionKit.scenes([0, 2, 4], 6);
    const C = (c, s) => { c.fillStyle = '#3a3'; c.fillRect(0, 0, 320, 180); c.fillStyle = '#000'; c.fillRect(20 + s.local * 30, 60, 40, 40); };
    const draws = [A, B, C], trans = [{ kind: 'slide', dir: 'up' }, { kind: 'iris', align: 'start', dur: 0.8 }];
    let prev = null, worst = 0;
    for (let f = 0; f <= 180; f++) { SC.render(ctx, f / 30, draws, trans); const d = ctx.getImageData(0, 0, 320, 180).data; if (prev) worst = Math.max(worst, diff(prev, d)); prev = d; }
    return worst;
  });
  assert.ok(jumps < 40, `scenes.render：1コマで大きく変わった所がある（${jumps.toFixed(1)}）`);
  assert.deepEqual(errors, []);
  console.log(`一致：切り替え ${cases.length}通りで、端は前・後の絵と同じ・端の近くに飛びがない・途中は描く順番によらず同じ。場面3つの通し描画も飛びなし`);
} finally { await browser.close(); }
