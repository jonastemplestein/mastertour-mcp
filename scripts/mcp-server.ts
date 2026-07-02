import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod/v4";
import {
  MasterTourApiError,
  MasterTourClient,
  MasterTourDesktopClient,
  MasterTourTouringClient,
} from "../src/index.ts";

type ServerMode = "desktop" | "readonly";

function loadEnvFile(filePath = ".env") {
  const envPath = resolve(filePath);
  const text = readFileSync(envPath, "utf8");

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const equalsIndex = line.indexOf("=");
    if (equalsIndex === -1) continue;

    const key = line.slice(0, equalsIndex).trim();
    let value = line.slice(equalsIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }

  return value;
}

function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function ok(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: jsonText(value),
      },
    ],
  };
}

function fail(error: unknown) {
  const normalized = normalizeError(error);
  return {
    content: [
      {
        type: "text" as const,
        text: jsonText({ error: normalized }),
      },
    ],
    isError: true,
  };
}

function normalizeError(error: unknown) {
  if (error instanceof MasterTourApiError) {
    return {
      message: error.message,
      payload: error.payload,
      statusCode: error.statusCode,
      url: error.url,
    };
  }

  if (error instanceof Error) {
    return {
      message: error.message,
      stack: error.stack,
    };
  }

  return { message: String(error) };
}

const rawRowSchema = z.record(z.string(), z.unknown());

let desktopClientPromise: Promise<MasterTourDesktopClient> | undefined;
let touringClientPromise: Promise<MasterTourTouringClient> | undefined;
let publicClientPromise: Promise<MasterTourClient> | undefined;

function getDesktopClient() {
  desktopClientPromise ??= MasterTourDesktopClient.fromCredentials({
    password: getRequiredEnv("MASTERTOUR_PASSWORD"),
    username: getRequiredEnv("MASTERTOUR_USERNAME"),
  });

  return desktopClientPromise;
}

function getTouringClient() {
  touringClientPromise ??= MasterTourTouringClient.fromCredentials({
    password: getRequiredEnv("MASTERTOUR_PASSWORD"),
    username: getRequiredEnv("MASTERTOUR_USERNAME"),
  });

  return touringClientPromise;
}

function getPublicClient() {
  publicClientPromise ??= MasterTourClient.fromCredentials({
    password: getRequiredEnv("MASTERTOUR_PASSWORD"),
    username: getRequiredEnv("MASTERTOUR_USERNAME"),
  });

  return publicClientPromise;
}

async function listDesktopOrganizations() {
  const client = await getDesktopClient();
  const response = await client.retrieveAll({
    maxPages: 5,
    selectedOrganizationId: 0,
    voType: "Organization",
  });

  return response.items.map((org) => ({
    id: org.id,
    name: org.name,
    modifiedDate: org.modifiedDate,
    syncDate: org.syncDate,
  }));
}

async function getAlbertaOrgId() {
  const organizations = await listDesktopOrganizations();
  const alberta = organizations.find(
    (org) => String(org.name || "").toLowerCase() === "alberta cross 2025",
  );

  return alberta?.id;
}

