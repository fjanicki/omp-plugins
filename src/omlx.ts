import type { ExtensionAPI, ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";

const PROVIDER_ID = "omlx";
const DEFAULT_BASE_URL = "http://127.0.0.1:8000/v1";
const DEFAULT_CONTEXT_WINDOW = 32_768;
const DEFAULT_MAX_TOKENS = 32_768;
const CHAT_ENGINE_TYPES = new Set(["batched", "simple", "vlm"]);

type ModelStatus = {
  id?: unknown;
  engine_type?: unknown;
  thinking_default?: unknown;
  max_context_window?: unknown;
  model_context_length?: unknown;
  max_tokens?: unknown;
};

function normalizeBaseUrl(value: string | undefined): string {
  const baseUrl = (value || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

async function resolveApiKey(): Promise<string | undefined> {
  if (process.env.OMLX_API_KEY) return process.env.OMLX_API_KEY;

  const home = process.env.HOME;
  if (!home) return undefined;
  const basePath = process.env.OMLX_BASE_PATH || `${home}/.omlx`;
  try {
    const settings: unknown = await Bun.file(`${basePath}/settings.json`).json();
    if (!settings || typeof settings !== "object" || !("auth" in settings)) {
      return undefined;
    }
    const auth = settings.auth;
    if (!auth || typeof auth !== "object" || !("api_key" in auth)) {
      return undefined;
    }
    return typeof auth.api_key === "string" && auth.api_key.length > 0
      ? auth.api_key
      : undefined;
  } catch {
    return undefined;
  }
}

export default async function omlxProvider(pi: ExtensionAPI): Promise<void> {
  const baseUrl = normalizeBaseUrl(
    process.env.OMP_OMLX_BASE_URL || process.env.OMLX_BASE_URL,
  );
  const configuredApiKey = await resolveApiKey();
  const apiKey = configuredApiKey || "omlx-local";
  const discoveryHeaders: Record<string, string> = configuredApiKey
    ? { Authorization: `Bearer ${configuredApiKey}` }
    : {};

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      headers: discoveryHeaders,
      signal: AbortSignal.timeout(2_000),
    });
  } catch {
    return;
  }
  if (!response.ok) return;

  const payload = (await response.json()) as {
    data?: Array<{
      id?: unknown;
      owned_by?: unknown;
      max_model_len?: unknown;
    }>;
  };
  if (!Array.isArray(payload.data)) return;

  const statusById = new Map<string, ModelStatus>();
  try {
    const statusResponse = await fetch(`${baseUrl}/models/status`, {
      headers: discoveryHeaders,
      signal: AbortSignal.timeout(2_000),
    });
    if (statusResponse.ok) {
      const statusPayload = (await statusResponse.json()) as {
        models?: ModelStatus[];
      };
      for (const status of statusPayload.models || []) {
        if (typeof status.id === "string") statusById.set(status.id, status);
      }
    }
  } catch {
    // The OpenAI model list is sufficient; detailed oMLX status is optional.
  }

  const models: ProviderModelConfig[] = [];
  for (const entry of payload.data) {
    if (entry.owned_by !== PROVIDER_ID) continue;
    if (typeof entry.id !== "string" || entry.id.length === 0) continue;

    const status = statusById.get(entry.id);
    if (
      typeof status?.engine_type === "string" &&
      !CHAT_ENGINE_TYPES.has(status.engine_type)
    ) {
      continue;
    }

    const contextWindow = positiveInteger(
      entry.max_model_len ??
        status?.max_context_window ??
        status?.model_context_length,
      DEFAULT_CONTEXT_WINDOW,
    );
    const maxTokens = Math.min(
      positiveInteger(status?.max_tokens, DEFAULT_MAX_TOKENS),
      contextWindow,
    );
    models.push({
      id: entry.id,
      name: `oMLX ${entry.id}`,
      reasoning: status?.thinking_default === true,
      input: status?.engine_type === "vlm" ? ["text", "image"] : ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens,
      compat: {
        supportsDeveloperRole: false,
        maxTokensField: "max_tokens",
      },
    });
  }
  if (models.length === 0) return;

  pi.setLabel("oMLX local provider");
  pi.registerProvider(PROVIDER_ID, {
    baseUrl,
    api: "openai-completions",
    apiKey,
    authHeader: true,
    headers: {
      "x-client-name": "omp",
    },
    models,
  });
}
