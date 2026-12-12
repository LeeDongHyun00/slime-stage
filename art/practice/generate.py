"""Render local mic practice clips. Requires Python 3.10+, Pillow, NumPy, FFmpeg and Blender 4.3."""

import argparse
import hashlib
import math
import random
import subprocess
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ACTORS = {"anime": "cat", "drama": "dog", "movie": "dino"}
FPS = 24
RATE = 24000
SIZE = (640, 360)
RESAMPLE = Image.Resampling


def prepare(folder, characters):
    """Pre-render exactly once per model revision, then reuse across dialogue takes."""
    for name in characters:
        for pose in range(7):
            for detail in ("", "-eye1", "-eye2", "-lip1", "-lip2", "-lip3", "-lip4"):
                if not (folder / f"{name}-{pose}{detail}.png").is_file():
                    subprocess.run(
                        [
                            "blender",
                            "-b",
                            str(ROOT / "art/slimes.blend"),
                            "--python-exit-code",
                            "1",
                            "-P",
                            str(HERE / "bake.py"),
                            "--",
                            str(folder),
                        ],
                        check=True,
                        stdout=subprocess.DEVNULL,
                    )
                    return


def envelope(source):
    """Return a mouth opening for each video frame, including quiet breaths and rests."""
    data = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-nostdin",
            "-i",
            str(source),
            "-vn",
            "-ar",
            str(RATE),
            "-ac",
            "1",
            "-f",
            "s16le",
            "-",
        ]
    )
    samples = np.frombuffer(data, dtype="<i2").astype(float) / 32768
    if not samples.size:
        raise ValueError(f"No audio in {source}")
    step = RATE // FPS
    blocks = np.pad(samples, (0, (-len(samples)) % step)).reshape(-1, step)
    blocks -= blocks.mean(axis=1, keepdims=True)
    energy = np.sqrt(np.mean(blocks**2, axis=1))
    loud = max(np.percentile(energy, 90), energy.max() * 0.32, 0.001)
    # A short look-ahead anticipates the onset of vowels. Fricatives open the jaw less.
    envelope = np.convolve(np.pad(energy / loud, 1), [0.22, 0.68, 0.10], "valid")
    crossings = np.mean(np.diff(blocks > 0, axis=1), axis=1)
    voiced = 1 - 0.36 * (crossings > 0.24)
    return np.clip(np.maximum(envelope - 0.025, 0) ** 0.64 * voiced, 0, 1)


@lru_cache(maxsize=12)
def backdrop(name, tint_offset):
    image = Image.open(ROOT / "public/stage.webp").convert("RGB").resize(SIZE, RESAMPLE.LANCZOS)
    # Cool blue footlights for golden fur and a richer berry backdrop for mint.
    shade = {"cat": 0, "dog": -30, "dino": 27}[name] + tint_offset
    if shade:
        hue, sat, value = image.convert("HSV").split()
        hue = hue.point([(i + shade) % 256 for i in range(256)])
        tint = Image.merge("HSV", (hue, sat, value)).convert("RGB")
        mask = Image.new("L", SIZE)
        ImageDraw.Draw(mask).rectangle((87, 42, 553, 225), fill=242)
        image.paste(tint, (0, 0), mask.filter(ImageFilter.GaussianBlur(21)))
    spot = Image.new("L", SIZE)
    ImageDraw.Draw(spot).ellipse((109, 247, 531, 322), fill=122)
    image.paste((255, 234, 162), (0, 0, *SIZE), spot.filter(ImageFilter.GaussianBlur(17)))
    shadow = Image.new("L", SIZE)
    for a, b, d in [(140, 22, 130), (109, 15, 189)]:
        ImageDraw.Draw(shadow).ellipse((320 - a, 294 - b, 320 + a, 294 + b), fill=d)
    image.paste((67, 10, 53), (0, 0, *SIZE), shadow.filter(ImageFilter.GaussianBlur(8)))
    return image


@lru_cache(maxsize=120)
def actor_image(folder, name, pose, lip, blink):
    image = Image.open(folder / f"{name}-{pose}.png").convert("RGBA")
    # Blender's crop is a pixel-aligned window from the same orthographic camera.
    # Composite only the side portions of the eye pass around an open mouth.
    if lip:
        detail = Image.open(folder / f"{name}-{pose}-lip{lip}.png")
        image.paste(detail, (112, 168))
    if blink:
        eyes = Image.open(folder / f"{name}-{pose}-eye{blink}.png")
        mid = 112 + round(7 * (pose - 3))
        for a, b in ((0, mid - 35), (mid + 35, 224)):
            image.paste(eyes.crop((a, 37, b, 118)), (112 + a, 205))
    return image.crop((0, 60, 448, 388))


