"""Check archived Korean videos and the updated reference audio."""
import json
import re
import subprocess
from pathlib import Path

durations = json.loads(Path("src/durations.json").read_text())
source = ('import {anime} from "./src/anime.js"; import {drama} from "./src/drama.js"; '
          'console.log(JSON.stringify([anime, drama]))')
anime, drama = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", source]))
updated = {f"anime-{i:02d}" for i, row in enumerate(anime, 1) if row.get("ja")}
updated.update(f"drama-{i:02d}" for i, row in enumerate(drama, 1) if row.get("spoken"))
videos = sorted(Path("art/practice/archive").glob("*.mp4"))
assert len(videos) == len(durations) == 90
assert {v.stem for v in videos} == durations.keys()
assert updated <= durations.keys()


def check(path):
    meta = json.loads(subprocess.check_output([
        "ffprobe", "-loglevel", "error", "-show_streams", "-of", "json", path
    ]))
    streams = {s["codec_type"]: s for s in meta["streams"]}
    assert streams["audio"]["codec_name"] == "aac", path
    duration = float(streams["audio"]["duration"])
    if path.suffix == ".mp4":
        assert streams["video"]["codec_name"] == "h264", path
        assert abs(float(streams["video"]["duration"]) - duration) < .1, path
    else:
        assert len(meta["streams"]) == 1, path
    # These archived titles used older reference tracks with different lengths.
    if path.stem not in updated or path.suffix == ".m4a":
        assert abs(duration - durations[path.stem] - .375) < .1, path
    decoded = subprocess.run([
        "ffmpeg", "-nostdin", "-xerror", "-i", path, "-af", "volumedetect", "-f", "null", "-"
    ], capture_output=True, check=True, text=True)
    level = float(re.search(r"max_volume: (-?[0-9.]+)", decoded.stderr)[1])
    assert level > -16, path


for path in videos:
    check(path)
for key in sorted(updated):
    check(Path("public/lines") / f"{key}.m4a")
print(f"Checked {len(videos)} archived videos and {len(updated)} updated reference tracks.")
