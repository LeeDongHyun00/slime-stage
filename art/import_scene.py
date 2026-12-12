"""Prepare one rights-cleared local excerpt for the native player. Run from the project root."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile


def import_scene():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('id', help='Dialogue ID from docs/clips.md')
    parser.add_argument('file', type=Path, help='Local source video file')
    parser.add_argument('start', type=float, help='Start of the line, seconds')
    parser.add_argument('end', type=float, help='End of the line, seconds')
    args = parser.parse_args()
    duration = args.end - args.start
    if args.id not in json.loads(Path('src/durations.json').read_text()):
        parser.error('Unknown dialogue ID')
    if not args.file.is_file() or not args.start >= 0 or not 0.2 <= duration <= 30:
        parser.error('Supply a local video and a short dialogue range of 0.2–30 seconds.')
    folder = Path('public/scenes')
    folder.mkdir(exist_ok=True)
    path = folder / (args.id + '.mp4')
    if path.exists():
        parser.error('An excerpt for this line already exists.')
    with tempfile.TemporaryDirectory(dir=folder) as work:
        output = Path(work) / 'clip.mp4'
        subprocess.run([
            'ffmpeg', '-nostdin', '-v', 'error', '-ss', str(args.start),
            '-i', str(args.file.resolve()), '-t', str(duration), '-map', '0:v:0', '-map', '0:a:0',
            '-map_metadata', '-1', '-map_chapters', '-1', '-vf',
            'scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=960:540:(ow-iw)/2:(oh-ih)/2',
            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-c:a', 'aac', '-ac', '1',
            '-movflags', '+faststart', str(output),
        ], check=True)
        info = json.loads(subprocess.check_output([
            'ffprobe', '-v', 'error', '-of', 'json', '-show_streams', str(output)
        ]))
        if len(info['streams']) != 2 or any(abs(float(s['duration'])-duration) > .15 for s in info['streams']):
            parser.error('Incomplete video or audio within the selected range.')
        output.rename(path)
    manifest = Path('src/scenes.json')
    data = json.loads(manifest.read_text())
    data[args.id] = round(duration, 3)
    manifest.write_text(json.dumps(data, indent=2, sort_keys=True) + '\n')


if __name__ == '__main__':
    import_scene()
