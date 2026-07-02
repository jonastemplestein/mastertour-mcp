export type MetadataValue =
  | string
  | number
  | boolean
  | null
  | MetadataValue[]
  | { [key: string]: MetadataValue | undefined };

export interface WorkerBindings {
  OAUTH_KV: KVNamespace;
}

export interface DesktopWrappedProps {
  route: "desktop";
  metadata: Record<string, MetadataValue | undefined>;
  upstream: {
    accountId: string;
    token: string;
  };
}

export interface TouringWrappedProps {
  route: "touring";
  metadata: Record<string, MetadataValue | undefined>;
  upstream: {
    bearerToken: string;
  };
}

export type WrappedProps = DesktopWrappedProps | TouringWrappedProps;
