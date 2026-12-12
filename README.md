# 따라쟁이 슬라임

[웹에서 플레이](https://slime-stage-show.hp27654.chatgpt.site/) · [대사집 열기](https://slime-stage-show.hp27654.chatgpt.site/?library=anime) · [90개 대사와 영상 출처](docs/clips.md) · [Blender 원본](art/slimes.blend)

스마트폰, 태블릿, 데스크톱 한 기기로 1~4명이 한국어 대사를 따라 하는 파티 게임입니다.

![따라쟁이 슬라임 시작 화면](docs/game.jpg)

[원음 더빙 바로 시작](https://slime-stage-show.hp27654.chatgpt.site/?mode=dub) · [채점 모델과 검증](model/README.md) · [오픈무비 저작자 표시](public/films/CREDITS.md)

## 플레이

1. 게임 시작 화면에서 1~4명, 무대 1~5개를 정합니다. 고양이·강아지·공룡 슬라임과 색상을 고르고 이름을 바꿀 수 있습니다.
2. **원음 더빙**은 전체 장르에서 선택합니다. 영어 대사 장면 5편을 편집해 게임에 넣었습니다. 화면 아래 재생과 다시 듣기로 조작하고 한국어 번역을 참고해 영어 원음을 따라 합니다. 영상 안에는 재생 버튼이 없습니다.
3. **한국어 명대사**는 애니·드라마·영화 각 30개 중에서 출제합니다. **대사집**에서 작품이나 대사를 검색하고 **미리보기 → 무대 선택**으로 원하는 작품을 먼저 플레이할 수 있습니다. 재생한 뒤 대사 직전에 녹음 시작을 누르고 화면에 표시된 한국어를 따라 합니다. 유튜브 음원은 추출하지 않습니다. 해외 작품을 포함해 한국어 대사에 맞춘 합성 음성을 채점 기준으로 사용합니다.
4. **내 영상으로 시작**에서는 오디오가 있는 10초 이하의 동영상 1~5개를 선택할 수 있습니다. 선택한 파일은 이 기기에서만 사용합니다. 대사를 타이핑할 필요가 없습니다.
5. 녹음할 때 영상이 소리 없이 재생됩니다. 차례대로 녹음을 마치면 슬라임이 등장해 녹음한 목소리를 순서대로 들려줍니다. 토마토(0~19), 구긴 종이(20~39), 박수(40~59), 별(60~79), 꽃과 색종이(80~100)로 관객이 반응합니다. 무대마다 커튼이 닫히고 마지막 커튼콜에서 합산 순위를 보여 줍니다.

## 대사집 영상

[애니 30개](https://slime-stage-show.hp27654.chatgpt.site/?library=anime) · [드라마 30개](https://slime-stage-show.hp27654.chatgpt.site/?library=drama) · [영화 30개](https://slime-stage-show.hp27654.chatgpt.site/?library=movie) · [원음 5편](https://slime-stage-show.hp27654.chatgpt.site/?library=films)

[명대사와 출처](docs/clips.md)에는 대사마다 게임 미리보기와 공식 영상 링크가 있습니다. [〈변호인〉](https://slime-stage-show.hp27654.chatgpt.site/?clip=movie-23)은 대사 시작 시각을 확인했습니다. 하이라이트 54개·예고편 28개·관련 영상 7개는 대사 수록 여부와 정확한 시각을 확인하지 못했습니다. 일부 해외 작품은 한국어 대사와 언어가 다릅니다.

공식 플레이어에서 기본 컨트롤을 끄고 최대 40초씩 재생합니다. 유튜브 로고, 제목, 광고, 재생 제한은 플레이어와 지역 설정에 따라 달라집니다. 12개 작품에는 대체 출처 20개를 추가했습니다. 플레이어가 오류를 알리면 다른 출처가 있는 경우 자동으로 전환합니다. **다른 출처** 버튼으로 직접 바꿀 수도 있습니다.

## 다운로드와 영상 등록

- **대사집 → 원음**에서 [오픈무비 발췌 영상 5편](public/films/CREDITS.md)을 개별 MP4로 저장하거나 [출처가 포함된 ZIP](https://slime-stage-show.hp27654.chatgpt.site/open-movies.zip)을 받을 수 있습니다. [영상 정보와 재생 링크 JSON](https://slime-stage-show.hp27654.chatgpt.site/media.json)에는 명대사 90개의 외부 재생 정보와 원음 5편의 다운로드 경로, 용량, SHA-256이 들어 있습니다. 공식 플레이어로 제공하는 영상은 다운로드에 포함하지 않습니다.
- **대사집 → 영상 관리 → 목록 가져오기**에서 직접 다운로드가 허용된 MP4 목록을 불러옵니다. 해당 탭에서 선택한 대사에 영상이 연결되고 지정한 구간의 원음으로 채점합니다. [목록 형식과 서버 일괄 등록](art/IMPORT.md)을 참고하세요.
- 직접 배포할 수 있는 영상은 서버에서 아래 명령으로 1~90개를 내려받고 구간을 추출해 빌드할 수 있습니다. 입력 파일은 저장소 밖에 보관하세요.

```sh
python -B art/import_catalog.py /path/to/clips.json
npm run build
```

[음성 자료 제작 방법](art/practice/README.md) · [슬라임 모델 제작 방법](art/README.md)

## 녹음과 채점

HTTPS 또는 localhost와 마이크가 필요합니다. 마이크 녹음을 서버로 보내지 않고 브라우저 안에서 채점합니다. 녹음은 해당 무대가 끝나거나 게임에서 나갈 때 해제됩니다. 유튜브 모드에서는 영상 재생을 위해 유튜브와 통신합니다.

첫 실행 시 사이트에서 약 7MB 인코더와 약 11MB WASM 실행 파일을 받습니다(압축 전 기준). 별도 음성 API나 추론 서버가 필요하지 않습니다. [학습 코드와 분류기 시험 결과](model/README.md)를 공개합니다. 발음 유사도, 리듬, 속도를 이용한 놀이용 점수이며 무음은 0점입니다. 모델을 불러오지 못한 경우 기본 음향 비교를 사용하고 결과 화면에서 구분합니다.

## 개발

Node.js 22.12 이상을 권장합니다.

```sh
npm ci
npm run dev
```

개발 서버는 <http://localhost:3000>에서 실행됩니다. 배포 시 `npm run build`로 만든 `dist/` 전체를 HTTPS 정적 서버에 올립니다. 별도 게임 서버와 API 키는 필요하지 않습니다.

```sh
npm test
npx playwright install chromium
npm run e2e
npm run build
python art/practice/check.py
node docs/catalog.mjs
python -B art/test_import_catalog.py
python -B art/check_embeds.py --output /tmp/embeds.json
```

브라우저 테스트는 가상 마이크와 유튜브 모의 프레임, 실제 녹음·재생 및 로컬 추론을 사용합니다. `check_embeds.py`는 유튜브의 미리보기 허용 상태를 확인합니다. 실제 휴대폰의 마이크 권한과 성능, 외부 채널별 재생 여부는 환경에 따라 다릅니다. 이미 설치된 Chromium은 `CHROMIUM_PATH`, 실행 중인 테스트 서버는 `GAME_TEST_URL`로 지정합니다. 영상 일괄 검증에는 FFmpeg와 ffprobe가 필요합니다.

[주아체](public/Jua-LICENSE.txt) · [Lucide](public/Lucide-LICENSE.txt) · [Whisper](public/Whisper-LICENSE.txt) · [fft.js](public/FFT-LICENSE.txt) · [ONNX Runtime](public/ONNX-LICENSE.txt). 무대 배경과 타이틀은 이미지 생성 도구로 제작했습니다.
