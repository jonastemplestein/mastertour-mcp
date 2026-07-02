# Master Tour Findings

Last updated: 2026-03-20

## Confirmed API split

- There are at least two distinct private API surfaces in play:
  - Desktop/Mac sync API: `https://my.eventric.com/portal/api/v1/desktop`
  - Touring/mobile API: `https://touring-api.eventric.com/touring/v1`
- The older public API at `/portal/api/v5` is not the main surface used by the current native apps.

## Credential behavior seen live

- The mobile/crew credentials currently being tested are accepted by the touring/mobile API.
- The same credentials are rejected by the desktop API with a `401` and a message equivalent to "mobile access only".
- This means parity work for this account should focus on the touring/mobile API, not the desktop sync API.

## Touring auth

- Touring auth is bearer-token based.
- Login is `POST /touring/v1/login`.
- The login response includes:
  - `token`
  - `account`
  - `subscription`
- Requests after login send:
  - `Authorization: Bearer <token>`
  - `X-Client-Version`
  - app-specific `User-Agent`

## Touring account/org access confirmed live

- `GET /touring/v1/account/organizations` works for the tested crew/mobile account.
- The account currently returns 5 organizations.
- Confirmed organization names from live data:
  - `Gerry Cinnamon`
  - `Alberta Cross 2025`
  - `marc macnab-jack`
  - `James Arthur`
  - `Bombay Bicycle Club`

## Touring sync model

- The touring app does not appear to fetch "tours", "days", "travel", etc. from simple top-level REST list endpoints.
- Instead it uses sync-style endpoints:
  - `POST /sync-request/retrieve`
  - `POST /sync-request/status`
  - `POST /sync-request/update`
- Two distinct retrieve forms are confirmed:
  - initial retrieve with a request body containing `scope`, `payload_object_limit`, and `last_sync_metadata`
  - follow-up retrieve with `{ sync_request_id }`

## Initial retrieve shape

- An initial retrieve request that worked live used this general shape:

```json
{
  "scope": {
    "organization_id": "<org id>",
    "map_pin": {
      "regions": []
    }
  },
  "payload_object_limit": 5000,
  "last_sync_metadata": {}
}
```

- The response is not wrapped in a normal `{ success, data }` envelope in the way the current TS types assume.
- The actual top-level response shape observed live is:

```json
{
  "sync_request": { "...": "..." },
  "updates": { "...": "..." },
  "_account": { "...": "..." }
}
```

## Pagination / sync continuation

- Initial retrieve creates or advances a server-side sync request and returns a `sync_request.id`.
- Pagination is tracked in `sync_request.metadata.paging`.
- Example observed after the first retrieve:

```json
{
  "current_page": 2,
  "last_completed_page": 1
}
```

- The correct continuation flow is:
  1. call initial `sync-request/retrieve` with the org-scoped request body
  2. read `sync_request.id`
  3. poll `sync-request/status` with that id
  4. call `sync-request/retrieve` again with `{ "sync_request_id": "<id>" }`
  5. repeat until `status.metadata.aggregate_summary.completed === true`

- Important: a single retrieve page is not enough for large orgs.
- Example confirmed live for `Bombay Bicycle Club`:
  - aggregate summary after first page: `1000` updates returned, `4343` remaining, `5343` total
  - several entity types were only partially returned on page 1

## Entity bucket shape

- Touring sync entity buckets are not in desktop-style `results/persisted/rejected` form.
- The mobile sync responses observed live use:

```json
{
  "updated": [ ... ],
  "deleted": [ ... ]
}
```

- Example: `result.updates.tour.updated`
- As of 2026-03-20, the repo's generated `openapi.json` and touring TS types have been corrected to model this raw sync response shape instead of a normal `{ success, data }` touring envelope.
- A consolidated build-oriented guide now exists in `MASTERTOUR_API.md`.

## Update request shape

- `POST /sync-request/update` uses a different wire shape from retrieve/status.
- The request body is:

```json
{
  "organization_id": "<org id>",
  "updates": {
    "<entity_name>": [
      {
        "...": "server field names"
      }
    ]
  }
}
```

