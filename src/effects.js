import './effects.css'

// Each sticker has its own SVG document, so local gradient IDs are safe to reuse.
function sticker(content, light, dark) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><radialGradient id="ink" cx=".38" cy=".26" r=".74">
      <stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/>
    </radialGradient></defs>
    <g stroke-linejoin="round" stroke-linecap="round">${content}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

const tomato = sticker(
  `
  <path d="M49 19C17 9 0 33 9 63C17 93 48 94 56 91C90 94 104 49 84 28Q71 12 49 19Z"
    fill="url(#ink)" stroke="#991336" stroke-width="4"/>
  <path d="M24 46Q25 39 31 37" fill="none" stroke="#fff2dd" stroke-width="8"/>
  <path d="M44 20L24 11L35 25L21 31L44 30L53 44L57 30L78 32L65 22L78 12L53 18L57 5L49 5Z"
    fill="#9ada38" stroke="#398638" stroke-width="3"/>`,
  '#ff9055',
  '#f00630',
)
const splat = sticker(
  `
  <path fill="url(#ink)" d="M32 26C49 36 43 3 52 8S51 36 75 20S65 38 73 42S99 39 98 49S67 47 76 64S66 72 63 68S63 99 55 97S51 63 27 80S32 64 22 57S-3 54 4 43S24 48 27 41S5 12 15 12Z"/>
  <path d="M35 41l2 -2M17 26l2 2M81 78l1 1" stroke="#ffd39f" stroke-width="5"/>`,
  '#ff6340',
  '#ec0027',
)
const paper = sticker(
  `
  <path fill="url(#ink)" stroke="#8779a1" stroke-width="4" d="M9 45L17 23L40 10L55 15L73 14L89 34L85 51L90 66L63 88L39 81L21 82L11 68Z"/>
  <path fill="#acaacf" d="M11 45L31 52L50 40L41 65L62 83L36 76Z M83 34L66 55L52 53L74 64L85 52Z M30 17L37 33L58 19L36 25Z"/>
  <path fill="#fff" d="M48 39L68 23L71 30L61 44Z"/>`,
  '#fff',
  '#d0ceeb',
)
const clap = sticker(
  `
  <defs><path id="hand" d="M30 86Q16 71 17 60L13 39Q14 31 21 37L26 47L26 18Q29 11 35 17L36 39L39 11Q44 5 48 13L47 38L52 17Q58 12 60 20L57 42L63 28Q70 25 70 33L63 61Q60 74 49 85Z"
    stroke="#bc5b23" stroke-width="3" fill="url(#ink)"/></defs>
  <use href="#hand" transform="translate(16 0) rotate(12 45 62)"/>
  <use href="#hand" transform="translate(0 6) rotate(-6 45 62)"/>
  <path d="M8 21L4 16M16 11L14 5M83 15L91 9M87 25L96 23" stroke="#fff6a2" stroke-width="6"/>
  <path d="M26 57L28 63" stroke="#fff6a2" stroke-width="5"/>`,
  '#fff7bd',
  '#ffae2a',
)
const star = sticker(
  `
  <path fill="url(#ink)" stroke="#d97809" stroke-width="4" d="M43 9Q50 -1 57 9L68 31L90 35Q101 38 93 47L77 64L79 85Q80 97 69 91L50 81L28 91Q18 95 20 84L23 63L6 46Q-1 37 10 34L32 31Z"/>
  <path stroke="#fff" stroke-width="6" d="M44 30L49 20"/>`,
  '#fff7a3',
  '#ffb000',
)
const glint = sticker(`<path fill="#fff7b1" d="M50 0Q57 43 91 50Q57 57 50 100Q43 57 9 50Q43 43 50 0"/>`)
function blossom(color) {
  return sticker(
    `
    <path fill="url(#ink)" stroke="#b11559" stroke-width="3" d="M50 20C56 -7 90 8 78 34C104 29 103 70 78 65C90 92 55 107 50 80C42 107 8 92 22 65C-5 70 -6 29 22 34C12 8 44 -7 50 20Z"/>
    <circle cx="50" cy="50" r="18" fill="#ffce29" stroke="#eb6d02" stroke-width="3"/>
    <circle cx="45" cy="44" r="5" fill="#fff6c2"/>`,
    '#fff8dc',
    color,
  )
}
const flowers = [blossom('#ff5b95'), blossom('#ff2544'), blossom('#ffac43')]

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const rand = (min, max) => min + Math.random() * (max - min)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let audience
let cleanup

function overlay() {
  const layer = document.createElement('div')
  layer.className = 'stage-fx'
  layer.setAttribute('aria-hidden', 'true')
  document.body.append(layer)
  return layer
}

export function clearEffects() {
  clearTimeout(cleanup)
  audience?.remove()
  audience = null
}

