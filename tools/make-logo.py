# Watch Tracker logo: neon play triangle with a "watched" tick, a gold rating star, on a deep violet tile.
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import math, sys
out = sys.argv[1]
S = 1024

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))

def gradient(size, c1, c2, angle=90):
    w, h = size
    g = Image.new("RGBA", size)
    px = g.load()
    ca, sa = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    span = abs(w * ca) + abs(h * sa)
    for y in range(h):
        for x in range(w):
            t = ((x - w / 2) * ca + (y - h / 2) * sa) / span + .5
            px[x, y] = lerp(c1, c2, min(1, max(0, t)))
    return g

def rounded_mask(size, r):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m

def tri_points(cx, cy, s):
    # play triangle pointing right, centred visually
    return [(cx - s * .42, cy - s * .5), (cx + s * .55, cy), (cx - s * .42, cy + s * .5)]

def incenter(pts):
    (ax, ay), (bx, by), (cx, cy) = pts
    a = math.dist((bx, by), (cx, cy)); b = math.dist((ax, ay), (cx, cy)); c = math.dist((ax, ay), (bx, by))
    p = a + b + c
    ix, iy = (a * ax + b * bx + c * cx) / p, (a * ay + b * by + c * cy) / p
    s = p / 2
    area = abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
    return (ix, iy), area / s

def rounded_poly_mask(size, pts, r):
    # shrink the triangle toward its incentre by r, then grow it back with round joins
    (ix, iy), inr = incenter(pts)
    k = (inr - r) / inr
    inner = [(ix + (x - ix) * k, iy + (y - iy) * k) for x, y in pts]
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    d.polygon(inner, fill=255)
    d.line(inner + [inner[0]], fill=255, width=int(r * 2), joint="curve")
    for x, y in inner: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    return m

def star_pts(cx, cy, R, r, n=5, rot=-90):
    pts = []
    for i in range(n * 2):
        rad = R if i % 2 == 0 else r
        a = math.radians(rot + i * 180 / n)
        pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    return pts

def make(detail=True):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    tile = gradient((S, S), (52, 26, 120, 255), (14, 13, 34, 255), 70)
    # soft pink glow bottom-left and teal glow top-right inside the tile
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-200, 520, 620, 1300], fill=(255, 46, 136, 120))
    gd.ellipse([600, -260, 1260, 380], fill=(94, 234, 212, 70))
    glow = glow.filter(ImageFilter.GaussianBlur(140))
    tile = Image.alpha_composite(tile, glow)
    mask = rounded_mask((S, S), 230)
    img.paste(tile, (0, 0), mask)
    # thin violet rim
    rim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(rim).rounded_rectangle([10, 10, S - 11, S - 11], 222, outline=(185, 140, 255, 150), width=14)
    img = Image.alpha_composite(img, rim)

    # triangle with neon glow
    pts = tri_points(S * .47, S * .53, S * .62)
    tmask = rounded_poly_mask((S, S), pts, 60)
    tri = gradient((S, S), (255, 46, 136, 255), (185, 120, 255, 255), 35)
    halo = Image.new("RGBA", (S, S), (255, 46, 136, 0))
    halo.putalpha(tmask.filter(ImageFilter.GaussianBlur(55)).point(lambda v: int(v * .6)))
    img = Image.alpha_composite(img, halo)
    tlayer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    tlayer.paste(tri, (0, 0), tmask)
    img = Image.alpha_composite(img, tlayer)
    # glossy top highlight on the triangle
    hl = Image.new("L", (S, S), 0)
    ImageDraw.Draw(hl).ellipse([S * .1, S * .05, S * .9, S * .52], fill=70)
    hl = ImageChops.multiply(hl, tmask).filter(ImageFilter.GaussianBlur(20))
    white = Image.new("RGBA", (S, S), (255, 255, 255, 0)); white.putalpha(hl)
    img = Image.alpha_composite(img, white)

    if detail:
        # tick ("watched") cut into the triangle in deep violet
        d = ImageDraw.Draw(img)
        (cx, cy), _ = incenter(pts)
        cx += S * .005
        tick = [(cx - S * .095, cy + S * .005), (cx - S * .025, cy + S * .075), (cx + S * .105, cy - S * .07)]
        d.line(tick, fill=(20, 14, 52, 255), width=int(S * .052), joint="curve")
        for p in (tick[0], tick[2]):
            rr = S * .026
            d.ellipse([p[0] - rr, p[1] - rr, p[0] + rr, p[1] + rr], fill=(20, 14, 52, 255))
    # gold star top-right (ratings)
    sx, sy, R = S * .765, S * .24, S * (.13 if detail else .16)
    sglow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sglow).polygon(star_pts(sx, sy, R * 1.15, R * .5), fill=(255, 201, 60, 200))
    img = Image.alpha_composite(img, sglow.filter(ImageFilter.GaussianBlur(28)))
    ImageDraw.Draw(img).polygon(star_pts(sx, sy, R, R * .45), fill=(255, 210, 80, 255))
    return img

big = make(True)
big.save(f"{out}/logo-1024.png")
for n in (128, 48):
    big.resize((n, n), Image.LANCZOS).save(f"{out}/icon{n}.png")
make(False).resize((16, 16), Image.LANCZOS).save(f"{out}/icon16.png")
make(False).resize((32, 32), Image.LANCZOS).save(f"{out}/icon32.png")
print("ok")
