# 動画の背景を AI で消して、透明付きの WebM（VP9）と、HTML 用の js（base64）を作る
# 使い方（motion_graphics_template フォルダで）：
#   python3 tools/make_alpha.py <動画ファイル> [--out-dir 出力先] [--name 名前] [--human-head] [--work 作業用フォルダ]
#   例：python3 tools/make_alpha.py ../my_work/assets/dance.mp4 --human-head
#       → ../my_work/assets/dance_alpha.webm と dance_alpha_video.js ができる。HTML では window.VIDEO_B64["dance_alpha"] で読める
# 必要なもの：Python 3 と rembg・numpy・Pillow（pip install "rembg[cpu]" numpy pillow）、npm install で入る ffmpeg
#   初回は AI のモデルを自動でダウンロードする（birefnet-general-lite 約 224MB、--human-head のとき u2net_human_seg 約 176MB）
# 時間の目安：1コマ約4秒（Apple M3 Pro・CPU）。5秒・24fps の動画（120コマ）で約8分
import argparse, base64, os, re, shutil, subprocess, sys, tempfile, time
import numpy as np
from PIL import Image
from rembg import new_session, remove

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser(description="動画の背景を消して透明付き WebM にする")
ap.add_argument("src", help="元の動画（MP4 など）")
ap.add_argument("--out-dir", help="出力先（初期値：元の動画と同じフォルダ）")
ap.add_argument("--name", help="出力の名前（初期値：<元の名前>_alpha）")
ap.add_argument("--model", default="birefnet-general-lite", help="背景を消す AI モデル（初期値：birefnet-general-lite）")
ap.add_argument("--human-head", action="store_true",
                help="人物・キャラクターの頭（上 20〜26%%）だけ人物用モデル u2net_human_seg も重ねて、頭の穴をふさぐ")
ap.add_argument("--crf", type=int, default=28, help="WebM の画質（小さいほどきれいで重い。初期値 28）")
ap.add_argument("--work", help="途中の PNG を置くフォルダ（初期値：一時フォルダ。終わったら消す）")
a = ap.parse_args()

def find_ffmpeg():
    if os.environ.get("FFMPEG_PATH"): return os.environ["FFMPEG_PATH"]
    p = os.path.join(ROOT, "node_modules", "ffmpeg-static", "ffmpeg.exe" if os.name == "nt" else "ffmpeg")
    return p if os.path.exists(p) else (shutil.which("ffmpeg") or sys.exit("エラー：ffmpeg が見つかりません。motion_graphics_template で npm install を実行してください"))

FF = find_ffmpeg()
src = os.path.abspath(a.src)
if not os.path.exists(src): sys.exit(f"エラー：動画が見つかりません：{src}")
out_dir = os.path.abspath(a.out_dir or os.path.dirname(src)); os.makedirs(out_dir, exist_ok=True)
name = a.name or os.path.splitext(os.path.basename(src))[0] + "_alpha"
work = a.work or tempfile.mkdtemp(prefix="make_alpha_")
for d in ["src", "out"]: os.makedirs(os.path.join(work, d), exist_ok=True)

# 1. 元の動画の速さ（fps）を調べ、1コマずつ PNG にする
info = subprocess.run([FF, "-hide_banner", "-i", src], capture_output=True, text=True).stderr
m = re.search(r"(\d+(?:\.\d+)?) tbr", info) or re.search(r"(\d+(?:\.\d+)?) fps", info)
fps = round(float(m.group(1))) if m else 24
subprocess.run([FF, "-loglevel", "error", "-y", "-i", src, "-vsync", "0", os.path.join(work, "src", "f%04d.png")], check=True)
fs = sorted(f for f in os.listdir(os.path.join(work, "src")) if f.endswith(".png"))
print(f"{len(fs)} コマ・{fps}fps。背景を消します（1コマ数秒かかります）", flush=True)

