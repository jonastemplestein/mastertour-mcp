# Master Tour API Guide

Last updated: 2026-03-20

This file is the current build-oriented summary of the Eventric Master Tour APIs as observed from:

- shipped Android app code
- shipped Mac app code and source maps
- the legacy public Eventric API docs
- live verification against production on 2026-03-19 and 2026-03-20

The goal is not to describe Eventric's marketing surface. The goal is to describe the actual interfaces needed to build another client or an MCP server.

## Bottom line

There are three API surfaces:

1. Touring/mobile private API
   - Base URL: `https://touring-api.eventric.com/touring/v1`
   - Auth: bearer token from `POST /login`
   - Used by: Android app, and newer helper code inside the Mac app
   - This is the best surface for a new mobile client
2. Desktop/Mac legacy private sync API
   - Base URL: `https://my.eventric.com/portal/api/v1/desktop`
   - Auth: desktop login returns an account object whose `password` field is reused by the app as the session token in later requests
   - Used by: main Mac desktop sync stack
   - This is still important for parity with the current desktop app
3. Public legacy REST API
   - Base URL: `https://my.eventric.com/portal/api/v5`
   - Auth: OAuth1 signing plus `getkeys`
   - Used by: old documented public API
   - Not the main API used by the current native apps

## Recommended target for a new app

For a new mobile app or MCP server, target the touring/mobile API first.

Reasons:

- it is the live bearer-token API used by the Android app
- it exposes real organization-scoped touring data through sync
- it works with mobile-only accounts that are rejected by the desktop API
- it avoids the desktop-specific session model and older sync conventions

The desktop API still matters for parity, but it is not the cleanest first integration target.

## Auth and session flow

## Touring/mobile auth

Username/password login:

```http
POST https://touring-api.eventric.com/touring/v1/login
Content-Type: application/json
User-Agent: Master Tour/3.9.2
X-Client-Version: 3.9.2

{
  "username": "user@example.com",
  "password": "secret",
  "include_account": true
}
```

Successful response shape:

```json
{
  "token": "opaque bearer token",
  "account": {
    "a_id": "123",
    "a_username": "user@example.com"
  },
  "subscription": {
    "paid": true
  }
}
```

What the app does with that response:

- stores `token` as `authToken`
- sends `Authorization: Bearer <token>` on later requests
- sends `X-Client-Version`
- sends an app-specific `User-Agent`

Next call after login:

```http
GET /account/organizations
Authorization: Bearer <token>
```

That returns the organizations visible to the account.

## Desktop/Mac auth

Desktop login:

```http
POST https://my.eventric.com/portal/api/v1/desktop/login
Content-Type: application/json

{
  "un": "user@example.com",
  "pw": "secret"
}
```

Successful response shape:

```json
{
  "success": true,
  "message": "Login successful",
  "data": [
    {
      "id": "account-id",
      "username": "user@example.com",
      "password": "desktop-session-token"
    }
  ]
}
```

Important:

- the desktop app reuses the returned `password` field as the later `token`
- later desktop calls send `accountId`, `token`, `selectedOrganizationId`, `clientVersion`, and `tzOffset`
- some accounts are explicitly rejected here as mobile-only

## Touring sync protocol

This is the most important reverse-engineered behavior.

The touring app does not fetch tours, days, hotels, travel, and so on from simple list endpoints. It performs a sync protocol over three endpoints:

- `POST /sync-request/retrieve`
- `POST /sync-request/status`
- `POST /sync-request/update`

## Initial retrieve

Initial retrieve body:

```json
{
  "scope": {
    "organization_id": "org-id",
    "map_pin": {
      "regions": []
    }
  },
  "payload_object_limit": 5000,
  "last_sync_metadata": {}
}
```

Important:

- this is not the same request body as continuation mode
- the response is not a normal `{ success, data }` touring envelope

Observed response shape:

