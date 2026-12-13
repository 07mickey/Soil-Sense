import os
import uuid
from datetime import datetime, timezone
from flask import Blueprint, current_app, g, jsonify, request, send_file

from app.auth import login_required, farmer_required, error_response
from app.db import get_db

consultations_bp = Blueprint("consultations", __name__, url_prefix="/api/consultations")
MAX_CONSULTATION_PDF_BYTES = 10 * 1024 * 1024
ALLOWED_PDF_MIMES = ("application/pdf", "application/x-pdf", "application/octet-stream", "")


def get_consultation_attachments_dir():
    """Returns a private vault directory separate from laboratory reports and static files."""
    folder = current_app.config.get("CONSULTATION_UPLOAD_FOLDER") or os.path.join(
        current_app.instance_path, "consultation_attachments"
    )
    os.makedirs(folder, exist_ok=True)
    return folder


def _save_consultation_pdf(uploaded_file):
    """Validates and stores a farmer-uploaded consultation PDF under a UUID4 filename."""
    raw_name = os.path.basename(str(uploaded_file.filename or "")).strip()
    if not raw_name or not raw_name.lower().endswith(".pdf"):
        return None, error_response("VALIDATION_ERROR", "Only PDF files (.pdf extension) are accepted.", 400, {"field": "file"})

    mime = (uploaded_file.content_type or "").split(";")[0].strip().lower()
    if mime not in ALLOWED_PDF_MIMES:
        return None, error_response("VALIDATION_ERROR", "Uploaded file must be a valid PDF.", 400, {"field": "file"})

    content = uploaded_file.read(MAX_CONSULTATION_PDF_BYTES + 1)
    if not content:
        return None, error_response("VALIDATION_ERROR", "Uploaded PDF file is empty.", 400, {"field": "file"})
    if len(content) > MAX_CONSULTATION_PDF_BYTES:
        return None, error_response("VALIDATION_ERROR", "PDF file exceeds the 10 MB size limit.", 400, {"field": "file"})
    if not content.startswith(b"%PDF-") or b"%%EOF" not in content[-2048:]:
        return None, error_response("VALIDATION_ERROR", "Uploaded file is not a valid PDF document.", 400, {"field": "file"})

    safe_display_name = raw_name.replace("\r", "").replace("\n", "")[:160]
    storage_filename = f"{uuid.uuid4().hex}.pdf"
    target_dir = get_consultation_attachments_dir()
    target_path = os.path.join(target_dir, storage_filename)
    with open(target_path, "wb") as f:
        f.write(content)

    return {
        "original_filename": safe_display_name,
        "storage_filename": storage_filename,
        "file_size_bytes": len(content),
        "target_path": target_path,
    }, None


def _check_consultation_access(user, consultation):
    """Only the owning farmer, an advisor, or an administrator may access a consultation."""
    if user["role"] in ("advisor", "admin"):
        return None
    if user["role"] == "farmer" and consultation["farmer_id"] == user["id"]:
        return None
    return error_response("FORBIDDEN", "Unauthorized access to consultation.", 403)

VALID_CATEGORIES = (
    "Crop Recommendation",
    "Soil Health",
    "Pest Control",
    "Fertilizer Application",
    "Irrigation",
    "General Advice",
)
VALID_STATUSES = ("OPEN", "IN_REVIEW", "ANSWERED", "CLOSED")


