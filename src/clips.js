import { anime } from './anime.js'
import { drama } from './drama.js'
import { movie } from './movie.js'
import scenes from './scenes.json' with { type: 'json' }
import durations from './durations.json' with { type: 'json' }
import excerpts from './excerpts.json' with { type: 'json' }
import open from './open.json' with { type: 'json' }

export const genres = ['전체', '애니', '드라마', '영화']
export const clips = Object.entries({ anime, drama, movie }).flatMap(([key, rows], index) =>
  rows.map((item, i) => {
    const id = key + '-' + String(i + 1).padStart(2, '0')
    const excerpt = scenes[id] ? null : excerpts[id]
    return {
      ...item,
      // Preserve the Korean phrase for searching and crediting its source only.
      line: item.ja || item.spoken || item.line,
      searchLine: item.line,
      lang: item.ja ? 'ja' : 'ko',
      id,
      genre: index + 1,
      excerpt,
      original: !!scenes[id],
      related: item.video,
      video: excerpt
        ? 'https://www.youtube.com/watch?v=' + excerpt.id + (excerpt.start ? '&t=' + excerpt.start + 's' : '')
        : item.video,
      file: scenes[id] ? './scenes/' + id + '.mp4' : './lines/' + id + '.m4a',
      duration: scenes[id] ?? durations[id],
    }
  }),
)
export const films = open.map((item) => ({
  ...item,
  genre: 0,
  original: true,
  file: './films/' + item.id + '.mp4',
}))

const builtIns = clips.slice()
export function setSessionVideos(downloads) {
  for (const { id, file, start, end, duration } of downloads) {
    const index = clips.findIndex((c) => c.id === id)
    if (index < 0) throw Error('알 수 없는 대사입니다.')
    if (clips[index].range) URL.revokeObjectURL(clips[index].file)
    clips[index] = {
      ...builtIns[index],
      file,
      original: true,
      excerpt: null,
      duration,
      range: { start, end },
    }
  }
}
export function clearSessionVideos() {
  for (let i = 0; i < clips.length; i++) {
    if (clips[i].range) URL.revokeObjectURL(clips[i].file)
    clips[i] = builtIns[i]
  }
}
export const hasScene = (c) => c.original || Boolean(c.excerpt?.timed)
export const videoKind = (c) =>
  c.original ? (c.range ? '가져온 영상' : '원음 영상') : hasScene(c) ? '대사 영상' : '음성 연습'
export function available(genre) {
  return clips.filter((c) => (!genre || c.genre === genre) && hasScene(c))
}

export function pickStages(genre, count, first, source = available(genre)) {
  const pool = source.filter((c) => c.title !== first?.title)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return (first ? [first, ...pool] : pool)
    .filter((c, i, list) => list.findIndex((x) => x.title === c.title) === i)
    .slice(0, count)
}
