// MP4 を書き出した作品を complete/ へ移す（Windows / Mac 共通）
// 使い方：node tools/complete.mjs <作品名> [<作品名> …]   … 指定した作品を移す
//         node tools/complete.mjs --all                    … export/ に MP4 がある作品をすべて移す
//         どちらも --dry を付けると、移す作品と書き換える場所を表示するだけ
// - 作品フォルダの外を指す相対パス（../fonts/ など）は、1段深くなるぶん書き直す。作品の中を指すパスと、実在しない場所を指すパスはそのまま
//   （スクリプトが別の場所に書き出すファイル用のパス文字列は、道具には見分けられない。移した後に表示を見て手で確かめる）
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join, resolve, relative, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { root } from "./scene.mjs";

export const COMPLETE = "complete";
const TEXT = new Set([".html", ".css", ".js", ".mjs", ".py", ".json"]);
const SKIP_DIR = new Set(["export", "node_modules", ".git"]);
const MAX = 2 * 1024 * 1024;   // 大きな js（音や画像を埋め込んだもの）は相対パスを持たないので読まない
// パスは英数字と記号だけ（作品名は英小文字）。日本語の文字（全角の「）」「。」など）が来たらそこで終わり
const REF = /(?:\.\.\/)+[^\s"'`)<>;,\u0080-\uffff]*/g;
const inside = (dir, p) => p === dir || p.startsWith(dir + sep);
const hasMp4 = (dir) => existsSync(join(dir, "export")) && readdirSync(join(dir, "export")).some((f) => f.toLowerCase().endsWith(".mp4"));

function textFiles(dir, out = []) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) { if (!SKIP_DIR.has(d.name)) textFiles(p, out); }
    else if (TEXT.has(extname(d.name).toLowerCase()) && statSync(p).size <= MAX) out.push(p);
  }
  return out;
}

// 作品の外を指す相対パスを、移した後の場所から見たパスに書き直す（書き換えた内容を返す）
export function rewriteRefs(text, file, src, dst) {
  const changes = [];
  const next = text.replace(REF, (m) => {
    const target = resolve(dirname(file), m);
    if (inside(src, target) || !existsSync(target)) return m;
    const from = dirname(join(dst, relative(src, file)));
    let r = relative(from, target).split(sep).join("/");
    if (m.endsWith("/") && !r.endsWith("/")) r += "/";
    if (r !== m) changes.push(`${m} → ${r}`);
    return r;
  });
  return { next, changes };
}

export function completeWork(name, { dry = false, base = root } = {}) {
  const src = resolve(base, name), dst = join(base, COMPLETE, name);
  if (name.includes("/") || name.includes("\\")) throw new Error(`「${name}」：作品名だけを指定してください（complete/ は付けない）`);
  if (!existsSync(join(src, "index.html"))) throw new Error(`「${name}」：作品フォルダ（index.html のあるフォルダ）が見つかりません`);
  if (!hasMp4(src)) throw new Error(`「${name}」：export/ に MP4 がないので移しません`);
  if (existsSync(dst)) throw new Error(`「${name}」：complete/${name}/ がすでにあります`);
  const edits = [];
  for (const f of textFiles(src)) {
    const { next, changes } = rewriteRefs(readFileSync(f, "utf8"), f, src, dst);
    if (changes.length) { edits.push(`${relative(src, f).split(sep).join("/")}：${[...new Set(changes)].join("、")}`); if (!dry) writeFileSync(f, next); }
  }
  if (!dry) { mkdirSync(join(base, COMPLETE), { recursive: true }); renameSync(src, dst); }
  return edits;
}

export function completableWorks(base = root) {
  return readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== COMPLETE && !d.name.startsWith("_") && existsSync(join(base, d.name, "index.html")) && hasMp4(join(base, d.name)))
    .map((d) => d.name);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), dry = args.includes("--dry");
  const names = args.includes("--all") ? completableWorks() : args.filter((a) => !a.startsWith("--"));
  if (!names.length) { console.log(args.includes("--all") ? "移す作品はありません" : "使い方：node tools/complete.mjs <作品名> または --all"); process.exit(0); }
  let failed = false;
  for (const n of names) {
    try { const edits = completeWork(n, { dry }); console.log(`${dry ? "移す予定" : "移しました"}：${n}/ → ${COMPLETE}/${n}/` + edits.map((e) => "\n  書き換え " + e).join("")); }
    catch (e) { failed = true; console.error(`エラー：${e.message}`); }
  }
  if (failed) process.exitCode = 1;
}
