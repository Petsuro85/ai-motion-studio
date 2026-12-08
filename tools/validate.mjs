import { readdirSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { root, prepareScene } from './scene.mjs';
import { writeTextPaths } from './text_paths.mjs';
try {
  const names = process.argv.slice(2);
  if (!names.length || names.includes('--catalog')) {
    const { validateCatalog } = await import('./catalog.mjs');
    const counts = validateCatalog();
    const { validatePalettes } = await import('./palette.mjs');
    const palettes = validatePalettes();
    console.log(`カタログ確認済み：${counts.categories}カテゴリ・${counts.styles}スタイル・${counts.motions}種の動き・配色見本${palettes.palettes}種`);
    if (names.includes('--catalog')) process.exit(0);
  }
  const worksIn = base => existsSync(base) ? readdirSync(base, {withFileTypes:true}).filter(d => d.isDirectory() && existsSync(join(base,d.name,'scene.json'))).map(d => join(base,d.name)) : [];
  const dirs = names.length ? names.map(n => resolve(root, n)) : [...worksIn(root), ...worksIn(join(root,'complete'))];   // 完成作品は complete/ の中
  if (!dirs.length) throw new Error('scene.jsonのある作品が見つかりません');
  let failed = false;
  for (const dir of dirs) {
    try {
      if (!existsSync(join(dir,'scene.json'))) throw new Error('scene.jsonが見つかりません');
      const data = prepareScene(dir, { textPaths: false });
      const made = data?.textPaths?.length ? await writeTextPaths(dir, data) : false;
      console.log(`確認済み：${relative(root,dir)}（HTMLへの反映も完了${made ? '。文字のパスも作り直した' : ''}）`);
    } catch (e) { failed = true; console.error(`エラー：${relative(root,dir)}\n${e.message}`); }
  }
  if (failed) process.exitCode = 1;
} catch(e) { console.error(`エラー：${e.message}`); process.exitCode = 1; }
