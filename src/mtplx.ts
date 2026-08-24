import type { ExtensionAPI, ProviderModelConfig } from "@oh-my-pi/pi-coding-agent";
import type { Effort } from "@oh-my-pi/pi-ai";

const PROVIDER_ID = "mtplx";
const DEFAULT_BASE_URL = "http://127.0.0.1:8000/v1";
const DEFAULT_CONTEXT_WINDOW = 131_072;
const DEFAULT_MAX_TOKENS = 32_768;
// pi-catalog publishes Effort as a const enum, so a type-only import keeps the
// extension runtime dependency-free while these wire-exact literals stay typed.
const MTPLX_EFFORTS = ["low", "medium", "high", "xhigh"] as unknown as readonly Effort[];
const MTPLX_DEFAULT_EFFORT = "medium" as unknown as Effort;

function normalizeBaseUrl(value: string | undefined): string {
  const baseUrl = (value || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

export default async function mtplxProvider(pi: ExtensionAPI): Promise<void> {
  const baseUrl = normalizeBaseUrl(
    process.env.OMP_MTPLX_BASE_URL || process.env.MTPLX_BASE_URL,
  );
  const configuredApiKey = process.env.MTPLX_API_KEY;
  const apiKey = configuredApiKey || "mtplx-local";
  const modelMaxTokens = new Map<string, number>();

  type DiscoveredModel = {
    id?: unknown;
    owned_by?: unknown;
    capability?: unknown;
    context_length?: unknown;
    max_context_length?: unknown;
    max_model_len?: unknown;
  };
  let entries: DiscoveredModel[] | undefined;
  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: {
        "x-mtplx-client": "pi",
        ...(configuredApiKey
          ? { Authorization: `Bearer ${configuredApiKey}` }
          : {}),
      },
      signal: AbortSignal.timeout(2_000),
    });
    if (response.ok) {
      const payload = (await response.json()) as { data?: DiscoveredModel[] };
      entries = payload.data;
    }
  } catch {
    // MTPLX health discovery below also works when the model-list route is protected.
  }

  if (!Array.isArray(entries)) {
    try {
      const healthResponse = await fetch(`${baseUrl.slice(0, -3)}/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (!healthResponse.ok) return;
      const health = (await healthResponse.json()) as {
        ok?: unknown;
        model?: unknown;
        runtime_mode?: unknown;
        context_window?: unknown;
      };
      if (
        health.ok !== true ||
        typeof health.model !== "string" ||
        typeof health.runtime_mode !== "string"
      ) {
        return;
      }
      entries = [
        {
          id: health.model,
          owned_by: PROVIDER_ID,
          capability: "chat",
          context_length: health.context_window,
        },
      ];
    } catch {
      return;
    }
  }

  const models: ProviderModelConfig[] = [];
  for (const entry of entries) {
    if (entry.owned_by !== PROVIDER_ID) continue;
    if (entry.capability !== undefined && entry.capability !== "chat") continue;
    if (typeof entry.id !== "string" || entry.id.length === 0) continue;

    const contextWindow = positiveInteger(
      entry.context_length ?? entry.max_context_length ?? entry.max_model_len,
      DEFAULT_CONTEXT_WINDOW,
    );
    const maxTokens = Math.min(DEFAULT_MAX_TOKENS, contextWindow);
    modelMaxTokens.set(entry.id, maxTokens);
    models.push({
      id: entry.id,
      name: `MTPLX ${entry.id}`,
      reasoning: true,
      thinking: {
        mode: "effort",
        efforts: MTPLX_EFFORTS,
        defaultLevel: MTPLX_DEFAULT_EFFORT,
      },
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens,
      compat: {
        supportsDeveloperRole: false,
        supportsReasoningEffort: true,
        thinkingFormat: "qwen",
        maxTokensField: "max_tokens",
      },
    });
  }
  if (models.length === 0) return;

  pi.setLabel("MTPLX local provider");
  pi.registerProvider(PROVIDER_ID, {
    baseUrl,
    api: "openai-completions",
    apiKey,
    authHeader: true,
    headers: {
      "x-mtplx-client": "pi",
    },
    models,
  });

  pi.on("before_provider_request", (event, ctx) => {
    if (!event.payload || typeof event.payload !== "object") return;

    const payload = event.payload as Record<string, unknown>;
    const requestModel = payload.model;
    if (
      typeof requestModel !== "string" ||
      (ctx.model?.provider !== PROVIDER_ID && !modelMaxTokens.has(requestModel))
    ) {
      return;
    }

    const request = { ...payload };
    const defaultMaxTokens = modelMaxTokens.get(requestModel) ?? DEFAULT_MAX_TOKENS;
    if (request.max_tokens === defaultMaxTokens) delete request.max_tokens;
    if (request.max_completion_tokens === defaultMaxTokens) {
      delete request.max_completion_tokens;
    }

    const sessionId = ctx.sessionManager.getSessionId();
    request.metadata = {
      ...(payload.metadata && typeof payload.metadata === "object"
        ? (payload.metadata as Record<string, unknown>)
        : {}),
      session_id: String(sessionId),
    };
    return request;
  });
}
