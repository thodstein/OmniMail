/**
 * Hybrid AI Router Configuration & Validation
 * Routes AI requests across Server Gemini (primary) and Custom OpenAI-Compatible / Local Ollama fallback
 * when rate-limited (429), offline, or restricted to local-only execution.
 */

export type AiRoutePreference = 'auto_failover' | 'gemini_only' | 'custom_only';

export interface HybridAiSettings {
  preference: AiRoutePreference;
  customEndpointUrl: string; // e.g. http://127.0.0.1:11434/v1/chat/completions
  customModel: string;       // e.g. qwen2.5:7b, llama3.2, gpt-4o-mini
  allowLocalLoopback: boolean;
}

export const DEFAULT_HYBRID_AI_SETTINGS: HybridAiSettings = {
  preference: 'auto_failover',
  customEndpointUrl: '',
  customModel: 'qwen2.5:7b',
  allowLocalLoopback: true,
};

export interface AiPresetProfile {
  id: string;
  label: string;
  endpointUrl: string;
  defaultModel: string;
  isLocal: boolean;
}

export const HYBRID_AI_PRESETS: AiPresetProfile[] = [
  {
    id: 'ollama_local',
    label: 'Ollama Local (127.0.0.1:11434)',
    endpointUrl: 'http://127.0.0.1:11434/v1/chat/completions',
    defaultModel: 'qwen2.5:7b',
    isLocal: true,
  },
  {
    id: 'lmstudio_local',
    label: 'LM Studio Local (127.0.0.1:1234)',
    endpointUrl: 'http://127.0.0.1:1234/v1/chat/completions',
    defaultModel: 'local-model',
    isLocal: true,
  },
  {
    id: 'openai_compat',
    label: 'Custom OpenAI-Compatible (HTTPS)',
    endpointUrl: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    isLocal: false,
  },
];

export function resolveEffectiveAiRoute(params: {
  privacyMode: 'AirgappedLocalOnly' | 'StrictLocal' | 'PiiRedactedCloud' | 'OpenCloudAllowed';
  settings: HybridAiSettings;
}): {
  allowGeminiCloud: boolean;
  hasCustomFallback: boolean;
  reason?: string;
} {
  const hasCustomFallback = Boolean(params.settings.customEndpointUrl.trim() && params.settings.customModel.trim());

  if (params.privacyMode === 'AirgappedLocalOnly') {
    return {
      allowGeminiCloud: false,
      hasCustomFallback: false,
      reason: 'AirgappedLocalOnly blocks all external & local network inference.',
    };
  }

  if (params.privacyMode === 'StrictLocal') {
    return {
      allowGeminiCloud: false,
      hasCustomFallback,
      reason: 'StrictLocal blocks cloud Gemini and permits only configured local Ollama/LM Studio fallback.',
    };
  }

  if (params.settings.preference === 'custom_only') {
    return {
      allowGeminiCloud: false,
      hasCustomFallback,
      reason: 'Hybrid router pinned to custom OpenAI/Ollama endpoint.',
    };
  }

  return {
    allowGeminiCloud: true,
    hasCustomFallback: params.settings.preference === 'auto_failover' && hasCustomFallback,
  };
}
