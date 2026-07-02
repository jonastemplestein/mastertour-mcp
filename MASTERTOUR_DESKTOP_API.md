# Master Tour Desktop API

This file documents the private desktop API used by the installed Mac app at `/portal/api/v1/desktop`. It is scoped to what was live-verified on March 20, 2026 with the Alberta Cross 2025 organization only.

The important conclusion is that, for the Alex account, the desktop API is the right API. It exposes the richer org-scoped sync data and accepts live writes. The touring bearer-token API authenticated, but it did not return useful Alberta sync data for this account.

## What this proves

These desktop calls were live-verified:

- `POST /portal/api/v1/desktop/login`
- `POST /portal/api/v1/desktop/updatedtables`
- `POST /portal/api/v1/desktop/retrieve`
- `POST /portal/api/v1/desktop/update`

Inside Alberta Cross 2025, the desktop API successfully:

- inserted a `TourVO`
- updated that same `TourVO`
- inserted 5 `DayVO` rows
- inserted 5 `ScheduleItemVO` rows

The exact Alberta proof summary is in [artifacts/alberta-desktop-validation.json](/Users/jonastemplestein/src/tries/2026-03-19-mastertour-mcp/artifacts/alberta-desktop-validation.json).

## Auth flow

The desktop API does not use bearer auth. It uses a session envelope on every request after login.

1. Call `POST /portal/api/v1/desktop/login` with:

```json
{
  "un": "user@example.com",
  "pw": "password"
}
```

2. Read the first object in `data`.

3. Use:

- `account.id` as `accountId`
- `account.password` as `token`

That `password` field is not the plaintext password. It is the reusable desktop session token returned by the server.

4. Send this base object on later desktop requests:

```json
{
  "accountId": "...",
  "clientVersion": "3.9.2",
  "selectedOrganizationId": "...",
  "token": "...",
  "tzOffset": 0
}
```

## Discovering organizations

You can discover organizations through the desktop API itself. This is enough to build a standalone desktop-style client.

Call `retrieve` repeatedly for `voType: "Organization"` with `selectedOrganizationId: 0`.

The repo validation script does exactly that and, for this account, returns:

- Gerry Cinnamon
- P&L Get Hitched
- Alberta Cross 2025
- MASEGO TOURING
- James Arthur

For Alberta Cross 2025, the live org id is:

```text
58191350e112dfe461d49ba2e9d87873ca76a39c
```

## Endpoints

### `POST /portal/api/v1/desktop/login`

Logs in and returns an account array. The first row includes the desktop session token in `password`.

### `POST /portal/api/v1/desktop/updatedtables`

Returns the table names the app should sync for the selected org. In Alberta Cross 2025 it returned 39 tables, including:

- `Organization`
- `Contact`
- `Attachment`
- `Artist`
- `Tour`
- `Day`
- `DayEvent`
- `ScheduleItem`
- `Travel`
- `Hotel`
- `Venue`

### `POST /portal/api/v1/desktop/retrieve`

Returns paginated rows for one `voType`. The page controls are:

- `lastPrimaryKey`
- `lastSyncTime`
- `isTableRetrieved`

This is the main read API.

### `POST /portal/api/v1/desktop/retrievetree`

Used by the app for parent-tree recovery. It is real, but it is not the main path for normal reads. It is also picky about `voType` and id combinations.

### `POST /portal/api/v1/desktop/update`

This is the write gateway. The important finding is that it does not take internal Redux patch actions. It takes a `data` array of full dirty VO rows.

## Write semantics

The Mac app has two layers:

- local Redux/SQLite action objects like `insertTour(...)` or `updateDay(...)`
- a later sync step that normalizes those dirty rows and posts them to `/desktop/update`

At the network layer, you should imitate the second layer.

This works:

