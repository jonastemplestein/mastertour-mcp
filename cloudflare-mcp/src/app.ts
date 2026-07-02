import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import type { DesktopWrappedProps, MetadataValue, TouringWrappedProps, WorkerBindings } from "./types.js";

const DESKTOP_LOGIN_URL = "https://my.eventric.com/portal/api/v1/desktop/login";
const TOURING_LOGIN_URL = "https://touring-api.eventric.com/touring/v1/login";
const UPSTREAM_CLIENT_VERSION = "3.9.2";
const UPSTREAM_USER_AGENT = "Master Tour/3.9.2";

type AppBindings = WorkerBindings & {
  OAUTH_PROVIDER: OAuthHelpers;
};

class UpstreamLoginError extends Error {
  readonly details: unknown;
  readonly statusCode: number;

  constructor(message: string, statusCode: number, details: unknown) {
    super(message);
    this.name = "UpstreamLoginError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        font-family: ui-sans-serif, system-ui, sans-serif;
        background: #f6f4ee;
        color: #17211a;
      }
      body {
        margin: 0;
        background:
          radial-gradient(circle at top left, rgba(221, 196, 125, 0.35), transparent 32rem),
          linear-gradient(180deg, #fbfaf6 0%, #f0ede5 100%);
      }
      main {
        max-width: 48rem;
        margin: 0 auto;
        padding: 3rem 1.25rem 4rem;
      }
      .panel {
        background: rgba(255, 255, 255, 0.88);
        border: 1px solid rgba(23, 33, 26, 0.12);
        border-radius: 1rem;
        box-shadow: 0 20px 60px rgba(23, 33, 26, 0.08);
        padding: 1.25rem;
        backdrop-filter: blur(16px);
      }
      h1, h2 {
        margin: 0 0 0.75rem;
        line-height: 1.1;
      }
      p, li, label {
        line-height: 1.5;
      }
      code, pre, textarea, input {
        font: inherit;
      }
      code {
        background: rgba(23, 33, 26, 0.08);
        border-radius: 0.35rem;
        padding: 0.1rem 0.35rem;
      }
      form {
        display: grid;
        gap: 1rem;
      }
      .field {
        display: grid;
        gap: 0.35rem;
      }
      .route-options {
        display: grid;
        gap: 0.5rem;
      }
      input, textarea {
        width: 100%;
        border: 1px solid rgba(23, 33, 26, 0.16);
        border-radius: 0.75rem;
        padding: 0.8rem 0.9rem;
        box-sizing: border-box;
        background: #fffdf8;
      }
      textarea {
        min-height: 8rem;
      }
      button {
        appearance: none;
        border: none;
        border-radius: 999px;
        background: #1f5b39;
        color: white;
        padding: 0.85rem 1.2rem;
        font-weight: 600;
        cursor: pointer;
      }
      .muted {
        color: rgba(23, 33, 26, 0.72);
      }
      .error {
        color: #8a1c1c;
        background: rgba(205, 79, 79, 0.1);
        border: 1px solid rgba(205, 79, 79, 0.25);
        padding: 0.8rem 0.9rem;
        border-radius: 0.75rem;
      }
    </style>
  </head>
  <body>
    <main>${body}</main>
  </body>
</html>`;
}

function encodeOauthRequest(request: AuthRequest): string {
  return btoa(JSON.stringify(request));
}

function decodeOauthRequest(value: string): AuthRequest {
  return JSON.parse(atob(value)) as AuthRequest;
}

function getField(form: Record<string, unknown>, name: string): string {
  const value = form[name];
  return typeof value === "string" ? value : "";
}

function isJsonValue(value: unknown): value is MetadataValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item));
  }

  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).every((item) => isJsonValue(item));
  }

  return false;
}

function parseMetadataJson(raw: string): Record<string, MetadataValue | undefined> {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`Metadata JSON could not be parsed: ${(error as Error).message}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Metadata JSON must be an object.");
  }

  if (!isJsonValue(parsed)) {
    throw new Error("Metadata JSON must contain only JSON values.");
  }

  return parsed as Record<string, MetadataValue | undefined>;
}

async function parseResponsePayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }

  const text = await response.text();
  return text === "" ? null : text;
}

function getErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["message", "translationKey", "error", "status"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    }
  }

  return fallback;
}

