"""Нарезка дорог, мостов и фонаря Voxelia из листов ChatGPT (art/_incoming) в спрайты public/sprites/<сезон>/."""
import sys, json, os
import numpy as np
from PIL import Image

ART, OUT = sys.argv[1], sys.argv[2]
TW, TH = 64, 32
SS = 6  # суперсэмплинг на пиксель

def load(name):
    return np.array(Image.open(os.path.join(ART, name)).convert('RGBA')).astype(np.float32) / 255.0

def sample(img, x, y):
    """Ближайший пиксель источника; вне картинки — прозрачно."""
    h, w = img.shape[:2]
    xi = np.floor(x).astype(int); yi = np.floor(y).astype(int)
    ok = (xi >= 0) & (yi >= 0) & (xi < w) & (yi < h)
    out = np.zeros(x.shape + (4,), np.float32)
    out[ok] = img[yi[ok], xi[ok]]
    return out

def grid(w, h):
    """Сабпиксельные координаты: массивы (h, w, SS*SS)."""
    o = (np.arange(SS) + 0.5) / SS
    ox, oy = np.meshgrid(o, o)
    X = np.arange(w)[None, :, None] + ox.ravel()[None, None, :]
    Y = np.arange(h)[:, None, None] + oy.ravel()[None, None, :]
    return np.broadcast_to(X, (h, w, SS * SS)), np.broadcast_to(Y, (h, w, SS * SS))

def average(s):
    """Среднее с учётом альфы (premultiplied), затем чёткая альфа для пиксель-арта."""
    a = s[..., 3:4]
    rgb = (s[..., :3] * a).sum(-2) / np.maximum(a.sum(-2), 1e-6)
    al = a.mean(-2)
    al = np.where(al > 0.5, 1.0, 0.0)
    return np.concatenate([rgb, al], -1)

def uv(X, Y, top=0.0):
    cx = X - TW / 2; cy = Y - top
    return cy / TH + cx / TW, cy / TH - cx / TW

