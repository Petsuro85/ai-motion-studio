# 実写の動画の「平らな面」（路面・床・机・壁など）を全コマで追跡し、3D を重ねるためのカメラの動きを js にする
# 使い方（motion_graphics_template フォルダで）：
#   1. 基準のコマで面の4点を測るための拡大画像を作る
#      python3 tools/track_plane.py <動画> --pick <出力フォルダ> [--ref 秒]
#   2. 測った点を calib.json に書く（書き方は docs/threejs.md の「実写に重ねる」）
#   3. 追跡してカメラの動きを書き出す
#      python3 tools/track_plane.py <動画> --calib calib.json --out <作品>/assets/camera_track.js [--to 秒] [--fov 46] [--check <確認画像.png>]
#   試験：python3 tools/track_plane.py --selftest（作った動画で、追跡とカメラの推定が合うかを確かめる）
# 必要なもの：Python 3 と opencv-python・numpy・scipy（pip install opencv-python numpy scipy）
# 時間の目安：768×432・600コマで約25分（Apple M3 Pro。動く人が多く、繰り返し模様のある動画での実測）
#
# 出力の js：window.TRACK = { fps, w, h, ref, fovY, plane, pos, quat, H }
#   plane[i]：i コマ目の画素 → 基準コマの画素（3×3。2D を面に貼るだけならこれで足りる）
#   pos[i]・quat[i]：i コマ目のカメラ（3D の世界：1＝1m、Y が上、calib の「奥」は -Z）
#   H[i]：i コマ目の画素 → そのカメラで描いた画素。カメラで表しきれない差を補い、面との接地をぴったり保つ
import argparse, json, os, sys
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter1d, median_filter

ap = argparse.ArgumentParser(description="実写の平らな面を追跡して、3D を重ねるためのカメラの動きを作る")
ap.add_argument("src", nargs="?", help="動画（MP4 など）")
ap.add_argument("--ref", type=float, help="基準のコマの秒（初期値：使う範囲の真ん中）")
ap.add_argument("--from", dest="t0", type=float, default=0, help="使う範囲の始まり（秒）")
ap.add_argument("--to", dest="t1", type=float, help="使う範囲の終わり（秒。初期値：最後まで）")
ap.add_argument("--pick", help="基準のコマの拡大画像（目盛り付き）を作るフォルダ")
ap.add_argument("--calib", help="面の4点以上の測り（calib.json）")
ap.add_argument("--fov", type=float, default=46, help="カメラの横の画角（度）。分からないときの仮の値。初期値 46")
ap.add_argument("--out", help="書き出す js（例：my_work/assets/camera_track.js）")
ap.add_argument("--check", help="追跡の確認画像（面の方眼を重ねたコマの一覧）")
ap.add_argument("--selftest", action="store_true", help="作った動画で道具を試す")
a = ap.parse_args()

def log(*s): print(*s, flush=True)

# ---------- 動画を読む ----------
def read_video(path, t0=0, t1=None):
    cap = cv2.VideoCapture(path)
    if not cap.isOpened(): sys.exit(f"エラー：動画を開けません：{path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    n0 = int(round(t0 * fps)); n1 = int(round(t1 * fps)) if t1 else None
    frames, i = [], 0
    while True:
        ok, f = cap.read()
        if not ok or (n1 is not None and i >= n1): break
        if i >= n0: frames.append(f)
        i += 1
    if len(frames) < 2: sys.exit("エラー：使える範囲のコマが2つ未満です（--from・--to を確かめてください）")
    return frames, fps, n0

# ---------- 追跡 ----------
# 結果は「i コマ目の画素 → 基準コマの画素」の 3×3（Hc[i]）。基準の四角の4点がどこに写るかで、跳ねやなめらかさを扱う
def quad(w, h): return np.float32([[w * 0.1, h * 0.28], [w * 0.9, h * 0.28], [w * 0.94, h * 0.93], [w * 0.06, h * 0.93]])
def to_pts(H, q): return cv2.perspectiveTransform(q.reshape(-1, 1, 2), np.linalg.inv(H)).reshape(-1)
def from_pts(p, q): H = cv2.getPerspectiveTransform(p.reshape(4, 2).astype(np.float32), q); return H / H[2, 2]
CRIT = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6)