function registerDesktopServer(server: McpServer) {
  server.registerTool(
    "desktop_get_session_info",
    {
      description: "Return the current desktop session account id and selected organization id.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const client = await getDesktopClient();
        return ok(client.session);
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_list_organizations",
    {
      description:
        "List organizations visible through the desktop API by reading Organization rows with selectedOrganizationId=0.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        return ok(await listDesktopOrganizations());
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_get_updated_tables",
    {
      description: "Return the desktop updated table list for an organization.",
      inputSchema: {
        orgId: z.string().describe("Desktop organization id."),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ orgId }) => {
      try {
        const client = await getDesktopClient();
        const result = await client.getUpdatedTables({
          orgId,
          selectedOrganizationId: orgId,
        });
        return ok(result);
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_retrieve_all",
    {
      description:
        "Retrieve and paginate all rows for one desktop voType within an organization.",
      inputSchema: {
        orgId: z.string().describe("Desktop organization id."),
        voType: z.string().describe("Desktop voType such as Tour, Day, ScheduleItem, DayEvent."),
        maxPages: z.number().int().positive().optional().describe("Optional page cap."),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ orgId, voType, maxPages }) => {
      try {
        const client = await getDesktopClient();
        const result = await client.retrieveAll({
          maxPages,
          selectedOrganizationId: orgId,
          voType,
        });
        return ok(result);
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_retrieve_tree",
    {
      description:
        "Call the desktop retrievetree endpoint for one id and voType. Useful for parent-tree lookups.",
      inputSchema: {
        orgId: z.string().describe("Desktop organization id."),
        id: z.string().describe("Target record id."),
        voType: z.string().describe("Desktop voType."),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ orgId, id, voType }) => {
      try {
        const client = await getDesktopClient();
        const result = await client.retrieveTree({
          id,
          selectedOrganizationId: orgId,
          voType,
        });
        return ok(result);
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_update_rows",
    {
      description:
        "Write full dirty VO rows through the desktop update endpoint. This is the live-confirmed write path used for Alberta Cross. Use with care.",
      inputSchema: {
        orgId: z.string().describe("Desktop organization id."),
        rows: z
          .array(rawRowSchema)
          .describe("Full desktop VO rows to send in the data array."),
      },
    },
    async ({ orgId, rows }) => {
      try {
        const client = await getDesktopClient();
        const result = await client.postUpdate({
          data: rows,
          selectedOrganizationId: orgId,
        });
        return ok(result);
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "desktop_get_alberta_demo_summary",
    {
      description:
        "Return a compact summary of the Alberta Cross 2025 sandbox tour, days, and schedule items created during exploration.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const orgId = await getAlbertaOrgId();
        if (!orgId) {
          throw new Error("Alberta Cross 2025 not found.");
        }

        const client = await getDesktopClient();
        const [tours, days, scheduleItems] = await Promise.all([
          client.retrieveAll({ maxPages: 10, selectedOrganizationId: orgId, voType: "Tour" }),
          client.retrieveAll({ maxPages: 10, selectedOrganizationId: orgId, voType: "Day" }),
          client.retrieveAll({
            maxPages: 10,
            selectedOrganizationId: orgId,
            voType: "ScheduleItem",
          }),
        ]);

        const demoTour = tours.items.find((tour) => tour.legName === "Alberta Cross 2025 UK Tour");
        const demoDays = days.items.filter((day) => day.tourId === demoTour?.id);
        const demoScheduleItems = scheduleItems.items.filter(
          (item) => item.tourId === demoTour?.id,
        );

        return ok({
          demoDays,
          demoScheduleItems,
          demoTour,
          orgId,
        });
      } catch (error) {
        return fail(error);
      }
    },
  );
}

function registerReadonlyServer(server: McpServer) {
  server.registerTool(
    "touring_get_organizations",
    {
      description: "List organizations visible to the touring bearer-token API.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const client = await getTouringClient();
        return ok(await client.getOrganizations());
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "touring_start_sync_request",
    {
      description:
        "Start a touring sync request for one organization. This server intentionally exposes only the read path, not touring mutations.",
      inputSchema: {
        organizationId: z.string().describe("Touring organization id."),
        payloadObjectLimit: z.number().int().positive().optional(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ organizationId, payloadObjectLimit }) => {
      try {
        const client = await getTouringClient();
        return ok(
          await client.startSyncRequest({
            payloadObjectLimit,
            scope: { organization_id: organizationId },
          }),
        );
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "touring_continue_sync_request",
    {
      description: "Fetch the next page for an existing touring sync request id.",
      inputSchema: {
        syncRequestId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ syncRequestId }) => {
      try {
        const client = await getTouringClient();
        return ok(await client.continueSyncRequest(syncRequestId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "touring_sync_status",
    {
      description: "Get status for a touring sync request id.",
      inputSchema: {
        syncRequestId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ syncRequestId }) => {
      try {
        const client = await getTouringClient();
        return ok(await client.syncRequestStatus(syncRequestId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "touring_get_attachment_download_url",
    {
      description: "Get a temporary download URL for a touring attachment id.",
      inputSchema: {
        attachmentId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ attachmentId }) => {
      try {
        const client = await getTouringClient();
        return ok(await client.getAttachmentDownloadUrl(attachmentId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_tours",
    {
      description: "List tours from the older public OAuth1 API.",
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const client = await getPublicClient();
        return ok(await client.listTours());
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_tour",
    {
      description: "Get one tour from the public OAuth1 API.",
      inputSchema: {
        tourId: z.string(),
        numPastDays: z.number().int().nonnegative().optional(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ tourId, numPastDays }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getTour(tourId, { numPastDays }));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_tour_crew",
    {
      description: "Get tour crew from the public OAuth1 API.",
      inputSchema: {
        tourId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ tourId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getTourCrew(tourId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_day",
    {
      description: "Get one day from the public OAuth1 API.",
      inputSchema: {
        dayId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ dayId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getDay(dayId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_tour_summary",
    {
      description: "Get a dated tour summary from the public OAuth1 API.",
      inputSchema: {
        calendarDate: z.string().describe("Calendar date string used by the API, e.g. 2025-12-09."),
        tourId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ calendarDate, tourId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getTourSummary(tourId, calendarDate));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_day_events",
    {
      description: "List day events from the public OAuth1 API.",
      inputSchema: {
        dayId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ dayId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.listDayEvents(dayId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_company_contacts",
    {
      description: "List company contacts from the public OAuth1 API.",
      inputSchema: {
        companyId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ companyId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.listCompanyContacts(companyId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_day_hotels",
    {
      description: "List hotels for a day from the public OAuth1 API.",
      inputSchema: {
        dayId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ dayId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.listDayHotels(dayId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_hotel_contacts",
    {
      description: "List hotel contacts from the public OAuth1 API.",
      inputSchema: {
        hotelId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ hotelId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.listHotelContacts(hotelId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_hotel_roomlist",
    {
      description: "Get hotel room list from the public OAuth1 API.",
      inputSchema: {
        hotelId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ hotelId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getHotelRoomList(hotelId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_list_event_guestlist",
    {
      description: "List guest list entries for an event from the public OAuth1 API.",
      inputSchema: {
        eventId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ eventId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.listEventGuestList(eventId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_event_setlist",
    {
      description: "Get event set list from the public OAuth1 API.",
      inputSchema: {
        eventId: z.string(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ eventId }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getEventSetList(eventId));
      } catch (error) {
        return fail(error);
      }
    },
  );

  server.registerTool(
    "public_get_push_history",
    {
      description: "Get push notification history from the public OAuth1 API.",
      inputSchema: {
        includeSent: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ includeSent }) => {
      try {
        const client = await getPublicClient();
        return ok(await client.getPushHistory({ includeSent }));
      } catch (error) {
        return fail(error);
      }
    },
  );
}

function getMode(): ServerMode {
  const mode = process.argv[2];
  if (mode === "desktop" || mode === "readonly") {
    return mode;
  }

  throw new Error("Usage: tsx scripts/mcp-server.ts <desktop|readonly>");
}

async function main() {
  loadEnvFile();

  const mode = getMode();
  const server = new McpServer({
    name: mode === "desktop" ? "mastertour-desktop-mcp" : "mastertour-readonly-mcp",
    version: "0.1.0",
  });

  if (mode === "desktop") {
    registerDesktopServer(server);
  } else {
    registerReadonlyServer(server);
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`MasterTour ${mode} MCP server running on stdio`);
}

main().catch((error) => {
  console.error("MCP server failed:", error);
  process.exit(1);
});
