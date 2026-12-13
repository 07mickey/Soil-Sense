import io
import os
import sys
import tempfile
from datetime import date, timedelta
import pytest
from werkzeug.security import generate_password_hash

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.db import get_db, init_db
from app.services.tracking_service import get_or_create_soil_sample


@pytest.fixture
def app_and_db():
    with tempfile.TemporaryDirectory() as temp_dir:
        db_path = os.path.join(temp_dir, "test_phase2.db")
        reports_dir = os.path.join(temp_dir, "reports")
        app = create_app({
            "TESTING": True,
            "DATABASE": db_path,
            "REPORT_FOLDER": reports_dir,
            "SECRET_KEY": "test-phase2-secret-key",
        })
        with app.app_context():
            init_db()
        yield app, db_path


@pytest.fixture
def app(app_and_db):
    app, _ = app_and_db
    return app


@pytest.fixture
def client(app):
    return app.test_client()


def get_csrf(client):
    res = client.get("/api/auth/csrf-token")
    assert res.status_code == 200
    return res.get_json()["csrf_token"]


def create_user(app, name, phone, role="farmer", assigned_lab_id=None):
    if assigned_lab_id is None and role == "lab_staff":
        assigned_lab_id = 1
    with app.app_context():
        db = get_db()
        cur = db.execute(
            """
            INSERT INTO users (name, phone, password_hash, role, account_status, assigned_lab_id)
            VALUES (?, ?, ?, ?, 'ACTIVE', ?)
            """,
            (name, phone, generate_password_hash("Password123"), role, assigned_lab_id),
        )
        db.commit()
        return cur.lastrowid


