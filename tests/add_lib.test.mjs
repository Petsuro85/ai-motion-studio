import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveLibs, addLibs, LIBS } from '../tools/add_lib.mjs';
import { root } from '../tools/scene.mjs';

function temporary(fn) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'motion_add_lib_'));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('libs/ にライブラリ本体とライセンスがそろっている', () => {
  for (const { files } of Object.values(LIBS)) for (const f of files) assert.ok(fs.existsSync(join(root, 'libs', f)), `libs/${f}`);
});

test('必要なライブラリを足して、読み込む順に並べる。違う名前は止める', () => {
  assert.deepEqual(resolveLibs(['shape_kit']), ['paper', 'shape_kit']);
  assert.deepEqual(resolveLibs(['shape_kit', 'rough']), ['paper', 'rough', 'shape_kit']);
  assert.deepEqual(resolveLibs(['rough', 'rough']), ['rough']);
  assert.deepEqual(resolveLibs(['shape_kit', 'flubber', 'simplex']), ['paper', 'simplex', 'flubber', 'shape_kit']);
  assert.throws(() => resolveLibs(['paperjs']), /ライブラリ名が違います：paperjs/);
});

test('作品の assets/ にコピーし、足りない script の行を返す。違う版は --update なしでは置き換えない', () => temporary((base) => {
  fs.mkdirSync(join(base, 'libs'));
  for (const { files } of Object.values(LIBS)) for (const f of files) fs.writeFileSync(join(base, 'libs', f), `v1 ${f}`);
  const w = join(base, 'complete', 'a_work'); fs.mkdirSync(w, { recursive: true });
  fs.writeFileSync(join(w, 'index.html'), '<script src="assets/paper-core.min.js"></script>');
  const r = addLibs('complete/a_work', ['shape_kit'], { base });
  assert.deepEqual(r.copied, ['paper-core.min.js', 'paper_LICENSE.txt', 'shape_kit.js']);
  assert.deepEqual(r.missing, ['<script src="assets/shape_kit.js"></script>']);
  assert.deepEqual(addLibs('complete/a_work', ['shape_kit'], { base }).same.length, 3, '2回目は同じ版なので何もしない');
  fs.writeFileSync(join(base, 'libs', 'shape_kit.js'), 'v2');
  assert.throws(() => addLibs('complete/a_work', ['shape_kit'], { base }), /違う版です/);
  assert.equal(fs.readFileSync(join(w, 'assets', 'shape_kit.js'), 'utf8'), 'v1 shape_kit.js');
  assert.deepEqual(addLibs('complete/a_work', ['shape_kit'], { base, update: true }).copied, ['shape_kit.js']);
  assert.equal(fs.readFileSync(join(w, 'assets', 'shape_kit.js'), 'utf8'), 'v2');
  assert.throws(() => addLibs('no_work', ['paper'], { base }), /作品フォルダ.*見つかりません/);
}));
