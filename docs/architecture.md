# Architecture notes

Deep reference for Interim. The [README](../README.md) covers setup and usage.

## Check-in flow

- **Two-phase check-in:** interim transcripts drive instant keyword highlighting on the
  frontend (no API call). A single Claude call runs on the final transcript after "Done".
- **Audio:** the browser captures 16 kHz linear16 PCM via an AudioWorklet and streams it over
  WebSocket to the backend Deepgram relay. This avoids MediaRecorder/opus chunk-header breakage.
- **Check-in lifecycle:** `/api/checkin` writes `checkin:{id}` with a short TTL. `/:id/followup`
  merges newly found metrics server-side and never overwrites a confirmed value with null.
  `/:id/complete` persists the check-in and zAdds it to `checkins:{patientId}`. Completed
  check-ins are not deleted, so "add an update" can append to one that is already finished.
- **Strict extraction and staged follow-ups:** vague or qualitative answers are recorded as
  `null` and surfaced as ambiguous rather than guessed. Follow-ups escalate (a presence
  question first, then a precise-detail question) so the doctor gets specific data. The
  question wording lives in `shared/followups.ts`, used by both the patient UI and the
  conversation simulator.
- **Configurable tracking:** `GET/PUT /api/patient/:id/parameters` lets the doctor define which
  metrics are tracked, and the patient prompts then ask about them. The condition catalog in
  `shared/ailments.ts` maps each condition to its symptoms.

## Identity and auth

- **Patient:** the patient logs in with name and date of birth (`POST /api/patient/login`).
  The choice persists in `localStorage["interim.patient"]`, and check-ins are sent with that
  `patient.id` so they tie to the doctor's `/doctor/:patientId` view.
- **Doctor:** sign-in is client-side only (`frontend/src/lib/doctorAuth.ts`). There is no
  doctor data model on the backend, and a single demo credential is accepted. This is demo
  grade and not suitable for real patient data.

## Data model (Redis)

| Key | Type | Contents |
|---|---|---|
| `patient:{id}` | hash | name, dob, diagnosis, lastAppointment, nextAppointment |
| `patients:all` | set | all patient ids |
| `patients:by-identity` | hash | normalized `name\|dob` to patient id |
| `checkin:{id}` | hash | one check-in, flattened metrics |
| `checkins:{patientId}` | sorted set | check-in ids scored by timestamp (ms) |
| `summary:{patientId}` | string | cached Interim summary (1 hour TTL) |
| `alert:{patientId}` | string | cached anomaly result |
| `params:{patientId}` | string | tracked parameters assigned by the doctor |

## Anomaly flags

`backend/src/services/anomaly.ts` flags a patient when any of these holds over recent
check-ins: pain of 8 or more, pain rising for three consecutive check-ins, medication
non-adherence in two of the last five, or a symptom reported for the first time.

## Models

- Extraction uses `claude-haiku-4-5` (`EXTRACTION_MODEL`).
- Summary uses `claude-sonnet-4-6` (`SUMMARY_MODEL`).

## Deepgram

Installed `@deepgram/sdk@4.x`: `createClient` then `listen.live()`, with
`LiveTranscriptionEvents` (Transcript is `"Results"`) and `connection.send()` / `finalize()`.
The keyterm parameter is `keyterm` (singular), not `keyterms`.

## Observability and compression

- **Arize:** the Anthropic SDK is auto-instrumented, and extraction and summary calls produce
  traces. `initArize()` runs first in `index.ts`, before the SDK is used, so the patch lands.
- **Token Company:** the official Node SDK compresses check-in history before summary
  generation, while schemas and clinical-output instructions stay untouched. If compression is
  unavailable, the backend falls back to the original history.

## Deployment (Render)

The whole app is one Node web service on Render. Express builds and serves the React SPA
(`frontend/dist`), the JSON API and the Deepgram WebSocket from a single origin, so there is
no CORS and `wss://` works over HTTPS. Redis Cloud (via `REDIS_URL`) is the only external piece.

- Blueprint: `render.yaml`. The build installs and builds the frontend, then the backend. The
  start command is `node backend/dist/backend/src/index.js`.
- `buildCommand` uses `npm install --include=dev` because `NODE_ENV=production` otherwise
  skips devDependencies, and the build tools (vite, typescript, tailwind) live there.
- Static serving and the SPA fallback live in `backend/src/index.ts`. Any GET that is not
  `/api`, `/ws` or `/health` serves `index.html`.
- The six secrets are `sync: false` in the blueprint, and Render prompts for them on first deploy.
- In dev, Vite proxies `/api` and `/ws` to the backend on `:3001`, so the browser only talks to
  one origin, matching production. `server.host: true` exposes the dev server on the LAN for
  phone testing.

## Seed scripts

All run from `backend/` and need a working `REDIS_URL`.

| Script | Seeds |
|---|---|
| `npm run seed` | Kelley Liang (rheumatoid arthritis, 12 check-ins) from `demo-data/rheumatology-patient.json` |
| `npm run seed:preston` | Preston A Tjandra (chronic pain, 11 check-ins) |
| `npm run seed:demo` | every other directory patient: check-ins, tracked parameters and alerts. Add `-- --dry` to preview without Redis |
| `npm run seed:directory` | profile only, for directory patients that do not exist yet |
| `npm run seed:all` | `seed`, `seed:preston` and `seed:demo` in order |
| `npm run sim` | conversation simulator that drives the check-in API with a Claude-played patient. Needs the backend running |
