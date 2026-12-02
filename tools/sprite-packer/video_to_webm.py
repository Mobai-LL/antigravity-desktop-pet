import os
import shutil
import subprocess
import sys
import tempfile
import numpy as np
from PIL import Image
from scipy import ndimage

DEFAULT_FFMPEG_CANDIDATES = [
    shutil.which('ffmpeg'),
    r'D:\小丸工具箱\tools\ffmpeg.exe',
]


def find_ffmpeg() -> str:
    for c in DEFAULT_FFMPEG_CANDIDATES:
        if c and os.path.exists(c):
            return c
    raise RuntimeError('未找到 ffmpeg，请安装 ffmpeg 或将其加入 PATH')


def matte_white_bg_frame(rgb: np.ndarray, clean_corners: bool = True) -> np.ndarray:
    arr = rgb.copy()
    h, w, _ = arr.shape

    if clean_corners:
        # Mask out Kling top-left ("AI生成") and bottom-right ("可灵AI") watermark zones
        arr[0:int(h * 0.11), 0:int(w * 0.22)] = 255
        arr[int(h * 0.89):h, int(w * 0.66):w] = 255

    # Pad 2px pure white so border flood-fill always connects around perimeter
    p = np.pad(arr, ((2, 2), (2, 2), (0, 0)), mode='constant', constant_values=255).astype(np.float32)
    min_c = p.min(axis=2)
    max_c = p.max(axis=2)
    sat = max_c - min_c

    # Video compression can make pure white slightly ~232..255 with tiny chroma noise
    bg_cand = (min_c > 228) & (sat < 22)
    labeled, _ = ndimage.label(bg_cand)
    border_labels = set()
    border_labels.update(labeled[0, :].tolist())
    border_labels.update(labeled[-1, :].tolist())
    border_labels.update(labeled[:, 0].tolist())
    border_labels.update(labeled[:, -1].tolist())
    border_labels.discard(0)
    ext_bg = np.isin(labeled, list(border_labels))

    # Remove enclosed pure-white gaps (between legs / hair / tail) without eating shaded white clothes
    pure_white = (min_c > 244) & (sat < 10)
    pw_labeled, num_pw = ndimage.label(pure_white)
    for lbl in range(1, num_pw + 1):
        mask = pw_labeled == lbl
        if int(mask.sum()) > 160 and p[mask].mean() > 249.5:
            ext_bg |= mask

    fg = ~ext_bg
    edge = ndimage.binary_dilation(ext_bg, iterations=2) & fg

    alpha = np.where(fg, 255.0, 0.0)
    edge_whiteness = np.clip((min_c - 175.0) / 78.0, 0.0, 1.0)
    edge_neutral = np.clip(1.0 - sat / 38.0, 0.0, 1.0)
    feather = edge_whiteness * edge_neutral
    alpha = np.where(edge, np.clip((1.0 - feather * 0.88) * 255.0, 0.0, 255.0), alpha)

    # Decontaminate white fringe on semi-transparent boundary pixels
    a_norm = np.clip(alpha / 255.0, 0.06, 1.0)[..., None]
    out_rgb = p.copy()
    semi = (alpha > 0) & (alpha < 245)
    decontam = np.clip((p - 255.0 * (1.0 - a_norm)) / a_norm, 0.0, 255.0)
    out_rgb[semi] = decontam[semi]

    rgba = np.dstack([out_rgb.astype(np.uint8), alpha.astype(np.uint8)])
    return rgba[2:-2, 2:-2]


