"""Run from the project root. Validate the muxed video, audio and active speech duration."""
import json
import re
import subprocess
from pathlib import Path

durations = json.loads(Path("src/durations.json").read_text())
videos = sorted(Path("art/practice/archive").glob("*.mp4"))
assert len(videos) == len(durations) == 90
for path in videos:
    meta = json.loads(subprocess.check_output([
        "ffprobe", "-loglevel", "error", "-show_streams", "-of", "json", path
    ]))
    streams = {s["codec_type"]: s for s in meta["streams"]}
    assert streams["video"]["codec_name"] == "h264", path
    assert streams["audio"]["codec_name"] == "aac", path
    duration = float(streams["video"]["duration"])
    assert abs(duration - float(streams["audio"]["duration"])) < .1, path
    assert abs(duration - durations[path.stem] - .375) < .1, path
    check = subprocess.run([
        "ffmpeg", "-nostdin", "-xerror", "-i", path, "-af", "volumedetect", "-f", "null", "-"
    ], capture_output=True, check=True, text=True)
    level = float(re.search(r"max_volume: (-?[0-9.]+)", check.stderr)[1])
    assert level > -16, path
print(f"Decoded {len(videos)} videos. All audio tracks are present and audible.")