```json
{
  "sync_request": {
    "id": "sync-request-id",
    "metadata": {
      "paging": {
        "current_page": 2,
        "last_completed_page": 1
      },
      "aggregate_summary": {
        "completed": false,
        "updates_returned": 1000,
        "updates_remaining": 4343,
        "updates_total": 5343
      }
    }
  },
  "updates": {
    "tour": {
      "updated": [],
      "deleted": []
    }
  },
  "_account": {
    "...": "..."
  }
}
```

## Continuation retrieve

Continuation body:

```json
{
  "sync_request_id": "sync-request-id"
}
```

This returns the next page of the same raw sync response structure.

## Status polling

Status body:

```json
{
  "sync_request_id": "sync-request-id"
}
```

The app polls status and inspects `sync_request.metadata.aggregate_summary.completed`.

## Correct pagination flow

1. Log in and get bearer token.
2. Call `GET /account/organizations`.
3. Start a retrieve with the org-scoped body.
4. Read `sync_request.id`.
5. Poll `POST /sync-request/status` with that id.
6. Call `POST /sync-request/retrieve` with `{ "sync_request_id": "<id>" }`.
7. Repeat until `aggregate_summary.completed === true`.

## Sync entity buckets

The mobile sync data model is entity-bucket based.

Observed shape:

```json
{
  "updates": {
    "day": {
      "updated": [
        {
          "id": "..."
        }
      ],
      "deleted": []
    }
  }
}
```

This is different from the desktop API and different from the public REST API.

## Update / mutation flow

`POST /sync-request/update` is the touring mutation gateway.

Observed request body:

```json
{
  "organization_id": "org-id",
  "updates": {
    "day": [
      {
        "d_id": "local-or-server-id",
        "d_city": "London"
      }
    ],
    "guest_list": [
      {
        "gl_id": "..."
      }
    ]
  }
}
```

What the app does before sending:

- local dirty records are grouped by entity name
- each record is passed through `transformLocalToServerData(...)`
- internal fields such as `_local` keys are stripped
- local field names are rewritten to server-prefixed names like `d_*`, `gl_*`, `at_*`
- one special cleanup runs before the request:
  - if `updates.day_task[*].dtk_assign_to_xml` is missing or `""`, the app sends `{}` instead
- attachments are handled specially:
  - the app may sync `attachment` records one by one before sending the remaining entity buckets

Observed success body shape:

```json
{
  "sync_request_id": "sync-id",
  "day": {
    "persisted": ["123"],
    "rejected": [],
    "results": {
      "123": {
        "data": {
          "client": {
            "d_id": "123"
          },
          "server": {
            "d_id": "123"
          }
        }
      }
    }
  }
}
```

Observed semantics:

- success bodies are raw objects, not normal touring `{ success, data }` envelopes
- each entity key may contain:
  - `persisted`
  - `rejected`
  - `results`
  - sometimes `conflicts`
- `results[recordId].data.server` is the server-authoritative record the app writes back locally
- if a rejected record includes a `403` status and an empty `data.server`, the app may treat it as a local delete
- guest-list specific rejection types handled in the app include:
  - `guest_list_locked`
  - `guest_list_cutoff_time_passed`
  - `guest_list_allotment_met`
- a live probe with `updates: {}` against a real org returned HTTP `500` with a generic `{ code, type, message, debug }` error body, so the server does not treat an empty update set as a safe no-op

Observed conflict body shape for `409`:

```json
{
  "data": {
    "day": {
      "conflicts": ["123"],
      "results": {
        "123": {
          "data": {
            "client": {
              "d_id": "123"
            }
          },
          "conflicts": ["d_city"],
          "conflicts_resolved_sync_id": "prior-sync-id"
        }
      }
    }
  }
}
```

The app extracts UI conflict objects with:

- `tableName`
- `recordId`
- `data`
- `conflicts`
- `conflictsResolvedSyncId`

## Endpoint inventory

## Touring/mobile private API

Verified or strongly confirmed endpoints:

- `POST /login`
  - live-verified
  - returns bearer token, optional account object, and subscription object
- `GET /account/organizations`
  - live-verified
  - returns normal touring success envelope with org list in `data`