def login(client, phone):
    csrf = get_csrf(client)
    res = client.post(
        "/api/auth/login",
        json={"phone": phone, "password": "Password123"},
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 200
    return get_csrf(client)


def create_appointment(client, csrf, land="4 acres paddy"):
    future_date = (date.today() + timedelta(days=3)).isoformat()
    res = client.post(
        "/api/appointments",
        json={
            "land_details": land,
            "address": "Survey 22, Mandya",
            "preferred_date": future_date,
            "preferred_time": "09:00-12:00",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 201
    return res.get_json()["appointment"]["id"]


def make_valid_pdf_bytes():
    return b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"


def test_01_successful_farmer_to_report_workflow(client, app):
    create_user(app, "Farmer Flow", "+919876600001", role="farmer")
    create_user(app, "Admin Flow", "+919876600002", role="admin")
    fw_id = create_user(app, "Worker Flow", "+919876600003", role="field_worker")
    create_user(app, "Analyst Flow", "+919876600004", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Supervisor Flow", "+919876600005", role="lab_staff", assigned_lab_id=1)

    f_csrf = login(client, "+919876600001")
    appt_id = create_appointment(client, f_csrf)

    # Admin approves and assigns field worker
    a_csrf = login(client, "+919876600002")
    assert client.patch(
        f"/api/admin/appointments/{appt_id}/status",
        json={"status": "Approved"},
        headers={"X-CSRF-Token": a_csrf},
    ).status_code == 200
    res_assign = client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw_id, "scheduled_slot": "09:00-12:00"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_assign.status_code == 200
    visit_id = res_assign.get_json()["visit_id"]

    # Field worker collects
    fw_csrf = login(client, "+919876600003")
    assert client.post(
        f"/api/field-worker/visits/{visit_id}/collect",
        json={"sampling_depth_cm": 15.0, "soil_appearance": "Red loam"},
        headers={"X-CSRF-Token": fw_csrf},
    ).status_code == 200

    # Lab analyst receives, starts test, sets ETA, submits assay
    l1_csrf = login(client, "+919876600004")
    samples = client.get("/api/lab/samples").get_json()["samples"]
    sample_id = [s["sample_id"] for s in samples if s["appointment_id"] == appt_id][0]
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    assert client.put(
        f"/api/lab/samples/{sample_id}/eta",
        json={"date_start": "2026-12-20", "date_end": "2026-12-22"},
        headers={"X-CSRF-Token": l1_csrf},
    ).status_code == 200
    assert client.post(f"/api/lab/samples/{sample_id}/start-test", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    res_assay = client.post(
        f"/api/lab/samples/{sample_id}/assay",
        json={"ph_value": 6.6, "ec_ds_m": 0.4, "organic_carbon_pct": 0.65, "nitrogen_kg_ha": 310, "phosphorus_kg_ha": 28, "potassium_kg_ha": 210},
        headers={"X-CSRF-Token": l1_csrf},
    )
    assert res_assay.status_code == 201
    assay_id = res_assay.get_json()["assay_id"]

    # Independent supervisor authorizes assay
    sup_csrf = login(client, "+919876600005")
    assert client.post(f"/api/lab/assays/{assay_id}/authorize", headers={"X-CSRF-Token": sup_csrf}).status_code == 200

    # Admin uploads PDF report
    a_csrf = login(client, "+919876600002")
    res_up = client.post(
        f"/api/admin/appointments/{appt_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "soil_report.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_up.status_code == 201

    # Farmer accesses metadata, downloads PDF, and sees Stage 11+ timeline with READY ETA
    login(client, "+919876600001")
    assert client.get(f"/api/appointments/{appt_id}/report").status_code == 200
    res_dl = client.get(f"/api/appointments/{appt_id}/report/download")
    assert res_dl.status_code == 200
    assert res_dl.data.startswith(b"%PDF-")

    tl = client.get(f"/api/tracking/appointment/{appt_id}").get_json()["timeline"]
    assert tl["current_stage"] >= 11
    assert tl["eta"]["status"] == "READY"


def test_02_rejected_appointment_workflow(client, app):
    create_user(app, "Farmer Rej", "+919876600011", role="farmer")
    create_user(app, "Admin Rej", "+919876600012", role="admin")
    fw_id = create_user(app, "Worker Rej", "+919876600013", role="field_worker")

    f_csrf = login(client, "+919876600011")
    appt_id = create_appointment(client, f_csrf)

    a_csrf = login(client, "+919876600012")
    res_rej = client.patch(
        f"/api/admin/appointments/{appt_id}/status",
        json={"status": "Rejected", "rejection_reason": "Incomplete farm survey address"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_rej.status_code == 200
    assert res_rej.get_json()["appointment"]["status"] == "Rejected"
    assert "Incomplete farm survey address" in res_rej.get_json()["appointment"]["notes"]

    # Cannot assign field worker to rejected appointment
    res_assign = client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw_id, "scheduled_slot": "09:00-12:00"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_assign.status_code == 409


def test_03_and_04_collection_assignment_and_missing_assignment(client, app):
    create_user(app, "Farmer Coll", "+919876600021", role="farmer")
    create_user(app, "Admin Coll", "+919876600022", role="admin")
    fw1_id = create_user(app, "Worker One", "+919876600023", role="field_worker")
    create_user(app, "Worker Two", "+919876600024", role="field_worker")

    f_csrf = login(client, "+919876600021")
    appt_id = create_appointment(client, f_csrf)

    a_csrf = login(client, "+919876600022")
    # Invalid slot rejected
    assert client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw1_id, "scheduled_slot": "18:00-20:00"},
        headers={"X-CSRF-Token": a_csrf},
    ).status_code == 400

    res_assign = client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw1_id, "scheduled_slot": "14:00-17:00"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_assign.status_code == 200
    visit_id = res_assign.get_json()["visit_id"]

    # Worker Two (unassigned) does not see visit and cannot collect or view tracking
    fw2_csrf = login(client, "+919876600024")
    assert len(client.get("/api/field-worker/visits").get_json()["visits"]) == 0
    assert client.get(f"/api/tracking/appointment/{appt_id}").status_code == 403
    assert client.post(
        f"/api/field-worker/visits/{visit_id}/collect",
        json={"sampling_depth_cm": 15.0},
        headers={"X-CSRF-Token": fw2_csrf},
    ).status_code == 403


def test_05_and_06_lab_isolation_and_invalid_transitions(client, app):
    create_user(app, "Farmer Trans", "+919876600031", role="farmer")
    create_user(app, "Admin Trans", "+919876600032", role="admin")
    fw_id = create_user(app, "Worker Trans", "+919876600033", role="field_worker")
    create_user(app, "Lab1 Trans", "+919876600034", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Lab2 Trans", "+919876600035", role="lab_staff", assigned_lab_id=2)

    f_csrf = login(client, "+919876600031")
    appt_id = create_appointment(client, f_csrf)
    a_csrf = login(client, "+919876600032")
    visit_id = client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw_id, "scheduled_slot": "09:00-12:00"},
        headers={"X-CSRF-Token": a_csrf},
    ).get_json()["visit_id"]

    fw_csrf = login(client, "+919876600033")
    assert client.post(f"/api/field-worker/visits/{visit_id}/collect", json={"sampling_depth_cm": 15.0}, headers={"X-CSRF-Token": fw_csrf}).status_code == 200
    # Duplicate collection blocked
    assert client.post(f"/api/field-worker/visits/{visit_id}/collect", json={"sampling_depth_cm": 15.0}, headers={"X-CSRF-Token": fw_csrf}).status_code == 409

    # Lab 2 denied
    l2_csrf = login(client, "+919876600035")
    with app.app_context():
        sample_id = get_db().execute("SELECT id FROM soil_samples WHERE appointment_id = ?", (appt_id,)).fetchone()["id"]
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l2_csrf}).status_code == 403

    # Lab 1 invalid transition: start-test before receive -> 409
    l1_csrf = login(client, "+919876600034")
    assert client.post(f"/api/lab/samples/{sample_id}/start-test", headers={"X-CSRF-Token": l1_csrf}).status_code == 409
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    # Duplicate receive -> 409
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l1_csrf}).status_code == 409


def test_07_duplicate_sample_submission_prevention(client, app):
    create_user(app, "Farmer Dup", "+919876600041", role="farmer")
    f_csrf = login(client, "+919876600041")
    appt_id = create_appointment(client, f_csrf)
    with app.app_context():
        db = get_db()
        s1 = get_or_create_soil_sample(db, appt_id)
        s2 = get_or_create_soil_sample(db, appt_id)
        assert s1["id"] == s2["id"]
        count = db.execute("SELECT COUNT(*) AS c FROM soil_samples WHERE appointment_id = ?", (appt_id,)).fetchone()["c"]
        assert count == 1


def test_08_09_10_assay_auth_unauthorized_reports_and_eta_history(client, app):
    create_user(app, "Farmer A", "+919876600051", role="farmer")
    create_user(app, "Farmer B", "+919876600052", role="farmer")
    create_user(app, "Analyst", "+919876600053", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Supervisor", "+919876600054", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Admin", "+919876600055", role="admin")

    fa_csrf = login(client, "+919876600051")
    appt_id = create_appointment(client, fa_csrf)
    with app.app_context():
        sample_id = get_db().execute("SELECT id FROM soil_samples WHERE appointment_id = ?", (appt_id,)).fetchone()["id"]

    l1_csrf = login(client, "+919876600053")
    # ETA before receive -> 400
    assert client.put(f"/api/lab/samples/{sample_id}/eta", json={"date_start": "2026-12-25"}, headers={"X-CSRF-Token": l1_csrf}).status_code == 400
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    assert client.put(f"/api/lab/samples/{sample_id}/eta", json={"date_start": "2026-12-25", "date_end": "2026-12-27"}, headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    assert client.post(f"/api/lab/samples/{sample_id}/start-test", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    assay_id = client.post(
        f"/api/lab/samples/{sample_id}/assay",
        json={"ph_value": 6.5, "ec_ds_m": 0.4, "organic_carbon_pct": 0.6, "nitrogen_kg_ha": 300, "phosphorus_kg_ha": 25, "potassium_kg_ha": 200},
        headers={"X-CSRF-Token": l1_csrf},
    ).get_json()["assay_id"]

    # Self-authorization denied
    assert client.post(f"/api/lab/assays/{assay_id}/authorize", headers={"X-CSRF-Token": l1_csrf}).status_code == 403

    # Independent supervisor authorizes
    sup_csrf = login(client, "+919876600054")
    assert client.post(f"/api/lab/assays/{assay_id}/authorize", headers={"X-CSRF-Token": sup_csrf}).status_code == 200

    # Admin uploads report
    a_csrf = login(client, "+919876600055")
    assert client.post(
        f"/api/admin/appointments/{appt_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "report.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": a_csrf},
    ).status_code == 201

    # Farmer B cannot access Farmer A's report
    login(client, "+919876600052")
    assert client.get(f"/api/appointments/{appt_id}/report").status_code == 404
    assert client.get(f"/api/appointments/{appt_id}/report/download").status_code == 404

    # Farmer A sees complete ETA & tracking history
    login(client, "+919876600051")
    tl = client.get(f"/api/tracking/appointment/{appt_id}").get_json()["timeline"]
    assert tl["eta"]["date_start"] == "2026-12-25"
    assert tl["eta"]["date_end"] == "2026-12-27"
    assert tl["eta"]["status"] == "READY"
    assert len(tl["recent_updates"]) >= 4


def test_mandatory_rejection_reason_and_dispatch_state_machine(client, app):
    """Pending -> Rejected requires rejection_reason; dispatch enforces Queued -> Printed -> Dispatched -> Delivered."""
    with app.app_context():
        db = get_db()
        create_user(app, "Admin Reject", "+919876600060", "admin")
        farmer_id = create_user(app, "Farmer Reject", "+919876600061", "farmer")
        appt_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, '2 ac', 'Mandya', '2026-12-20', '09:00-12:00', 'Pending')",
            (farmer_id,),
        ).lastrowid
        comp_appt_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, '2 ac', 'Mandya', '2026-12-20', '09:00-12:00', 'Completed')",
            (farmer_id,),
        ).lastrowid
        disp_id = db.execute(
            "INSERT INTO report_dispatches (appointment_id, recipient_name, recipient_phone, delivery_address_snapshot, courier_service, dispatch_status) VALUES (?, 'Farmer Reject', '+919876600061', '{}', 'India Post Speed Post', 'Queued')",
            (comp_appt_id,),
        ).lastrowid
        db.commit()

    csrf = login(client, "+919876600060")
    res_no_reason = client.patch(
        f"/api/admin/appointments/{appt_id}/status",
        json={"status": "Rejected"},
        headers={"X-CSRF-Token": csrf},
    )
    assert res_no_reason.status_code == 400
    assert res_no_reason.get_json()["error"]["code"] == "VALIDATION_ERROR"

    # Dispatch state machine: cannot skip Printed or Dispatched
    res_skip_print = client.post(
        f"/api/dispatch/{disp_id}/dispatch",
        json={"courier_service": "India Post Speed Post", "tracking_number": "EM123456789IN"},
        headers={"X-CSRF-Token": csrf},
    )
    assert res_skip_print.status_code == 409

    res_skip_disp = client.post(
        f"/api/dispatch/{disp_id}/deliver",
        headers={"X-CSRF-Token": csrf},
    )
    assert res_skip_disp.status_code == 409


