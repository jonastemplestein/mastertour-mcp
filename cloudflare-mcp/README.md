# Cloudflare Master Tour MCP

Remote MCP Worker for the Master Tour private APIs.

## What it does

- Uses Cloudflare `OAuthProvider` for MCP authorization.
- Renders a custom `/authorize` form for username, password, route selection, and optional metadata JSON.
- Stores the selected route plus encrypted upstream token data inside the Cloudflare-issued OAuth token props.
- Generates MCP tools directly from `../openapi.json` through `mcp-overlay.json`.
- Calls the upstream desktop or touring API with native Worker `fetch`.

## Commands

```bash
npm install
npm run check
npm run dev
```

## Files

- `mcp-overlay.json`
  - filter and rename operations exposed as MCP tools
  - configure which desktop body fields are injected from the wrapped auth token
- `scripts/generate-mcp-registry.mjs`
  - reads `../openapi.json`
  - emits `src/generated/mcp-registry.gen.ts`
- `src/app.ts`
  - homepage and custom authorize flow
- `src/mcp.ts`
  - stateless MCP handler and upstream request execution

## Wrangler setup

Update `wrangler.jsonc` with a real `OAUTH_KV` namespace id before deploying.