```json
{
  "accountId": "...",
  "clientVersion": "3.9.2",
  "selectedOrganizationId": "58191350e112dfe461d49ba2e9d87873ca76a39c",
  "token": "...",
  "tzOffset": 0,
  "data": [
    {
      "artistId": "6b86c84f70165e08cf22065e0b969fa5ad64f326",
      "organizationId": "58191350e112dfe461d49ba2e9d87873ca76a39c",
      "isActive": 1,
      "isArchived": 0,
      "tourName": "",
      "legName": "Alberta Cross 2025 UK Tour",
      "notes": "Sandbox tour created by Codex via the private desktop API. Alberta Cross only.",
      "graphicsXml": "",
      "equipmentManifestXml": "",
      "voType": "TourVO",
      "id": "e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe",
      "syncId": 0,
      "modifiedDate": "2026-03-20T13:02:05+00:00",
      "modifiedBy": "b2bcaca92dd15297bed7e598f85bdd4f",
      "syncChecksum": 1,
      "createdDate": "2026-03-20T13:02:05+00:00",
      "createdBy": "b2bcaca92dd15297bed7e598f85bdd4f",
      "isDeleted": 0,
      "isOrganizationVO": false
    }
  ]
}
```

The server accepted this and replied with `Sync Insert OK`.

For updates, the same endpoint accepted the full row again with modified fields and replied with `Sync Update OK`.

## What kinds of data are accessible

For Alberta Cross 2025, the desktop API returned at least:

- 1 `Artist`
- 2 `Tour`
- 16 `Day`
- 17 `ScheduleItem`
- 1 `DayEvent`
- 1 `Venue`
- 3 `Contact`
- 1 `Attachment`

One of those tours is the sandbox tour created during this investigation:

- `Alberta Cross 2025 UK Tour`

Its inserted stops are:

- Bristol, December 1, 2025
- Manchester, December 3, 2025
- Glasgow, December 5, 2025
- Leeds, December 7, 2025
- London, December 9, 2025

Each stop also has a matching schedule item:

- `Show - Bristol`
- `Show - Manchester`
- `Show - Glasgow`
- `Show - Leeds`
- `Show - London`

## Known writable row types

Live-confirmed:

- `TourVO`
- `DayVO`
- `ScheduleItemVO`

Strongly supported by source-map reverse engineering, but not yet live-written in this repo:

- `DayEventVO`
- `TravelVO`

The reason those are considered credible is that the shipped app contains explicit create helpers and default object shapes for them, and all of them flow through the same `/desktop/update` sync layer.

## How to validate this yourself

### Read-only validation

Run:

```bash
npm run validate:desktop
```

That script:

- logs into the desktop API
- discovers organizations through desktop `Organization` rows
- selects Alberta Cross 2025 only
- fetches the updated table list
- fetches tours, days, and schedule items
- confirms the presence of `Alberta Cross 2025 UK Tour`

### Manual validation

1. Log in with `MasterTourDesktopClient.fromCredentials(...)`.
2. Call `retrieveAll({ voType: "Organization", selectedOrganizationId: 0 })`.
3. Find Alberta Cross 2025 and set `selectedOrganizationId`.
4. Call `getUpdatedTables(...)`.
5. Call `retrieveAll({ voType: "Tour" })`, `retrieveAll({ voType: "Day" })`, and `retrieveAll({ voType: "ScheduleItem" })`.
6. Confirm the tour id `e5252a318fc6a3a5a0fe1ef5ce987d70ea12c4fe` exists and has the expected days/items.

## Files to use

- Desktop-only OpenAPI: [openapi.desktop.json](/Users/jonastemplestein/src/tries/2026-03-19-mastertour-mcp/openapi.desktop.json)
- Combined private API OpenAPI: [openapi.json](/Users/jonastemplestein/src/tries/2026-03-19-mastertour-mcp/openapi.json)
- Validation script: [scripts/validate-desktop-api.mjs](/Users/jonastemplestein/src/tries/2026-03-19-mastertour-mcp/scripts/validate-desktop-api.mjs)
- Alberta proof artifact: [artifacts/alberta-desktop-validation.json](/Users/jonastemplestein/src/tries/2026-03-19-mastertour-mcp/artifacts/alberta-desktop-validation.json)

## Current limits

- `retrievetree` is still only partly mapped because it is a recovery helper, not the main read path.
- `DayEventVO` and `TravelVO` are source-map confirmed but not yet live-written here.
- There are likely more VO types behind the same sync pattern, but the desktop OpenAPI currently emphasizes the ones we have live evidence for.