def test_report_upload_requires_authorized_assay_when_sample_in_lab(client, app):
    """Report upload is blocked with 409 if sample is in lab pipeline or assay is not Authorized."""
    with app.app_context():
        db = get_db()
        lab_id = db.execute("SELECT id FROM laboratories WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()["id"]
        create_user(app, "Admin Gate", "+919876600070", "admin")
        farmer_id = create_user(app, "Farmer Gate", "+919876600071", "farmer")
        tech_id = create_user(app, "Tech Gate", "+919876600072", "lab_staff", assigned_lab_id=lab_id)
        appt_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, '3 ac', 'Mandya', '2026-12-20', '09:00-12:00', 'Completed')",
            (farmer_id,),
        ).lastrowid
        sample_id = db.execute(
            "INSERT INTO soil_samples (appointment_id, sample_code, assigned_lab_id, sample_status) VALUES (?, 'SMP-2026-99071', ?, 'Testing')",
            (appt_id, lab_id),
        ).lastrowid
        db.execute(
            """
            INSERT INTO lab_test_assays (
                sample_id, lab_id, tested_by_user_id, ph_value, ec_ds_m, organic_carbon_pct,
                nitrogen_kg_ha, phosphorus_kg_ha, potassium_kg_ha,
                ph_rating, ec_rating, oc_rating, n_rating, p_rating, k_rating, lab_status
            ) VALUES (?, ?, ?, 6.8, 0.4, 0.65, 310.0, 28.0, 190.0, 'Neutral / Optimal', 'Normal', 'Medium', 'Medium', 'Medium', 'Medium', 'Submitted')
            """,
            (sample_id, lab_id, tech_id),
        )
        db.commit()

    csrf = login(client, "+919876600070")
    res_blocked = client.post(
        f"/api/admin/appointments/{appt_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "report.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": csrf},
    )
    assert res_blocked.status_code == 409
    assert res_blocked.get_json()["error"]["code"] == "CONFLICT"



def test_suspended_user_session_is_invalidated(client, app):
    """Suspended accounts cannot continue using an existing authenticated session."""
    user_id = create_user(app, "Suspended Farmer", "+919876600080", "farmer")
    login(client, "+919876600080")

    res_me = client.get("/api/auth/me")
    assert res_me.status_code == 200
    assert res_me.get_json()["authenticated"] is True

    with app.app_context():
        db = get_db()
        db.execute("UPDATE users SET account_status = 'SUSPENDED' WHERE id = ?", (user_id,))
        db.commit()

    res_after = client.get("/api/appointments")
    assert res_after.status_code == 401


def test_farmer_reports_listing_canonical_isolation(client, app):
    """GET /api/farmer/reports returns only the authenticated farmer's reports."""
    f1_id = create_user(app, "Farmer Rep1", "+919876600081", "farmer")
    f2_id = create_user(app, "Farmer Rep2", "+919876600082", "farmer")
    create_user(app, "Admin Rep", "+919876600083", "admin")

    with app.app_context():
        db = get_db()
        a1 = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, 'Plot 1', 'Mandya', '2026-12-20', '09:00-12:00', 'Completed')",
            (f1_id,),
        ).lastrowid
        a2 = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, 'Plot 2', 'Mandya', '2026-12-20', '09:00-12:00', 'Completed')",
            (f2_id,),
        ).lastrowid
        db.commit()

    admin_csrf = login(client, "+919876600083")
    res_up = client.post(
        f"/api/admin/appointments/{a1}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "f1_report.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": admin_csrf},
    )
    assert res_up.status_code == 201
    assert client.get("/api/farmer/reports").status_code == 403

    login(client, "+919876600081")
    r1 = client.get("/api/farmer/reports")
    assert r1.status_code == 200
    body1 = r1.get_json()
    assert len(body1["reports"]) == 1
    assert len(body1["data"]["reports"]) == 1
    assert body1["reports"][0]["appointment_id"] == a1

    login(client, "+919876600082")
    r2 = client.get("/api/farmer/reports")
    assert r2.status_code == 200
    assert r2.get_json()["reports"] == []
    assert a2 != a1


