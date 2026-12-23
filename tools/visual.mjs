import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { checkSchema } from './schema.mjs';

const fraction = { type: 'number', exclusiveMinimum: 0, maximum: 1 };
const seconds = { type: 'number', minimum: 0 };
const schema = {
  type: 'array', minItems: 1, items: {
    type: 'object', additionalProperties: false,
    required: ['id','before','after','rect','minChange','disable'],
    properties: {
      id: { type: 'string', pattern: '\\S' }, before: seconds, after: seconds,
      rect: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'integer', minimum: 0 } },
      minChange: fraction, color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, minGain: fraction,
      disable: { type: 'string', pattern: '^draw[A-Za-z0-9_$]+$', description: 'draw で始まる描画関数名を指定してください' }
    }
  }
};

export function readVisual(dir, { width, height, fps, duration }) {
  const file = join(dir, 'visual.json');
  if (!existsSync(file)) return [];
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  const errors = checkSchema(rows, schema, 'visual.json');
  const ids = new Set();
  if (!errors.length) for (const row of rows) {
    const { id, before, after, rect: [x,y,w,h], color, minGain } = row;
    if (ids.has(id)) errors.push(id + '：検査名が重複しています');
    ids.add(id);
    if (!w || !h || x+w > width || y+h > height) errors.push(id + '：検査範囲が空か画面外です');
    if (Math.round(before*fps) >= Math.round(after*fps) || Math.round(after*fps) >= Math.round(duration*fps))
      errors.push(id + '：動画内の異なる2コマを時間順に指定してください');
    if (!!color !== !!minGain) errors.push(id + '：color と minGain は一緒に指定してください');
  }
  if (errors.length) throw new Error('visual.json\n' + errors.join('\n'));
  return rows;
}

// 同じ領域・同じ条件で通常描画と破壊版を比較する。マーカーは参照しない。
function inspectPixels(row, id, fps) {
  const { before, after, rect, disable, minChange, minGain, color } = row;
  const canvas = document.getElementById(id);
  const [x,y,w,h] = rect;
  // 元の canvas を直接読み続けると Chromium が途中で描画方式を変えることがある。
  const crop = document.createElement('canvas');
  crop.width = w; crop.height = h;
  const ctx = crop.getContext('2d',{willReadFrequently:true});
  const rgb = color?.slice(1).match(/../g).map(v => parseInt(v,16));
  const preview = document.createElement('canvas');
  preview.width = Math.max(1, Math.round(w*Math.min(1,360/w,480/h)));
  preview.height = Math.max(1,Math.round(h*preview.width/w));
  function capture(t) {
    window.__motion.renderAt(Math.round(t*fps)/fps);
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(canvas,x,y,w,h,0,0,w,h);
    const data = ctx.getImageData(0,0,w,h).data;
    const g = preview.getContext('2d');
    g.clearRect(0,0,preview.width,preview.height);
    g.drawImage(canvas,x,y,w,h,0,0,preview.width,preview.height);
    return { data, url: preview.toDataURL() };
  }
  function compare(a,b) {
    const match = (d,i) => d[i+3] >= 200 && Math.abs(d[i]-rgb[0]) <= 28 &&
      Math.abs(d[i+1]-rgb[1]) <= 28 && Math.abs(d[i+2]-rgb[2]) <= 28;
    let count = 0, gain = 0;
    for (let i=0; i<a.length; i+=4) {
      if (Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3])) >= 32) count++;
      if (rgb) gain += Number(match(b,i))-Number(match(a,i));
    }
    const change = count/(w*h), increase = gain/(w*h);
    return { change, increase, pass: change >= minChange && (!rgb || increase >= minGain) };
  }
  const first = capture(before), last = capture(after);
  const normal = compare(first.data,last.data);
  const desc = Object.getOwnPropertyDescriptor(window,disable);
  if (!desc?.writable || typeof desc.value !== 'function') throw new Error(disable + ' を差し替えられません。トップレベルの function draw… を指定してください');
  // 3D の物体などは前のコマの状態が残る。変化前のコマを描いて状態を戻してから、対象を止める
  capture(before);
  let removed, calls = 0;
  try {
    window[disable] = () => { calls++; };
    removed = capture(after);
  } finally { window[disable] = desc.value; }
  const restored = capture(after);
  const mutant = compare(first.data,removed.data);
  const unstable = compare(last.data,restored.data).change;
  const reason = !normal.pass ? '通常描画が条件未達' : !calls ? '指定関数が呼ばれていません' :
    unstable > 0.001 ? '再描画が不安定' : mutant.pass ? '破壊版も合格。検査条件を見直してください' : '';
  return { normal, mutant, calls, unstable, reason, images: [first.url,last.url,removed.url] };
}

