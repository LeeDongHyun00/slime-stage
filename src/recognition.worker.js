// Only started if the browser recognizer did not produce a transcript.
// Model weights are public. The microphone recording never goes to the model host.
import { env, pipeline } from '@huggingface/transformers'
import wasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url'

env.allowLocalModels = false
env.backends.onnx.wasm.numThreads = 1
env.backends.onnx.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href }
let model
self.onmessage = async ({ data }) => {
  try {
    model ??= pipeline('automatic-speech-recognition', 'Xenova/whisper-base', {
      device: 'wasm',
      dtype: 'q8',
    })
    const asr = await model
    const result = await asr(data, {
      language: 'ko',
      task: 'transcribe',
      max_new_tokens: Math.min(52, Math.max(12, Math.ceil((data.length / 16000) * 9))),
      no_repeat_ngram_size: 4,
    })
    // Discard degenerate repetitions instead of showing them as a performance.
    const text = result.text.trim()
    self.postMessage({ text: /(.{2,12})\1{3}/u.test(text.replace(/\s/g, '')) ? '' : text })
  } catch (error) {
    model = null
    self.postMessage({ error: String(error.message) })
  }
}
