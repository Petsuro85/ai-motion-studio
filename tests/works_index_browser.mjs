// 作品インデックス（tools/works_index.mjs）を小さい検証用の作業場所で作り、ダブルクリックと同じ条件の Chrome で開いて確かめる
// （Chrome・ffmpeg が必要なので npm test とは別に実行。使い方：node tests/works_index_browser.mjs）
// - サムネイル：thumbnail.png・MP4・確認画像から作られ、ページで表示できる。2回目は作り直さず、消えた作品のものは消える
// - 作品がまだないときは始め方を出す。MP4 の場所のコピーと保存先のリンクが、日本語・空白・記号を含む場所でも正しい
// - 検索・絞り込みが効き、作品・MP4・README へのリンク先が実在する。読み込みエラーがない
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, statSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { findChrome, findFfmpeg, ROOT } from '../tools/lib.mjs';
import { buildIndex, OUT_HTML, THUMB_DIR } from '../tools/works_index.mjs';

const base = mkdtempSync(join(tmpdir(), '作品 一覧#100%_'));
const ff = (...a) => execFileSync(findFfmpeg(), ['-y', '-loglevel', 'error', ...a]);
const work = (rel, title, status, extra = {}) => {
  const d = join(base, rel); mkdirSync(join(d, 'export'), { recursive: true });
  writeFileSync(join(d, 'README.md'), `# ${rel.split('/').pop()} — ${title}\n\n${title}の説明。\n\n| 項目 | 内容 |\n|---|---|\n| 状態 | ${status} |\n| 長さ・比率 | ${extra.size || '2秒・16:9'} |\n`);
  writeFileSync(join(d, 'index.html'), '<!doctype html><title>work</title>');
  return d;
};
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  // 配布したまま（データなし）で開く
  copyFileSync(join(ROOT, OUT_HTML), join(base, OUT_HTML));
  const empty = await browser.newPage(), emptyErrors = [];
  empty.on('pageerror', (e) => emptyErrors.push(e.message));
  await empty.goto(pathToFileURL(join(base, OUT_HTML)).href);
  assert.deepEqual(await empty.evaluate(() => ['start', 'empty', 'bar', 'warn'].map((id) => document.getElementById(id).hidden)), [false, true, true, true]);
  assert.deepEqual(emptyErrors, []);
  await empty.close();

  const a = work('complete/red_square', '赤い四角の作品', 'MP4済み');
  ff('-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=2', '-pix_fmt', 'yuv420p', join(a, 'export', '20261001_pop_bounce.mp4'));
  const b = work('complete/blue_logo', '青いロゴ', '**MP4済み**（試験）', { size: '2秒・9:16' });
  ff('-f', 'lavfi', '-i', 'color=c=blue:s=180x320', '-frames:v', '1', join(b, 'thumbnail.png'));
  const c = work('green_draft', '緑の下書き', 'HTML確認中');
  mkdirSync(join(c, 'review', 'frames'), { recursive: true });
  ff('-f', 'lavfi', '-i', 'color=c=green:s=320x180', '-frames:v', '1', join(c, 'review', 'frames', 't_001.00.png'));
  work('complete/no_picture', '絵のない作品', 'HTML確認中');
  writeFileSync(join(base, 'README.md'), '## 作品一覧\n| フォルダ | 内容 | 状態 | 作成日 |\n|---|---|---|---|\n' +
    ['complete/red_square', 'complete/blue_logo', 'green_draft', 'complete/no_picture'].map((p, i) => `| \`${p}/\` | 説明 | — | 2026-10-0${i + 1} |`).join('\n'));

  const first = await buildIndex(base);
  assert.deepEqual(first.warnings, []);
  const thumbs = () => readdirSync(join(base, THUMB_DIR)).sort();
  assert.deepEqual(thumbs(), ['complete__blue_logo.jpg', 'complete__red_square.jpg', 'green_draft.jpg']);
  const mtimes = Object.fromEntries(thumbs().map((f) => [f, statSync(join(base, THUMB_DIR, f)).mtimeMs]));

  // ダブルクリックで開いたときと同じ条件（file:// の読み取りの許可を足さない）
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('requestfailed', (r) => errors.push('読み込めない：' + r.url()));
  await page.goto(pathToFileURL(join(base, OUT_HTML)).href);
  const state = () => page.evaluate(async () => {
    for (const img of document.images) { img.loading = 'eager'; await img.decode().catch(() => {}); }
    return { count: document.querySelectorAll('.card').length, text: document.getElementById('count').textContent,
      images: [...document.images].map((i) => i.naturalWidth > 0), noPicture: [...document.querySelectorAll('.thumb')].filter((t) => !t.querySelector('img')).length,
      links: [...document.querySelectorAll('.links a')].map((a) => a.href) };
  });
  let s = await state();
  assert.equal(s.count, 4); assert.equal(s.text, '4 / 4本');
  assert.deepEqual(s.images, [true, true, true], 'サムネイルが表示できる'); assert.equal(s.noPicture, 1);
  for (const href of s.links) assert.ok(existsSync(fileURLToPath(href)), `リンク先がありません：${href}`);
  assert.equal(s.links.filter((h) => h.endsWith('.mp4')).length, 1);
  // MP4 がある作品だけに、場所のコピーと保存先のリンクを出す
  const mp4Path = join(a, 'export', '20261001_pop_bounce.mp4'), message = () => page.$eval('.share output', (o) => o.textContent);
  assert.equal((await page.$$('.share')).length, 1);
  assert.equal(fileURLToPath(await page.$eval('.share a', (l) => l.href)), join(a, 'export', '/'));
  await page.evaluate(() => { navigator.clipboard.writeText = async (v) => { window.copied = v; }; });
  await page.click('.share button');
  await page.waitForFunction(() => document.querySelector('.share output').textContent.startsWith('コピーしました'));
  assert.equal(await page.evaluate(() => window.copied), mp4Path);
  // コピーが許可されなければ、場所を表示する
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('不許可'); }; document.execCommand = () => false; });
  await page.click('.share button');
  await page.waitForFunction(() => document.querySelector('.share output').textContent.startsWith('コピーできません'));
  assert.ok((await message()).endsWith(mp4Path));
  // Windows・共有フォルダ・Mac の場所の書き方
  assert.deepEqual(await page.evaluate(() => ['file:///C:/%E4%BD%9C%E5%93%81/a%20b%23.mp4', 'file://server/share/a.mp4', 'file:///Users/me/a%20b.mp4'].map(filePath)),
    ['C:\\作品\\a b#.mp4', '\\\\server\\share\\a.mp4', '/Users/me/a b.mp4']);
  // 縦長のサムネイルもカードの枠に収まる
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('.thumb')].every((t) => Math.abs(t.getBoundingClientRect().width / t.getBoundingClientRect().height - 16 / 9) < 0.05)));

  const set = (sel, v) => page.evaluate((sel, v) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input')); }, sel, v);
  await set('#q', '青い'); assert.equal((await state()).count, 1);
  await set('#q', ''); await set('#mp4', 'no'); assert.equal((await state()).count, 3);
  await set('#mp4', 'yes'); assert.equal((await state()).count, 1);
  await set('#mp4', ''); await set('#status', 'MP4済み'); assert.equal((await state()).count, 2);
  await set('#status', ''); await set('#ratio', '9:16'); assert.equal((await state()).count, 1);
  await set('#ratio', '');
  const paths = () => page.$$eval('.card', (els) => els.map((e) => e.dataset.path));
  assert.deepEqual(await page.$$eval('#status option', (els) => els.map((e) => e.value)), ['', 'HTML確認中', 'MP4済み'], '装飾や補足は別の状態にならない');
  assert.equal(await page.$('#place'), null, '保存場所を制作状況に使わない');
  await set('#sort', 'oldest');
  assert.deepEqual(await paths(), ['complete/red_square', 'complete/blue_logo', 'green_draft', 'complete/no_picture']);
  await set('#sort', 'newest');
  assert.deepEqual(await paths(), ['complete/no_picture', 'green_draft', 'complete/blue_logo', 'complete/red_square']);
  await set('#sort', 'status');
  assert.deepEqual(await paths(), ['complete/no_picture', 'green_draft', 'complete/blue_logo', 'complete/red_square']);
  await set('#sort', 'name');
  const expectedNames = first.works.slice().sort((a, b) => a.title.localeCompare(b.title, 'ja')).map((w) => w.path);
  assert.deepEqual(await paths(), expectedNames);
  await set('#status', 'MP4済み'); await set('#mp4', 'no');
  assert.deepEqual(await paths(), ['complete/blue_logo'], '状態とMP4実在は独立して絞り込む');
  await set('#status', ''); await set('#mp4', '');
  await set('#q', '試験'); assert.deepEqual(await paths(), ['complete/blue_logo'], '旧状態の補足も検索できる');
  await set('#q', ''); await set('#year', '2026'); assert.equal((await state()).count, 4);
  await set('#year', ''); await set('#q', 'みつからない言葉'); s = await state();
  assert.equal(s.count, 0); assert.equal(await page.$eval('#empty', (e) => e.hidden), false);
  assert.deepEqual(errors, []);

  // 2回目：元が変わっていないサムネイルは作り直さない。消えた作品のサムネイルは消える
  rmSync(c, { recursive: true });
  const second = await buildIndex(base);
  assert.deepEqual(thumbs(), ['complete__blue_logo.jpg', 'complete__red_square.jpg']);
  for (const f of thumbs()) assert.equal(statSync(join(base, THUMB_DIR, f)).mtimeMs, mtimes[f], `${f} を作り直しました`);
  assert.ok(second.warnings.includes('README の作品一覧の `green_draft/` が見つかりません'));
  console.log('一致：サムネイル3種（thumbnail.png・MP4・確認画像）と画像なし、作品なしの画面、検索・絞り込み・リンク先、MP4 の場所のコピー、作り直しの省略と片付け。読み込みエラーなし');
} finally {
  await browser.close();
  rmSync(base, { recursive: true, force: true });
}
