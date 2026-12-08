// 作業場所の作品を集めて、一覧（works_index）を作る（Windows / Mac 共通）
// 使い方：node tools/works_index.mjs [作業場所のフォルダ]   … 省略時はこの道具がある場所（作業場所）
//         --no-thumbs を付けると、サムネイルを作らない（作り置きがあれば使う）
// 出力（作業場所の直下）：
//   works_index.html  … ダブルクリックで開く一覧（サムネイル・検索・絞り込み・作品へのリンク）
//   works_index.md    … AI が作品を探すときに読む表
//   works_index/thumbs/ … 小さなサムネイル（JPG）。元が変わっていなければ作り直さない
// - 作品フォルダの中には何も書き込まない。情報は作品の README.md（見出し・説明・状態・作成日）・scene.json・export/・review/ から読む
// - 作業場所の README.md に旧方式の「作品一覧」の表が残っていれば、作品の README にない状態・作成日・説明を補うのに使う（書き換えない）。
//   表と実際の置き場所がずれていれば注意として表示する
// - 一覧は file:// で開く前提。画像は <img> で表示するだけ（canvas で画素を読まない）
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, findFfmpeg, run } from "./lib.mjs";

export const OUT_HTML = "works_index.html", OUT_MD = "works_index.md", THUMB_DIR = "works_index/thumbs";
const COMPLETE = "complete";
// 作業場所の直下にある、作品ではないフォルダ
const NOT_WORKS = new Set([COMPLETE, "common_assets", "docs", "examples", "fonts", "node_modules", "styles", "tests", "tools", "works_index"]);
const FIELD_KEYS = ["長さ・比率", "用途", "スタイル・動き", "ユーザー", "状態", "状態補足", "作成日"];
export const STATUS_KEYS = ["注文書確認中", "絵コンテ確認中", "HTML作成中", "HTML確認中", "承認済み", "MP4済み", "改修終了", "検証のみ", "不明"];
const plain = (s) => String(s || "").replace(/\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`/g, (_, a, b, c) => a ?? b ?? c).trim();
const DATE = /\b(20\d\d)-(\d\d)-(\d\d)\b/;

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
const readJson = (p) => { const t = read(p); if (t == null) return null; try { return JSON.parse(t); } catch { return null; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const list = (p) => (isDir(p) ? readdirSync(p) : []);
const skip = (name) => name.startsWith(".") || name.startsWith("_");
const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

// 作品の README.md：見出し（# 名前 — 作品名）・最初の説明の段落・項目の表（長さ・比率／状態 など）
export function parseWorkReadme(text) {
  const out = { title: "", desc: "", fields: {}, date: "" };
  if (!text) return out;
  const lines = text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  const h1 = lines.findIndex((l) => /^# /.test(l));
  if (h1 >= 0) {
    const h = lines[h1].slice(2).trim(), m = h.match(/\s[—–-]\s(.+)$/);
    out.title = m ? m[1].trim() : "";
    for (const l of lines.slice(h1 + 1)) {
      const s = l.trim();
      if (!s) { if (out.desc) break; continue; }
      if (/^(>|\||#|```|- |\* )/.test(s)) { if (out.desc) break; continue; }
      out.desc += s;
    }
  }
  for (const l of lines) {
    if (!/^\s*\|/.test(l)) continue;
    const c = cells(l);
    if (c.length >= 2 && FIELD_KEYS.includes(plain(c[0])) && !(plain(c[0]) in out.fields)) out.fields[plain(c[0])] = c[1];
  }
  // 古い検証作品は表ではなく箇条書きで状態を記録していた。
  if (!("状態" in out.fields)) {
    const line = lines.find((l) => /^\s*[-*]\s+(?:\*\*)?状態(?:\*\*)?[：:]/.test(l));
    if (line) out.fields["状態"] = line.replace(/^\s*[-*]\s+(?:\*\*)?状態(?:\*\*)?[：:]\s*/, "").trim();
  }
  const d = (out.fields["作成日"] || "").match(DATE) || text.split(/\r?\n/).slice(0, 12).join("\n").match(/(20\d\d-\d\d-\d\d)\s*作成/);
  if (d) out.date = d[0].match(DATE)[0];
  return out;
}

