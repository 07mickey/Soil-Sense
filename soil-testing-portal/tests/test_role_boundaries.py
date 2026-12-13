"""Cross-role authority boundary and Operator Service Desk workflow tests."""


def _csrf(client):
    return client.get("/api/auth/csrf-token").get_json()["csrf_token"]


def _login(client, phone, password="StrongPassword123"):
    csrf = _csrf(client)
    res = client.post(
        "/api/auth/login",
        json={"phone": phone, "password": password},
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 200, res.get_data(as_text=True)
    return res.get_json()["csrf_token"]


def test_operator_assisted_workflow_enters_pending_admin_review(tmp_path):
    from werkzeug.security import generate_password_hash
    from app import create_app
    from app.db import get_db, init_db

    db_path = str(tmp_path / "roles_test.db")
    app = create_app({"TESTING": True, "DATABASE": db_path})
    pw_hash = generate_password_hash("StrongPassword123")
    with app.app_context():
        init_db()
        db = get_db()
        with db:
            db.execute(
                "INSERT INTO users (name, phone, password_hash, role, account_status) VALUES (?, ?, ?, 'operator', 'ACTIVE')",
                ("Op One", "+919700000001", pw_hash),
            )
            db.execute(
                "INSERT INTO users (name, phone, password_hash, role, account_status) VALUES (?, ?, ?, 'operator', 'ACTIVE')",
                ("Op Two", "+919700000002", pw_hash),
            )
            db.execute(
                "INSERT INTO users (name, phone, password_hash, role, account_status) VALUES (?, ?, ?, 'admin', 'ACTIVE')",
                ("Admin User", "+919700000003", pw_hash),
            )

    client = app.test_client()
    op1_csrf = _login(client, "+919700000001")

    # 1. Assisted farmer registration creates UNCLAIMED account
    reg = client.post(
        "/api/operator/farmers",
        json={"name": "Walkin Farmer", "phone": "+919700000010", "preferred_language": "kn"},
        headers={"X-CSRF-Token": op1_csrf},
    )
    assert reg.status_code == 201
    farmer_id = reg.get_json()["farmer"]["id"]
    assert reg.get_json()["farmer"]["account_status"] == "UNCLAIMED"

    # 2. Search by name works
    search = client.get("/api/operator/farmers/search?q=Walkin")
    assert search.status_code == 200
    assert search.get_json()["farmers"][0]["id"] == farmer_id

    # 3. Assisted farm plot creation works
    plot_res = client.post(
        f"/api/operator/farmers/{farmer_id}/plots",
        json={"plot_name": "East Plot", "survey_number": "SY-42", "area": 2.5},
        headers={"X-CSRF-Token": op1_csrf},
    )
    assert plot_res.status_code == 201
    plot_id = plot_res.get_json()["plot_id"]

    # 4. Assisted soil-testing request MUST enter 'Pending' (never auto-approved)
    req_res = client.post(
        "/api/operator/appointments",
        json={
            "farmer_id": farmer_id,
            "plot_id": plot_id,
            "address": "East Road, Mandya",
            "report_delivery_preference": "DIGITAL",
        },
        headers={"X-CSRF-Token": op1_csrf},
    )
    assert req_res.status_code == 201, req_res.get_data(as_text=True)
    body = req_res.get_json()
    assert body["appointment_status"] == "Pending"
    appt_id = body["appointment_id"]

    with app.app_context():
        db = get_db()
        appt = db.execute("SELECT status, report_delivery_preference FROM appointments WHERE id = ?", (appt_id,)).fetchone()
        visit = db.execute("SELECT id FROM field_visits WHERE appointment_id = ?", (appt_id,)).fetchone()
        assert appt["status"] == "Pending"
        assert appt["report_delivery_preference"] == "DIGITAL"
        assert visit is None, "Operator must NOT auto-schedule field visits!"

    # 5. Audit logs are scoped to the acting operator
    op1_logs = client.get("/api/operator/audit-logs").get_json()["logs"]
    assert len(op1_logs) == 3

    _login(client, "+919700000002")
    op2_logs = client.get("/api/operator/audit-logs").get_json()["logs"]
    assert len(op2_logs) == 0, "Operator Two must not see Operator One's audit logs"

    # Admin sees all operator logs
    _login(client, "+919700000003")
    admin_logs = client.get("/api/operator/audit-logs").get_json()["logs"]
    assert len(admin_logs) == 3
