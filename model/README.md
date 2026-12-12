# 브라우저 음성 채점 모델

예시와 녹음 한 쌍이 비슷한 대사인지 구분하고, 리듬과 말하는 속도를 반영해 0~100점으로 환산합니다. 마이크 소리는 사용자의 브라우저 안에서 처리합니다. 앱 실행에 필요한 가중치와 런타임은 정적 사이트에 포함됩니다. Python은 재학습할 때만 사용합니다.

## 모델 구성

1. Web Audio로 16 kHz 모노 음성을 읽고 저주파 잡음, 앞뒤의 정적과 짧은 충격음을 줄입니다. 지속적인 무음과 변화가 거의 없는 신호를 걸러냅니다. 긴 대기 후 짧게 말한 경우에도 소리가 잡히도록 게임에서는 피크 계산에 상위 15프레임을 포함합니다. 분석 길이는 약 11.5초까지입니다.
2. 25 ms 창과 10 ms 간격으로 80개 대역의 로그 멜 스펙트럼을 생성합니다. [Whisper Tiny 다국어 모델의 양자화된 인코더](https://huggingface.co/Xenova/whisper-tiny)에서 앞 세 개 블록을 가져오고, 입력 길이에 따라 위치 벡터를 자르게 했습니다. 이 부분의 사전 학습 가중치는 고정했습니다. 모델은 문자를 생성하지 않습니다.
3. 두 번째와 세 번째 블록의 특징을 40 ms 단위로 묶고 정규화합니다. 동적 시간 정합(DTW)으로 두 목소리의 속도 차이를 맞춥니다. 정합 경로에서 각 블록의 코사인 유사도 평균과 20·80 백분위수, 총 여섯 값을 구합니다. 녹음 길이나 문장 번호는 분류 입력에 넣지 않습니다.
4. 한국어 낭독 데이터로 학습한 로지스틱 회귀 모델([계수](../src/scoring/weights.json))이 여섯 값을 한 점수로 결합합니다. 학습한 표준화 계수는 선형식에 합쳤습니다. [채점 코드](../src/scoring/score.js)에서 로짓에 온도 0.65를 적용해 게임의 점수 분포를 조정합니다. 이 값은 음절별 정확도나 정답 확률을 뜻하지 않습니다.
5. 리듬은 시간축 정합 경로에서의 상대 음량 차이와 시간 차이, 속도는 앞뒤 정적을 제거한 두 길이의 비율입니다. 두 항목을 0~1로 두면 총점은 아래와 같습니다. 대사 길이가 두 배 이상 차이 나는 부분 녹음은 추가로 감점됩니다.

```text
반올림(발음 유사도 점수 × (0.72 + 0.16 × 리듬 + 0.12 × 속도) × min(1, 1.8 × 속도))
```

계산은 Web Worker에서 ONNX Runtime Web의 단일 스레드 WASM으로 수행합니다. 같은 무대의 두 번째 플레이어부터 예시 특징을 재사용합니다. 모델이 로드되지 않으면 기기 내 켑스트럼과 시간 정합으로 기본 점수를 계산하고 결과 화면에 표시합니다.

## 한국어 분류기 평가

[Google FLEURS](https://huggingface.co/datasets/google/fleurs) 한국어 낭독 자료에서 같은 문장의 녹음이 두 개 이상인 경우만 골랐습니다. 2,175개 녹음 중 발화 구간 조건을 통과한 2,165개를 사용했습니다. 문장별로 처음 13%, 21%, 30%, 41% 중 한 길이를 적용해 짧은 게임 대사와 비슷하게 만들었습니다. 발화자가 다르면 잘린 마지막 단어가 다를 수 있습니다. 같은 문장의 가능한 녹음 쌍마다, 두 번째 녹음과 길이가 가장 비슷한 다른 문장 하나를 같은 분할에서 골랐습니다. 문장이 겹치지 않는 공개 학습·검증·시험 분할을 유지했습니다.

| 분할 | 전체 쌍 | 같은 문장 정답 | 다른 문장 정답 | 이진 분류 정확도 | ROC AUC |
|---|---:|---:|---:|---:|---:|
| 학습 | 2,180 | 790 / 1,090 | 1,051 / 1,090 | 84.45% | 0.8159 |
| 검증 | 230 | 110 / 115 | 103 / 115 | 92.61% | 0.9776 |
| 시험 | 234 | 111 / 117 | 111 / 117 | 94.87% | 0.9712 |

[결과 파일](metrics.json)은 로짓 0을 분류 경계로 사용합니다. 위 결과는 읽은 문장을 구별하는 시험입니다. 게임의 최종 점수, 원어민 발음 평가, 소음이 있는 실제 휴대폰 녹음의 정확도로 해석할 수 없습니다. 화자 ID가 없어 화자가 서로 다른지 보장할 수 없습니다. 짧은 감탄사, 성대모사, 사투리, 배경 음악과 여러 사람이 동시에 말하는 장면에서 오차가 커질 수 있습니다. 영어 대사는 동일 다국어 특징을 사용하며 별도 영어 낭독 평가를 하지 않았습니다.

## 재현

프로젝트 루트에서 Python 3.12, Node.js 22.12 이상을 사용합니다. 빈 임시 디렉터리에 다운로드와 중간 결과를 보관합니다. 원본 음성이나 개인 녹음을 저장소에 커밋할 필요가 없습니다.

```sh
npm ci
work=$(mktemp -d)
python -m venv "$work/venv"
. "$work/venv/bin/activate"
python -m pip install -r model/requirements.txt
curl -fL https://huggingface.co/Xenova/whisper-tiny/resolve/main/onnx/encoder_model_quantized.onnx -o "$work/base.onnx"
python model/export.py "$work/base.onnx"
repo="$PWD"
(cd "$work" && python "$repo/model/corpus.py")
node model/make_inputs.mjs "$work/manifest.json" "$work/features"
python model/encode.py "$work/features"
node model/pairs.mjs "$work/features"
python model/train.py "$work/features"
npm test
npm run build
```

빌드 후 `npx vite preview --port 3100`을 실행하고 별도 터미널에서 `node model/browser.mjs`로 브라우저 추론을 검사합니다. FFmpeg와 Playwright용 Chromium이 필요합니다. 한국어 예시 90개, 영어 영상 5개에서 같은 음원의 음량을 34%로 줄인 경우와 길이가 가장 비슷한 다른 대사를 비교합니다.

## 출처

- [Conneau 외, FLEURS (2022)](https://arxiv.org/abs/2205.12446), Google, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 한국어 녹음을 PCM16으로 변환하고 구간을 잘라 학습 및 평가에 사용했습니다. 원본 데이터를 재배포하지 않습니다.
- [OpenAI Whisper](https://github.com/openai/whisper), [MIT](../public/Whisper-LICENSE.txt). Xenova 양자화 버전에서 음성 인코더를 발췌하고 입력 길이를 조정했습니다.
- [ONNX Runtime](../public/ONNX-LICENSE.txt), [fft.js](../public/FFT-LICENSE.txt).