async function loginDesktop(username: string, password: string): Promise<DesktopWrappedProps["upstream"]> {
  const response = await fetch(DESKTOP_LOGIN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": UPSTREAM_USER_AGENT,
      "X-Client-Version": UPSTREAM_CLIENT_VERSION,
    },
    body: JSON.stringify({
      un: username,
      pw: password,
    }),
  });

  const payload = await parseResponsePayload(response);
  if (!response.ok) {
    throw new UpstreamLoginError(
      getErrorMessage(payload, `${response.status} ${response.statusText}`.trim()),
      response.status,
      payload,
    );
  }

  const account = Array.isArray((payload as { data?: unknown[] }).data)
    ? ((payload as { data?: unknown[] }).data?.[0] as Record<string, unknown> | undefined)
    : undefined;

  const accountId = typeof account?.id === "string" ? account.id : "";
  const token = typeof account?.password === "string" ? account.password : "";

  if (!accountId || !token) {
    throw new UpstreamLoginError(
      "Desktop login succeeded but did not return an account id and reusable session token.",
      502,
      payload,
    );
  }

  return { accountId, token };
}

async function loginTouring(username: string, password: string): Promise<TouringWrappedProps["upstream"]> {
  const response = await fetch(TOURING_LOGIN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": UPSTREAM_USER_AGENT,
      "X-Client-Version": UPSTREAM_CLIENT_VERSION,
    },
    body: JSON.stringify({
      include_account: true,
      password,
      username,
    }),
  });

  const payload = await parseResponsePayload(response);
  if (!response.ok) {
    throw new UpstreamLoginError(
      getErrorMessage(payload, `${response.status} ${response.statusText}`.trim()),
      response.status,
      payload,
    );
  }

  const token = typeof (payload as { token?: unknown }).token === "string"
    ? (payload as { token: string }).token
    : "";

  if (!token) {
    throw new UpstreamLoginError(
      "Touring login succeeded but did not return a bearer token.",
      502,
      payload,
    );
  }

  return { bearerToken: token };
}

function renderAuthorizeForm(oauthRequest: AuthRequest, error?: string): string {
  const requestedScopes = Array.isArray(oauthRequest.scope)
    ? oauthRequest.scope.join(", ")
    : (oauthRequest.scope ?? "none");

  return page(
    "Authorize Master Tour MCP",
    `<section class="panel">
      <h1>Connect the Master Tour MCP proxy</h1>
      <p class="muted">This Worker performs a one-time upstream login, then issues a Cloudflare OAuth token whose encrypted props contain the selected route, the real API token, and any metadata JSON you provide here.</p>
      <p><strong>Requested scopes:</strong> ${escapeHtml(String(requestedScopes))}</p>
      ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
      <form method="post" action="/authorize">
        <input type="hidden" name="oauthRequest" value="${escapeHtml(encodeOauthRequest(oauthRequest))}" />
        <div class="field">
          <label for="username">Username</label>
          <input id="username" name="username" type="text" autocomplete="username" required />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required />
        </div>
        <div class="field">
          <span>Route</span>
          <div class="route-options">
            <label><input type="radio" name="route" value="desktop" checked /> Desktop sync API</label>
            <label><input type="radio" name="route" value="touring" /> Touring/mobile API</label>
          </div>
        </div>
        <div class="field">
          <label for="metadataJson">Metadata JSON (optional)</label>
          <textarea id="metadataJson" name="metadataJson" placeholder='{"sessionLabel":"Alex desktop session","workspace":"sandbox"}'></textarea>
        </div>
        <button type="submit">Authorize</button>
      </form>
    </section>`,
  );
}

function renderAuthorizeLanding(error?: string): string {
  return page(
    "Authorize Master Tour MCP",
    `<section class="panel">
      <h1>Authorize Master Tour MCP</h1>
      <p class="muted">This page is part of the OAuth flow for the remote MCP server. Open it from an MCP client such as MCP Inspector, Claude Desktop via <code>mcp-remote</code>, or another OAuth-capable remote MCP client.</p>
      ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
      <p>Quick test path:</p>
      <ol>
        <li>Open MCP Inspector.</li>
        <li>Set transport to <code>Streamable HTTP</code>.</li>
        <li>Use the MCP URL shown on the homepage.</li>
        <li>Open Auth Settings and choose <code>Quick OAuth Flow</code>.</li>
      </ol>
    </section>`,
  );
}

const app = new Hono<{ Bindings: AppBindings }>();

