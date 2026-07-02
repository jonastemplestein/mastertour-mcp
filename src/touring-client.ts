import { MasterTourApiError } from "./errors.js";
import type {
  JsonObject,
  TouringAttachmentDownloadUrlResponse,
  TouringClientOptions,
  TouringCredentialOptions,
  TouringEnvelope,
  TouringSyncInitialRetrieveInput,
  TouringLoginInput,
  TouringLoginResponse,
  TouringPrivacyRequestResponse,
  TouringSyncRequestRetrieveResponse,
  TouringSyncRequestIdInput,
  TouringSyncRequestStatusResponse,
  TouringSyncRequestUpdateInput,
  TouringSyncRequestUpdateResponse,
  TouringOrganizationsResponse,
} from "./types.js";

const DEFAULT_TOURING_BASE_URL = "https://touring-api.eventric.com/touring/v1/";
const DEFAULT_TOURING_USER_AGENT = "Master Tour/3.9.2";
const DEFAULT_TOURING_CLIENT_VERSION = "3.9.2";

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function getErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (typeof payload === "object" && payload !== null) {
    const record = payload as Record<string, unknown>;

    for (const key of ["message", "translationKey", "type", "error"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    }
  }

  return fallback;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    return response.json();
  }

  const text = await response.text();
  return text === "" ? null : text;
}

export class MasterTourTouringClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly userAgent: string;
  private readonly clientVersion: string;
  private authToken: string | undefined;

  constructor(options: TouringClientOptions = {}) {
    this.baseUrl = ensureTrailingSlash(options.baseUrl ?? DEFAULT_TOURING_BASE_URL);
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.userAgent = options.userAgent ?? DEFAULT_TOURING_USER_AGENT;
    this.clientVersion = options.clientVersion ?? DEFAULT_TOURING_CLIENT_VERSION;
    this.authToken = options.authToken;
  }

  static async fromCredentials(
    options: TouringCredentialOptions,
  ): Promise<MasterTourTouringClient> {
    const bootstrapClient = new MasterTourTouringClient(options);
    const loginResponse = await bootstrapClient.login({
      includeAccount: options.includeAccount ?? true,
      password: options.password,
      username: options.username,
    });

    return new MasterTourTouringClient({
      ...options,
      authToken: loginResponse.token,
    });
  }

  get token(): string | undefined {
    return this.authToken;
  }

  setAuthToken(authToken: string): this {
    this.authToken = authToken;
    return this;
  }

  async login(input: TouringLoginInput): Promise<TouringLoginResponse> {
    const payload = await this.request<TouringLoginResponse>("POST", "login", {
      auth: false,
      body: {
        include_account: input.includeAccount ?? true,
        password: input.password,
        username: input.username,
      },
    });

    this.authToken = payload.token;
    return payload;
  }

  async getOrganizations(): Promise<TouringOrganizationsResponse> {
    return this.request<TouringOrganizationsResponse>("GET", "account/organizations");
  }

  async startSyncRequest(
    input: TouringSyncInitialRetrieveInput,
  ): Promise<TouringSyncRequestRetrieveResponse> {
    return this.request<TouringSyncRequestRetrieveResponse>("POST", "sync-request/retrieve", {
      body: {
        last_sync_metadata: input.lastSyncMetadata ?? {},
        payload_object_limit: input.payloadObjectLimit ?? 5000,
        scope: input.scope,
      },
    });
  }

  async continueSyncRequest(
    input: string | TouringSyncRequestIdInput,
  ): Promise<TouringSyncRequestRetrieveResponse> {
    return this.request<TouringSyncRequestRetrieveResponse>("POST", "sync-request/retrieve", {
      body: { sync_request_id: typeof input === "string" ? input : input.syncRequestId },
    });
  }

  async syncRequestRetrieve(
    syncRequestId: string,
  ): Promise<TouringSyncRequestRetrieveResponse> {
    return this.continueSyncRequest(syncRequestId);
  }

  async syncRequestStatus(
    input: string | TouringSyncRequestIdInput,
  ): Promise<TouringSyncRequestStatusResponse> {
    return this.request<TouringSyncRequestStatusResponse>("POST", "sync-request/status", {
      body: { sync_request_id: typeof input === "string" ? input : input.syncRequestId },
    });
  }

  async syncRequestUpdate(
    input: TouringSyncRequestUpdateInput,
  ): Promise<TouringSyncRequestUpdateResponse> {
    return this.request<TouringSyncRequestUpdateResponse>("POST", "sync-request/update", {
      body: {
        organization_id: input.organizationId,
        updates: input.updates,
      },
    });
  }

  async sendPrivacyRequest(requestType: string): Promise<TouringPrivacyRequestResponse> {
    return this.request<TouringPrivacyRequestResponse>("POST", "privacy-request", {
      body: { request_type: requestType },
    });
  }

  async getAttachmentDownloadUrl(
    attachmentId: string,
  ): Promise<TouringAttachmentDownloadUrlResponse> {
    return this.request<TouringAttachmentDownloadUrlResponse>(
      "GET",
      `attachments/${encodeURIComponent(attachmentId)}/download-url`,
    );
  }

  async requestEnvelope<T>(
    method: string,
    path: string,
    options?: {
      auth?: boolean;
      body?: JsonObject;
    },
  ): Promise<TouringEnvelope<T>> {
    return this.request<TouringEnvelope<T>>(method, path, options);
  }

  private buildUrl(path: string): URL {
    return new URL(path.replace(/^\/+/, ""), this.baseUrl);
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      auth?: boolean;
      body?: JsonObject;
    } = {},
  ): Promise<T> {
    const url = this.buildUrl(path);
    const headers = new Headers({
      Accept: "application/json",
      "User-Agent": this.userAgent,
      "X-Client-Version": this.clientVersion,
    });

    if (options.auth !== false) {
      if (!this.authToken) {
        throw new MasterTourApiError(
          "This request requires a touring auth token. Call login() or fromCredentials() first.",
        );
      }

      headers.set("Authorization", `Bearer ${this.authToken}`);
    }

    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    const response = await this.fetchImpl(url, {
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      headers,
      method,
    });

    const payload = await parseResponseBody(response);

    if (!response.ok) {
      throw new MasterTourApiError(
        getErrorMessage(payload, `${response.status} ${response.statusText}`.trim()),
        {
          payload,
          statusCode: response.status,
          url: url.toString(),
        },
      );
    }

    return payload as T;
  }
}
