import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp";
import { generatedOperations, type GeneratedMcpOperation } from "./generated/mcp-registry.gen.js";
import type { DesktopWrappedProps, TouringWrappedProps, WrappedProps, WorkerBindings } from "./types.js";

const DESKTOP_BASE_URL = "https://my.eventric.com";
const TOURING_BASE_URL = "https://touring-api.eventric.com";
const UPSTREAM_CLIENT_VERSION = "3.9.2";
const UPSTREAM_USER_AGENT = "Master Tour/3.9.2";

function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function toolSuccess(value: unknown) {
  return {
    content: [{ type: "text" as const, text: jsonText(value) }],
  };
}

function toolError(value: unknown) {
  return {
    content: [{ type: "text" as const, text: jsonText(value) }],
    isError: true,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseResponsePayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }

  return response.text().then((text) => (text === "" ? null : text));
}

function getBaseUrl(route: WrappedProps["route"]): string {
  return route === "desktop" ? DESKTOP_BASE_URL : TOURING_BASE_URL;
}

function renderPath(pathTemplate: string, params: Record<string, unknown> | undefined): string {
  return pathTemplate.replace(/\{([^}]+)\}/g, (_match, rawKey) => {
    const key = String(rawKey);
    const value = params?.[key];
    if (value === undefined || value === null || value === "") {
      throw new Error(`Missing required path parameter ${key}`);
    }

    return encodeURIComponent(String(value));
  });
}

function appendQuery(url: URL, query: Record<string, unknown> | undefined) {
  if (!query) {
    return;
  }

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        url.searchParams.append(key, String(item));
      }
      continue;
    }

    url.searchParams.set(key, String(value));
  }
}

function assertWrappedProps(props: unknown): WrappedProps {
  if (!props || typeof props !== "object") {
    throw new Error("Missing OAuth auth context.");
  }

  const record = props as Record<string, unknown>;
  if (record.route === "desktop" && isRecord(record.upstream)) {
    const accountId = record.upstream.accountId;
    const token = record.upstream.token;
    if (typeof accountId === "string" && typeof token === "string") {
      return record as unknown as DesktopWrappedProps;
    }
  }

  if (record.route === "touring" && isRecord(record.upstream)) {
    const bearerToken = record.upstream.bearerToken;
    if (typeof bearerToken === "string") {
      return record as unknown as TouringWrappedProps;
    }
  }

  throw new Error("OAuth auth context is missing the wrapped upstream token data.");
}

function buildRequestBody(
  operation: GeneratedMcpOperation,
  inputBody: unknown,
  props: WrappedProps,
): Record<string, unknown> | undefined {
  if (inputBody === undefined) {
    if (props.route === "desktop" && operation.injectBodyFromAuth.length > 0) {
      return {
        ...operation.injectBodyConstants,
        accountId: props.upstream.accountId,
        token: props.upstream.token,
      };
    }

    return undefined;
  }

  if (!isRecord(inputBody)) {
    throw new Error("Request body must be an object.");
  }

  const body = { ...inputBody };

  if (props.route === "desktop") {
    for (const fieldName of operation.injectBodyFromAuth) {
      if (fieldName === "accountId") {
        body.accountId = props.upstream.accountId;
      } else if (fieldName === "token") {
        body.token = props.upstream.token;
      } else if (fieldName === "clientVersion") {
        body.clientVersion = UPSTREAM_CLIENT_VERSION;
      } else if (fieldName === "tzOffset") {
        body.tzOffset = 0;
      }
    }

    for (const [key, value] of Object.entries(operation.injectBodyConstants)) {
      body[key] = value;
    }

    if (body.clientVersion === undefined) {
      body.clientVersion = UPSTREAM_CLIENT_VERSION;
    }

    if (body.tzOffset === undefined) {
      body.tzOffset = 0;
    }
  }

  return body;
}

async function executeOperation(operation: GeneratedMcpOperation, input: unknown) {
  try {
    const auth = getMcpAuthContext();
    const props = assertWrappedProps(auth?.props);

    if (props.route !== operation.route) {
      throw new Error(
        `This token is bound to the ${props.route} route, but ${operation.toolName} requires ${operation.route}.`,
      );
    }

    const requestInput = isRecord(input) ? input : {};
    const path = isRecord(requestInput.path) ? requestInput.path : undefined;
    const query = isRecord(requestInput.query) ? requestInput.query : undefined;
    const body = buildRequestBody(operation, requestInput.body, props);

    const url = new URL(renderPath(operation.pathTemplate, path), getBaseUrl(props.route));
    appendQuery(url, query);

    const headers = new Headers({
      Accept: "application/json",
      "User-Agent": UPSTREAM_USER_AGENT,
      "X-Client-Version": UPSTREAM_CLIENT_VERSION,
    });

    if (props.route === "touring") {
      headers.set("Authorization", `Bearer ${props.upstream.bearerToken}`);
    }

    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(url, {
      method: operation.method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    const payload = await parseResponsePayload(response);
    if (!response.ok) {
      return toolError({
        error: {
          body: payload,
          operationId: operation.operationId,
          pathTemplate: operation.pathTemplate,
          statusCode: response.status,
          statusText: response.statusText,
          url: url.toString(),
        },
      });
    }

    return toolSuccess(payload);
  } catch (error) {
    return toolError({
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

function createServer(route: WrappedProps["route"]) {
  const server = new McpServer({
    name: "Master Tour Cloudflare MCP",
    version: "0.1.0",
  });

  for (const operation of generatedOperations.filter((candidate) => candidate.route === route)) {
    server.registerTool(
      operation.toolName,
      {
        description: operation.description,
        inputSchema: operation.inputSchema,
        annotations: {
          readOnlyHint: operation.readOnly,
        },
      },
      async (input) => executeOperation(operation, input),
    );
  }

  return server;
}

export async function handleMcpRequest(
  request: Request,
  env: WorkerBindings,
  ctx: ExecutionContext,
): Promise<Response> {
  const props = assertWrappedProps((ctx as ExecutionContext & { props?: unknown }).props);
  const server = createServer(props.route);
  console.log("mcp.request", {
    accept: request.headers.get("accept"),
    contentType: request.headers.get("content-type"),
    method: request.method,
    route: props.route,
    userAgent: request.headers.get("user-agent"),
  });

  const response = await createMcpHandler(server, { route: "/mcp" })(request, env, ctx);
  console.log("mcp.response", {
    route: props.route,
    status: response.status,
  });
  return response;
}
