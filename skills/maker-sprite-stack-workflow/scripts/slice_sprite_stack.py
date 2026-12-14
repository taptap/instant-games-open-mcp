#!/usr/bin/env python3
"""
Production 4-view to sprite-stack pipeline for TapTap Maker.
Accepts EITHER:
  - exact pixel-art RGBA 4-view sheets (3W+L+12 x max(L,H)), OR
  - arbitrary AI-generated 2K 4-view sheets (magenta #FF00FF / green / solid background, uneven gaps)
Automatically keys background, segments the 4 orthographic views (top, side, front, back),
normalizes & pixel-quantizes to (W, L, H), cuts top-down Z slices + side-view X slices +
separated rotating wheels, renders ready-to-import autoPlay preview atlases, and emits manifest.json.
"""
import argparse
import collections
import json
import math
import os
from PIL import Image, ImageDraw


def parse_args():
    p = argparse.ArgumentParser(description="Auto-segment & slice a 4-view sheet into top-down and side-view 2.5D assets.")
    p.add_argument("--sheet", required=True, help="Input 4-view PNG (exact pixel sheet or AI-generated 2K sheet)")
    p.add_argument("--width", type=int, default=27, help="Target voxel width W in px (default 27)")
    p.add_argument("--length", type=int, default=42, help="Target voxel length L in px (default 42)")
    p.add_argument("--height", type=int, default=18, help="Target voxel height H in px (default 18)")
    p.add_argument("--out", required=True, help="Output directory")
    p.add_argument("--mode", choices=["topdown", "side", "both"], default="both")
    p.add_argument("--input-mode", choices=["auto", "exact"], default="auto")
    p.add_argument("--bg-tolerance", type=int, default=56, help="Color distance tolerance for edge flood-fill background removal")
    p.add_argument("--axles", default="9,32", help="Comma-separated axle Y coordinates along length (empty for bipedal/no wheels)")
    p.add_argument("--wheel-y", type=float, default=3.5, help="Wheel center height from bottom in px")
    p.add_argument("--wheel-r", type=float, default=3.6, help="Wheel radius in px")
    p.add_argument("--side-count", type=int, default=12, help="Number of resampled X-depth slices for UrhoX side view")
    p.add_argument("--side-facing", choices=["right", "left"], default="right", help="Direction the vehicle nose faces in the side view (default right, matching top-down nose-down)")
    return p.parse_args()


def color_dist(a, b):
    return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])