- `updates` is an object keyed by touring entity name.
- Each value is an array of transformed record objects.
- The app builds that object with `formatLocalChangesForSync(...)`.
- Each record is passed through `transformLocalToServerData(...)`.
- That transform:
  - strips underscore-prefixed local fields
  - drops `last_received_time` / `lastReceivedTime`
  - skips some fields like `distance_km`
  - rewrites local field names to server-prefixed names such as `d_*`, `gl_*`, `at_*`
- Special case:
  - before the request is sent, `handleBlankXmlFields(...)` rewrites blank `day_task[*].dtk_assign_to_xml` values to `{}`.
- Another special case:
  - attachments are not always sent in the same bulk request as other entities; the app may sync them one-by-one first.
- Live probe on 2026-03-20:
  - `POST /sync-request/update` with `{ "updates": {} }` against a real org returned HTTP `500`
  - body shape was `{ code, type, message, debug }`
  - `type` was `server_side_issue`
  - so the endpoint does not behave like a harmless no-op when given an empty update set

## Update success shape

- The wire success body for `sync-request/update` is not a normal touring success envelope.
- The app expects a raw object shaped like:

```json
{
  "sync_request_id": "<sync id>",
  "<entity_name>": {
    "persisted": ["record-id"],
    "rejected": [],
    "results": {
      "record-id": {
        "data": {
          "client": {},
          "server": {}
        }
      }
    }
  }
}
```

- Per-entity blocks may contain:
  - `persisted`
  - `rejected`
  - `results`
  - sometimes `conflicts`
- `results[recordId].data.server` is the server-authoritative record the app writes back into local state.
- If a rejected record has a `403` error and empty `data.server`, the app may treat that as a local deletion.
- Guest-list specific rejected cases handled explicitly in app code:
  - `guest_list_locked`
  - `guest_list_cutoff_time_passed`
  - `guest_list_allotment_met`

## Update conflict shape

- HTTP `409` is treated as a conflict response, not a generic error.
- The wire body is expected to contain top-level `data`.
- Inside `data`, each entity block can contain:
  - `conflicts`
  - `results`
- Each `results[recordId]` entry may include:
  - `data`
  - `conflicts`
  - `conflicts_resolved_sync_id`
- The app turns those into UI conflict objects with:
  - `tableName`
  - `recordId`
  - `data`
  - `conflicts`
  - `conflictsResolvedSyncId`

## Entity coverage observed so far

### Gerry Cinnamon

- Moderate org-level metadata and directory content.
- First successful retrieve summary showed updates in:
  - `organization`
  - `keychain`
  - `contact`
  - `organization_group`
  - `organization_group_assign`
  - `attachment`
  - `company`
  - `artist`
  - `artist_schedule`
  - `tour`
  - `venue`
  - `venue_company_assign`
  - `venue_contact_assign`
  - `hotel`
  - `hotel_personnel_assign`
- No `day`, `travel`, `guest_list`, or `schedule_item` updates were reported in that org's initial summary.

### Alberta Cross 2025

- Live summary showed nonzero data for:
  - `organization`
  - `keychain`
  - `contact`
  - `attachment`
  - `artist`
  - `tour`
  - `day`
  - `venue`
  - `day_event`
  - `schedule_item`
- No travel or guest list data seen yet.

### marc macnab-jack

- Minimal personal org.
- Live summary showed:
  - `organization`
  - `keychain`
  - `contact`
  - `attachment`
  - `artist`
- No tours/days/travel observed yet.

### James Arthur

- Large org with substantial live sync surface.
- First summary showed nonzero counts for:
  - `contact`
  - `organization_group`
  - `organization_group_assign`
  - `attachment`
  - `visibility`
  - `company`
  - `company_contact_assign`
  - `artist`
  - `artist_schedule`
  - `artist_song`
  - `artist_song_tech_note`
  - `tour`
  - `tour_personnel_assign`
  - `day`
  - `venue`
  - `venue_contact_assign`
  - `day_event`
  - `schedule_item`
  - `artist_setlist`
  - `travel`
  - `hotel`
  - `hotel_contact_assign`
  - `day_hotel_assign`
  - `travel_leg`
  - `travel_leg_api_link`
- Full pagination now confirmed for this org as well.
- A full initial sync for the currently tested account/org took 7 retrieve pages.
- Aggregated record totals observed during a full pass:
  - `tour`: 2
  - `day`: 237
  - `travel`: 114
  - `day_event`: 60
  - `schedule_item`: 797
  - `hotel`: 542
  - `day_hotel_assign`: 73
  - `travel_leg`: 77
