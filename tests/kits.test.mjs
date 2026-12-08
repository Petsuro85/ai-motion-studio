// 2D・3D のひな形の共通部分（motion_kit.js・sound_kit.js・index.html の印の間）が、kits/ の正本と同じかを確かめる
// あわせて tools/sync_kits.mjs が、印の間違いを全ファイル確かめてから止める（何も書かない）ことを確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, cpSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from '../tools/scene.mjs';
import { planKits, syncKits, TEMPLATES, WHOLE } from '../tools/sync_kits.mjs';

test('両方のひな形は kits/ の正本と同じ（ずれたら node tools/sync_kits.mjs --apply）', () => {
  const { errors, changes } = planKits(root);
  assert.deepEqual(errors, []);
  assert.deepEqual(changes.map((c) => c.rel), [], 'kits/ の正本とずれているファイル');
});

// 本物の kits/ と、ひな形の index.html・部品だけを写した作業用の場所
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'motion_kits_'));
  cpSync(join(root, 'kits'), join(dir, 'kits'), { recursive: true });
  for (const t of TEMPLATES) {
    mkdirSync(join(dir, t));
    for (const f of ['index.html', ...WHOLE]) cpSync(join(root, t, f), join(dir, t, f));
  }
  return dir;
}
const snapshot = (dir) => TEMPLATES.flatMap((t) => ['index.html', ...WHOLE].map((f) => readFileSync(join(dir, t, f), 'utf8')));
const quiet = { log: () => {} };

test('写しを直接直しても --check で見つかり、--apply で正本に戻る', () => {
  const dir = sandbox();
  try {
    const html = join(dir, TEMPLATES[1], 'index.html'), kit = join(dir, TEMPLATES[0], 'motion_kit.js');
    const orig = snapshot(dir);
    writeFileSync(html, readFileSync(html, 'utf8').replace('cv.width = W; cv.height = H;', 'cv.width = W; cv.height = H; // 写しだけ直した'));
    writeFileSync(kit, readFileSync(kit, 'utf8') + '\n// 写しだけ直した\n');
    assert.deepEqual(planKits(dir).changes.map((c) => c.rel).sort(), [`${TEMPLATES[0]}/motion_kit.js`, `${TEMPLATES[1]}/index.html`]);
    assert.equal(syncKits(dir, { mode: 'check', ...quiet }), 1);
    assert.equal(readFileSync(kit, 'utf8').includes('写しだけ直した'), true, '--check は書き込まない');
    assert.equal(syncKits(dir, { mode: 'apply', ...quiet }), 0);
    assert.deepEqual(snapshot(dir), orig);
    assert.equal(syncKits(dir, { mode: 'check', ...quiet }), 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('印の間違い（ない・2つ・逆順・知らない名前・同じ行に複数やコード・入れ子）は全ファイルを確かめて止め、どのファイルにも書かない', () => {
  const cases = [
    ['ない', (s) => s.replace('// @kit:player_core:end\n', ''), /「@kit:player_core:end」がありません/],
    ['2つ', (s) => s.replace('<!-- @kit:player_ui:end -->', '<!-- @kit:player_ui:end -->\n<!-- @kit:player_ui:end -->'), /「@kit:player_ui:end」が2つあります/],
    ['逆順', (s) => s.replace('/* @kit:player_style:begin */', '/* @kit:player_style:TMP */').replace('/* @kit:player_style:end */', '/* @kit:player_style:begin */').replace('/* @kit:player_style:TMP */', '/* @kit:player_style:end */'), /begin（\d+行目）が end（\d+行目）より後/],
    ['知らない名前', (s) => s.replace('</body>', '<!-- @kit:player_extra:begin -->\n</body>'), /「@kit:player_extra」は知らない名前/],
    ['同じ行に知らない名前', (s) => s.replace('// @kit:player_core:begin', '// @kit:player_core:begin // @kit:player_extra:begin'), /印は専用の行に1つだけ/],
    ['同じ行に同じ印', (s) => s.replace('<!-- @kit:player_ui:end -->', '<!-- @kit:player_ui:end --><!-- @kit:player_ui:end -->'), /印は専用の行に1つだけ/],
    ['コードと同じ行', (s) => s.replace('// @kit:player_core:end', 'console.log(1); // @kit:player_core:end'), /印は専用の行に1つだけ/],
    ['入れ子',(s) => s.replace('/* @kit:player_style:end */\n', '').replace('<!-- @kit:player_ui:end -->', '<!-- @kit:player_ui:end -->\n/* @kit:player_style:end */'), /の中に入っています/],
  ];
  for (const [name, broke, re] of cases) {
    const dir = sandbox();
    try {
      // 1つ目のひな形は正本とずらしておく（書けば変わる）。2つ目の index.html に印の間違いを入れる
      const kit = join(dir, TEMPLATES[0], 'sound_kit.js'), html = join(dir, TEMPLATES[1], 'index.html');
      writeFileSync(kit, readFileSync(kit, 'utf8') + '\n// ずれ\n');
      const broken = broke(readFileSync(html, 'utf8'));
      assert.notEqual(broken, readFileSync(html, 'utf8'), `${name}：テストの書き換えが効いていない`);
      writeFileSync(html, broken);
      const before = snapshot(dir), msgs = [];
      assert.equal(syncKits(dir, { mode: 'apply', log: (m) => msgs.push(m) }), 1, name);
      assert.match(msgs.join('\n'), re, name);
      assert.deepEqual(snapshot(dir), before, `${name}：間違いがあるのに書き込みました`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('改行が CRLF（Windows の形）でも、中身が同じならずれとみなさず、書き込むときは CRLF のまま', () => {
  const dir = sandbox();
  try {
    const crlf = (p) => writeFileSync(p, readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
    for (const f of readdirSync(join(dir, 'kits'))) crlf(join(dir, 'kits', f));
    for (const t of TEMPLATES) for (const f of ['index.html', ...WHOLE]) crlf(join(dir, t, f));
    assert.equal(syncKits(dir, { mode: 'check', ...quiet }), 0, '全部 CRLF');
    // 正本だけ LF に戻しても一致（git の設定で正本と写しの改行が分かれた場合）
    for (const f of readdirSync(join(dir, 'kits'))) { const p = join(dir, 'kits', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/\r\n/g, '\n')); }
    assert.equal(syncKits(dir, { mode: 'check', ...quiet }), 0, '正本 LF・写し CRLF');
    const orig = snapshot(dir), html = join(dir, TEMPLATES[0], 'index.html');
    writeFileSync(html, readFileSync(html, 'utf8').replace('cv.width = W; cv.height = H;', 'cv.width = W; cv.height = H; // ずれ'));
    assert.equal(syncKits(dir, { mode: 'apply', ...quiet }), 0);
    assert.deepEqual(snapshot(dir), orig, '元の CRLF のまま正本に戻る');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('正本が欠けていれば止める', () => {
  const dir = sandbox();
  try {
    rmSync(join(dir, 'kits', 'player_core.js'));
    const before = snapshot(dir), msgs = [];
    assert.equal(syncKits(dir, { mode: 'apply', log: (m) => msgs.push(m) }), 1);
    assert.match(msgs.join('\n'), /正本 kits\/player_core\.js がありません/);
    assert.deepEqual(snapshot(dir), before);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