// 作業場所の README.md の「作品一覧」の節にある表：| `フォルダ/` | 内容 | 状態 | 作成日 |（ほかの節の表・書き方の例は読まない）
export function parseIndexTable(text) {
  const rows = new Map();
  let inSection = false;
  for (const l of (text || "").replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(l)) { inSection = /作品一覧/.test(l); continue; }
    if (!inSection || !/^\s*\|/.test(l)) continue;
    const c = cells(l), m = (c[0] || "").match(/^`([^`<>]+?)\/?`$/);
    if (!m) continue;
    rows.set(m[1].replace(/\/$/, ""), { desc: c[1] || "", status: c[2] || "", date: ((c[3] || "").match(DATE) || [""])[0] });
  }
  return rows;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export function ratioOf(w, h) {
  if (!(w > 0 && h > 0)) return "";
  const g = gcd(w, h), r = `${w / g}:${h / g}`;
  return { "16:9": 1, "9:16": 1, "1:1": 1, "4:5": 1, "4:3": 1, "3:4": 1, "21:9": 1 }[r] ? r : (w / h).toFixed(2);
}
// 「15秒・16:9（1920×1080）」のような文字から、秒・比率を読む
function fromSizeText(t) {
  const sec = t.match(/(\d+(?:\.\d+)?)\s*秒/), r = t.match(/(\d{1,2})\s*:\s*(\d{1,2})/), px = t.match(/(\d{3,4})\s*[×x]\s*(\d{3,4})/);
  return { duration: sec ? Number(sec[1]) : null, ratio: r ? `${r[1]}:${r[2]}` : px ? ratioOf(+px[1], +px[2]) : "" };
}
// 自由文・Markdownの装飾を選択肢にしない。旧名は同じ制作段階にまとめる。
export function statusKey(s) {
  const value = plain(s).split(/[（(・。]/)[0].trim();
  if (value === "完成") return "MP4済み";
  return STATUS_KEYS.includes(value) ? value : "不明";
}

// 1作品の情報を集める（dir：作品フォルダ、rel：作業場所から見た場所）
export function readWork(dir, rel, indexRow) {
  const name = rel.split("/").pop(), r = parseWorkReadme(read(join(dir, "README.md"))), f = r.fields;
  const scene = readJson(join(dir, "scene.json")), latest = readJson(join(dir, "export", "latest.json"));
  const mp4s = list(join(dir, "export")).filter((x) => x.toLowerCase().endsWith(".mp4"))
    .map((x) => ({ file: x, mtime: statSync(join(dir, "export", x)).mtimeMs })).sort((a, b) => b.mtime - a.mtime);
  const mp4 = latest?.file && mp4s.some((m) => m.file === latest.file) ? latest.file : mp4s[0]?.file || "";
  const size = fromSizeText(f["長さ・比率"] || "");
  const w = { name, path: rel, complete: rel.startsWith(COMPLETE + "/"), title: r.title, desc: r.desc || indexRow?.desc || "",
    status: f["状態"] || indexRow?.status || "", user: f["ユーザー"] || "", use: f["用途"] || "",
    duration: scene?.duration ?? size.duration, ratio: scene ? ratioOf(scene.width, scene.height) || size.ratio : size.ratio,
    width: scene?.width || null, height: scene?.height || null,
    style: scene?.design?.style ? [scene.design.style, scene.design.motion].filter(Boolean).join(" × ") : (f["スタイル・動き"] || "").split(/[（(。]/)[0].trim(),
    html: existsSync(join(dir, "index.html")), mp4, mp4Count: mp4s.length, readme: existsSync(join(dir, "README.md")),
    date: "", dateGuess: false, thumb: "", thumbSrc: thumbSource(dir, mp4) };
  const fromMp4 = mp4s.map((m) => m.file.match(/^(20\d\d)(\d\d)(\d\d)_/)).filter(Boolean).map((m) => `${m[1]}-${m[2]}-${m[3]}`).sort()[0];
  w.date = r.date || indexRow?.date || fromMp4 || "";
  if (!w.date) { w.date = new Date(statSync(dir).mtimeMs).toISOString().slice(0, 10); w.dateGuess = true; }
  w.sourceStatus = w.status;
  // MP4がある事実だけは補える。HTMLの存在やcomplete/への配置から承認・完成を推定しない。
  w.statusKey = w.status ? statusKey(w.status) : mp4 ? "MP4済み" : "不明";
  w.statusDetail = [f["状態補足"], plain(w.status) !== w.statusKey ? plain(w.status) : ""].filter(Boolean).join(" ／ ");
  w.status = w.statusKey;
  return w;
}

// サムネイルの元：作品の thumbnail.png → 最新の MP4 のまん中 → 確認画像（MP4 から切り出したもの優先）のまん中
function thumbSource(dir, mp4) {
  for (const n of ["thumbnail.png", "thumbnail.jpg"]) if (existsSync(join(dir, n))) return { file: join(dir, n), kind: "image" };
  if (mp4) return { file: join(dir, "export", mp4), kind: "video" };
  const frames = list(join(dir, "review", "frames")).filter((x) => /\.(png|jpe?g)$/i.test(x) && !/^sheet\./.test(x)).sort();
  const pick = frames.filter((x) => x.startsWith("mp4_")).length ? frames.filter((x) => x.startsWith("mp4_")) : frames;
  return pick.length ? { file: join(dir, "review", "frames", pick[Math.floor(pick.length / 2)]), kind: "image" } : null;
}

// 作業場所の作品をすべて集め、README の作品一覧とのずれを注意として返す
export function collectWorks(base) {
  const table = parseIndexTable(read(join(base, "README.md"))), works = [], warnings = [];
  // 表の行は場所で探し、なければ作品名で探す（complete/ へ手で移して表が古いままの作品も、内容・日付を使う）
  const row = (rel) => table.get(rel) || [...table].find(([k]) => k.split("/").pop() === rel.split("/").pop())?.[1];
  const add = (dir, rel) => { if (existsSync(join(dir, "index.html")) || existsSync(join(dir, "README.md"))) works.push(readWork(dir, rel, row(rel))); };
  for (const n of list(base)) if (!skip(n) && !NOT_WORKS.has(n) && isDir(join(base, n))) add(join(base, n), n);
  for (const n of list(join(base, COMPLETE))) if (!skip(n) && isDir(join(base, COMPLETE, n))) add(join(base, COMPLETE, n), `${COMPLETE}/${n}`);
  const paths = new Set(works.map((w) => w.path));
  for (const [p] of table) {
    if (paths.has(p)) continue;
    const moved = works.find((w) => w.name === p.split("/").pop());
    warnings.push(moved ? `README の作品一覧の \`${p}/\` は、実際は \`${moved.path}/\` にあります` : `README の作品一覧の \`${p}/\` が見つかりません`);
  }
  for (const w of works) {
    if (table.size && ![...table.keys()].some((k) => k.split("/").pop() === w.name))   // 旧方式の表が残っているときだけ。置き場所のずれは上で知らせた
      warnings.push(`\`${w.path}/\` が README の作品一覧にありません`);
    if (!w.readme) warnings.push(`\`${w.path}/\` に README.md がありません`);
    else if (!w.sourceStatus) warnings.push(`\`${w.path}/\` の状態が README に書かれていません`);
    if (w.sourceStatus && w.statusKey === "不明" && plain(w.sourceStatus) !== "不明")
      warnings.push(`\`${w.path}/\` の状態「${w.sourceStatus}」を分類できません。作品の README の状態を統一してください`);
    if (w.dateGuess) warnings.push(`\`${w.path}/\` の作成日が見つからないため、フォルダの更新日（${w.date}）を推定として使いました（作品の README に「| 作成日 | YYYY-MM-DD |」を書くと直る）`);
  }
  works.sort((a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path));
  return { works, warnings };
}

