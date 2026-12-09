/// <reference lib="webworker" />
import {
  env,
  InterruptableStoppingCriteria,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';

// Always cache downloaded ONNX weights in the browser Cache API for true offline reuse
env.allowLocalModels = false;
env.useBrowserCache = true;

let generator: TextGenerationPipeline | null = null;
let loadedModelId: string | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let stoppingCriteria = new InterruptableStoppingCriteria();

async function detectWebGpuSupport(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function ensureModelLoaded(modelId: string): Promise<TextGenerationPipeline> {
  if (generator && loadedModelId === modelId) {
    return generator;
  }

  // Release any previous pipeline before loading a new model
  if (generator) {
    try {
      await generator.dispose();
    } catch {
      // ignore dispose errors
    }
    generator = null;
    loadedModelId = null;
  }

  const hasWebGpu = await detectWebGpuSupport();
  const preferredDevice: 'webgpu' | 'wasm' = hasWebGpu ? 'webgpu' : 'wasm';
  activeDevice = preferredDevice;

  self.postMessage({
    type: 'STATUS',
    status: 'loading',
    modelId,
    device: preferredDevice,
    webgpuSupported: hasWebGpu,
    progress: 2,
    message: hasWebGpu
      ? `Initializing WebGPU accelerator for ${modelId}...`
      : `WebGPU unavailable — initializing WASM local runtime for ${modelId}...`,
  });

  const progressCallback = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    const pct =
      typeof info.progress === 'number'
        ? Math.min(99, Math.max(1, Math.round(info.progress)))
        : undefined;
    const fileLabel = info.file ? info.file.split('/').pop() : '';
    self.postMessage({
      type: 'PROGRESS',
      modelId,
      device: activeDevice,
      progress: pct,
      file: fileLabel,
      message:
        info.status === 'ready'
          ? 'Compiling shaders & warming up tokenizer...'
          : fileLabel
          ? `Caching ${fileLabel}${pct !== undefined ? ` (${pct}%)` : ''}`
          : 'Loading local model weights...',
    });
  };

  try {
    // First attempt with preferred device (WebGPU q4f16 when supported)
    generator = (await (pipeline as unknown as (
      task: string,
      model: string,
      options: Record<string, unknown>
    ) => Promise<TextGenerationPipeline>)('text-generation', modelId, {
      device: preferredDevice,
      dtype: preferredDevice === 'webgpu' ? 'q4f16' : 'q4',
      progress_callback: progressCallback,
    })) as TextGenerationPipeline;
  } catch (webgpuErr) {
    // Graceful fallback from WebGPU to WASM q4 if adapter lacks fp16/shader features
    if (preferredDevice === 'webgpu') {
      activeDevice = 'wasm';
      self.postMessage({
        type: 'STATUS',
        status: 'loading',
        modelId,
        device: 'wasm',
        webgpuSupported: hasWebGpu,
        progress: 10,
        message: 'Falling back to quantized WASM CPU backend...',
      });
      generator = (await (pipeline as unknown as (
        task: string,
        model: string,
        options: Record<string, unknown>
      ) => Promise<TextGenerationPipeline>)('text-generation', modelId, {
        device: 'wasm',
        dtype: 'q4',
        progress_callback: progressCallback,
      })) as TextGenerationPipeline;
    } else {
      throw webgpuErr;
    }
  }

  loadedModelId = modelId;
  self.postMessage({
    type: 'READY',
    modelId,
    device: activeDevice,
    webgpuSupported: hasWebGpu,
  });

  return generator;
}

interface WorkerRequest {
  type: 'CHECK_CAPABILITY' | 'LOAD_MODEL' | 'UNLOAD_MODEL' | 'GENERATE' | 'ABORT';
  requestId?: string;
  modelId?: string;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  maxNewTokens?: number;
  temperature?: number;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg?.type) return;

  if (msg.type === 'CHECK_CAPABILITY') {
    const webgpuSupported = await detectWebGpuSupport();
    self.postMessage({
      type: 'CAPABILITY',
      webgpuSupported,
      device: loadedModelId ? activeDevice : webgpuSupported ? 'webgpu' : 'wasm',
      loadedModelId,
    });
    return;
  }

  if (msg.type === 'ABORT') {
    stoppingCriteria.interrupt();
    return;
  }

  if (msg.type === 'UNLOAD_MODEL') {
    if (generator) {
      try {
        await generator.dispose();
      } catch {
        // ignore
      }
      generator = null;
      loadedModelId = null;
    }
    self.postMessage({ type: 'UNLOADED' });
    return;
  }

  if (msg.type === 'LOAD_MODEL') {
    const targetModel = msg.modelId || 'onnx-community/Qwen2.5-0.5B-Instruct';
    try {
      await ensureModelLoaded(targetModel);
      if (msg.requestId) {
        self.postMessage({
          type: 'LOAD_DONE',
          requestId: msg.requestId,
          modelId: targetModel,
          device: activeDevice,
        });
      }
    } catch (err) {
      const errorText =
        err instanceof Error ? err.message : 'Unable to load local Transformers.js model.';
      self.postMessage({
        type: 'ERROR',
        requestId: msg.requestId,
        error: errorText,
      });
    }
    return;
  }

  if (msg.type === 'GENERATE') {
    const requestId = msg.requestId || `gen-${Date.now()}`;
    const targetModel = msg.modelId || loadedModelId || 'onnx-community/Qwen2.5-0.5B-Instruct';
    const messages = msg.messages ?? [];
    const maxNewTokens = Math.min(768, Math.max(64, msg.maxNewTokens ?? 384));
    const temperature = typeof msg.temperature === 'number' ? msg.temperature : 0.4;
    const startedAt = Date.now();

    try {
      const pipe = await ensureModelLoaded(targetModel);
      stoppingCriteria = new InterruptableStoppingCriteria();

      self.postMessage({
        type: 'GENERATION_START',
        requestId,
        modelId: targetModel,
        device: activeDevice,
      });

      let streamedText = '';
      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (tokenText: string) => {
          streamedText += tokenText;
          self.postMessage({
            type: 'TOKEN',
            requestId,
            text: tokenText,
          });
        },
      });

      const output = await pipe(messages, {
        max_new_tokens: maxNewTokens,
        temperature,
        do_sample: temperature > 0.05,
        top_p: 0.9,
        streamer,
        stopping_criteria: [stoppingCriteria],
      });

      let finalText = streamedText.trim();
      if (!finalText && Array.isArray(output) && output.length > 0) {
        const first = output[0] as {
          generated_text?: string | Array<{ role?: string; content?: string }>;
        };
        if (Array.isArray(first.generated_text)) {
          const lastTurn = first.generated_text[first.generated_text.length - 1];
          finalText = (lastTurn?.content || '').trim();
        } else if (typeof first.generated_text === 'string') {
          finalText = first.generated_text.trim();
        }
      }

      const inputChars = messages.reduce((sum, m) => sum + m.content.length, 0);
      self.postMessage({
        type: 'GENERATION_DONE',
        requestId,
        text: finalText || 'Completed local generation.',
        modelId: targetModel,
        device: activeDevice,
        latencyMs: Date.now() - startedAt,
        inputTokens: Math.max(10, Math.round(inputChars / 4)),
        outputTokens: Math.max(6, Math.round(finalText.length / 4)),
      });
    } catch (err) {
      self.postMessage({
        type: 'ERROR',
        requestId,
        error:
          err instanceof Error
            ? err.message
            : 'Local WebGPU generation failed. Ensure the model is cached before going offline.',
      });
    }
  }
};
