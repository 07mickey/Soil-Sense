import os
from flask import Blueprint, current_app, render_template

views_bp = Blueprint("views", __name__)


def _compute_asset_version() -> str:
    """Return latest static CSS/JS mtime so browser caches bust automatically on edits."""
    static_root = os.path.join(current_app.root_path, "static")
    latest = 0
    for sub in ("css", "js"):
        base = os.path.join(static_root, sub)
        if not os.path.isdir(base):
            continue
        for dirpath, _dirnames, filenames in os.walk(base):
            for name in filenames:
                if name.endswith((".css", ".js")):
                    try:
                        latest = max(latest, int(os.path.getmtime(os.path.join(dirpath, name))))
                    except OSError:
                        pass
    return str(latest or 1)


@views_bp.route("/")
@views_bp.route("/login")
@views_bp.route("/register")
@views_bp.route("/claim")
@views_bp.route("/farmer")
@views_bp.route("/farmer/farms")
@views_bp.route("/farmer/farms/new")
@views_bp.route("/farmer/farms/<int:plot_id>")
@views_bp.route("/farmer/farms/<int:plot_id>/edit")
@views_bp.route("/farmer/requests")
@views_bp.route("/farmer/requests/new")
@views_bp.route("/farmer/requests/<int:appt_id>")
@views_bp.route("/farmer/requests/<int:appt_id>/confirmation")
@views_bp.route("/farmer/reports")
@views_bp.route("/farmer/reports/<int:appt_id>")
@views_bp.route("/farmer/ledger")
@views_bp.route("/farmer/advisory")
@views_bp.route("/farmer/advisory/<int:consultation_id>")
@views_bp.route("/farmer/profile")
@views_bp.route("/field-worker")
@views_bp.route("/lab")
@views_bp.route("/admin")
@views_bp.route("/operator")
@views_bp.route("/advisor")
def spa_shell(**_kwargs):
    """Serve the unified Soil Sense SPA shell."""
    demo_mode = bool(current_app.config.get("DEMO_MODE", False))
    return render_template("index.html", demo_mode=demo_mode, asset_version=_compute_asset_version())
