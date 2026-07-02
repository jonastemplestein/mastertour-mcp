import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  MasterTourApiError,
  MasterTourClient,
  MasterTourDesktopClient,
  MasterTourTouringClient,
} from "../dist/index.js";

function loadDotEnv(path) {
  if (!existsSync(path)) {
    return;
  }

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || /^\s*#/.test(line)) {
      continue;
    }

    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);

    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;

    if (process.env[key] !== undefined) {
      continue;
    }

    let value = rawValue.trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  }
}

function getErrorSummary(error) {
  if (error instanceof MasterTourApiError) {
    return {
      ok: false,
      statusCode: error.statusCode ?? null,
      message: error.message,
    };
  }

  return {
    ok: false,
    statusCode: null,
    message: error instanceof Error ? error.message : String(error),
  };
}

async function probeTouring(username, password) {
  try {
    const client = await MasterTourTouringClient.fromCredentials({
      username,
      password,
      ...(process.env.MASTERTOUR_TOURING_BASE_URL
        ? { baseUrl: process.env.MASTERTOUR_TOURING_BASE_URL }
        : {}),
    });
    const orgs = await client.getOrganizations();
    const first = Array.isArray(orgs.data) ? orgs.data[0] : null;
    const firstOrgId =
      first && typeof first === "object" ? (first.o_id ?? first.id ?? null) : null;
    const firstOrgName =
      first && typeof first === "object" ? (first.o_name ?? first.name ?? null) : null;
    const result = {
      api: "touring",
      ok: true,
      orgCount: Array.isArray(orgs.data) ? orgs.data.length : null,
      firstOrgId,
      firstOrgName,
      firstOrgKeys: first && typeof first === "object" ? Object.keys(first).slice(0, 12) : null,
    };

    if (firstOrgId) {
      const retrieve = await client.startSyncRequest({
        scope: {
          organization_id: String(firstOrgId),
          map_pin: { regions: [] },
        },
        payloadObjectLimit: 250,
        lastSyncMetadata: {},
      });

      result.syncRequestId = retrieve.sync_request?.id ?? null;
      result.retrieveEntityKeys = retrieve.updates ? Object.keys(retrieve.updates).slice(0, 12) : [];
      result.aggregateSummary = retrieve.sync_request?.metadata?.aggregate_summary ?? null;
    }

    return result;
  } catch (error) {
    return {
      api: "touring",
      ...getErrorSummary(error),
    };
  }
}

async function probeDesktop(username, password) {
  try {
    const client = await MasterTourDesktopClient.fromCredentials({
      username,
      password,
      ...(process.env.MASTERTOUR_DESKTOP_BASE_URL
        ? { baseUrl: process.env.MASTERTOUR_DESKTOP_BASE_URL }
        : {}),
    });
    const tables = await client.getUpdatedTables();

    return {
      api: "desktop",
      ok: true,
      accountId: client.session.accountId ?? null,
      updatedTableCount: Array.isArray(tables.data) ? tables.data.length : null,
      sampleTables: Array.isArray(tables.data) ? tables.data.slice(0, 12) : null,
    };
  } catch (error) {
    return {
      api: "desktop",
      ...getErrorSummary(error),
    };
  }
}

async function probePublic(username, password) {
  try {
    const client = await MasterTourClient.fromCredentials({
      username,
      password,
      ...(process.env.MASTERTOUR_PUBLIC_BASE_URL
        ? { baseUrl: process.env.MASTERTOUR_PUBLIC_BASE_URL }
        : {}),
    });

    return {
      api: "public",
      ok: true,
      keyId: client.credentials?.keyId ?? null,
      keyType: client.credentials?.keyType ?? null,
    };
  } catch (error) {
    return {
      api: "public",
      ...getErrorSummary(error),
    };
  }
}

async function main() {
  loadDotEnv(resolve(process.cwd(), ".env"));

  const username = process.env.MASTERTOUR_USERNAME;
  const password = process.env.MASTERTOUR_PASSWORD;

  if (!username || !password) {
    throw new Error(
      "Set MASTERTOUR_USERNAME and MASTERTOUR_PASSWORD in the environment or .env before running this probe.",
    );
  }

  const results = await Promise.all([
    probeTouring(username, password),
    probeDesktop(username, password),
    probePublic(username, password),
  ]);

  console.log(JSON.stringify(results, null, 2));
}

await main();
