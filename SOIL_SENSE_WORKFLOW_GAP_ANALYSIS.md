# SOIL SENSE — Workflow, Role & Security Gap Analysis

> **Scope:** Compares the `SOIL TEST` frontend handover requirements against verified source code in [`soil-testing-portal/`](file:///Users/manojv/Community%20Project/soil-testing-portal).

---

## 1. Role & Permission Differences

- **New Frontend (`3` roles + capability):** `FARMER`, `ADMIN`, `LAB_STAFF` (with `is_senior_reviewer = true`).
- **Existing Flask (`6` roles in [`schema.sql:32`](file:///Users/manojv/Community%20Project/soil-testing-portal/app/schema.sql#L32)):** `farmer`, `field_worker`, `lab_staff`, `advisor`, `operator`, `admin`.
- **Critical Gaps:**
  1. `is_senior_reviewer` does **not** exist in `users`. Any `lab_staff` user can authorize another technician's assay (`lab.py:334`).
  2. `field_worker`, `advisor`, and `operator` have full backend blueprints (`tracking.py`, `consultations.py`, `operator.py`) but **no pages** in the new V1 frontend. Deleting them would break existing capabilities and tests; preserving them requires explicit routing/UI decisions.
  3. **Broken Cross-Lab Isolation (`lab.py:76-340`, `auth.py:97`):** `get_current_user()` omits `assigned_lab_id`, and `lab.py` never filters by `assigned_lab_id`.

---

## 2. Lifecycle & Workflow Gaps

1. **Farmer Registration & Activation:**
   - Flask `POST /api/auth/register` activates `farmer` accounts immediately (`ACTIVE`) without `PENDING_REVIEW`/`PENDING_APPROVAL` or admin approval, and ignores `email`, `village`, and `district` (`auth.py:306-394`).
   - Flask has `/claim/initiate` & `/claim/complete` for `UNCLAIMED` operator-created accounts, but **no** self-registration status lookup (`/register/status`) and **no** password reset (`/reset-password`).
2. **One Active Appointment Per Plot (Concurrency Risk):**
   - `appointments.plot_id` is nullable (`schema.sql:173`), is **not** validated to belong to `farmer_id` (`appointments.py:153`), and has **no** unique partial index or transactional lock enforcing one active appointment per plot under concurrent requests.
   - `appointments.status` allows `('Pending', 'Approved', 'Rejected', 'Completed')` — **no `CANCELLED` state** or farmer cancellation endpoint exists.
3. **Sample Receipt, Rejection & Testing:**
   - Flask `lab.py` expects an `soil_samples` row created during `field_worker` assignment (`tracking.py:143`) rather than standalone lab submission.
   - `lab.py` has `receive` and `start-test`, but **no lab sample rejection endpoint** (`Rejected` is in `schema.sql:217` `CHECK`, unused in `lab.py`).
   - `lab.py:194` requires all 6 numeric measurements (`ph, ec, oc, n, p, k`) in one call; thresholds in `lab.py:12-70` are baseline placeholders.
4. **Report Upload, Review, Publication & Versioning (Major Gap):**
   - In Flask, `POST /api/admin/appointments/<id>/report` (`reports.py:89`) is **`@admin_required` only** (blocks `lab_staff`), requires `appointment.status == 'Completed'`, and enforces **`UNIQUE(appointment_id)`** (`schema.sql:300`).
   - **Missing:** `lab_staff` report upload, `DRAFT` &rarr; `SUBMITTED_FOR_REVIEW` &rarr; `APPROVED`/`RETURNED` (with reason) &rarr; `PUBLISHED` states, `is_senior_reviewer` gate, and **append-only report versioning** (cannot keep old versions when `appointment_id` is `UNIQUE`).
   - **Auditability Gap:** `operator_audit_logs` covers operator actions, and `sample_events` covers stages 1–13, but admin status changes, report returns, and publication actions lack a unified immutable report-audit log.

---

## 3. Security Gaps Verified in Code

1. **Cross-Lab Data Exposure (`lab.py`, `auth.py:97`):** Any `lab_staff` user can view/modify/authorize any lab's samples.
2. **`sqlite3.Row.get()` Bug (`tracking.py:54`):** Calls `user.get("laboratory_id")` on a `sqlite3.Row` (raises `AttributeError` 500 if reached by `lab_staff`).
3. **Staff Over-Access (`consultations.py:38-40`, `dispatch.py:13,58,94,172`):** Non-advisor staff can read all consultations; `dispatch.py` uses `@staff_required` instead of `admin`/`operator`.
4. **Unchecked Foreign IDs (`appointments.py:153`, `consultations.py:82-83`):** `plot_id` and `report_id` are not checked for farmer ownership on creation.
5. **Production Config Defaults (`app/__init__.py:24`, `soil-testing-portal/run.py:17`):** Static `SECRET_KEY` fallback in prod and `FLASK_DEBUG=true` default; no rate limiting on auth endpoints.

---

## 4. Product Decisions Required Before Implementation

1. **Registration Policy:** Keep instant `ACTIVE` self-registration (`auth.py`) OR switch to `PENDING_REVIEW` + admin approval?
2. **Legacy Roles (`field_worker`, `operator`, `advisor`):** Keep backend-only, add minimal pages in the new UI, or restrict login redirect?
3. **Appointment Assignment & Sample Creation:** Keep `field_worker` assignment (`tracking.py`) OR allow direct farmer-to-lab sample submission when `field_worker` is unused?
4. **Report Versioning & Review:** Approve replacing `UNIQUE(appointment_id)` on `reports` with versioned `report_versions` + `is_senior_reviewer` capability on `users`?
5. **Existing `soilfrontend/` & 137 Uncommitted Changes:** Confirm how/when to commit the frontend-removal baseline before starting Phase 2.
