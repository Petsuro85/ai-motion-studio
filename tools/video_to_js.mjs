// 動画（MP4 / WebM）や音（MP3 / WAV / M4A / OGG）を、HTML をダブルクリックで開いても読める js（base64）にする（Windows / Mac 共通）
// 使い方：node tools/video_to_js.mjs <動画・音のファイル> [出力する js] [名前]
//   例：node tools/video_to_js.mjs my_work/assets/dance.mp4
//       → my_work/assets/dance_video.js ができる。HTML では window.VIDEO_B64["dance"] で読める
//   例：node tools/video_to_js.mjs my_work/assets/pop.mp3
//       → my_work/assets/pop_audio.js ができる。HTML では window.AUDIO_B64["pop"]（ひな形の loadSound("pop")）で読める
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, extname, join, dirname } from "node:path";

const [src, out0, name0] = process.argv.slice(2);
if (!src || !existsSync(src)) {
  console.error("エラー：動画か音のファイルを指定してください（例：node tools/video_to_js.mjs my_work/assets/dance.mp4）");
  process.exit(1);
}
const ext = extname(src).toLowerCase();
const video = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm" }[ext];
const audio = { ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg" }[ext];
if (!video && !audio) { console.error("エラー：動画は MP4 か WebM、音は MP3・WAV・M4A・OGG にしてください（MOV などは先に変換する）"); process.exit(1); }
const kind = video ? "VIDEO" : "AUDIO", mime = video || audio;

const name = name0 || basename(src, extname(src));
const out = out0 || join(dirname(src), name + (video ? "_video.js" : "_audio.js"));
const b64 = readFileSync(src).toString("base64");
writeFileSync(out, `window.${kind}_B64 = window.${kind}_B64 || {};\n` +
  `window.${kind}_B64[${JSON.stringify(name)}] = { mime: ${JSON.stringify(mime)}, data: "${b64}" };\n`);
const mb = b64.length / 1048576;
console.log(`完成：${out}（名前「${name}」・${mb.toFixed(1)} MB）`);
if (mb > 30) console.log("注意：大きいので HTML の読み込みが遅くなります。短く切るか、小さくしてから変換してください");
