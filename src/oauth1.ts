import { createHmac, randomBytes } from "node:crypto";

function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function normalizeUrl(url: URL): string {
  const protocol = url.protocol.toLowerCase();
  const hostname = url.hostname.toLowerCase();
  const isDefaultPort =
    (protocol === "http:" && (url.port === "" || url.port === "80")) ||
    (protocol === "https:" && (url.port === "" || url.port === "443"));
  const authority = isDefaultPort ? hostname : `${hostname}:${url.port}`;
  return `${protocol}//${authority}${url.pathname}`;
}

function normalizeParams(entries: Array<[string, string]>): string {
  return entries
    .map(([key, value]) => [percentEncode(key), percentEncode(value)] as const)
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
      if (leftKey === rightKey) {
        return leftValue.localeCompare(rightValue);
      }
      return leftKey.localeCompare(rightKey);
    })
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

export interface OAuth1Config {
  consumerKey: string;
  consumerSecret: string;
}

export function createOAuth1AuthorizationHeader(
  method: string,
  url: URL,
  config: OAuth1Config,
): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: config.consumerKey,
    oauth_nonce: randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_version: "1.0",
  };

  const signatureBaseString = [
    method.toUpperCase(),
    percentEncode(normalizeUrl(url)),
    percentEncode(
      normalizeParams([
        ...Array.from(url.searchParams.entries()),
        ...Object.entries(oauthParams),
      ]),
    ),
  ].join("&");

  const signingKey = `${percentEncode(config.consumerSecret)}&`;
  const signature = createHmac("sha1", signingKey).update(signatureBaseString).digest("base64");

  const headerParams = {
    ...oauthParams,
    oauth_signature: signature,
  };

  return `OAuth ${Object.entries(headerParams)
    .map(([key, value]) => `${percentEncode(key)}="${percentEncode(value)}"`)
    .join(", ")}`;
}
