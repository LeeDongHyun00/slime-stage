import { anime } from './anime.js'
import { drama } from './drama.js'
import { movie } from './movie.js'
import scenes from './scenes.json' with { type: 'json' }
import durations from './durations.json' with { type: 'json' }

export const genres = ['전체', '애니', '드라마', '영화']
export const clips = Object.entries({ anime, drama, movie }).flatMap(([key, rows], index) =>
  rows.map((item, i) => {
    const id = key + '-' + String(i + 1).padStart(2, '0')
    return {
      ...item,
      id,
      genre: index + 1,
      lang: 'ko-KR',
      original: !!scenes[id],
      file: (scenes[id] ? './scenes/' : './practice/') + id + '.mp4',
      duration: scenes[id] ?? durations[id],
    }
  }),
)

export function pickStages(genre, count) {
  const pool = clips.filter((c) => !genre || c.genre === genre)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.filter((c, i) => pool.findIndex((x) => x.title === c.title) === i).slice(0, count)
}
