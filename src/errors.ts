export class MasterTourApiError extends Error {
  public readonly statusCode: number | undefined;
  public readonly payload: unknown;
  public readonly url: string | undefined;

  constructor(message: string, options?: { statusCode?: number; payload?: unknown; url?: string }) {
    super(message);
    this.name = "MasterTourApiError";
    this.statusCode = options?.statusCode;
    this.payload = options?.payload;
    this.url = options?.url;
  }
}
