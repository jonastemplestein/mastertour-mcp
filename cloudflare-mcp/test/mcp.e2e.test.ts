import { createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, test } from "vitest";

type JsonRpcEnvelope = {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: unknown;
};

type AuthConfig = {
  route: "desktop" | "touring";
  username: string;
  password: string;
  redirectUri: string;
};

type Session = {
  accessToken: string;
  sessionId?: string;
};

const baseUrl = process.env.MT_MCP_BASE_URL?.trim()
  || "https://mastertour-cloudflare-mcp.templestein.workers.dev";

const touringCredentials = {
  username: process.env.MT_TOURING_USERNAME?.trim(),
  password: process.env.MT_TOURING_PASSWORD?.trim(),
};

const desktopCredentials = {
  username: process.env.MT_DESKTOP_USERNAME?.trim(),
  password: process.env.MT_DESKTOP_PASSWORD?.trim(),
};

const registeredClientIds: string[] = [];

function requireEnv(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`Missing required env var ${name}`);
  }

  return value;
}

function b64url(buffer: Buffer): string {
  return buffer.toString("base64").replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function parseHiddenOauthRequest(html: string): string {
  const match = html.match(/name="oauthRequest" value="([^"]+)"/u);
  if (!match) {
    throw new Error("Could not find oauthRequest hidden field in /authorize response.");
  }

  return match[1]
    .replaceAll("&quot;", "\"")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function parseSseMessages(text: string): JsonRpcEnvelope[] {
  return text
    .split(/\n\n+/u)
    .map((chunk) =>
      chunk
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6))
        .join("\n"),
    )
    .filter(Boolean)
    .map((payload) => JSON.parse(payload) as JsonRpcEnvelope);
}

async function registerOAuthClient(redirectUri: string, clientName: string): Promise<string> {
  const response = await fetch(`${baseUrl}/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      application_type: "web",
      client_name: clientName,
      grant_types: ["authorization_code", "refresh_token"],
      redirect_uris: [redirectUri],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });

  const payload = await response.json() as { client_id?: string };
  if (!response.ok || !payload.client_id) {
    throw new Error(`Client registration failed: ${response.status} ${JSON.stringify(payload)}`);
  }

  registeredClientIds.push(payload.client_id);
  return payload.client_id;
}

async function authorizeAndCreateSession(config: AuthConfig): Promise<Session> {
  const clientId = await registerOAuthClient(
    config.redirectUri,
    `Vitest ${config.route} ${Date.now()}`,
  );

  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(24));
  const resource = `${baseUrl}/mcp`;

  const authUrl = new URL(`${baseUrl}/authorize`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", config.redirectUri);
  authUrl.searchParams.set("scope", "mastertour:mcp");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("resource", resource);

  const authPageResponse = await fetch(authUrl);
  const authPageHtml = await authPageResponse.text();
  expect(authPageResponse.status).toBe(200);

  const oauthRequest = parseHiddenOauthRequest(authPageHtml);
  const form = new URLSearchParams({
    metadataJson: JSON.stringify({ source: "vitest", route: config.route }),
    oauthRequest,
    password: config.password,
    route: config.route,
    username: config.username,
  });

  const authorizeResponse = await fetch(`${baseUrl}/authorize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
    redirect: "manual",
  });

  expect(authorizeResponse.status).toBe(302);
  const authorizeRedirect = authorizeResponse.headers.get("location");
  expect(authorizeRedirect).toBeTruthy();

  const redirectUrl = new URL(authorizeRedirect!);
  expect(redirectUrl.searchParams.get("state")).toBe(state);

  const authorizationCode = redirectUrl.searchParams.get("code");
  expect(authorizationCode).toBeTruthy();

  const tokenForm = new URLSearchParams({
    client_id: clientId,
    code: authorizationCode!,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: config.redirectUri,
    resource,
  });

  const tokenResponse = await fetch(`${baseUrl}/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: tokenForm,
  });

  const tokenPayload = await tokenResponse.json() as { access_token?: string };
  expect(tokenResponse.status).toBe(200);
  expect(tokenPayload.access_token).toBeTruthy();

  const initializeResponse = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${tokenPayload.access_token!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      method: "initialize",
      params: {
        capabilities: {},
        clientInfo: {
          name: "vitest",
          version: "1.0.0",
        },
        protocolVersion: "2025-06-18",
      },
    }),
  });

  const initializeMessages = parseSseMessages(await initializeResponse.text());
  expect(initializeResponse.status).toBe(200);
  expect(initializeMessages[0]?.result).toBeTruthy();

  const sessionId = initializeResponse.headers.get("mcp-session-id") ?? undefined;

  return {
    accessToken: tokenPayload.access_token!,
    ...(sessionId ? { sessionId } : {}),
  };
}

async function listTools(session: Session): Promise<string[]> {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${session.accessToken}`,
      "Content-Type": "application/json",
      "mcp-protocol-version": "2025-06-18",
      ...(session.sessionId ? { "mcp-session-id": session.sessionId } : {}),
    },
    body: JSON.stringify({
      id: 2,
      jsonrpc: "2.0",
      method: "tools/list",
      params: {},
    }),
  });

  const messages = parseSseMessages(await response.text());
  expect(response.status).toBe(200);
  const tools = (messages[0]?.result as { tools?: Array<{ name?: string }> } | undefined)?.tools ?? [];
  return tools.flatMap((tool) => (tool.name ? [tool.name] : []));
}

