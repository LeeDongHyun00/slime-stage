import { align } from './alignment.js'
import head from './weights.json' with { type: 'json' }

export function evaluate(reference, recording) {
  const { x, rhythm, pace } = align(reference, recording)
  const logit = x.reduce((s, v, i) => s + v * head.weights[i], head.bias)
  if (!Number.isFinite(logit)) throw Error('Invalid encoder output')
  // The temperature controls the game's score spread. These are game points,
  // not a probability of pronouncing each word correctly.
  const match = 1 / (1 + Math.exp(-logit / 0.65))
  const coverage = Math.min(1, pace * 1.8)
  const points = (x) => Math.round(x * 100)
  return {
    score: points(match * (0.72 + 0.16 * rhythm + 0.12 * pace) * coverage),
    details: { match: points(match), rhythm: points(rhythm), pace: points(pace) },
    mode: 'model',
  }
}
