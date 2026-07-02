import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const jsonObjectSchema = {
  type: "object",
  additionalProperties: true,
};

const jsonValueSchema = {
  oneOf: [
    { type: "string" },
    { type: "number" },
    { type: "boolean" },
    { type: "null" },
    jsonObjectSchema,
    { type: "array", items: {} },
  ],
};

const stringOrNumberSchema = {
  oneOf: [{ type: "string" }, { type: "number" }],
};

function envelopeSchema(ref, dataSchema, extraProperties = {}) {
  return {
    allOf: [
      { $ref: ref },
      {
        type: "object",
        properties: {
          data: dataSchema,
          ...extraProperties,
        },
      },
    ],
  };
}

const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Eventric Master Tour Private APIs",
    version: "0.5.0",
    description:
      "Unofficial OpenAPI description for the private Eventric APIs used by the native Master Tour apps. Coverage is based on Android reverse-engineering, Mac app source maps, the seeded Mac app database, and live verification against production on March 19 and March 20, 2026. The Mac desktop app uses the legacy desktop sync API at /portal/api/v1/desktop, while the Android app and newer Mac helpers use the bearer-token touring API at /touring/v1.",
  },
  servers: [
    { url: "https://my.eventric.com" },
    { url: "https://touring-api.eventric.com" },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "opaque",
        description:
          "Bearer token returned by POST /touring/v1/login. The included MasterTourTouringClient handles this automatically.",
      },
    },
    schemas: {
      JsonObject: jsonObjectSchema,
      JsonValue: jsonValueSchema,

      DesktopEnvelopeBase: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean" },
          message: { type: "string" },
          endpoint: { type: "string" },
          translationKey: { type: "string" },
          status: { type: "string" },
          isTableRetrieved: { type: "boolean" },
          downgradingSoon: { type: "boolean" },
          data: jsonValueSchema,
        },
        additionalProperties: true,
      },
      DesktopAccount: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "string" },
          username: { type: "string" },
          email: { type: "string" },
          password: {
            type: "string",
            description:
              "Bcrypt hash returned by desktop login and reused by the app as the token field in subsequent desktop sync requests.",
          },
          firstName: { type: "string" },
          middleName: { type: "string" },
          lastName: { type: "string" },
          company: { type: "string" },
          title: { type: "string" },
          phone: { type: "string" },
        },
        additionalProperties: true,
      },
      DesktopAuthenticatedRequestBase: {
        type: "object",
        required: ["accountId", "clientVersion", "selectedOrganizationId", "token", "tzOffset"],
        properties: {
          accountId: { type: "string" },
          clientVersion: { type: "string" },
          selectedOrganizationId: stringOrNumberSchema,
          token: {
            type: "string",
            description: "Desktop session token, which in practice is the password hash returned by POST /portal/api/v1/desktop/login.",
          },
          tzOffset: { type: "number", default: 0 },
        },
        additionalProperties: true,
      },
      DesktopLoginRequest: {
        type: "object",
        required: ["un", "pw"],
        properties: {
          un: { type: "string" },
          pw: { type: "string" },
        },
      },
      DesktopUpdatedTablesRequest: {
        allOf: [
          { $ref: "#/components/schemas/DesktopAuthenticatedRequestBase" },
          {
            type: "object",
            required: ["lastSyncedData", "orgId"],
            properties: {
              lastSyncedData: {
                type: "object",
                additionalProperties: {
                  type: "array",
                  minItems: 2,
                  maxItems: 2,
                  items: { type: "string" },
                },
              },
              orgId: stringOrNumberSchema,
            },
          },
        ],
      },
      DesktopRetrieveRequest: {
        allOf: [
          { $ref: "#/components/schemas/DesktopAuthenticatedRequestBase" },
          {
            type: "object",
            required: ["lastPrimaryKey", "lastSyncTime", "voType"],
            properties: {
              lastPrimaryKey: { type: "string" },
              lastSyncTime: {
                type: "string",
                description: "UTC timestamp formatted as YYYY-MM-DD HH:mm:ss",
              },
              voType: { type: "string" },
            },
          },
        ],
      },
      DesktopRetrieveTreeRequest: {
        allOf: [
          { $ref: "#/components/schemas/DesktopAuthenticatedRequestBase" },
          {
            type: "object",
            required: ["id", "voType"],
            properties: {
              id: { type: "string" },
              voType: { type: "string" },
            },
          },
        ],
      },
      DesktopUpdateRequest: {
        allOf: [
          { $ref: "#/components/schemas/DesktopAuthenticatedRequestBase" },
          {
            type: "object",
            required: ["data"],
            properties: {
              data: { $ref: "#/components/schemas/DesktopUpdateRows" },
            },
          },
        ],
      },
      DesktopSyncRowBase: {
        type: "object",
        required: [
          "id",
          "voType",
          "syncId",
          "modifiedDate",
          "modifiedBy",
          "createdDate",
          "createdBy",
          "isDeleted",
        ],
        properties: {
          id: { type: "string" },
          voType: { type: "string" },
          syncDate: { type: "string" },
          syncId: { type: "number" },
          modifiedDate: { type: "string" },
          modifiedBy: { type: "string" },
          syncChecksum: {
            oneOf: [{ type: "string" }, { type: "number" }],
            description:
              "Client-sent dirty marker is typically 1 for outgoing writes. The server response often normalizes this back to an empty string after persistence.",
          },
          createdDate: { type: "string" },
          createdBy: { type: "string" },
          isDeleted: { type: "number" },
          isOrganizationVO: { type: "boolean" },
        },
        additionalProperties: true,
      },
      DesktopTourVO: {
        allOf: [
          { $ref: "#/components/schemas/DesktopSyncRowBase" },
          {
            type: "object",
            required: ["artistId", "organizationId", "isActive", "isArchived", "legName"],
            properties: {
              artistId: { type: "string" },
              organizationId: { type: "string" },
              isActive: { type: "number" },
              isArchived: { type: "number" },
              tourName: { type: "string" },
              legName: { type: "string" },
              notes: { type: "string" },
              graphicsXml: { type: "string" },
              equipmentManifestXml: { type: "string" },
              passesData: {
                oneOf: [{ type: "string" }, { type: "null" }],
              },
              voType: {
                type: "string",
                const: "TourVO",
              },
            },
            example: {
              artistId: "6b86c84f70165e08cf22065e0b969fa5ad64f326",
              organizationId: "58191350e112dfe461d49ba2e9d87873ca76a39c",
              isActive: 1,
              isArchived: 0,
              tourName: "",
              legName: "Alberta Cross 2025 UK Tour",
              notes: "Sandbox tour created by Codex via the private desktop API. Alberta Cross only.",
              graphicsXml: "",
              equipmentManifestXml: "",
              passesData: "",
              voType: "TourVO",
              id: "e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe",
              syncId: 0,
              modifiedDate: "2026-03-20T13:03:51+00:00",
              modifiedBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              syncChecksum: 1,
              createdDate: "2026-03-20T13:02:05+00:00",
              createdBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              isDeleted: 0,
              isOrganizationVO: false,
            },
          },
        ],
      },
      DesktopDayVO: {
        allOf: [
          { $ref: "#/components/schemas/DesktopSyncRowBase" },
          {
            type: "object",
            required: ["tourId", "dayDate", "name"],
            properties: {
              tourId: { type: "string" },
              name: { type: "string" },
              dayDate: { type: "string" },
              dayType: { type: "string" },
              generalNotes: { type: "string" },
              travelNotes: { type: "string" },
              hotelNotes: { type: "string" },
              city: { type: "string" },
              state: { type: "string" },
              country: { type: "string" },
              zipcode: { type: "string" },
              latLong: { type: "string" },
              latitude: { type: "number" },
              longitude: { type: "number" },
              googleMapQuery: { type: "string" },
              timeZone: { type: "string" },
              metadata: { type: "string" },
              voType: {
                type: "string",
                const: "DayVO",
              },
            },
            example: {
              tourId: "e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe",
              name: "Bristol",
              dayDate: "2025-12-01T00:00:00+00:00",
              dayType: "Show",
              generalNotes: "Sandbox stop for Bristol.",
              travelNotes: "",
              hotelNotes: "",
              city: "Bristol",
              state: "",
              country: "GB",
              zipcode: "",
              latLong: "",
              latitude: 0,
              longitude: 0,
              googleMapQuery: "",
              timeZone: "Europe/London",
              metadata: "{\"eventIdOrder\":[]}",
              voType: "DayVO",
              id: "026e7ed1df2f87e7a10ea801cabd7131e6b61587",
              syncId: 0,
              modifiedDate: "2026-03-20T13:03:51+00:00",
              modifiedBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              syncChecksum: 1,
              createdDate: "2026-03-20T13:03:51+00:00",
              createdBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              isDeleted: 0,
              isOrganizationVO: false,
            },
          },
        ],
      },
      DesktopScheduleItemVO: {
        allOf: [
          { $ref: "#/components/schemas/DesktopSyncRowBase" },
          {
            type: "object",
            required: ["tourId", "parentDayId", "scheduleItemTypeId", "startDatetime", "endDatetime"],
            properties: {
              tourId: { type: "string" },
              parentDayId: { type: "string" },
              parentDayEventId: stringOrNumberSchema,
              scheduleItemTypeId: { type: "string" },
              customFieldsXml: { type: "string" },
              assignToXml: { type: "string" },
              calendarName: { type: "string" },
              tag: { type: "string" },
              title: { type: "string" },
              details: { type: "string" },
              isConfirmed: { type: "number" },
              isComplete: { type: "number" },
              startDatetime: { type: "string" },
              startTimeZone: { type: "string" },
              paulStartTime: { type: "string" },
              endDatetime: { type: "string" },
              endTimeZone: { type: "string" },
              paulEndTime: { type: "string" },
              timePriority: { type: "string" },
              reminderType: { type: "string" },
              reminderMessage: { type: "string" },
              reminderDatetime: { type: "string" },
              voType: {
                type: "string",
                const: "ScheduleItemVO",
              },
            },
            example: {
              tourId: "e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe",
              parentDayId: "026e7ed1df2f87e7a10ea801cabd7131e6b61587",
              parentDayEventId: "0",
              scheduleItemTypeId: "Day",
              customFieldsXml: "",
              assignToXml: "",
              calendarName: "Day",
              tag: "",
              title: "Show - Bristol",
              details: "Sandbox schedule item created by Codex.",
              isConfirmed: 1,
              isComplete: 0,
              startDatetime: "2025-12-01T18:00:00+00:00",
              startTimeZone: "Europe/London",
              paulStartTime: "2025-12-01T18:00:00+00:00",
              endDatetime: "2025-12-01T22:00:00+00:00",
              endTimeZone: "Europe/London",
              paulEndTime: "2025-12-01T22:00:00+00:00",
              timePriority: "",
              reminderType: "NONE",
              reminderMessage: "",
              reminderDatetime: "1999-09-09T09:09:09+00:00",
              voType: "ScheduleItemVO",
              id: "702ff2bf33fb1978728062a0af89108eeb390e08",
              syncId: 0,
              modifiedDate: "2026-03-20T13:03:52+00:00",
              modifiedBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              syncChecksum: 1,
              createdDate: "2026-03-20T13:03:52+00:00",
              createdBy: "b2bcaca92dd15297bed7e598f85bdd4f",
              isDeleted: 0,
              isOrganizationVO: false,
            },
          },
        ],
      },
      DesktopDayEventVO: {
        allOf: [
          { $ref: "#/components/schemas/DesktopSyncRowBase" },
          {
            type: "object",
            properties: {
              dayId: { type: "string" },
              promoterId: stringOrNumberSchema,
              venueId: stringOrNumberSchema,
              name: { type: "string" },
              guestListAllotmentData: {
                oneOf: [{ type: "string" }, jsonObjectSchema],
              },
              localCrewData: {
                oneOf: [{ type: "string" }, jsonObjectSchema],
              },
              voType: {
                type: "string",
                const: "DayEventVO",
              },
            },
            additionalProperties: true,
          },
        ],
      },
      DesktopTravelVO: {
        allOf: [
          { $ref: "#/components/schemas/DesktopSyncRowBase" },
          {
            type: "object",
            properties: {
              scheduledItemId: { type: "string" },
              travelTypeId: { type: "string" },
              customFields: {
                oneOf: [{ type: "string" }, jsonObjectSchema],
              },
              departureLocation: { type: "string" },
              arrivalLocation: { type: "string" },
              detail: { type: "string" },
              voType: {
                type: "string",
                const: "TravelVO",
              },
            },
            additionalProperties: true,
          },
        ],
      },
      DesktopUpdateRows: {
        type: "array",
        description:
          "Live-verified on March 20, 2026 against Alberta Cross 2025. The desktop app sends full dirty VO rows, not patch objects. Mixed inserts and updates are accepted in the same array as long as each row includes the appropriate voType and sync metadata.",
        items: {
          oneOf: [
            { $ref: "#/components/schemas/DesktopTourVO" },
            { $ref: "#/components/schemas/DesktopDayVO" },
            { $ref: "#/components/schemas/DesktopScheduleItemVO" },
            { $ref: "#/components/schemas/DesktopDayEventVO" },
            { $ref: "#/components/schemas/DesktopTravelVO" },
            jsonObjectSchema,
          ],
        },
      },
      DesktopRetrieveTreeNode: {
        type: "object",
        properties: {
          obj: jsonObjectSchema,
        },
        additionalProperties: true,
      },
      DesktopApiError: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          message: { type: "string" },
          translationKey: { type: "string" },
          status: { type: "string" },
          data: jsonValueSchema,
        },
        additionalProperties: true,
      },

      TouringEnvelopeBase: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean" },
          locale: { type: "string" },
          endpoint: { type: "string" },
          message: { type: "string" },
          errors: { type: "array", items: jsonValueSchema },
          translationKey: { type: "string" },
          translation: jsonObjectSchema,
          apiService: { type: "string" },
          apiVersion: { type: "string" },
          data: jsonValueSchema,
          meta: jsonValueSchema,
          accountId: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringAccount: {
        type: "object",
        required: ["a_id"],
        properties: {
          a_id: { type: "string" },
          a_username: { type: "string" },
          a_first_name: { type: "string" },
          a_middle_name: { type: "string" },
          a_last_name: { type: "string" },
          a_company: { type: "string" },
          a_job_title: { type: "string" },
          a_phone: { type: "string" },
          a_created_date: { type: "string" },
          a_modified_date: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringSubscription: {
        type: "object",
        properties: {
          paid: { type: "boolean" },
          subscription_level: { type: "string" },
          downgrade_date: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringLoginRequest: {
        type: "object",
        required: ["username", "password"],
        properties: {
          username: { type: "string" },
          password: { type: "string" },
          include_account: { type: "boolean", default: true },
        },
      },
      TouringLoginResponse: {
        type: "object",
        required: ["token"],
        properties: {
          token: { type: "string" },
          account: { $ref: "#/components/schemas/TouringAccount" },
          subscription: { $ref: "#/components/schemas/TouringSubscription" },
        },
        additionalProperties: true,
      },
      TouringOrganization: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringSyncRequestScope: {
        type: "object",
        required: ["organization_id"],
        properties: {
          organization_id: { type: "string" },
          map_pin: {
            type: "object",
            properties: {
              regions: {
                type: "array",
                items: jsonValueSchema,
                default: [],
              },
            },
            additionalProperties: true,
          },
        },
        additionalProperties: true,
      },
      TouringSyncInitialRetrieveRequest: {
        type: "object",
        required: ["scope"],
        properties: {
          scope: { $ref: "#/components/schemas/TouringSyncRequestScope" },
          payload_object_limit: {
            type: "number",
            default: 5000,
            description: "Per-page object limit used by the mobile app during sync bootstraps.",
          },
          last_sync_metadata: {
            type: "object",
            additionalProperties: true,
            default: {},
          },
        },
        additionalProperties: true,
      },
      SyncRequestIdRequest: {
        type: "object",
        required: ["sync_request_id"],
        properties: {
          sync_request_id: { type: "string" },
        },
      },
      TouringSyncRetrieveRequest: {
        oneOf: [
          { $ref: "#/components/schemas/TouringSyncInitialRetrieveRequest" },
          { $ref: "#/components/schemas/SyncRequestIdRequest" },
        ],
      },
      TouringSyncRequestPaging: {
        type: "object",
        properties: {
          current_page: { type: "number" },
          last_completed_page: { type: "number" },
          total_pages: { type: "number" },
        },
        additionalProperties: true,
      },
      TouringSyncAggregateSummary: {
        type: "object",
        properties: {
          completed: { type: "boolean" },
          updates_returned: { type: "number" },
          updates_remaining: { type: "number" },
          updates_total: { type: "number" },
        },
        additionalProperties: true,
      },
      TouringSyncRequestMetadata: {
        type: "object",
        properties: {
          paging: { $ref: "#/components/schemas/TouringSyncRequestPaging" },
          aggregate_summary: { $ref: "#/components/schemas/TouringSyncAggregateSummary" },
        },
        additionalProperties: true,
      },
      TouringSyncRequest: {
        type: "object",
        properties: {
          id: { type: "string" },
          status: { type: "string" },
          metadata: { $ref: "#/components/schemas/TouringSyncRequestMetadata" },
        },
        additionalProperties: true,
      },
      TouringSyncEntityBucket: {
        type: "object",
        properties: {
          updated: {
            type: "array",
            items: jsonObjectSchema,
          },
          deleted: {
            type: "array",
            items: jsonValueSchema,
          },
        },
        additionalProperties: true,
      },
      TouringSyncUpdates: {
        type: "object",
        additionalProperties: { $ref: "#/components/schemas/TouringSyncEntityBucket" },
      },
      TouringSyncResponse: {
        type: "object",
        required: ["sync_request"],
        properties: {
          sync_request: { $ref: "#/components/schemas/TouringSyncRequest" },
          updates: { $ref: "#/components/schemas/TouringSyncUpdates" },
          _account: jsonObjectSchema,
        },
        additionalProperties: true,
      },
      TouringSyncUpdateRecords: {
        type: "object",
        description:
          "Outgoing update payload keyed by touring entity name. Each value is an array of server-field records produced by the app's transformLocalToServerData(...) pipeline.",
        additionalProperties: {
          type: "array",
          items: jsonObjectSchema,
        },
      },
      TouringSyncUpdateRecordData: {
        type: "object",
        properties: {
          client: jsonObjectSchema,
          server: jsonObjectSchema,
        },
        additionalProperties: true,
      },
      TouringSyncUpdateRecordError: {
        type: "object",
        properties: {
          code: { type: "number" },
          type: { type: "string" },
          message: { type: "string" },
          translationKey: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringSyncUpdateRecordStatus: {
        type: "object",
        properties: {
          error: { $ref: "#/components/schemas/TouringSyncUpdateRecordError" },
        },
        additionalProperties: true,
      },
      TouringSyncUpdateRecordResult: {
        type: "object",
        properties: {
          data: { $ref: "#/components/schemas/TouringSyncUpdateRecordData" },
          status: { $ref: "#/components/schemas/TouringSyncUpdateRecordStatus" },
          conflicts: {
            type: "array",
            items: jsonValueSchema,
          },
          conflicts_resolved_sync_id: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringSyncUpdateEntityResult: {
        type: "object",
        properties: {
          persisted: {
            type: "array",
            items: { type: "string" },
          },
          rejected: {
            type: "array",
            items: { type: "string" },
          },
          conflicts: {
            type: "array",
            items: { type: "string" },
          },
          results: {
            type: "object",
            additionalProperties: {
              $ref: "#/components/schemas/TouringSyncUpdateRecordResult",
            },
          },
        },
        additionalProperties: true,
      },
      TouringSyncUpdateSuccessResponse: {
        type: "object",
        description:
          "Raw success body returned by POST /touring/v1/sync-request/update. Unlike login and account/organization endpoints, this is not wrapped in the normal touring success envelope.",
        properties: {
          sync_request_id: { type: "string" },
        },
        additionalProperties: {
          oneOf: [
            { $ref: "#/components/schemas/TouringSyncUpdateEntityResult" },
            jsonValueSchema,
          ],
        },
      },
      TouringSyncUpdateConflictResponse: {
        type: "object",
        description:
          "Observed via Android error handling for HTTP 409 responses. The top-level data object is keyed by entity name and includes conflicts plus per-record results.",
        properties: {
          data: {
            type: "object",
            additionalProperties: {
              oneOf: [
                { $ref: "#/components/schemas/TouringSyncUpdateEntityResult" },
                jsonValueSchema,
              ],
            },
          },
        },
        additionalProperties: true,
      },
      SyncRequestUpdateRequest: {
        type: "object",
        required: ["organization_id", "updates"],
        properties: {
          organization_id: { type: "string" },
          updates: { $ref: "#/components/schemas/TouringSyncUpdateRecords" },
        },
      },
      PrivacyRequestBody: {
        type: "object",
        required: ["request_type"],
        properties: {
          request_type: { type: "string" },
        },
      },
      TouringAttachmentDownloadData: {
        type: "object",
        properties: {
          url: { type: "string" },
        },
        additionalProperties: true,
      },
      TouringApiError: {
        type: "object",
        properties: {
          code: { type: "number" },
          type: { type: "string" },
          message: { type: "string" },
          translationKey: { type: "string" },
        },
        additionalProperties: true,
      },
    },
  },
  paths: {
    "/portal/api/v1/desktop/login": {
      post: {
        operationId: "desktopLogin",
        summary: "Log in to the legacy Mac desktop sync API",
        description:
          "Verified live on March 19, 2026. Returns an account array; the first account includes a bcrypt password hash that the desktop app reuses as the token field in later sync requests.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/DesktopLoginRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Successful desktop login",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/DesktopEnvelopeBase",
                  {
                    type: "array",
                    items: { $ref: "#/components/schemas/DesktopAccount" },
                  },
                ),
              },
            },
          },
          "401": {
            description: "Authentication failed",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
        },
      },
    },
    "/portal/api/v1/desktop/updatedtables": {
      post: {
        operationId: "desktopGetUpdatedTables",
        summary: "Get the list of desktop tables with pending updates",
        description:
          "Verified live on March 19, 2026. The Mac app calls this at the start of each desktop sync cycle.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/DesktopUpdatedTablesRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Table list response",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/DesktopEnvelopeBase",
                  {
                    type: "array",
                    items: { type: "string" },
                  },
                ),
              },
            },
          },
          "401": {
            description: "Unauthorized desktop session",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
          "412": {
            description: "User removed from organization",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
        },
      },
    },
    "/portal/api/v1/desktop/retrieve": {
      post: {
        operationId: "desktopRetrieve",
        summary: "Retrieve a batch of rows for one desktop voType",
        description:
          "Verified live on March 19, 2026. The app pages through each table using lastPrimaryKey and lastSyncTime and checks isTableRetrieved to know when the current table is finished.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/DesktopRetrieveRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Row batch response",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/DesktopEnvelopeBase",
                  {
                    type: "array",
                    items: jsonObjectSchema,
                  },
                  {
                    isTableRetrieved: { type: "boolean" },
                  },
                ),
              },
            },
          },
          "401": {
            description: "Unauthorized desktop session",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
          "412": {
            description: "User removed from organization",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
        },
      },
    },
    "/portal/api/v1/desktop/retrievetree": {
      post: {
        operationId: "desktopRetrieveTree",
        summary: "Retrieve a record and its missing parent tree from the desktop API",
        description:
          "Verified live on March 19, 2026. The Mac app uses this to resolve foreign-key misses during local persistence retries.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/DesktopRetrieveTreeRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Tree retrieval response",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/DesktopEnvelopeBase",
                  {
                    type: "array",
                    items: { $ref: "#/components/schemas/DesktopRetrieveTreeNode" },
                  },
                ),
              },
            },
          },
          "401": {
            description: "Unauthorized desktop session",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
        },
      },
    },
    "/portal/api/v1/desktop/update": {
      post: {
        operationId: "desktopUpdate",
        summary: "Push client-side mutations to the desktop API",
        description:
          "Live-verified on March 20, 2026 against the Alberta Cross 2025 organization. The desktop app does not send Redux-style patch actions here; it sends a data array of full dirty VO rows. Live-confirmed writes now include TourVO insert, TourVO update, DayVO insert, and ScheduleItemVO insert.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/DesktopUpdateRequest" },
            },
          },
        },
        responses: {
          "200": {
            description:
              "Update response. Observed translation keys include successfulSyncInsert and successfulSyncUpdate, with the persisted rows echoed back in data.",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/DesktopEnvelopeBase",
                  {
                    type: "array",
                    items: jsonObjectSchema,
                  },
                  {
                    errorIndex: {
                      oneOf: [{ type: "number" }, { type: "null" }],
                    },
                    forcedUpgrade: { type: "boolean" },
                  },
                ),
              },
            },
          },
          "401": {
            description: "Unauthorized desktop session",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
          "412": {
            description: "User removed from organization",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/DesktopApiError" },
              },
            },
          },
        },
      },
    },

    "/touring/v1/login": {
      post: {
        operationId: "touringLogin",
        summary: "Log in and obtain a touring bearer token",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/TouringLoginRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Successful login",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringLoginResponse" },
              },
            },
          },
          "401": {
            description: "Authentication failed",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
        },
      },
    },
    "/touring/v1/account/organizations": {
      get: {
        operationId: "touringGetOrganizations",
        summary: "List organizations available to the authenticated touring account",
        description:
          "Verified live on March 20, 2026. Returns a normal success envelope whose data payload is the org list visible to the bearer token.",
        security: [{ BearerAuth: [] }],
        responses: {
          "200": {
            description: "Organization list envelope",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/TouringEnvelopeBase",
                  {
                    type: "array",
                    items: { $ref: "#/components/schemas/TouringOrganization" },
                  },
                ),
              },
            },
          },
        },
      },
    },
    "/touring/v1/sync-request/retrieve": {
      post: {
        operationId: "touringSyncRequestRetrieve",
        summary: "Retrieve updates for a touring sync request",
        description:
          "Verified live on March 20, 2026. This endpoint has two modes: an initial org-scoped bootstrap request and a continuation request using sync_request_id. Unlike the normal touring endpoints, the response body is a raw sync payload with top-level sync_request and updates keys.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/TouringSyncRetrieveRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Sync retrieve response",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringSyncResponse" },
              },
            },
          },
          "400": {
            description: "Bad request",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
          "404": {
            description: "Unknown sync request id",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
        },
      },
    },
    "/touring/v1/sync-request/status": {
      post: {
        operationId: "touringSyncRequestStatus",
        summary: "Get touring sync request status",
        description:
          "Verified live on March 20, 2026. Returns the server-side progress state for a sync_request_id. The response body uses the same raw sync_request shape as retrieve, not the normal touring success envelope.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SyncRequestIdRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Sync status response",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringSyncResponse" },
              },
            },
          },
          "400": {
            description: "Bad request",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
          "404": {
            description: "Unknown sync request id",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
        },
      },
    },
    "/touring/v1/sync-request/update": {
      post: {
        operationId: "touringSyncRequestUpdate",
        summary: "Submit touring sync updates for an organization",
        description:
          "Verified in shipped Android code. The mobile app sends organization_id plus an entity-keyed updates object whose records have already been transformed into server field names. Success responses are raw per-entity result objects keyed by table name with sync_request_id at the top level, not the normal touring success envelope.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SyncRequestUpdateRequest" },
            },
          },
        },
        responses: {
          "200": {
            description: "Raw sync update success response",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringSyncUpdateSuccessResponse" },
              },
            },
          },
          "403": {
            description: "Forbidden",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
          "404": {
            description: "Not found",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
          "409": {
            description: "Sync conflict response",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringSyncUpdateConflictResponse" },
              },
            },
          },
          "500": {
            description:
              "Generic server-side failure. Live-verified on March 20, 2026 for an empty updates object.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/TouringApiError" },
              },
            },
          },
        },
      },
    },
    "/touring/v1/privacy-request": {
      post: {
        operationId: "touringPrivacyRequest",
        summary: "Create a privacy request",
        description:
          "Verified in shipped Android code. Uses a normal touring success envelope.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PrivacyRequestBody" },
            },
          },
        },
        responses: {
          "200": {
            description: "Privacy request response",
            content: {
              "application/json": {
                schema: envelopeSchema("#/components/schemas/TouringEnvelopeBase", jsonObjectSchema),
              },
            },
          },
        },
      },
    },
    "/touring/v1/attachments/{attachmentId}/download-url": {
      get: {
        operationId: "touringGetAttachmentDownloadUrl",
        summary: "Get a temporary download URL for an attachment",
        description:
          "Verified in shipped Android code. The app expects a normal touring success envelope whose data object includes a temporary URL.",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: "attachmentId",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "Attachment download URL response",
            content: {
              "application/json": {
                schema: envelopeSchema(
                  "#/components/schemas/TouringEnvelopeBase",
                  { $ref: "#/components/schemas/TouringAttachmentDownloadData" },
                ),
              },
            },
          },
        },
      },
    },
  },
};

writeFileSync(resolve("openapi.json"), `${JSON.stringify(openapi, null, 2)}\n`);

const desktopOnlyOpenApi = {
  ...openapi,
  info: {
    title: "Eventric Master Tour Desktop Private API",
    version: openapi.info.version,
    description:
      "Desktop-focused OpenAPI for the private Mac/Electron Master Tour API at /portal/api/v1/desktop. Coverage is based on Mac app source maps plus live verification against the Alberta Cross 2025 organization on March 20, 2026, including successful TourVO insert/update, DayVO inserts, and ScheduleItemVO inserts.",
  },
  servers: [{ url: "https://my.eventric.com" }],
  paths: Object.fromEntries(
    Object.entries(openapi.paths).filter(([path]) => path.startsWith("/portal/api/v1/desktop/")),
  ),
};

writeFileSync(resolve("openapi.desktop.json"), `${JSON.stringify(desktopOnlyOpenApi, null, 2)}\n`);
