import { writeFileSync } from 'node:fs'
import { clips, genres, videoKind, available } from '../src/clips.js'
const game = 'https://slime-stage-show.hp27654.chatgpt.site/'
let md = `# 명대사 ${clips.length}개와 재생 구간

대사 ID를 누르면 게임에서 미리 볼 수 있습니다. 무작위 출제에는 대사 영상 ${available(0).length}개를 사용합니다. 재생, 다시 듣기, 녹음이 같은 구간에서 시작합니다. 시각은 공개 자막을 기준으로 정리했고 자동 자막 오인식, 번역, 앞뒤 여백에 따라 실제 발화와 차이가 날 수 있습니다. 나머지 ${clips.length - available(0).length}개는 음성 연습으로 선택할 수 있습니다. 관련 영상은 출처 확인용이며 게임에서 재생되지 않습니다.

문구 출처는 국내 게시물의 한국어 표현을 확인한 링크입니다. 일본 애니메이션은 일본어 대사와 한글 독음을 표시합니다. 〈은혼〉과 〈너에게 닿기를〉은 해당 한국어 문구를 일본어로 옮긴 연습 대사입니다. 유튜브 장면과 음성 연습은 표시된 언어의 합성 음성으로 채점합니다.

[영상 정보와 재생 링크](${game}media.json) · [원음 영상 5편 ZIP](${game}open-movies.zip)

`
for (let i = 1; i < genres.length; i++) {
  md += `## ${genres[i]}\n\n영상 ${available(i).length}개 · 음성 연습 ${clips.filter((c) => c.genre === i).length - available(i).length}개\n\n| ID | 작품 | 대사 | 문구 출처 | 영상 | 확인 범위 |\n|---|---|---|---|---|---|\n`
  for (const c of clips.filter((c) => c.genre === i)) {
    const host = new URL(c.source).hostname.replace(/^www\./, '')
    const e = c.excerpt
    const time = e?.timed ? ` ${e.start}~${e.end}초` : ''
    const scope = e ? `${videoKind(c)}${time} · ${e.channel} · ${e.evidence}` : '직접 등록한 원음 영상'
    const video = c.original
      ? `[MP4](../public/scenes/${c.id}.mp4)`
      : `[${e.timed ? '대사 구간' : '참고용'}](${c.video})`
    const line = c.reading ? c.line + '<br>' + c.reading : c.line
    md += `| [${c.id}](${game}?clip=${c.id}) | ${c.title} | ${line} | [${host}](${c.source}) | ${video} | ${scope.replaceAll('|', ' / ')} |\n`
  }
  md += '\n'
}
writeFileSync(new URL('./clips.md', import.meta.url), md.trimEnd() + '\n')
