#!/usr/bin/env python3
"""
Production 6-layer HD-2D asset builder for TapTap Maker (UrhoX native pipeline).
Takes 6 AI-generated (e.g. 2K) layer PNGs (--l1..--l6), automatically removes magenta #FF00FF
or solid backgrounds on L2..L6, resizes cleanly to crisp pixel stage dimensions, checks alpha
transparency coverage, and outputs 6 clean RGBA PNGs, a seamless 36-frame autoPlay parallax
preview atlas (preview_hd2d_anim.png), and manifest.json.
"""
import argparse
import collections
import json
import os
from PIL import Image, ImageDraw


def parse_args():
    p = argparse.ArgumentParser(description="Cut, normalize, validate, and assemble 6 HD-2D parallax layers for UrhoX.")
    for i in range(1, 7):
        p.add_argument(f"--l{i}", required=True, help=f"Path to Layer {i} PNG")
    p.add_argument("--out", required=True, help="Output directory")
    p.add_argument("--width", type=int, default=384, help="Target pixel layer width (default 384)")
    p.add_argument("--height", type=int, default=180, help="Target pixel layer height (default 180)")
    p.add_argument("--bg-tolerance", type=int, default=56, help="Color tolerance for magenta/solid background removal")
    p.add_argument("--asset-prefix", default="HD2D/", help="Optional asset prefix when --emit-lua-config is passed")
    p.add_argument("--emit-lua-config", action="store_true", help="Optionally emit sample HD2DStageConfig.lua reference")
    return p.parse_args()


def color_dist(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])


