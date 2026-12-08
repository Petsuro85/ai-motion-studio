import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { root, prepareScene } from '../tools/scene.mjs';
import { validateCatalog, categoryIds, readCatalogFile } from '../tools/catalog.mjs';
import { choose } from '../tools/style_choice.mjs';
import { exportFilename, latestExportPath } from '../tools/export_paths.mjs';
import { checkSchema } from '../tools/schema.mjs';

function temporary(fn) {
  const dir=fs.mkdtempSync(join(tmpdir(),'motion_catalog_'));
  try {return fn(dir);} finally {fs.rmSync(dir,{recursive:true,force:true});}
}
test('3カテゴリ36種と13動き、30字説明・配色・参照・一覧・scene enumが一致する',()=>{
  assert.deepEqual(validateCatalog(),{categories:3,styles:36,motions:13});
  const schema=readCatalogFile('catalog.schema.json');
  for(const file of ['index.json','motions.json',...categoryIds.map(id=>`${id}.json`)]) {
    assert.deepEqual(checkSchema(readCatalogFile(file),schema,file),[]);
  }
  for(const id of categoryIds) for(const s of readCatalogFile(`${id}.json`).styles) assert.ok([...s.summary].length<=30);
});
test('説明超過・空説明・不正色・参照切れ・重複・一覧不一致を日本語で検出',()=>temporary(dir=>{
  fs.cpSync(join(root,'styles'),dir,{recursive:true});
  const file=join(dir,'shape-typography.json'), initial=fs.readFileSync(file,'utf8');
  for(const [change,pattern] of [
    [s=>s.styles[0].summary='あ'.repeat(31),/summary：30文字以内/],
    [s=>s.styles[0].summary='',/summary：1文字以上/],
    [s=>s.styles[0].presets.palette[0]='red',/palette\[0\]：配色例/],
    [s=>s.styles[0].suggested_motions[0]='unknown',/動き「unknown」/],
    [s=>s.styles[0].suggested_music[0]='unknown',/曲のスタイル「unknown」/],
    [s=>s.styles[1].id=s.styles[0].id,/idが重複/],
    [s=>s.styles[0].name='別の名前',/名前・説明と一致/]
  ]) {
    const s=JSON.parse(initial);change(s);fs.writeFileSync(file,JSON.stringify(s));
    assert.throws(()=>validateCatalog(dir),pattern);
  }
}));
test('おまかせは全候補を選べ、カテゴリ・スタイル・推奨動き・推奨曲の範囲を守る',()=>{
  for(let c=0;c<3;c++) {
    const category=choose('category',undefined,undefined,()=>c).category;
    const catalog=readCatalogFile(`${category}.json`);
    for(let i=0;i<12;i++) {
      const selection=choose('style',category,undefined,()=>i);
      const s=catalog.styles[i];assert.equal(selection.style,s.id);
      s.suggested_motions.forEach((id,m)=>assert.equal(choose('motion',category,s.id,()=>m).motion,id));
      s.suggested_music.forEach((id,m)=>assert.equal(choose('music',category,s.id,()=>m).music,id));
    }
  }
  assert.throws(()=>choose('motion','shape-typography','glitch'),/カテゴリ内/);
  assert.throws(()=>choose('style','unknown'),/カテゴリ/);
  assert.throws(()=>choose('music','shape-typography','glitch'),/カテゴリ内/);
  assert.equal(choose('music',undefined,undefined,()=>0).music,'corporate');   // スタイルなしは全12種から
  assert.equal(choose('music',undefined,undefined,()=>0).type,null);   // 型は基本の曲と a〜c から
  assert.equal(choose('music',undefined,undefined,()=>3).type,'c');
});
test('designを保存・反映でき、文言編集時にはカタログファイルを一切読み込まない',()=>temporary(dir=>{
  const s=readCatalogFile('../_project_template/scene.json');
  s.design={style:'bauhaus',motion:'assemble'};
  s.text.title='新しい言葉';fs.writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
  const read=fs.readFileSync;
  fs.readFileSync=function(file,...args) {
    if(String(file).replaceAll('\\','/').includes('/styles/')) throw new Error('編集時にカタログを読みました');
    return read.call(this,file,...args);
  };
  syncBuiltinESMExports();
  try {
    const result=prepareScene(dir);assert.deepEqual(result.design,s.design);
    assert.ok(fs.readFileSync(join(dir,'scene_data.js'),'utf8').includes('bauhaus'));
  } finally {fs.readFileSync=read;syncBuiltinESMExports();}
  s.design.style='typo';fs.writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
  assert.throws(()=>prepareScene(dir),/scene.design.style：/);
  s.design={style:'custom',motion:'custom'};fs.writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
  assert.deepEqual(prepareScene(dir).design,s.design);
}));
test('書き出し名にidを含め、同名は連番にし、比較は最新記録を使う',()=>temporary(dir=>{
  const design={style:'bauhaus',motion:'assemble'},date=new Date(2026,9,4,12);
  fs.mkdirSync(join(dir,'export'));
  const file=exportFilename(dir,design,date);assert.equal(file,'20261004_bauhaus_assemble.mp4');
  fs.writeFileSync(join(dir,'export',file),'first');
  const second=exportFilename(dir,design,date);assert.equal(second,'20261004_bauhaus_assemble_02.mp4');
  fs.writeFileSync(join(dir,'export',second),'second');
  assert.equal(exportFilename(dir,design,date),'20261004_bauhaus_assemble_03.mp4');
  fs.writeFileSync(join(dir,'export','latest.json'),JSON.stringify({file:second}));
  assert.equal(latestExportPath(dir),join(dir,'export',second));
  assert.equal(fs.readFileSync(join(dir,'export',file),'utf8'),'first');
  fs.writeFileSync(join(dir,'export','latest.json'),JSON.stringify({file:'../escape.mp4'}));
  assert.throws(()=>latestExportPath(dir),/ファイル名/);
  assert.throws(()=>exportFilename(dir,{style:'../escape',motion:'assemble'},date),/id/);
}));
test('designのない従来作品の保存名と比較先は変わらない',()=>temporary(dir=>{
  const name=dir.split(/[\\/]/).at(-1)+'.mp4';
  assert.equal(exportFilename(dir,undefined),name);
  assert.equal(latestExportPath(dir),join(dir,'export',name));
}));
test('2つのスタイルの掛け合わせを保存でき、書き出し名は+でつなぐ',()=>temporary(dir=>{
  const s=readCatalogFile('../_project_template/scene.json');
  s.design={style:['new-wave','maximalism'],motion:'assemble'};
  fs.writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
  assert.deepEqual(prepareScene(dir).design,s.design);
  for(const [style,pattern] of [
    [['new-wave'],/少なくとも2項目/],
    [['new-wave','maximalism','glitch'],/2項目以内/],
    [['new-wave','new-wave'],/重複/],
    [['new-wave','custom'],/\[1\]：.*から選んでください/],
    ['typo',/scene.design.style：.*から選んでください/]
  ]) {
    s.design.style=style;fs.writeFileSync(join(dir,'scene.json'),JSON.stringify(s));
    assert.throws(()=>prepareScene(dir),pattern);
  }
  fs.mkdirSync(join(dir,'export'));
  const design={style:['new-wave','maximalism'],motion:'assemble'},date=new Date(2026,9,4,12);
  const file=exportFilename(dir,design,date);assert.equal(file,'20261004_new-wave+maximalism_assemble.mp4');
  fs.writeFileSync(join(dir,'export','latest.json'),JSON.stringify({file}));
  assert.equal(latestExportPath(dir),join(dir,'export',file));
  assert.throws(()=>exportFilename(dir,{style:['new-wave','../x'],motion:'assemble'},date),/id/);
}));