function fly(art, size, delay, duration, frames, easing = 'linear') {
  const item = document.createElement('i')
  item.style.width = size + 'px'
  if (art.startsWith('#')) {
    item.className = 'stage-fx-paper'
    item.style.backgroundColor = art
  } else {
    item.style.backgroundImage = art
  }
  audience.append(item)
  item.animate(
    frames.map(([offset, x, y, scale, spin, opacity = 1]) => ({
      offset,
      opacity,
      transform: `translate(-50%, -50%) translate(${x}vw, ${y}vh) rotate(${spin}deg) scale(${scale})`,
    })),
    { delay, duration, easing, fill: 'both' },
  )
}

export function celebrate(score) {
  clearEffects()
  const band = Math.min(4, Math.max(0, Math.floor(score / 20)))
  const size = Math.min(84, innerWidth * 0.135, innerHeight * 0.12)
  const still = reduced()
  audience = overlay()
  cleanup = setTimeout(clearEffects, still ? 950 : 3400)
  audienceSound(band)
  if (still) {
    const icon = [tomato, paper, clap, star, flowers[0]][band]
    for (const x of [19, 81])
      fly(icon, size, 0, 900, [
        [0, x, 43, 1, 0, 0],
        [0.15, x, 43, 1, 0],
        [0.75, x, 43, 1, 0],
        [1, x, 43, 1, 0, 0],
      ])
    return
  }

  for (let i = 0; i < (band < 3 ? 6 : 16); i++) {
    const side = i % 2 ? 1 : -1
    const x = 50 + side * rand(7, band < 2 ? 17 : 37)
    const y = rand(34, 53)
    const t = i * (band < 3 ? 170 : 64)
    if (band === 0) {
      fly(tomato, size, t, 365, [
        [0, 50 + 60 * side, 108, 1.6, -150 * side],
        [0.68, x + 7 * side, y - 4, 0.95, -25 * side],
        [1, x, y, 0.75, 35 * side],
      ])
      fly(splat, size * 1.5, t + 365, 820, [
        [0, x, y, 0.25, 0],
        [0.12, x, y, 1.1, 15],
        [0.28, x, y, 1, 15],
        [0.6, x, y + 2, 1, 15],
        [1, x, y + 15, 0.93, 15, 0],
      ])
    } else if (band === 1) {
      fly(paper, size * 0.9, t, 1010, [
        [0, 50 + 62 * side, 94, 1.4, -250 * side],
        [0.33, x + 8 * side, y - 4, 1, -60 * side],
        [0.43, x, y, 0.85, 0],
        [0.58, x + 7 * side, y - 7, 0.9, 55 * side],
        [0.73, x + 11 * side, y + 6, 1, 110 * side],
        [1, x + 18 * side, 115, 1.25, 210 * side],
      ])
    } else if (band === 2) {
      fly(clap, size, t, 1140, [
        [0, x, 80, 0, 26 * side],
        [0.22, x, 65, 1.15, 5 * side],
        [0.33, x, 61, 0.8, 25 * side],
        [0.48, x, 55, 1.1, 5 * side],
        [0.62, x, 49, 0.8, 25 * side],
        [0.75, x, 45, 1.1, 5 * side],
        [1, x, 30, 0.8, 25 * side, 0],
      ])
    } else {
      const endX = x + rand(-15, 15)
      const peak = rand(7, 37)
      fly(band === 3 ? star : flowers[i % 3], size * rand(0.5, 1), t, rand(1400, 2000), [
        [0, 50 + 52 * side, 105, 0.45, -165 * side],
        [0.18, (x + 50 + 52 * side) / 2, 36 + peak * 0.5, 0.9, -82 * side],
        [0.38, x, peak, 1, 0],
        [0.55, x, peak + 8, 1, 18 * side],
        [0.75, (x + endX) / 2, peak + 33, 0.92, 65 * side],
        [1, endX, 110, 0.8, 145 * side],
      ])
      fly(glint, size * 0.6, t + 480, 600, [
        [0, x, peak, 0, 0],
        [0.45, x + 4, peak - 5, 1, 16],
        [1, x + 4, peak - 8, 0, 0],
      ])
    }
  }

  if (band === 4) {
    const colors = ['#fff694', '#ff588d', '#65fbe4', '#ab93ff', '#ff992b']
    for (let i = 0; i < 45; i++) {
      const x = rand(0, 100)
      const drift = rand(-9, 9)
      fly(colors[i % 5], rand(5, 10), i * 20, rand(1600, 2380), [
        [0, x, -5, 1, 0],
        [0.34, x + drift, 27, 0.55, 185],
        [0.7, x, 60, 0.9, 355],
        [1, x + drift, 107, 0.75, 575],
      ])
    }
  }
}

export async function curtain(callback) {
  clearEffects()
  const screen = overlay()
  const still = reduced()
  const length = still ? 50 : 565
  const panels = [-1, 1].map((side) => {
    const panel = document.createElement('div')
    panel.className = 'stage-fx-velvet'
    screen.append(panel)
    const scale = `scaleX(${-side})`
    const frames = still
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ transform: `translateX(${102 * side}%) ${scale}` }, { transform: scale }]
    return panel.animate(frames, { duration: length, easing: 'ease-in-out', fill: 'both' })
  })
  try {
    await Promise.all(panels.map((panel) => panel.finished))
    callback()
    await wait(still ? 50 : 220)
    panels.forEach((panel) => panel.reverse())
    await Promise.all(panels.map((panel) => panel.finished))
  } finally {
    screen.remove()
  }
}