- Most recent finished tour currently identified in live data:
  - leg name: `Nov, Dec, Jan, Feb - EU & UK Tour 2025/2026`
  - date range: `2025-08-22` through `2026-02-25`
  - `131` day rows linked to the tour
- Newer James tour also present but not yet finished relative to current date:
  - leg name: `Summer 2026`
  - date range: `2026-05-18` through `2026-08-31`
- Important structural note:
  - for the recent finished James tour, a lot of operational detail is stored directly in `day` note fields (`d_general_notes`, `d_travel_notes`, `d_hotel_notes`)
  - the sampled pass for that tour did not surface separate `schedule_item` or `travel` rows when filtered by the tour's day ids in the quick extraction script, so some relationships still need tightening before assuming join rules
- Concrete content seen in James day notes includes:
  - parking instructions
  - SPL limits
  - PPE requirements
  - dressing room / shower availability
  - runner contacts
  - vehicle / transfer plans
  - hotel booking notes
  - airport / FBO details
  - ad hoc staffing notes
- This means "difficulties" are likely inferable from dense day-note operational complexity, but not yet from a dedicated incident/error model.
- Travel analyzer extraction now works against the desktop API for the `Summer 2026` tour.
- Live export on March 20, 2026 produced:
  - 123 total `Day` rows on the tour
  - 16 mapped show/location stops with usable coordinates
  - 15 consecutive routable drive legs
  - 15/15 OSRM route resolutions
  - total derived drive distance: `15,997 km`
  - total derived drive time: `189h 40m`
- Generated artifacts:
  - `artifacts/james-arthur-2026-route.json`
  - `artifacts/james-arthur-2026-route.enriched.json`
  - `artifacts/james-arthur-2026-travel-analyzer.html`
- The analyzer uses real Master Tour coordinates plus routable driving geometry, and links every leg out to Google Maps for live inspection.
- Route optimization now also works on top of the same 16-stop set:
  - chronological driving time: `189h 40m`
  - optimized with fixed Warsaw start and Southsea finish: `115h 6m`
  - optimized with free start/finish: `100h 16m`
  - fixed-end savings versus actual order: `74h 34m` and `6116 km`
  - free-route savings versus actual order: `89h 24m` and `7092 km`
- Optimizer artifacts:
  - `artifacts/james-arthur-2026-route-optimized.json`
  - `artifacts/james-arthur-2026-route-optimizer.html`

### Bombay Bicycle Club

- Large org with the richest currently examined touring data.
- First summary showed nonzero counts for:
  - `contact`
  - `organization_group`
  - `organization_group_assign`
  - `attachment`
  - `visibility`
  - `company`
  - `artist`
  - `artist_schedule`
  - `artist_song`
  - `tour`
  - `tour_personnel_assign`
  - `day`
  - `venue`
  - `venue_contact_assign`
  - `day_event`
  - `schedule_item`
  - `guest_list`
  - `artist_setlist`
  - `travel`
  - `hotel`
  - `hotel_contact_assign`
  - `day_hotel_assign`
  - `travel_leg`
  - `travel_leg_api_link`
- This org is the best candidate for extracting concrete examples for app rebuild and OpenAPI work.
- Full pagination confirmed for this org.
- A full initial sync for the currently tested account/org took 6 retrieve pages.
- Aggregated record totals observed during a full pass:
  - `tour`: 6
  - `day`: 704
  - `travel`: 289
  - `day_event`: 168
  - `schedule_item`: 1602
  - `hotel`: 132
  - `day_hotel_assign`: 155
  - `travel_leg`: 116
- Tours and date ranges confirmed from aggregated `tour` + `day` data:
  - `Lido Festival`: `2026-06-05` through `2026-06-16`
  - `AUGUST 2025`: `2025-08-20` through `2025-08-26`
  - `Tomavistas`: `2025-05-26` through `2025-06-03`
  - `2024`: `2024-01-01` through `2024-12-31`
  - `2023`: `2023-06-01` through `2023-11-29`
  - `Summer 2022`: `2022-05-25` through `2022-10-01`
- For the latest finished Bombay runs sampled so far:
  - `AUGUST 2025`: 7 days, 3 events, 4 day-hotel-assign rows, 3 days with general notes, 4 days with travel notes
  - `Tomavistas`: 9 days, 1 event, 2 day-hotel-assign rows, 2 days with general notes, 2 days with travel notes
