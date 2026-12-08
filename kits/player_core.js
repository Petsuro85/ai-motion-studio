cv.width = W; cv.height = H;
// 作品の全体がウィンドウに収まる大きさで表示する（縦横どちらがはみ出しても縮める）
function fit() { const s = Math.min(innerWidth / W, innerHeight / H); cv.style.width = `${W * s}px`; cv.style.height = `${H * s}px`; }
fit(); addEventListener("resize", fit);
const img = {};
const q = new URLSearchParams(location.search), still = q.get("t");
const playBtn = document.getElementById("play"), seek = document.getElementById("seek"), timeOut = document.getElementById("time");
seek.max = DURATION; seek.step = 1 / FPS;

// 音のファイル（tools/video_to_js.mjs で js にしたもの）を AudioBuffer にする。load の中で使う
async function loadSound(name) {
  const src = window.AUDIO_B64 && window.AUDIO_B64[name];
  if (!src) throw new Error(`音「${name}」の js が読み込まれていません`);
  const bytes = Uint8Array.from(atob(src.data), (c) => c.charCodeAt(0));
  return new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer);
}

// 設定の値を確かめる（MP4 は幅・高さが偶数、長さはコマ数が整数でないと、指定どおりにならない）
function checkSettings() {
  const frames = DURATION * FPS;
  if (!(Number.isInteger(W) && Number.isInteger(H) && W > 0 && H > 0 && W % 2 === 0 && H % 2 === 0)) throw new Error(`W・H は偶数の整数にしてください（今：${W}×${H}）`);
  if (!(Number.isInteger(FPS) && FPS > 0)) throw new Error(`FPS は整数にしてください（今：${FPS}）`);
  if (!(DURATION > 0 && Math.abs(frames - Math.round(frames)) < 1e-6)) throw new Error(`DURATION × FPS がコマ数（整数）になるようにしてください（今：${DURATION}秒 × ${FPS} = ${frames}）`);
}
// 書体は、指定した太さそのものが読み込めたかまで確かめる（近い太さで代わりに描かれるのを防ぐ）
async function loadFont(f, w) {
  const faces = await document.fonts.load(`${w} 40px "${f}"`, TEXT).catch(() => []);
  const ok = faces.some((x) => { const [a, b = a] = String(x.weight).split(" ").map(Number); return w >= a && w <= b; });
  if (!ok) throw new Error(`書体を読み込めませんでした：${f} ${w}`);
}
const missing = [];   // 読み込めなかった画像（仮の表示になっているもの）
const ready = Promise.resolve().then(checkSettings).then(() => Promise.all([
  ...Object.entries(FONTS).flatMap(([f, ws]) => ws.map((w) => loadFont(f, w))),
  ...Object.entries(IMAGES).map(([k, src]) => new Promise((ok) => {
    const i = new Image(); i.onload = () => { img[k] = i; ok(); }; i.onerror = () => { img[k] = null; missing.push(`${k}（${src}）`); ok(); }; i.src = src;
  })),
])).then(() => load((msg) => { playBtn.textContent = msg; }))
  .catch((e) => { playBtn.textContent = "読み込みに失敗しました：" + e.message; throw e; });

let t = 0;
function renderAt(s) { t = Math.min(Math.max(s, 0), DURATION); render(t); seek.value = t; timeOut.value = `${t.toFixed(2)} / ${DURATION.toFixed(2)} s`; }

window.__motion = { duration: DURATION, fps: FPS, fonts: Object.keys(FONTS), ready, renderAt, buildAudio, missing };

// 再生：音は書き出しと同じ方法（OfflineAudioContext）で作り、途中からでも同じ位置で鳴らす
let ac = null, audioBuf = null, src = null, playing = false, starting = false, startT = 0, startAc = 0;
function prepareAudio() {
  const sr = 48000, off = new OfflineAudioContext(2, Math.ceil(DURATION * sr), sr);
  buildAudio(off, 0); return off.startRendering();
}
async function play() {
  if (playing || starting || playBtn.disabled) return;   // 連打しても1回だけ始める
  starting = true;
  try {
    if (t >= DURATION) t = 0;
    ac ??= new AudioContext(); await ac.resume();
    const s = ac.createBufferSource(); s.buffer = audioBuf; s.connect(ac.destination);
    startT = t; startAc = ac.currentTime; s.start(startAc, startT);
    src = s; playing = true; playBtn.textContent = "❚❚ 止める"; requestAnimationFrame(tick); wake();
  } catch (e) { playBtn.textContent = "再生できませんでした：" + e.message; }
  finally { starting = false; }
}
function stop() {
  if (src) { src.stop(); src = null; }
  if (playing) { playing = false; playBtn.textContent = "▶ 再生"; wake(); }
}
// 確認用の帯：マウス・キーを使うと現れ、再生中は2秒たつと消える（止めているとき・帯の上にマウスがあるときは消さない）
let idleTimer = 0, overUi = false;
function wake() {
  document.body.classList.remove("idle"); clearTimeout(idleTimer);
  if (playing) idleTimer = setTimeout(() => { if (playing && !overUi) document.body.classList.add("idle"); }, 2000);
}
["mousemove", "mousedown", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, wake));
const uiBar = document.getElementById("ui");
uiBar.addEventListener("mouseenter", () => { overUi = true; });
uiBar.addEventListener("mouseleave", () => { overUi = false; wake(); });
const toggle = () => (playing ? stop() : play());
function tick() {
  if (!playing) return;
  const now = startT + ac.currentTime - startAc;
  if (now >= DURATION) { renderAt(DURATION); stop(); return; }
  renderAt(now); requestAnimationFrame(tick);
}

ready.then(async () => {
  if (still !== null) { document.body.classList.add("still"); renderAt(Number(still)); return; }
  renderAt(0);
  if (missing.length) document.getElementById("warn").textContent = "仮の表示：" + missing.join("、");
  seek.oninput = () => { stop(); renderAt(Number(seek.value)); };
  // キー操作はスライダーを選んでいるときも同じにする（ブラウザ標準の動きは止めて、二重に動かないようにする）
  addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 1 : 1 / FPS;
    if (e.code === "Space") { if (e.target === playBtn) return; e.preventDefault(); toggle(); }   // ボタンを選んでいるときは、ボタンの標準の動き（クリック）に任せる
    else if (e.code === "ArrowRight") { e.preventDefault(); stop(); renderAt(t + step); }
    else if (e.code === "ArrowLeft") { e.preventDefault(); stop(); renderAt(t - step); }
  });
  playBtn.onclick = (e) => { if (e.detail !== 0) playBtn.blur(); toggle(); };   // マウスで押したときは選択を外す（Enter・スペースで押したときは選んだまま）
  playBtn.textContent = "音を準備中…";   // 最初の再生で待たないよう、音は先に作っておく
  try { audioBuf = await prepareAudio(); }
  catch (e) { playBtn.textContent = "音の準備に失敗しました：" + e.message; return; }
  playBtn.disabled = false; playBtn.textContent = "▶ 再生";
}).catch((e) => { if (!playBtn.textContent.includes("失敗")) playBtn.textContent = "エラー：" + e.message; });
