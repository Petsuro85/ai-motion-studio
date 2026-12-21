// 小さい検証専用作品で実際の書き出し・最新出力の比較・連番を確認する。
// 配布利用者の作品は作成・変更しない。通常のnpm testからは実行しない。
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { findFfmpeg } from '../tools/lib.mjs';
import { root } from '../tools/scene.mjs';
const name='_export_check_'+randomBytes(4).toString('hex'), dir=join(root,name);
mkdirSync(dir);
try {
  for (const f of ['index.html','sound_kit.js','motion_kit.js']) copyFileSync(join(root,'_project_template',f),join(dir,f));
  const scene=JSON.parse(readFileSync(join(root,'_project_template/scene.json'),'utf8'));
  Object.assign(scene,{width:320,height:180,duration:0.2,fps:10,design:{style:'bauhaus',motion:'assemble'}});
  scene.text.title='確認';scene.style.fontSize=24;scene.style.timeOffset=40;
  writeFileSync(join(dir,'scene.json'),JSON.stringify(scene));
  const run=(...args)=>execFileSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:120000});
  console.log(run('tools/export.mjs',name));
  const first=JSON.parse(readFileSync(join(dir,'export/latest.json'),'utf8')).file;
  assert.match(first,/^\d{8}_bauhaus_assemble\.mp4$/);
  assert.ok(existsSync(join(dir,'export',first)));
  const result=run('tools/snapshot.mjs',name,'0','0.1','--compare');console.log(result);
  assert.ok(result.includes('すべて HTML と同じ見た目でした'));
  scene.audio={score:{to:0.18,tracks:[{instrument:'ep',events:[{beat:0,length:0.3,notes:['A4']}]}]}};
  writeFileSync(join(dir,'scene.json'),JSON.stringify(scene));
  console.log(run('tools/export.mjs',name));
  const second=JSON.parse(readFileSync(join(dir,'export/latest.json'),'utf8')).file;
  const pcm=execFileSync(findFfmpeg(), ['-loglevel','error','-i',join(dir,'export',second),'-vn','-f','s16le','-']);
  assert.ok(pcm.some((_,i)=>i%2===0 && Math.abs(pcm.readInt16LE(i))>100),'楽譜の音がMP4にありません');
  assert.equal(second,first.replace('.mp4','_02.mp4'));
  assert.ok(existsSync(join(dir,'export',first)));
  console.log('確認済み：実MP4の命名、最新出力との比較、同名連番と前回ファイル保持。');
} finally {
  // 削除対象はこのテストが作成した、作業フォルダ直下の専用ディレクトリだけ。
  if(dirname(dir)!==root || !/^_export_check_[a-f0-9]{8}$/.test(name)) throw new Error('確認用フォルダの削除先が不正です');
  rmSync(dir,{recursive:true,force:true});
}