@consultations_bp.route("", methods=["GET"])
@login_required
def list_consultations():
    """
    Lists expert consultations:
    - Farmers see their own submitted questions.
    - Advisors & admins see the advisory queue with optional status filter.
    """
    user = g.current_user
    db = get_db()
    status_filter = request.args.get("status")

    where_clauses = []
    params = []

    if user["role"] == "farmer":
        where_clauses.append("c.farmer_id = ?")
        params.append(user["id"])
    elif user["role"] in ("advisor", "admin"):
        pass
    else:
        return error_response("FORBIDDEN", "Consultation queue access restricted to farmers, advisors, and administrators.", 403)

    if status_filter:
        if status_filter not in VALID_STATUSES:
            return error_response("VALIDATION_ERROR", f"Invalid status filter. Allowed: {', '.join(VALID_STATUSES)}", 400)
        where_clauses.append("c.status = ?")
        params.append(status_filter)

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    sql = f"""
        SELECT c.id, c.farmer_id, u.name AS farmer_name, u.phone AS farmer_phone,
               c.category, c.subject, c.question_text, c.status,
               c.assigned_advisor_id, adv.name AS advisor_name,
               c.plot_id, p.plot_name,
               c.harvest_id, h.harvest_date, h.total_quantity AS harvest_quantity,
               h.quantity_unit AS harvest_unit, h.quality_grade AS harvest_grade,
               cr.crop_name, cr.variety AS crop_variety,
               c.pasted_report_text,
               c.attachment_filename, c.attachment_size_bytes,
               c.created_at, c.updated_at
        FROM expert_consultations c
        JOIN users u ON c.farmer_id = u.id
        LEFT JOIN users adv ON c.assigned_advisor_id = adv.id
        LEFT JOIN farm_plots p ON c.plot_id = p.id
        LEFT JOIN harvest_records h ON c.harvest_id = h.id
        LEFT JOIN crop_records cr ON h.crop_record_id = cr.id
        {where_sql}
        ORDER BY CASE c.status WHEN 'OPEN' THEN 1 WHEN 'IN_REVIEW' THEN 2 WHEN 'ANSWERED' THEN 3 ELSE 4 END,
                 c.updated_at DESC
    """
    rows = db.execute(sql, params).fetchall()

    return jsonify({"status": "success", "count": len(rows), "consultations": [dict(r) for r in rows]}), 200


@consultations_bp.route("", methods=["POST"])
@farmer_required
def create_consultation():
    """
    Farmer submits a new agricultural query to an expert.
    """
    user = g.current_user
    is_multipart = bool(request.content_type and "multipart/form-data" in request.content_type.lower())
    if is_multipart:
        data = request.form
    else:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            data = {}

    subject = str(data.get("subject") or "").strip()
    category = str(data.get("category") or "General Advice").strip()
    question_text = str(data.get("question_text") or "").strip()
    harvest_id = data.get("harvest_id")
    plot_id = data.get("plot_id")
    pasted_report_text = str(data.get("pasted_report_text") or "").strip()

    if len(pasted_report_text) > 5000:
        return error_response(
            "VALIDATION_ERROR",
            "Pasted soil report text must be 5000 characters or fewer.",
            400,
            {"field": "pasted_report_text"},
        )

    if not subject:
        return error_response("VALIDATION_ERROR", "Subject is required.", 400, {"field": "subject"})
    if not question_text:
        return error_response("VALIDATION_ERROR", "Question details are required.", 400, {"field": "question_text"})
    if category not in VALID_CATEGORIES:
        return error_response("VALIDATION_ERROR", f"Invalid category. Allowed: {', '.join(VALID_CATEGORIES)}", 400)
    if harvest_id is None or harvest_id == "":
        return error_response("VALIDATION_ERROR", "Please select a harvest before asking a question.", 400, {"field": "harvest_id"})

    try:
        harvest_id = int(harvest_id)
    except (TypeError, ValueError):
        return error_response("VALIDATION_ERROR", "Invalid harvest_id.", 400, {"field": "harvest_id"})

    db = get_db()
    harvest = db.execute(
        """
        SELECT h.id, cr.farmer_id, cr.plot_id
        FROM harvest_records h
        JOIN crop_records cr ON h.crop_record_id = cr.id
        WHERE h.id = ?
        """,
        (harvest_id,),
    ).fetchone()
    if not harvest:
        return error_response("NOT_FOUND", "Referenced harvest record not found.", 404, {"field": "harvest_id"})
    if harvest["farmer_id"] != user["id"]:
        return error_response("FORBIDDEN", "You can only link your own harvest records to a consultation.", 403)

    if plot_id is not None and plot_id != "":
        try:
            plot_id = int(plot_id)
        except (TypeError, ValueError):
            return error_response("VALIDATION_ERROR", "Invalid plot_id.", 400, {"field": "plot_id"})
        plot = db.execute("SELECT id, farmer_id FROM farm_plots WHERE id = ?", (plot_id,)).fetchone()
        if not plot:
            return error_response("NOT_FOUND", "Referenced farm plot not found.", 404, {"field": "plot_id"})
        if plot["farmer_id"] != user["id"]:
            return error_response("FORBIDDEN", "You can only link your own farm plots to a consultation.", 403)
    else:
        plot_id = harvest["plot_id"]

    attachment_meta = None
    if is_multipart and "file" in request.files:
        uploaded = request.files["file"]
        if uploaded and (uploaded.filename or "").strip():
            attachment_meta, upload_err = _save_consultation_pdf(uploaded)
            if upload_err:
                return upload_err

    try:
        with db:
            cur = db.execute(
                """
                INSERT INTO expert_consultations (
                    farmer_id, plot_id, harvest_id, pasted_report_text,
                    attachment_filename, attachment_storage_path, attachment_size_bytes,
                    category, subject, question_text, status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
                """,
                (
                    user["id"],
                    plot_id,
                    harvest_id,
                    pasted_report_text or None,
                    attachment_meta["original_filename"] if attachment_meta else None,
                    attachment_meta["storage_filename"] if attachment_meta else None,
                    attachment_meta["file_size_bytes"] if attachment_meta else None,
                    category,
                    subject,
                    question_text,
                ),
            )
            consultation_id = cur.lastrowid

            # Insert initial question into consultation_messages thread
            db.execute(
                """
                INSERT INTO consultation_messages (consultation_id, sender_user_id, sender_role, message_text)
                VALUES (?, ?, ?, ?)
                """,
                (consultation_id, user["id"], user["role"], question_text),
            )
    except Exception:
        if attachment_meta and os.path.exists(attachment_meta["target_path"]):
            try:
                os.remove(attachment_meta["target_path"])
            except OSError:
                pass
        raise

    return jsonify({
        "status": "success",
        "message": "Consultation question submitted to agricultural expert team.",
        "consultation_id": consultation_id,
        "attachment_filename": attachment_meta["original_filename"] if attachment_meta else None,
    }), 201


