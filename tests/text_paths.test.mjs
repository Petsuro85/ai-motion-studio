import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkTextPaths, buildTextPaths, writeTextPaths, textPathsSignature, staleTextPaths, readSignature } from '../tools/text_paths.mjs';
import { prepareScene, root } from '../tools/scene.mjs';

const base = (text, textPaths) => ({ width: 640, height: 360, fps: 30, duration: 1, fonts: { 'Noto Sans JP': [700] }, text: { title: 'x', ...text }, colors: { background: '#000', foreground: '#fff' }, style: { fontFamily: 'Noto Sans JP', fontWeight: 700, fontSize: 40 }, images: {}, textPaths });
async function temporary(fn) {   // fn は async。終わるまで待ってから消す
  const dir = fs.mkdtempSync(join(tmpdir(), 'motion_text_paths_'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('textPaths の誤り（文言がない・太さがない・書体にない文字・同じ名前）を日本語で知らせる', () => {
  const e = checkTextPaths(base({ a: 'あいう', b: 'ABC', c: '形' }, [
    { key: 'nope', font: 'Noto Sans JP', weight: 700, size: 10 },
    { key: 'a', font: 'Noto Sans JP', weight: 300, size: 10 },
    { key: 'c', font: 'Bebas Neue', weight: 400, size: 10 },
    { key: 'b', font: 'Noto Sans JP', weight: 700, size: 10 }, { key: 'b', font: 'Noto Sans JP', weight: 900, size: 10 },
  ]));
  assert.equal(e.length, 4);
  assert.match(e[0], /scene\.text に「nope」がありません/); assert.match(e[1], /太さ 300 は fonts\/ に入っていません/);
  assert.match(e[2], /「形」は Bebas Neue 400 に入っていません/); assert.match(e[3], /「b」が2回あります/);
});

test('文字ごとのパスと位置：改行・字間・空白、同じ入力なら同じ結果、ブラウザと同じ字送り', async () => {
  const data = base({ t: 'AB 形\nが', u: '口口口', v: 'AVA' }, [{ key: 't', font: 'Noto Sans JP', weight: 700, size: 100 }, { key: 'u', font: 'Noto Sans JP', weight: 700, size: 100, letterSpacing: 10, lineHeight: 2 }, { key: 'v', font: 'Noto Sans JP', weight: 700, size: 100 }]);
  const a = await buildTextPaths(data), b = await buildTextPaths(data);
  assert.deepEqual(a, b);
  const t = a.t;
  assert.equal(t.lines.length, 2); assert.deepEqual(t.lines.map((l) => l.y), [0, 130]);
  assert.deepEqual(t.lines[0].glyphs.map((g) => g.ch), ['A', 'B', ' ', '形']);
  assert.equal(t.lines[0].glyphs[2].d, '', '空白は形なし'); assert.ok(t.lines[0].glyphs[3].d.startsWith('M'));
  assert.equal(t.lines[0].glyphs[3].adv, 100, '全角の字送りは1em');
  const last = t.lines[0].glyphs.at(-1); assert.equal(t.lines[0].width, Math.round((last.x + last.adv) * 100) / 100);
  assert.deepEqual(a.u.lines[0].glyphs.map((g) => g.x), [0, 110, 220], '字間（全角は1em＋字間ずつ）');
  assert.equal(a.u.lines[0].width, 320, '最後の字の後ろに字間を足さない');
  assert.equal(a.u.lineHeight, 2);
  const v = a.v.lines[0].glyphs;
  assert.ok(v[1].x < v[0].adv, 'A と V のように同じ分割ファイルの字どうしはカーニングで詰まる');
});

test('作ったファイルの印が文言・設定と合わないと、確認・書き出しの道具が止まる。validate 相当で作り直すと通る', () => temporary(async (dir) => {
  for (const f of ['sound_kit.js']) fs.copyFileSync(join(root, '_project_template', f), join(dir, f));
  const data = base({ head: '見出し' }, [{ key: 'head', font: 'Noto Sans JP', weight: 700, size: 64 }]);
  fs.writeFileSync(join(dir, 'scene.json'), JSON.stringify(data));
  assert.throws(() => prepareScene(dir), /text_paths\.js（文字のパス）が scene\.json の文言・textPaths と合っていません/);
  assert.equal(await writeTextPaths(dir, prepareScene(dir, { textPaths: false })), true);
  assert.equal(readSignature(dir), textPathsSignature(data));
  assert.doesNotThrow(() => prepareScene(dir));
  assert.equal(await writeTextPaths(dir, data), false, '変わっていなければ書き直さない');
  data.text.head = '見出し2'; fs.writeFileSync(join(dir, 'scene.json'), JSON.stringify(data));
  assert.throws(() => prepareScene(dir), /合っていません/);
  assert.equal(staleTextPaths(dir, { ...data, textPaths: undefined }), null, 'textPaths のない作品は確かめない');
  const bad = base({ head: 'x' }, [{ key: 'head', font: 'Noto Sans JP', weight: 700, size: 0 }]);
  fs.writeFileSync(join(dir, 'scene.json'), JSON.stringify(bad));
  assert.throws(() => prepareScene(dir), /textPaths\[0\]\.size/);
}));

test('opentype.js の NaN を書く不具合を避ける：「お」（Noto Sans JP 700・84px）が壊れず、ほかの文字は opentype.js の結果と1文字も変わらない', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url), opentype = req('opentype.js');
  const { pathData } = await import('../tools/text_paths.mjs');
  // 小数の部分がごく小さい数（63.00000000000001）を含む形。そのままの toPathData は NaN を書く
  const p = new opentype.Path(); p.moveTo(51.324000000000005, -36.456); p.quadraticCurveTo(57.792, -36.456, 63.00000000000001, -34.314); p.close();
  assert.match(p.toPathData(2), /NaN/, 'opentype.js の不具合が直ったら、この確認と pathData の回避を外してよい');
  assert.equal(pathData(p), 'M51.32-36.46Q57.79-36.46 63-34.31Z');
  // 実際の文字
  const a = await buildTextPaths(base({ t: '毎日の、うるおい。' }, [{ key: 't', font: 'Noto Sans JP', weight: 700, size: 84, letterSpacing: 4 }]));
  for (const g of a.t.lines[0].glyphs) assert.doesNotMatch(g.d, /NaN|Infinity/, `「${g.ch}」`);
  // 回避は NaN になる数だけに効く：書体ファイルの全部の文字・いくつかの大きさで、opentype.js がそのまま書いた文字列と同じ
  const wawoff2 = req('wawoff2');
  let checked = 0, fixed = 0;
  for (const file of ['noto-sans-jp-119-700-normal.woff2', 'montserrat-latin-700-normal.woff2']) {
    const raw = await wawoff2.decompress(fs.readFileSync(join(root, 'fonts', 'files', file)));
    const font = opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    for (let i = 0; i < font.glyphs.length; i++) for (const size of [46, 62, 84, 160]) {
      const glyph = font.glyphs.get(i), before = glyph.getPath(0, 0, size).toPathData(2), after = pathData(glyph.getPath(0, 0, size));
      assert.doesNotMatch(after, /NaN|Infinity/, `${file} の ${i} 番の形（${size}px）`);
      if (/NaN/.test(before)) fixed++; else { assert.equal(after, before, `${file} の ${i} 番の形（${size}px）`); checked++; }
    }
  }
  assert.ok(checked > 1000 && fixed > 0, `比べた形 ${checked}・直した形 ${fixed}`);
});
