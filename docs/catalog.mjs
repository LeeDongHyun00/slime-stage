import { writeFileSync } from 'node:fs'
import { clips, genres, videoKind } from '../src/clips.js'
const game = 'https://slime-stage-show.hp27654.chatgpt.site/'
let md = `# 명대사 90개와 관련 영상

ID를 누르면 게임에서 해당 영상을 미리 볼 수 있습니다. 국내 커뮤니티와 블로그에서 문구를 대조하고 공백과 문장 부호를 정리했습니다. 외부 플레이어를 사용할 때는 게임에서 한국어 합성 음성으로 채점합니다.

〈변호인〉은 대사 시작 시각을 확인했습니다. 하이라이트·예고편·관련 영상은 작품을 기준으로 선정해 대사 수록 여부와 위치가 다를 수 있습니다. [영상 정보와 대체 출처](${game}media.json) · [원음 영상 5편 ZIP](${game}open-movies.zip)

`
for (let i = 1; i < genres.length; i++) {
  md += `## ${genres[i]}\n\n| ID | 작품 | 대사 | 문구 출처 | 관련 영상 | 확인 범위 |\n|---|---|---|---|---|---|\n`
  for (const c of clips.filter((c) => c.genre === i)) {
    const host = new URL(c.source).hostname.replace(/^www\./, '')
    const scope = c.excerpt
      ? `${videoKind(c)} ${c.excerpt.start}~${c.excerpt.end}초 · ${c.excerpt.channel} · ${c.excerpt.evidence}`
      : '직접 등록한 원음 영상'
    const video = c.original ? `[MP4](../public/scenes/${c.id}.mp4)` : `[YouTube](${c.video})`
    md += `| [${c.id}](${game}?clip=${c.id}) | ${c.title} | ${c.line} | [${host}](${c.source}) | ${video} | ${scope.replaceAll('|', ' / ')} |\n`
  }
  md += '\n'
}
writeFileSync(new URL('./clips.md', import.meta.url), md.trimEnd() + '\n')
