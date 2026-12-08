// 2D・3D のひな形で共通の部品を、kits/（正本）から両方のひな形へ写す（Windows / Mac 共通）
// 使い方：node tools/sync_kits.mjs          … 変わるファイルを表示するだけ
//         node tools/sync_kits.mjs --apply  … 実際に書き込む
//         node tools/sync_kits.mjs --check  … 正本とずれていれば終了コード 1（書き込まない。npm test で使う）
// - kits/motion_kit.js・kits/sound_kit.js はファイルまるごと写す
// - kits/player_*.{css,html,js} は、index.html の印（@kit:名前:begin 〜 @kit:名前:end の行）の間だけを書き換える
// - 印は専用の行に1つだけ（// @kit:名前:begin、/* … */、<!-- … --> のどれか）。印がない・2つある・順番が逆・知らない名前・入れ子・
//   同じ行に他のものがあるときは、全ファイルを確かめた後、何も書かずに止める
// - 改行（LF・CRLF）の違いはずれとみなさない。書き込むときは、そのファイルの元の改行のまま
// - ひな形の写しを直接直さない（次の --apply で正本に戻る）。直すのは kits/ の中
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEMPLATES = ['_project_template', '_project_template_3d'];
export const WHOLE = ['motion_kit.js', 'sound_kit.js'];                       // kits/ と同じ名前でひな形の直下へ
export const BLOCKS = { player_style: 'player_style.css', player_ui: 'player_ui.html', player_core: 'player_core.js' };   // index.html の印の名前 → kits/ のファイル

const ANY = /@kit:/g;   // 印らしきもの（形が崩れていても数える）
const LINE = /^\s*(?:\/\/\s*@kit:([A-Za-z0-9_]+):(begin|end)|\/\*\s*@kit:([A-Za-z0-9_]+):(begin|end)\s*\*\/|<!--\s*@kit:([A-Za-z0-9_]+):(begin|end)\s*-->)\s*$/;
const lf = (s) => s.replace(/\r\n/g, '\n');
const lines = (s) => lf(s).replace(/\n$/, '').split('\n');
// 元のファイルの改行に合わせて書く（CRLF のファイルは CRLF のまま）
const withEol = (s, like) => (like != null && like.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s);

// index.html の印を確かめ、正本の中身を入れた新しい文を返す（間違いがあれば errors に足し、null を返す）
export function fillBlocks(html, parts, label, errors) {
  const L = lf(html).split('\n'), found = {}, before = errors.length;
  L.forEach((l, i) => {
    const n = (l.match(ANY) || []).length; if (!n) return;
    const m = l.match(LINE);
    if (n > 1 || !m) { errors.push(`${label}：${i + 1}行目：印は専用の行に1つだけ書いてください（例：// @kit:player_core:begin）`); return; }
    const name = m[1] ?? m[3] ?? m[5], kind = m[2] ?? m[4] ?? m[6];
    if (!(name in parts)) { errors.push(`${label}：${i + 1}行目の印「@kit:${name}」は知らない名前です（${Object.keys(parts).join('・')} のどれか）`); return; }
    (found[name] ??= { begin: [], end: [] })[kind].push(i);
  });
  for (const name of Object.keys(parts)) {
    const f = found[name] || { begin: [], end: [] };
    for (const kind of ['begin', 'end']) {
      if (f[kind].length === 0) errors.push(`${label}：印「@kit:${name}:${kind}」がありません`);
      if (f[kind].length > 1) errors.push(`${label}：印「@kit:${name}:${kind}」が${f[kind].length}つあります（${f[kind].map((i) => i + 1).join('・')}行目）`);
    }
    if (f.begin.length === 1 && f.end.length === 1 && f.begin[0] > f.end[0]) errors.push(`${label}：印「@kit:${name}」の begin（${f.begin[0] + 1}行目）が end（${f.end[0] + 1}行目）より後にあります`);
  }
  if (errors.length > before) return null;
  const ranges = Object.keys(parts).map((n) => ({ n, b: found[n].begin[0], e: found[n].end[0] })).sort((x, y) => x.b - y.b);
  for (let i = 1; i < ranges.length; i++) if (ranges[i].b < ranges[i - 1].e) errors.push(`${label}：印「@kit:${ranges[i].n}」が「@kit:${ranges[i - 1].n}」の中に入っています`);
  if (errors.length > before) return null;
  const out = [];
  let at = 0;
  for (const r of ranges) { out.push(...L.slice(at, r.b + 1), ...lines(parts[r.n])); at = r.e; }
  out.push(...L.slice(at));
  return out.join('\n');
}

// 書き込む内容を作る（書き込みはしない）。errors が空でなければ何も書いてはいけない
export function planKits(root) {
  const errors = [], changes = [], K = join(root, 'kits'), parts = {}, whole = {};
  for (const f of WHOLE) { const p = join(K, f); if (existsSync(p)) whole[f] = readFileSync(p, 'utf8'); else errors.push(`正本 kits/${f} がありません`); }
  for (const [name, f] of Object.entries(BLOCKS)) { const p = join(K, f); if (existsSync(p)) parts[name] = readFileSync(p, 'utf8'); else errors.push(`正本 kits/${f} がありません`); }
  if (errors.length) return { errors, changes };
  for (const t of TEMPLATES) {
    for (const f of WHOLE) {
      const rel = `${t}/${f}`, p = join(root, rel);
      const cur = existsSync(p) ? readFileSync(p, 'utf8') : null;
      if (cur === null || lf(cur) !== lf(whole[f])) changes.push({ rel, content: withEol(lf(whole[f]), cur ?? whole[f]) });
    }
    const rel = `${t}/index.html`, p = join(root, rel);
    if (!existsSync(p)) { errors.push(`${rel} がありません`); continue; }
    const html = readFileSync(p, 'utf8'), next = fillBlocks(html, parts, rel, errors);
    if (next !== null && next !== lf(html)) changes.push({ rel, content: withEol(next, html) });
  }
  return { errors, changes: errors.length ? [] : changes };
}

export function syncKits(root, { mode = 'show', log = console.log } = {}) {
  const { errors, changes } = planKits(root);
  if (errors.length) { log('エラー：次を直すまで何も書き込みません\n  ' + errors.join('\n  ')); return 1; }
  if (!changes.length) { log('一致：両方のひな形は kits/ の正本と同じです'); return 0; }
  if (mode === 'apply') { for (const c of changes) writeFileSync(join(root, c.rel), c.content); log('書き込みました：\n  ' + changes.map((c) => c.rel).join('\n  ')); return 0; }
  log(`${mode === 'check' ? 'エラー：kits/ の正本とずれています' : '変わるファイル'}（node tools/sync_kits.mjs --apply で正本に合わせる）：\n  ` + changes.map((c) => c.rel).join('\n  '));
  return mode === 'check' ? 1 : 0;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  process.exitCode = syncKits(join(dirname(fileURLToPath(import.meta.url)), '..'), { mode: a.includes('--apply') ? 'apply' : a.includes('--check') ? 'check' : 'show' });
}
