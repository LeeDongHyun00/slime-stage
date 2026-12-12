import * as ort from 'onnxruntime-web/wasm'
import wasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import runtime from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import { frontend } from './scoring/frontend.js'
import { representation } from './scoring/alignment.js'
import { evaluate } from './scoring/score.js'

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = {
  wasm: new URL(wasm, self.location.href).href,
  mjs: new URL(runtime, self.location.href).href,
}

let session, reference
async function encode(samples) {
  const model = await session
  const { mel, energy } = frontend(samples)
  const input = new ort.Tensor('float32', mel, [1, 80, mel.length / 80])
  const output = await model.run({ input_features: input })
  try {
    return representation(energy, ...model.outputNames.map((k) => output[k].data))
  } finally {
    input.dispose()
    Object.values(output).forEach((t) => t.dispose())
  }
}

// Keep only the current reference in memory, never a player's representation.
self.onmessage = async ({ data }) => {
  try {
    if (data.reference) {
      session ??= ort.InferenceSession.create(data.url, { executionProviders: ['wasm'] })
      reference = encode(data.reference)
      await reference
      self.postMessage({ ready: true })
    } else {
      self.postMessage(evaluate(await reference, await encode(data.take)))
    }
  } catch (error) {
    console.warn('Audio model unavailable', error.message)
    self.postMessage({ error: String(error.message) })
  }
}
