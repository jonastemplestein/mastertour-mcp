# MasterTour Client

TypeScript clients for the private Eventric Master Tour APIs used by the native apps.

This public repository intentionally contains the derived client code, MCP servers,
OpenAPI documents, and writeups only. Local credentials, downloaded APK/XAPK files,
decompiled app output, extracted desktop app bundles, seeded local databases, and
generated demo route artifacts are excluded.

The key March 19, 2026 finding is that the Mac app and Android app do not rely on the same primary API surface:

- Mac desktop app: `https://my.eventric.com/portal/api/v1/desktop`
- Android app and newer Mac helper code: `https://touring-api.eventric.com/touring/v1`
- Older public docs API: `https://my.eventric.com/portal/api/v5`

This repo now exports clients for all three. For the Alberta Cross / Alex account investigated on March 20, 2026, the private desktop API is the main path because it exposes the useful org-scoped data and accepts live writes.

## Install

```bash
npm install
npm run check
```

## Usage

```ts
import { MasterTourDesktopClient } from "./dist/index.js";

const client = await MasterTourDesktopClient.fromCredentials({
  username: process.env.MASTERTOUR_USERNAME!,
  password: process.env.MASTERTOUR_PASSWORD!,
});

const tables = await client.getUpdatedTables();
const companies = await client.retrieve({ voType: "Company" });

console.log(tables.data);
console.log(companies.data.slice(0, 3));
```

You can also construct the desktop client directly if you already have the `accountId` and desktop `token` returned by `POST /portal/api/v1/desktop/login`:

```ts
import { MasterTourDesktopClient } from "./dist/index.js";

const client = new MasterTourDesktopClient({
  accountId: "your-account-id",
  token: "desktop-session-token",
  selectedOrganizationId: 0,
});
```

The repo also still includes the touring bearer-token client:

```ts
import { MasterTourTouringClient } from "./dist/index.js";

const client = await MasterTourTouringClient.fromCredentials({
  username: process.env.MASTERTOUR_USERNAME!,
  password: process.env.MASTERTOUR_PASSWORD!,
});

const orgs = await client.getOrganizations();
console.log(orgs.data.map((org) => org.name));

const page = await client.startSyncRequest({
  scope: {
    organization_id: orgs.data[0].id!,
    map_pin: { regions: [] },
  },
});

console.log(page.sync_request.id);
console.log(Object.keys(page.updates ?? {}));
```

The local `.env` with `MASTERTOUR_USERNAME` and `MASTERTOUR_PASSWORD` is gitignored. The library does not auto-load it.

To quickly see which API surface a credential set can actually use, run:

```bash
npm run probe:account
```

That probe reads `.env` if present and tests the touring, desktop, and legacy public credential flows without printing the secret values.

To validate the Alberta Cross desktop setup without doing any writes, run:

```bash
npm run validate:desktop
```

That script reads `.env`, discovers organizations through the desktop API, selects Alberta Cross 2025, and confirms the sandbox tour/day/schedule data.

To run the MCP servers over stdio, use:

```bash
npm run mcp:desktop
npm run mcp:readonly
```

`mcp:desktop` exposes the desktop sync client, including the live-confirmed write path through `desktop_update_rows`.

`mcp:readonly` intentionally exposes only read tools from the touring bearer-token client and the older public OAuth1 client.

To generate the standalone James Arthur travel analyzer page from live desktop data, run:

```bash
npm run james-travel-analyzer
```

That writes:

- `artifacts/james-arthur-2026-route.json`
- `artifacts/james-arthur-2026-route.enriched.json`
- `artifacts/james-arthur-2026-travel-analyzer.html`

The HTML page is self-contained and can be opened directly in a browser. It maps the `Summer 2026` stops with routed driving legs, total distance/time analysis, and Google Maps links for each leg.

To additionally compute the shortest-driving reorder of those same mapped stops, run:

```bash
npm run james-route-optimizer
```

That writes:

- `artifacts/james-arthur-2026-route-optimized.json`
- `artifacts/james-arthur-2026-route-optimizer.html`

The optimizer compares:

- the actual chronological order from Master Tour
- the shortest route keeping Warsaw first and Southsea last
- the shortest fully free route with unconstrained start/finish

## What It Covers

- `MasterTourDesktopClient`
  - `POST /portal/api/v1/desktop/login`
  - `POST /portal/api/v1/desktop/updatedtables`
  - `POST /portal/api/v1/desktop/retrieve`
  - `POST /portal/api/v1/desktop/retrievetree`
  - `POST /portal/api/v1/desktop/update`
- `MasterTourTouringClient`
  - `POST /touring/v1/login`
  - `GET /touring/v1/account/organizations`
  - `POST /touring/v1/sync-request/retrieve`
  - `POST /touring/v1/sync-request/status`
  - `POST /touring/v1/sync-request/update`
  - `POST /touring/v1/privacy-request`
  - `GET /touring/v1/attachments/{id}/download-url`
- `MasterTourClient`
  - Older public OAuth1 docs client for `portal/api/v5`
- `scripts/mcp-server.ts`
  - stdio MCP server with `desktop` and `readonly` modes
- Generated [`openapi.json`](./openapi.json) for the combined private API surface so far
- Generated [`openapi.desktop.json`](./openapi.desktop.json) for the live-confirmed desktop API
- Desktop-focused implementation guide in [`MASTERTOUR_DESKTOP_API.md`](./MASTERTOUR_DESKTOP_API.md)
- Combined reverse-engineering guide in [`MASTERTOUR_API.md`](./MASTERTOUR_API.md)

## Notes

- `MasterTourDesktopClient` is the main client for parity with the current Mac app.
- `MasterTourTouringClient` tracks the newer bearer-token stack used by Android and newer Mac helper code, but for the Alberta Cross validation account the desktop API is the stronger implementation target.
- Response models remain intentionally loose for the generic sync payloads and mutation envelopes.
- Prior-art and reverse-engineering notes are in [`RESEARCH.md`](./RESEARCH.md).

## License

MIT
