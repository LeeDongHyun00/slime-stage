import { writeFileSync } from 'node:fs'
import { clips, genres } from '../src/clips.js'
let md = `# 명대사 90개와 관련 영상

국내 커뮤니티와 블로그에서 문구를 대조하고 공백과 문장 부호를 정리했습니다. 한국어 채점에는 아래 ID에 연결한 한국어 합성 음성을 사용합니다. 하이라이트는 공식 채널 제목과 설명을 근거로 고른 구간이며 실제 대사 시각과 원문이 다를 수 있습니다. 음성 전용 항목의 외부 영상은 참고 링크입니다.

`
for (let i = 1; i < genres.length; i++) {
  md += `## ${genres[i]}\n\n| ID | 작품 | 대사 | 문구 출처 | 관련 영상 | 확인 범위 |\n|---|---|---|---|---|---|\n`
  for (const c of clips.filter((c) => c.genre === i)) {
    const host = new URL(c.source).hostname.replace(/^www\./, '')
    const scope = c.excerpt
      ? `${c.excerpt.timed ? '시작 확인' : '하이라이트'} ${c.excerpt.start}~${c.excerpt.end}초 · ${c.excerpt.channel} · ${c.excerpt.evidence}`
      : `음성 연습 · ${c.notes}`
    md += `| [${c.id}](../public/lines/${c.id}.m4a) | ${c.title} | ${c.line} | [${host}](${c.source}) | [${c.video.includes('naver.com') ? '네이버TV' : 'YouTube'}](${c.video}) | ${scope.replaceAll('|', ' / ')} |\n`
  }
  md += '\n'
}
writeFileSync(new URL('./clips.md', import.meta.url), md.trimEnd() + '\n')