def test_farm_ledger_validation_and_ownership(client, app):
    """Farm plot update, harvest, and sales endpoints validate inputs and enforce farmer ownership."""
    create_user(app, "Farmer Ledger1", "+919876600084", "farmer")
    create_user(app, "Farmer Ledger2", "+919876600085", "farmer")

    csrf1 = login(client, "+919876600084")
    p_res = client.post(
        "/api/farm/plots",
        json={"plot_name": "South Plot", "survey_number": "SY-84", "area": 2.0},
        headers={"X-CSRF-Token": csrf1},
    )
    assert p_res.status_code == 201
    plot_id = p_res.get_json()["plot"]["id"]

    # Invalid plot update inputs return 400 rather than 500
    assert client.put(f"/api/farm/plots/{plot_id}", json={"area": -1}, headers={"X-CSRF-Token": csrf1}).status_code == 400
    assert client.put(f"/api/farm/plots/{plot_id}", json={"area_unit": "Bigha"}, headers={"X-CSRF-Token": csrf1}).status_code == 400

    c_res = client.post(
        "/api/farm/crops",
        json={"plot_id": plot_id, "crop_name": "Ragi", "year": 2026, "season": "Kharif"},
        headers={"X-CSRF-Token": csrf1},
    )
    assert c_res.status_code == 201
    crop_id = c_res.get_json()["crop_id"]

    # Missing harvest_date / invalid quality_grade return 400
    assert client.post("/api/farm/harvests", json={"crop_record_id": crop_id, "total_quantity": 10}, headers={"X-CSRF-Token": csrf1}).status_code == 400
    assert client.post("/api/farm/harvests", json={"crop_record_id": crop_id, "harvest_date": "2026-10-15", "total_quantity": 10, "quality_grade": "Bad"}, headers={"X-CSRF-Token": csrf1}).status_code == 400

    assert client.post("/api/farm/harvests", json={"crop_record_id": crop_id, "harvest_date": "2026-10-15", "total_quantity": 10}, headers={"X-CSRF-Token": csrf1}).status_code == 201

    # Missing sale_date / invalid payment_status return 400
    assert client.post("/api/farm/sales", json={"crop_record_id": crop_id, "quantity_sold": 5, "price_per_unit": 2000}, headers={"X-CSRF-Token": csrf1}).status_code == 400
    assert client.post("/api/farm/sales", json={"crop_record_id": crop_id, "sale_date": "2026-10-20", "quantity_sold": 5, "price_per_unit": 2000, "payment_status": "Unknown"}, headers={"X-CSRF-Token": csrf1}).status_code == 400

    # Farmer 2 cannot record harvest or sale against Farmer 1's crop
    csrf2 = login(client, "+919876600085")
    assert client.post("/api/farm/harvests", json={"crop_record_id": crop_id, "harvest_date": "2026-10-15", "total_quantity": 2}, headers={"X-CSRF-Token": csrf2}).status_code == 404
    assert client.post("/api/farm/sales", json={"crop_record_id": crop_id, "sale_date": "2026-10-20", "quantity_sold": 2, "price_per_unit": 1000}, headers={"X-CSRF-Token": csrf2}).status_code == 404


def test_consultation_rejects_reply_when_closed(client, app):
    """Replying to a CLOSED consultation returns 409 CONFLICT."""
    create_user(app, "Farmer Cons", "+919876600086", "farmer")
    create_user(app, "Advisor Cons", "+919876600087", "advisor")

    f_csrf = login(client, "+919876600086")
    p_id = client.post("/api/farm/plots", json={"plot_name": "Lime Plot", "survey_number": "SY-86", "area": 1.5}, headers={"X-CSRF-Token": f_csrf}).get_json()["plot"]["id"]
    c_id = client.post("/api/farm/crops", json={"plot_id": p_id, "crop_name": "Ragi", "year": 2026, "season": "Kharif"}, headers={"X-CSRF-Token": f_csrf}).get_json()["crop_id"]
    h_id = client.post("/api/farm/harvests", json={"crop_record_id": c_id, "harvest_date": "2026-10-05", "total_quantity": 12.0}, headers={"X-CSRF-Token": f_csrf}).get_json()["harvest_id"]
    res_c = client.post(
        "/api/consultations",
        json={"harvest_id": h_id, "subject": "Soil pH", "category": "Soil Health", "question_text": "pH is 5.2, what lime rate?"},
        headers={"X-CSRF-Token": f_csrf},
    )
    assert res_c.status_code == 201
    cid = res_c.get_json()["consultation_id"]

    assert client.post(f"/api/consultations/{cid}/close", headers={"X-CSRF-Token": f_csrf}).status_code == 200
    res_reply = client.post(
        f"/api/consultations/{cid}/messages",
        json={"message_text": "One more question"},
        headers={"X-CSRF-Token": f_csrf},
    )
    assert res_reply.status_code == 409
    assert res_reply.get_json()["error"]["code"] == "CONFLICT"



