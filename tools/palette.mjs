// 配色の偏りを防ぐ。AIが新規作成の「配色を決める」段階で使う。作品の描画中には使わない。
// 使い方（テンプレートの直下で）：
//   node tools/palette.mjs recent                    … 直近3作品の背景の明るさと主色の系統、重ならない配色見本
//   node tools/palette.mjs check <背景色> <主色>      … 予定の配色が直近3作品と重なるか
//   node tools/palette.mjs sheet <作品フォルダ名>     … 作品/review/color_check.html に見比べ用の見本を作る
//   node tools/palette.mjs build                     … styles/palette_samples.html を作り直す（palettes.json を変えたとき）
// 判定の本体は palette_core.mjs（静止画テンプレートと共通）。ここは作品の scene.json とカタログの検査をつなぐだけ
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './scene.mjs';
import { readCatalogFile } from './catalog.mjs';
import { checkSchema } from './schema.mjs';
import { checkPalettes, recentWorks as recentIn, writeSamples, runPalette } from './palette_core.mjs';
export { tones, hues, hsl, toneOf, hueOf, chroma, MUTED_CHROMA, contrast, classifyColors, overlaps, rankPalettes, renderSheet } from './palette_core.mjs';

export function readPalettes(dir = join(root,'styles')) { return readCatalogFile('palettes.json',dir).palettes; }
export function validatePalettes(dir = join(root,'styles')) {
  const schema=readCatalogFile('catalog.schema.json',dir), data=readCatalogFile('palettes.json',dir);
  const errors=checkSchema(data,{$ref:'#/$defs/palettes'},'palettes.json',schema);
  if (errors.length) throw new Error(errors.join('\n'));
  return checkPalettes(data);
}
export function recentWorks(dir = root, count = 3) { return recentIn(dir,{spec:'scene.json',count}); }
export function buildSamples(dir = join(root,'styles')) {
  validatePalettes(dir);
  return writeSamples(dir,readPalettes(dir));
}
export function run(args, dir = root) {
  return runPalette(args,{dir,palettes:()=>readPalettes(),recent:recentWorks,build:()=>buildSamples()});
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(run(process.argv.slice(2))); }
  catch(e) { console.error('エラー：'+e.message); process.exitCode=1; }
}
