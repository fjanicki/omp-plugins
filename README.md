# OMP Local MLX Providers

Installable [Oh My Pi](https://github.com/can1357/oh-my-pi) provider extensions for local Apple Silicon inference servers:

- **MTPLX** — model discovery, Qwen reasoning controls, session-cache affinity, and uncapped server-owned output limits.
- **oMLX** — authenticated discovery, status-aware context/reasoning/vision metadata, and chat-model filtering.

Both extensions are enabled by default. They validate the server's model ownership, so an oMLX server is not registered as MTPLX—or vice versa—when both use the default port.

## Requirements

- OMP 18 or newer.
- MTPLX or oMLX running locally.
- The selected server reachable through an OpenAI-compatible `/v1` endpoint.

## Install from GitHub

Replace `OWNER` with the GitHub account or organization containing this repository.

Install both providers:

```bash
omp plugin install github:OWNER/omp-plugins
```

Install only MTPLX:

```bash
omp plugin install 'github:OWNER/omp-plugins[mtplx]'
```

Install only oMLX:

```bash
omp plugin install 'github:OWNER/omp-plugins[omlx]'
```

Pin a release:

```bash
omp plugin install 'github:OWNER/omp-plugins#v0.1.0'
```

Restart OMP after installing extension modules.

## Verify

```bash
omp plugin list
omp plugin doctor
omp models mtplx
omp models omlx
```

Select a discovered model:

```bash
omp --model mtplx/MODEL_ID
omp --model omlx/MODEL_ID
```

## Configuration

Both providers default to `http://127.0.0.1:8000/v1`.

| Variable | Purpose |
| --- | --- |
| `OMP_MTPLX_BASE_URL` | OMP-specific MTPLX endpoint override |
| `MTPLX_BASE_URL` | MTPLX endpoint fallback |
| `MTPLX_API_KEY` | MTPLX API key when authentication is enabled |
| `OMP_OMLX_BASE_URL` | OMP-specific oMLX endpoint override |
| `OMLX_BASE_URL` | oMLX endpoint fallback |
| `OMLX_API_KEY` | oMLX API key override |
| `OMLX_BASE_PATH` | oMLX data directory containing `settings.json` |

Examples:

```bash
OMP_MTPLX_BASE_URL=http://127.0.0.1:18080 omp models mtplx
OMP_OMLX_BASE_URL=http://127.0.0.1:18081 omp models omlx
```

oMLX authentication resolves `OMLX_API_KEY` first, then reads `auth.api_key` from `$OMLX_BASE_PATH/settings.json` or `~/.omlx/settings.json`.

## Local development

```bash
git clone https://github.com/OWNER/omp-plugins.git
omp plugin link ./omp-plugins
omp plugin list
```

The link points OMP at the working tree. Restart OMP after changing an extension.

Do not keep separate copies of `mtplx.ts` or `omlx.ts` in `~/.omp/agent/extensions/` while this package is linked or installed. Both copies would load and register the same provider IDs.

Install development dependencies and type-check:

```bash
bun install
bun run check
```

## Updating

OMP updates direct Git installs by reinstalling the desired ref:

```bash
omp plugin install 'github:OWNER/omp-plugins#v0.2.0'
```

## Security

OMP extensions execute in-process and are trusted code. Review changes before installing an unfamiliar ref. This package does not contain model weights, API keys, machine-specific absolute paths, or telemetry.
