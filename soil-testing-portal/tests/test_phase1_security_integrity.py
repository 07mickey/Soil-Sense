import logging
import os
import sys
import tempfile
from datetime import date, timedelta
import pytest
from werkzeug.security import generate_password_hash

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.db import get_db, init_db
from scripts.seed_demo_accounts import seed_demo_accounts, PROD_DB_PATH


@pytest.fixture
def app_and_db():
    with tempfile.TemporaryDirectory() as temp_dir:
        db_path = os.path.join(temp_dir, "test_phase1.db")
        app = create_app({
            "TESTING": True,
            "DATABASE": db_path,
            "SECRET_KEY": "test-phase1-secret-key",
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


def create_user(app, name, phone, role="farmer", assigned_lab_id=None, account_status="ACTIVE"):
    with app.app_context():
        db = get_db()
        cur = db.execute(
            """
            INSERT INTO users (name, phone, password_hash, role, account_status, assigned_lab_id)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (name, phone, generate_password_hash("Password123"), role, account_status, assigned_lab_id),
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


def create_appointment(client, csrf):
    future_date = (date.today() + timedelta(days=3)).isoformat()
    res = client.post(
        "/api/appointments",
        json={
            "land_details": "3 acres red loam",
            "address": "Survey 10, Mandya",
            "preferred_date": future_date,
            "preferred_time": "09:00-12:00",
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 201
    return res.get_json()["appointment"]["id"]


def test_cross_laboratory_and_missing_lab_isolation(client, app):
    create_user(app, "Farmer LabIso", "+919876500001", role="farmer")
    create_user(app, "Lab1 Analyst", "+919876500002", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Lab2 Analyst", "+919876500003", role="lab_staff", assigned_lab_id=2)
    create_user(app, "Unassigned Lab", "+919876500004", role="lab_staff", assigned_lab_id=None)
    create_user(app, "Admin AllLabs", "+919876500005", role="admin")

    f_csrf = login(client, "+919876500001")
    appt_id = create_appointment(client, f_csrf)
    with app.app_context():
        db = get_db()
        sample = db.execute("SELECT id, sample_code, assigned_lab_id FROM soil_samples WHERE appointment_id = ?", (appt_id,)).fetchone()
        sample_id = sample["id"]
        sample_code = sample["sample_code"]
        assert sample["assigned_lab_id"] == 1

    # Unassigned lab staff denied everywhere
    login(client, "+919876500004")
    assert client.get("/api/lab/samples").status_code == 403
    assert client.get(f"/api/tracking/appointment/{appt_id}").status_code == 403
    assert client.get(f"/api/tracking/sample/{sample_code}").status_code == 403
    u_csrf = get_csrf(client)
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": u_csrf}).status_code == 403

    # Lab 2 staff cannot see or mutate Lab 1 sample
    l2_csrf = login(client, "+919876500003")
    res_l2_list = client.get("/api/lab/samples")
    assert res_l2_list.status_code == 200
    assert all(s["sample_id"] != sample_id for s in res_l2_list.get_json()["samples"])
    assert client.get(f"/api/tracking/appointment/{appt_id}").status_code == 403
    assert client.get(f"/api/tracking/sample/{sample_code}").status_code == 403
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l2_csrf}).status_code == 403
    assert client.post(f"/api/lab/samples/{sample_id}/start-test", headers={"X-CSRF-Token": l2_csrf}).status_code == 403
    assert client.put(f"/api/lab/samples/{sample_id}/eta", json={"date_start": "2026-12-20"}, headers={"X-CSRF-Token": l2_csrf}).status_code == 403
    assert client.post(
        f"/api/lab/samples/{sample_id}/assay",
        json={"ph_value": 6.5, "ec_ds_m": 0.4, "organic_carbon_pct": 0.6, "nitrogen_kg_ha": 300, "phosphorus_kg_ha": 25, "potassium_kg_ha": 200},
        headers={"X-CSRF-Token": l2_csrf},
    ).status_code == 403

    # Lab 1 staff succeeds and creates assay; Lab 2 cannot authorize it
    l1_csrf = login(client, "+919876500002")
    assert client.get(f"/api/tracking/appointment/{appt_id}").status_code == 200
    assert client.post(f"/api/lab/samples/{sample_id}/receive", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    assert client.post(f"/api/lab/samples/{sample_id}/start-test", headers={"X-CSRF-Token": l1_csrf}).status_code == 200
    res_assay = client.post(
        f"/api/lab/samples/{sample_id}/assay",
        json={"ph_value": 6.5, "ec_ds_m": 0.4, "organic_carbon_pct": 0.6, "nitrogen_kg_ha": 300, "phosphorus_kg_ha": 25, "potassium_kg_ha": 200},
        headers={"X-CSRF-Token": l1_csrf},
    )
    assert res_assay.status_code == 201
    assay_id = res_assay.get_json()["assay_id"]

    l2_csrf = login(client, "+919876500003")
    assert client.post(f"/api/lab/assays/{assay_id}/authorize", headers={"X-CSRF-Token": l2_csrf}).status_code == 403

    # Admin can access across all labs
    a_csrf = login(client, "+919876500005")
    assert client.get("/api/lab/samples").status_code == 200
    assert client.post(f"/api/lab/assays/{assay_id}/authorize", headers={"X-CSRF-Token": a_csrf}).status_code == 200


def test_consultation_permissions_and_resource_ownership(client, app):
    f1_id = create_user(app, "Farmer One", "+919876500011", role="farmer")
    f2_id = create_user(app, "Farmer Two", "+919876500012", role="farmer")
    create_user(app, "Worker Cons", "+919876500013", role="field_worker")
    create_user(app, "Lab Cons", "+919876500014", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Op Cons", "+919876500015", role="operator")
    create_user(app, "Adv Cons", "+919876500016", role="advisor")

    with app.app_context():
        db = get_db()
        p2_id = db.execute(
            "INSERT INTO farm_plots (farmer_id, plot_name, survey_number, area) VALUES (?, 'F2 Plot', 'SY-2', 2.0)",
            (f2_id,),
        ).lastrowid
        appt2_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time) VALUES (?, 'F2 land', 'Addr', '2026-12-20', '09:00-12:00')",
            (f2_id,),
        ).lastrowid
        rep2_id = db.execute(
            "INSERT INTO reports (appointment_id, file_path, original_filename, file_size_bytes, checksum_sha256, uploaded_by) VALUES (?, 'r2.pdf', 'r2.pdf', 1024, 'abc', ?)",
            (appt2_id, f2_id),
        ).lastrowid
        p1_id = db.execute(
            "INSERT INTO farm_plots (farmer_id, plot_name, survey_number, area) VALUES (?, 'F1 Plot', 'SY-1', 2.0)",
            (f1_id,),
        ).lastrowid
        c1_id = db.execute(
            "INSERT INTO crop_records (farmer_id, plot_id, crop_name, year, season) VALUES (?, ?, 'Paddy', 2026, 'Kharif')",
            (f1_id, p1_id),
        ).lastrowid
        h1_id = db.execute(
            "INSERT INTO harvest_records (crop_record_id, harvest_date, total_quantity, quantity_unit) VALUES (?, '2026-10-10', 20.0, 'Quintals')",
            (c1_id,),
        ).lastrowid
        c2_id = db.execute(
            "INSERT INTO crop_records (farmer_id, plot_id, crop_name, year, season) VALUES (?, ?, 'Ragi', 2026, 'Kharif')",
            (f2_id, p2_id),
        ).lastrowid
        h2_id = db.execute(
            "INSERT INTO harvest_records (crop_record_id, harvest_date, total_quantity, quantity_unit) VALUES (?, '2026-10-10', 10.0, 'Quintals')",
            (c2_id,),
        ).lastrowid
        db.commit()

    f1_csrf = login(client, "+919876500011")
    # Missing harvest_id -> 400; foreign harvest_id -> 403
    assert client.post(
        "/api/consultations",
        json={"subject": "No harvest", "question_text": "Help"},
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 400
    assert client.post(
        "/api/consultations",
        json={"subject": "Foreign harvest", "question_text": "Help", "harvest_id": h2_id},
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 403
    # Farmer 1 cannot link Farmer 2's plot
    assert client.post(
        "/api/consultations",
        json={"subject": "Foreign plot", "question_text": "Help", "harvest_id": h1_id, "plot_id": p2_id},
        headers={"X-CSRF-Token": f1_csrf},
    ).status_code == 403

    res_ok = client.post(
        "/api/consultations",
        json={"subject": "Paddy question", "question_text": "When to apply urea?", "harvest_id": h1_id},
        headers={"X-CSRF-Token": f1_csrf},
    )
    assert res_ok.status_code == 201
    cid = res_ok.get_json()["consultation_id"]

    # Non-advisor/non-owner roles denied
    for phone in ("+919876500012", "+919876500013", "+919876500014", "+919876500015"):
        csrf = login(client, phone)
        if phone != "+919876500012":
            assert client.get("/api/consultations").status_code == 403
            assert client.post("/api/consultations", json={"subject": "S", "question_text": "Q"}, headers={"X-CSRF-Token": csrf}).status_code == 403
        assert client.get(f"/api/consultations/{cid}").status_code == 403
        assert client.post(f"/api/consultations/{cid}/messages", json={"message_text": "Hi"}, headers={"X-CSRF-Token": csrf}).status_code == 403
        assert client.post(f"/api/consultations/{cid}/close", headers={"X-CSRF-Token": csrf}).status_code == 403

    # Advisor can access and reply
    adv_csrf = login(client, "+919876500016")
    assert client.get("/api/consultations").status_code == 200
    assert client.post(f"/api/consultations/{cid}/messages", json={"message_text": "Apply in split doses."}, headers={"X-CSRF-Token": adv_csrf}).status_code == 201


def test_dispatch_permissions_restricted_to_admin_and_operator(client, app):
    f_id = create_user(app, "Farmer Disp", "+919876500021", role="farmer")
    create_user(app, "Worker Disp", "+919876500022", role="field_worker")
    create_user(app, "Lab Disp", "+919876500023", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Advisor Disp", "+919876500024", role="advisor")
    create_user(app, "Operator Disp", "+919876500025", role="operator")

    with app.app_context():
        db = get_db()
        appt_id = db.execute(
            "INSERT INTO appointments (farmer_id, land_details, address, preferred_date, preferred_time) VALUES (?, 'Land', 'Addr', '2026-12-20', '09:00-12:00')",
            (f_id,),
        ).lastrowid
        disp_id = db.execute(
            "INSERT INTO report_dispatches (appointment_id, recipient_name, recipient_phone, delivery_address_snapshot, dispatch_status) VALUES (?, 'Farmer Disp', '+919876500021', '{}', 'Queued')",
            (appt_id,),
        ).lastrowid
        db.commit()

    for phone in ("+919876500021", "+919876500022", "+919876500023", "+919876500024"):
        csrf = login(client, phone)
        assert client.get("/api/dispatch/queue").status_code == 403
        assert client.post(f"/api/dispatch/{disp_id}/print", headers={"X-CSRF-Token": csrf}).status_code == 403
        assert client.post(f"/api/dispatch/{disp_id}/dispatch", json={"tracking_number": "EK123456789IN"}, headers={"X-CSRF-Token": csrf}).status_code == 403
        assert client.post(f"/api/dispatch/{disp_id}/deliver", headers={"X-CSRF-Token": csrf}).status_code == 403

    op_csrf = login(client, "+919876500025")
    assert client.get("/api/dispatch/queue").status_code == 200
    assert client.post(f"/api/dispatch/{disp_id}/print", headers={"X-CSRF-Token": op_csrf}).status_code == 200


def test_farm_ownership_and_appointment_foreign_ids(client, app):
    f1_id = create_user(app, "Farmer A", "+919876500031", role="farmer")
    f2_id = create_user(app, "Farmer B", "+919876500032", role="farmer")
    create_user(app, "Worker Farm", "+919876500033", role="field_worker")
    create_user(app, "Lab Farm", "+919876500034", role="lab_staff", assigned_lab_id=1)
    create_user(app, "Advisor Farm", "+919876500035", role="advisor")

    with app.app_context():
        db = get_db()
        p1_id = db.execute(
            "INSERT INTO farm_plots (farmer_id, plot_name, survey_number, area) VALUES (?, 'A Plot', 'SY-A', 1.5)",
            (f1_id,),
        ).lastrowid
        p2_id = db.execute(
            "INSERT INTO farm_plots (farmer_id, plot_name, survey_number, area) VALUES (?, 'B Plot', 'SY-B', 2.5)",
            (f2_id,),
        ).lastrowid
        addr2_id = db.execute(
            """
            INSERT INTO farmer_delivery_addresses (farmer_id, recipient_name, recipient_phone, house_details, street_or_village, taluk, district, state, pincode)
            VALUES (?, 'Farmer B', '+919876500032', 'H2', 'Vill', 'Taluk', 'Mandya', 'Karnataka', '571401')
            """,
            (f2_id,),
        ).lastrowid
        db.commit()

    # Non-owners and non-admin/operator staff cannot update or delete Farmer A's plot
    for phone in ("+919876500032", "+919876500033", "+919876500034", "+919876500035"):
        csrf = login(client, phone)
        assert client.put(f"/api/farm/plots/{p1_id}", json={"plot_name": "Hacked"}, headers={"X-CSRF-Token": csrf}).status_code == 403
        assert client.delete(f"/api/farm/plots/{p1_id}", headers={"X-CSRF-Token": csrf}).status_code == 403

    # Farmer A cannot link Farmer B's plot or delivery address to appointment
    f1_csrf = login(client, "+919876500031")
    future_date = (date.today() + timedelta(days=2)).isoformat()
    base_payload = {
        "land_details": "1.5 acres paddy",
        "address": "Mandya",
        "preferred_date": future_date,
        "preferred_time": "09:00-12:00",
    }
    assert client.post("/api/appointments", json={**base_payload, "plot_id": p2_id}, headers={"X-CSRF-Token": f1_csrf}).status_code == 403
    assert client.post("/api/appointments", json={**base_payload, "delivery_address_id": addr2_id}, headers={"X-CSRF-Token": f1_csrf}).status_code == 403
    assert client.post("/api/appointments", json={**base_payload, "plot_id": 999999}, headers={"X-CSRF-Token": f1_csrf}).status_code == 404
    assert client.post("/api/appointments", json={**base_payload, "plot_id": "abc"}, headers={"X-CSRF-Token": f1_csrf}).status_code == 400


def test_malformed_json_csrf_payloads_do_not_500(client):
    get_csrf(client)
    for raw in ("[]", '"hello"', "123", "{malformed-json"):
        res = client.post("/api/auth/login", data=raw, content_type="application/json")
        assert res.status_code == 403
        assert res.get_json()["error"]["code"] == "CSRF_ERROR"


def test_production_secret_and_otp_safeguards(caplog):
    with pytest.raises(RuntimeError):
        create_app({"PRODUCTION": True})

    with pytest.raises(RuntimeError):
        create_app({"PRODUCTION": True, "SECRET_KEY": "dev-secret-key-change-in-production"})

    with tempfile.TemporaryDirectory() as temp_dir:
        db_path = os.path.join(temp_dir, "test_prod.db")
        prod_app = create_app({
            "PRODUCTION": True,
            "TESTING": True,
            "DATABASE": db_path,
            "SECRET_KEY": "real-production-secret-key-xyz",
        })
        assert prod_app.config["DEMO_MODE"] is False
        assert prod_app.config["SESSION_COOKIE_SECURE"] is True

        with prod_app.app_context():
            init_db()
            db = get_db()
            db.execute(
                "INSERT INTO users (name, phone, password_hash, role, account_status) VALUES ('Unclaimed F', '+919876500040', 'hash', 'farmer', 'UNCLAIMED')"
            )
            db.commit()

        c = prod_app.test_client()
        csrf = c.get("/api/auth/csrf-token", base_url="https://localhost").get_json()["csrf_token"]
        caplog.set_level(logging.INFO)

        # Without SMS_PROVIDER configured, production must return 503 and not claim SMS sent or log OTP
        res_no_sms = c.post(
            "/api/auth/claim/initiate",
            base_url="https://localhost",
            json={"phone": "+919876500040"},
            headers={"X-CSRF-Token": csrf},
        )
        assert res_no_sms.status_code == 503
        assert "SMS_NOT_CONFIGURED" == res_no_sms.get_json()["error"]["code"]

        # With SMS_PROVIDER configured, production logs without plaintext OTP and omits otp_preview
        prod_app.config["SMS_PROVIDER"] = "twilio"
        res_sms = c.post(
            "/api/auth/claim/initiate",
            base_url="https://localhost",
            json={"phone": "+919876500040"},
            headers={"X-CSRF-Token": csrf},
        )
        assert res_sms.status_code == 200
        body = res_sms.get_json()
        assert "otp_preview" not in body
        assert "MOCK" not in caplog.text


def test_seed_demo_accounts_updates_assigned_lab_and_isolates_prod_db():
    with pytest.raises(RuntimeError):
        seed_demo_accounts(PROD_DB_PATH)

    with tempfile.TemporaryDirectory() as temp_dir:
        demo_db = os.path.join(temp_dir, "demo.db")
        app = create_app({"TESTING": True, "DATABASE": demo_db, "SECRET_KEY": "demo-test"})
        with app.app_context():
            init_db()
            db = get_db()
            # Insert pre-existing lab_staff without assigned_lab_id
            db.execute(
                "INSERT INTO users (id, name, phone, password_hash, role, account_status, assigned_lab_id) VALUES (5, 'Old', '+919999000005', 'x', 'lab_staff', 'ACTIVE', NULL)"
            )
            db.commit()

        seed_demo_accounts(demo_db)

        with app.app_context():
            row = get_db().execute("SELECT assigned_lab_id FROM users WHERE phone = '+919999000005'").fetchone()
            assert row["assigned_lab_id"] == 1