// 画面の縮小版から時系列を作る。静止や余白は演出上必要な場合があり、警告に留める。
export function startQuality(id, fps, total) {
  const canvas = document.getElementById(id), tiny = document.createElement('canvas');
  tiny.width = 160;
  tiny.height = Math.max(1,Math.round(160*canvas.height/canvas.width));
  const ctx = tiny.getContext('2d',{willReadFrequently:true}), samples = [];
  const step = Math.max(1,Math.round(fps/4),Math.ceil(total/1200));
  const interval = Math.max(1,Math.ceil(total/step/16));
  let prev;
  window.__quality = frame => {
    if (frame === -1) { delete window.__quality; return samples; }
    if (frame%step && frame !== total-1) return;
    ctx.clearRect(0,0,tiny.width,tiny.height);
    ctx.drawImage(canvas,0,0,tiny.width,tiny.height);
    const d = ctx.getImageData(0,0,tiny.width,tiny.height).data;
    let moved=0, sum=0, square=0, peak=0, sx=0, sy=0;
    const bins = new Uint32Array(4096), n=d.length/4;
    for (let i=0;i<d.length;i+=4) {
      const lum = (d[i]*.213+d[i+1]*.715+d[i+2]*.072)/255;
      sum+=lum; square+=lum*lum;
      const key = (d[i]>>4)*256+(d[i+1]>>4)*16+(d[i+2]>>4);
      peak=Math.max(peak,++bins[key]);
      if (prev && Math.max(Math.abs(prev[i]-d[i]),Math.abs(prev[i+1]-d[i+1]),Math.abs(prev[i+2]-d[i+2]),Math.abs(prev[i+3]-d[i+3]))>=32) {
        moved++; sx+=i/4%tiny.width; sy+=Math.floor(i/4/tiny.width);
      }
    }
    samples.push({ t:frame/fps, motion:prev ? moved/n : null, dominant:peak/n,
      center:moved ? [sx/moved/tiny.width,sy/moved/tiny.height] : null,
      contrast:Math.sqrt(Math.max(0,square/n-(sum/n)**2)),
      image:samples.length%interval===0 || frame===total-1 ? tiny.toDataURL() : undefined });
    prev=d;
  };
}

const pct = n => (100*n).toFixed(1)+'%';
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export async function reviewVisual({page,dir,info,rows,samples,errors}) {
  const cases = [];
  for (const row of rows) {
    try {
      const result = await page.evaluate(inspectPixels,row,info.canvasId,info.fps);
      const start = Math.round(row.before*info.fps)/info.fps;
      const end = Math.round(row.after*info.fps)/info.fps;
      const local = samples.filter(p => p.t > start && p.t <= end);
      const localPeak = local.length ? Math.max(...local.map(p=>p.motion)) : null;
      cases.push({ ...row, before:start, after:end, localPeak, ...result });
      const line = row.id+' 通常変化 '+pct(result.normal.change)+' / 破壊後 '+pct(result.mutant.change);
      if (row.color) console.log(row.id+' 指定色の増加 '+pct(result.normal.increase)+' / 破壊後 '+pct(result.mutant.increase));
      if (result.reason) errors.push(line+' '+result.reason);
      else console.log(line+'（破壊を検出）');
    } catch (e) { errors.push(row.id+' 検査不能 '+e.message); }
  }
  if (!rows.length) console.log('領域検査・破壊テストは未設定（visual.json）');
  const summary = summarize(samples);
  const out = join(dir,'review','quality');
  mkdirSync(out,{recursive:true});
  const report = { work:basename(dir), summary, errors, cases, samples };
  writeFileSync(join(out,'report.json'),JSON.stringify(report,(k,v)=>['images','image'].includes(k)?undefined:v,2));
  writeFileSync(join(out,'index.html'),format(report));
  console.log('画面評価 '+join(out,'index.html'));
}

function summarize(samples) {
  const avg = key => samples.reduce((s,p)=>s+p[key],0)/samples.length;
  const peak = samples.reduce((best,p)=>p.motion>best.motion?p:best);
  let start=0, longest=0, end=0;
  for (const p of samples) {
    if (p.motion >= .001) start = p.t;
    if (p.t-start>longest) { longest=p.t-start; end=p.t; }
  }
  const dominant=avg('dominant'), contrast=avg('contrast'), flags=[];
  if (dominant>.8) flags.push('一色に近い領域が平均80%超。主役が小さすぎないか確認。');
  if (longest>=2) flags.push((end-longest).toFixed(2)+'〜'+end.toFixed(2)+'秒の静止が意図した間か確認。');
  if (contrast<.08) flags.push('明暗差が小さい画面。文字と背景の境界を確認。');
  return { dominant, contrast, peakAt:peak.t, peakMotion:peak.motion??0, longest, flags };
}

