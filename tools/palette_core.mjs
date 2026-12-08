// 配色の偏りを防ぐ判定の本体（動画・静止画の両テンプレートで共通）。
// 共有部品：元は creative-templates/shared/tools/palette_core.mjs。テンプレート側の写しを直接直さない（sync_shared.mjs で配る）。
// テンプレートごとの違い（作品の設定ファイル名・色の読み方・カタログの検査）は tools/palette.mjs が受け持つ。
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const tones = [
  {id:'dark',name:'暗い背景'},
  {id:'mid',name:'色の背景'},
  {id:'light',name:'明るい背景'}
];
export const hues = [
  {id:'red',name:'赤',from:345,to:15},
  {id:'orange',name:'橙',from:15,to:45},
  {id:'yellow',name:'黄',from:45,to:70},
  {id:'green',name:'緑',from:70,to:170},
  {id:'cyan',name:'青緑',from:170,to:200},
  {id:'blue',name:'青',from:200,to:250},
  {id:'purple',name:'紫',from:250,to:290},
  {id:'pink',name:'桃',from:290,to:345}
];
const NEUTRAL = {id:'neutral',name:'無彩色'};
const toneName = id => tones.find(t=>t.id===id)?.name ?? id;
const families = [...hues,NEUTRAL]; // 見本の系統（無彩色＝白黒灰も1系統として持つ）
const hueName = id => families.find(h=>h.id===id)?.name ?? id;
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function hsl(hex) {
  let h = hex.replace('#','');
  if (h.length===3) h = [...h].map(c=>c+c).join('');
  const [r,g,b] = [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255);
  const max=Math.max(r,g,b), min=Math.min(r,g,b), l=(max+min)/2, d=max-min;
  if (!d) return {h:0,s:0,l};
  const s = d/(1-Math.abs(2*l-1));
  const deg = max===r ? 60*(((g-b)/d)%6) : max===g ? 60*((b-r)/d+2) : 60*((r-g)/d+4);
  return {h:(deg+360)%360,s,l};
}
// 背景の明るさ：暗い（L<0.3）・色の背景（中間）・明るい（L≥0.75）
export function toneOf(hex) { const {l}=hsl(hex); return l<0.3 ? 'dark' : l>=0.75 ? 'light' : 'mid'; }
const chromatic = hex => { const {s,l}=hsl(hex); return s>=0.15 && l>0.08 && l<0.95; };
export function hueOf(hex) {
  if (!chromatic(hex)) return 'neutral';
  const {h}=hsl(hex);
  return hues.find(x=>x.from>x.to ? (h>=x.from || h<x.to) : (h>=x.from && h<x.to)).id;
}
function luminance(hex) {
  let h = hex.replace('#',''); if (h.length===3) h=[...h].map(c=>c+c).join('');
  const [r,g,b]=[0,2,4].map(i=>{const c=parseInt(h.slice(i,i+2),16)/255; return c<=0.03928 ? c/12.92 : ((c+0.055)/1.055)**2.4;});
  return 0.2126*r+0.7152*g+0.0722*b;
}
// 色の鮮やかさ（OKLCHの彩度C）。HSLの彩度は淡い色でも高く出るため、くすみの判定にはこちらを使う
export function chroma(hex) {
  let h = hex.replace('#',''); if (h.length===3) h=[...h].map(c=>c+c).join('');
  const [r,g,b]=[0,2,4].map(i=>{const c=parseInt(h.slice(i,i+2),16)/255; return c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4;});
  const [l,m,s]=[[0.4122214708,0.5363325363,0.0514459929],[0.2119034982,0.6806995451,0.1073969566],[0.0883024619,0.2817188376,0.6299787005]].map(([x,y,z])=>Math.cbrt(x*r+y*g+z*b));
  const A=1.9779984951*l-2.4285922050*m+0.4505937099*s, B=0.0259040371*l+0.7827717662*m-0.8086757660*s;
  return Math.hypot(A,B);
}
export const MUTED_CHROMA = 0.1; // くすみ見本の印象を決める色はこれ以下
// 印象を決める色：色の背景なら背景色、それ以外は主色
const keyColor = p => p.tone==='mid' ? p.colors.background : p.colors.main;
const keyRole = p => p.tone==='mid' ? 'background' : 'main';
export function contrast(a,b) { const [x,y]=[luminance(a),luminance(b)].sort((p,q)=>q-p); return (x+0.05)/(y+0.05); }

