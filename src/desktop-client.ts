import { MasterTourApiError } from "./errors.js";
import type {
  DesktopAccount,
  DesktopRetrieveAllInput,
  DesktopRetrieveAllResult,
  DesktopClientOptions,
  DesktopCredentialOptions,
  DesktopEnvelope,
  DesktopLoginInput,
  DesktopLoginResponse,
  DesktopRetrieveInput,
  DesktopRetrieveResponse,
  DesktopRetrieveTreeInput,
  DesktopRetrieveTreeResponse,
  DesktopUpdateInput,
  DesktopUpdatedTablesInput,
  DesktopUpdatedTablesResponse,
  DesktopUpdateResponse,
  JsonObject,
  JsonValue,
} from "./types.js";

const DEFAULT_DESKTOP_BASE_URL = "https://my.eventric.com/portal/api/v1/desktop/";
const DEFAULT_DESKTOP_USER_AGENT = "Master Tour/3.9.2";
const DEFAULT_DESKTOP_CLIENT_VERSION = "3.9.2";
const DEFAULT_DESKTOP_LAST_SYNC_TIME = "1999-09-09 09:09:09";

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

function requireSessionValue<T>(value: T | undefined, message: string): T {
  if (value === undefined || value === null || value === "") {
    throw new MasterTourApiError(message);
  }

  return value;
}

function coerceAccount(payload: DesktopLoginResponse): DesktopAccount {
  const account = payload.data[0];

  if (!account?.id || !account.password) {
    throw new MasterTourApiError("Desktop login succeeded but did not return an account id and token");
  }

  return account;
}