def save(arr, path, quant=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im = Image.fromarray((np.clip(arr, 0, 1) * 255).round().astype(np.uint8), 'RGBA')
    if quant is not None:
        rgb = im.convert('RGB').quantize(palette=quant, dither=Image.Dither.NONE).convert('RGB')
        rgb.putalpha(im.getchannel('A'))
        im = rgb
    im.save(path)

# ---------- дорога ----------
def x_oriented(m):
    """Тайл «вдоль x» целиком: оба соседа по x и не оба по y (широкая дорога), или соседи только по x.
    Тот же расчёт в engine.ts (выбор углов corner_4…7)."""
    bx, by = (m & 5) == 5, (m & 10) == 10
    return (bx and not by) or ((m & 5) != 0 and (m & 10) == 0)

def diamond_tex(img, box, inset=0.035):
    """Функция (tx, ty) → цвет: ромб из листа с отступом от края (там контур и неровности)."""
    x0, y0, x1, y1 = box
    T = np.array([(x0 + x1) / 2, y0]); R = np.array([x1, (y0 + y1) / 2]); L = np.array([x0, (y0 + y1) / 2])
    def f(tx, ty):
        tx = inset + np.clip(tx, 0, 0.9999) * (1 - 2 * inset); ty = inset + np.clip(ty, 0, 0.9999) * (1 - 2 * inset)
        return sample(img, T[0] + tx * (R - T)[0] + ty * (L - T)[0], T[1] + tx * (R - T)[1] + ty * (L - T)[1])
    return f

ROAD_BOXES = {
    'summer': [(18, 178, 716, 542), (737, 177, 1434, 542), (1455, 176, 2161, 542)],
    'winter': [(13, 186, 721, 562), (737, 186, 1444, 562), (1461, 186, 2168, 562)],
}
CURB = {'summer': [(0.74, 0.72, 0.68), (0.36, 0.35, 0.36)], 'winter': [(0.93, 0.95, 0.98), (0.55, 0.58, 0.64)]}
A, C = 0.31, 0.06  # полуширина асфальта и ширина поребрика (как в заглушке)

def road(season, mask):
    img = load(f'road-texture-{season}.png')
    asph = diamond_tex(img, ROAD_BOXES[season][0]); side = diamond_tex(img, ROAD_BOXES[season][2])
    X, Y = grid(TW, TH); tx, ty = uv(X, Y)
    inside_d = (tx >= 0) & (ty >= 0) & (tx < 1) & (ty < 1)
    cx, cy = np.abs(tx - 0.5), np.abs(ty - 0.5)
    arm = [bool(mask & b) for b in (1, 2, 4, 8)]
    inside = np.minimum(A - cx, A - cy)
    xarm = np.zeros_like(tx, bool)
    if arm[0]: m = tx < 0.5; inside = np.where(m, np.maximum(inside, A - cy), inside); xarm |= m & (A - cy > 0) & (cx >= A)
    if arm[2]: m = tx >= 0.5; inside = np.where(m, np.maximum(inside, A - cy), inside); xarm |= m & (A - cy > 0) & (cx >= A)
    if arm[1]: m = ty < 0.5; inside = np.where(m, np.maximum(inside, A - cx), inside)
    if arm[3]: m = ty >= 0.5; inside = np.where(m, np.maximum(inside, A - cx), inside)
    # зимние колеи нарисованы вдоль ty; для дороги вдоль x — берём текстуру отражённой (tx↔ty)
    flip = xarm | x_oriented(mask)
    a1 = asph(tx, ty); a2 = asph(ty, tx)
    col = np.where(flip[..., None], a2, a1)
    s = side(tx, ty)
    curb_hi, curb_lo = CURB[season]
    curb = np.zeros_like(col); curb[..., 3] = 1
    lo = (inside > -0.02)[..., None]
    curb[..., :3] = np.where(lo, curb_lo, curb_hi)
    col = np.where((inside > 0)[..., None], col, np.where((inside > -C)[..., None], curb, s))
    col[..., 3] = np.where(inside_d, 1.0, 0.0)
    return average(col)

# ---------- мост ----------
# Настил моста = тайл дороги (тот же асфальт и тротуар), поверх — балка и перила с открытых сторон.
# Маска моста: 5|2|8 — вдоль x (2 и 8 — соседние полосы сбоку), 10|1|4 — вдоль y.
TOP, BOT = 10, 4
RAIL = {
    'summer': dict(light=(0.66, 0.76, 0.62), mid=(0.47, 0.58, 0.45), dark=(0.17, 0.22, 0.17), cap=None,
                   beam=(0.62, 0.58, 0.54), beam_dark=(0.36, 0.33, 0.31)),
    'winter': dict(light=(0.70, 0.78, 0.68), mid=(0.50, 0.60, 0.50), dark=(0.20, 0.24, 0.22), cap=(0.95, 0.97, 1.0),
                   beam=(0.80, 0.82, 0.86), beam_dark=(0.45, 0.47, 0.52)),
}
RH = 8  # высота перил, px

def along_y(m):
    return (m & 10) == 10 and (m & 5) != 5 if (m & 10) == 10 else (m & 10) != 0 and (m & 5) == 0

def put(img, x, y, c):
    if 0 <= x < img.shape[1] and 0 <= y < img.shape[0]:
        img[y, x, :3] = c; img[y, x, 3] = 1

def edge_y(p0, p1, x):
    (x0, y0), (x1, y1) = p0, p1
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)

def railing(img, p0, p1, R, near):
    """Перила вдоль отрезка p0→p1 (экранные координаты основания), столбики через 8 px."""
    xa, xb = sorted((p0[0], p1[0]))
    for x in range(int(np.ceil(xa)), int(np.floor(xb))):
        yb = int(round(edge_y(p0, p1, x + 0.5)))
        yt = yb - RH
        post = (x % 8) in (3, 4)
        bar = (x % 2) == 0
        for y in range(yt, yb + 1):
            if post: put(img, x, y, R['mid'] if (x % 8) == 4 else R['light'])
            elif bar and yt + 1 < y < yb: put(img, x, y, R['mid'])
        put(img, x, yt, R['light']); put(img, x, yt - 1, R['dark'])          # поручень с контуром
        put(img, x, yb - 1, R['mid']); put(img, x, yb, R['dark'])            # нижняя планка
        if post: put(img, x, yt - 1, R['dark'])
        if R['cap'] is not None: put(img, x, yt - 1, R['cap']); put(img, x, yt - 2, R['cap'] if post or x % 3 else R['dark'])