// Separate buses let the lobby loop fade out without cutting off a button sound.
let ctx, sfx, music, noise
let soundOn = true
let metronome

function audioReady() {
  try {
    if (!ctx) {
      const Context = window.AudioContext || window.webkitAudioContext
      if (!Context) return false
      ctx = new Context()
      sfx = ctx.createGain()
      music = ctx.createGain()
      sfx.gain.value = soundOn ? 1 : 0
      music.gain.value = 0
      sfx.connect(ctx.destination)
      music.connect(ctx.destination)
      noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.18), ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1)
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    return true
  } catch {
    return false
  }
}

function tone(note, time, length, volume, type = 'sine', slide = note, bus = sfx) {
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  const hz = (key) => 440 * 2 ** ((key - 69) / 12)
  osc.type = type
  osc.frequency.setValueAtTime(hz(note), time)
  osc.frequency.exponentialRampToValueAtTime(hz(slide), time + length)
  env.gain.setValueAtTime(0, time)
  env.gain.linearRampToValueAtTime(volume, time + 0.008)
  env.gain.exponentialRampToValueAtTime(0.0001, time + length)
  osc.connect(env).connect(bus)
  osc.start(time)
  osc.stop(time + length)
}

function rustle(time, frequency) {
  const source = ctx.createBufferSource()
  const filter = ctx.createBiquadFilter()
  const env = ctx.createGain()
  source.buffer = noise
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  env.gain.setValueAtTime(0.17, time)
  env.gain.exponentialRampToValueAtTime(0.0001, time + 0.16)
  source.connect(filter).connect(env).connect(sfx)
  source.start(time)
}

export function setSound(enabled) {
  soundOn = enabled
  if (ctx) sfx.gain.setTargetAtTime(enabled ? 1 : 0, ctx.currentTime, 0.008)
}

const cues = {
  click: [77],
  start: [65, 69, 72, 77],
  record: [76, 81],
  done: [84, 79],
  win: [72, 76, 79, 84, 88, 91, 96],
}

export function sound(kind) {
  if (!soundOn || !cues[kind] || !audioReady()) return
  if (kind === 'click') {
    tone(74, ctx.currentTime, 0.1, 0.12, 'sine', 84)
    return
  }
  cues[kind].forEach((note, i) => {
    const time = ctx.currentTime + 0.095 * i
    tone(note, time, 0.48, 0.11, 'triangle')
    tone(note + 12, time, 0.26, 0.024)
  })
}

function audienceSound(band) {
  if (!soundOn || !audioReady()) return
  if (band >= 3) {
    sound(band === 4 ? 'win' : 'start')
    return
  }
  for (let i = 0; i < 6; i++) {
    const time = ctx.currentTime + 0.17 * i + (band === 2 ? 0.25 : 0.36)
    if (band === 0) tone(rand(55, 65), time, 0.2, 0.2, 'triangle', 30)
    rustle(time, [750, 3850, 1400][band])
    if (band === 2) rustle(time + rand(0.018, 0.054), 2450)
  }
}

// Swing eighth notes with a four-bar I-vi-ii-V turnaround. Queue only one beat
// ahead so background throttling can't pile up a backlog of notes.
const tune = [
  76, 79, 81, 79, 76, 0, 72, 74, 76, 0, 72, 69, 71, 72, 76, 0, 77, 81, 84, 81, 77, 0, 74, 76, 79, 0, 74, 71,
  74, 0, 79, 0,
]
const chords = [
  [48, 64, 67],
  [45, 60, 64],
  [50, 65, 69],
  [43, 59, 65],
]

export function setMusic(enabled) {
  if (!enabled) {
    clearInterval(metronome)
    metronome = null
    if (ctx) music.gain.setTargetAtTime(0, ctx.currentTime, 0.018)
    return
  }
  if (!audioReady() || metronome) return
  music.gain.setTargetAtTime(0.34, ctx.currentTime, 0.12)
  let index = 0
  let next = ctx.currentTime + 0.02
  function tick() {
    if (ctx.state !== 'running' || document.hidden) return
    next = Math.max(next, ctx.currentTime)
    while (next < ctx.currentTime + 0.42) {
      const [root, third, fifth] = chords[Math.floor(index / 8)]
      if (index % 4 === 0) tone(root, next, 0.65, 0.12, 'triangle', root, music)
      if (index % 4 === 2) {
        for (const note of [third, fifth]) tone(note, next, 0.31, 0.054, 'sine', note, music)
      }
      const note = tune[index]
      if (note) tone(note, next, 0.44, 0.067, 'triangle', note, music)
      next += index % 2 ? 0.198 : 0.33
      index = (index + 1) % tune.length
    }
  }
  tick()
  metronome = setInterval(tick, 140)
}
