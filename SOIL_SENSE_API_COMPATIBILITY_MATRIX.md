# SOIL SENSE — API Compatibility Matrix

> **Evidence Basis:** Verified against [`soil-testing-portal/app/*.py`](file:///Users/manojv/Community%20Project/soil-testing-portal/app) and [`schema.sql`](file:///Users/manojv/Community%20Project/soil-testing-portal/app/schema.sql).
> **Unverified Standalone Note:** Because `/Users/manojv/communty/frontend/` is outside the workspace sandbox, standalone FastAPI `/api/v1/*` paths/payloads are marked `[Unverified standalone path]` where not explicitly specified in the handover docs.
>
> **Classifications:** `A` = Directly compatible | `B` = Existing capability; frontend adapter required | `C` = Backend implementation required | `D` = Database change required | `E` = Product decision required

---

## 1. Global Transport, Auth & CSRF Contract (Verified Flask)

| Mechanism | Standalone Frontend Assumption | Verified Flask Implementation (`auth.py`, `__init__.py`) | Classification |
|---|---|---|---|
| **API Prefix** | `/api/v1/...` | `/api/...` (no `/v1` prefix across all 12 blueprints) | **B** |
| **Session Cookie** | Cookie session (`credentials: 'include'`) | Flask `HttpOnly`, `SameSite=Lax`, `Secure` (prod) storing `session["user_id"]` (`auth.py:402`) | **A / B** |
| **CSRF Token** | Cookie `soil_test_csrf` + header `X-CSRF-Token` | No `soil_test_csrf` cookie; token stored in `session["csrf_token"]`, issued via `GET /api/auth/csrf-token` (`auth.py:293`) & login response (`csrf_token`), checked via `X-CSRF-Token` header or `_csrf_token` (`auth.py:52-77`) | **B** |
| **Error Shape** | FastAPI `{"detail": ...}` (assumed) | `{"error": {"code": "...", "message": "...", "details"?: ...}}` (`auth.py:25-39`) | **B** |

---

## 2. Operation-by-Operation Compatibility Matrix

| Feature / Page | Frontend Action & Expected Endpoint | Existing Flask Method & Path | Verified Flask Request / Response / Auth / DB | Match & Gaps | Class |
|---|---|---|---|---|---|
| **Login** (`/login`) | Unified login (`[Unverified /api/v1/auth/login]`) | `POST /api/auth/login` (`auth.py:397`) | JSON `{phone, password}`; returns `200 {status, user: {id, name, phone, role}, csrf_token}` or `401/403`; CSRF required; `users` table | Role casing (`farmer` vs `FARMER`), identifier is `phone` only (not email) | **B** |
| **Logout** | Sign out | `POST /api/auth/logout` (`auth.py:491`) | Clears session; returns `200 {status, message}`; CSRF required | Direct match via adapter | **B** |
| **Current Session** | Restore user & capabilities | `GET /api/auth/me` (`auth.py:504`) | Returns `200 {authenticated, user: {id, name, phone, role, account_status, preferred_language}}` | Missing `is_senior_reviewer` & `assigned_lab_id` in `/me` response | **B / C** |
| **Farmer Register** (`/register`) | Self-reg (`fullName, phone, email, village, district, password`) &rarr; `PENDING_REVIEW` | `POST /api/auth/register` (`auth.py:306`) | JSON `{name, phone, password}` &rarr; `201 {status, message, user}` (`ACTIVE` immediately); CSRF required; `users` | Ignores `email`, `village`, `district`; creates `ACTIVE` immediately (policy mismatch) | **B / C / D / E** |
| **Reg Status** (`/register/status`) | Lookup by `application_reference` | **None** | — | No `application_reference` column or lookup endpoint | **C / D / E** |
| **Activate** (`/activate`) | Activate via Farmer ID, credential, password | `POST /api/auth/claim/initiate` & `/claim/complete` (`auth.py:536,616`) | `initiate`: `{phone}` &rarr; `claim_token`; `complete`: `{phone, claim_token, otp, password}`; `farmer_account_activations` | Only for `UNCLAIMED` accounts; mocked SMS | **B / E** |
| **Password Reset** (`/reset-password`) | Token + new password | **None** | — | No password-reset endpoint or token table | **C / D** |
| **Farmer Profile** (`/farmer/profile`) | View & update profile | `GET /api/auth/me` (view only) | No `PUT/PATCH` profile endpoint | Profile update missing; `users` lacks `email`, `village`, `district` | **C / D** |
| **Farms & Plots** (`/farmer/farms*`) | List, create, view, update, delete | `GET/POST /api/farm/plots`, `PUT/DELETE /api/farm/plots/<id>` (`farm.py:44-184`) | `@login_required`, `farmer_id` ownership check; JSON `{plot_name, survey_number, area, ...}`; `farm_plots` | No `GET /api/farm/plots/<id>` single-plot route; field names differ | **B / C** |
| **Farmer Appointments** (`/farmer/appointments*`) | List, create (1 active/plot), detail, cancel | `POST/GET /api/appointments`, `GET /api/appointments/<id>` (`appointments.py:27-316`) | `@farmer_required`, CSRF, ownership check; `plot_id` optional & unchecked; `appointments` | **No** 1-active-per-plot check; **no** cancel endpoint/`CANCELLED` status; `plot_id` not validated | **C / D** |
| **Farmer Reports** (`/farmer/reports`) | List published reports & download PDF | `GET /api/appointments/<id>/report`, `.../download` (`reports.py:348,405`) + `compat_bp` `/api/farmer/reports` | `@farmer_required`, ownership check; returns metadata or `application/pdf`; `reports` | `reports` has no `PUBLISHED` status (existence = published); `compat_bp` uses `report_id` | **B** |
| **Admin Farmers** (`/admin/farmers*`) | Search, create, approve/reject, suspend/reactivate, reset | `GET /api/admin/farmers` (`admin.py:384`), `POST /api/operator/farmers` (`operator.py:30`) | `@admin_required` / `@operator_required`; `users` | No search/filter params on `/api/admin/farmers`; no approve/reject/suspend/reactivate/reset endpoints | **C / D** |
| **Admin Appointments** (`/admin/appointments*`) | Review, approve/reject, assign, complete | `GET/PATCH /api/admin/appointments*` (`admin.py:31-383`), `POST .../assign` (`tracking.py:143`) | `@admin_required`, CSRF; `Pending` &rarr; `Approved`/`Rejected`, `Approved` &rarr; `Completed`; `assign` requires `field_worker` | `assign` targets `field_worker` (outside new V1 UI); completion state differs | **B / E** |
| **Lab Queue & Sample** (`/lab`, `/lab/samples/:id`) | List lab samples, receipt, accept/reject, start, complete, enter measurements | `GET /api/lab/samples`, `POST .../receive`, `.../start-test`, `.../assay` (`lab.py:74-309`) | `@lab_staff_required`, CSRF; `soil_samples`, `lab_test_assays`, `sample_events` | **No** `assigned_lab_id` filtering; **no** sample reject endpoint; all 6 measurements (`ph, ec, oc, n, p, k`) required together | **B / C** |
| **Report Upload** (`/lab/samples/:id`) | `LAB_STAFF` uploads PDF report | `POST /api/admin/appointments/<id>/report` (`reports.py:89`) | `@admin_required` (blocks `lab_staff`!), multipart `file`, `%PDF-`/`%%EOF`/10MB/SHA-256; `reports` | Restricted to `admin` only; requires `appointment.status == 'Completed'` & `UNIQUE(appointment_id)` | **C / D** |
| **Report Review & Publish** (`/reports/review`, `/reports/:id`) | Senior reviewer approves/returns; Admin publishes; new versions on correction | `POST /api/lab/assays/<id>/authorize` (`lab.py:310`) | `@login_required` (`admin` or `lab_staff` with `tested_by_user_id != user['id']`) | Authorizes **assay**, not uploaded PDF; **no** return-with-comment, **no** `is_senior_reviewer`, **no** separate publish step, **no** report versioning | **C / D / E** |