def beam(img, p0, p1, R):
    xa, xb = sorted((p0[0], p1[0]))
    for x in range(int(np.ceil(xa)), int(np.floor(xb))):
        yb = int(np.floor(edge_y(p0, p1, x + 0.5)))
        for k in range(1, BOT):
            put(img, x, yb + k, R['beam'] if k < BOT - 1 else R['beam_dark'])

def bridge(season, m, deck):
    """deck — готовый тайл дороги той же маски (TW×TH)."""
    R = RAIL[season]
    img = np.zeros((TOP + TH + BOT, TW, 4), np.float32)
    ay = along_y(m)
    o = lambda x, y: (x, y + TOP)
    T, Rr, B, L = o(32, 0), o(64, 16), o(32, 32), o(0, 16)
    inset = 1.5
    # ближняя балка (под нижними гранями без соседней полосы)
    if not ay and not (m & 8): beam(img, L, B, R)
    if ay and not (m & 4): beam(img, B, Rr, R)
    img[TOP:TOP + TH] = np.where(deck[..., 3:4] > 0, deck, img[TOP:TOP + TH])
    # перила: дальние, потом ближние
    if not ay:
        if not (m & 2): railing(img, (T[0], T[1] + inset), (Rr[0], Rr[1] + inset), R, False)
        if not (m & 8): railing(img, (L[0], L[1] - inset), (B[0], B[1] - inset), R, True)
    else:
        if not (m & 1): railing(img, (L[0], L[1] + inset), (T[0], T[1] + inset), R, False)
        if not (m & 4): railing(img, (B[0], B[1] - inset), (Rr[0], Rr[1] - inset), R, True)
    return img

# ---------- фонарь ----------
def lamp(season, h=48, w=12, name='lamp'):
    img = Image.open(os.path.join(ART, f'{name}-{season}.png')).convert('RGBA')
    bb = img.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()
    crop = np.array(img.crop(bb)).astype(np.float32) / 255
    ch, cw = crop.shape[:2]
    sc = ch / h
    ow = int(np.ceil(cw / sc))
    X, Y = grid(w, h)
    sx = (X - (w - ow) / 2) * sc; sy = Y * sc
    return average(sample(crop, sx, sy))

def corner(season, q, flip=False):
    img = load(f'road-texture-{season}.png')
    asph = diamond_tex(img, ROAD_BOXES[season][0])
    X, Y = grid(TW, TH); tx, ty = uv(X, Y)
    inside_d = (tx >= 0) & (ty >= 0) & (tx < 1) & (ty < 1)
    right, low = tx >= 0.5, ty >= 0.5
    inq = [~right & ~low, right & ~low, right & low, ~right & low][q]
    col = asph(ty, tx) if flip else asph(tx, ty)
    col[..., 3] = np.where(inside_d & inq, 1.0, 0.0)
    return average(col)

for season in ('summer', 'winter'):
    tiles = {m: road(season, m) for m in range(16)}
    for m, t in tiles.items(): save(t, f'{OUT}/{season}/roads/road_{m:02d}.png')
    for q in range(8): save(corner(season, q % 4, q >= 4), f'{OUT}/{season}/roads/corner_{q}.png')
    for m in range(16):
        bm = m
        if not ((m & 5) == 5 or (m & 10) == 10):  # маски, которых движок для мостов не даёт: как узкий мост
            bm = 10 if along_y(m) else 5
        save(bridge(season, bm, tiles[bm]), f'{OUT}/{season}/roads/bridge_{m:02d}.png')
        json.dump({'anchor': [TW // 2, TOP]}, open(f'{OUT}/{season}/roads/bridge_{m:02d}.json', 'w'))
    save(lamp(season, h=72, w=16, name='lamp2'), f'{OUT}/{season}/props/lamp.png')
print('ok')
