import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './scene.mjs';
import { checkSchema } from './schema.mjs';
import { createRequire } from 'node:module';
// 曲のスタイルの一覧（正本 kits/sound_kit.js の SoundKit.styles）
export function soundStyles() { createRequire(import.meta.url)('../kits/sound_kit.js'); return globalThis.SoundKit.styles; }
export const categoryIds = ['shape-typography','illustration-texture','light-worldview'];
export function readCatalogFile(file, dir = join(root,'styles')) {
  try { return JSON.parse(readFileSync(join(dir,file),'utf8')); }
  catch { throw new Error(`${file}：ファイルがないかJSONの書き方が正しくありません`); }
}
export function validateCatalog(dir = join(root,'styles')) {
  const schema=readCatalogFile('catalog.schema.json',dir), errors=[];
  const index=readCatalogFile('index.json',dir), motions=readCatalogFile('motions.json',dir);
  const categories=categoryIds.map(id=>readCatalogFile(`${id}.json`,dir));
  for(const [name,value,kind] of [['index.json',index,'index'],['motions.json',motions,'motions'],...categories.map((v,i)=>[`${categoryIds[i]}.json`,v,'category'])]) {
    checkSchema(value,{$ref:`#/$defs/${kind}`},name,schema,errors);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  const styles=categories.flatMap(c=>c.styles);
  function unique(list,path) {
    const seen=new Set(); for(const item of list) {if(seen.has(item.id)) errors.push(`${path}.${item.id}：idが重複しています`); seen.add(item.id);}
  }
  unique(styles,'styles'); unique(index.styles,'index.styles'); unique(index.categories,'index.categories'); unique(motions.motions,'motions');
  const motionIds=new Set(motions.motions.map(m=>m.id));
  styles.forEach(s=>s.suggested_motions.forEach(id=>{if(!motionIds.has(id)) errors.push(`${s.id}.suggested_motions：動き「${id}」がmotions.jsonにありません`);}));
  const musicIds=new Set(Object.keys(soundStyles()));
  styles.forEach(s=>s.suggested_music.forEach(id=>{if(!musicIds.has(id)) errors.push(`${s.id}.suggested_music：曲のスタイル「${id}」がsound_kit.jsにありません`);}));
  for(const [i,category] of categories.entries()) {
    const expected=categoryIds[i];
    if(category.category!==expected) errors.push(`${expected}.json.category：${expected}にしてください`);
    const info=index.categories.find(c=>c.id===expected);
    if(!info || info.file!==`${expected}.json`) errors.push(`index.categories.${expected}：カテゴリとファイル名が一致していません`);
  }
  for(const s of styles) {
    const info=index.styles.find(v=>v.id===s.id);
    if(!info || info.name!==s.name || info.summary!==s.summary) errors.push(`index.styles.${s.id}：カテゴリの名前・説明と一致させてください`);
  }
  // 編集時にカタログを読ませないため、sceneの選択idはschema内に保持する。
  const sceneSchema=JSON.parse(readFileSync(join(root,'scene.schema.json'),'utf8'));
  const same=(a,b)=>[...a].sort().join('|')===[...b].sort().join('|');
  const design=sceneSchema.properties.design?.properties || {};
  const styleIds=styles.map(s=>s.id), motionIds2=motions.motions.map(m=>m.id);
  const single=design.style?.oneOf?.find(r=>r.type==='string')?.enum || [];
  if(!same([...styleIds,'custom'],single)) errors.push('scene.schema.json.design.style：カタログのid一覧と自由指定用customを登録してください');
  if(!same(styleIds,sceneSchema.$defs?.styleId?.enum || [])) errors.push('scene.schema.json.$defs.styleId：掛け合わせ用にカタログのid一覧（customなし）を登録してください');
  if(!same([...motionIds2,'custom'],design.motion?.enum || [])) errors.push('scene.schema.json.design.motion：カタログのid一覧と自由指定用customを登録してください');
  if(errors.length) throw new Error(errors.join('\n'));
  return {styles:styles.length,motions:motions.motions.length,categories:categories.length};
}