def remove_background(img: Image.Image, tol: int) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    # If already mostly transparent (>15% transparent pixels), keep existing alpha and just clean magenta fringe
    trans = sum(1 for y in range(0, h, max(1, h // 64)) for x in range(0, w, max(1, w // 64)) if px[x, y][3] < 20)
    total = len(range(0, h, max(1, h // 64))) * len(range(0, w, max(1, w // 64)))
    if trans / max(1, total) > 0.15:
        return rgba

    # Sample 4 corners to find dominant background color (typically #FF00FF magenta or solid studio backdrop)
    corners = [px[0, 0][:3], px[w - 1, 0][:3], px[0, h - 1][:3], px[w - 1, h - 1][:3]]
    bg = max(corners, key=lambda c: sum(1 for o in corners if color_dist(c, o) < 30))
    thr = tol * 3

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

    # Also clear interior chroma holes if bg is pure magenta (#FF00FF) or pure green (#00FF00)
    is_magenta = bg[0] > 200 and bg[1] < 70 and bg[2] > 200
    is_green = bg[1] > 200 and bg[0] < 70 and bg[2] < 70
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


def segment_four_views(rgba: Image.Image):
    """Find 4 horizontal non-empty panels (Top, Side, Front, Back) from an arbitrary RGBA sheet."""
    w, h = rgba.size
    alpha = rgba.getchannel("A")
    apx = alpha.load()
    col_counts = [sum(1 for y in range(h) if apx[x, y] > 32) for x in range(w)]
    min_col = max(2, int(h * 0.015))

    # Find contiguous X runs
    runs = []
    in_run = False
    start = 0
    for x, cnt in enumerate(col_counts):
        if cnt >= min_col and not in_run:
            in_run = True
            start = x
        elif cnt < min_col and in_run:
            in_run = False
            if x - start >= max(4, w // 80):
                runs.append([start, x])
    if in_run and w - start >= max(4, w // 80):
        runs.append([start, w])

    # Merge tiny gaps if > 4 runs (e.g. disconnected antenna or wheel gap)
    while len(runs) > 4:
        best_i = min(range(len(runs) - 1), key=lambda i: runs[i + 1][0] - runs[i][1])
        runs[best_i][1] = runs[best_i + 1][1]
        runs.pop(best_i + 1)

    if len(runs) != 4:
        # Fallback: split into 4 equal vertical bands and crop each to bbox
        step = w // 4
        runs = [[i * step, (i + 1) * step if i < 3 else w] for i in range(4)]

    crops = []
    for x0, x1 in runs:
        band = rgba.crop((x0, 0, x1, h))
        bbox = band.getbbox()
        if not bbox:
            raise ValueError("One of the 4 orthographic views is empty after background removal.")
        crops.append(band.crop(bbox))
    return crops


def fit_pixel_view(crop: Image.Image, tw: int, th: int, align_bottom: bool) -> Image.Image:
    cw, ch = crop.size
    scale = min(tw / max(1, cw), th / max(1, ch))
    nw = max(1, min(tw, round(cw * scale)))
    nh = max(1, min(th, round(ch * scale)))
    # Crisp nearest-neighbor resample after alpha thresholding to avoid fuzzy semi-transparent edges
    resized = crop.resize((nw, nh), Image.Resampling.BOX)
    rpx = resized.load()
    for y in range(nh):
        for x in range(nw):
            r, g, b, a = rpx[x, y]
            rpx[x, y] = (r, g, b, 255) if a >= 110 else (0, 0, 0, 0)
    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    ox = (tw - nw) // 2
    oy = (th - nh) if align_bottom else (th - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def normalize_sheet(img: Image.Image, w: int, length: int, height: int, input_mode: str, bg_tol: int) -> Image.Image:
    exp_w = 3 * w + length + 12
    exp_h = max(length, height)
    if input_mode == "exact" or img.size == (exp_w, exp_h):
        rgba = img.convert("RGBA")
        if rgba.size != (exp_w, exp_h):
            raise ValueError(f"Expected exact sheet {exp_w}x{exp_h}, got {rgba.size[0]}x{rgba.size[1]}")
        return rgba

    cleaned = remove_background(img, bg_tol)
    top_c, side_c, front_c, back_c = segment_four_views(cleaned)
    sheet = Image.new("RGBA", (exp_w, exp_h), (0, 0, 0, 0))
    sheet.paste(fit_pixel_view(top_c, w, length, align_bottom=False), (0, 0))
    sheet.paste(fit_pixel_view(side_c, length, height, align_bottom=True), (w + 4, 0))
    sheet.paste(fit_pixel_view(front_c, w, height, align_bottom=True), (w + length + 8, 0))
    sheet.paste(fit_pixel_view(back_c, w, height, align_bottom=True), (2 * w + length + 12, 0))
    return sheet


def carve_voxels(sheet: Image.Image, w: int, length: int, height: int, side_facing: str = "right"):
    top = sheet.crop((0, 0, w, length)).load()
    side = sheet.crop((w + 4, 0, w + 4 + length, height)).load()
    front = sheet.crop((w + length + 8, 0, 2 * w + length + 8, height)).load()
    back = sheet.crop((2 * w + length + 12, 0, 3 * w + length + 12, height)).load()

    # Top view has nose at y = length - 1 (bottom) and rear at y = 0 (top).
    # Side view facing right has nose at x = length - 1 (right) and rear at x = 0 (left) -> sy = y.
    # Legacy left-facing side view has nose at x = 0 (left) -> sy = length - 1 - y.
    occ = [[[False] * w for _ in range(length)] for _ in range(height)]
    for z in range(height):
        row = height - 1 - z
        for y in range(length):
            sy = y if side_facing == "right" else length - 1 - y
            for x in range(w):
                if top[x, y][3] > 0 and side[sy, row][3] > 0 and (
                    front[x, row][3] > 0 or back[w - 1 - x, row][3] > 0
                ):
                    occ[z][y][x] = True

    layers = []
    upper = None
    for z in range(height - 1, -1, -1):
        row = height - 1 - z
        grid = [[(0, 0, 0, 0)] * w for _ in range(length)]
        for y in range(length):
            sy = y if side_facing == "right" else length - 1 - y
            for x in range(w):
                if not occ[z][y][x]:
                    continue
                px = top[x, y]
                side_edge = (x == 0 or not occ[z][y][x - 1]) or (x == w - 1 or not occ[z][y][x + 1])
                front_edge = (y == length - 1 or not occ[z][y + 1][x])
                back_edge = (y == 0 or not occ[z][y - 1][x])
                if upper is not None and upper[y][x][3] > 0:
                    px = upper[y][x]
                    if side_edge and side[sy, row][3] > 0:
                        px = side[sy, row]
                    elif front_edge and front[x, row][3] > 0:
                        px = front[x, row]
                    elif back_edge and back[w - 1 - x, row][3] > 0:
                        px = back[w - 1 - x, row]
                grid[y][x] = px
        layers.append((z, grid))
        upper = grid
    layers.sort(key=lambda item: item[0])
    return [g for _, g in layers]


def build_wheel_slices(radius: float):
    size = max(7, math.ceil(radius * 2) + 1)
    mid = (size - 1) / 2.0
    out = []
    for s in range(4):
        im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        px = im.load()
        for py in range(size):
            for x in range(size):
                dx, dy = x - mid, py - mid
                r = math.hypot(dx, dy)
                if r > radius + 0.15:
                    continue
                ang = math.atan2(dy, dx)
                spoke = abs(math.sin(ang * 2.5))
                if r >= radius * 0.62:
                    sh = 30 + s * 4
                    px[x, py] = (sh, sh + 2, sh + 8, 255)
                elif r >= radius * 0.24:
                    if s >= 2 and (spoke > 0.56 or r > radius * 0.52):
                        px[x, py] = (210, 218, 230, 255)
                    else:
                        px[x, py] = (56, 62, 76, 255)
                else:
                    px[x, py] = (196, 204, 216, 255) if s == 3 else (148, 156, 170, 255)
        out.append(im)
    return out


def render_topdown_preview_atlas(layer_imgs, w: int, length: int, out_path: str):
    """Render a 16-frame (4x4, 240x180, 10fps) autoPlay 360° turntable atlas."""
    cols, rows, fw, fh, fps = 4, 4, 240, 180, 10
    atlas = Image.new("RGBA", (cols * fw, rows * fh), (22, 34, 42, 255))
    count = len(layer_imgs)
    foot = math.hypot(w, length)
    scale = min(3.8, 124.0 / max(24.0, foot))
    step = min(3.4, 72.0 / max(14, count))
    base_y = int(fh * 0.56 + (count * step) * 0.36)

    for i in range(cols * rows):
        frame = Image.new("RGBA", (fw, fh), (24, 38, 46, 255))
        angle_deg = -(i * 360.0 / (cols * rows) + 28.0)
        for z, lim in enumerate(layer_imgs):
            sw = max(1, round(w * scale))
            sh = max(1, round(length * scale))
            scaled = lim.resize((sw, sh), Image.Resampling.NEAREST)
            rot = scaled.rotate(angle_deg, resample=Image.Resampling.NEAREST, expand=True)
            squashed = rot.resize((rot.width, max(1, round(rot.height * 0.75))), Image.Resampling.NEAREST)
            px = (fw - squashed.width) // 2
            py = round(base_y - z * step - squashed.height / 2)
            frame.alpha_composite(squashed, (px, py))
        atlas.paste(frame, ((i % cols) * fw, (i // cols) * fh))
    atlas.save(out_path)
    frames = [
        {"index": i, "time": round(i / fps, 3), "x": (i % cols) * fw, "y": (i // cols) * fh, "width": fw, "height": fh}
        for i in range(cols * rows)
    ]
    return {"fps": fps, "frameCount": cols * rows, "width": cols * fw, "height": rows * fh, "columns": cols, "rows": rows, "frames": frames, "autoPlay": True}


def render_side_preview_atlas(side_imgs, wheel_imgs, axles, wheel_y, wheel_r, length, height, out_path: str):
    """Render a 36-frame (6x6, 320x240, 6fps = 6.0s) grounded 3-lane 2.5D weaving & wheel-spin atlas."""
    cols, rows, fw, fh, fps = 6, 6, 320, 240, 6
    total = cols * rows
    atlas = Image.new("RGBA", (cols * fw, rows * fh), (19, 28, 36, 255))
    n = len(side_imgs)
    unit = min(4.0, 160.0 / max(24, length))
    focal, cam_y, cam_z, horizon_y = 600.0, 82.0, -460.0, 76.0
    slice_step = 1.04 * unit * (24.0 / max(1, n))

    def proj(wx, wy, wz):
        dz = max(90.0, wz - cam_z)
        k = focal / dz
        return fw * 0.5 + wx * k, horizon_y - (wy - cam_y) * k, k

    for i in range(total):
        frame = Image.new("RGBA", (fw, fh), (19, 28, 36, 255))
        draw = ImageDraw.Draw(frame)

        # Unified 3D 3-lane highway ground plane (wy = 0) so wheels always sit flush on asphalt
        _, ry_top, _ = proj(0.0, 0.0, 145.0)
        _, ry_bot, _ = proj(0.0, 0.0, -145.0)
        y0 = max(0, min(fh - 2, round(ry_top)))
        y1 = max(y0 + 1, min(fh, round(ry_bot) + 24))
        draw.rectangle([0, y0, fw, y1], fill=(31, 41, 54, 255))
        draw.line([(0, y0), (fw, y0)], fill=(96, 114, 134, 210), width=2)

        dash_scroll = (i * 18.0) % 52.0
        for lz in (-44.0, 44.0):
            _, ly, lk = proj(0.0, 0.0, lz)
            lw = max(1, round(3.0 * lk))
            for gx in range(-280, 320, 52):
                x0, _, _ = proj(gx - dash_scroll, 0.0, lz)
                x1, _, _ = proj(gx + 24.0 - dash_scroll, 0.0, lz)
                draw.rectangle([round(x0), round(ly - lw * 0.5), round(x1), round(ly + lw * 0.5)], fill=(214, 182, 104, 200))

        # Slow 6s S-curve lane weave: left lane -> rear 3/4, center -> side, right lane -> front 3/4
        phase = (i / total) * math.pi * 2.0
        lane_z = math.sin(phase) * 58.0
        yaw_rad = math.sin(phase) * 0.34  # true 3D Y-axis yaw keeps vehicle level on wy = 0
        cos_y, sin_y = math.cos(yaw_rad), math.sin(yaw_rad)
        wheel_deg = -(i * 360.0 / 12.0)

        # Grounded contact shadow on wy = 0
        sh_x, sh_y, sh_k = proj(0.0, 0.0, lane_z)
        sh_rx = max(10, round(length * 0.56 * unit * sh_k))
        sh_ry = max(4, round(13.0 * sh_k))
        shadow_layer = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        ImageDraw.Draw(shadow_layer).ellipse(
            [round(sh_x - sh_rx), round(sh_y - sh_ry), round(sh_x + sh_rx), round(sh_y + sh_ry)],
            fill=(8, 12, 18, 135),
        )
        frame.alpha_composite(shadow_layer)

        items = []

        def local_to_world(lx, ly, lz):
            wx = lx * cos_y + lz * sin_y
            wz = lane_z + (-lx * sin_y + lz * cos_y)
            return wx, ly, wz

        def add_wheels(side_sign, z_base, order_base):
            if not wheel_imgs or not axles:
                return
            for ax in axles:
                lx = (ax - length * 0.5) * unit
                ly = wheel_y * unit
                for s, wim in enumerate(wheel_imgs):
                    lz = z_base + (s - 1.5 if side_sign > 0 else 1.5 - s) * 0.72 * unit
                    wx, wy, wz = local_to_world(lx, ly, lz)
                    items.append((lz, wz, order_base + s, "w", wim, wx, wy, wz))

        half_w = (n - 1) * 0.5 * slice_step
        add_wheels(1, half_w + 0.55 * unit, 10)
        for idx, sim in enumerate(side_imgs):
            lz = ((n - 1) * 0.5 - idx) * slice_step
            wx, wy, wz = local_to_world(0.0, height * 0.5 * unit, lz)
            items.append((lz, wz, 100 + idx, "b", sim, wx, wy, wz))
        add_wheels(-1, -(half_w + 0.55 * unit), 200)

        # Sort back-to-front by lateral localZ so near wheels never clip behind far body slices
        items.sort(key=lambda t: (-t[0], t[2]))
        for _, _, _, kind, im, wx, wy, wz in items:
            sx, sy, k = proj(wx, wy, wz)
            if kind == "b":
                sw = max(1, round(length * unit * k * max(0.84, cos_y)))
                sh = max(1, round(height * unit * k))
                sc = im.resize((sw, sh), Image.Resampling.NEAREST)
                frame.alpha_composite(sc, (round(sx - sw / 2), round(sy - sh / 2)))
            else:
                ws = max(1, round(im.width * unit * k))
                sc = im.resize((ws, ws), Image.Resampling.NEAREST).rotate(wheel_deg, resample=Image.Resampling.NEAREST, expand=True)
                frame.alpha_composite(sc, (round(sx - sc.width / 2), round(sy - sc.height / 2)))

        atlas.paste(frame, ((i % cols) * fw, (i // cols) * fh))

    atlas.save(out_path)
    frames = [
        {"index": i, "time": round(i / fps, 3), "x": (i % cols) * fw, "y": (i // cols) * fh, "width": fw, "height": fh}
        for i in range(total)
    ]
    return {"fps": fps, "frameCount": total, "width": cols * fw, "height": rows * fh, "columns": cols, "rows": rows, "frames": frames, "autoPlay": True}


def main():
    args = parse_args()
    raw = Image.open(args.sheet)
    w, length, height = args.width, args.length, args.height
    sheet = normalize_sheet(raw, w, length, height, args.input_mode, args.bg_tolerance)

    os.makedirs(args.out, exist_ok=True)
    sheet.save(os.path.join(args.out, "four_views_clean.png"))
    z_layers = carve_voxels(sheet, w, length, height, side_facing=args.side_facing)
    layer_imgs = []
    for grid in z_layers:
        im = Image.new("RGBA", (w, length), (0, 0, 0, 0))
        px = im.load()
        for y in range(length):
            for x in range(w):
                if grid[y][x][3] > 0:
                    px[x, y] = grid[y][x]
        layer_imgs.append(im)

    non_empty = sum(1 for im in layer_imgs if im.getbbox() is not None)
    if non_empty == 0:
        raise RuntimeError("No voxels survived 4-view intersection; check alignment and background cutout.")

    warnings = []
    if non_empty < max(4, round(height * 0.4)):
        warnings.append(
            f"Only {non_empty}/{height} Z-layers have pixels; check if 4 views are misaligned or background removal clipped dark parts."
        )

    manifest = {
        "width": w,
        "length": length,
        "height": height,
        "nonEmptyLayers": non_empty,
        "cleanFourViews": "four_views_clean.png",
        "mode": args.mode,
        "warnings": warnings,
        "recommendedRender": {
            "topdownLayerStep": 0.52,
            "sideCameraFovDeg": [38, 44],
            "textureFilter": "FILTER_NEAREST",
            "mipLevels": 1,
        },
    }

    if args.mode in ("topdown", "both"):
        atlas = Image.new("RGBA", (w * height, length), (0, 0, 0, 0))
        for z, lim in enumerate(layer_imgs):
            atlas.paste(lim, (z * w, 0))
        atlas.save(os.path.join(args.out, "slices_topdown.png"))
        manifest["topdownAtlas"] = "slices_topdown.png"
        manifest["topdownLayerStep"] = 0.52
        manifest["topdownPreview"] = {
            "file": "preview_topdown_anim.png",
            "frameSetInfo": render_topdown_preview_atlas(layer_imgs, w, length, os.path.join(args.out, "preview_topdown_anim.png")),
        }

    if args.mode in ("side", "both"):
        axles = [float(v) for v in args.axles.split(",") if v.strip()]
        side_dir = os.path.join(args.out, "side_slices")
        os.makedirs(side_dir, exist_ok=True)
        outer_depth = 5
        r_pad2 = (args.wheel_r + 0.65) ** 2
        sample_xs = [round(i * (w - 1) / max(1, args.side_count - 1)) for i in range(max(2, args.side_count))]
        side_imgs = []
        side_files = []
        for idx, x in enumerate(sample_xs):
            im = Image.new("RGBA", (length, height), (0, 0, 0, 0))
            px = im.load()
            shade = 0.85 + 0.15 * (x / max(1, w - 1))
            for z in range(height):
                row = height - 1 - z
                for y in range(length):
                    rgba = z_layers[z][y][x]
                    if rgba[3] == 0:
                        continue
                    if axles and (x < outer_depth or x >= w - outer_depth):
                        if any((y - ax) ** 2 + (z - args.wheel_y) ** 2 <= r_pad2 for ax in axles):
                            continue
                    px[y, row] = (
                        min(255, round(rgba[0] * shade)),
                        min(255, round(rgba[1] * shade)),
                        min(255, round(rgba[2] * shade)),
                        255,
                    )
            fname = f"slice_{idx:02d}.png"
            im.save(os.path.join(side_dir, fname))
            side_imgs.append(im)
            side_files.append(f"side_slices/{fname}")
        manifest["sideSlices"] = side_files

        wheel_imgs = []
        if axles:
            wheel_dir = os.path.join(args.out, "wheel_slices")
            os.makedirs(wheel_dir, exist_ok=True)
            wheel_imgs = build_wheel_slices(args.wheel_r)
            wheel_files = []
            for s, wim in enumerate(wheel_imgs):
                fname = f"wheel_{s:02d}.png"
                wim.save(os.path.join(wheel_dir, fname))
                wheel_files.append(f"wheel_slices/{fname}")
            manifest["wheelSlices"] = wheel_files
            manifest["axles"] = axles
            manifest["wheelY"] = args.wheel_y
            manifest["wheelRadius"] = args.wheel_r

        manifest["sidePreview"] = {
            "file": "preview_side_anim.png",
            "frameSetInfo": render_side_preview_atlas(
                side_imgs, wheel_imgs, axles, args.wheel_y, args.wheel_r, length, height,
                os.path.join(args.out, "preview_side_anim.png"),
            ),
        }

    with open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"OK: sliced {non_empty}/{height} layers into {args.out}")


if __name__ == "__main__":
    main()