def cutout_layer(img: Image.Image, tol: int) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    # Keep existing transparency if image already has real alpha (>15%)
    step_x, step_y = max(1, w // 64), max(1, h // 64)
    trans = sum(1 for y in range(0, h, step_y) for x in range(0, w, step_x) if px[x, y][3] < 20)
    total = len(range(0, h, step_y)) * len(range(0, w, step_x))
    if trans / max(1, total) > 0.15:
        return rgba

    # Prefer top corners for sky/backdrop color detection
    corners = [px[0, 0][:3], px[w - 1, 0][:3], px[w // 2, 0][:3]]
    bg = max(corners, key=lambda c: sum(1 for o in corners if color_dist(c, o) < 35))
    thr = tol * 3
    is_magenta = bg[0] > 200 and bg[1] < 75 and bg[2] > 200
    is_green = bg[1] > 200 and bg[0] < 75 and bg[2] < 75

    visited = bytearray(w * h)
    q = collections.deque()
    for x in range(w):
        for y in (0, h - 1):
            if color_dist(px[x, y][:3], bg) <= thr:
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if color_dist(px[x, y][:3], bg) <= thr:
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and color_dist(px[nx, ny][:3], bg) <= thr:
                    visited[idx] = 1
                    q.append((nx, ny))

    if is_magenta or is_green:
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                if is_magenta and r > 165 and b > 165 and g < 110 and (r + b - 2 * g) > 150:
                    px[x, y] = (0, 0, 0, 0)
                elif is_green and g > 165 and r < 110 and b < 110 and (2 * g - r - b) > 150:
                    px[x, y] = (0, 0, 0, 0)
    return rgba


def resize_pixel_layer(img: Image.Image, tw: int, th: int, opaque: bool) -> Image.Image:
    resized = img.convert("RGBA").resize((tw, th), Image.Resampling.BOX)
    px = resized.load()
    for y in range(th):
        for x in range(tw):
            r, g, b, a = px[x, y]
            if opaque:
                px[x, y] = (r, g, b, 255)
            else:
                px[x, y] = (r, g, b, 255) if a >= 110 else (0, 0, 0, 0)
    return resized


def apply_fog_tint(layer: Image.Image, fog_rgb, weight: float) -> Image.Image:
    if weight <= 0.01:
        return layer
    out = layer.copy()
    px = out.load()
    w, h = out.size
    fr, fg, fb = fog_rgb
    inv = 1.0 - weight
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0:
                px[x, y] = (round(r * inv + fr * weight), round(g * inv + fg * weight), round(b * inv + fb * weight), a)
    return out


def scroll_paste(dst: Image.Image, src: Image.Image, offset_x: int):
    w, h = src.size
    s = offset_x % w
    left = src.crop((s, 0, w, h))
    right = src.crop((0, 0, s, h)) if s > 0 else None
    dst.alpha_composite(left, (0, 0))
    if right:
        dst.alpha_composite(right, (w - s, 0))


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    layers_dir = os.path.join(args.out, "layers")
    os.makedirs(layers_dir, exist_ok=True)

    meta = [
        ("l1_sky.png", 46.0, 0, 0.0, "Techniques/DiffUnlit.xml", True),
        ("l2_far.png", 38.0, 1, 0.62, "Techniques/DiffAlpha.xml", False),
        ("l3_mid.png", 22.0, 1, 0.38, "Techniques/DiffAlpha.xml", False),
        ("l4_near.png", 9.5, 2, 0.14, "Techniques/DiffEmissiveAlpha.xml", False),
        ("l5_main.png", 0.0, 3, 0.0, "Techniques/DiffAlpha.xml", False),
        ("l6_fg.png", -5.0, 4, 0.0, "Techniques/DiffAlpha.xml", False),
    ]

    inputs = [args.l1, args.l2, args.l3, args.l4, args.l5, args.l6]
    processed = []
    stats = []
    for idx, (in_path, (fname, z, cycles, fog_w, tech, opaque)) in enumerate(zip(inputs, meta)):
        im = Image.open(in_path)
        if not opaque:
            im = cutout_layer(im, args.bg_tolerance)
        im = resize_pixel_layer(im, args.width, args.height, opaque)
        out_p = os.path.join(layers_dir, fname)
        im.save(out_p)
        alpha = im.getchannel("A")
        opaque_px = sum(1 for v in alpha.getdata() if v > 0)
        coverage = round(opaque_px / (args.width * args.height), 3)
        processed.append((im, fname, z, cycles, fog_w, tech))
        stats.append({
            "layer": idx + 1,
            "file": f"layers/{fname}",
            "z": z,
            "parallaxCycles": cycles,
            "fogWeight": fog_w,
            "tech": tech,
            "opaqueRatio": coverage,
        })

    # Render 36-frame (6x6, 320x180, 10fps = 3.6s) seamless integer-period parallax preview atlas
    cols, rows, fw, fh, fps = 6, 6, 320, 180, 10
    total = cols * rows
    fog_rgb = (108, 128, 178)
    fogged = [apply_fog_tint(im, fog_rgb, fog_w) for im, _, _, _, fog_w, _ in processed]
    atlas = Image.new("RGBA", (cols * fw, rows * fh), (12, 18, 34, 255))
    for i in range(total):
        canvas = Image.new("RGBA", (args.width, args.height), (12, 18, 34, 255))
        t = i / total
        for im, (_, _, _, cycles, _, _) in zip(fogged, processed):
            scroll_paste(canvas, im, round(t * cycles * args.width))
        frame = canvas.crop((0, 0, min(fw, args.width), args.height)).resize((fw, fh), Image.Resampling.NEAREST)
        atlas.paste(frame, ((i % cols) * fw, (i // cols) * fh))
    anim_path = os.path.join(args.out, "preview_hd2d_anim.png")
    atlas.save(anim_path)

    frames = [
        {"index": i, "time": round(i / fps, 3), "x": (i % cols) * fw, "y": (i // cols) * fh, "width": fw, "height": fh}
        for i in range(total)
    ]
    warnings = []
    for st in stats:
        lnum, cov = st["layer"], st["opaqueRatio"]
        if lnum in (2, 3, 4, 5) and cov < 0.03:
            warnings.append(f"L{lnum} opaqueRatio={cov} is nearly empty; check source image or lower --bg-tolerance.")
        if lnum in (2, 3, 4, 5) and cov > 0.92:
            warnings.append(f"L{lnum} opaqueRatio={cov} is almost fully opaque; background cutout may have missed non-solid backdrop.")
        if lnum == 6 and cov > 0.35:
            warnings.append(f"L6 foreground opaqueRatio={cov} > 0.35; may heavily block the player lane.")

    manifest = {
        "width": args.width,
        "height": args.height,
        "layers": stats,
        "warnings": warnings,
        "recommendedCamera": {"fovDeg": 38.0, "camZ": -13.0, "textureFilter": "FILTER_NEAREST", "mipLevels": 1},
        "recommendedFog": {"fogStart": 20.0, "fogEnd": 82.0},
        "livePreview": {
            "file": "preview_hd2d_anim.png",
            "frameSetInfo": {
                "fps": fps, "frameCount": total, "width": cols * fw, "height": rows * fh,
                "columns": cols, "rows": rows, "frames": frames, "autoPlay": True,
            },
        },
    }
    if args.emit_lua_config:
        lua_lines = [
            "-- Optional sample reference generated by build_hd2d_assets.py",
            "return {",
            "  fov = 38.0,",
            "  camZ = -13.0,",
            "  fogStart = 20.0,",
            "  fogEnd = 82.0,",
            "  layers = {",
        ]
        prefix = (args.asset_prefix.rstrip("/") + "/") if args.asset_prefix else ""
        for idx, (_, fname, z, _, _, tech) in enumerate(processed):
            w_world = round(32.0 + max(0.0, z) * 0.9, 1)
            h_world = round(w_world * (args.height / args.width), 2)
            lua_lines.append(
                f'    {{ name = "HD2D_L{idx + 1}", tex = "{prefix}layers/{fname}", z = {z}, width = {w_world}, height = {h_world}, y = 2.6, tech = "{tech}" }},'
            )
        lua_lines += ["  },", "}", ""]
        with open(os.path.join(args.out, "HD2DStageConfig.lua"), "w", encoding="utf-8") as f:
            f.write("\n".join(lua_lines))
        manifest["luaConfig"] = "HD2DStageConfig.lua"

    with open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"OK: built 6 HD-2D layers + 36-frame preview + manifest.json into {args.out}")


if __name__ == "__main__":
    main()