- `POST /sync-request/retrieve`
  - live-verified
  - initial mode starts a sync request with org scope
  - continuation mode fetches later pages with `sync_request_id`
  - returns raw sync payload, not normal envelope
- `POST /sync-request/status`
  - live-verified
  - returns raw sync request progress
- `POST /sync-request/update`
  - confirmed in shipped app code
  - request body contains `organization_id` and entity-keyed `updates`
  - records are pre-transformed into server field names before transmission
  - intended for create/update/delete mutations
  - success returns a raw per-entity result object, not a touring envelope
  - `409` returns conflict data under top-level `data`
- `POST /privacy-request`
  - confirmed in shipped app code
  - standard touring success envelope
- `GET /attachments/{attachmentId}/download-url`
  - confirmed in shipped app code
  - standard touring success envelope with a temporary URL in `data.url`

Headers used by the app:

- `Authorization: Bearer <token>`
- `User-Agent: Master Tour/3.9.2` or app-version equivalent
- `X-Client-Version: 3.9.2` or app-version equivalent

## Desktop/Mac private API

Verified or strongly confirmed endpoints:

- `POST /portal/api/v1/desktop/login`
  - live-verified
- `POST /portal/api/v1/desktop/updatedtables`
  - live-verified
- `POST /portal/api/v1/desktop/retrieve`
  - live-verified
- `POST /portal/api/v1/desktop/retrievetree`
  - live-verified
- `POST /portal/api/v1/desktop/update`
  - strongly confirmed from app code
- `POST /portal/api/v1/desktop/orgcheck`
  - seen in Mac code paths as an org-validation helper
  - not yet exercised live

Authenticated desktop request shape:

```json
{
  "accountId": "account-id",
  "token": "desktop-session-token",
  "selectedOrganizationId": 0,
  "clientVersion": "1.0.0",
  "tzOffset": 0
}
```

The API then adds endpoint-specific fields like `voType`, `lastPrimaryKey`, `lastSyncTime`, `id`, or `data`.

## Public legacy API

Documented endpoints from the public Eventric docs we saved locally:

- `GET /portal/api/v5/getkeys`
- `GET /portal/api/v5/tours`
- `GET /portal/api/v5/tour/{tourId}`
- `GET /portal/api/v5/tour/{tourId}/crew`
- `GET /portal/api/v5/day/{dayId}`
- `GET /portal/api/v5/tour/{tourId}/summary/{date}`
- `PUT /portal/api/v5/day/{dayId}`
- `POST /portal/api/v5/itinerary`
- `PUT /portal/api/v5/itinerary/{itemId}`
- `DELETE /portal/api/v5/itinerary/{itemId}`
- `GET /portal/api/v5/day/{dayId}/events`
- `GET /portal/api/v5/company/{companyId}/contacts`
- `GET /portal/api/v5/day/{dayId}/hotels`
- `GET /portal/api/v5/hotel/{hotelId}/contacts`
- `GET /portal/api/v5/hotel/{hotelId}/roomlist`
- `GET /portal/api/v5/event/{eventId}/guestlist`
- `POST /portal/api/v5/guestlist`
- `PUT /portal/api/v5/guestlist/{guestListId}`
- `GET /portal/api/v5/event/{eventId}/setlist`
- `GET /portal/api/v5/push/history`

This surface is useful for historical context and some integrations, but it is not the main API used by the current apps.

## Real data categories observed through touring sync

Across the organizations currently observed live, the touring sync responses have included these entity buckets:

- `organization`
- `keychain`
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
- `venue_company_assign`
- `venue_contact_assign`
- `day_event`
- `schedule_item`
- `guest_list`
- `artist_setlist`
- `travel`
- `hotel`
- `hotel_contact_assign`
- `hotel_personnel_assign`
- `day_hotel_assign`
- `travel_leg`
- `travel_leg_api_link`

This is enough to build:

- organization picker
- tour list
- day-by-day itinerary views
- contact directory
- venue views
- hotel views
- guest list views
- attachment browsing and download
- likely a meaningful subset of write/update flows through `sync-request/update`, though live non-empty mutation probes are still pending