app.get("/", (c) => {
  const origin = new URL(c.req.url).origin;
  const mcpUrl = `${origin}/mcp`;
  return c.html(
    page(
      "Master Tour MCP",
      `<section class="panel">
        <h1>Master Tour Remote MCP</h1>
        <p>This Worker exposes selected operations from <code>openapi.json</code> as a remote MCP server on Cloudflare.</p>
        <h2>Connect</h2>
        <p>MCP URL: <code>${escapeHtml(mcpUrl)}</code></p>
        <p>When your MCP client connects it will be redirected to <code>/authorize</code>, where you choose either the desktop or touring API and sign in once.</p>
        <h2>Claude Desktop</h2>
        <p>If your Claude build supports remote MCP directly, add the remote server URL above and connect. If not, use <code>mcp-remote</code> as a local proxy.</p>
        <pre>{
  "mcpServers": {
    "mastertour": {
      "command": "npx",
      "args": ["mcp-remote", "${escapeHtml(mcpUrl)}"]
    }
  }
}</pre>
        <p>Then restart Claude Desktop. On first use, Claude will open the browser OAuth flow and send you to this Worker&apos;s login form.</p>
        <h2>MCP Inspector / Cursor / Other Remote Clients</h2>
        <ol>
          <li>Use <code>${escapeHtml(mcpUrl)}</code> as the server URL.</li>
          <li>Select <code>Streamable HTTP</code> transport.</li>
          <li>Start the OAuth flow.</li>
          <li>Choose <code>Desktop sync API</code> or <code>Touring/mobile API</code> on the login form.</li>
        </ol>
        <p>The tool list is token-scoped. A desktop login only exposes desktop tools, and a touring login only exposes touring tools.</p>
        <h2>Wrapped token contents</h2>
        <ul>
          <li>Route choice: desktop or touring</li>
          <li>Encrypted upstream access token or desktop session pair</li>
          <li>Any metadata JSON you submit in the authorize form</li>
        </ul>
      </section>`,
    ),
  );
});

app.get("/authorize", async (c) => {
  try {
    const oauthRequest = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
    console.log("authorize.get.ok", {
      clientId: oauthRequest.clientId,
      hasScope: Boolean(oauthRequest.scope),
      redirectUri: oauthRequest.redirectUri,
      resource: oauthRequest.resource,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.html(renderAuthorizeForm(oauthRequest));
  } catch (error) {
    console.warn("authorize.get.invalid", {
      message: (error as Error).message,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.html(renderAuthorizeLanding((error as Error).message), {
      status: 400,
    });
  }
});

app.post("/authorize", async (c) => {
  const form = await c.req.parseBody();
  const username = getField(form, "username").trim();
  const password = getField(form, "password");
  const route = getField(form, "route");
  const encodedOauthRequest = getField(form, "oauthRequest");
  const metadataJson = getField(form, "metadataJson");

  let oauthRequest: AuthRequest;
  try {
    oauthRequest = decodeOauthRequest(encodedOauthRequest);
  } catch {
    return c.html(
      page(
        "Authorize Master Tour MCP",
        `<section class="panel"><div class="error">Invalid OAuth request state.</div></section>`,
      ),
      { status: 400 },
    );
  }

  if (!username || !password || (route !== "desktop" && route !== "touring")) {
    return c.html(renderAuthorizeForm(oauthRequest, "Username, password, and route are required."), {
      status: 400,
    });
  }

  let metadata: Record<string, MetadataValue | undefined>;
  try {
    metadata = parseMetadataJson(metadataJson);
  } catch (error) {
    console.warn("authorize.post.invalid_metadata", {
      message: (error as Error).message,
      route,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.html(renderAuthorizeForm(oauthRequest, (error as Error).message), {
      status: 400,
    });
  }

  try {
    console.log("authorize.post.start", {
      metadataKeys: Object.keys(metadata),
      route,
      userAgent: c.req.header("user-agent") ?? null,
    });

    const props =
      route === "desktop"
        ? ({
            route,
            metadata,
            upstream: await loginDesktop(username, password),
          } satisfies DesktopWrappedProps)
        : ({
            route,
            metadata,
            upstream: await loginTouring(username, password),
          } satisfies TouringWrappedProps);

    const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
      request: oauthRequest,
      userId: username,
      metadata: {
        label:
          typeof metadata.sessionLabel === "string" && metadata.sessionLabel.trim()
            ? metadata.sessionLabel.trim()
            : `${username} (${route})`,
      },
      scope: oauthRequest.scope,
      props,
    });

    console.log("authorize.post.complete", {
      route,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return Response.redirect(redirectTo, 302);
  } catch (error) {
    if (error instanceof UpstreamLoginError) {
      console.warn("authorize.post.upstream_error", {
        message: error.message,
        route,
        statusCode: error.statusCode,
        userAgent: c.req.header("user-agent") ?? null,
      });
      return c.html(renderAuthorizeForm(oauthRequest, error.message), {
        status: error.statusCode as 400 | 401 | 402 | 403 | 404 | 409 | 412 | 422 | 429 | 500 | 501 | 502 | 503 | 504,
      });
    }

    console.error("authorize.post.error", {
      message: (error as Error).message,
      route,
      stack: error instanceof Error ? error.stack : null,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.html(renderAuthorizeForm(oauthRequest, (error as Error).message), {
      status: 500,
    });
  }
});

export default app;
