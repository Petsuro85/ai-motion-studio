import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { root, prepareScene } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';
prepareScene(join(root,'_project_template'));
const browser=await puppeteer.launch({executablePath:findChrome(),headless:true,args:['--allow-file-access-from-files']});
try {
  const pages=[];
  for (const file of ['tests/baseline.html','_project_template/index.html']) {
    const p=await browser.newPage(); await p.goto(pathToFileURL(join(root,file)).href+'?t=0');
    await p.evaluate(()=>window.__motion.ready); pages.push(p);
  }
  const metadata = p=>p.evaluate(()=>({duration:__motion.duration,fps:__motion.fps,w:document.querySelector('canvas').width,h:document.querySelector('canvas').height}));
  assert.deepEqual(await metadata(pages[0]),await metadata(pages[1]));
  for(let frame=0;frame<=300;frame++) {
    const images=await Promise.all(pages.map(p=>p.evaluate(t=>{__motion.renderAt(t);return document.querySelector('canvas').toDataURL();},frame/30)));
    assert.equal(images[0],images[1],`${frame}コマ目の不一致`);
  }
  const audio=p=>p.evaluate(async()=>{const ac=new OfflineAudioContext(2,480000,48000);__motion.buildAudio(ac,0);const b=await ac.startRendering();return [b.length,b.numberOfChannels,...Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i).every(v=>v===0))];});
  assert.deepEqual(await audio(pages[0]),await audio(pages[1]));
  await pages[1].setViewport({width:1280,height:590});
  assert.ok(await pages[1].evaluate(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}));
  console.log('一致：全300コマ＋終点、尺・解像度・音声。1280×590表示も収まります。');
} finally {await browser.close();}
