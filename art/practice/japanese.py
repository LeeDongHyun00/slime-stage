"""Generate just the Japanese reference tracks. Run from the repository root."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

from misaki.cutlet import Cutlet
import numpy as np
import onnxruntime as ort

RATE = 24000
DURATIONS = Path('src/durations.json')
LINES = Path('public/lines')
# SHA-256 for onnx-community/Kokoro-82M-v1.0-ONNX at 1939ad2.
WEIGHTS = {
    'model_quantized.onnx': 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
    'tokenizer.json': '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
    'jf_alpha.bin': '56b479360aad9f367aeb8cef908f9201cf48b4555e488c5f4590c9dfcd978bb6',
    'jm_kumo.bin': '09e959d239724c734d65661f06f14cdabcddfd476bfaaad905a937099ae9e64f',
}
# Select a neutral reading for each line. The model has no character voices.
ALPHA = {2, 4, 5, 6, 9, 12, 13, 25, 28}


def pronounce(g2p, line):
    # Avoid reading the surname Anzai as Ansei or nani-ka as nan-ka.
    text = line.replace('安西', 'アンザイ').replace('何か', 'なにか')
    phones, _ = g2p(text)
    # Unidic splits these names into words. Join them to remove unnatural pauses.
    for old, new in [('aɴ ʣai', 'anʣai'), ('kaka ɾoʔto', 'kakaɾoʔto'), ('inɯ jaɕa', 'inɯjaɕa')]:
        phones = phones.replace(old, new)
    return phones


def render(session, vocab, vectors, phones):
    ids = [vocab[p] for p in phones]
    if not 1 <= len(ids) <= len(vectors):
        raise ValueError('Unexpected phoneme count')
    samples = session.run(None, {
        'input_ids': np.array([[0, *ids, 0]], dtype=np.int64),
        'style': vectors[len(ids) - 1:len(ids)],
        'speed': np.array([.96], dtype=np.float32),
    })[0][0]
    active = np.flatnonzero(abs(samples) > np.max(np.abs(samples)) * .012)
    if not active.size:
        raise ValueError('Speech synthesis produced no audible speech')
    return samples[max(0, active[0] - RATE // 25):active[-1] + RATE // 20]


def encode(path, speech):
    padded = np.pad(speech * .89 / np.max(np.abs(speech)), (RATE // 8, RATE // 4))
    subprocess.run([
        'ffmpeg', '-loglevel', 'error', '-nostdin', '-f', 'f32le', '-ac', '1', '-ar', str(RATE),
        '-i', 'pipe:0', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', str(path),
    ], input=padded.astype('<f4').tobytes(), check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path)
    model = parser.parse_args().model
    for name, digest in WEIGHTS.items():
        with (model / name).open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != digest:
                raise ValueError(f'Unexpected model checksum for {name}')
    source = 'import {anime} from "./src/anime.js"; console.log(JSON.stringify(anime))'
    anime = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', source]))
    g2p = Cutlet()
    config = ort.SessionOptions()
    config.intra_op_num_threads = 2
    session = ort.InferenceSession(str(model / 'model_quantized.onnx'), sess_options=config,
                                   providers=['CPUExecutionProvider'])
    vocab = json.loads((model / 'tokenizer.json').read_text())['model']['vocab']
    voices = {name: np.fromfile(model / f'{name}.bin', dtype='<f4').reshape(-1, 256)
              for name in ('jf_alpha', 'jm_kumo')}
    durations = json.loads(DURATIONS.read_text())
    with tempfile.TemporaryDirectory(dir=DURATIONS.parent) as temp:
        work = Path(temp)
        for i, row in enumerate(anime, 1):
            if not row.get('ja'):
                continue
            key = f'anime-{i:02d}'
            voice = 'jf_alpha' if i in ALPHA else 'jm_kumo'
            phones = pronounce(g2p, row['ja'])
            speech = render(session, vocab, voices[voice], phones)
            encode(work / f'{key}.m4a', speech)
            durations[key] = round(len(speech) / RATE, 3)
            print(key, voice, durations[key], row['ja'], phones, flush=True)
        for track in work.glob('*.m4a'):
            track.replace(LINES / track.name)
        manifest = work / 'durations.json'
        manifest.write_text(json.dumps(durations, indent=2, sort_keys=True) + '\n')
        manifest.replace(DURATIONS)


if __name__ == '__main__':
    main()
