// Chrome が必要なテスト（npm test に入っていないもの）を順に動かし、結果をまとめる。
// 1本が失敗しても残りは続け、最後に一覧を出す。1本でも失敗したら終了コード1。
// 使い方：npm run test:browser（単体テストも合わせて流すときは npm run test:all）
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../tools/scene.mjs';
import { findChrome, findFfmpeg } from '../tools/lib.mjs';

const TESTS = ['visual_browser', 'intent_browser', 'music_browser', 'snapshot_around', 'render_equivalence', 'render_3d', 'transitions_browser', 'export_integration', 'export_parallel', 'works_index_browser', 'shape_kit_browser', 'noise_morph_browser', 'text_paths_browser'];

// 先に道具がそろっているかを確かめる（なければ、どのテストも動かない）
let chrome;
try { chrome = findChrome(); } catch (e) { console.error(`✕ ${e.message}`); process.exit(1); }
if (!existsSync(chrome)) { console.error(`✕ Chrome が見つかりません：${chrome}（環境変数 CHROME_PATH の場所を確かめてください）`); process.exit(1); }
const ff = spawnSync(findFfmpeg(), ['-version'], { stdio: 'ignore' });
if (ff.error || ff.status !== 0) {
  console.error('✕ ffmpeg が動きません。motion_graphics_template で npm install をし直すか、環境変数 FFMPEG_PATH に場所を入れてください');
  process.exit(1);
}

const results = [];
for (const name of TESTS) {
  console.log(`\n▶ ${name}`);
  const start = Date.now();
  const r = spawnSync(process.execPath, [join(root, 'tests', `${name}.mjs`)], { cwd: root, stdio: 'inherit', timeout: 600000 });
  const ok = r.status === 0 && !r.error;
  results.push({ name, ok, sec: (Date.now() - start) / 1000, why: r.error ? r.error.message : r.signal ? `止められました（${r.signal}）` : '' });
}

console.log('\n── ブラウザ系テストの結果 ──');
for (const { name, ok, sec, why } of results) console.log(`${ok ? '○' : '✕'} ${name}（${sec.toFixed(1)}秒）${why ? ' ' + why : ''}`);
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `✕ ${failed.length}本が失敗しました：${failed.map((r) => r.name).join('、')}` : `○ ${results.length}本すべて成功しました`);
process.exit(failed.length ? 1 : 0);