function format({work,summary:s,errors,cases,samples}) {
  const metric = (label,value) => `<div><small>${label}</small><strong>${value}</strong></div>`;
  const stat = (r,c) => '変化 '+pct(r.change)+(c.color?' ・ 指定色の増加 '+pct(r.increase):'');
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(work)} ｜ 映像レビュー</title><style>
*{box-sizing:border-box}body{margin:auto;padding:32px 5%;max-width:1220px;background:#101920;color:#f6f4ef;font:15px/1.65 system-ui}
header,small,figcaption{color:#b3c4ce}header{letter-spacing:.12em}h1{margin:4px 0 20px;font-size:clamp(20px,4vw,36px)}
h2{margin:32px 0 12px;border-top:1px solid #39505b;padding-top:18px;font-size:20px}strong{display:block;font-size:24px}
.grid,.trio{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.trio{grid-template-columns:repeat(3,1fr)}
.grid>div,article{background:#1a2a33;padding:16px;border-radius:8px}article{margin:12px 0}
figure{margin:0}img{width:100%;display:block;margin-bottom:6px}figcaption{font-size:13px}
.ok{color:#73e9c8}.bad{color:#ffab81}.bars{height:130px;display:flex;align-items:flex-end;gap:1px;border-bottom:1px solid #75848c}
i{background:#72debf;flex:1;min-height:1px}i:hover{background:white}footer{margin:24px 0;color:#adc3cf}p{overflow-wrap:anywhere}
@media(max-width:700px){.grid{grid-template-columns:repeat(2,1fr)}.trio{grid-template-columns:1fr}}
</style><header>MOTION STUDIO　 /　映像レビュー</header><h1>${esc(work)}</h1>
${errors.map(e=>'<p class="bad">'+esc(e)+'</p>').join('')}
<div class="grid">${metric('最大変化の時刻',s.peakAt.toFixed(2)+' 秒')}${metric('最大変化面積',pct(s.peakMotion))}${metric('最長の静止区間',s.longest.toFixed(2)+' 秒')}${metric('最大色群の平均占有率',pct(s.dominant))}</div>
<h2>01　見せ場の検証</h2>${!cases.length?'<p>領域検査・破壊テストの結果なし</p>':''}
${cases.map(c=>`<article><b class="${c.reason?'bad':'ok'}">${esc(c.id)}　${esc(c.reason||'通常版は合格、破壊版は不合格')}</b>
<p>範囲 [${c.rect.join(', ')}]　変化 ${pct(c.minChange)} 以上 ${c.color?'・ '+c.color+' の増加 '+pct(c.minGain)+' 以上':''}</p>
<p>この区間の全画面の最大変化面積　${c.localPeak===null?'標本なし':pct(c.localPeak)}　／　全編の最大値　${pct(s.peakMotion)}</p>
<div class="trio">${c.images.map((src,i)=>`<figure><img src="${src}"><figcaption>${[c.before.toFixed(3)+'秒　変化前',c.after.toFixed(3)+'秒　'+stat(c.normal,c),c.disable+' 停止　'+stat(c.mutant,c)][i]}</figcaption></figure>`).join('')}</div></article>`).join('')}
<h2>02　緩急と構図</h2>${s.flags.map(f=>'<p class="bad">'+f+'</p>').join('')}
<div class="bars">${samples.map(p=>`<i title="${p.t.toFixed(2)}秒　${pct(p.motion)}" style="height:${100*p.motion/(s.peakMotion||1)}%"></i>`).join('')}</div>
<div style="display:flex;justify-content:space-between">${Array.from({length:6},(_,i)=>'<small>'+(samples.at(-1).t*i/5).toFixed(1)+'s</small>').join('')}</div>
<p><small>左から右へ時間が進みます。棒は隣り合う標本間の変化面積を最大値に合わせて表示。画面下の座標は変化した画素の重心（左上が原点）。</small></p>
<div class="grid">${samples.filter(p=>p.image).map(p=>`<figure><img src="${p.image}"><figcaption>${p.t.toFixed(2)} 秒　${p.center?'位置 '+p.center.map(pct).join(' / '):'—'}</figcaption></figure>`).join('')}</div>
<h2>03　目視での評価</h2><p>構図　主役と文字が重ならず、縮小しても読み取れるか。<br>視線　動きの中心が、次に見せたい対象につながっているか。<br>緩急　静止と動きの山が、注文書の見せ場を支えているか。<br>独自性　主役を別の物に置き換えると成立しなくなる演出はどこか。</p>
<footer>全${samples.length}標本 ・ 幅160pxで測定 ・ 平均明暗差 ${s.contrast.toFixed(3)}（輝度の標準偏差）<br>静止の目安は変化面積0.1%未満。色群はRGB各16段階。これらの目安は合否に含めません。</footer></html>`;
}
