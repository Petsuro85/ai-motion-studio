import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root, prepareScene } from '../tools/scene.mjs';

const dir = mkdtempSync(join(root, 'visual_test_'));
try {
  cpSync(join(root, '_project_template'),dir,{ recursive:true });
  const save = (f,v) => writeFileSync(join(dir,f),typeof v==='string'?v:JSON.stringify(v));
  const read = f => readFileSync(join(dir,f),'utf8');
  const run = (cmd,code,...args) => {
    const r=spawnSync(process.execPath,['tools/'+cmd+'.mjs',basename(dir),...args],
      {cwd:root,encoding:'utf8',timeout:90000});
    assert.equal(r.status,code,r.stdout+r.stderr);
    return r.stdout+r.stderr;
  };
  const scene = JSON.parse(read('scene.json'));
  Object.assign(scene,{width:160,height:90,duration:2,fps:10,intent:[{kind:'mark',id:'開花',at:1}]});
  save('scene.json',scene);
  const html = read('index.html').replace('function render(t) {',`
    function drawFlower() { ctx.fillStyle='#ffcc00';ctx.fillRect(40,20,30,30); }
    function drawOther() { ctx.fillStyle='#aaa';ctx.fillRect(70,20,10,30); }
    function render(t) {
      ctx.fillStyle='#112233';ctx.fillRect(0,0,W,H);
      window.motionMark?.('開花',t>=1);
      if(t>=1){ drawFlower(); drawOther(); }
      return;`);
  save('index.html',html);
  const row = {id:'開花',before:0.8,after:1.2,rect:[40,20,40,30],minChange:0.5,color:'#ffcc00',minGain:0.5,disable:'drawFlower'};
  for(const bad of [{rect:[159,0,2,1]},{after:0.81},{minChange:0},{minGain:undefined},{disable:'x()'}]) {
    save('visual.json',[{...row,...bad}]);
    assert.throws(()=>prepareScene(dir),/visual.json/);
  }
  save('visual.json',[row]);
  assert.match(run('check',0,'--strict'),/破壊を検出/);
  const r=JSON.parse(read('review/quality/report.json'));
  assert.equal(r.cases[0].normal.increase,.75);
  assert.equal(r.cases[0].mutant.pass,false);
  assert.equal(r.cases[0].unstable,0);
  assert.equal(r.summary.peakAt,1.2);
  assert.equal(r.cases[0].localPeak,r.summary.peakMotion);
  assert.match(read('review/quality/index.html'),/data:image\/png/);
  assert.equal(read('index.html'),html);
  // 時刻マーカーだけは合格する偽陽性を再現。
  save('index.html',html.replace('drawFlower(); drawOther();','drawOther();'));
  assert.match(run('export',1),/通常描画が条件未達/);
  assert.equal(existsSync(join(dir,'export','latest.json')),false);
  save('index.html',html);
  // 3D のように前のコマの状態が残る描き方でも、変化を止めたことを検出する
  save('index.html',html.replace('function drawFlower() {','const flower={}; function drawState(t) { flower.on=t>=1; } function drawFlower() {')
    .replace('if(t>=1){','drawState(t); if(flower.on){'));
  save('visual.json',[{...row,disable:'drawState'}]);
  assert.match(run('check',0,'--strict'),/破壊を検出/);
  save('index.html',html);
  save('visual.json',[{...row,disable:'drawOther'}]);
  assert.match(run('snapshot',1,'0'),/破壊版も合格/);
  save('visual.json',[{...row,disable:'drawMissing'}]);
  assert.match(run('check',1),/差し替えられません/);
  rmSync(join(dir,'visual.json'));
  assert.match(run('check',1,'--strict'),/1件以上/);
} finally { rmSync(dir,{recursive:true,force:true}); }
