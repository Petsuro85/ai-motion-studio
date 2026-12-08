// 書き出しを何枚のページで手分けしても同じ MP4 のコマになるか、モーションブラーでも同じかを確かめる（Chrome が必要なので npm test とは別に実行）
// 小さい検証専用作品を作って消す。利用者の作品は作成・変更しない。使い方：node tests/export_parallel.mjs
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { root } from '../tools/scene.mjs';
import { findFfmpeg } from '../tools/lib.mjs';
const name = '_export_check_' + randomBytes(4).toString('hex'), dir = join(root, name);
mkdirSync(dir);
try {
  for (const f of ['index.html', 'sound_kit.js', 'motion_kit.js']) copyFileSync(join(root, '_project_template', f), join(dir, f));
  // ひな形の見本（経過秒を描く）を、横に速く動く丸と文字に置き換える
  const html = readFileSync(join(dir, 'index.html'), 'utf8'), a = html.indexOf('function render(t) {'), b = html.indexOf('// 音を ac に組み立てる');
  writeFileSync(join(dir, 'index.html'), html.slice(0, a) + `function render(t) {
  ctx.fillStyle = scene.colors.background; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = scene.colors.foreground; ctx.beginPath(); ctx.arc(lerp(-20, W + 20, cycle(t, 0.5)), H / 2, 18, 0, 7); ctx.fill();
  ctx.font = \`700 24px "\${scene.style.fontFamily}"\`; ctx.fillText(scene.text.title, lerp(0, W - 60, ease.inOutCubic(seg(t, 0, 1))), 40);
}

` + html.slice(b));
  const scene = JSON.parse(readFileSync(join(root, '_project_template/scene.json'), 'utf8'));
  Object.assign(scene, { width: 320, height: 180, duration: 1, fps: 30 });
  scene.text.title = '確認';
  const save = () => writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene));
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 300000 });
  const FF = findFfmpeg();
  const frames = () => {
    const file = JSON.parse(readFileSync(join(dir, 'export/latest.json'), 'utf8')).file;
    return execFileSync(FF, ['-loglevel', 'error', '-i', join(dir, 'export', file), '-map', '0:v', '-f', 'framemd5', '-'], { encoding: 'utf8' }).split('\n').filter((l) => l && !l.startsWith('#'));
  };
  const exportWith = (jobs) => { const out = run('tools/export.mjs', name, '--jobs', String(jobs)); assert.match(out, new RegExp(`${jobs} 枚のページ`)); return frames(); };

  save();
  const one = exportWith(1), three = exportWith(3);
  assert.equal(one.length, 30); assert.deepEqual(three, one, '手分けすると MP4 のコマが変わった');

  scene.motionBlur = { samples: 6, shutter: 0.5 }; save();
  const blur1 = exportWith(1), blur3 = exportWith(3);
  assert.deepEqual(blur3, blur1, 'モーションブラーで、手分けすると MP4 のコマが変わった');
  assert.notDeepEqual(blur1, one, 'モーションブラーがかかっていない');
  const snap = run('tools/snapshot.mjs', name, '0.2', '0.5', '0.8', '--compare');
  assert.ok(!snap.includes('描く順番で見た目が変わりました'), 'モーションブラーで、同じ秒が同じコマにならない：\n' + snap);
  assert.ok(snap.includes('すべて HTML と同じ見た目でした'), 'モーションブラーで、snapshot と MP4 の見た目が違う：\n' + snap);
  console.log('一致：1枚と3枚で書き出した MP4 のコマが同じ（ブラーなし・ありとも）。ブラーでも同じ秒は同じコマで、snapshot と MP4 がそろう');
} finally {
  // 削除対象はこのテストが作成した、作業フォルダ直下の専用ディレクトリだけ。
  if (dirname(dir) !== root || !/^_export_check_[a-f0-9]{8}$/.test(name)) throw new Error('確認用フォルダの削除先が不正です');
  rmSync(dir, { recursive: true, force: true });
}
