---
name: homey-solarlog
description: Project context for the Solar-Log Homey app (architecture, API, conventions, release flow). Load before changing code, assets, workflows or releasing.
---

# Solar-Log Homey app

Homey SDK v3 app `ch.secanis.solarlog` (repo github.com/secanis/homey-solarlog, Homey organisation "secanis"). Reads a Solar-Log over LAN and exposes **solar production only**. App ID must not contain "homey" (Athom store rule; old ID `ch.secanis.homey-solarlog` was rejected, resubmitted as new app).

## Scope (decided, do not re-add)
- No household consumption (Solar-Log fields 110-115 are unreliable), no grid import/export (user has a whatwatt smart meter), no sub-devices like charging stations (own integrations), no per-inverter devices.

## Layout
- Standard Homey TypeScript layout, compiled by `tsc` to `.homeybuild/` (`homey app build/validate` runs it).
- `app.ts`, `drivers/solarlog/{driver,device}.ts` must end with `export = Class;` (Homey requires `module.exports = class`; `export default` crashes with "must extend App").
- `lib/SolarLogApi.ts`: API client (default export).
- Manifest is generated: edit `.homeycompose/app.json`, `.homeycompose/capabilities/*.json`, `drivers/solarlog/driver.compose.json`; `app.json` is generated but committed (CLI needs it).
- Pairing view `drivers/solarlog/pair/connect.html` (fragment, Homey style library classes only, title via `Homey.setTitle`, no own `<h1>`). Texts in `locales/{en,de}.json`.

## Solar-Log API
- Official Open JSON interface only: `POST /getjp` with JSON body `{"801":{"170":null}}`. No Solar-Log login. User must enable "Open JSON interface" (Configuration → System → Access control); disabled → value `ACCESS DENIED`.
- Fields: 100 last update, 101 Pac W, 102 Pdc W, 103 Uac V, 104 Udc V, 105-109 yield day/yesterday/month/year/total Wh, 116 installed Wp.
- Non-official (optional, may be denied): 152 monthly forecast %, 161 Wp, 162 kWh/kWp p.a., 617 MAC, 706 serial, 800/160 install date, 801/101 firmware. Reference: ioBroker.solarlog docs/solarlog_dataobjects.md.
- Settings: `address` (IP/host[:port] or full http(s) URL), optional `auth_username`/`auth_password` = HTTP Basic auth for a reverse proxy, `poll_interval` (s, default 30).

## Capabilities
`measure_power` (AC), `meter_power` (lifetime kWh, used by Homey Energy, never decreases), `meter_power.{today,yesterday,month,year}`, `measure_power.dc`, `measure_voltage.dc`, `measure_current.dc` (= Pdc/Udc), `measure_voltage.ac`, custom `pv_utilization` (Pac/installed), `inverter_efficiency` (Pac/Pdc, only ≥100 W DC), `pv_target.{month,year}` + `pv_target_progress.{month,year}` (added only if forecast exists). System info shown as label settings. Device unavailable after 3 failed polls.

## Assets (Homey App Store guidelines)
- Icons: 960×960, transparent, **filled paths only, no strokes** (strokes render empty in the "Add device" list; convert with `picosvg`). App icon = Solar-Log logo traced to a single-colour silhouette. Driver icon = Solar-Log Base outline in Athom vector style (40px lines), must differ from app icon.
- App images 250×175/500×350/1000×700 JPG from a Pexels photo (Budget Bizar), **no overlaid text** (store rejected a burned-in credit). Driver images 75/500 PNG of the official Solar-Log Base on a **transparent background** (store rejected a photo on a wall; no xlarge, source is only 400×522). Always strip metadata.
- `README.txt`/`README.de.txt`: store texts, plain text, 1-2 paragraphs, no URLs. `README.md` for GitHub. Changelog in `.homeychangelog.json`.

## Dev & release
- `npm ci`, `npm run build`, `homey app validate --level publish`. Run on Homey: `homey app run --remote` or `homey app install` (local Docker run needs `DOCKER_HOST_GATEWAY=host.containers.internal` with rootless podman).
- GitHub Actions (`.github/workflows`, ubuntu-24.04, checkout/setup-node v7): validate on push/PR; manual "Update Homey App Version" (bumps, tags, releases); manual "Publish Homey App" (secret `HOMEY_PAT`, token owner must be in the secanis organisation). Then submit in Homey Developer Tools.

## Conventions
- Commits are whitelabel: author Matthias Baldi, no Claude/AI attribution or co-author lines.
- Do not store anything about this project in online memory.
- Ask before committing/pushing unless told to.
