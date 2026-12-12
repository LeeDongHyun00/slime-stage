# 따라쟁이 슬라임

Blender 4.3.2에서 `slimes.blend`를 열고 타임라인에서 프레임을 바꾸면 모델을 하나씩 볼 수 있습니다. 1번은 고양이(`cat`), 2번은 강아지(`dog`), 3번은 공룡(`dino`)입니다. 각 모델은 해당 이름의 빈 오브젝트 아래에 몸체와 얼굴, 귀 등으로 나누어 두었습니다.

웹에서는 모바일에서도 가볍게 표시하도록 Cycles로 미리 렌더링한 투명 WebP 세 장을 사용합니다. 기본 몸 색상은 고양이 분홍, 강아지 노랑, 공룡 민트입니다.

### 다시 만들기

프로젝트 루트에서 Blender 4.3과 WebP를 지원하는 ImageMagick 6의 `convert` 명령으로 실행합니다.

```sh
# 낮은 해상도로 먼저 확인합니다. PNG가 art/proofs에 생성됩니다.
blender -b --factory-startup -P art/mascots.py -- draft

# 모델 파일과 웹용 이미지를 다시 생성합니다.
./art/render.sh
```

`render.sh`는 `mascots.py`의 설정으로 `art/slimes.blend`와 `public/characters/*.webp`를 덮어씁니다. Blender에서 직접 수정한 작업은 다른 파일명으로 저장해 두세요.