def ecc(g, a_i, b_i, Hinit, scales=(0.5, 1.0)):
    """b_i コマ目の画素 → a_i コマ目の画素 を、Hinit から詰める（ECC）。失敗したら None"""
    W = np.linalg.inv(Hinit).astype(np.float32)
    for s in scales:
        S = np.diag([s, s, 1]).astype(np.float32)
        Ws = (S @ W @ np.linalg.inv(S)).astype(np.float32)
        A = cv2.resize(g[a_i], None, fx=s, fy=s) if s != 1 else g[a_i]
        B = cv2.resize(g[b_i], None, fx=s, fy=s) if s != 1 else g[b_i]
        try: _, Ws = cv2.findTransformECC(A, B, Ws, cv2.MOTION_HOMOGRAPHY, CRIT, None, 5)
        except cv2.error: return None
        W = np.linalg.inv(S) @ Ws @ S
    H = np.linalg.inv(W); return H / H[2, 2]

def track(frames, ref):
    N = len(frames); h, w = frames[0].shape[:2]; q = quad(w, h)
    g = [cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255, (0, 0), 1.5) for f in frames]
    g8 = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
    # 1. 隣のコマどうしを特徴点で追ってつなぐ（初期値。人などの動く物に引っぱられて少しずつずれる）
    def klt(a_i, b_i):
        p = cv2.goodFeaturesToTrack(g8[a_i], 1500, 0.01, 6)
        r, st, _ = cv2.calcOpticalFlowPyrLK(g8[a_i], g8[b_i], p, None, winSize=(21, 21), maxLevel=3)
        st = st.ravel() == 1
        H, _ = cv2.findHomography(p[st], r[st], cv2.RANSAC, 1.5, maxIters=4000, confidence=0.999)
        return H if H is not None else np.eye(3)
    Hc = [None] * N; Hc[ref] = np.eye(3)
    for i in range(ref + 1, N): Hc[i] = Hc[i - 1] @ klt(i, i - 1)
    for i in range(ref - 1, -1, -1): Hc[i] = Hc[i + 1] @ klt(i, i + 1)
    Hc = np.array([H / H[2, 2] for H in Hc])
    log("1/4 特徴点でつなぎました")
    # 2. 各コマを基準コマと直接合わせる（ずれが積み重ならない。ただし繰り返し模様では1つ隣に合うことがある）
    out = Hc.copy()
    for rng in (range(ref + 1, N), range(ref - 1, -1, -1)):
        for i in rng:
            j = i - 1 if i > ref else i + 1
            init = out[j] @ (np.linalg.inv(Hc[j]) @ Hc[i])   # i → j（つなぎの差）→ 基準
            init /= init[2, 2]
            r = ecc(g, ref, i, init)
            out[i] = r if r is not None else init
    log("2/4 基準のコマと直接合わせました")
    # 3. 合い具合（基準コマとの相関）で選び直す：前後のコマの答えから合わせ直した候補も作り、いちばんよく合うものを採る
    #    （繰り返し模様で1つ隣に合ったコマは、縞の端や影などが合わず相関が下がる）
    def score(H, i):
        wv = cv2.warpPerspective(g[i], H, (w, h), borderValue=-1); m = wv >= 0
        x = g[ref][m] - g[ref][m].mean(); y = wv[m] - wv[m].mean()
        return float((x * y).sum() / np.sqrt((x * x).sum() * (y * y).sum() + 1e-9))
    sc = np.array([score(H, i) for i, H in enumerate(out)])
    for sweep in range(2):
        changed = 0
        for rng in ((range(ref + 1, N), -1), (range(ref - 1, -1, -1), 1), (range(N - 2, ref, -1), 1), (range(1, ref), -1)):
            seq, side = rng
            for i in seq:
                j = i + side
                cands = []
                r = ecc(g, ref, i, out[j], scales=(1.0,)); cands.append(r)
                d = ecc(g, j, i, np.eye(3), scales=(1.0,))
                if d is not None:
                    c = out[j] @ d; c /= c[2, 2]; cands.append(c); cands.append(ecc(g, ref, i, c, scales=(1.0,)))
                for c in cands:
                    if c is None: continue
                    v = score(c, i)
                    if v > sc[i] + 1e-4: out[i], sc[i] = c, v; changed += 1
        log(f"3/4 合い具合で選び直しました（{sweep + 1}回目・{changed} 回入れ替え・相関 最低 {np.delete(sc, ref).min():.3f}）")
        if changed == 0: break
    T = np.array([to_pts(H, q) for H in out])
    M = median_filter(T, size=(9, 1), mode="nearest")
    bad = np.abs(T - M).max(1) > 2.5; bad[ref] = False
    good = np.where(~bad)[0]
    for i in np.where(bad)[0]: T[i] = [np.interp(i, good, T[good, k]) for k in range(8)]
    if bad.any(): log(f"3/4 まだ跳ねていた {int(bad.sum())} コマは前後から補いました")
    # 4. 軽くなめらかにする
    T = gaussian_filter1d(T, 1.0, axis=0, mode="nearest"); T[ref] = to_pts(np.eye(3), q)
    log(f"4/4 なめらかにしました（1コマで最も大きく動いた量 {np.abs(np.diff(T, axis=0)).max():.1f} 画素）")
    return np.array([from_pts(p, q) for p in T])

