# 영상 출처와 구간 점검

[장면 설정](../src/clips.js)에는 영상 ID, 재생 구간, 채점할 짧은 영어 문장, 이해를 돕는 한국어 번역을 넣었습니다. 원본 미디어는 이 저장소에 포함하지 않습니다. 아래 링크는 YouTube에서 공식 영상의 지정한 시작 지점으로 이동합니다. 종료 시점은 게임 안에서만 적용됩니다.

| 작품 | 게시 채널 | 구간 | 원본 영상 |
| --- | --- | --- | --- |
| 겨울왕국 | DisneyMusicVEVO | 0–15초 | [Do You Want to Build a Snowman?](https://www.youtube.com/watch?v=TeQ_TTyLGMs&t=0s) |
| 토이 스토리 4 | Pixar | 0–17초 | [Toy Story 4 Official Trailer](https://www.youtube.com/watch?v=wmiIUN-7qhE&t=0s) |
| 모아나 | DisneyMusicVEVO | 0–18초 | [You're Welcome](https://www.youtube.com/watch?v=79DijItQXMM&t=0s) |
| 인어공주 | DisneyMusicVEVO | 0–20초 | [Part of Your World](https://www.youtube.com/watch?v=SXKlJuO07eM&t=0s) |
| 코코 | Pixar | 5–31초 | [Coco Official US Teaser Trailer](https://www.youtube.com/watch?v=zNCz4mQzfEI&t=5s) |

## 확인 범위

공개 oEmbed 정보와 영상 설명에서 제목, 채널 및 영상 ID를 확인했습니다. 작업 환경에서 YouTube 동영상 재생과 원본 자막 확인이 제한되어 위 구간은 추정치입니다. 뮤지컬 세 작품의 목표 발화 길이는 공개된 음원 타이밍 자료([겨울왕국](https://lrclib.net/api/get/7834069), [모아나](https://lrclib.net/api/get/7104161), [인어공주](https://lrclib.net/api/get/7868622))를 참고했습니다. 음원과 영상은 인트로 길이가 다를 수 있습니다.

## 장면 교체와 검수

1. 권리자가 공식으로 게시하고 임베드를 허용한 짧은 영상을 선택합니다. 짧은 분량만으로 저작물 이용 권한이 생기지는 않습니다.
2. `start`와 `end`는 원본 영상 첫 프레임부터 잰 초 단위 시각입니다. `duration`에는 채점 문장을 발화하는 데 걸리는 시간만 넣습니다.
3. 실제 게임 화면에서 모바일과 데스크톱에 각각 임베드가 표시되는지 확인합니다. 목표 문장 전체와 앞뒤 맥락이 재생되는지 듣고 필요하면 구간을 조절합니다.
4. `lang`을 실제 음성의 언어로 지정하고 `line`이 원문과 일치하는지 확인합니다. `translation`에는 한국어 안내를 씁니다.
