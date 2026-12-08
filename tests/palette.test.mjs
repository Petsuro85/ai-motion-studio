import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root } from '../tools/scene.mjs';
import { validatePalettes, readPalettes, toneOf, hueOf, chroma, classifyColors, recentWorks, overlaps, rankPalettes, renderSheet, run } from '../tools/palette.mjs';

function temporary(fn) {
  const dir=fs.mkdtempSync(join(tmpdir(),'motion_palette_'));
  try {return fn(dir);} finally {fs.rmSync(dir,{recursive:true,force:true});}
}
test('配色見本は3明るさ×9系統（無彩色を含む）を1つずつ持ち、宣言と実際の色・明暗差が一致する',()=>{
  assert.deepEqual(validatePalettes(),{palettes:39});
  const palettes=readPalettes();
  assert.equal(palettes.filter(p=>!p.muted).length,27);
  assert.equal(palettes.filter(p=>p.muted).length,12);
});
test('くすみ見本は基本の見本より鮮やかさが低く、偏りの元になった明るい背景×赤・橙には作らない',()=>{
  const palettes=readPalettes(), key=p=>p.tone==='mid'?p.colors.background:p.colors.main;
  for(const p of palettes.filter(p=>p.muted)) {
    const base=palettes.find(q=>!q.muted&&q.tone===p.tone&&q.hue===p.hue);
    assert.ok(chroma(key(p))<chroma(key(base)),p.id);
  }
  assert.ok(!palettes.some(p=>p.muted&&p.tone==='light'&&['red','orange'].includes(p.hue)));
  assert.ok(chroma('#F4ECDA')<0.1 && chroma('#FF7A1A')>0.1);
});
test('配色見本のHTMLはpalettes.jsonから作り直した内容と一致する',()=>{
  assert.equal(fs.readFileSync(join(root,'styles','palette_samples.html'),'utf8'),renderSheet(readPalettes()));
});
test('系統の誤り・明暗差不足・見本の欠けを日本語で検出',()=>temporary(dir=>{
  fs.cpSync(join(root,'styles'),dir,{recursive:true});
  const file=join(dir,'palettes.json'), initial=fs.readFileSync(file,'utf8');
  for(const [change,pattern] of [
    [d=>d.palettes[0].tone='light',/tone：背景色/],
    [d=>d.palettes[0].hue='blue',/hue：主色/],
    [d=>d.palettes[0].colors.foreground=d.palettes[0].colors.background.replace('1A','1B'),/明暗差が足りません/],
    [d=>d.palettes[0].colors.main='red',/配色例|6桁/],
    [d=>{d.palettes[1].tone='dark';d.palettes[1].hue='red';d.palettes[1].colors=d.palettes[0].colors;},/重複/],
    [d=>{d.palettes.find(p=>p.id==='dark-red-muted').colors.main='#E23A3A';},/くすみ見本にしては鮮やかすぎます/],
    [d=>{d.palettes.find(p=>p.id==='mid-blue-muted').colors.background='#2F5BD3';},/colors.background：くすみ見本にしては鮮やかすぎます/],
    [d=>{d.palettes.push({...d.palettes.find(p=>p.id==='dark-red-muted'),id:'dark-red-muted2'});},/くすみ見本が重複/],
    [d=>{const p=d.palettes.find(p=>p.id==='dark-neutral');d.palettes.push({...p,id:'dark-neutral-muted',muted:true});},/無彩色にはくすみ見本/]
  ]) {
    const d=JSON.parse(initial);change(d);fs.writeFileSync(file,JSON.stringify(d));
    assert.throws(()=>validatePalettes(dir),pattern);
  }
}));
test('背景の明るさと主色の系統を分ける（クリーム×テラコッタは明るい背景×赤）',()=>{
  assert.equal(toneOf('#F4E9D7'),'light');assert.equal(toneOf('#0b0908'),'dark');assert.equal(toneOf('#F2C94C'),'mid');
  assert.equal(hueOf('#C76F56'),'red');assert.equal(hueOf('#FF7A1A'),'orange');assert.equal(hueOf('#9C8A7B'),'neutral');
  assert.deepEqual(classifyColors({background:'#F4E9D7',foreground:'#1F1F1F',a:'#C76F56',b:'#DCAFA5',c:'#FF8800'}),{tone:'light',hue:'red'});
  assert.deepEqual(classifyColors({background:'#2F5BD3',foreground:'#fff'}),{tone:'mid',hue:'blue'});
  // mainがあれば副色・差し色に引きずられない（白黒＋青の差し色は無彩色）
  assert.deepEqual(classifyColors({background:'#FFFFFF',foreground:'#111111',main:'#1A1A1A',sub:'#CFCFCF',point:'#2962FF'}),{tone:'light',hue:'neutral'});
});
test('見本の配色をそのまま作品に使うと、見本と同じ明るさ・系統に判定され、次に同じ見本を選ぶと重なる',()=>{
  for(const p of readPalettes()) {
    const work={name:'w',...classifyColors(p.colors)};
    assert.deepEqual([work.tone,work.hue],[p.tone,p.hue],p.id);
    assert.ok(overlaps(p,[work]).length,p.id);
  }
});
function works(dir, list) {
  const rows=list.map(([name,status,date,colors])=>{
    fs.mkdirSync(join(dir,name),{recursive:true});fs.writeFileSync(join(dir,name,'scene.json'),JSON.stringify({colors}));
    return `| \`${name}/\` | 説明 | ${status} | ${date} |`;
  });
  fs.writeFileSync(join(dir,'README.md'),['| フォルダ | 内容 | 状態 | 作成日 |','|---|---|---|---|','| <!-- `sample_project/` --> | <!-- x --> | <!-- y --> | <!-- YYYY-MM-DD --> |',...rows,'| `old_work/` | 旧形式 | MP4済み | 2026-10-09 |'].join('\n'));
}
const cream={background:'#F4E9D7',foreground:'#1F1F1F',main:'#FF7A1A'};
test('直近3作品は作成日の新しい順で、作成中・旧形式・日付なしを除く',()=>temporary(dir=>{
  works(dir,[
    ['a_work','MP4済み','2026-10-01',cream],['complete/b_work','MP4済み','2026-10-05',cream],
    ['c_work','HTML確認中','2026-10-03',{background:'#0A1030',foreground:'#fff',main:'#3D6BFF'}],
    ['d_work','MP4済み','2026-10-02',cream],['new_work','注文書確認中','2026-10-08',{background:'#111',foreground:'#fff'}]
  ]);
  fs.writeFileSync(join(dir,'README.md'),fs.readFileSync(join(dir,'README.md'),'utf8')+'\n| `no_date/` | x | — | — |');
  assert.deepEqual(recentWorks(dir).map(w=>[w.name,w.tone,w.hue]),[['complete/b_work','light','orange'],['c_work','dark','blue'],['d_work','light','orange']]);
  assert.deepEqual(recentWorks(join(dir,'none')),[]);
}));
test('作成日・状態は作品の README から読み、なければ直下READMEの作品一覧（旧方式）から補う',()=>temporary(dir=>{
  const put=(name,colors,readme)=>{fs.mkdirSync(join(dir,name),{recursive:true});fs.writeFileSync(join(dir,name,'scene.json'),JSON.stringify({colors}));if(readme!=null)fs.writeFileSync(join(dir,name,'README.md'),readme);};
  const row=(state,date)=>`# x — y\n\n| 項目 | 内容 |\n|---|---|\n| 状態 | ${state} |\n| 作成日 | ${date} |\n`;
  put('complete/new_style',cream,row('MP4済み','2026-11-01'));
  put('drafting',{background:'#111',foreground:'#fff'},row('注文書確認中','2026-11-03'));
  put('blank',cream,row('<!-- 注文書確認中 / MP4済み -->','<!-- YYYY-MM-DD -->'));        // ひな形のまま：日付なしで除く
  put('complete/moved_old',{background:'#0A1030',foreground:'#fff',main:'#3D6BFF'},'# moved_old\n');  // 表は古い場所のまま
  put('_project_template',cream,row('MP4済み','2026-12-31'));
  fs.writeFileSync(join(dir,'README.md'),'| `moved_old/` | 旧方式 | MP4済み | 2026-10-20 |');
  assert.deepEqual(recentWorks(dir).map(w=>[w.name,w.date]),[['complete/new_style','2026-11-01'],['complete/moved_old','2026-10-20']]);
}));
test('同じ組み合わせ・続いている明るさや系統を重なりとし、候補は重ならないものを先に並べる',()=>{
  const recent=[{name:'a',tone:'light',hue:'orange'},{name:'b',tone:'light',hue:'red'},{name:'c',tone:'dark',hue:'blue'}];
  assert.match(overlaps({tone:'dark',hue:'blue'},recent).join(),/cと同じ/);
  assert.match(overlaps({tone:'light',hue:'pink'},recent).join(),/明るい背景」が直近2作品/);
  assert.deepEqual(overlaps({tone:'mid',hue:'green'},recent),[]);
  const ranked=rankPalettes(readPalettes(),recent);
  assert.deepEqual(ranked.filter(p=>p.score===2).map(p=>p.id),['mid-yellow','mid-green','mid-green-muted','mid-cyan','mid-cyan-muted','mid-purple','mid-pink','mid-pink-muted','mid-neutral']);
  assert.ok(ranked.filter(p=>p.score<0).every(p=>overlaps(p,recent).length));
  assert.equal(ranked.length,39);
});
test('check・recent・sheetの結果を日本語で返し、誤った指定を止める',()=>temporary(dir=>{
  works(dir,[['a_work','MP4済み','2026-10-01',cream],['b_work','MP4済み','2026-10-02',cream]]);
  assert.match(run(['check','#F7F7F7','#FF6A13'],dir),/重なります/);
  assert.match(run(['check','#0E1A16','#2BD47D'],dir),/重なりません/);
  assert.match(run(['recent'],dir),/b_work（2026-10-02）：明るい背景×橙/);
  assert.match(run(['recent'],join(dir,'none')),/比べる作品がありません/);
  assert.throws(()=>run(['check','red','#fff'],dir),/#112233/);
  assert.throws(()=>run(['sheet','../x'],dir),/作品フォルダ名/);
  assert.throws(()=>run(['unknown'],dir),/いずれか/);
  fs.mkdirSync(join(dir,'new_work'));
  run(['sheet','new_work'],dir);
  const html=fs.readFileSync(join(dir,'new_work','review','color_check.html'),'utf8');
  assert.match(html,/a_work/);assert.match(html,/直近と同じ系統/);
  assert.doesNotMatch(html,/opacity/); // 見本の色は実際の色のまま見せる
  fs.mkdirSync(join(dir,'complete','done_work'),{recursive:true});   // complete/ へ移した作品も complete/<名前> で渡せる
  run(['sheet','complete/done_work'],dir);
  assert.ok(fs.existsSync(join(dir,'complete','done_work','review','color_check.html')));
  assert.throws(()=>run(['sheet','complete/none'],dir),/作品フォルダ名/);
}));
