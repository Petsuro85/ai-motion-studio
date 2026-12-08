// 文字のパス：scene.json の textPaths に書いた文言を、書体（fonts/ の woff2・woff）から1文字ずつのパスにして
// <作品>/assets/text_paths.js（window.TEXT_PATHS）に書く（Windows / Mac 共通）
// 使い方：ふだんは node tools/validate.mjs <作品名> が一緒に作り直す。単独では node tools/text_paths.mjs <作品名>
//
// scene.json の書き方（使い方は docs/motion.md の「文字をパスにする」）
//   "textPaths": [{ "key": "title", "font": "Noto Sans JP", "weight": 900, "size": 160, "letterSpacing": 0, "lineHeight": 1.3 }]
//   key は scene.text の名前。文言の中の \n で改行（自動の折り返しはしない）
// TEXT_PATHS.<key> = { text, font, weight, size, letterSpacing, lineHeight,
//                      lines: [{ y, width, glyphs: [{ ch, x, adv, d }] }] }
//   y：1行目のベースラインから、その行のベースラインまで（px）。x：行の左端から、その文字の原点まで（px）
//   d：文字の原点（左端・ベースライン）を (0, 0) にした SVG のパス。new Path2D(d) で描ける。空白は ""
// - 文言や textPaths を変えたのに作り直していないと、書き出し・確認の道具が止まる（古い文字で MP4 を作らない）
// - 文字と文字の間隔の調整（カーニング）は、同じ分割ファイルに入っている文字どうしだけ効く
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const VERSION = 1;
export const OUT = join("assets", "text_paths.js");
export const FONTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "fonts");