async function callTool(
  session: Session,
  name: string,
  args: Record<string, unknown>,
): Promise<{ contentText: string; isError: boolean }> {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${session.accessToken}`,
      "Content-Type": "application/json",
      "mcp-protocol-version": "2025-06-18",
      ...(session.sessionId ? { "mcp-session-id": session.sessionId } : {}),
    },
    body: JSON.stringify({
      id: 3,
      jsonrpc: "2.0",
      method: "tools/call",
      params: {
        arguments: args,
        name,
      },
    }),
  });

  const messages = parseSseMessages(await response.text());
  expect(response.status).toBe(200);
  const result = messages[0]?.result as
    | { content?: Array<{ text?: string }>; isError?: boolean }
    | undefined;

  return {
    contentText: result?.content?.[0]?.text ?? "",
    isError: result?.isError === true,
  };
}

afterAll(async () => {
  for (const clientId of registeredClientIds) {
    await fetch(`${baseUrl}/register/${clientId}`, { method: "DELETE" }).catch(() => undefined);
  }
});

describe("remote MCP OAuth integration", () => {
  test("touring credentials can authorize, initialize, list touring tools, and call organizations", async () => {
    const session = await authorizeAndCreateSession({
      password: requireEnv(touringCredentials.password, "MT_TOURING_PASSWORD"),
      redirectUri: "http://127.0.0.1:9930/callback",
      route: "touring",
      username: requireEnv(touringCredentials.username, "MT_TOURING_USERNAME"),
    });

    const tools = await listTools(session);
    expect(tools).toEqual([
      "touring_get_organizations",
      "touring_sync_request_retrieve",
      "touring_sync_request_status",
      "touring_get_attachment_download_url",
    ]);

    const result = await callTool(session, "touring_get_organizations", {});
    expect(result.isError).toBe(false);

    const payload = JSON.parse(result.contentText) as {
      data?: Array<{ o_id?: string; o_name?: string }>;
      success?: boolean;
    };
    expect(payload.success).toBe(true);
    expect(Array.isArray(payload.data)).toBe(true);
    expect(payload.data?.length).toBeGreaterThan(0);
  });

  test("desktop credentials can authorize, initialize, list desktop tools, and call updated tables", async () => {
    const session = await authorizeAndCreateSession({
      password: requireEnv(desktopCredentials.password, "MT_DESKTOP_PASSWORD"),
      redirectUri: "http://127.0.0.1:9931/callback",
      route: "desktop",
      username: requireEnv(desktopCredentials.username, "MT_DESKTOP_USERNAME"),
    });

    const tools = await listTools(session);
    expect(tools).toEqual([
      "desktop_get_updated_tables",
      "desktop_retrieve",
      "desktop_retrieve_tree",
      "desktop_update",
    ]);

    const result = await callTool(session, "desktop_get_updated_tables", {
      body: {
        lastSyncedData: {},
        orgId: "",
        selectedOrganizationId: "",
      },
    });
    expect(result.isError).toBe(false);

    const payload = JSON.parse(result.contentText) as {
      data?: string[];
      success?: boolean;
    };
    expect(payload.success).toBe(true);
    expect(payload.data).toContain("Organization");
  });
});