# 2. 背景を消す（色は元のコマ、透明度だけ AI の結果を使う）
main_s = new_session(a.model)
human_s = new_session("u2net_human_seg") if a.human_head else None
frames, t0 = [], time.time()
for i, f in enumerate(fs):
    img = Image.open(os.path.join(work, "src", f))
    rgb = np.array(img.convert("RGB")).astype(np.float32)
    ab = np.array(remove(img, session=main_s, only_mask=True).convert("L")).astype(np.float32) / 255
    al = ab
    if human_s is not None:
        # 背景と似た色の部分（白い帽子・被り物など）は消えて穴があきやすい。頭の部分だけ人物用モデルと重ねてふさぐ
        ah = np.array(remove(img, session=human_s, only_mask=True).convert("L")).astype(np.float32) / 255
        rows = np.where((ab > 0.5).sum(1) > 3)[0]
        if len(rows):
            top, hh = rows.min(), rows.max() - rows.min()
            y = np.arange(ab.shape[0])[:, None]
            w = np.clip((top + 0.26 * hh - y) / max(1, 0.06 * hh), 0, 1)
            al = np.maximum(ab, ah * w)
    al = al.copy(); al[al < 0.04] = 0
    # 3. ふちに残った背景の色を取り除く（半透明の所の色から、背景の色の分を引く）
    bgpx = rgb[ab < 0.01]
    out = rgb.copy()
    if len(bgpx):
        B = np.median(bgpx, axis=0)
        semi = (al > 0.02) & (al < 0.98)
        out[semi] = np.clip((rgb[semi] - (1 - al[semi, None]) * B) / al[semi, None], 0, 255)
    frames.append(np.dstack([out, al * 255]).astype(np.uint8))
    if i % 10 == 0:
        el = time.time() - t0; print(f"  {i + 1}/{len(fs)}（あと約 {el / (i + 1) * (len(fs) - i - 1) / 60:.0f} 分）", flush=True)

# 4. 全コマで透明でない範囲を合わせた四角で切り抜く（コマごとに切ると、動く範囲が保てない）
union = np.zeros(frames[0].shape[:2], bool)
for fr in frames: union |= fr[..., 3] > 8
if not union.any(): sys.exit("エラー：どのコマにも人物などが見つかりませんでした（--model を変えて試してください）")
ys, xs = np.where(union); pad = 12
x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
x1, y1 = min(union.shape[1], xs.max() + pad + 1), min(union.shape[0], ys.max() + pad + 1)
cw, ch = (x1 - x0) // 2 * 2, (y1 - y0) // 2 * 2
for f, fr in zip(fs, frames):
    fr = fr.copy(); fr[..., 3][fr[..., 3] < 10] = 0
    Image.fromarray(fr[y0:y0 + ch, x0:x0 + cw]).save(os.path.join(work, "out", f))

# 5. 透明付き WebM（VP9・yuva420p）と、HTML 用の js にする
webm = os.path.join(out_dir, name + ".webm")
subprocess.run([FF, "-loglevel", "error", "-y", "-framerate", str(fps), "-i", os.path.join(work, "out", "f%04d.png"),
                "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", str(a.crf), "-row-mt", "1", "-auto-alt-ref", "0",
                "-metadata:s:v:0", "alpha_mode=1", webm], check=True)
js = os.path.join(out_dir, name + "_video.js")
with open(webm, "rb") as r, open(js, "w") as w:
    w.write("window.VIDEO_B64 = window.VIDEO_B64 || {};\n")
    w.write(f'window.VIDEO_B64["{name}"] = {{ mime: "video/webm", data: "{base64.b64encode(r.read()).decode()}" }};\n')
if not a.work: shutil.rmtree(work, ignore_errors=True)
print(f"完成：{webm}\n      {js}\n切り抜き x{x0} y{y0} {cw}×{ch}・{len(fs)} コマ・{fps}fps・{(time.time() - t0) / 60:.1f} 分")
print("暗い色の上に重ねて、白い部分や髪の毛に穴があいていないか確かめてください（穴があれば --human-head を付けて作り直す）")
