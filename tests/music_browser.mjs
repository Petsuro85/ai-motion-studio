// 実際に合成した波形で、設計図だけでは分からない発音と休止を確認する。
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { join } from 'node:path';
import { root } from '../tools/scene.mjs';
import { findChrome } from '../tools/lib.mjs';

const browser = await puppeteer.launch({ headless:true, executablePath:findChrome() });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ path:join(root,'kits/sound_kit.js') });
  const results = await page.evaluate(async () => {
    const rate = 48000;
    async function render(audio) {
      const ac = new OfflineAudioContext(2, rate * 6, rate);
      SoundKit.fromScene(ac, 0, audio);
      return (await ac.startRendering()).getChannelData(0);
    }
    function peak(samples, a, b) {
      let max = 0;
      for (const v of samples.subarray(a * rate, b * rate)) max = Math.max(max, Math.abs(v));
      return max;
    }
    const music = {style:'ambient', bpm:120, to:6, end:'cut', progression:['I','V','IV'], chordBars:1};
    const gated = await render({music:{...music, sections:[{at:2,energy:-1},{at:4,energy:1}]}});
    const normal = await render({music:{...music, sections:[{at:0,energy:0}]}});
    const long = await render({music:{...music, chordBars:2, sections:[{at:0,energy:0}]}});
    const score = {to:3, bpm:120, tracks:[
      {instrument:'ep', pan:-0.1, cutoff:5000, space:'room', events:[{beat:1, notes:['C4','G4'], length:1}]},
      {instrument:'kick', events:[{at:2.7, length:0.6}]}
    ]};
    const a = await render({score}), b = await render({score});
    return {
      repeat:a.every((v,i)=>v===b[i]), before:peak(a,0,0.49), keys:peak(a,0.5,1),
      drum:peak(a,2.7,3), after:peak(a,3.1,6),
      start:peak(gated,0,1.9), rest:peak(gated,2.1,4), resume:peak(gated,4.1,5.9),
      // 最初の和音が次の小節にまたがる場合だけ、2秒直前まで伸びる。
      release:peak(normal,1.97,2), held:peak(long,1.97,2),
      different:normal.slice(0,rate*2).some((v,i)=>Math.abs(v-long[i])>1e-5)
    };
  });
  console.log(results);
  assert.ok(results.repeat && results.before === 0 && results.after < 1e-5);
  assert.ok(results.keys > 0.001 && results.drum > 0.001);
  assert.ok(results.start > 0.001 && results.resume > 0.001);
  assert.ok(results.rest < 1e-5);
  assert.ok(results.different);
} finally { await browser.close(); }
