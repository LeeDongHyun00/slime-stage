"""Render Korean practice takes with the CC0 KSS voice, preserving a short breath at each end."""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
import sherpa_onnx as so
import soundfile as sf


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('model', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('genres', nargs='+', choices=['anime','drama','movie'])
    parser.add_argument('--spoken-only', action='store_true', help='Only generate lines corrected from the video')
    args = parser.parse_args()
    vits = args.model.resolve()
    output = args.destination
    output.mkdir(exist_ok=True, parents=True)
    voice = so.OfflineTtsVitsModelConfig(model=str(next(vits.glob('*.onnx'))),
                                       tokens=str(vits / 'tokens.txt'),
                                       data_dir=str(vits / 'espeak-ng-data'))
    engine = so.OfflineTts(so.OfflineTtsConfig(
        model=so.OfflineTtsModelConfig(vits=voice, num_threads=2)))
    manifest = Path('src/durations.json')
    times = json.loads(manifest.read_text()) if manifest.exists() else {}
    for genre in args.genres:
        source = f"import {{ {genre} }} from './src/{genre}.js';console.log(JSON.stringify({genre}))"
        clips = json.loads(subprocess.check_output(['node','--input-type=module','-e',source]))
        for i, item in enumerate(clips,1):
            if args.spoken_only and not item.get('spoken'):
                continue
            text = item.get('spoken') or item['line']
            key = f'{genre}-{i:02d}'
            take = engine.generate(text,speed=0.92 if genre=='anime' else 0.98)
            samples = np.asarray(take.samples)
            rate = round(take.sample_rate * {'anime':1.07,'movie':0.94,'drama':1}[genre])
            indices = np.flatnonzero(np.abs(samples) > np.max(np.abs(samples)) * 0.012)
            samples = samples[max(0,indices[0]-rate//25):indices[-1]+rate//20]
            times[key] = round(len(samples)/rate,3)
            print(key, times[key],text,flush=True)
            samples = np.pad(samples*0.89/np.max(np.abs(samples)),(rate//8,rate//4))
            sf.write(output / (key+'.wav'), samples,rate)
    manifest.write_text(json.dumps(times,indent=2,sort_keys=True)+'\n')


if __name__ == '__main__':
    main()
