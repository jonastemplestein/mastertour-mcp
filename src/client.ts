import { MasterTourApiError } from "./errors.js";
import { createOAuth1AuthorizationHeader } from "./oauth1.js";
import type {
  Company,
  Contact,
  Day,
  DayEvent,
  DayNotesUpdate,
  EventricEnvelope,
  GetKeysResult,
  GuestListCreateInput,
  GuestListEntry,
  GuestListUpdateInput,
  Hotel,
  ItineraryCreateInput,
  ItineraryUpdateInput,
  JsonObject,
  MasterTourApiKey,
  MasterTourClientOptions,
  MasterTourCredentialOptions,
  MasterTourRecord,
  PushNotification,
  RequestOptions,
  ScheduleItem,
  Tour,
} from "./types.js";

const DEFAULT_PORTAL_BASE_URL = "https://my.eventric.com/portal/";
const DEFAULT_API_VERSION = "7";
const DEFAULT_USER_AGENT = "mastertour-client/0.1.0";

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function isExpired(key: MasterTourApiKey): boolean {
  if (!key.expirationDate) {
    return false;
  }

  const parsed = Date.parse(key.expirationDate);
  return Number.isFinite(parsed) ? parsed < Date.now() : false;
}

function coerceBody(value: unknown): JsonObject {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as JsonObject;
  }

  throw new MasterTourApiError("Expected a JSON object response from Eventric");
}

export class MasterTourClient {
  private readonly portalBaseUrl: string;
  private readonly apiVersion: string;
  private readonly consumerKey: string | undefined;
  private readonly consumerSecret: string | undefined;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly userAgent: string;

  constructor(options: MasterTourClientOptions = {}) {
    this.portalBaseUrl = ensureTrailingSlash(options.portalBaseUrl ?? DEFAULT_PORTAL_BASE_URL);
    this.apiVersion = String(options.apiVersion ?? DEFAULT_API_VERSION);
    this.consumerKey = options.consumerKey;
    this.consumerSecret = options.consumerSecret;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  }

  static async fromCredentials(options: MasterTourCredentialOptions): Promise<MasterTourClient> {
    const bootstrapClient = new MasterTourClient(options);
    const keyResult = await bootstrapClient.getKeys(options.username, options.password);
    const key = MasterTourClient.selectApiKey(keyResult.keys, options.preferredKeyType ?? "MASTERTOUR");

    return new MasterTourClient({
      ...options,
      consumerKey: key.id,
      consumerSecret: key.secret,
    });
  }

  async getKeys(username: string, password: string): Promise<GetKeysResult> {
    return this.request<GetKeysResult>("GET", "getkeys", {
      signed: false,
      query: { username, password },
    });
  }

  async listTours(): Promise<Tour[]> {
    return this.request<Tour[]>("GET", "tours");
  }

  async getTour(tourId: string, options?: { numPastDays?: number }): Promise<Tour> {
    return this.request<Tour>("GET", `tour/${encodeURIComponent(tourId)}`, {
      query: { numPastDays: options?.numPastDays },
    });
  }

  async getTourCrew(tourId: string): Promise<Array<Contact | Company | MasterTourRecord>> {
    return this.request<Array<Contact | Company | MasterTourRecord>>(
      "GET",
      `tour/${encodeURIComponent(tourId)}/crew`,
    );
  }

  async getDay(dayId: string): Promise<Day> {
    return this.request<Day>("GET", `day/${encodeURIComponent(dayId)}`);
  }

  async getTourSummary(tourId: string, calendarDate: string): Promise<MasterTourRecord> {
    return this.request<MasterTourRecord>(
      "GET",
      `tour/${encodeURIComponent(tourId)}/summary/${encodeURIComponent(calendarDate)}`,
    );
  }

  async updateDay(dayId: string, payload: DayNotesUpdate): Promise<MasterTourRecord | string | number | null> {
    return this.request<MasterTourRecord | string | number | null>("PUT", `day/${encodeURIComponent(dayId)}`, {
      body: payload,
    });
  }

  async createItineraryItem(
    payload: ItineraryCreateInput,
  ): Promise<ScheduleItem | MasterTourRecord | string | number | null> {
    return this.request<ScheduleItem | MasterTourRecord | string | number | null>("POST", "itinerary", {
      body: payload,
    });
  }

  async updateItineraryItem(
    itemId: string,
    payload: ItineraryUpdateInput,
  ): Promise<ScheduleItem | MasterTourRecord | string | number | null> {
    return this.request<ScheduleItem | MasterTourRecord | string | number | null>(
      "PUT",
      `itinerary/${encodeURIComponent(itemId)}`,
      { body: payload },
    );
  }

  async deleteItineraryItem(itemId: string): Promise<MasterTourRecord | string | number | null> {
    return this.request<MasterTourRecord | string | number | null>(
      "DELETE",
      `itinerary/${encodeURIComponent(itemId)}`,
    );
  }

  async listDayEvents(dayId: string): Promise<DayEvent[]> {
    return this.request<DayEvent[]>("GET", `day/${encodeURIComponent(dayId)}/events`);
  }

