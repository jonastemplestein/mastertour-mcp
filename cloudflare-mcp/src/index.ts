import OAuthProvider from "@cloudflare/workers-oauth-provider";
import app from "./app.js";
import { handleMcpRequest } from "./mcp.js";
import type { WorkerBindings } from "./types.js";

function shouldLogRequest(pathname: string): boolean {
  return (
    pathname === "/authorize" ||
    pathname === "/token" ||
    pathname === "/register" ||
    pathname === "/mcp" ||
    pathname.startsWith("/.well-known/")
  );
}

function summarizeRequest(request: Request): Record<string, unknown> {
  const url = new URL(request.url);
  return {
    accept: request.headers.get("accept"),
    contentType: request.headers.get("content-type"),
    host: url.host,
    method: request.method,
    pathname: url.pathname,
    userAgent: request.headers.get("user-agent"),
  };
}

function getForwardedProtocol(request: Request): string | undefined {
  const explicit = request.headers.get("x-forwarded-proto");
  if (explicit && explicit.trim()) {
    return explicit.trim();
  }

  const cfVisitor = request.headers.get("cf-visitor");
  if (cfVisitor) {
    try {
      const parsed = JSON.parse(cfVisitor) as { scheme?: unknown };
      if (typeof parsed.scheme === "string" && parsed.scheme.trim()) {
        return parsed.scheme.trim();
      }
    } catch {
      // Ignore malformed forwarding metadata and fall back to the original request URL.
    }
  }

  return undefined;
}

function normalizeExternalRequest(request: Request): Request {
  const originalUrl = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProtocol = getForwardedProtocol(request);

  if (!forwardedHost && !forwardedProtocol) {
    return request;
  }

  const rewritten = new URL(request.url);
  if (forwardedHost && forwardedHost.trim()) {
    rewritten.host = forwardedHost.trim();
  }
  if (forwardedProtocol && forwardedProtocol.trim()) {
    rewritten.protocol = `${forwardedProtocol.trim()}:`;
  } else {
    rewritten.protocol = originalUrl.protocol;
  }

  return new Request(rewritten.toString(), request);
}

const oauthProvider = new OAuthProvider<WorkerBindings>({
  accessTokenTTL: 3600,
  apiRoute: "/mcp",
  apiHandler: {
    fetch(request, env, ctx) {
      return handleMcpRequest(request, env, ctx);
    },
  },
  authorizeEndpoint: "/authorize",
  clientRegistrationEndpoint: "/register",
  defaultHandler: {
    fetch(request, env, ctx) {
      return app.fetch(request, env, ctx);
    },
  },
  refreshTokenTTL: 0,
  scopesSupported: ["mastertour:mcp"],
  tokenEndpoint: "/token",
});

export default {
  fetch(request: Request, env: WorkerBindings, ctx: ExecutionContext) {
    const normalizedRequest = normalizeExternalRequest(request);
    const pathname = new URL(normalizedRequest.url).pathname;

    if (shouldLogRequest(pathname)) {
      console.log("oauth_provider.request", summarizeRequest(normalizedRequest));
    }

    return oauthProvider.fetch(normalizedRequest, env, ctx);
  },
};