// サムネイルを作る（元より新しい作り置きがあれば使う）。使われなくなったものは消す
export async function makeThumbs(base, works, { create = true, ffmpeg = findFfmpeg(), jobs = 4 } = {}) {
  const dir = join(base, THUMB_DIR), keep = new Set(), errors = [];
  if (create) mkdirSync(dir, { recursive: true });
  const todo = works.filter((w) => w.thumbSrc);
  const one = async (w) => {
    const name = w.path.replace(/\//g, "__") + ".jpg", out = join(dir, name), src = w.thumbSrc;
    keep.add(name);
    const fresh = existsSync(out) && statSync(out).mtimeMs >= statSync(src.file).mtimeMs;
    if (!fresh && create) {
      const vf = ["-vf", "scale=480:480:force_original_aspect_ratio=decrease", "-frames:v", "1", "-q:v", "4", out];
      try {
        if (src.kind === "video") {
          try { await run(ffmpeg, ["-y", "-loglevel", "error", "-ss", String(w.duration ? w.duration / 2 : 1), "-i", src.file, ...vf]); }
          catch { await run(ffmpeg, ["-y", "-loglevel", "error", "-i", src.file, ...vf]); }
          if (!existsSync(out)) await run(ffmpeg, ["-y", "-loglevel", "error", "-i", src.file, ...vf]);
        } else await run(ffmpeg, ["-y", "-loglevel", "error", "-i", src.file, ...vf]);
      } catch (e) { errors.push(`\`${w.path}/\` のサムネイルを作れませんでした：${String(e.message).split("\n")[0]}`); }
    }
    if (existsSync(out)) w.thumb = `${THUMB_DIR}/${name}`;
  };
  for (let i = 0; i < todo.length; i += jobs) await Promise.all(todo.slice(i, i + jobs).map(one));
  if (create) for (const f of list(dir)) if (!keep.has(f)) rmSync(join(dir, f), { force: true });
  return errors;
}

const fmtSec = (s) => (s == null ? "" : `${Math.round(s * 10) / 10}秒`);
const md = (s) => String(s || "").replace(/\|/g, "／").replace(/\r?\n/g, " ");
export function renderMarkdown(works, warnings, when) {
  const L = [`# 作品インデックス（works_index）`, "", `> \`node tools/works_index.mjs\` が作った表です（${when}）。手で直さず、作品の README.md を直してから作り直してください。`, "",
    `作品 ${works.length} 本（MP4あり ${works.filter((w) => w.mp4).length}・MP4なし ${works.filter((w) => !w.mp4).length}）。新しい順。`, "",
    "| 作品 | 作品名・内容 | 状態 | 作成日 | 長さ・比率 | スタイル・動き | MP4 |", "|---|---|---|---|---|---|---|"];
  for (const w of works) L.push(`| \`${w.path}/\` | ${md([w.title, w.desc].filter(Boolean).join("：") || w.name)} | ${md([w.status || "不明", w.statusDetail].filter(Boolean).join("："))} | ${w.date}${w.dateGuess ? "（推定）" : ""} | ${md([fmtSec(w.duration), w.ratio].filter(Boolean).join("・"))} | ${md(w.style)} | ${w.mp4 ? `\`export/${w.mp4}\`${w.mp4Count > 1 ? ` ほか${w.mp4Count - 1}本` : ""}` : ""} |`);
  if (warnings.length) L.push("", "## 注意", "", ...warnings.map((w) => `- ${w}`));
  return L.join("\n") + "\n";
}

export function renderHtml(works, warnings, when) {
  const data = works.map(({ thumbSrc, ...w }) => w);
  const json = JSON.stringify({ works: data, warnings, when }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>作品インデックス</title>
<style>
:root { --bg:#f6f4ef; --card:#fff; --ink:#24221f; --sub:#6b665e; --line:#e2ddd3; --accent:#2f6fde; --done:#2e7d4f; --wip:#b26a00; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:14px/1.6 system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI","Meiryo",sans-serif; }
header { position:sticky; top:0; z-index:1; background:rgba(246,244,239,.95); border-bottom:1px solid var(--line); padding:12px 20px; }
h1 { font-size:18px; margin:0 0 8px; }
h1 small { font-weight:400; color:var(--sub); font-size:13px; margin-left:8px; }
.bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.bar input, .bar select { font:inherit; padding:6px 10px; border:1px solid var(--line); border-radius:6px; background:#fff; }
.bar input { flex:1 1 220px; min-width:0; }
#count { color:var(--sub); }
main { padding:16px 20px 40px; }
.grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(250px,1fr)); gap:16px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }
.thumb { position:relative; aspect-ratio:16/9; overflow:hidden; background:#ddd8cd; display:flex; align-items:center; justify-content:center; color:var(--sub); font-size:12px; }
.thumb img { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; background:#1d1c1a; display:block; }
@media (max-width:520px) { header, main { padding-left:16px; padding-right:16px; } .bar select { flex:1 1 40%; } }
.body { padding:10px 12px 12px; display:flex; flex-direction:column; gap:4px; flex:1; }
.name { font-family:ui-monospace,Menlo,Consolas,monospace; font-size:12px; color:var(--sub); word-break:break-all; }
.title { font-weight:700; }
.desc { color:var(--sub); font-size:12.5px; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
.meta { display:flex; flex-wrap:wrap; gap:4px 8px; font-size:12px; color:var(--sub); }
.badge { display:inline-block; padding:0 8px; border-radius:99px; font-size:12px; color:#fff; background:var(--wip); }
.badge.done { background:var(--done); }
.links { margin-top:auto; padding-top:6px; display:flex; gap:12px; font-size:13px; }
.links a { color:var(--accent); text-decoration:none; }
.links a:hover { text-decoration:underline; }
details { margin-top:24px; color:var(--sub); }
.empty { padding:40px; text-align:center; color:var(--sub); }
</style>
</head>
<body>
<header>
  <h1>作品インデックス<small id="when"></small></h1>
  <div class="bar">
    <input id="q" aria-label="作品を検索" type="search" placeholder="検索（作品名・内容・スタイル・用途など）">
    <select id="mp4" aria-label="MP4の有無"><option value="">MP4の有無：すべて</option><option value="yes">MP4あり</option><option value="no">MP4なし</option></select>
    <select id="status" aria-label="制作状況"><option value="">すべての制作状況</option></select>
    <select id="ratio" aria-label="画面比率"><option value="">すべての比率</option></select>
    <select id="year" aria-label="作成年"><option value="">すべての年</option></select>
    <select id="sort" aria-label="並び順"><option value="newest">作成日：新しい順</option><option value="oldest">作成日：古い順</option><option value="name">作品名順</option><option value="status">制作段階順</option></select>
    <span id="count"></span>
  </div>
</header>
<main>
  <div class="grid" id="grid"></div>
  <div class="empty" id="empty" hidden>条件に合う作品がありません</div>
  <details id="warn" hidden><summary>注意（<span id="warnCount"></span>件）</summary><ul id="warnList"></ul></details>
</main>
<script type="application/json" id="data">${json}</script>
<script>
const D = JSON.parse(document.getElementById("data").textContent), $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const url = (p) => p.split("/").map(encodeURIComponent).join("/");
$("when").textContent = "作成 " + D.when + "・" + D.works.length + "本";
const fill = (id, values) => { for (const v of [...new Set(values.filter(Boolean))].sort()) $(id).insertAdjacentHTML("beforeend", "<option>" + esc(v) + "</option>"); };
const statusOrder = ${JSON.stringify(STATUS_KEYS)};
for (const v of statusOrder.filter((v) => D.works.some((w) => w.statusKey === v))) $("status").insertAdjacentHTML("beforeend", "<option>" + esc(v) + "</option>");
fill("ratio", D.works.map((w) => w.ratio)); fill("year", D.works.map((w) => w.date.slice(0, 4)).reverse());
function card(w) {
  const links = [w.html && '<a href="' + url(w.path) + '/index.html">作品を開く</a>', w.mp4 && '<a href="' + url(w.path) + "/export/" + url(w.mp4) + '">MP4' + (w.mp4Count > 1 ? "（他" + (w.mp4Count - 1) + "本）" : "") + "</a>", w.readme && '<a href="' + url(w.path) + '/README.md">README</a>'].filter(Boolean).join("");
  const meta = [w.date + (w.dateGuess ? "（推定）" : ""), w.duration != null ? Math.round(w.duration * 10) / 10 + "秒" : "", w.ratio, w.style].filter(Boolean).map((m) => "<span>" + esc(m) + "</span>").join("");
  return '<article class="card" data-path="' + esc(w.path) + '"><div class="thumb">' + (w.thumb ? '<img loading="lazy" alt="" src="' + url(w.thumb) + '">' : "画像なし") + '</div><div class="body">' +
    '<div><span class="badge' + (w.statusKey === "MP4済み" ? " done" : "") + '">' + esc(w.statusKey) + "</span></div>" +
    (w.statusDetail ? '<div class="desc">' + esc(w.statusDetail) + '</div>' : '') + '<div class="name">' + esc(w.path) + "/</div>" + (w.title ? '<div class="title">' + esc(w.title) + "</div>" : "") + (w.desc ? '<div class="desc" title="' + esc(w.desc) + '">' + esc(w.desc) + "</div>" : "") +
    '<div class="meta">' + meta + '</div><div class="links">' + links + "</div></div></article>";
}
function show() {
  const q = $("q").value.trim().toLowerCase().split(/\\s+/).filter(Boolean), mp4 = $("mp4").value, st = $("status").value, ra = $("ratio").value, yr = $("year").value;
  const hit = D.works.filter((w) => (!mp4 || (mp4 === "yes") === Boolean(w.mp4)) && (!st || w.statusKey === st) && (!ra || w.ratio === ra) && (!yr || w.date.startsWith(yr)) &&
    q.every((k) => [w.path, w.title, w.desc, w.status, w.statusDetail, w.style, w.use, w.user].join(" ").toLowerCase().includes(k)));
  const byName = (a, b) => (a.title || a.name).localeCompare(b.title || b.name, "ja") || a.path.localeCompare(b.path);
  const byDate = (a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path);
  const sort = $("sort").value;
  hit.sort(sort === "name" ? byName : sort === "status" ? (a, b) => statusOrder.indexOf(a.statusKey) - statusOrder.indexOf(b.statusKey) || byDate(a, b) : sort === "oldest" ? (a, b) => a.date.localeCompare(b.date) || a.path.localeCompare(b.path) : byDate);
  $("grid").innerHTML = hit.map(card).join(""); $("empty").hidden = hit.length > 0; $("count").textContent = hit.length + " / " + D.works.length + "本";
}
for (const id of ["q", "mp4", "status", "ratio", "year", "sort"]) $(id).addEventListener("input", show);
if (D.warnings.length) { $("warn").hidden = false; $("warnCount").textContent = D.warnings.length; $("warnList").innerHTML = D.warnings.map((w) => "<li>" + esc(w.replace(/\`/g, "")) + "</li>").join(""); }
show();
</script>
</body>
</html>
`;
}

export async function buildIndex(base, { thumbs = true, now = new Date() } = {}) {
  const { works, warnings } = collectWorks(base);
  const errors = await makeThumbs(base, works, { create: thumbs });
  const when = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const all = [...warnings, ...errors];
  writeFileSync(join(base, OUT_HTML), renderHtml(works, all, when));
  writeFileSync(join(base, OUT_MD), renderMarkdown(works, all, when));
  return { works, warnings: all };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), base = resolve(args.find((a) => !a.startsWith("--")) || ROOT);
  if (!isDir(base)) { console.error(`エラー：フォルダが見つかりません：${base}`); process.exit(1); }
  const { works, warnings } = await buildIndex(base, { thumbs: !args.includes("--no-thumbs") });
  console.log(`作品インデックスを作りました：${join(base, OUT_HTML)}（${works.length}本。MP4あり ${works.filter((w) => w.mp4).length}・MP4なし ${works.filter((w) => !w.mp4).length}）`);
  console.log(`AI 用の表：${join(base, OUT_MD)}`);
  if (warnings.length) { console.log(`\n注意（${warnings.length}件）：`); for (const w of warnings) console.log("△ " + w.replace(/`/g, "")); }
}