@lru_cache(maxsize=64)
def twinkle(radius, warm):
    extent = 80
    sprite = Image.new("RGBA", (extent, extent))
    draw = ImageDraw.Draw(sprite)
    draw.ellipse((20, 20, 60, 60), fill=(255, 218, 80, 178) if warm else (255, 197, 255, 160))
    sprite = sprite.filter(ImageFilter.GaussianBlur(10))
    draw = ImageDraw.Draw(sprite)
    draw.polygon(
        [(40, 0), (48, 31), (75, 40), (48, 49), (40, 80), (32, 49), (5, 40), (32, 31)],
        fill=(255, 226, 96, 253) if warm else (241, 219, 255, 253),
    )
    draw.polygon(
        [(40, 12), (45, 34), (66, 40), (45, 46), (40, 68), (35, 46), (14, 40), (35, 34)],
        fill=(255, 255, 241, 255),
    )
    return sprite.resize((radius * 2, radius * 2), RESAMPLE.LANCZOS)


def frames(folder, name, levels, seed):
    rng = random.Random(seed)
    stage = backdrop(name, rng.choice((-7, 0, 7)))
    glints = [
        (x, y, r, rng.random() * 6.28)
        for x, y, r in [
            (131, 117, 10),
            (160, 81, 5),
            (118, 210, 5),
            (483, 76, 13),
            (513, 111, 7),
            (507, 194, 6),
        ]
    ]
    direction = rng.choice((-1, 1))
    turn_speed = rng.uniform(1.92, 3.12)
    scale = rng.uniform(0.968, 1.024) * (1.06 if name == "dog" else 1)
    n = len(levels)
    # Blink naturally once every couple of seconds. Pick a local pause when possible.
    blink_centers = []
    count = max(1, round(n / (FPS * 2.35)))
    for b in range(count):
        middle = round((b + rng.uniform(0.34, 0.66)) * n / count)
        a = max(3, middle - 4)
        z = min(n - 3, middle + 4)
        if a < z:
            blink_centers.append(a + int(np.argmin(levels[a:z])))
    bounce = velocity = 0.0
    for i, level in enumerate(levels):
        t = i / FPS
        frame = stage.copy()
        for x, y, r, p in glints:
            radius = max(2, round(r * (0.75 + 0.34 * math.sin(4.4 * t + p) + 0.12 * level)))
            sprite = twinkle(radius, r > 5)
            frame.paste(sprite, (x - radius, round(y - radius + 5 * math.sin(t * 1.8 + p))), sprite)
        lip = int(np.searchsorted([0.08, 0.29, 0.57, 0.84], level))
        blink = max((max(0, 2 - abs(i - c)) for c in blink_centers), default=0)
        turn = direction * math.sin(t * turn_speed) * min(1, (n - 1 - i) / 6)
        pose = 3 + round(3 * turn)
        actor = actor_image(folder, name, pose, lip, blink)
        # Integrate a damped spring with the base planted on the stage.
        velocity = 0.63 * velocity + 0.24 * (level - bounce)
        bounce += velocity
        lift = 0.028 * bounce + 0.012 * math.sin(t * 4.7)
        width = round(375 * scale * (1 - lift * 0.4))
        height = round(274 * scale * (1 + lift))
        character = actor.resize((width, height), RESAMPLE.BILINEAR)
        x = round(320 - width / 2 + 5 * turn) - (6 if name == "dino" else 0)
        y = round(305 - height - 3 * bounce)
        frame.paste(character, (x, y), character)
        yield frame.tobytes()


def render(source, destination, folder, animal):
    levels = envelope(source)
    temporary = destination.with_suffix(".part.mp4")
    args = [
        "ffmpeg",
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pixel_format",
        "rgb24",
        "-video_size",
        "640x360",
        "-framerate",
        str(FPS),
        "-i",
        "pipe:0",
        "-i",
        str(source),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-map_metadata",
        "-1",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        str(max(19, min(24, round(17 + len(levels) * 1.38 / FPS)))),
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "3",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-ac",
        "1",
        "-b:a",
        "88k",
        "-movflags",
        "+faststart",
        str(temporary),
    ]
    seed = hashlib.sha256(source.stem.encode()).digest()
    with subprocess.Popen(args, stdin=subprocess.PIPE) as encoder:
        for frame in frames(folder, animal, levels, seed):
            encoder.stdin.write(frame)
    if encoder.returncode:
        raise RuntimeError(f"Could not encode {source}")
    temporary.replace(destination)
    print(
        f"{destination.name} · {len(levels) / FPS:.2f}s · {destination.stat().st_size / 1000:.0f} KB",
        flush=True,
    )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--cache", type=Path, default=HERE / ".poses-v1")
    cli.add_argument("--skip-existing", action="store_true")
    args = cli.parse_args()
    files = []
    for item in sorted(args.source.iterdir()):
        genre = item.stem.split("-")[0].lower()
        if item.suffix.lower() in (".wav", ".mp3", ".m4a", ".flac", ".ogg") and genre in ACTORS:
            files.append((item, ACTORS[genre]))
    if not files:
        cli.error("No anime-*, drama-* or movie-* audio files found")
    if len({f.stem for f, _ in files}) != len(files):
        cli.error("Audio filenames must have unique stems")
    args.output.mkdir(exist_ok=True, parents=True)
    prepare(args.cache.resolve(), {actor for _, actor in files})
    for file, actor in files:
        destination = args.output / (file.stem + ".mp4")
        if not (args.skip_existing and destination.exists()):
            render(file, destination, args.cache, actor)


if __name__ == "__main__":
    main()