export class MasterTourDesktopClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly userAgent: string;
  private readonly clientVersion: string;
  private readonly tzOffset: number;
  private accountId: string | undefined;
  private authToken: string | undefined;
  private selectedOrganizationId: string | number | undefined;

  constructor(options: DesktopClientOptions = {}) {
    this.baseUrl = ensureTrailingSlash(options.baseUrl ?? DEFAULT_DESKTOP_BASE_URL);
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.userAgent = options.userAgent ?? DEFAULT_DESKTOP_USER_AGENT;
    this.clientVersion = options.clientVersion ?? DEFAULT_DESKTOP_CLIENT_VERSION;
    this.tzOffset = options.tzOffset ?? 0;
    this.accountId = options.accountId;
    this.authToken = options.token;
    this.selectedOrganizationId = options.selectedOrganizationId ?? 0;
  }

  static async fromCredentials(
    options: DesktopCredentialOptions,
  ): Promise<MasterTourDesktopClient> {
    const bootstrapClient = new MasterTourDesktopClient(options);
    const account = await bootstrapClient.login({
      password: options.password,
      username: options.username,
    });

    return new MasterTourDesktopClient({
      ...options,
      accountId: account.id,
      token: requireSessionValue(
        account.password,
        "Desktop login succeeded but did not return a reusable session token",
      ),
    });
  }

  get session(): {
    accountId: string | undefined;
    selectedOrganizationId: string | number | undefined;
    token: string | undefined;
  } {
    return {
      accountId: this.accountId,
      selectedOrganizationId: this.selectedOrganizationId,
      token: this.authToken,
    };
  }

  setSelectedOrganizationId(selectedOrganizationId: string | number): this {
    this.selectedOrganizationId = selectedOrganizationId;
    return this;
  }

  setSession(session: {
    accountId: string;
    selectedOrganizationId?: string | number;
    token: string;
  }): this {
    this.accountId = session.accountId;
    this.authToken = session.token;

    if (session.selectedOrganizationId !== undefined) {
      this.selectedOrganizationId = session.selectedOrganizationId;
    }

    return this;
  }

  async login(input: DesktopLoginInput): Promise<DesktopAccount> {
    const payload = await this.request<DesktopLoginResponse>("login", {
      auth: false,
      body: {
        pw: input.password,
        un: input.username,
      },
    });

    const account = coerceAccount(payload);
    this.accountId = account.id;
    this.authToken = account.password;

    return account;
  }

  async getUpdatedTables(
    input: DesktopUpdatedTablesInput = {},
  ): Promise<DesktopUpdatedTablesResponse> {
    const orgId = input.orgId ?? input.selectedOrganizationId ?? this.selectedOrganizationId ?? 0;

    return this.request<DesktopUpdatedTablesResponse>("updatedtables", {
      body: {
        lastSyncedData: input.lastSyncedData ?? {},
        orgId,
        selectedOrganizationId: input.selectedOrganizationId ?? orgId,
      },
    });
  }

  async retrieve(input: DesktopRetrieveInput): Promise<DesktopRetrieveResponse> {
    return this.request<DesktopRetrieveResponse>("retrieve", {
      body: {
        lastPrimaryKey: input.lastPrimaryKey ?? "",
        lastSyncTime: input.lastSyncTime ?? DEFAULT_DESKTOP_LAST_SYNC_TIME,
        selectedOrganizationId: input.selectedOrganizationId ?? this.selectedOrganizationId ?? 0,
        voType: input.voType,
      },
    });
  }

  async retrieveAll(input: DesktopRetrieveAllInput): Promise<DesktopRetrieveAllResult> {
    const maxPages = input.maxPages ?? Number.POSITIVE_INFINITY;
    const items: JsonObject[] = [];
    let lastPrimaryKey = "";
    let lastSyncTime = DEFAULT_DESKTOP_LAST_SYNC_TIME;
    let isTableRetrieved = false;
    let pagesRetrieved = 0;

    while (pagesRetrieved < maxPages) {
      const response = await this.retrieve({
        lastPrimaryKey,
        lastSyncTime,
        voType: input.voType,
        ...(input.selectedOrganizationId === undefined
          ? {}
          : { selectedOrganizationId: input.selectedOrganizationId }),
      });

      items.push(...response.data);
      pagesRetrieved += 1;
      isTableRetrieved = response.isTableRetrieved ?? true;

      if (isTableRetrieved || response.data.length === 0) {
        break;
      }

      const lastItem = response.data.at(-1);
      const nextPrimaryKey = lastItem?.id;
      const nextSyncTime = lastItem?.syncDate;

      if (nextPrimaryKey === undefined || nextSyncTime === undefined) {
        break;
      }

      lastPrimaryKey = String(nextPrimaryKey);
      lastSyncTime = String(nextSyncTime);
    }

    return {
      isTableRetrieved,
      items,
      pagesRetrieved,
      voType: input.voType,
    };
  }

  async retrieveTree(input: DesktopRetrieveTreeInput): Promise<DesktopRetrieveTreeResponse> {
    return this.request<DesktopRetrieveTreeResponse>("retrievetree", {
      body: {
        id: input.id,
        selectedOrganizationId: input.selectedOrganizationId ?? this.selectedOrganizationId ?? 0,
        voType: input.voType,
      },
    });
  }

  async postUpdate(input: DesktopUpdateInput): Promise<DesktopUpdateResponse> {
    return this.request<DesktopUpdateResponse>("update", {
      body: {
        data: input.data,
        selectedOrganizationId: input.selectedOrganizationId ?? this.selectedOrganizationId ?? 0,
      },
    });
  }

  async requestEnvelope<T extends JsonValue>(
    path: string,
    options?: {
      auth?: boolean;
      body?: JsonObject;
    },
  ): Promise<DesktopEnvelope<T>> {
    return this.request<DesktopEnvelope<T>>(path, options);
  }

  private buildUrl(path: string): URL {
    return new URL(path.replace(/^\/+/, ""), this.baseUrl);
  }

  private buildBasePayload(overrides: JsonObject = {}): JsonObject {
    const selectedOrganizationId =
      overrides.selectedOrganizationId ?? this.selectedOrganizationId ?? 0;

    return {
      accountId: requireSessionValue(
        this.accountId,
        "This request requires a desktop account id. Call login() or fromCredentials() first.",
      ),
      clientVersion: this.clientVersion,
      selectedOrganizationId,
      token: requireSessionValue(
        this.authToken,
        "This request requires a desktop session token. Call login() or fromCredentials() first.",
      ),
      tzOffset: this.tzOffset,
      ...overrides,
    };
  }

  private async request<T>(
    path: string,
    options: {
      auth?: boolean;
      body?: JsonObject;
    } = {},
  ): Promise<T> {
    const url = this.buildUrl(path);
    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": this.userAgent,
    });

    const body = options.auth === false ? options.body : this.buildBasePayload(options.body);

    const response = await this.fetchImpl(url, {
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers,
      method: "POST",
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
