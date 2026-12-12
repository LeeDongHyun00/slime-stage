"""Conneau et al. (2022), FLEURS, https://arxiv.org/abs/2205.12446.
Google FLEURS (ko_kr), https://huggingface.co/datasets/google/fleurs.
CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Select repeated Korean prompts and convert original float32 recordings to 16 kHz PCM16.
Run in a scratch directory using Python with NumPy and SciPy installed.
"""
import collections
import hashlib
import io
import json
import sys
import tarfile
import urllib.request
from pathlib import Path

import numpy as np
import scipy.io.wavfile as wav

base = 'https://huggingface.co/datasets/google/fleurs/resolve/main/data/ko_kr/'
sha = {
    'dev': '496edcb5323e75b4a2830f5b5623684a0baf86d3728101853fd4fe503372157c',
    'test': '3489e529f2aad18d3357b746c5f955941d258b79dc60d8a102d5bced2a223184',
    'train': '985d45a1ab3967f6851761bac8f7f325360eba3381ffed96f9ce920d3c24e9d9',
}


def prepare(split):
    archive = Path(split + '.tar.gz')
    tsv = Path(split + '.tsv')
    for path, name in [(tsv, tsv.name), (archive, 'audio/' + archive.name)]:
        if not path.exists():
            tmp = path.with_suffix('.download')
            urllib.request.urlretrieve(base + name, tmp)
            tmp.replace(path)
    with archive.open('rb') as f:
        assert hashlib.file_digest(f, 'sha256').hexdigest() == sha[split]
    groups = collections.defaultdict(list)
    for line in tsv.read_text(encoding='utf-8').splitlines():
        group, file, _, text, _, n, _ = line.split('\t')
        groups[int(group)].append((file, int(n), text))
    rows = {}
    selected = []
    durations = {}
    folder = Path('audio').resolve()
    folder.mkdir(exist_ok=True)
    for group, samples in groups.items():
        if len(samples) < 2:
            continue
        assert len(set(x[2] for x in samples)) == 1
        durations[group] = max(n for _, n, _ in samples)
        for filename, n, _ in samples:
            assert filename not in rows and Path(filename).name == filename
            rows[filename] = n
            selected.append(dict(group=group, file=str(folder / filename), split={'dev':'validation'}.get(split, split)))
    with tarfile.open(archive, 'r|gz') as tar:
        for member in tar:
            name = Path(member.name).name
            if name not in rows or not member.isfile():
                continue
            sample_rate, samples = wav.read(io.BytesIO(tar.extractfile(member).read()))
            assert sample_rate == 16000 and samples.shape == (rows.pop(name),)
            assert np.all(np.isfinite(samples)) and samples.dtype == np.float32
            pcm = np.rint(np.clip(samples, -1, 1)*32767).astype('int16')
            wav.write(folder / name, sample_rate, pcm)
    assert not rows
    selected.sort(key=lambda row:(durations[row['group']], row['group']))
    Path(split + '.json').write_text(json.dumps(selected, indent=1))
    print(split, len(selected), 'files',len(durations),'groups',sum(len(v)*(len(v)-1)//2 for v in groups.values()),'pairs')


if __name__ == '__main__':
    for split in sys.argv[1:] or sha:
        prepare(split)
    all_rows = []
    for split in sha:
        path = Path(split + '.json')
        if path.exists():
            all_rows.extend(json.loads(path.read_text()))
    assert len({r['file'] for r in all_rows}) == len(all_rows)
    Path('manifest.tmp').write_text(json.dumps(all_rows, indent=1))
    Path('manifest.tmp').replace('manifest.json')
