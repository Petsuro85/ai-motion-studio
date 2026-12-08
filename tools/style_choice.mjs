// AIが会話の「おまかせ」を処理する。作品の描画中には使わない。
import { randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { categoryIds, readCatalogFile, soundStyles } from './catalog.mjs';
export function pick(list, draw = randomInt) {
  if (!list.length) throw new Error('おまかせ：選べる候補がありません');
  return list[draw(list.length)];
}
export function choose(stage, category, style, draw = randomInt) {
  if (stage === 'music') {   // 曲のスタイルと型。スタイルを渡すと、その見た目に合う曲（suggested_music）から均等に。渡さなければ全12種から
    const all=soundStyles();
    let ids=Object.keys(all);
    if (category!==undefined || style!==undefined) {
      if(!categoryIds.includes(category)) throw new Error('カテゴリ：3つのカテゴリidから選んでください');
      const chosenStyle=readCatalogFile(`${category}.json`).styles.find(s=>s.id===style);
      if(!chosenStyle) throw new Error('スタイル：選んだカテゴリ内のidを指定してください');
      ids=chosenStyle.suggested_music;
    }
    const id=pick(ids,draw);
    if(!all[id]) throw new Error(`曲のスタイル「${id}」がsound_kit.jsにありません。検証して修正してください`);
    // 曲の型：基本の曲と型a〜cの4通りから均等に（null＝基本の曲。scene.json には type を書かない）
    const types=[null,...Object.keys(all[id].types||{})], type=types[draw(types.length)%types.length];
    return {stage,...(style?{category,style}:{}),music:id,name:all[id].name,summary:all[id].summary,type,typeName:type?all[id].types[type].name:'基本の曲'};
  }
  if (stage === 'category') {
    const index=readCatalogFile('index.json');
    const chosen=pick(index.categories,draw);
    return {stage,category:chosen.id,name:chosen.name,summary:chosen.summary};
  }
  if(!categoryIds.includes(category)) throw new Error('カテゴリ：3つのカテゴリidから選んでください');
  const catalog=readCatalogFile(`${category}.json`);
  if(stage==='style') {
    const chosen=pick(catalog.styles,draw);
    return {stage,category,style:chosen.id,name:chosen.name,summary:chosen.summary};
  }
  if(stage==='motion') {
    const chosenStyle=catalog.styles.find(s=>s.id===style);
    if(!chosenStyle) throw new Error('スタイル：選んだカテゴリ内のidを指定してください');
    const motions=readCatalogFile('motions.json').motions;
    const options=chosenStyle.suggested_motions.map(id=>motions.find(m=>m.id===id));
    if(options.some(m=>!m)) throw new Error('動き：カタログの参照先がありません。検証して修正してください');
    const chosen=pick(options,draw);
    return {stage,category,style,motion:chosen.id,name:chosen.name,summary:chosen.summary};
  }
  throw new Error('おまかせ：category・style・motion・musicのいずれかを指定してください');
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(choose(...process.argv.slice(2)),null,2)); }
  catch(e) {console.error('エラー：'+e.message); process.exitCode=1;}
}
