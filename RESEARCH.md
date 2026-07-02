# Research Notes

Date: 2026-03-19

## Prior Art

- Public API docs: `https://my.eventric.com/portal/apidocs`
  - Includes the documented REST surface and the `version=7` note.
- npm package: `https://www.npmjs.com/package/@eventric/mastertour`
  - Repo: `https://bitbucket.org/eventric/master-tour.git`
  - Finding: package is helper utilities and shared data types, not an authenticated API client.
- Mac app at `/Applications/Master Tour.app`
  - Electron app, version `3.9.2`
  - Source maps ship in the production app bundle, which makes the private desktop sync code directly inspectable.

## Live Verification

- Confirmed docs base path with a live request:
  - `GET https://my.eventric.com/portal/api/v5/getkeys?username=invalid&password=invalid&version=7`
  - Response observed:
    - `{"success":false,"message":"Login Failed","data":"Unknown username/password combination","status":"401 Unauthorized"}`
- Confirmed private Mac desktop login and sync with a real account:
  - `POST https://my.eventric.com/portal/api/v1/desktop/login`
  - `POST https://my.eventric.com/portal/api/v1/desktop/updatedtables`
  - `POST https://my.eventric.com/portal/api/v1/desktop/retrieve`
  - `POST https://my.eventric.com/portal/api/v1/desktop/retrievetree`
- Confirmed private touring login and auth host with a real account:
  - `POST https://touring-api.eventric.com/touring/v1/login`
  - `GET https://touring-api.eventric.com/touring/v1/account/organizations`

## Android App Inspection

- Package obtained: `com.eventric.mastertour`
- Version observed from APKPure page: `7.1.11`
- XAPK SHA256:
  - `b9803da9e6fe033f0dd673c7cfdd4a6efa364e405e2e5b650eb3a8630b81ab94`
- Findings:
  - Expo/React Native app
  - App config present in APK assets
  - Hard-coded private API base URL: `https://touring-api.eventric.com/touring/v1`
  - Login uses bearer auth, not the public OAuth1 docs API
  - The app ships its own internal API layer (`app/libs/api/*`) and sync layer (`app/libs/sync/*`)

## Mac App Inspection

- App bundle: `/Applications/Master Tour.app`
- Extracted app assets:
  - `artifacts/mac-app-extracted`
- Seeded desktop database in the app bundle:
  - `artifacts/mac-app-extracted/.webpack/libs/data/mtd3.db`
- Important seeded values:
  - `api_server = https://my.eventric.com/portal/api/v1/desktop`
  - `calendar_url = https://my.eventric.com/mtdserv`
  - `schema_version = 1205`
- Source maps confirmed desktop sync calls:
  - `/login`
  - `/updatedtables`
  - `/retrieve`
  - `/retrievetree`
  - `/update`
- Source maps also confirmed a newer touring helper:
  - hard-coded dev URL in shipped helper: `https://touring-api.dev.eventric.com/touring/v1/login`
  - conclusion: the Mac app currently ships both the legacy desktop sync stack and a newer touring auth helper

## Scope Judgment

- The public docs are only good prior art for the old OAuth1 API.
- The private native-app APIs are the important target for parity:
  - Mac desktop parity means `portal/api/v1/desktop`
  - Android parity means `touring-api.eventric.com/touring/v1`
- `openapi.json` in this repo therefore now models both private native-app surfaces, with conservative schemas where the apps use generic sync envelopes or the mutation payloads are still too polymorphic to lock down safely.