## Relationship caveat

Not every relationship is obvious from a first pass.

What is already clear:

- a large amount of operational detail is embedded directly in day-level note fields
- some entity joins are not as simple as filtering by `day.id` or `tour.id`
- the presence of `travel`, `schedule_item`, and related entities is confirmed, but some join rules still need tighter reverse-engineering for a perfect client model

Do not assume the first obvious foreign key is the full story.

## Known account-type behavior

- some accounts are mobile-only and cannot use the desktop API
- some accounts can authenticate to touring but have little or no organization data
- real crew accounts can see multiple organizations and large org-scoped sync payloads

This means account scope matters as much as endpoint knowledge.

## What is live-verified vs inferred

Live-verified on production:

- touring `POST /login`
- touring `GET /account/organizations`
- touring `POST /sync-request/retrieve`
- touring `POST /sync-request/status`
- desktop `POST /login`
- desktop `POST /updatedtables`
- desktop `POST /retrieve`
- desktop `POST /retrievetree`

Confirmed from shipped app code but not yet fully exercised end-to-end:

- touring `POST /sync-request/update`
- touring `POST /privacy-request`
- touring `GET /attachments/{id}/download-url`
- desktop `POST /update`
- desktop `POST /orgcheck`

## Minimal implementation recipe for a new mobile client

1. Prompt for username and password.
2. `POST /touring/v1/login`.
3. Store `token`.
4. `GET /touring/v1/account/organizations`.
5. Let the user choose an organization.
6. Start a retrieve with the org-scoped bootstrap body.
7. Continue paginating until `aggregate_summary.completed === true`.
8. Build local stores keyed by entity bucket name plus record `id`.
9. Use attachment download URLs on demand instead of assuming attachment bodies are inline.
10. Treat `sync-request/update` as the mutation gateway.

## Example TypeScript sketch

```ts
const login = await fetch("https://touring-api.eventric.com/touring/v1/login", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "MyClient/0.1.0",
    "X-Client-Version": "0.1.0",
  },
  body: JSON.stringify({
    username,
    password,
    include_account: true,
  }),
}).then((r) => r.json());

const token = login.token;

const orgs = await fetch(
  "https://touring-api.eventric.com/touring/v1/account/organizations",
  {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "MyClient/0.1.0",
      "X-Client-Version": "0.1.0",
    },
  },
).then((r) => r.json());

const firstOrgId = orgs.data[0].id;

let page = await fetch(
  "https://touring-api.eventric.com/touring/v1/sync-request/retrieve",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "MyClient/0.1.0",
      "X-Client-Version": "0.1.0",
    },
    body: JSON.stringify({
      scope: {
        organization_id: firstOrgId,
        map_pin: { regions: [] },
      },
      payload_object_limit: 5000,
      last_sync_metadata: {},
    }),
  },
).then((r) => r.json());

const syncRequestId = page.sync_request.id;
```

## Files in this repo

- `openapi.json`
  - generated OpenAPI draft for the currently understood surface
- `src/touring-client.ts`
  - bearer-token touring client
- `src/desktop-client.ts`
  - desktop sync client
- `findings.md`
  - running notes during reverse-engineering
- `RESEARCH.md`
  - earlier investigation notes

## Current gaps

- field-level create/update semantics are still only partly confirmed from live traffic
- some cross-entity join rules still need more sampling
- desktop `orgcheck` is not yet exercised live
- there may be more niche endpoints hidden behind specific product areas, but the core app sync/auth surface now looks substantially mapped

## Practical recommendation

If the goal is to ship a replacement mobile app:

- use the touring API
- build the client around sync pages rather than REST collections
- cache by entity bucket
- treat the OpenAPI as accurate for auth and endpoint shapes, but still partially loose on polymorphic entity payloads

If the goal is to ship a desktop-compatible sync tool:

- keep the desktop API client around as a separate adapter
- do not assume a touring token can be exchanged for a desktop session