# ---------- カメラ ----------
def cameras(Hc, G_ref, K, ext):
    """面（X 右・Y 奥、m）→ 基準コマの画素 G_ref から、各コマのカメラと補いの変形を作る"""
    (x0, x1), (y0, y1) = ext
    us, vs = np.meshgrid(np.linspace(x0, x1, 9), np.linspace(y0, y1, 9))
    obj = np.stack([us.ravel(), vs.ravel(), np.zeros(81)], 1); gh = np.stack([us.ravel(), vs.ravel(), np.ones(81)])
    Gs, rv, tv, prev = [], [], [], None
    for Hi in Hc:
        G = np.linalg.inv(Hi) @ G_ref; G /= G[2, 2]; Gs.append(G)
        img = G @ gh; img = (img[:2] / img[2]).T
        if prev is None: ok, r, t = cv2.solvePnP(obj, img, K, None)
        else: ok, r, t = cv2.solvePnP(obj, img, K, None, prev[0].copy(), prev[1].copy(), True)
        prev = (r, t); rv.append(r.ravel()); tv.append(t.ravel())
    rv = gaussian_filter1d(np.array(rv), 4, axis=0, mode="nearest"); tv = gaussian_filter1d(np.array(tv), 4, axis=0, mode="nearest")
    G2T = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])   # 面(X,Y,上) → 3D の世界(X,Y上,Z)
    pos, quat, Hres = [], [], []
    for i in range(len(Hc)):
        R, _ = cv2.Rodrigues(rv[i]); t = tv[i]
        if (-R.T @ t)[2] < 0: sys.exit("エラー：カメラが面の下になりました。calib.json の点の順番（右・奥の向き）を確かめてください")
        Gp = K @ np.column_stack([R[:, 0], R[:, 1], t])
        M = Gp @ np.linalg.inv(Gs[i]); M /= M[2, 2]
        B = np.column_stack([G2T @ R[0], G2T @ (-R[1]), G2T @ (-R[2])])
        pos.append(G2T @ (-R.T @ t)); quat.append(rot_to_quat(B)); Hres.append(M)
    return pos, quat, Hres, Gs

def rot_to_quat(B):
    tr = B.trace()
    if tr > 0:
        s = np.sqrt(tr + 1) * 2; return [(B[2, 1] - B[1, 2]) / s, (B[0, 2] - B[2, 0]) / s, (B[1, 0] - B[0, 1]) / s, s / 4]
    k = int(np.argmax(np.diag(B)))
    if k == 0: s = np.sqrt(1 + B[0, 0] - B[1, 1] - B[2, 2]) * 2; return [s / 4, (B[0, 1] + B[1, 0]) / s, (B[0, 2] + B[2, 0]) / s, (B[2, 1] - B[1, 2]) / s]
    if k == 1: s = np.sqrt(1 + B[1, 1] - B[0, 0] - B[2, 2]) * 2; return [(B[0, 1] + B[1, 0]) / s, s / 4, (B[1, 2] + B[2, 1]) / s, (B[0, 2] - B[2, 0]) / s]
    s = np.sqrt(1 + B[2, 2] - B[0, 0] - B[1, 1]) * 2; return [(B[0, 2] + B[2, 0]) / s, (B[1, 2] + B[2, 1]) / s, s / 4, (B[1, 0] - B[0, 1]) / s]

def anisotropy(M, w, h):
    p = np.array([w / 2, h * 0.6, 1.]); q = M @ p; q /= q[2]
    J = np.array([[M[0, 0] - q[0] * M[2, 0], M[0, 1] - q[0] * M[2, 1]], [M[1, 0] - q[1] * M[2, 0], M[1, 1] - q[1] * M[2, 1]]]) / (M[2] @ p)
    s = np.linalg.svd(J, compute_uv=False); return s[0] / s[1]