// fonts.css から、書体・太さ・ファイル・入っている文字の範囲（unicode-range）を読む
const facesCache = new Map();
function faces(fontsDir) {
  if (facesCache.has(fontsDir)) return facesCache.get(fontsDir);
  const css = readFileSync(join(fontsDir, "fonts.css"), "utf8");
  const range = (r) => { const [a, z] = r.trim().replace(/^U\+/i, "").split("-"); return [parseInt(a.replace(/\?/g, "0"), 16), parseInt((z ?? a).replace(/\?/g, "F"), 16)]; };
  const list = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, b]) => ({
    family: (b.match(/font-family:\s*['"]?([^;'"]+)/) || [])[1], weight: +(b.match(/font-weight:\s*(\d+)/) || [])[1],
    url: (b.match(/url\(['"]?([^)'"]+)/) || [])[1], ranges: ((b.match(/unicode-range:\s*([^;]+)/) || [])[1] || "U+0-10FFFF").split(",").map(range),
  }));
  facesCache.set(fontsDir, list);
  return list;
}
const faceFor = (fontsDir, family, weight, ch) => {
  const cp = ch.codePointAt(0);
  return faces(fontsDir).find((f) => f.family === family && f.weight === weight && f.ranges.some(([a, z]) => cp >= a && cp <= z));
};

// textPaths の中身を確かめる（作る前に。scene.mjs の確認からも呼ぶ）
export function checkTextPaths(data, fontsDir = FONTS_DIR) {
  const errors = [], seen = new Set();
  (data.textPaths || []).forEach((s, i) => {
    const at = `scene.textPaths[${i}]`;
    if (seen.has(s.key)) errors.push(`${at}.key：「${s.key}」が2回あります`);
    seen.add(s.key);
    const text = data.text?.[s.key];
    if (typeof text !== "string") { errors.push(`${at}.key：scene.text に「${s.key}」がありません`); return; }
    if (!faces(fontsDir).some((f) => f.family === s.font && f.weight === s.weight)) { errors.push(`${at}：${s.font} の太さ ${s.weight} は fonts/ に入っていません`); return; }
    const missing = [...new Set([...text].filter((ch) => ch !== "\n" && !faceFor(fontsDir, s.font, s.weight, ch)))];
    if (missing.length) errors.push(`${at}：「${missing.join("")}」は ${s.font} ${s.weight} に入っていません（文言か書体を変えてください）`);
  });
  return errors;
}

// 文言と設定から決まる印。作ったファイルに書いておき、合わなければ「古い」と分かる
export function textPathsSignature(data) {
  const specs = data.textPaths || [];
  return createHash("sha1").update(JSON.stringify({ v: VERSION, specs, texts: specs.map((s) => data.text?.[s.key]) })).digest("hex").slice(0, 12);
}
export function readSignature(dir) {
  const f = join(dir, OUT);
  return existsSync(f) ? (readFileSync(f, "utf8").match(/^\/\/ signature: ([0-9a-f]+)/m) || [])[1] || null : null;
}
// 作品の text_paths.js が scene.json と合っているか（textPaths がなければ確かめない）
export function staleTextPaths(dir, data) {
  if (!data.textPaths?.length) return null;
  return readSignature(dir) === textPathsSignature(data) ? null
    : `assets/text_paths.js（文字のパス）が scene.json の文言・textPaths と合っていません。node tools/validate.mjs <作品名> で作り直してください`;
}

const r2 = (v) => Math.round(v * 100) / 100;
// opentype.js 2.0.0 の toPathData は、小数の部分がごく小さい数（例 63.00000000000001。小数の部分 1.4e-14）を
// 文字にすると NaN を書く（丸めで小数の部分を "1.4e-14e+2" という文字にして読むため）。ブラウザはそこから先の形を描かない。
// その数だけ整数に寄せてから toPathData に渡す。丸めた結果は opentype.js と同じ（ほかの数は1つも変えない）。
// opentype.js の新しい版で直ったら、toPathData(2) をそのまま使ってよい（tests/text_paths.test.mjs の確認が通ること）
const TINY = 1e-6;   // これより小さい小数の部分は、文字にすると指数の書き方（e-）になる
export function pathData(path) {
  for (const c of path.commands) for (const key of ["x", "y", "x1", "y1", "x2", "y2"]) {
    const v = c[key];
    if (typeof v === "number" && v - Math.floor(v) > 0 && v - Math.floor(v) < TINY) c[key] = Math.floor(v);
  }
  return path.toPathData(2);
}
export async function buildTextPaths(data, fontsDir = FONTS_DIR) {
  const errors = checkTextPaths(data, fontsDir);
  if (errors.length) throw new Error(errors.join("\n"));
  const req = createRequire(import.meta.url), opentype = req("opentype.js"), wawoff2 = req("wawoff2");
  const fonts = new Map();
  const fontOf = async (face) => {
    if (!fonts.has(face.url)) {
      const buf = readFileSync(join(fontsDir, face.url)), raw = face.url.endsWith(".woff2") ? await wawoff2.decompress(buf) : buf;
      fonts.set(face.url, opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)));
    }
    return fonts.get(face.url);
  };
  const out = {};
  for (const s of data.textPaths || []) {
    const text = data.text[s.key], ls = s.letterSpacing ?? 0, lh = s.lineHeight ?? 1.3;
    const res = { text, font: s.font, weight: s.weight, size: s.size, letterSpacing: ls, lineHeight: lh, lines: [] };
    for (const [i, line] of text.split("\n").entries()) {
      let x = 0, prev = null; const glyphs = [];
      for (const ch of line) {
        const font = await fontOf(faceFor(fontsDir, s.font, s.weight, ch)), k = s.size / font.unitsPerEm, g = font.charToGlyph(ch);
        if (g.index === 0 && !/\s/.test(ch)) throw new Error(`scene.textPaths（${s.key}）：「${ch}」の形が ${s.font} ${s.weight} にありません`);
        if (prev && prev.font === font) x += font.getKerningValue(prev.g, g) * k;
        const d = pathData(g.getPath(0, 0, s.size));
        if (/NaN|Infinity/.test(d)) throw new Error(`scene.textPaths（${s.key}）：「${ch}」の形を数にできませんでした（${s.font} ${s.weight}）`);
        glyphs.push({ ch, x: r2(x), adv: r2(g.advanceWidth * k), d });
        x += g.advanceWidth * k + ls; prev = { font, g };
      }
      res.lines.push({ y: r2(i * s.size * lh), width: r2(glyphs.length ? x - ls : 0), glyphs });
    }
    out[s.key] = res;
  }
  return out;
}

// 作品の assets/text_paths.js を作り直す（textPaths がない作品では何もしない）。変わったら true
export async function writeTextPaths(dir, data, fontsDir = FONTS_DIR) {
  if (!data.textPaths?.length) return false;
  const body = `// 自動生成（文字のパス。tools/text_paths.mjs）。直接編集しない。文言は scene.json を直して node tools/validate.mjs で作り直す\n` +
    `// signature: ${textPathsSignature(data)}\nwindow.TEXT_PATHS = ${JSON.stringify(await buildTextPaths(data, fontsDir))};\n`;
  const f = join(dir, OUT);
  if (existsSync(f) && readFileSync(f, "utf8") === body) return false;
  mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body);
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { root } = await import("./scene.mjs");
  const name = process.argv[2];
  if (!name) { console.log("使い方：node tools/text_paths.mjs <作品名>（ふだんは validate.mjs が一緒に作る）"); process.exit(1); }
  try {
    const dir = resolve(root, name), data = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
    if (!data.textPaths?.length) { console.log("scene.json に textPaths がないので、作るものはありません"); process.exit(0); }
    console.log((await writeTextPaths(dir, data)) ? `作りました：${name}/${OUT.replace(/\\/g, "/")}` : "変わっていません");
    const html = existsSync(join(dir, "index.html")) ? readFileSync(join(dir, "index.html"), "utf8") : "";
    if (!html.includes('src="assets/text_paths.js"')) console.log('index.html の scene_data.js の後に <script src="assets/text_paths.js"></script> を足してください');
  } catch (e) { console.error("エラー：" + e.message); process.exit(1); }
}
