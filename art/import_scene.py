"""Prepare one rights-cleared local excerpt for the native player. Run from the project root."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

INDEX = Path('src/scenes.json')
FOLDER = Path('public/scenes')


def validate(key, start, end, *, limit=10):
    if not isinstance(key, str) or key not in json.loads(Path('src/durations.json').read_text()):
        raise ValueError('Unknown dialogue ID.')
    if (type(start) not in (int, float) or type(end) not in (int, float)
            or not start >= 0 or not 0.2 <= round(end - start, 6) <= limit):
        raise ValueError(f'Supply a nonnegative start and a duration of 0.2–{limit} seconds.')
    entry = key in json.loads(INDEX.read_text())
    if entry != (FOLDER / f'{key}.mp4').is_file():
        raise ValueError('Existing clip and index do not agree. Check both before importing.')
    return not entry


def install(key, source, start, end, *, mp4=False):
    """The caller must validate the dialogue ID and range before invoking FFmpeg."""
    duration = end - start
    if not source.is_file():
        raise ValueError('Local video file not found.')
    FOLDER.mkdir(exist_ok=True)
    path = FOLDER / f'{key}.mp4'
    with tempfile.TemporaryDirectory(dir=INDEX.parent) as work:
        output = Path(work) / 'clip.mp4'
        # Do not let an input masquerading as a video direct FFmpeg to another URL.
        subprocess.run([
            'ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-protocol_whitelist', 'file',
            *(['-f', 'mov'] if mp4 else []), '-ss', str(start), '-i', str(source.resolve()),
            '-t', str(duration), '-map', '0:V:0', '-map', '0:a:0',
            '-map_metadata', '-1', '-map_chapters', '-1', '-vf',
            'scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=960:540:(ow-iw)/2:(oh-ih)/2',
            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-c:a', 'aac', '-ac', '1',
            '-movflags', '+faststart', str(output),
        ], check=True, timeout=180, stderr=subprocess.DEVNULL)
        info = json.loads(subprocess.check_output([
            'ffprobe', '-v', 'error', '-of', 'json', '-show_streams', str(output)
        ], timeout=15, stderr=subprocess.DEVNULL))
        streams = info.get('streams', [])
        if (sorted(s['codec_name'] for s in streams) != ['aac', 'h264']
                or any(abs(float(s.get('duration', -1)) - duration) > .15 for s in streams)):
            raise ValueError('Incomplete video or audio within the selected range.')
        samples = subprocess.check_output([
            'ffmpeg', '-nostdin', '-v', 'error', '-i', str(output),
            '-vn', '-ar', '16000', '-f', 's16le', 'pipe:1',
        ], timeout=20, stderr=subprocess.DEVNULL)
        if not any(abs(v) >= 50 for v in memoryview(samples).cast('h')):
            raise ValueError('Selected audio is silent.')
        data = json.loads(INDEX.read_text())
        data[key] = round(duration, 3)
        candidate = Path(work) / 'scenes.json'
        candidate.write_text(json.dumps(data, indent=2, sort_keys=True) + '\n')
        # Never overwrite an existing file. Roll back a failed index publication.
        path.hardlink_to(output)
        try:
            candidate.replace(INDEX)
        except OSError:
            path.unlink()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('id', help='Dialogue ID from docs/clips.md')
    parser.add_argument('file', type=Path, help='Local source video file')
    parser.add_argument('start', type=float, help='Start of the line, seconds')
    parser.add_argument('end', type=float, help='End of the line, seconds')
    args = parser.parse_args()
    try:
        if not validate(args.id, args.start, args.end, limit=30):
            parser.error('An excerpt for this line already exists.')
        install(args.id, args.file, args.start, args.end)
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