def convert_video_to_transparent_webm(
    input_mp4: str,
    output_webm: str,
    target_h: int = 560,
    fps: int = 24,
    preview_sample_out: str | None = None,
    fixed_crop: tuple[int, int, int, int] | None = None,
) -> None:
    ffmpeg = find_ffmpeg()
    os.makedirs(os.path.dirname(os.path.abspath(output_webm)), exist_ok=True)

    with tempfile.TemporaryDirectory(prefix='agpet_vid_') as tmp:
        raw_dir = os.path.join(tmp, 'raw')
        rgba_dir = os.path.join(tmp, 'rgba')
        os.makedirs(raw_dir)
        os.makedirs(rgba_dir)

        # 1. Extract frames via ffmpeg
        subprocess.run(
            [
                ffmpeg, '-y', '-loglevel', 'error',
                '-i', input_mp4,
                '-vf', f'fps={fps}',
                os.path.join(raw_dir, 'frame_%04d.png'),
            ],
            check=True,
        )

        frame_files = sorted(f for f in os.listdir(raw_dir) if f.endswith('.png'))
        if not frame_files:
            raise RuntimeError('未能从视频中提取到任何帧')
        print(f'[{os.path.basename(input_mp4)}] Extracted {len(frame_files)} frames at {fps} fps')

        # 2. Matte every frame & compute global union bounding box (unless fixed_crop provided)
        matted_frames: list[np.ndarray] = []
        gy0, gx0 = 10**9, 10**9
        gy1, gx1 = 0, 0

        for i, fname in enumerate(frame_files):
            rgb = np.array(Image.open(os.path.join(raw_dir, fname)).convert('RGB'))
            rgba = matte_white_bg_frame(rgb, clean_corners=True)
            matted_frames.append(rgba)
            if fixed_crop is None:
                ys, xs = np.where(rgba[:, :, 3] > 28)
                if len(ys) > 0:
                    gy0 = min(gy0, int(ys.min()))
                    gy1 = max(gy1, int(ys.max()) + 1)
                    gx0 = min(gx0, int(xs.min()))
                    gx1 = max(gx1, int(xs.max()) + 1)

        h, w, _ = matted_frames[0].shape
        if fixed_crop is not None:
            x0, y0, x1, y1 = fixed_crop
            x0, y0 = max(0, x0), max(0, y0)
            x1, y1 = min(w, x1), min(h, y1)
        else:
            pad = 10
            y0 = max(0, gy0 - pad)
            y1 = min(h, gy1 + pad)
            x0 = max(0, gx0 - pad)
            x1 = min(w, gx1 + pad)

        crop_h = y1 - y0
        crop_w = x1 - x0
        # Ensure even dimensions for yuva420p VP9
        out_h = target_h + (target_h % 2)
        out_w = round(crop_w * (out_h / crop_h))
        out_w += out_w % 2
        print(f'[{os.path.basename(input_mp4)}] Crop ({x0},{y0})-({x1},{y1}) -> {out_w}x{out_h}')

        for idx, rgba in enumerate(matted_frames, start=1):
            cropped = Image.fromarray(rgba[y0:y1, x0:x1], 'RGBA').resize(
                (out_w, out_h), Image.Resampling.LANCZOS
            )
            out_png = os.path.join(rgba_dir, f'frame_{idx:04d}.png')
            cropped.save(out_png)
            if preview_sample_out and idx == len(matted_frames) // 2:
                cropped.save(preview_sample_out)

        # 3. Encode transparent VP9 WebM (yuva420p + auto-alt-ref 0 is required for Chromium alpha)
        subprocess.run(
            [
                ffmpeg, '-y', '-loglevel', 'error',
                '-framerate', str(fps),
                '-i', os.path.join(rgba_dir, 'frame_%04d.png'),
                '-c:v', 'libvpx-vp9',
                '-pix_fmt', 'yuva420p',
                '-crf', '18',
                '-b:v', '0',
                '-auto-alt-ref', '0',
                '-an',
                output_webm,
            ],
            check=True,
        )
        size_kb = os.path.getsize(output_webm) / 1024.0
        print(f'[{os.path.basename(input_mp4)}] Saved {output_webm} ({size_kb:.1f} KB, {out_w}x{out_h} @ {fps}fps)')


if __name__ == '__main__':
    inp = sys.argv[1]
    out = sys.argv[2]
    sample = None
    crop = None
    for arg in sys.argv[3:]:
        if arg.startswith('--crop='):
            parts = [int(v) for v in arg.split('=', 1)[1].split(',')]
            crop = (parts[0], parts[1], parts[2], parts[3])
        else:
            sample = arg
    convert_video_to_transparent_webm(inp, out, preview_sample_out=sample, fixed_crop=crop)