@consultations_bp.route("/<int:consultation_id>", methods=["GET"])
@login_required
def get_consultation_details(consultation_id):
    """
    Retrieves full consultation details and conversation messages thread.
    """
    db = get_db()
    consultation = db.execute(
        """
        SELECT c.*, u.name AS farmer_name, u.phone AS farmer_phone,
               adv.name AS advisor_name, p.plot_name, p.survey_number,
               h.harvest_date, h.total_quantity AS harvest_quantity,
               h.quantity_unit AS harvest_unit, h.quality_grade AS harvest_grade,
               cr.crop_name, cr.variety AS crop_variety
        FROM expert_consultations c
        JOIN users u ON c.farmer_id = u.id
        LEFT JOIN users adv ON c.assigned_advisor_id = adv.id
        LEFT JOIN farm_plots p ON c.plot_id = p.id
        LEFT JOIN harvest_records h ON c.harvest_id = h.id
        LEFT JOIN crop_records cr ON h.crop_record_id = cr.id
        WHERE c.id = ?
        """,
        (consultation_id,),
    ).fetchone()

    if not consultation:
        return error_response("NOT_FOUND", "Consultation not found.", 404)

    user = g.current_user
    denied = _check_consultation_access(user, consultation)
    if denied:
        return denied

    messages = db.execute(
        """
        SELECT m.id, m.consultation_id, m.sender_user_id, u.name AS sender_name,
               m.sender_role, m.message_text, m.attachment_filename, m.created_at
        FROM consultation_messages m
        JOIN users u ON m.sender_user_id = u.id
        WHERE m.consultation_id = ?
        ORDER BY m.id ASC
        """,
        (consultation_id,),
    ).fetchall()

    return jsonify({
        "status": "success",
        "consultation": dict(consultation),
        "messages": [dict(m) for m in messages],
    }), 200


