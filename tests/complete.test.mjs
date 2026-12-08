import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { completeWork, completableWorks } from '../tools/complete.mjs';

function temporary(fn) {
  const dir=fs.mkdtempSync(join(tmpdir(),'motion_complete_'));
  try {return fn(dir);} finally {fs.rmSync(dir,{recursive:true,force:true});}
}
function work(dir,name,mp4=true) {
  for (const d of ['fonts','common_assets','docs']) { fs.mkdirSync(join(dir,d),{recursive:true}); }
  fs.writeFileSync(join(dir,'docs','motion.md'),'');
  fs.writeFileSync(join(dir,'fonts','fonts.css',),''); fs.writeFileSync(join(dir,'common_assets','x.js'),'');
  const w=join(dir,name); fs.mkdirSync(join(w,'export'),{recursive:true}); fs.mkdirSync(join(w,'review')); fs.mkdirSync(join(w,'fonts'));
  fs.writeFileSync(join(w,'index.html'),'<link rel="stylesheet" href="../fonts/fonts.css"><script src="assets/a.js"></script><script src="../common_assets/x.js"></script><script>// 動きの部品（../docs/motion.md）。説明</script>');
  fs.writeFileSync(join(w,'review','check.html'),'<link href="../../fonts/fonts.css"><img src="../assets/b.png"><link href="../fonts/own.css"><img src="../../missing/c.png">');
  fs.writeFileSync(join(w,'fonts','own.css'),'@import "../../fonts/fonts.css";');
  if (mp4) fs.writeFileSync(join(w,'export',name+'.mp4'),'');
}
test('MP4のある作品だけをcomplete/へ移し、作品の外を指すパスを書き直す。直下READMEはさわらない',()=>temporary(dir=>{
  work(dir,'done_work'); work(dir,'wip_work',false);
  fs.writeFileSync(join(dir,'README.md'),'| `done_work/` | 説明 | MP4済み | 2026-10-01 |\n| `wip_work/` | 説明 | HTML確認中 | 2026-10-02 |');
  assert.deepEqual(completableWorks(dir),['done_work']);
  completeWork('done_work',{base:dir});
  const w=join(dir,'complete','done_work');
  assert.equal(fs.readFileSync(join(w,'index.html'),'utf8'),'<link rel="stylesheet" href="../../fonts/fonts.css"><script src="assets/a.js"></script><script src="../../common_assets/x.js"></script><script>// 動きの部品（../../docs/motion.md）。説明</script>');
  assert.equal(fs.readFileSync(join(w,'review','check.html'),'utf8'),'<link href="../../../fonts/fonts.css"><img src="../assets/b.png"><link href="../fonts/own.css"><img src="../../missing/c.png">');
  assert.equal(fs.readFileSync(join(w,'fonts','own.css'),'utf8'),'@import "../../../fonts/fonts.css";');
  assert.ok(!fs.existsSync(join(dir,'done_work')));
  assert.equal(fs.readFileSync(join(dir,'README.md'),'utf8'),'| `done_work/` | 説明 | MP4済み | 2026-10-01 |\n| `wip_work/` | 説明 | HTML確認中 | 2026-10-02 |');
  assert.throws(()=>completeWork('wip_work',{base:dir}),/MP4 がない/);
  assert.deepEqual(completableWorks(dir),[]);
}));
test('--dry相当では何も変えない',()=>temporary(dir=>{
  work(dir,'a_work'); const before=fs.readFileSync(join(dir,'a_work','index.html'),'utf8');
  const edits=completeWork('a_work',{base:dir,dry:true});
  assert.ok(edits.some(e=>e.startsWith('index.html')));
  assert.equal(fs.readFileSync(join(dir,'a_work','index.html'),'utf8'),before);
  assert.ok(!fs.existsSync(join(dir,'complete')));
}));
