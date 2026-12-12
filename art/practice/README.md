# 한국어 대사 연습 영상 만들기

이전 버전의 연습 영상은 `art/slimes.blend`의 세 캐릭터를 사용합니다. 원본 애니메이션이나 실사 영상은 필요하지 않습니다. 대사 녹음은 사용 권한이 있는 오디오 파일을 준비하세요.

Python 3.10 이상과 NumPy, Pillow, FFmpeg(`libx264`, AAC), Blender 4.3을 사용합니다. 프로젝트 루트에서 다음과 같이 실행합니다.

```sh
python art/practice/generate.py /path/to/audio /path/to/video
```

| 오디오 예시 | 등장 캐릭터 | 결과 파일 |
| --- | --- | --- |
| anime-01.wav | 고양이 | anime-01.mp4 |
| drama-01.wav | 강아지 | drama-01.mp4 |
| movie-01.wav | 공룡 | movie-01.mp4 |

WAV, MP3, M4A, FLAC, OGG 형식을 읽습니다. 파일명에 위 세 접두사 중 하나와 하이픈을 넣어 주세요. 같은 이름의 결과 파일을 유지하려면 명령 끝에 `--skip-existing`을 추가합니다.

첫 실행 시 Blender가 각 캐릭터의 고개 방향과 손동작 일곱 가지, 입 모양 다섯 가지, 눈 깜빡임 세 단계를 렌더링합니다. 중간 이미지는 `art/practice/.poses-v1`에 보관됩니다. 모델 또는 `bake.py`를 바꾼 뒤에는 `--cache /path/to/new-folder`로 빈 폴더를 지정하면 다시 만듭니다.

`generate.py`는 프레임별 음량과 파형의 영점 교차율을 이용해 입의 벌어짐을 정하고 목소리의 강약에 맞게 몸을 움직입니다. 발음별 입 모양을 인식하지는 않습니다. 배경 조명과 동작 속도는 파일명에 따라 달라집니다. 출력은 640×360, 초당 24프레임, H.264 및 AAC 모노 형식입니다. 영상 길이는 원래 음성 길이를 한 프레임 단위로 올림합니다.

## 한국어 음성 생성

[VITS Mimic 3 한국어 KSS 모델](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-mimic3-ko_KO-kss_low.tar.bz2)의 압축을 풀어 사용합니다. [음성 모델 라이선스는 CC0](https://github.com/MycroftAI/mimic3-voices/blob/master/voices/ko_KO/kss_low/LICENSE)입니다. 모델 가중치는 저장소에 포함하지 않습니다. 한국어 발음 변환이 내장된 sherpa-onnx 1.12.26에서 확인했습니다.

```sh
python -m pip install sherpa-onnx==1.12.26 numpy soundfile Pillow
python art/speech.py /path/to/vits-mimic3-ko_KO-kss_low /tmp/takes anime drama movie
python art/practice/generate.py /tmp/takes art/practice/archive
python art/practice/check.py
```

기존 슬라임 영상은 개발 자료로만 보관합니다. 배포용 음원에는 오디오 트랙만 넣습니다.

```sh
for f in art/practice/archive/*.mp4; do
  name=$(basename "$f" .mp4)
  ffmpeg -nostdin -i "$f" -vn -c:a copy -movflags +faststart "public/lines/$name.m4a"
done
```

음성 생성 스크립트는 `src/durations.json`의 목표 발화 시간을 갱신합니다. 음성 합성 결과에 따라 길이가 조금씩 달라집니다. `art/import_scene.py`로 등록한 별도 영상이 있으면 해당 자료를 우선 재생합니다.