# ---------- 確認画像 ----------
def check_image(frames, Gs, ext, path, picks=6):
    (x0, x1), (y0, y1) = ext; N = len(frames)
    idx = sorted(set(int(round(k * (N - 1) / (picks - 1))) for k in range(picks)))
    tiles = []
    for i in idx:
        f = frames[i].copy(); G = Gs[i]
        P = lambda u, v: tuple(int(round(c)) for c in ((G @ [u, v, 1.])[:2] / (G @ [u, v, 1.])[2]))
        for u in np.arange(np.floor(x0), x1 + 1e-6, 1.0): cv2.line(f, P(u, y0), P(u, y1), (255, 0, 255), 1, cv2.LINE_AA)
        for v in np.arange(np.floor(y0), y1 + 1e-6, 1.0): cv2.line(f, P(x0, v), P(x1, v), (0, 255, 255), 1, cv2.LINE_AA)
        cv2.putText(f, f"{i}", (8, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 255), 2)
        tiles.append(f)
    while len(tiles) % 2: tiles.append(np.zeros_like(tiles[0]))
    cv2.imwrite(path, np.vstack([np.hstack(tiles[k:k + 2]) for k in range(0, len(tiles), 2)]))

def pick_images(frame, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    h, w = frame.shape[:2]; cv2.imwrite(os.path.join(out_dir, "ref_full.png"), frame)
    sc = max(2, int(round(1536 / w)))
    for r in range(2):
        for c in range(2):
            x0, y0 = c * w // 2, r * h // 2
            im = cv2.resize(frame[y0:y0 + h // 2, x0:x0 + w // 2], None, fx=sc, fy=sc, interpolation=cv2.INTER_CUBIC)
            step = 10
            for x in range((x0 // step + 1) * step, x0 + w // 2, step):
                X = (x - x0) * sc; big = x % 50 == 0
                cv2.line(im, (X, 0), (X, 20 if big else 8), (0, 0, 255), 1)
                if big: cv2.putText(im, str(x), (X + 2, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1)
            for y in range((y0 // step + 1) * step, y0 + h // 2, step):
                Y = (y - y0) * sc; big = y % 50 == 0
                cv2.line(im, (0, Y), (20 if big else 8, Y), (0, 0, 255), 1)
                if big: cv2.putText(im, str(y), (22, Y + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1)
            cv2.imwrite(os.path.join(out_dir, f"ref_zoom_{r}{c}.png"), im)
    log(f"完成：{out_dir}（ref_full.png と、目盛り付きの拡大 ref_zoom_00〜11.png。目盛りは元の画素）")

# ---------- 書き出し ----------
def write_js(path, d):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    r = lambda v, n: [round(float(x), n) for x in np.ravel(v)]
    body = {"fps": d["fps"], "w": d["w"], "h": d["h"], "ref": d["ref"], "fovY": round(d["fovY"], 4),
            "plane": [r(H, 7) for H in d["plane"]], "pos": [r(p, 5) for p in d["pos"]], "quat": [r(q, 6) for q in d["quat"]], "H": [r(H, 7) for H in d["H"]]}
    with open(path, "w", encoding="utf-8") as fp:
        fp.write("// tools/track_plane.py で作った実写のカメラの動き（書き方は docs/threejs.md の「実写に重ねる」）\n")
        fp.write("window.TRACK = " + json.dumps(body, separators=(",", ":")) + ";\n")
    log(f"完成：{path}（{len(d['pos'])}コマ・{os.path.getsize(path) / 1048576:.1f} MB）")

def run(frames, fps, calib, fov, ref=None):
    N = len(frames); h, w = frames[0].shape[:2]
    ref = N // 2 if ref is None else ref
    Hc = track(frames, ref)
    img = np.float32(calib["image"]); gnd = np.float32(calib["ground"])
    if len(img) < 4 or len(img) != len(gnd): sys.exit("エラー：calib.json の image と ground は同じ数（4点以上）にしてください")
    G_ref, _ = cv2.findHomography(gnd, img, 0)
    F = w / 2 / np.tan(np.radians(fov) / 2); K = np.array([[F, 0, w / 2], [0, F, h / 2], [0, 0, 1.]])
    ext = calib.get("extent") or [[float(gnd[:, 0].min()), float(gnd[:, 0].max())], [float(gnd[:, 1].min()), float(gnd[:, 1].max())]]
    pos, quat, Hres, Gs = cameras(Hc, G_ref, K, ext)
    an = max(anisotropy(M, w, h) for M in Hres)
    log(f"カメラの高さ {min(p[1] for p in pos):.2f}〜{max(p[1] for p in pos):.2f} m ／ 補いの変形のゆがみ 最大 {an:.2f}（1.15 以下なら立体のゆがみは目立たない）")
    return dict(fps=fps, w=w, h=h, ref=ref, fovY=float(np.degrees(2 * np.arctan(h / 2 / F))), plane=Hc, pos=pos, quat=quat, H=Hres, Gs=Gs, ext=ext)

# ---------- 試験 ----------
def selftest():
    rng = np.random.default_rng(3); W_, H_ = 640, 360
    # 面の模様：縞（繰り返し）と点。X -6〜6m・Y -2〜18m を 1m=40px で描く
    tex = np.full((800, 480, 3), 70, np.uint8)
    for k in range(13): cv2.rectangle(tex, (int((k * 0.9 + 0.2) * 40), 40), (int((k * 0.9 + 0.66) * 40), 700), (235, 235, 235), -1)
    for _ in range(400): cv2.circle(tex, (int(rng.uniform(0, 480)), int(rng.uniform(0, 800))), 2, (int(rng.uniform(0, 255)),) * 3, -1)
    T2G = np.array([[1 / 40, 0, -6], [0, -1 / 40, 18], [0, 0, 1.]])   # 模様の画素 → 面(m)。上が奥
    F = W_ / 2 / np.tan(np.radians(46) / 2); K = np.array([[F, 0, W_ / 2], [0, F, H_ / 2], [0, 0, 1.]])
    frames, truth = [], []
    for i in range(90):
        a = np.radians(-8 + 16 * i / 89); hgt = 8 + 1.5 * np.sin(i / 89 * np.pi)
        C = np.array([np.sin(a) * 12, -np.cos(a) * 12 + 4, hgt]); tgt = np.array([0, 5, 0.])
        z = tgt - C; z /= np.linalg.norm(z); x = np.cross(z, [0, 0, 1.]); x /= np.linalg.norm(x); y = np.cross(z, x)
        R = np.stack([x, y, z]); t = -R @ C
        G = K @ np.column_stack([R[:, 0], R[:, 1], t])
        f = cv2.warpPerspective(tex, G @ T2G, (W_, H_), borderValue=(40, 40, 40))
        for k in range(25):   # 動く人の代わりの丸
            cx = (rng.uniform(0, W_) + i * 3 * (1 if k % 2 else -1)) % W_
            cv2.circle(f, (int(cx), int(rng.uniform(0, H_))), 9, (20, 30, 160), -1)
        frames.append(f); truth.append((G, C))
    ref = 45; Gr = truth[ref][0]
    pts = np.array([[-4.0, 0.0], [4.0, 0.0], [4.0, 10.0], [-4.0, 10.0]])
    img = [(Gr @ [u, v, 1.])[:2] / (Gr @ [u, v, 1.])[2] for u, v in pts]
    d = run(frames, 30, {"image": [list(map(float, p)) for p in img], "ground": pts.tolist()}, 46, ref)
    err = 0
    for i in (0, 20, 70, 89):
        G = truth[i][0]
        for u, v in [(-3, 1), (3, 1), (0, 8)]:
            p = G @ [u, v, 1.]; p = p[:2] / p[2]
            q = d["Gs"][i] @ [u, v, 1.]; q = q[:2] / q[2]
            err = max(err, float(np.abs(p - q).max()))
    herr = max(abs(d["pos"][i][1] - truth[i][1][2]) for i in (0, 45, 89))
    ok = err < 1.5 and herr < 0.3
    log(f"試験：面のずれ 最大 {err:.2f} 画素（1.5 未満で合格）／カメラの高さのずれ 最大 {herr:.2f} m（0.3 未満で合格）→ {'合格' if ok else '不合格'}")
    sys.exit(0 if ok else 1)

if a.selftest: selftest()
if not a.src: ap.error("動画を指定してください")
frames, fps, n0 = read_video(a.src, a.t0, a.t1)
ref = int(round(a.ref * fps)) - n0 if a.ref is not None else len(frames) // 2
if not 0 <= ref < len(frames): sys.exit("エラー：--ref が使う範囲の外です")
if a.pick: pick_images(frames[ref], a.pick)
if a.calib:
    with open(a.calib, encoding="utf-8") as fp: calib = json.load(fp)
    if not a.out: sys.exit("エラー：--out（書き出す js）を指定してください")
    d = run(frames, fps, calib, a.fov, ref)
    write_js(a.out, d)
    if a.check: check_image(frames, d["Gs"], d["ext"], a.check); log(f"確認画像：{a.check}（方眼が面の模様からずれていないか目で見る）")
elif not a.pick: ap.error("--pick か --calib を指定してください")
