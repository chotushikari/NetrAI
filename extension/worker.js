// worker.js — Web Worker: runs Florence-2 via Transformers.js on WebGPU
// Handles visual PII detection (faces, ID cards) that DOM cannot catch

import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.0/dist/transformers.min.js';

// Use WebGPU if available, fallback to WASM
env.backends.onnx.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/';

let detector = null;
let modelLoading = false;
let modelReady = false;

// ─── Load model once ──────────────────────────────────────────────────────────
async function loadModel() {
  if (modelReady || modelLoading) return;
  modelLoading = true;

  postMessage({ type: 'MODEL_STATUS', status: 'loading' });

  try {
    // Florence-2 for object detection — identifies UI elements and visual PII
    detector = await pipeline(
      'object-detection',
      'Xenova/florence-2-base',          // ~230MB quantized
      {
        device: 'webgpu',                 // GPU acceleration
        dtype: 'fp16',                    // half precision = 2x speed
        revision: 'refs/pr/1'
      }
    );

    modelReady = true;
    postMessage({ type: 'MODEL_STATUS', status: 'ready' });
  } catch (err) {
    // Fallback: try WASM CPU if WebGPU not supported
    try {
      detector = await pipeline('object-detection', 'Xenova/florence-2-base', {
        device: 'wasm',
        dtype: 'q8'
      });
      modelReady = true;
      postMessage({ type: 'MODEL_STATUS', status: 'ready_wasm_fallback' });
    } catch (e) {
      postMessage({ type: 'MODEL_STATUS', status: 'failed', error: e.message });
    }
  } finally {
    modelLoading = false;
  }
}

// ─── Detect sensitive visual regions ─────────────────────────────────────────
async function detectSensitiveRegions(imageDataUrl, id) {
  if (!modelReady) {
    await loadModel();
    if (!modelReady) {
      postMessage({ type: 'DETECT_RESULT', id, regions: [] });
      return;
    }
  }

  try {
    const results = await detector(imageDataUrl, { threshold: 0.4 });

    // Filter for visually sensitive categories
    const sensitiveLabels = new Set([
      'face', 'person', 'human face',
      'id card', 'credit card', 'passport', 'document',
      'phone', 'screen', 'monitor'
    ]);

    const regions = results
      .filter(r => sensitiveLabels.has(r.label?.toLowerCase()))
      .map(r => ({
        box: {
          x: r.box.xmin,
          y: r.box.ymin,
          width: r.box.xmax - r.box.xmin,
          height: r.box.ymax - r.box.ymin
        },
        type: r.label.toLowerCase().replace(' ', '_'),
        score: r.score
      }));

    postMessage({ type: 'DETECT_RESULT', id, regions });
  } catch (err) {
    postMessage({ type: 'DETECT_RESULT', id, regions: [], error: err.message });
  }
}

// ─── Message handler ──────────────────────────────────────────────────────────
self.addEventListener('message', async (e) => {
  const { type, id, imageDataUrl } = e.data;

  if (type === 'LOAD_MODEL') {
    await loadModel();
  }

  if (type === 'DETECT') {
    await detectSensitiveRegions(imageDataUrl, id);
  }
});

// Pre-load model on worker start
loadModel();
