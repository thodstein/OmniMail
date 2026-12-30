/**
 * On-Device Browser AI Engine:
 *  1. Pure-TypeScript Unicode Char-Ngram Semantic Vector Search (100% offline, instant RU+EN fuzzy semantic cosine similarity).
 *  2. Real WebGPU Local LLM Engine powered by `@mlc-ai/web-llm` (loaded dynamically on user click so initial bundle stays lean).
 */

import type { EmailMessage } from '../types/mail';

export interface SemanticVectorHit {
  email: EmailMessage;
  similarity: number;
}

/**
 * Projects Unicode text (Cyrillic + Latin) into a normalized hashed 384-dim character-trigram + token vector
 * and computes cosine similarity for fast zero-cloud semantic & typo-tolerant retrieval.
 */
const VECTOR_DIM = 384;

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % VECTOR_DIM;
}

export function embedTextLocally(text: string): Float32Array {
  const vec = new Float32Array(VECTOR_DIM);
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return vec;

  const words = normalized.split(' ').filter((w) => w.length >= 2);
  for (const w of words) {
    // Whole-word stem boost (first 5 chars for Russian/English morphology overlap)
    vec[hashToken(`w:${w}`)] += 2.2;
    if (w.length >= 4) {
      vec[hashToken(`s:${w.slice(0, 5)}`)] += 1.6;
    }
    // Character trigrams for fuzzy/semantic morphology similarity
    const padded = `^${w}$`;
    for (let i = 0; i <= padded.length - 3; i++) {
      vec[hashToken(`g:${padded.slice(i, i + 3)}`)] += 1.0;
    }
  }

  let norm = 0;
  for (let i = 0; i < VECTOR_DIM; i++) {
    norm += vec[i] * vec[i];
  }
  const denom = Math.sqrt(norm);
  if (denom > 0) {
    for (let i = 0; i < VECTOR_DIM; i++) {
      vec[i] /= denom;
    }
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

export function semanticSearchEmails(
  emails: EmailMessage[],
  query: string,
  limit = 8
): SemanticVectorHit[] {
  const qVec = embedTextLocally(query);
  let qEnergy = 0;
  for (let i = 0; i < qVec.length; i++) qEnergy += qVec[i] * qVec[i];
  if (qEnergy === 0) return [];

  const scored: SemanticVectorHit[] = [];
  for (const email of emails) {
    const docText = `${email.subject} ${email.subject} ${email.from.name} ${email.from.email} ${email.bodyPlain.slice(0, 1200)}`;
    const dVec = embedTextLocally(docText);
    const sim = cosineSimilarity(qVec, dVec);
    if (sim > 0.08) {
      scored.push({ email, similarity: sim });
    }
  }

  return scored.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
}

// ---------- Real WebGPU Local LLM via @mlc-ai/web-llm ----------

export interface WebLlmPresetModel {
  id: string;
  label: string;
  vramHint: string;
}

export const WEB_LLM_MODELS: WebLlmPresetModel[] = [
  {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 1.5B Instruct (RU+EN, Fast)',
    vramHint: '~1.2 GB VRAM',
  },
  {
    id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    label: 'Llama 3.2 1B Instruct (Ultra-Light)',
    vramHint: '~0.9 GB VRAM',
  },
  {
    id: 'Phi-3.5-mini-instruct-q4f16_1-MLC',
    label: 'Phi 3.5 Mini Instruct (High Reasoning)',
    vramHint: '~2.5 GB VRAM',
  },
];

export interface WebLlmRuntimeState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  modelId: string | null;
  progressPercent: number;
  progressText: string;
  error: string | null;
}

type WebLlmEngineLike = {
  chat: {
    completions: {
      create: (req: {
        messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
        temperature?: number;
        max_tokens?: number;
      }) => Promise<{
        choices?: Array<{ message?: { content?: string | null } }>;
      }>;
    };
  };
  unload?: () => Promise<void>;
};

let activeEngine: WebLlmEngineLike | null = null;
let runtimeState: WebLlmRuntimeState = {
  status: 'idle',
  modelId: null,
  progressPercent: 0,
  progressText: '',
  error: null,
};

export function isWebGpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export function getWebLlmState(): WebLlmRuntimeState {
  return { ...runtimeState };
}

export function isWebLlmReady(): boolean {
  return runtimeState.status === 'ready' && activeEngine !== null;
}

export async function loadWebLlmModel(
  modelId: string,
  onProgress?: (state: WebLlmRuntimeState) => void
): Promise<WebLlmRuntimeState> {
  if (!isWebGpuSupported()) {
    runtimeState = {
      status: 'error',
      modelId: null,
      progressPercent: 0,
      progressText: '',
      error: 'WebGPU is not enabled in this browser. Use Chrome/Edge 113+ with hardware GPU acceleration.',
    };
    onProgress?.(getWebLlmState());
    return getWebLlmState();
  }

  runtimeState = {
    status: 'loading',
    modelId,
    progressPercent: 2,
    progressText: `Initializing @mlc-ai/web-llm for ${modelId}...`,
    error: null,
  };
  onProgress?.(getWebLlmState());

  try {
    if (activeEngine?.unload) {
      await activeEngine.unload().catch(() => {});
      activeEngine = null;
    }

    const webllm = await import('@mlc-ai/web-llm');
    const engine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback: (report) => {
        const pct = Math.max(0, Math.min(100, Math.round((report.progress || 0) * 100)));
        runtimeState = {
          status: 'loading',
          modelId,
          progressPercent: pct,
          progressText: report.text || `Loading ${pct}%`,
          error: null,
        };
        onProgress?.(getWebLlmState());
      },
    });

    activeEngine = engine as unknown as WebLlmEngineLike;
    runtimeState = {
      status: 'ready',
      modelId,
      progressPercent: 100,
      progressText: `On-device WebGPU model ready: ${modelId}`,
      error: null,
    };
    onProgress?.(getWebLlmState());
    return getWebLlmState();
  } catch (err: unknown) {
    activeEngine = null;
    runtimeState = {
      status: 'error',
      modelId: null,
      progressPercent: 0,
      progressText: '',
      error: err instanceof Error ? err.message : 'Failed to initialize WebGPU LLM.',
    };
    onProgress?.(getWebLlmState());
    return getWebLlmState();
  }
}

export async function unloadWebLlmModel(): Promise<WebLlmRuntimeState> {
  if (activeEngine?.unload) {
    await activeEngine.unload().catch(() => {});
  }
  activeEngine = null;
  runtimeState = {
    status: 'idle',
    modelId: null,
    progressPercent: 0,
    progressText: '',
    error: null,
  };
  return getWebLlmState();
}

export async function runWebLlmCompletion(
  systemPrompt: string,
  userPrompt: string
): Promise<{ text: string; model: string }> {
  if (!activeEngine || runtimeState.status !== 'ready' || !runtimeState.modelId) {
    throw new Error('WebGPU local model is not loaded yet.');
  }
  const reply = await activeEngine.chat.completions.create({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.25,
    max_tokens: 768,
  });
  const text = reply.choices?.[0]?.message?.content?.trim() || '';
  return { text, model: `webgpu:${runtimeState.modelId}` };
}