@consultations_bp.route("/<int:consultation_id>/messages", methods=["POST"])
@login_required
def reply_to_consultation(consultation_id):
    """
    Appends a message to the consultation thread.
    - If expert (advisor or admin) replies, updates status to 'ANSWERED' and assigns advisor.
    - If farmer replies, updates status to 'IN_REVIEW'.
    """
    data = request.get_json(silent=True) or {}
    message_text = str(data.get("message_text") or "").strip()

    if not message_text:
        return error_response("VALIDATION_ERROR", "Message text is required.", 400)

    db = get_db()
    consultation = db.execute("SELECT * FROM expert_consultations WHERE id = ?", (consultation_id,)).fetchone()
    if not consultation:
        return error_response("NOT_FOUND", "Consultation not found.", 404)

    user = g.current_user
    denied = _check_consultation_access(user, consultation)
    if denied:
        return denied

    if consultation["status"] == "CLOSED":
        return error_response("CONFLICT", "Cannot reply to a closed consultation.", 409)

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    with db:
        db.execute(
            """
            INSERT INTO consultation_messages (consultation_id, sender_user_id, sender_role, message_text)
            VALUES (?, ?, ?, ?)
            """,
            (consultation_id, user["id"], user["role"], message_text),
        )

        if user["role"] in ("advisor", "admin"):
            db.execute(
                """
                UPDATE expert_consultations
                SET status = 'ANSWERED', assigned_advisor_id = COALESCE(assigned_advisor_id, ?), updated_at = ?
                WHERE id = ?
                """,
                (user["id"], now_str, consultation_id),
            )
        elif user["role"] == "farmer":
            db.execute(
                """
                UPDATE expert_consultations
                SET status = 'IN_REVIEW', updated_at = ?
                WHERE id = ?
                """,
                (now_str, consultation_id),
            )

    return jsonify({"status": "success", "message": "Reply posted successfully."}), 201


@consultations_bp.route("/<int:consultation_id>/close", methods=["POST"])
@login_required
def close_consultation(consultation_id):
    """Marks a consultation as resolved / CLOSED."""
    db = get_db()
    consultation = db.execute("SELECT * FROM expert_consultations WHERE id = ?", (consultation_id,)).fetchone()
    if not consultation:
        return error_response("NOT_FOUND", "Consultation not found.", 404)

    user = g.current_user
    denied = _check_consultation_access(user, consultation)
    if denied:
        return denied

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    with db:
        db.execute(
            "UPDATE expert_consultations SET status = 'CLOSED', updated_at = ? WHERE id = ?",
            (now_str, consultation_id),
        )

    return jsonify({"status": "success", "message": "Consultation marked as closed."}), 200


@consultations_bp.route("/<int:consultation_id>/attachment", methods=["GET"])
@login_required
def download_consultation_attachment(consultation_id):
    """
    Streams a farmer-uploaded PDF attachment belonging exclusively to this consultation.
    Authorized only for the owning farmer, the assigned advisor (or any advisor while unassigned), or admin.
    """
    db = get_db()
    consultation = db.execute("SELECT * FROM expert_consultations WHERE id = ?", (consultation_id,)).fetchone()
    if not consultation:
        return error_response("NOT_FOUND", "Consultation not found.", 404)

    user = g.current_user
    if user["role"] == "farmer":
        if consultation["farmer_id"] != user["id"]:
            return error_response("FORBIDDEN", "Unauthorized access to consultation attachment.", 403)
    elif user["role"] == "advisor":
        if consultation["assigned_advisor_id"] is not None and consultation["assigned_advisor_id"] != user["id"]:
            return error_response("FORBIDDEN", "Unauthorized: Consultation is assigned to another advisor.", 403)
    elif user["role"] == "admin":
        pass
    else:
        return error_response("FORBIDDEN", "Unauthorized access to consultation attachment.", 403)

    storage_rel = consultation["attachment_storage_path"]
    if not storage_rel:
        return error_response("NOT_FOUND", "No PDF attachment was uploaded with this consultation.", 404)

    safe_basename = os.path.basename(storage_rel)
    full_path = os.path.join(get_consultation_attachments_dir(), safe_basename)
    if not os.path.isfile(full_path):
        return error_response("NOT_FOUND", "Consultation attachment file not found.", 404)

    as_download = request.args.get("download") == "1"
    response = send_file(
        full_path,
        as_attachment=as_download,
        download_name=os.path.basename(consultation["attachment_filename"] or "consultation-report.pdf"),
        mimetype="application/pdf",
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, no-cache, no-store, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response

