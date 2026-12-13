import hashlib
import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from flask import Blueprint, current_app, g, jsonify, request, send_file
from werkzeug.utils import secure_filename

from app.auth import admin_required, farmer_required, error_response
from app.db import get_db
from app.services.tracking_service import record_sample_event

reports_bp = Blueprint("reports", __name__)

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB maximum
CHUNK_SIZE = 64 * 1024            # 64 KB streaming chunks
PDF_MAGIC_BYTES = b"%PDF-"
PDF_EOF_MARKER = b"%%EOF"
MAX_FILENAME_LEN = 200


def get_reports_dir():
    """
    Returns the absolute path to the private report storage directory.
    Uses app.config['REPORT_FOLDER'] if configured, else instance/reports/.
    Ensures the directory exists.
    """
    folder = current_app.config.get("REPORT_FOLDER")
    if not folder:
        folder = os.path.join(current_app.instance_path, "reports")
    os.makedirs(folder, exist_ok=True)
    return folder


def sanitize_original_filename(filename):
    """
    Sanitizes the client-supplied original filename for safe display and download.
    Guarantees a safe, non-empty .pdf extension and bounded length.
    """
    if not filename or not isinstance(filename, str):
        return "report.pdf"
    clean = secure_filename(filename)
    if not clean or not clean.lower().endswith(".pdf"):
        return "report.pdf"
    base = clean[:-4].rstrip("._- ")
    if not base:
        return "report.pdf"
    if len(clean) > MAX_FILENAME_LEN:
        base = base[:MAX_FILENAME_LEN - 4].rstrip("._- ")
        if not base:
            return "report.pdf"
    return f"{base}.pdf"


def send_report_file(storage_rel_path, original_filename):
    """
    Safely streams a stored PDF report to the client with defense-in-depth headers.
    Never exposes internal filesystem paths to the caller.
    """
    # Prevent any directory traversal from stored database values
    safe_basename = os.path.basename(storage_rel_path)
    reports_dir = get_reports_dir()
    full_path = os.path.join(reports_dir, safe_basename)

    if not os.path.isfile(full_path):
        current_app.logger.error("Report physical file missing on disk: %s", safe_basename)
        return error_response(
            code="FILE_NOT_FOUND",
            message="Report file is missing or temporarily unavailable.",
            status_code=404,
        )

    response = send_file(
        full_path,
        as_attachment=True,
        download_name=original_filename,
        mimetype="application/pdf",
    )
    # Security and caching headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, no-cache, no-store, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response