  async listCompanyContacts(companyId: string): Promise<Contact[]> {
    return this.request<Contact[]>("GET", `company/${encodeURIComponent(companyId)}/contacts`);
  }

  async listDayHotels(dayId: string): Promise<Hotel[]> {
    return this.request<Hotel[]>("GET", `day/${encodeURIComponent(dayId)}/hotels`);
  }

  async listHotelContacts(hotelId: string): Promise<Contact[]> {
    return this.request<Contact[]>("GET", `hotel/${encodeURIComponent(hotelId)}/contacts`);
  }

  async getHotelRoomList(hotelId: string): Promise<MasterTourRecord[] | MasterTourRecord> {
    return this.request<MasterTourRecord[] | MasterTourRecord>(
      "GET",
      `hotel/${encodeURIComponent(hotelId)}/roomlist`,
    );
  }

  async listEventGuestList(eventId: string): Promise<GuestListEntry[]> {
    return this.request<GuestListEntry[]>("GET", `event/${encodeURIComponent(eventId)}/guestlist`);
  }

  async createGuestList(
    payload: GuestListCreateInput,
  ): Promise<GuestListEntry | MasterTourRecord | string | number | null> {
    return this.request<GuestListEntry | MasterTourRecord | string | number | null>("POST", "guestlist", {
      body: payload,
    });
  }

  async updateGuestList(
    guestListId: string,
    payload: GuestListUpdateInput,
  ): Promise<GuestListEntry | MasterTourRecord | string | number | null> {
    return this.request<GuestListEntry | MasterTourRecord | string | number | null>(
      "PUT",
      `guestlist/${encodeURIComponent(guestListId)}`,
      { body: payload },
    );
  }

  async getEventSetList(eventId: string): Promise<MasterTourRecord[] | MasterTourRecord> {
    return this.request<MasterTourRecord[] | MasterTourRecord>(
      "GET",
      `event/${encodeURIComponent(eventId)}/setlist`,
    );
  }

  async getPushHistory(options?: { includeSent?: boolean }): Promise<PushNotification[]> {
    return this.request<PushNotification[]>("GET", "push/history", {
      query: { includeSent: options?.includeSent },
    });
  }

  private static selectApiKey(keys: MasterTourApiKey[], preferredKeyType: string): MasterTourApiKey {
    const nonExpiredKeys = keys.filter((key) => !isExpired(key));
    const candidateKeys = nonExpiredKeys.length > 0 ? nonExpiredKeys : keys;

    const preferredKey =
      candidateKeys.find((key) => key.keyType === preferredKeyType) ?? candidateKeys[0];

    if (!preferredKey) {
      throw new MasterTourApiError("Eventric returned no usable API keys");
    }

    return preferredKey;
  }

  private buildApiUrl(path: string, query?: RequestOptions["query"]): URL {
    const trimmedPath = path.replace(/^\/+/, "");
    const url = new URL(`api/v5/${trimmedPath}`, this.portalBaseUrl);
    url.searchParams.set("version", this.apiVersion);

    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined) {
        continue;
      }

      url.searchParams.set(key, String(value));
    }

    return url;
  }

  private async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildApiUrl(path, options.query);
    const headers = new Headers({
      Accept: "application/json",
      "User-Agent": this.userAgent,
    });

    if (options.body) {
      headers.set("Content-Type", "application/json");
    }

    if (options.signed !== false) {
      if (!this.consumerKey || !this.consumerSecret) {
        throw new MasterTourApiError(
          "This request requires an API key and secret. Use MasterTourClient.fromCredentials() first.",
        );
      }

      headers.set(
        "Authorization",
        createOAuth1AuthorizationHeader(method, url, {
          consumerKey: this.consumerKey,
          consumerSecret: this.consumerSecret,
        }),
      );
    }

    const response = await this.fetchImpl(url, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : null,
    });

    const rawText = await response.text();
    const payload = rawText.length > 0 ? this.tryParseJson(rawText) : undefined;

    if (!response.ok) {
      const message = MasterTourClient.extractErrorMessage(payload) ?? response.statusText;
      throw new MasterTourApiError(message, {
        statusCode: response.status,
        payload,
        url: url.toString(),
      });
    }

    if (payload === undefined) {
      throw new MasterTourApiError("Eventric returned an empty response body", {
        statusCode: response.status,
        url: url.toString(),
      });
    }

    const envelope = coerceBody(payload) as unknown as EventricEnvelope<T>;
    if (envelope.success === false) {
      throw new MasterTourApiError(envelope.message || "Eventric returned an unsuccessful response", {
        statusCode: response.status,
        payload: envelope,
        url: url.toString(),
      });
    }

    return envelope.data;
  }

  private tryParseJson(rawText: string): unknown {
    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      throw new MasterTourApiError("Eventric returned non-JSON content", {
        payload: rawText,
      });
    }
  }

  private static extractErrorMessage(payload: unknown): string | undefined {
    if (typeof payload === "object" && payload !== null) {
      const message = (payload as { message?: unknown }).message;
      if (typeof message === "string" && message.length > 0) {
        return message;
      }
    }

    return undefined;
  }
}
