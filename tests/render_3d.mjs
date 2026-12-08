// 3D のひな形（_project_template_3d）が、同じ t で同じコマになるか、LOOK.overlay で背景が透明になるかを確かめる（Chrome が必要なので npm test とは別に実行）
// 使い方：node tests/render_3d.mjs
import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';
import { root, prepareScene } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';
prepareScene(join(root,'_project_template_3d'));
const browser=await puppeteer.launch({executablePath:findChrome(),headless:true,args:['--allow-file-access-from-files']});
try {
  const p=await browser.newPage(); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  await p.goto(pathToFileURL(join(root,'_project_template_3d/index.html')).href+'?t=0');
  await p.evaluate(()=>window.__motion.ready);
  assert.deepEqual(errors,[]);
  const fps=await p.evaluate(()=>__motion.fps), dur=await p.evaluate(()=>__motion.duration);
  const frames=Array.from({length:Math.round(dur*fps)},(_,i)=>i).filter(i=>i%15===0);
  const shot=n=>p.evaluate(t=>{__motion.renderAt(t);return document.querySelector('canvas').toDataURL();},n/fps);
  const first={}; for(const n of frames) first[n]=await shot(n);
  for(const n of [...frames].reverse()) assert.equal(await shot(n),first[n],`${n}コマ目が描く順番で変わりました`);
  assert.notEqual(first[frames[0]],first[frames[1]],'見本が動いていません');
  console.log(`一致：${frames.length}コマを逆順に描いても同じ見た目。読み込みエラーなし`);
  // 実写に重ねる設定（LOOK.overlay）：隅は透明、真ん中の立体は不透明
  const tmp=join(root,'_tmp_overlay_test');
  try {
    cpSync(join(root,'_project_template_3d'),tmp,{recursive:true});
    const f=join(tmp,'index.html'); writeFileSync(f,readFileSync(f,'utf8').replace('overlay: false','overlay: true'));
    prepareScene(tmp);
    const q=await browser.newPage(); const errs=[]; q.on('pageerror',e=>errs.push(e.message));
    await q.goto(pathToFileURL(f).href+'?t=0'); await q.evaluate(()=>window.__motion.ready);
    assert.deepEqual(errs,[]);
    const a=await q.evaluate(async()=>{ __motion.renderAt(2); const im=new Image(); im.src=document.querySelector('canvas').toDataURL(); await im.decode();
      const k=document.createElement('canvas'); k.width=im.width; k.height=im.height; const x=k.getContext('2d'); x.drawImage(im,0,0);
      return [x.getImageData(5,k.height-5,1,1).data[3], x.getImageData(k.width/2,k.height/2,1,1).data[3]]; });
    assert.equal(a[0],0,'overlay のとき隅が透明になっていません'); assert.equal(a[1],255,'overlay のとき真ん中の立体が不透明になっていません');
    console.log('一致：overlay のとき背景が透明で、立体は不透明');
  } finally { rmSync(tmp,{recursive:true,force:true}); }
} finally {await browser.close();}
