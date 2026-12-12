import {
  createElement,
  BookOpen,
  ExternalLink,
  Volume2,
  VolumeX,
  Music2,
  Music4,
  CircleHelp,
  Play,
  ArrowLeft,
  X,
  Mic,
  MonitorPlay,
  Trophy,
  Home,
  Check,
  ChevronRight,
  RotateCcw,
  Square,
  Users,
  Clapperboard,
  Star,
  Pencil,
  Download,
  Search,
  FolderInput,
} from 'lucide'
const icons = {
  BookOpen,
  ExternalLink,
  Volume2,
  VolumeX,
  Music2,
  Music4,
  CircleHelp,
  Play,
  ArrowLeft,
  X,
  Mic,
  MonitorPlay,
  Trophy,
  Home,
  Check,
  ChevronRight,
  RotateCcw,
  Square,
  Users,
  Clapperboard,
  Star,
  Pencil,
  Download,
  Search,
  FolderInput,
}
export function icon(name) {
  const svg = createElement(icons[name])
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('stroke-width', '2.6')
  if (['Play', 'Square', 'Star'].includes(name)) svg.setAttribute('fill', 'currentColor')
  return svg.outerHTML
}
export const $ = (s) => document.querySelector(s)
export const esc = (str) =>
  String(str).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export const btn = (act, label, cls = 'primary', attrs = '') =>
  `<button type="button" class="${cls}" data-act="${act}" ${attrs}>${label}</button>`
export const round = (act, glyph, title) =>
  btn(act, icon(glyph), 'glass round', `title="${title}" aria-label="${title}"`)
export const animals = ['cat', 'dog', 'dino']
export const animalNames = ['고양이', '강아지', '공룡']
export const hues = [331, 39, 173, 212, 268, 0]
export const colors = ['핑크', '망고', '민트', '하늘', '포도', '체리']
export function mascot({ animal, color = animal }) {
  return `<img draggable="false" class="slime" alt="${animalNames[animal]} 슬라임" style="filter:hue-rotate(${hues[color] - hues[animal]}deg)" src="./characters/${animals[animal]}.webp">`
}
export const mic = '<img draggable="false" class="stand" src="./mic.svg" alt="">'
export const page = (content, top = round('quit', 'Home', '처음으로')) => {
  const app = $('#app')
  app.className = 'game'
  app.innerHTML = `<div class="toolbar">${top}</div>${content}`
  window.scrollTo(0, 0)
}
export function modal(title, content) {
  const dialog = $('dialog')
  dialog.innerHTML = `<div class="panel">${round('close', 'X', '닫기')}<h2 id="dialog-title">${title}</h2>${content}</div>`
  dialog.showModal()
}

export function dialogue(c) {
  const lang = c.lang || (c.translation ? 'en' : 'ko')
  const guide = c.reading || c.translation
  return `<div class="line"><div class="target" lang="${lang}">${esc(c.line)}</div>${
    guide ? `<small class="${c.reading ? 'reading' : 'translation'}" lang="ko">${esc(guide)}</small>` : ''
  }</div>`
}