def validate_and_save_pdf_upload(files_dict):
    """
    Validates a multipart 'file' PDF upload (extension, MIME, %PDF- header, %%EOF trailer, <= 10 MB)
    and stores it under a UUID4 filename in REPORT_FOLDER.
    Returns (metadata_dict, None) on success, or (None, flask_error_response) on failure.
    """
    if "file" not in files_dict:
        return None, error_response(
            code="VALIDATION_ERROR",
            message="File field 'file' is required in multipart form data.",
            status_code=400,
            details={"field": "file"},
        )

    uploaded_file = files_dict["file"]
    if not uploaded_file or not uploaded_file.filename:
        return None, error_response(
            code="VALIDATION_ERROR",
            message="No file selected or empty filename provided.",
            status_code=400,
            details={"field": "file"},
        )

    raw_filename = uploaded_file.filename
    if not raw_filename.lower().endswith(".pdf"):
        return None, error_response(
            code="VALIDATION_ERROR",
            message="Only PDF files (.pdf extension) are accepted.",
            status_code=400,
            details={"field": "file"},
        )

    mime_type = uploaded_file.content_type
    if mime_type and mime_type.lower() not in ("application/pdf", "application/x-pdf", "binary/octet-stream"):
        return None, error_response(
            code="VALIDATION_ERROR",
            message=f"Invalid MIME type '{mime_type}'. Only 'application/pdf' is accepted.",
            status_code=400,
            details={"field": "file"},
        )

    reports_dir = get_reports_dir()
    staging_filename = f".staging_{uuid.uuid4().hex}.tmp"
    staging_path = os.path.join(reports_dir, staging_filename)

    hasher = hashlib.sha256()
    total_bytes = 0
    first_chunk = True
    trailing_buffer = b""

    try:
        with open(staging_path, "wb") as stage_out:
            while True:
                chunk = uploaded_file.stream.read(CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_FILE_SIZE:
                    stage_out.close()
                    if os.path.exists(staging_path):
                        os.remove(staging_path)
                    return None, error_response(
                        code="VALIDATION_ERROR",
                        message=f"File exceeds maximum allowed size of {MAX_FILE_SIZE // (1024 * 1024)} MB.",
                        status_code=400,
                        details={"field": "file"},
                    )
                if first_chunk:
                    if not chunk.startswith(PDF_MAGIC_BYTES):
                        stage_out.close()
                        if os.path.exists(staging_path):
                            os.remove(staging_path)
                        return None, error_response(
                            code="VALIDATION_ERROR",
                            message="File is not a valid PDF. Missing '%PDF-' header signature.",
                            status_code=400,
                            details={"field": "file"},
                        )
                    first_chunk = False
                hasher.update(chunk)
                stage_out.write(chunk)
                trailing_buffer = (trailing_buffer + chunk)[-1024:]

        if total_bytes == 0:
            if os.path.exists(staging_path):
                os.remove(staging_path)
            return None, error_response(
                code="VALIDATION_ERROR",
                message="Uploaded file is empty (0 bytes).",
                status_code=400,
                details={"field": "file"},
            )

        if PDF_EOF_MARKER not in trailing_buffer:
            if os.path.exists(staging_path):
                os.remove(staging_path)
            return None, error_response(
                code="VALIDATION_ERROR",
                message="File is not a complete PDF. Missing '%%EOF' end marker.",
                status_code=400,
                details={"field": "file"},
            )

        storage_filename = f"{uuid.uuid4().hex}.pdf"
        target_path = os.path.join(reports_dir, storage_filename)
        os.replace(staging_path, target_path)
        return {
            "storage_filename": storage_filename,
            "target_path": target_path,
            "original_filename": sanitize_original_filename(raw_filename),
            "file_size_bytes": total_bytes,
            "checksum_sha256": hasher.hexdigest(),
        }, None
    except Exception:
        if os.path.exists(staging_path):
            try:
                os.remove(staging_path)
            except OSError:
                pass
        raise


# ============================================================================
# 1. ADMIN REPORT UPLOAD (POST /api/admin/appointments/<id>/report)
# ============================================================================

@reports_bp.route("/api/admin/appointments/<int:appointment_id>/report", methods=["POST"])
@admin_required
def upload_report(appointment_id):
    """
    Uploads a soil testing PDF report for an appointment.
    - Requires authenticated admin role and valid CSRF token.
    - Appointment must exist and be in 'Completed' status.
    - Enforces 1 report per appointment limit.
    - Validates PDF extension, MIME type, signature (%PDF-), EOF marker (%%EOF), and max size (10 MB).
    - Streams directly to a temporary staging file while computing SHA-256.
    - Moves to a UUID4-based physical filename upon successful validation and DB commit.
    - Cleans up staging or target files on any database failure.
    """
    db = get_db()

    # 1. Verify appointment exists and is in 'Completed' status
    appointment = db.execute(
        "SELECT id, status FROM appointments WHERE id = ?",
        (appointment_id,),
    ).fetchone()

    if appointment is None:
        return error_response(
            code="NOT_FOUND",
            message="Appointment not found.",
            status_code=404,
        )

    if appointment["status"] != "Completed":
        return error_response(
            code="CONFLICT",
            message=f"Reports can only be uploaded for Completed appointments (current status is '{appointment['status']}').",
            status_code=409,
            details={"current_status": appointment["status"]},
        )

    # 1b. If a laboratory assay exists or lab intake/testing has started, require Authorized assay
    sample_row = db.execute(
        "SELECT id, sample_status FROM soil_samples WHERE appointment_id = ?",
        (appointment_id,),
    ).fetchone()
    authorized_assay = None
    if sample_row is not None:
        assay_row = db.execute(
            "SELECT id, lab_status, authorized_by_user_id, authorized_at FROM lab_test_assays WHERE sample_id = ?",
            (sample_row["id"],),
        ).fetchone()
        lab_in_pipeline = sample_row["sample_status"] in ("Received", "Testing")
        if assay_row is not None and assay_row["lab_status"] != "Authorized":
            return error_response(
                code="CONFLICT",
                message="Laboratory assay must be authorized before uploading a report.",
                status_code=409,
                details={
                    "sample_id": sample_row["id"],
                    "lab_status": assay_row["lab_status"],
                },
            )
        if lab_in_pipeline and assay_row is None:
            return error_response(
                code="CONFLICT",
                message="Laboratory assay must be submitted and authorized before uploading a report.",
                status_code=409,
                details={"sample_id": sample_row["id"], "sample_status": sample_row["sample_status"]},
            )
        authorized_assay = assay_row

    # 2. Check if a report already exists for this appointment
    existing_report = db.execute(
        "SELECT id FROM reports WHERE appointment_id = ?",
        (appointment_id,),
    ).fetchone()

    if existing_report is not None:
        return error_response(
            code="CONFLICT",
            message="A report has already been uploaded for this appointment.",
            status_code=409,
            details={"report_id": existing_report["id"]},
        )

    # 3. Validate file field presence
    if "file" not in request.files:
        return error_response(
            code="VALIDATION_ERROR",
            message="File field 'file' is required in multipart form data.",
            status_code=400,
            details={"field": "file"},
        )

    uploaded_file = request.files["file"]
    if not uploaded_file or not uploaded_file.filename:
        return error_response(
            code="VALIDATION_ERROR",
            message="No file selected or empty filename provided.",
            status_code=400,
            details={"field": "file"},
        )

    # 4. Validate extension
    raw_filename = uploaded_file.filename
    if not raw_filename.lower().endswith(".pdf"):
        return error_response(
            code="VALIDATION_ERROR",
            message="Only PDF files (.pdf extension) are accepted.",
            status_code=400,
            details={"field": "file"},
        )

    # 5. Validate MIME type if provided
    mime_type = uploaded_file.content_type
    if mime_type and mime_type.lower() not in ("application/pdf", "application/x-pdf", "binary/octet-stream"):
        return error_response(
            code="VALIDATION_ERROR",
            message=f"Invalid MIME type '{mime_type}'. Only 'application/pdf' is accepted.",
            status_code=400,
            details={"field": "file"},
        )

    reports_dir = get_reports_dir()
    staging_filename = f".staging_{uuid.uuid4().hex}.tmp"
    staging_path = os.path.join(reports_dir, staging_filename)

    hasher = hashlib.sha256()
    total_bytes = 0
    first_chunk = True
    trailing_buffer = b""

    try:
        with open(staging_path, "wb") as stage_out:
            while True:
                chunk = uploaded_file.stream.read(CHUNK_SIZE)
                if not chunk:
                    break

                total_bytes += len(chunk)

                # Check max file size during streaming
                if total_bytes > MAX_FILE_SIZE:
                    stage_out.close()
                    if os.path.exists(staging_path):
                        os.remove(staging_path)
                    return error_response(
                        code="VALIDATION_ERROR",
                        message=f"File exceeds maximum allowed size of {MAX_FILE_SIZE // (1024 * 1024)} MB.",
                        status_code=400,
                        details={"field": "file"},
                    )

                # Check PDF signature (%PDF-) on the initial chunk
                if first_chunk:
                    if not chunk.startswith(PDF_MAGIC_BYTES):
                        stage_out.close()
                        if os.path.exists(staging_path):
                            os.remove(staging_path)
                        return error_response(
                            code="VALIDATION_ERROR",
                            message="File is not a valid PDF. Missing '%PDF-' header signature.",
                            status_code=400,
                            details={"field": "file"},
                        )
                    first_chunk = False

                hasher.update(chunk)
                stage_out.write(chunk)

                # Maintain trailing 1024 bytes to verify EOF marker
                trailing_buffer = (trailing_buffer + chunk)[-1024:]

        # Validate non-empty file
        if total_bytes == 0:
            if os.path.exists(staging_path):
                os.remove(staging_path)
            return error_response(
                code="VALIDATION_ERROR",
                message="Uploaded file is empty (0 bytes).",
                status_code=400,
                details={"field": "file"},
            )

        # Validate PDF EOF marker (%%EOF) in trailing bytes
        if PDF_EOF_MARKER not in trailing_buffer:
            if os.path.exists(staging_path):
                os.remove(staging_path)
            return error_response(
                code="VALIDATION_ERROR",
                message="File is not a complete PDF. Missing '%%EOF' end marker.",
                status_code=400,
                details={"field": "file"},
            )

        # Generate unique UUID-based physical filename
        storage_filename = f"{uuid.uuid4().hex}.pdf"
        target_path = os.path.join(reports_dir, storage_filename)
        clean_original_name = sanitize_original_filename(raw_filename)
        sha256_checksum = hasher.hexdigest()

        # Atomically rename staging file to final destination
        os.replace(staging_path, target_path)

        # Insert metadata into SQLite
        try:
            assay_id_val = authorized_assay["id"] if authorized_assay else None
            auth_by_val = authorized_assay["authorized_by_user_id"] if authorized_assay else None
            auth_at_val = authorized_assay["authorized_at"] if authorized_assay else None

            with db:
                cursor = db.execute(
                    """
                    INSERT INTO reports (
                        appointment_id, file_path, original_filename, file_size_bytes, checksum_sha256,
                        uploaded_by, assay_id, authorized_by, authorized_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        appointment_id,
                        storage_filename,
                        clean_original_name,
                        total_bytes,
                        sha256_checksum,
                        g.current_user["id"],
                        assay_id_val,
                        auth_by_val,
                        auth_at_val,
                    ),
                )
                report_id = cursor.lastrowid
                if sample_row is not None:
                    db.execute(
                        "UPDATE soil_samples SET eta_status = 'READY', eta_updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (sample_row["id"],),
                    )

            # Retrieve inserted record for response
            report_row = db.execute(
                """
                SELECT id, appointment_id, original_filename, file_size_bytes, checksum_sha256, uploaded_at
                FROM reports WHERE id = ?
                """,
                (report_id,),
            ).fetchone()

            return jsonify({
                "status": "success",
                "message": "Report uploaded successfully.",
                "report": {
                    "id": report_row["id"],
                    "appointment_id": report_row["appointment_id"],
                    "original_filename": report_row["original_filename"],
                    "file_size_bytes": report_row["file_size_bytes"],
                    "checksum_sha256": report_row["checksum_sha256"],
                    "uploaded_at": report_row["uploaded_at"],
                },
            }), 201

        except sqlite3.IntegrityError:
            # Handle concurrent duplicate upload race condition cleanly
            if os.path.exists(target_path):
                os.remove(target_path)
            try:
                db.rollback()
            except Exception:
                pass
            return error_response(
                code="CONFLICT",
                message="A report has already been uploaded for this appointment.",
                status_code=409,
            )
        except Exception as e:
            if os.path.exists(target_path):
                os.remove(target_path)
            try:
                db.rollback()
            except Exception:
                pass
            current_app.logger.error("Failed to insert report metadata: %s", str(e))
            return error_response(
                code="SERVER_ERROR",
                message="Failed to save report metadata.",
                status_code=500,
            )

    except Exception as e:
        if os.path.exists(staging_path):
            os.remove(staging_path)
        if "target_path" in locals() and os.path.exists(target_path):
            os.remove(target_path)
        try:
            db.rollback()
        except Exception:
            pass
        current_app.logger.error("Unexpected error during report upload: %s", str(e))
        return error_response(
            code="SERVER_ERROR",
            message="An error occurred while processing the file upload.",
            status_code=500,
        )


# ============================================================================
# 2. FARMER REPORT METADATA (GET /api/appointments/<id>/report)
# ============================================================================

@reports_bp.route("/api/appointments/<int:appointment_id>/report", methods=["GET"])
@farmer_required
def get_farmer_report_metadata(appointment_id):
    """
    Returns safe report metadata for an appointment owned by the authenticated farmer.
    Returns safe HTTP 404 if the appointment does not exist, belongs to another farmer,
    or has no report attached. Never exposes internal file_path.
    """
    farmer_id = g.current_user["id"]
    db = get_db()

    # 1. Verify appointment ownership
    appointment = db.execute(
        "SELECT id, farmer_id, status, report_delivery_preference FROM appointments WHERE id = ?",
        (appointment_id,),
    ).fetchone()

    if appointment is None or appointment["farmer_id"] != farmer_id:
        return error_response(
            code="NOT_FOUND",
            message="Appointment not found.",
            status_code=404,
        )

    if appointment["status"] != "Completed":
        return error_response(
            code="CONFLICT",
            message="Soil report is only available for download after authorization and completion.",
            status_code=409,
        )

    # 2. Fetch report metadata
    report = db.execute(
        """
        SELECT id, appointment_id, original_filename, file_size_bytes, checksum_sha256,
               uploaded_at, approval_status, rejection_reason
        FROM reports WHERE appointment_id = ?
        """,
        (appointment_id,),
    ).fetchone()

    if report is None:
        return error_response(
            code="NOT_FOUND",
            message="No report available for this appointment.",
            status_code=404,
        )

    if report["approval_status"] != "Approved":
        return error_response(
            code="CONFLICT",
            message="Soil report is awaiting administrative approval.",
            status_code=409,
        )

    return jsonify({
        "status": "success",
        "report": {
            "id": report["id"],
            "appointment_id": report["appointment_id"],
            "original_filename": report["original_filename"],
            "file_size_bytes": report["file_size_bytes"],
            "checksum_sha256": report["checksum_sha256"],
            "uploaded_at": report["uploaded_at"],
            "approval_status": report["approval_status"],
            "report_delivery_preference": appointment["report_delivery_preference"],
            "is_downloadable": True,
        },
    }), 200


# ============================================================================
# 3. FARMER REPORT DOWNLOAD (GET /api/appointments/<id>/report/download)
# ============================================================================

@reports_bp.route("/api/appointments/<int:appointment_id>/report/download", methods=["GET"])
@farmer_required
def download_farmer_report(appointment_id):
    """
    Securely downloads the PDF report for an appointment owned by the authenticated farmer.
    Enforces appointment ownership, Completed status, and file presence.
    """
    farmer_id = g.current_user["id"]
    db = get_db()

    # 1. Verify appointment ownership and completed status
    appointment = db.execute(
        "SELECT id, farmer_id, status FROM appointments WHERE id = ?",
        (appointment_id,),
    ).fetchone()

    if appointment is None or appointment["farmer_id"] != farmer_id:
        return error_response(
            code="NOT_FOUND",
            message="Appointment not found.",
            status_code=404,
        )

    if appointment["status"] != "Completed":
        return error_response(
            code="CONFLICT",
            message="Soil report is only available for download after authorization and completion.",
            status_code=409,
        )

    # 2. Fetch report record
    report = db.execute(
        "SELECT id, appointment_id, file_path, original_filename, approval_status FROM reports WHERE appointment_id = ?",
        (appointment_id,),
    ).fetchone()

    if report is None:
        return error_response(
            code="NOT_FOUND",
            message="No report available for this appointment.",
            status_code=404,
        )

    if report["approval_status"] != "Approved":
        return error_response(
            code="CONFLICT",
            message="Soil report is only available for download after administrative approval.",
            status_code=409,
        )

    return send_report_file(report["file_path"], report["original_filename"])


# ============================================================================
# 4. ADMIN REPORT METADATA (GET /api/admin/appointments/<id>/report)
# ============================================================================

@reports_bp.route("/api/admin/appointments/<int:appointment_id>/report", methods=["GET"])
@admin_required
def get_admin_report_metadata(appointment_id):
    """
    Retrieves report metadata for any appointment for administrative inspection.
    Never exposes internal storage file_path.
    """
    db = get_db()

    # Verify appointment exists
    appointment = db.execute(
        "SELECT id FROM appointments WHERE id = ?",
        (appointment_id,),
    ).fetchone()

    if appointment is None:
        return error_response(
            code="NOT_FOUND",
            message="Appointment not found.",
            status_code=404,
        )

    report = db.execute(
        """
        SELECT id, appointment_id, original_filename, file_size_bytes, checksum_sha256, uploaded_at
        FROM reports WHERE appointment_id = ?
        """,
        (appointment_id,),
    ).fetchone()

    if report is None:
        return error_response(
            code="NOT_FOUND",
            message="No report available for this appointment.",
            status_code=404,
        )

    return jsonify({
        "status": "success",
        "report": {
            "id": report["id"],
            "appointment_id": report["appointment_id"],
            "original_filename": report["original_filename"],
            "file_size_bytes": report["file_size_bytes"],
            "checksum_sha256": report["checksum_sha256"],
            "uploaded_at": report["uploaded_at"],
        },
    }), 200


# ============================================================================
# 5. ADMIN REPORT DOWNLOAD (GET /api/admin/appointments/<id>/report/download)
# ============================================================================

@reports_bp.route("/api/admin/appointments/<int:appointment_id>/report/download", methods=["GET"])
@admin_required
def download_admin_report(appointment_id):
    """
    Securely downloads the PDF report for any appointment for administrative verification.
    """
    db = get_db()

    appointment = db.execute(
        "SELECT id FROM appointments WHERE id = ?",
        (appointment_id,),
    ).fetchone()

    if appointment is None:
        return error_response(
            code="NOT_FOUND",
            message="Appointment not found.",
            status_code=404,
        )

    report = db.execute(
        "SELECT id, appointment_id, file_path, original_filename FROM reports WHERE appointment_id = ?",
        (appointment_id,),
    ).fetchone()

    if report is None:
        return error_response(
            code="NOT_FOUND",
            message="No report available for this appointment.",
            status_code=404,
        )

    return send_report_file(report["file_path"], report["original_filename"])


# ============================================================================
# 6. FARMER REPORT LISTING (GET /api/farmer/reports)
# ============================================================================

@reports_bp.route("/api/farmer/reports", methods=["GET"])
@farmer_required
def list_farmer_reports():
    """
    Lists all uploaded soil testing reports belonging to the authenticated farmer.
    Preserves both `reports` and `data.reports` response keys for SPA and compatibility consumers.
    """
    farmer_id = g.current_user["id"]
    db = get_db()
    rows = db.execute(
        """
        SELECT
            r.id, r.appointment_id, r.original_filename, r.file_size_bytes,
            r.checksum_sha256, r.uploaded_at, r.approval_status, r.rejection_reason,
            a.land_details, a.address, a.preferred_date, a.report_delivery_preference,
            s.sample_code,
            d.dispatch_status, d.tracking_number, d.courier_service, d.dispatched_at, d.delivered_at
        FROM reports r
        JOIN appointments a ON r.appointment_id = a.id
        LEFT JOIN soil_samples s ON s.appointment_id = a.id
        LEFT JOIN report_dispatches d ON d.appointment_id = a.id
        WHERE a.farmer_id = ?
        ORDER BY r.uploaded_at DESC, r.id DESC
        """,
        (farmer_id,),
    ).fetchall()

    reports_list = []
    for row in rows:
        is_approved = row["approval_status"] == "Approved"
        pref = row["report_delivery_preference"] or "PHYSICAL"
        item = {
            "id": row["id"],
            "appointment_id": row["appointment_id"],
            "sample_code": row["sample_code"],
            "land_details": row["land_details"],
            "report_date": row["uploaded_at"][:10] if row["uploaded_at"] else "",
            "file_name": row["original_filename"],
            "original_filename": row["original_filename"],
            "file_size_bytes": row["file_size_bytes"],
            "checksum_sha256": row["checksum_sha256"],
            "uploaded_at": row["uploaded_at"],
            "approval_status": row["approval_status"],
            "rejection_reason": row["rejection_reason"],
            "is_downloadable": is_approved,
            "report_delivery_preference": pref,
            "remarks": "Official Soil Health Certificate verified by Taluk Agricultural Testing Laboratory.",
        }
        if pref == "PHYSICAL":
            item["dispatch_status"] = row["dispatch_status"] or ("Queued" if is_approved else "Pending_Report")
            item["tracking_number"] = row["tracking_number"]
            item["courier_service"] = row["courier_service"]
            item["dispatched_at"] = row["dispatched_at"]
            item["delivered_at"] = row["delivered_at"]
        reports_list.append(item)

    return jsonify({
        "status": "success",
        "data": {"reports": reports_list},
        "reports": reports_list,
    }), 200


# ============================================================================
# 7. ADMIN REPORT REVIEW QUEUE (APPROVE / REJECT LAB-SUBMITTED REPORTS)
# ============================================================================

@reports_bp.route("/api/admin/reports/review", methods=["GET"])
@admin_required
def list_reports_for_review():
    """Lists submitted PDF reports for admin approval or rejection."""
    db = get_db()
    rows = db.execute(
        """
        SELECT r.id AS report_id, r.appointment_id, r.original_filename,
               r.file_size_bytes, r.uploaded_at, r.approval_status,
               r.rejection_reason, r.lab_notes, r.reviewed_at,
               up.name AS uploaded_by_name,
               a.farmer_id, a.land_details, a.status AS appointment_status,
               a.report_delivery_preference,
               f.name AS farmer_name, f.phone AS farmer_phone,
               s.id AS sample_id, s.sample_code
        FROM reports r
        JOIN appointments a ON r.appointment_id = a.id
        JOIN users f ON a.farmer_id = f.id
        LEFT JOIN users up ON r.uploaded_by = up.id
        LEFT JOIN soil_samples s ON s.appointment_id = a.id
        ORDER BY CASE r.approval_status WHEN 'Pending_Review' THEN 1 WHEN 'Rejected' THEN 2 ELSE 3 END,
                 r.id DESC
        """
    ).fetchall()
    return jsonify({"status": "success", "reports": [dict(r) for r in rows]}), 200


@reports_bp.route("/api/admin/reports/<int:report_id>/approve", methods=["POST"])
@admin_required
def approve_submitted_report(report_id):
    """Approves a lab-submitted PDF report, publishes it to the farmer, and queues dispatch only if PHYSICAL."""
    db = get_db()
    report = db.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    if not report:
        return error_response("NOT_FOUND", "Report not found.", 404)
    if report["approval_status"] == "Approved":
        return error_response("CONFLICT", "Report is already approved.", 409)

    appt = db.execute("SELECT * FROM appointments WHERE id = ?", (report["appointment_id"],)).fetchone()
    if not appt:
        return error_response("NOT_FOUND", "Associated appointment not found.", 404)

    farmer = db.execute("SELECT id, name, phone FROM users WHERE id = ?", (appt["farmer_id"],)).fetchone()
    sample = db.execute("SELECT id, sample_code FROM soil_samples WHERE appointment_id = ?", (appt["id"],)).fetchone()
    user = g.current_user
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    with db:
        db.execute(
            """
            UPDATE reports
            SET approval_status = 'Approved', reviewed_by_user_id = ?, reviewed_at = ?,
                authorized_by = COALESCE(authorized_by, ?),
                authorized_at = COALESCE(authorized_at, ?),
                rejection_reason = NULL
            WHERE id = ?
            """,
            (user["id"], now_str, user["id"], now_str, report_id),
        )
        db.execute(
            "UPDATE appointments SET status = 'Completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (appt["id"],),
        )
        if sample:
            db.execute(
                "UPDATE soil_samples SET sample_status = 'Completed', eta_status = 'READY', eta_updated_at = ? WHERE id = ?",
                (now_str, sample["id"]),
            )
            record_sample_event(
                db,
                sample_id=sample["id"],
                stage_number=11,
                status="COMPLETED",
                actor_user_id=user["id"],
                actor_role=user["role"],
                department="Scientific Certification",
                description="Soil report approved by administrator and published to farmer.",
                details_dict={"report_id": report_id},
            )

        if (appt["report_delivery_preference"] or "PHYSICAL") == "PHYSICAL":
            existing_disp = db.execute("SELECT id FROM report_dispatches WHERE appointment_id = ?", (appt["id"],)).fetchone()
            if not existing_disp:
                def_addr = db.execute(
                    "SELECT * FROM farmer_delivery_addresses WHERE farmer_id = ? ORDER BY is_default DESC, id DESC LIMIT 1",
                    (appt["farmer_id"],),
                ).fetchone()
                if def_addr:
                    addr_snapshot = json.dumps({
                        "recipient_name": def_addr["recipient_name"],
                        "recipient_phone": def_addr["recipient_phone"],
                        "house_details": def_addr["house_details"],
                        "street_or_village": def_addr["street_or_village"],
                        "landmark": def_addr["landmark"],
                        "taluk": def_addr["taluk"],
                        "district": def_addr["district"],
                        "state": def_addr["state"],
                        "pincode": def_addr["pincode"],
                    })
                    recip_name = def_addr["recipient_name"]
                    recip_phone = def_addr["recipient_phone"]
                else:
                    addr_snapshot = json.dumps({
                        "recipient_name": farmer["name"] if farmer else "Farmer",
                        "recipient_phone": farmer["phone"] if farmer else "",
                        "address": appt["address"],
                    })
                    recip_name = farmer["name"] if farmer else "Farmer"
                    recip_phone = farmer["phone"] if farmer else ""

                db.execute(
                    """
                    INSERT INTO report_dispatches (
                        report_id, appointment_id, recipient_name, recipient_phone,
                        delivery_address_snapshot, courier_service, dispatch_status
                    ) VALUES (?, ?, ?, ?, ?, 'India Post Speed Post', 'Queued')
                    """,
                    (report_id, appt["id"], recip_name, recip_phone, addr_snapshot),
                )

    return jsonify({
        "status": "success",
        "message": "Report approved and published.",
        "report_id": report_id,
        "approval_status": "Approved",
        "delivery_preference": appt["report_delivery_preference"] or "PHYSICAL",
    }), 200


@reports_bp.route("/api/admin/reports/<int:report_id>/reject", methods=["POST"])
@admin_required
def reject_submitted_report(report_id):
    """Rejects a lab-submitted PDF report with a mandatory reason so lab staff can revise and re-submit."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("rejection_reason") or "").strip()
    if not reason:
        return error_response("VALIDATION_ERROR", "A rejection reason is required.", 400, {"field": "rejection_reason"})

    db = get_db()
    report = db.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    if not report:
        return error_response("NOT_FOUND", "Report not found.", 404)
    if report["approval_status"] == "Approved":
        return error_response("CONFLICT", "Approved reports cannot be rejected.", 409)

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    with db:
        db.execute(
            """
            UPDATE reports
            SET approval_status = 'Rejected', rejection_reason = ?,
                reviewed_by_user_id = ?, reviewed_at = ?
            WHERE id = ?
            """,
            (reason, g.current_user["id"], now_str, report_id),
        )

    return jsonify({
        "status": "success",
        "message": "Report returned to laboratory for revision.",
        "report_id": report_id,
        "approval_status": "Rejected",
        "rejection_reason": reason,
    }), 200