def test_farm_unit_conversion_and_mixed_unit_summary(client, app):
    """Harvests convert compatible mass units, reject Bags+mass mixing, and report unit_breakdown cleanly."""
    create_user(app, "Farmer Units", "+919876600090", "farmer")
    csrf = login(client, "+919876600090")

    p_res = client.post(
        "/api/farm/plots",
        json={"plot_name": "Unit Plot", "survey_number": "SY-U1", "area": 3.0},
        headers={"X-CSRF-Token": csrf},
    )
    plot_id = p_res.get_json()["plot"]["id"]

    # Crop 1 in Quintals, Crop 2 in Bags
    c1 = client.post(
        "/api/farm/crops",
        json={"plot_id": plot_id, "crop_name": "Paddy", "year": 2026, "season": "Kharif", "quantity_unit": "Quintals"},
        headers={"X-CSRF-Token": csrf},
    ).get_json()["crop_id"]
    c2 = client.post(
        "/api/farm/crops",
        json={"plot_id": plot_id, "crop_name": "Coconut", "year": 2026, "season": "Perennial", "quantity_unit": "Bags"},
        headers={"X-CSRF-Token": csrf},
    ).get_json()["crop_id"]

    # 500 Kg harvest on Quintals crop -> converts to 5.0 Quintals
    assert client.post(
        "/api/farm/harvests",
        json={"crop_record_id": c1, "harvest_date": "2026-10-10", "total_quantity": 500, "quantity_unit": "Kg"},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 201

    # Bags harvest on Quintals crop -> rejected 400
    assert client.post(
        "/api/farm/harvests",
        json={"crop_record_id": c1, "harvest_date": "2026-10-11", "total_quantity": 10, "quantity_unit": "Bags"},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400

    # 10 Bags harvest on Bags crop -> 201
    assert client.post(
        "/api/farm/harvests",
        json={"crop_record_id": c2, "harvest_date": "2026-10-12", "total_quantity": 10, "quantity_unit": "Bags"},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 201

    summary = client.get("/api/farm/summary").get_json()
    assert summary["has_mixed_units"] is True
    assert summary["primary_unit"] == "Mixed"
    assert summary["total_harvested_quantity"] is None
    assert summary["mass_totals_kg"] is None
    assert summary["unit_breakdown"]["Quintals"]["harvested"] == 5.0
    assert summary["unit_breakdown"]["Bags"]["harvested"] == 10.0


def test_versioned_schema_migration_is_idempotent(app):
    """migrate_existing_schema sets user_version=3, adds new indexes, and is safe to re-run."""
    from app.db import migrate_existing_schema, SCHEMA_VERSION

    with app.app_context():
        db = get_db()
        assert db.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION
        # Reset user_version to 0 to simulate an unversioned existing DB and re-run
        db.execute("PRAGMA user_version = 0")
        migrate_existing_schema(db)
        migrate_existing_schema(db)
        assert db.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION
        idx_names = {r["name"] for r in db.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()}
        for expected in (
            "idx_lab_assays_sample",
            "idx_consultation_messages_cid",
            "idx_delivery_addresses_farmer",
            "idx_operator_audit_actor",
            "idx_consultations_harvest",
            "idx_reports_approval_status",
        ):
            assert expected in idx_names


def test_digital_vs_physical_delivery_preference(client, app):
    """Both DIGITAL and PHYSICAL require farm collection location, date, and time; DIGITAL requires no postal address."""
    create_user(app, "Farmer Pref", "+919876600095", "farmer")
    csrf = login(client, "+919876600095")

    # DIGITAL without farm collection location must be rejected (400)
    res_digital_no_loc = client.post(
        "/api/appointments",
        json={
            "land_details": "2 Acres Wet Land",
            "address": "",
            "preferred_date": "2026-12-28",
            "preferred_time": "09:00-12:00",
            "report_delivery_preference": "DIGITAL",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res_digital_no_loc.status_code == 400

    # DIGITAL with farm collection location only (no postal address, no delivery date/time) succeeds
    res_digital = client.post(
        "/api/appointments",
        json={
            "land_details": "2 Acres Wet Land",
            "address": "East Block, Doddarasinakere, Mandya",
            "report_delivery_preference": "DIGITAL",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res_digital.status_code == 201
    dig_appt = res_digital.get_json()["appointment"]
    assert dig_appt["report_delivery_preference"] == "DIGITAL"
    assert dig_appt["preferred_delivery_date"] is None
    assert dig_appt["preferred_delivery_time"] is None

    res_physical_no_addr = client.post(
        "/api/appointments",
        json={
            "land_details": "2 Acres Wet Land",
            "address": "",
            "preferred_date": "2026-12-28",
            "preferred_time": "09:00-12:00",
            "report_delivery_preference": "PHYSICAL",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res_physical_no_addr.status_code == 400

    # PHYSICAL with postal delivery address + preferred delivery date/time succeeds and stores them separately
    res_phys = client.post(
        "/api/appointments",
        json={
            "land_details": "2 Acres Wet Land",
            "address": "East Block, Doddarasinakere, Mandya",
            "report_delivery_preference": "PHYSICAL",
            "preferred_delivery_date": "2026-12-29",
            "preferred_delivery_time": "14:00-17:00",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res_phys.status_code == 201
    phys_appt = res_phys.get_json()["appointment"]
    assert phys_appt["report_delivery_preference"] == "PHYSICAL"
    assert phys_appt["preferred_delivery_date"] == "2026-12-29"
    assert phys_appt["preferred_delivery_time"] == "14:00-17:00"


def test_lab_pdf_upload_admin_reject_reupload_and_approve_flow(client, app):
    """Lab uploads PDF -> Pending_Review -> Admin rejects -> Lab re-uploads -> Admin approves -> Farmer downloads."""
    with app.app_context():
        db = get_db()
        lab_id = db.execute("SELECT id FROM laboratories WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()["id"]
        create_user(app, "Admin Flow", "+919876600101", "admin")
        farmer_id = create_user(app, "Farmer Flow", "+919876600102", "farmer")
        create_user(app, "Lab Flow", "+919876600103", "lab_staff", assigned_lab_id=lab_id)

        appt_digital = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status, report_delivery_preference) VALUES (?, '2 ac', '', '2026-12-25', '09:00-12:00', 'Approved', 'DIGITAL')",
            (farmer_id,),
        ).lastrowid
        sample_id = db.execute(
            "INSERT INTO soil_samples (appointment_id, sample_code, assigned_lab_id, sample_status) VALUES (?, 'SMP-2026-99101', ?, 'Collected')",
            (appt_digital, lab_id),
        ).lastrowid
        db.commit()

    # Lab incoming_count reflects collected samples before receipt
    # Lab receives sample & uploads PDF (Admin is forbidden from uploading via lab endpoint)
    a_csrf_check = login(client, "+919876600101")
    assert client.post(
        f"/api/lab/samples/{sample_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "admin_blocked.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": a_csrf_check},
    ).status_code == 403

    lab_csrf = login(client, "+919876600103")
    lab_list = client.get("/api/lab/samples").get_json()
    assert lab_list["incoming_count"] >= 1
    assert client.post(
        f"/api/lab/samples/{sample_id}/receive",
        json={},
        headers={"X-CSRF-Token": lab_csrf},
    ).status_code == 200

    res_up1 = client.post(
        f"/api/lab/samples/{sample_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "draft1.pdf"), "notes": "First upload"},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": lab_csrf},
    )
    assert res_up1.status_code == 201
    report_id = res_up1.get_json()["report"]["id"]

    # Farmer cannot download Pending_Review report
    f_csrf = login(client, "+919876600102")
    list_pending = client.get("/api/farmer/reports").get_json()["reports"]
    assert len(list_pending) == 1
    assert list_pending[0]["approval_status"] == "Pending_Review"
    assert list_pending[0]["is_downloadable"] is False
    assert client.get(f"/api/appointments/{appt_digital}/report/download").status_code == 409

    # Admin rejects without reason -> 400; rejects with reason -> 200
    a_csrf = login(client, "+919876600101")
    assert client.post(
        f"/api/admin/reports/{report_id}/reject",
        json={"rejection_reason": ""},
        headers={"X-CSRF-Token": a_csrf},
    ).status_code == 400
    res_rej = client.post(
        f"/api/admin/reports/{report_id}/reject",
        json={"rejection_reason": "Missing pH reading"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_rej.status_code == 200
    assert res_rej.get_json()["approval_status"] == "Rejected"

    # Lab re-uploads corrected PDF
    # Lab receives sample & uploads PDF (Admin is forbidden from uploading via lab endpoint)
    a_csrf_check = login(client, "+919876600101")
    assert client.post(
        f"/api/lab/samples/{sample_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "admin_blocked.pdf")},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": a_csrf_check},
    ).status_code == 403

    lab_csrf = login(client, "+919876600103")
    res_up2 = client.post(
        f"/api/lab/samples/{sample_id}/report",
        data={"file": (io.BytesIO(make_valid_pdf_bytes()), "final.pdf"), "notes": "Corrected"},
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": lab_csrf},
    )
    assert res_up2.status_code == 201
    assert res_up2.get_json()["report"]["approval_status"] == "Pending_Review"

    # Admin approves -> Approved & no dispatch created because DIGITAL
    a_csrf = login(client, "+919876600101")
    res_app = client.post(
        f"/api/admin/reports/{report_id}/approve",
        json={},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_app.status_code == 200
    assert res_app.get_json()["approval_status"] == "Approved"

    with app.app_context():
        db = get_db()
        disp = db.execute("SELECT id FROM report_dispatches WHERE appointment_id = ?", (appt_digital,)).fetchone()
        assert disp is None

    # Farmer can now download and attach report to a consultation for advisor download
    f_csrf = login(client, "+919876600102")
    assert client.get(f"/api/appointments/{appt_digital}/report/download").status_code == 200

    plot_id = client.post(
        "/api/farm/plots",
        json={"plot_name": "Flow Plot", "survey_number": "SY-FL1", "area": 2.0},
        headers={"X-CSRF-Token": f_csrf},
    ).get_json()["plot"]["id"]
    crop_id = client.post(
        "/api/farm/crops",
        json={"plot_id": plot_id, "crop_name": "Ragi", "year": 2026, "season": "Kharif", "quantity_unit": "Quintals"},
        headers={"X-CSRF-Token": f_csrf},
    ).get_json()["crop_id"]
    res_hv = client.post(
        "/api/farm/harvests",
        json={"crop_record_id": crop_id, "harvest_date": "2026-11-01", "total_quantity": 12, "quantity_unit": "Quintals"},
        headers={"X-CSRF-Token": f_csrf},
    )
    assert res_hv.status_code == 201
    harvest_id = res_hv.get_json()["harvest_id"]

    # Oversized pasted_report_text (> 5000 chars) returns 400
    assert client.post(
        "/api/consultations",
        json={
            "harvest_id": harvest_id,
            "category": "Soil Health",
            "subject": "Too long",
            "question_text": "Check length",
            "pasted_report_text": "x" * 5001,
        },
        headers={"X-CSRF-Token": f_csrf},
    ).status_code == 400

    pasted_summary = "pH: 6.4, Nitrogen: 290 kg/ha, Phosphorus: 26 kg/ha, Potassium: 185 kg/ha"
    res_cons = client.post(
        "/api/consultations",
        json={
            "harvest_id": harvest_id,
            "report_id": report_id,
            "pasted_report_text": pasted_summary,
            "category": "Soil Health",
            "subject": "Ragi yield & pH",
            "question_text": "Please review my soil summary.",
        },
        headers={"X-CSRF-Token": f_csrf},
    )
    assert res_cons.status_code == 201
    cid = res_cons.get_json()["consultation_id"]

    # Isolation: Advisor receives harvest + pasted text, has no PDF link, and is blocked from all lab/report endpoints
    create_user(app, "Advisor Flow", "+919876600104", "advisor")
    adv_csrf = login(client, "+919876600104")
    detail = client.get(f"/api/consultations/{cid}").get_json()["consultation"]
    assert detail["crop_name"] == "Ragi"
    assert detail["harvest_id"] == harvest_id
    assert detail["pasted_report_text"] == pasted_summary
    assert detail["report_id"] is None

    assert client.get(f"/api/consultations/{cid}/report/download").status_code == 404
    assert client.get("/api/lab/samples").status_code == 403
    assert client.post(f"/api/lab/samples/{sample_id}/receive", json={}, headers={"X-CSRF-Token": adv_csrf}).status_code == 403
    assert client.get(f"/api/appointments/{appt_digital}/report").status_code == 403
    assert client.get(f"/api/appointments/{appt_digital}/report/download").status_code == 403
    assert client.get("/api/admin/reports/review").status_code == 403


def test_admin_blocked_from_field_collection_while_field_worker_succeeds(client, app):
    """Admin can assign a field worker, cannot log collection (403), and field worker logs collection into lab intake."""
    with app.app_context():
        db = get_db()
        lab_id = db.execute("SELECT id FROM laboratories WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()["id"]
        create_user(app, "Admin Boundary", "+919876600110", "admin")
        farmer_id = create_user(app, "Farmer Boundary", "+919876600111", "farmer")
        fw_id = create_user(app, "Field Worker Boundary", "+919876600112", "field_worker")
        create_user(app, "Lab Boundary", "+919876600113", "lab_staff", assigned_lab_id=lab_id)
        appt_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time, status) VALUES (?, '2 ac', 'Mandya', '2026-12-26', '09:00-12:00', 'Approved')",
            (farmer_id,),
        ).lastrowid
        db.commit()

    # Admin assigns field worker, but is blocked from logging collection
    a_csrf = login(client, "+919876600110")
    res_assign = client.post(
        f"/api/admin/appointments/{appt_id}/assign",
        json={"worker_id": fw_id, "lab_id": lab_id},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_assign.status_code == 200
    visit_id = res_assign.get_json()["visit_id"]

    res_admin_collect = client.post(
        f"/api/field-worker/visits/{visit_id}/collect",
        json={"sampling_depth_cm": 15, "soil_appearance": "Red loam"},
        headers={"X-CSRF-Token": a_csrf},
    )
    assert res_admin_collect.status_code == 403

    # Assigned field worker logs collection -> sample enters lab intake queue
    fw_csrf = login(client, "+919876600112")
    visits_res = client.get("/api/field-worker/visits")
    assert visits_res.status_code == 200
    assert any(v["visit_id"] == visit_id for v in visits_res.get_json()["visits"])

    res_fw_collect = client.post(
        f"/api/field-worker/visits/{visit_id}/collect",
        json={"sampling_depth_cm": 15, "soil_appearance": "Red loam", "survey_number": "SY-111"},
        headers={"X-CSRF-Token": fw_csrf},
    )
    assert res_fw_collect.status_code == 200
    assert res_fw_collect.get_json()["sample_status"] == "In_Transit"

    login(client, "+919876600113")
    lab_res = client.get("/api/lab/samples").get_json()
    assert lab_res["incoming_count"] >= 1


def test_farm_plot_structured_fields_and_gps_validation(client, app):
    """Add Farm Plot accepts hissa_number, hobli, village, landmark, Not Sure soil type, and validates GPS & acreage."""
    create_user(app, "Farmer PlotV5", "+919876600120", "farmer")
    csrf = login(client, "+919876600120")

    # Invalid GPS latitude rejected
    assert client.post(
        "/api/farm/plots",
        json={
            "plot_name": "Bad GPS",
            "survey_number": "101",
            "area": 1.5,
            "district": "Mandya",
            "taluk": "Maddur",
            "hobli": "Koppa",
            "village": "Test Village",
            "gps_latitude": 120.0,
        },
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400

    # Non-positive acreage rejected
    assert client.post(
        "/api/farm/plots",
        json={"plot_name": "Zero Area", "survey_number": "101", "area": 0},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400

    # Invalid PIN code rejected
    assert client.post(
        "/api/farm/plots",
        json={
            "plot_name": "Bad PIN",
            "survey_number": "101",
            "area": 1.5,
            "pincode": "5714",
        },
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400

    res = client.post(
        "/api/farm/plots",
        json={
            "plot_name": "East Sugarcane Plot",
            "survey_number": "142",
            "hissa_number": "2A",
            "area": 2.75,
            "area_unit": "Acres",
            "address_line1": "Mandya-Koppa main road, East block",
            "landmark": "Near canal bridge",
            "village": "Doddarasinakere",
            "hobli": "Koppa",
            "taluk": "Maddur",
            "district": "Mandya",
            "state": "Karnataka",
            "pincode": "571401",
            "soil_type": "Not Sure",
            "gps_latitude": 12.5841,
            "gps_longitude": 77.0432,
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 201
    p = res.get_json()["plot"]
    assert p["hissa_number"] == "2A"
    assert p["address_line1"] == "Mandya-Koppa main road, East block"
    assert p["hobli"] == "Koppa"
    assert p["village"] == "Doddarasinakere"
    assert p["state"] == "Karnataka"
    assert p["pincode"] == "571401"
    assert p["soil_type"] == "Not Sure"
    assert p["gps_latitude"] == 12.5841
    assert p["gps_longitude"] == 77.0432

    listed = client.get("/api/farm/plots").get_json()["plots"]
    assert any(row["id"] == p["id"] and row["village"] == "Doddarasinakere" for row in listed)


def test_reverse_geocode_mapping_caching_and_error_handling(client, app, monkeypatch):
    """Reverse geocoding validates coordinates, maps Nominatim fields accurately, caches, and handles upstream failure."""
    from app.services import geocoding_service

    geocoding_service.clear_cache()

    # Unit check: careful mapping & invalid postcode ignored
    mapped, detected = geocoding_service.map_nominatim_address({
        "road": "Mandya-Koppa Road",
        "amenity": "Government Primary School",
        "village": "Doddarasinakere",
        "county": "Maddur Taluk",
        "state_district": "Mandya",
        "state": "Karnataka",
        "postcode": "571422",
    })
    assert mapped["address_line1"] == "Mandya-Koppa Road"
    assert mapped["landmark"] == "Government Primary School"
    assert mapped["village"] == "Doddarasinakere"
    assert mapped["hobli"] == ""
    assert mapped["taluk"] == "Maddur Taluk"
    assert mapped["district"] == "Mandya"
    assert mapped["state"] == "Karnataka"
    assert mapped["pincode"] == "571422"
    assert "hobli" not in detected

    mapped_partial, _ = geocoding_service.map_nominatim_address({"state": "Karnataka", "postcode": "57"})
    assert mapped_partial["pincode"] == ""
    assert mapped_partial["village"] == ""

    create_user(app, "Farmer Geo", "+919876600125", "farmer")
    csrf = login(client, "+919876600125")

    # Invalid coordinates rejected
    assert client.post(
        "/api/farm/reverse-geocode",
        json={"latitude": 999, "longitude": 77.0},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400
    assert client.post(
        "/api/farm/reverse-geocode",
        json={"latitude": 12.5},
        headers={"X-CSRF-Token": csrf},
    ).status_code == 400

    calls = {"count": 0}

    def fake_fetch(lat, lng, base_url=None, timeout=6):
        calls["count"] += 1
        return {
            "display_name": "Doddarasinakere, Maddur, Mandya, Karnataka, 571422, India",
            "address": {
                "road": "Canal Bank Road",
                "village": "Doddarasinakere",
                "county": "Maddur",
                "state_district": "Mandya",
                "state": "Karnataka",
                "postcode": "571422",
            },
        }

    monkeypatch.setattr(geocoding_service, "_fetch_nominatim_json", fake_fetch)

    res1 = client.post(
        "/api/farm/reverse-geocode",
        json={"latitude": 12.5841, "longitude": 77.0432},
        headers={"X-CSRF-Token": csrf},
    )
    assert res1.status_code == 200
    body1 = res1.get_json()
    assert body1["cached"] is False
    assert body1["address"]["village"] == "Doddarasinakere"
    assert body1["address"]["district"] == "Mandya"
    assert body1["address"]["state"] == "Karnataka"
    assert body1["address"]["pincode"] == "571422"
    assert "OpenStreetMap" in body1["attribution"]

    # Second request hits rounded-coordinate cache
    res2 = client.post(
        "/api/farm/reverse-geocode",
        json={"latitude": 12.58412, "longitude": 77.04321},
        headers={"X-CSRF-Token": csrf},
    )
    assert res2.status_code == 200
    assert res2.get_json()["cached"] is True
    assert calls["count"] == 1

    # Upstream failure returns 502 with helpful fallback message
    def failing_fetch(lat, lng, base_url=None, timeout=6):
        raise geocoding_service.GeocodingError("timeout")

    monkeypatch.setattr(geocoding_service, "_fetch_nominatim_json", failing_fetch)
    res_fail = client.post(
        "/api/farm/reverse-geocode",
        json={"latitude": 13.0, "longitude": 76.0},
        headers={"X-CSRF-Token": csrf},
    )
    assert res_fail.status_code == 502
    assert res_fail.get_json()["error"]["code"] == "GEOCODING_UNAVAILABLE"


def test_consultation_optional_pdf_attachment_and_isolation(client, app):
    """Consultations support text-only, PDF-only, both, or neither, with strict access isolation."""
    f1_id = create_user(app, "Farmer PDF1", "+919876600131", "farmer")
    create_user(app, "Farmer PDF2", "+919876600132", "farmer")
    adv1_id = create_user(app, "Advisor PDF1", "+919876600133", "advisor")
    create_user(app, "Advisor PDF2", "+919876600134", "advisor")

    f1_csrf = login(client, "+919876600131")
    plot_id = client.post(
        "/api/farm/plots",
        json={"plot_name": "PDF Plot", "survey_number": "SY-P1", "area": 2.0},
        headers={"X-CSRF-Token": f1_csrf},
    ).get_json()["plot"]["id"]
    crop_id = client.post(
        "/api/farm/crops",
        json={"plot_id": plot_id, "crop_name": "Paddy", "year": 2026, "season": "Kharif", "quantity_unit": "Quintals"},
        headers={"X-CSRF-Token": f1_csrf},
    ).get_json()["crop_id"]
    harvest_id = client.post(
        "/api/farm/harvests",
        json={"crop_record_id": crop_id, "harvest_date": "2026-11-10", "total_quantity": 10, "quantity_unit": "Quintals"},
        headers={"X-CSRF-Token": f1_csrf},
    ).get_json()["harvest_id"]

    # 1. Neither pasted text nor PDF
    r_neither = client.post(
        "/api/consultations",
        json={"harvest_id": harvest_id, "category": "Soil Health", "subject": "Neither", "question_text": "General query"},
        headers={"X-CSRF-Token": f1_csrf},
    )
    assert r_neither.status_code == 201
    assert r_neither.get_json()["attachment_filename"] is None

    # 2. Pasted text only
    r_text = client.post(
        "/api/consultations",
        json={
            "harvest_id": harvest_id,
            "category": "Soil Health",
            "subject": "Text only",
            "question_text": "See values",
            "pasted_report_text": "pH 6.5, N 300",
        },
        headers={"X-CSRF-Token": f1_csrf},
    )
    assert r_text.status_code == 201

    # 3. PDF only (multipart)
    r_pdf = client.post(
        "/api/consultations",
        data={
            "harvest_id": str(harvest_id),
            "category": "Soil Health",
            "subject": "PDF only",
            "question_text": "Please check PDF",
            "file": (io.BytesIO(make_valid_pdf_bytes()), "downloaded_report.pdf"),
        },
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": f1_csrf},
    )
    assert r_pdf.status_code == 201
    assert r_pdf.get_json()["attachment_filename"] == "downloaded_report.pdf"

    # 4. Both text and PDF
    r_both = client.post(
        "/api/consultations",
        data={
            "harvest_id": str(harvest_id),
            "category": "Soil Health",
            "subject": "Both text and PDF",
            "question_text": "Check both",
            "pasted_report_text": "pH 6.7, K 180",
            "file": (io.BytesIO(make_valid_pdf_bytes()), "my_soil_report.pdf"),
        },
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": f1_csrf},
    )
    assert r_both.status_code == 201
    cid_both = r_both.get_json()["consultation_id"]

    # Invalid PDF rejected (non-PDF signature & wrong extension)
    assert client.post(
        "/api/consultations",
        data={
            "harvest_id": str(harvest_id),
            "category": "Soil Health",
            "subject": "Bad file",
            "question_text": "Oops",
            "file": (io.BytesIO(b"not a pdf"), "fake.pdf"),
        },
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 400
    assert client.post(
        "/api/consultations",
        data={
            "harvest_id": str(harvest_id),
            "category": "Soil Health",
            "subject": "Wrong ext",
            "question_text": "Oops",
            "file": (io.BytesIO(make_valid_pdf_bytes()), "note.txt"),
        },
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 400

    # Oversized PDF (> 10 MB) rejected
    assert client.post(
        "/api/consultations",
        data={
            "harvest_id": str(harvest_id),
            "category": "Soil Health",
            "subject": "Huge PDF",
            "question_text": "Too big",
            "file": (io.BytesIO(b"%PDF-1.4\n" + b"0" * (10 * 1024 * 1024 + 50) + b"\n%%EOF"), "huge.pdf"),
        },
        content_type="multipart/form-data",
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 400

    # Owner farmer can view attachment
    assert client.get(f"/api/consultations/{cid_both}/attachment").status_code == 200

    # Another farmer cannot access attachment (403)
    login(client, "+919876600132")
    assert client.get(f"/api/consultations/{cid_both}/attachment").status_code == 403

    # Advisor 1 replies -> becomes assigned advisor and can access attachment
    adv1_csrf = login(client, "+919876600133")
    assert client.post(
        f"/api/consultations/{cid_both}/messages",
        json={"message_text": "Reviewed your report."},
        headers={"X-CSRF-Token": adv1_csrf},
    ).status_code == 201
    assert client.get(f"/api/consultations/{cid_both}/attachment").status_code == 200
    detail = client.get(f"/api/consultations/{cid_both}").get_json()["consultation"]
    assert detail["pasted_report_text"] == "pH 6.7, K 180"
    assert detail["attachment_filename"] == "my_soil_report.pdf"

    # Unrelated Advisor 2 cannot access Advisor 1's assigned consultation attachment (403)
    login(client, "+919876600134")
    assert client.get(f"/api/consultations/{cid_both}/attachment").status_code == 403
