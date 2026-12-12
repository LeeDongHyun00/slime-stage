import { writeFileSync } from 'node:fs'
import { clips, genres } from '../src/clips.js'
let md = `# 명대사 90개와 관련 영상

국내 커뮤니티와 팬 블로그에 올라온 문구를 대조하고 공백과 문장 부호를 정리했습니다. 게시글의 표현은 원작 대본이나 한국어 더빙과 다를 수 있습니다. 대사마다 외부 영상 제목과 게시 채널을 확인했습니다. 예고편, 인터뷰, 해설 등도 포함되며 해당 문장이 실제로 나오는 시각은 확인하지 못했습니다. 외부 영상은 출처 탐색용이고 게임에서 재생되는 영상은 직접 만든 슬라임 연습 영상입니다.

`
for (let i = 1; i < genres.length; i++) {
  md += `## ${genres[i]}\n\n| ID | 작품 | 대사 | 문구 출처 | 관련 영상 | 확인 범위 |\n|---|---|---|---|---|---|\n`
  for (const c of clips.filter((c) => c.genre === i)) {
    const host = new URL(c.source).hostname.replace(/^www\./, '')
    md += `| [${c.id}](../public/practice/${c.id}.mp4) | ${c.title} | ${c.line} | [${host}](${c.source}) | [${c.video.includes('naver.com') ? '네이버TV' : 'YouTube'}](${c.video}) | ${c.notes.replaceAll('|', ' / ')} |\n`
  }
  md += '\n'
}
writeFileSync(new URL('./clips.md', import.meta.url), md.trimEnd() + '\n')