// 作品の colors から系統を出す。colors.mainがあればその系統（見本と同じ判定）。
// ない作品は、背景・文字色（ignore に挙げた名前）以外の有彩色で最も多い系統から推定する（同数なら鮮やかさの合計が大きい方）
export function classifyColors(colors, ignore = ['foreground']) {
  const {background, ...others} = colors;
  const rest = Object.fromEntries(Object.entries(others).filter(([k,v])=>!ignore.includes(k) && HEX.test(v)));
  if (rest.main) return {tone: toneOf(background), hue: hueOf(rest.main)};
  const score = {};
  for (const c of Object.values(rest)) {
    if (!chromatic(c)) continue;
    const id = hueOf(c); score[id] ??= {n:0,s:0}; score[id].n++; score[id].s += hsl(c).s;
  }
  const best = Object.entries(score).sort((a,b)=>b[1].n-a[1].n || b[1].s-a[1].s)[0];
  return {tone: toneOf(background), hue: best ? best[0] : hueOf(background)};
}

// palettes.json の中身の検査（形の検査はテンプレート側のスキーマに任せてよい。ここでは最低限の形と、宣言と実際の色の一致を見る）
export function checkPalettes(data) {
  const errors=[];
  if (!Array.isArray(data?.palettes)) throw new Error('palettes.json：palettes の一覧がありません');
  for (const [i,p] of data.palettes.entries()) {
    for (const k of ['id','name','summary','tone','hue']) if (typeof p[k]!=='string' || !p[k]) errors.push(`palettes[${i}].${k}：文字で書いてください`);
    for (const k of ['background','foreground','main','sub','point']) if (!HEX.test(p.colors?.[k] ?? '')) errors.push(`palettes[${i}].colors.${k}：配色例は#112233のような6桁のHEXにしてください`);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  const seen=new Set(), cells=new Set();
  for (const p of data.palettes) {
    const path=`palettes.${p.id}`, c=p.colors;
    if (seen.has(p.id)) errors.push(`${path}：idが重複しています`); seen.add(p.id);
    if (toneOf(c.background)!==p.tone) errors.push(`${path}.tone：背景色${c.background}は「${toneName(toneOf(c.background))}」です。toneを直すか背景色を変えてください`);
    if (hueOf(c.main)!==p.hue) errors.push(`${path}.hue：主色${c.main}は「${hueName(hueOf(c.main))}」の系統です。hueを直すか主色を変えてください`);
    if (contrast(c.foreground,c.background)<4.5) errors.push(`${path}.colors.foreground：背景との明暗差が足りません（${contrast(c.foreground,c.background).toFixed(1)}。4.5以上）`);
    if (contrast(c.main,c.background)<1.3) errors.push(`${path}.colors.main：背景と見分けにくい色です（明暗差${contrast(c.main,c.background).toFixed(2)}。1.3以上）`);
    // 組み合わせごとに基本の見本が1つ。くすみ見本（muted）は基本の見本がある組み合わせに1つまで足せる
    const cell=`${p.tone}-${p.hue}${p.muted?'-muted':''}`, label=`「${toneName(p.tone)}×${hueName(p.hue)}」${p.muted?'のくすみ見本':''}`;
    if (cells.has(cell)) errors.push(`${path}：${label}が重複しています`); cells.add(cell);
    if (p.muted && p.hue==='neutral') errors.push(`${path}.muted：無彩色にはくすみ見本を作れません`);
    if (p.muted && chroma(keyColor(p))>MUTED_CHROMA) errors.push(`${path}.colors.${keyRole(p)}：くすみ見本にしては鮮やかすぎます（彩度${chroma(keyColor(p)).toFixed(3)}。${MUTED_CHROMA}以下）`);
  }
  for (const p of data.palettes.filter(p=>p.muted)) {
    const base=data.palettes.find(q=>!q.muted && q.tone===p.tone && q.hue===p.hue);
    if (base && chroma(keyColor(p))>=chroma(keyColor(base))) errors.push(`palettes.${p.id}.colors.${keyRole(p)}：基本の見本（${base.id}）より鮮やかさを落としてください`);
  }
  for (const t of tones) for (const h of families) if (!cells.has(`${t.id}-${h.id}`)) errors.push(`palettes：「${t.name}×${h.name}」の見本がありません`);
  if (errors.length) throw new Error(errors.join('\n'));
  return {palettes:data.palettes.length};
}

// 作品を作成日の新しい順に選ぶ（同じ日は作品の設定ファイルの更新が新しい順）。
// 作成日・状態は作品の README.md の項目の表（| 作成日 | … |・| 状態 | … |）から読む。書かれていなければ、
// 直下READMEの作品一覧の表（旧方式。| `作品/` | 内容 | 状態 | 作成日 |）から補う（作品名で照合するので、complete/ へ移した後も拾う）。
// 注文書確認中（いま作っている作品）と、設定ファイルのない旧形式の作品は比べない。
// spec：作品の設定ファイル名（scene.json・design.json）。colorsOf：設定から {background, main?, …} を返す。比べられない作品は null
const workField = (text, key) => ((text.replace(/<!--[\s\S]*?-->/g, '').match(new RegExp(`^\\|\\s*${key}\\s*\\|\\s*([^|]*?)\\s*\\|`, 'm')) || [])[1] || '').trim();
export function recentWorks(dir, {spec, colorsOf = s => s.colors, ignore, count = 3}) {
  if (!existsSync(dir)) return [];
  const readme = join(dir,'README.md'), table = new Map();
  if (existsSync(readme)) for (const line of readFileSync(readme,'utf8').split('\n')) {
    const m = line.match(/^\|\s*`((?:complete\/)?[a-z0-9_]+)\/`\s*\|.*\|\s*([^|]*?)\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*$/);
    if (m) table.set(m[1].split('/').pop(), {status:m[2], date:m[3]});
  }
  const dirs = (sub) => existsSync(join(dir,sub)) ? readdirSync(join(dir,sub),{withFileTypes:true}).filter(d=>d.isDirectory() && !/^[._]/.test(d.name)).map(d=>sub ? `${sub}/${d.name}` : d.name) : [];
  const rows = [...dirs(''), ...dirs('complete')].filter(name=>name!=='complete' && existsSync(join(dir,name,spec))).map(name=>{
    const own = existsSync(join(dir,name,'README.md')) ? readFileSync(join(dir,name,'README.md'),'utf8') : '', old = table.get(name.split('/').pop()) || {};
    const date = (workField(own,'作成日').match(/\d{4}-\d{2}-\d{2}/) || [old.date])[0];
    return {name, status: workField(own,'状態') || old.status || '', date};
  }).filter(w=>w.date && w.status!=='注文書確認中');
  const time = w => statSync(join(dir,w.name,spec)).mtimeMs;
  return rows.sort((a,b)=>b.date.localeCompare(a.date) || time(b)-time(a))
    .map(w=>({...w,colors:colorsOf(JSON.parse(readFileSync(join(dir,w.name,spec),'utf8')))}))
    .filter(w=>w.colors && HEX.test(w.colors.background ?? ''))
    .slice(0,count).map(w=>({...w,...classifyColors(w.colors,ignore)}));
}
// 重なり：直近と同じ「背景の明るさ×主色の系統」、または直近で2回以上続いている明るさ・系統（理由の一覧を返す。空なら重ならない）
// 候補は、直近で使っていない明るさ・系統を多く含むものから並べる
export function overlaps(item, recent) {
  const reasons = [], count = key => recent.filter(w=>w[key]===item[key]).length;
  const same = recent.filter(w=>w.tone===item.tone && w.hue===item.hue).map(w=>w.name);
  if (same.length) reasons.push(`${same.join('・')}と同じ組み合わせ`);
  if (count('tone')>=2) reasons.push(`「${toneName(item.tone)}」が直近${count('tone')}作品で続いている`);
  if (item.hue!=='neutral' && count('hue')>=2) reasons.push(`「${hueName(item.hue)}」が直近${count('hue')}作品で続いている`);
  return reasons;
}
export function rankPalettes(palettes, recent) {
  const usedTone=new Set(recent.map(w=>w.tone)), usedHue=new Set(recent.map(w=>w.hue));
  const score = p => overlaps(p,recent).length ? -1 : (!usedTone.has(p.tone))+(!usedHue.has(p.hue));
  // 同点なら系統→明るさの順に交互に並べ、同じ明るさばかりが上に来ないようにする
  const order = p => (families.findIndex(h=>h.id===p.hue)*tones.length + tones.findIndex(t=>t.id===p.tone))*2 + (p.muted?1:0);
  return palettes.map(p=>({...p,score:score(p)})).sort((a,b)=>b.score-a.score || order(a)-order(b));
}

const roles = {background:'背景',foreground:'文字',text:'文字',main:'主色',sub:'副色',point:'差し色',accent:'差し色'};
const esc = s => String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function card(p, note = '') {
  const c=p.colors;
  const chips=Object.entries(c).map(([k,v])=>`<li><i style="background:${v}"></i><b>${roles[k] ?? esc(k)}</b><code>${v}</code></li>`).join('');
  return `<article class="card${p.score===-1?' same':''}">
<div class="preview" style="background:${c.background};color:${c.foreground}">
<span class="shape main" style="background:${c.main}"></span><span class="shape sub" style="background:${c.sub}"></span><span class="shape point" style="background:${c.point}"></span>
<strong>見出しの文字</strong><small>${esc(p.name)}</small>
</div>
<div class="info"><h3>${esc(p.name)} <span>${esc(p.id)}</span>${p.muted?' <span class="tag">くすみ</span>':''}</h3><p>${esc(p.summary)}</p>${note}<ul>${chips}</ul></div>
</article>`;
}
// 決まった入力から決まったHTMLを作る（日時や乱数を入れない）
export function renderSheet(palettes, recent = [], title = '配色見本') {
  let body;
  if (recent.length) {
    const works=recent.map(w=>`<li><span class="strip">${Object.values(w.colors).filter(v=>HEX.test(v)).map(v=>`<i style="background:${v}"></i>`).join('')}</span><b>${esc(w.name)}</b>（${w.date}）${toneName(w.tone)}×${hueName(w.hue)}</li>`).join('');
    const ranked=rankPalettes(palettes,recent);
    const fresh=ranked.filter(p=>p.score>=0), same=ranked.filter(p=>p.score<0);
    body=`<section><h2>直近の作品</h2><ul class="recent">${works}</ul></section>
<section><h2>おすすめ（直近と重ならない順）</h2><div class="grid">${fresh.map(p=>card(p,p.score===2?'<em>明るさも系統も新しい</em>':'')).join('\n')}</div></section>
<section><h2>直近と同じ系統</h2><div class="grid">${same.map(p=>card(p,`<em>${esc(overlaps(p,recent).join('／'))}</em>`)).join('\n')}</div></section>`;
  } else {
    body=tones.map(t=>`<section><h2>${t.name}</h2><div class="grid">${rankPalettes(palettes.filter(p=>p.tone===t.id),[]).map(p=>card(p)).join('\n')}</div></section>`).join('\n');
  }
  return `<!doctype html>
<!-- tools/palette.mjs で自動生成。直接編集しない。元のデータは styles/palettes.json -->
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--bg:#f4f4f2;--fg:#1d1d1f;--muted:#666;--card:#fff;--line:#ddd}
@media (prefers-color-scheme:dark){:root{--bg:#18181a;--fg:#ececec;--muted:#a0a0a0;--card:#232326;--line:#3a3a3e}}
*{box-sizing:border-box}body{margin:0;padding:24px 16px 48px;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif}
main{max-width:1280px;margin:0 auto}h1{font-size:24px;margin:0 0 4px}.lead{color:var(--muted);margin:0 0 24px}
h2{font-size:18px;margin:32px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}.card.same{border:2px dashed var(--muted)}.card.same .info{color:var(--muted)}
.preview{position:relative;aspect-ratio:16/9;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:12px 14px}
.preview strong{position:relative;font-size:22px;line-height:1.2}.preview small{position:relative}
.shape{position:absolute}.main{width:46%;aspect-ratio:1;border-radius:50%;right:-6%;top:-14%}.sub{width:30%;height:22%;right:30%;top:16%}.point{width:7%;aspect-ratio:1;border-radius:50%;right:12%;bottom:18%}
.info{padding:10px 14px 14px}.info h3{margin:0;font-size:16px}.info h3 span{font-weight:400;color:var(--muted);font-size:12px}.info h3 .tag{border:1px solid var(--line);border-radius:4px;padding:0 5px}.info p{margin:2px 0 6px;color:var(--muted);font-size:13px}
.info em{display:inline-block;font-style:normal;font-size:12px;border:1px solid var(--line);border-radius:99px;padding:0 8px;margin-bottom:6px}
.info ul{list-style:none;margin:0;padding:0;font-size:12px}.info li{display:flex;align-items:center;gap:6px}.info li b{font-weight:500;width:52px}
i{display:inline-block;width:14px;height:14px;border-radius:3px;border:1px solid rgba(128,128,128,.4)}
.recent{list-style:none;padding:0;margin:0}.recent li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0}.strip{display:inline-flex}.strip i{width:20px;height:20px;border-radius:0}
</style></head><body><main>
<h1>${esc(title)}</h1>
<p class="lead">背景の明るさ3種 × 主色の系統9種（無彩色を含む）。一部の組み合わせには、落ち着いた「くすみ」版もあります。気になる名前をAIに伝えると、その配色で作ります。</p>
${body}
</main></body></html>
`;
}

// 見本帳 styles/palette_samples.html を作り直す（中身が同じなら書かない）
export function writeSamples(styles, palettes) {
  const html=renderSheet(palettes), file=join(styles,'palette_samples.html');
  if (!existsSync(file) || readFileSync(file,'utf8')!==html) writeFileSync(file,html);
  return file;
}

// 道具の受け付け（recent・check・sheet・build）。t は各テンプレートの tools/palette.mjs が渡す：
//   {dir（作品一覧のある直下）, palettes()（見本の一覧）, recent(dir)（直近の作品）, build()（見本帳を作り直す）}
const line = w => `- ${w.name}（${w.date}）：${toneName(w.tone)}×${hueName(w.hue)}`;
const brief = p => `- ${p.id}「${p.name}」${p.muted?'（くすみ）':''}${toneName(p.tone)}×${hueName(p.hue)}：${p.summary}`;
export function runPalette(args, t) {
  const [command, ...rest] = args, dir = t.dir;
  const recent = t.recent(dir);
  if (command==='recent') {
    if (!recent.length) return '比べる作品がありません（作品一覧に作成日つきの作品がまだありません）';
    const ranked=rankPalettes(t.palettes(),recent).filter(p=>p.score>=0);
    return [`直近${recent.length}作品：`,...recent.map(line),'','重ならない配色見本（直近と離れている順。styles/palettes.json）：',...ranked.slice(0,8).map(brief)].join('\n');
  }
  if (command==='check') {
    const [background, main] = rest;
    if (!HEX.test(background??'') || !HEX.test(main??'')) throw new Error('背景色と主色を #112233 の形で2つ指定してください');
    const item={tone:toneOf(background),hue:hueOf(main)}, hit=overlaps(item,recent);
    const head=`予定の配色：${toneName(item.tone)}×${hueName(item.hue)}`;
    if (!hit.length) return `${head}\n直近${recent.length}作品と重なりません`;
    const ranked=rankPalettes(t.palettes(),recent).filter(p=>p.score>=0);
    return [head,`直近と重なります：${hit.join('／')}`,'','代わりの候補：',...ranked.slice(0,5).map(brief)].join('\n');
  }
  if (command==='sheet') {
    const [name]=rest;
    // complete/ へ移した作品は complete/<名前>（保管は complete/archives/<名前>）で渡す。ほかの道具と同じ書き方
    if (!/^(complete\/(archives\/)?)?[a-z0-9_]+$/.test(name??'') || !existsSync(join(dir,name))) throw new Error('作品フォルダ名（英小文字のスネークケース。complete/ へ移した作品は complete/<名前>）を指定してください');
    mkdirSync(join(dir,name,'review'),{recursive:true});
    const file=join(dir,name,'review','color_check.html');
    writeFileSync(file,renderSheet(t.palettes(),recent.filter(w=>w.name!==name),`${name} の配色候補`));
    return `作りました：${name}/review/color_check.html`;
  }
  if (command==='build') return `作り直しました：${t.build()}`;
  throw new Error('recent・check・sheet・build のいずれかを指定してください');
}
