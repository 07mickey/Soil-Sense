# SOIL SENSE — Frontend Integration Plan (`SOIL TEST` &rarr; `soil-testing-portal/`)

> **Audit Basis:** Reconstructed from `SOIL_TEST_FRONTEND_HANDOVER.md`, `SOIL_TEST_FRONTEND_IMPLEMENTATION_REFERENCE.md`, and `SOIL_TEST_FRONTEND_MIGRATION_MAP.md`, cross-checked against actual Flask source in [`soil-testing-portal/`](file:///Users/manojv/Community%20Project/soil-testing-portal).
> **Access Boundary Note:** `/Users/manojv/communty/frontend/` is outside the workspace sandbox (`Operation not permitted`), so exact ES module filenames inside that standalone repo remain unverified and are marked accordingly.

---

## 1. Target Architecture

- **Frontend:** Vanilla ES-module SPA built with **Vite 6** (HTML5 + 7 modular CSS files), preserving the **Mineral & Canopy** design system.
- **Backend:** Existing **Flask 3.1.3** + raw **`sqlite3`** (`WAL` mode, `PRAGMA foreign_keys = ON`) in `soil-testing-portal/` (`12` API blueprints + `routes.py` + `services/tracking_service.py`).
- **Serving Topology:**
  - **Development:** Vite dev server on `:5173` proxying `/api` &rarr; Flask on `http://127.0.0.1:5002` (same-origin cookies, no CORS needed).
  - **Production / Demo:** `vite build` outputs hashed assets into `soil-testing-portal/app/static/dist/` (or `frontend/dist/`), served directly by Flask with a scoped SPA catch-all route.

```mermaid
flowchart LR
    B["Browser (Mineral & Canopy SPA)"] -->|"Same-Origin HTTP + HttpOnly Cookie + X-CSRF-Token"| F["Flask App (soil-testing-portal/)"]
    F -->|"/api/*"| BP["12 Existing Blueprints + New/Adapted Endpoints"]
    F -->|"Known SPA Routes & Fallback"| SPA["dist/index.html + /static/assets/*"]
    BP -->|"Parameterized SQL (WAL)"| DB[("SQLite (18 Tables)")]
    BP -->|"Validated PDFs (SHA-256)"| FS[("instance/reports/")]
```

---

## 2. Complete Frontend Page & Route Inventory

*(Captured from `SOIL_TEST_FRONTEND_HANDOVER.md` Section 4 and `SOIL_TEST_FRONTEND_IMPLEMENTATION_REFERENCE.md` Section 4.)*

### Public Routes
| Route | Purpose | Backend Status |
|---|---|---|
| `/` | Mineral & Canopy homepage & 5-stage soil-sample journey | Ready (static/SPA) |
| `/login` | Unified login (no public role selector; redirects via `ROLE_HOME`) | Ready (`POST /api/auth/login`) |
| `/register` | Farmer registration (`fullName`, `phone`, `email`, `village`, `district`, `password`) | Adaptation needed (`auth.py` takes `{name, phone, password}`) |
| `/register/status` | Application status lookup via query ref | Backend missing (no application-ref status endpoint) |
| `/activate` | Account activation (Farmer ID, credential, new password) | Adaptation needed (maps to `/api/auth/claim/initiate` & `/complete`) |
| `/reset-password` | Password reset (`token`, new password) | **Not implemented** in Flask |

### Farmer Routes (`FARMER` &harr; `farmer`)
| Route | Purpose | Backend Status |
|---|---|---|
| `/farmer` | Summary counts & recent appointments | Ready (`GET /api/appointments`) |
| `/farmer/farms` | Farm/plot list & creation | Ready (`GET/POST /api/farm/plots`) |
| `/farmer/farms/:farmId` | Farm/plot detail & edit/delete | Ready (`PUT/DELETE /api/farm/plots/<id>`) |
| `/farmer/appointments` | Appointment list & creation | Adaptation needed (enforce 1 active appt/plot) |
| `/farmer/appointments/:id` | Appointment detail, state & cancellation | Partial (`CANCELLED` / cancel endpoint missing) |
| `/farmer/profile` | Farmer profile view/update | Partial (`GET /api/auth/me` exists; no profile `PATCH/PUT`) |
| `/farmer/reports` | Published reports & authorized downloads | Ready (`GET /api/appointments/<id>/report/download`) |

### Admin Routes (`ADMIN` &harr; `admin`)
| Route | Purpose | Backend Status |
|---|---|---|
| `/admin` | Admin overview dashboard | Ready (`GET /api/admin/appointments`, `/farmers`) |
| `/admin/farmers` | Farmer search, filter, create, approve/suspend | Partial (`admin.py` lists farmers; approve/suspend/reset missing) |
| `/admin/farmers/:farmerId` | Farmer detail & account actions | Missing detail/lifecycle endpoints |
| `/admin/appointments` | Appointment review queue | Ready (`GET /api/admin/appointments`) |
| `/admin/appointments/:id` | Appointment decision & assignment | Ready (`PATCH .../status`, `POST .../assign`) |

### Lab & Report Routes (`LAB_STAFF` &harr; `lab_staff`, `is_senior_reviewer`, `ADMIN`)
| Route | Purpose | Backend Status |
|---|---|---|
| `/lab` | Lab work queue | Partial (`GET /api/lab/samples`, missing `assigned_lab_id` filter) |
| `/lab/samples/:sampleId` | Receipt, accept/reject, testing, measurements, PDF upload, submit | Partial (no sample rejection endpoint; upload is admin-only today) |
| `/reports/review` | Report review queue | Missing (assay auth exists; report-level review queue missing) |
| `/reports/:reportId` | Approve, return with reason, publish, new version | Missing (`reports` has `UNIQUE(appointment_id)`, no versioning/return) |

*(Note: Existing Flask roles `field_worker`, `operator`, and `advisor` have no pages in the new V1 frontend; their APIs must be preserved and routed safely until a product decision is made.)*

---

## 3. Component, Layout & Design System Migration

- **CSS Architecture (7 Concerns):** `variables.css`, `reset.css`, `base.css`, `layout.css`, `components.css`, `forms.css`, `responsive.css`.
  - **Known Defect to Fix:** Define missing legacy variables (`--color-surface`, `--color-border`, `--color-primary`, `--color-text`, `--color-text-muted`, `--color-surface-muted`) as aliases or replace with canonical **Mineral & Canopy** tokens (`#F4F6F5`, `#FFFFFF`, `#0F1F17`, `#4A5952`, `#1E563B`, `#143D29`, `#0F6270`, `#D5DDD9`).
- **Typography & Imagery:** `Bricolage Grotesque`, `DM Sans`, `IBM Plex Mono` (with safe local fallbacks), plus verified placement of `hero-field.jpg`, `soil-sample.jpg`, `lab-testing.jpg`, `crop-harvest.jpg`. Structured `4–6 px` radii, no pill buttons, no emoji icons.
- **JS Module Structure & Bug Fixes:**
  - `api-client` (credentials + Flask `X-CSRF-Token`), `auth-state` (`GET /api/auth/me` + `ROLE_HOME`), `router`, `layout`, `toast` (fix reversed `renderAlert(message, type)` callers), `dom`, `formatters`, `motion`, and domain APIs (`auth-api`, `farmer-api`, `admin-api`, `lab-api`, `report-api`).
  - Normalize DTO field mismatches (`mobile_number`/`phone`, `sample.status`/`testing_status`, `report_code`/`public_report_code`, `version`/`version_number`) inside domain API adapters.

---

## 4. Flask SPA Routing & Static Asset Strategy

- **Asset Serving:** Configure Vite `base: '/static/dist/'` (or `outDir: '../soil-testing-portal/app/static/dist'`).
- **Flask Routing Order (`app/__init__.py`):**
  1. Register all 12 existing API blueprints + `/api/health` first (never alter `/api/*` precedence).
  2. Add a scoped SPA route handler for `/` and known frontend prefixes (`/login`, `/register*`, `/activate`, `/reset-password`, `/farmer*`, `/admin*`, `/lab*`, `/reports*`) returning `send_from_directory(dist_dir, "index.html")`.
  3. Keep `404` JSON handler for unknown `/api/*` paths.

---

## 5. Phased Implementation Plan & Acceptance Criteria

1. **Phase 0 — Access & Product Decisions:** Inspect `/Users/manojv/communty/frontend/` source directly; resolve registration policy, old roles (`field_worker`, `operator`, `advisor`), `is_senior_reviewer`, and report versioning.
2. **Phase 1 — Backend & Schema Readiness:** Fix `lab.py` multi-lab isolation & `tracking.py:54` `Row.get()`, enforce 1 active appointment per plot, add missing endpoints (profile update, cancel, reset, lab sample reject, report review/return/publish/versioning).
3. **Phase 2 — Vite + Mineral & Canopy Shell:** Port CSS tokens (fixing undefined vars), shared layout, toast signature fix, router, and Flask SPA catch-all.
4. **Phase 3 — Auth & Role Portals:** Wire `api-client` to Flask `HttpOnly` cookies + `X-CSRF-Token` (`/api/auth/csrf-token`), implement Farmer, Admin, and Lab/Report portals via DTO adapters.
5. **Phase 4 — Verification:** All 170+ backend pytest tests pass, Vite production build passes, Playwright E2E + responsive/accessibility gates pass, zero mock responses.
