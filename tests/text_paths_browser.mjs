// tools/text_paths.mjs で作った文字のパスが、Chrome が同じ書体で描く文字（fillText）と重なるかを確かめる
// （Chrome が必要なので npm test とは別に実行。使い方：node tests/text_paths_browser.mjs）
// - 日本語（分割された woff2）・明朝・欧文・woff の書体、改行・字間で、パスと fillText の塗った画素が一致する（端の1px の
//   アンチエイリアスの違いは許す）。1行目の字の位置は measureText と 1px 以内
// - ダブルクリックと同じ条件で text_paths.js を読み込める
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';
import { writeTextPaths } from '../tools/text_paths.mjs';

const CASES = [
  { key: 'jp', font: 'Noto Sans JP', weight: 700, size: 110, text: '形が変わる ShapeKit 0123' },
  { key: 'mincho', font: 'Zen Old Mincho', weight: 700, size: 120, text: '明朝の文字\n二行目' },
  { key: 'latin', font: 'Bebas Neue', weight: 400, size: 150, text: 'BEBAS NEUE 2026', letterSpacing: 6 },
  { key: 'woff', font: 'Mochiy Pop One', weight: 400, size: 130, text: 'ポップな文字' },
];
const dir = mkdtempSync(join(tmpdir(), 'motion_text_paths_'));
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  const data = { text: Object.fromEntries(CASES.map((c) => [c.key, c.text])), textPaths: CASES.map(({ text, ...c }) => c) };
  await writeTextPaths(dir, data);
  writeFileSync(join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(join(root, 'fonts', 'fonts.css')).href}">
<script src="assets/text_paths.js"></script>`);
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('requestfailed', (r) => errors.push('読み込めない：' + r.url()));
  await page.goto(pathToFileURL(join(dir, 'index.html')).href);
  const res = await page.evaluate(async (cases) => {
    const out = {};
    for (const c of cases) {
      const tp = TEXT_PATHS[c.key];
      await document.fonts.load(`${c.weight} ${c.size}px "${c.font}"`, c.text);
      const w = Math.ceil(Math.max(...tp.lines.map((l) => l.width)) + 80), h = Math.ceil(tp.lines.at(-1).y + c.size * 1.6);
      const mk = () => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv.getContext('2d', { willReadFrequently: true }); };
      const A = mk(), B = mk(), X = 40, Y = c.size * 1.1;
      A.font = `${c.weight} ${c.size}px "${c.font}"`; A.letterSpacing = `${c.letterSpacing || 0}px`;
      tp.lines.forEach((l, i) => A.fillText(c.text.split('\n')[i], X, Y + l.y));
      tp.lines.forEach((l) => l.glyphs.forEach((g) => { B.save(); B.translate(X + g.x, Y + l.y); B.fill(new Path2D(g.d)); B.restore(); }));
      const a = A.getImageData(0, 0, w, h).data, b = B.getImageData(0, 0, w, h).data;
      // 片方にだけある画素のうち、もう片方の1px 以内にも何もないもの＝本当のずれ
      const on = (d, x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 128;
      const near = (d, x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (on(d, x + dx, y + dy)) return true; return false; };
      let ink = 0, off = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = on(a, x, y), q = on(b, x, y); if (p || q) ink++; if ((p && !near(b, x, y)) || (q && !near(a, x, y))) off++; }
      const first = c.text.split('\n')[0], chars = [...first];
      const shift = Math.max(...tp.lines[0].glyphs.map((g, i) => Math.abs(g.x - A.measureText(chars.slice(0, i).join('')).width)));
      out[c.key] = { off: off / ink, ink, shift };
    }
    return out;
  }, CASES);
  for (const c of CASES) {
    assert.ok(res[c.key].ink > 1000 && res[c.key].off < 0.005, `${c.font}：パスと fillText の形がずれています（${(res[c.key].off * 100).toFixed(2)}%）`);
    assert.ok(res[c.key].shift <= 1, `${c.font}：字の位置が fillText と ${res[c.key].shift.toFixed(2)}px ずれています`);
  }
  assert.deepEqual(errors, []);
  console.log('一致：' + CASES.map((c) => `${c.font}（ずれ ${(res[c.key].off * 100).toFixed(2)}%・字の位置 ${res[c.key].shift.toFixed(2)}px）`).join('・') + '。file:// で読み込みエラーなし');
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
