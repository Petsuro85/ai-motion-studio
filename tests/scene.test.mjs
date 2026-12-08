import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareScene, root } from '../tools/scene.mjs';
const original = JSON.parse(readFileSync(join(root,'_project_template/scene.json'),'utf8'));
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(),'motion_scene_'));
  try { fn(dir); } finally { rmSync(dir,{recursive:true,force:true}); }
}
test('文言・色・尺だけを変更すると生成データへ反映される', () => fixture(dir => {
  const s = structuredClone(original); s.text.title='新しいテロップ'; s.colors.foreground='#123abc'; s.duration=12;
  writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
  assert.deepEqual(prepareScene(dir),s);
  assert.ok(readFileSync(join(dir,'scene_data.js'),'utf8').includes('新しいテロップ'));
}));
test('不正な型・色・尺・項目名・書体・素材パスを日本語で拒否し生成済みJSを保つ', () => fixture(dir => {
  writeFileSync(join(dir,'scene.json'),JSON.stringify(original)); prepareScene(dir);
  const before=readFileSync(join(dir,'scene_data.js'),'utf8');
  for (const change of [s=>s.duration='10',s=>s.duration=-1,s=>s.duration=0.01,s=>s.colors.background='blue',s=>s.width=1919,s=>s.images.logo='../logo.png',s=>s.style.fontWeight=900,s=>s.duraton=10,s=>s.text=null]) {
    const s=structuredClone(original); change(s); writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
    assert.throws(()=>prepareScene(dir), /scene.*[：]/);
    assert.equal(readFileSync(join(dir,'scene_data.js'),'utf8'),before);
  }
  writeFileSync(join(dir,'scene.json'),'{'); assert.throws(()=>prepareScene(dir),/JSONの書き方/);
}));
test('timeline（場面の秒）は任意で、秒か秒の一覧を受け付け、尺を超える秒・負の秒・文字を拒否する', () => fixture(dir => {
  const ok = structuredClone(original); ok.timeline = { scenes: [0, 4, 8], logo: 9.5 };
  writeFileSync(join(dir,'scene.json'),JSON.stringify(ok)); assert.deepEqual(prepareScene(dir),ok);
  for (const bad of [{ scenes: [0, 11] }, { logo: -1 }, { logo: '3' }, { scenes: [] }]) {
    const s = structuredClone(original); s.timeline = bad; writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
    assert.throws(()=>prepareScene(dir), /scene\.timeline/);
  }
}));
test('3D のひな形の scene.json も検証を通る', () => fixture(dir => {
  const s = JSON.parse(readFileSync(join(root,'_project_template_3d/scene.json'),'utf8'));
  writeFileSync(join(dir,'scene.json'),JSON.stringify(s)); assert.deepEqual(prepareScene(dir),s);
}));
test('ひな形の見本だけが使う timeSuffix・timeOffset は省いてよい', () => fixture(dir => {
  const s = structuredClone(original); delete s.text.timeSuffix; delete s.style.timeOffset;
  writeFileSync(join(dir,'scene.json'),JSON.stringify(s)); assert.deepEqual(prepareScene(dir),s);
}));
test('motionBlur は任意で、samples 2〜32・shutter 0〜1 だけを受け付ける', () => fixture(dir => {
  const ok = structuredClone(original); ok.motionBlur = { samples: 16, shutter: 0.5 };
  writeFileSync(join(dir,'scene.json'),JSON.stringify(ok)); assert.deepEqual(prepareScene(dir),ok);
  ok.motionBlur = {}; writeFileSync(join(dir,'scene.json'),JSON.stringify(ok)); assert.deepEqual(prepareScene(dir),ok);
  for (const [mb, pattern] of [[{ samples: 1 }, /2以上/], [{ samples: 40 }, /32以下/], [{ samples: 8.5 }, /整数/], [{ shutter: 0 }, /0より大きく/], [{ shutter: 1.5 }, /1以下/], [{ blur: 1 }, /使えません/]]) {
    const s = structuredClone(original); s.motionBlur = mb; writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
    assert.throws(()=>prepareScene(dir), pattern);
  }
}));