- In the partial targeted extraction so far, these recent Bombay runs did not surface separate `travel` or `schedule_item` rows after filtering by day ids, even though the org-wide sync clearly contains those entity types. That likely means relationship keys need more reverse engineering, not that those entities do not exist.
- Concrete examples from Bombay day notes include:
  - flight references
  - lobby / vehicle calls
  - parking plans
  - artist/family transfer plans
  - hotel prebooking notes

## Record field examples confirmed live

### Account record example fields

- `a_id`
- `a_username`
- `a_first_name`
- `a_last_name`
- `a_company`
- `a_job_title`
- `a_phone`
- external ids such as `a_ext_*`
- created/modified/sync timestamps

### Touring org record example fields

- `o_id`
- `o_name`
- `o_organization_type_id`
- `o_created_date`
- `o_modified_date`
- `o_sync_id`
- `o_sync_date`
- `o_is_deleted`

### Touring tour record example fields

- `t_id`
- `t_artist_id`
- `t_organization_id`
- `t_is_active`
- `t_is_archived`
- `t_tour_name`
- `t_leg_name`
- `t_notes`
- `t_graphics_xml`
- `t_passes_data`
- timestamps and sync metadata

### Touring day record example fields

- `d_id`
- `d_tour_id`
- `d_day_date`
- `d_day_type`
- `d_general_notes`
- `d_travel_notes`
- `d_hotel_notes`
- `d_city`
- `d_state`
- `d_country`
- `d_time_zone`
- timestamps and sync metadata

## Current limitations / uncertainties

- For large orgs, one retrieve page does not contain enough data to explain tour issues confidently.
- I should not claim the "biggest difficulties" on a finished tour until I finish paginating the relevant org and inspect day/travel/schedule/event records directly.
- I have not yet sent a live non-empty `sync-request/update` body against this account, so field-level mutation semantics remain partly inferred from shipped code rather than confirmed from production responses.

## Immediate next steps

- Add a helper that performs full paginated org sync retrieval.
- Dump sampled records for:
  - `tour`
  - `day`
  - `travel`
  - `day_event`
  - `schedule_item`
  - `guest_list`
- Update `openapi.json` to reflect:
  - the raw `sync-request/update` success shape
  - `409` conflict payloads
  - entity-keyed outbound update bodies

## March 20, 2026 desktop proof in Alberta Cross 2025

- The private desktop API is the right API for the Alex account.
- Desktop org discovery works with `retrieveAll({ voType: "Organization", selectedOrganizationId: 0 })`.
- Alberta Cross 2025 org id is `58191350e112dfe461d49ba2e9d87873ca76a39c`.
- The desktop API returned 39 updated tables for Alberta Cross 2025.
- `POST /portal/api/v1/desktop/update` is now live-confirmed, not just source-map inferred.

### Live-confirmed desktop write semantics

- `/desktop/update` takes `data: [...]` full VO rows.
- It does not take internal `{ payload, where }` Redux action objects on the wire.
- Live-confirmed write types:
  - `TourVO` insert
  - `TourVO` update
  - `DayVO` insert
  - `ScheduleItemVO` insert
- Successful responses included:
  - `message: "Sync Insert OK"`
  - `translationKey: "successfulSyncInsert"`
  - `message: "Sync Update OK"`
  - `translationKey: "successfulSyncUpdate"`

### Alberta sandbox records created

- Created and updated tour:
  - `legName: "Alberta Cross 2025 UK Tour"`
  - `id: e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe`
- Created 5 days for that tour:
  - Bristol on `2025-12-01`
  - Manchester on `2025-12-03`
  - Glasgow on `2025-12-05`
  - Leeds on `2025-12-07`
  - London on `2025-12-09`
- Created 5 matching `ScheduleItemVO` rows:
  - `Show - Bristol`
  - `Show - Manchester`
  - `Show - Glasgow`
  - `Show - Leeds`
  - `Show - London`

### New practical baseline

- The desktop API now has enough live evidence to support a standalone app or MCP server.
- The separate desktop spec should be treated as the primary implementation target for this account.
- `DayEventVO` and `TravelVO` remain strong source-map inferences, but they are no longer blockers for proving desktop write capability.
