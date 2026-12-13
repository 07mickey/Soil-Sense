from flask import Blueprint, g, jsonify, request

from app.auth import login_required, error_response
from app.db import get_db

farm_bp = Blueprint("farm", __name__, url_prefix="/api/farm")

VALID_SEASONS = ("Kharif", "Rabi", "Zaid", "Summer", "Perennial")
VALID_AREA_UNITS = ("Acres", "Guntas", "Hectares")
VALID_IRRIGATION = ("Rainfed", "Borewell", "Canal", "Drip", "Sprinkler", "Well")
VALID_QUANTITY_UNITS = ("Quintals", "Kg", "Tonnes", "Bags")
VALID_QUALITY_GRADES = ("Grade A", "Grade B", "Grade C", "Standard")
VALID_PAYMENT_STATUSES = ("Received", "Pending", "Partial")
MASS_UNIT_TO_KG = {"Kg": 1.0, "Quintals": 100.0, "Tonnes": 1000.0}


def convert_quantity(qty, from_unit, to_unit):
    """Converts compatible mass units (Kg, Quintals, Tonnes); returns None for incompatible units like Bags."""
    if from_unit == to_unit:
        return float(qty)
    if from_unit in MASS_UNIT_TO_KG and to_unit in MASS_UNIT_TO_KG:
        return round(float(qty) * MASS_UNIT_TO_KG[from_unit] / MASS_UNIT_TO_KG[to_unit], 4)
    return None


def standardize_crop_name(name):
    """Ensures Paddy / Rice standard naming for variants like paddy, rice, bhatta, paddy bhatta, dhan."""
    clean = name.strip()
    lower = clean.lower()
    if any(k in lower for k in ("paddy", "bhatta", "dhan")) or lower in ("rice", "paddy / rice", "paddy/rice"):
        return "Paddy / Rice"
    return clean


def get_target_farmer_id():
    """
    Returns farmer_id: from query params if staff, or authenticated farmer's id.
    """
    user = g.current_user
    if user["role"] in ("admin", "operator", "advisor"):
        fid = request.args.get("farmer_id")
        if fid:
            try:
                return int(fid)
            except ValueError:
                return None
    if user["role"] == "farmer":
        return user["id"]
    return None


# ============================================================================
# 1. FARM PLOTS ENDPOINTS
# ============================================================================

@farm_bp.route("/plots", methods=["GET"])
@login_required
def list_plots():
    """Lists farm plots for the farmer."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Target farmer ID required or unauthorized.", 403)

    db = get_db()
    rows = db.execute(
        """
        SELECT id, farmer_id, plot_name, survey_number, hissa_number, area, area_unit,
               soil_type, irrigation_source, address_line1, landmark, village, hobli,
               taluk, district, state, pincode, gps_latitude, gps_longitude, created_at
        FROM farm_plots
        WHERE farmer_id = ?
        ORDER BY id DESC
        """,
        (farmer_id,),
    ).fetchall()

    return jsonify({"status": "success", "farmer_id": farmer_id, "plots": [dict(r) for r in rows]}), 200


@farm_bp.route("/plots", methods=["POST"])
@login_required
def create_plot():
    """Creates a new agricultural plot."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized or missing farmer ID.", 403)

    data = request.get_json(silent=True) or {}
    plot_name = str(data.get("plot_name") or "").strip()
    survey_number = str(data.get("survey_number") or "").strip()
    hissa_number = str(data.get("hissa_number") or "").strip() or None
    area_unit = str(data.get("area_unit") or "Acres").strip()
    soil_type = str(data.get("soil_type") or "Not Sure").strip() or "Not Sure"
    irrigation_source = str(data.get("irrigation_source") or "Rainfed").strip()
    address_line1 = str(data.get("address_line1") or "").strip()
    landmark = str(data.get("landmark") or "").strip()
    village = str(data.get("village") or "").strip()
    hobli = str(data.get("hobli") or "").strip()
    taluk = str(data.get("taluk") or "").strip()
    district = str(data.get("district") or "").strip()
    state = str(data.get("state") or "").strip()
    pincode = str(data.get("pincode") or "").strip()

    if pincode and not (pincode.isdigit() and len(pincode) == 6):
        return error_response("VALIDATION_ERROR", "PIN Code must be a 6-digit number.", 400, {"field": "pincode"})

    gps_lat = data.get("gps_latitude")
    gps_lng = data.get("gps_longitude")
    if gps_lat not in (None, ""):
        try:
            gps_lat = float(gps_lat)
            if gps_lat < -90 or gps_lat > 90:
                raise ValueError()
        except (ValueError, TypeError):
            return error_response("VALIDATION_ERROR", "GPS latitude must be between -90 and 90.", 400, {"field": "gps_latitude"})
    else:
        gps_lat = None

    if gps_lng not in (None, ""):
        try:
            gps_lng = float(gps_lng)
            if gps_lng < -180 or gps_lng > 180:
                raise ValueError()
        except (ValueError, TypeError):
            return error_response("VALIDATION_ERROR", "GPS longitude must be between -180 and 180.", 400, {"field": "gps_longitude"})
    else:
        gps_lng = None

    if not plot_name:
        return error_response("VALIDATION_ERROR", "Plot name is required.", 400, {"field": "plot_name"})
    if not survey_number:
        return error_response("VALIDATION_ERROR", "Survey number is required.", 400, {"field": "survey_number"})
    try:
        area = float(data.get("area", 0))
        if area <= 0:
            raise ValueError()
    except (ValueError, TypeError):
        return error_response("VALIDATION_ERROR", "Plot area must be a positive number.", 400, {"field": "area"})

    if area_unit not in VALID_AREA_UNITS:
        return error_response("VALIDATION_ERROR", f"Invalid area unit. Allowed: {', '.join(VALID_AREA_UNITS)}", 400)
    if irrigation_source not in VALID_IRRIGATION:
        return error_response("VALIDATION_ERROR", f"Invalid irrigation source. Allowed: {', '.join(VALID_IRRIGATION)}", 400)

    db = get_db()
    with db:
        cur = db.execute(
            """
            INSERT INTO farm_plots (
                farmer_id, plot_name, survey_number, hissa_number, area, area_unit,
                soil_type, irrigation_source, address_line1, landmark, village, hobli,
                taluk, district, state, pincode, gps_latitude, gps_longitude
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                farmer_id, plot_name, survey_number, hissa_number, area, area_unit,
                soil_type, irrigation_source, address_line1, landmark, village, hobli,
                taluk, district, state, pincode, gps_lat, gps_lng,
            ),
        )
        plot_id = cur.lastrowid

    return jsonify({
        "status": "success",
        "message": "Farm plot created successfully.",
        "plot": {
            "id": plot_id,
            "farmer_id": farmer_id,
            "plot_name": plot_name,
            "survey_number": survey_number,
            "hissa_number": hissa_number,
            "area": area,
            "area_unit": area_unit,
            "soil_type": soil_type,
            "irrigation_source": irrigation_source,
            "address_line1": address_line1,
            "landmark": landmark,
            "village": village,
            "hobli": hobli,
            "taluk": taluk,
            "district": district,
            "state": state,
            "pincode": pincode,
            "gps_latitude": gps_lat,
            "gps_longitude": gps_lng,
        }
    }), 201


@farm_bp.route("/plots/<int:plot_id>", methods=["PUT"])
@login_required
def update_plot(plot_id):
    """Updates farm plot information."""
    db = get_db()
    plot = db.execute("SELECT * FROM farm_plots WHERE id = ?", (plot_id,)).fetchone()
    if not plot:
        return error_response("NOT_FOUND", "Plot not found.", 404)

    user = g.current_user
    if user["role"] not in ("admin", "operator") and not (user["role"] == "farmer" and plot["farmer_id"] == user["id"]):
        return error_response("FORBIDDEN", "Unauthorized access to this plot.", 403)

    data = request.get_json(silent=True) or {}
    plot_name = str(data.get("plot_name") if data.get("plot_name") is not None else plot["plot_name"]).strip()
    survey_number = str(data.get("survey_number") if data.get("survey_number") is not None else plot["survey_number"]).strip()
    hissa_number = (
        str(data.get("hissa_number")).strip() or None
        if "hissa_number" in data and data.get("hissa_number") is not None
        else plot["hissa_number"]
    )
    area_unit = str(data.get("area_unit") if data.get("area_unit") is not None else plot["area_unit"]).strip()
    soil_type = str(data.get("soil_type") if data.get("soil_type") is not None else plot["soil_type"]).strip() or "Not Sure"
    irrigation_source = str(data.get("irrigation_source") if data.get("irrigation_source") is not None else plot["irrigation_source"]).strip()
    address_line1 = str(data.get("address_line1") if data.get("address_line1") is not None else (plot["address_line1"] or "")).strip()
    landmark = str(data.get("landmark") if data.get("landmark") is not None else (plot["landmark"] or "")).strip()
    village = str(data.get("village") if data.get("village") is not None else (plot["village"] or "")).strip()
    hobli = str(data.get("hobli") if data.get("hobli") is not None else (plot["hobli"] or "")).strip()
    taluk = str(data.get("taluk") if data.get("taluk") is not None else (plot["taluk"] or "")).strip()
    district = str(data.get("district") if data.get("district") is not None else (plot["district"] or "")).strip()
    state = str(data.get("state") if data.get("state") is not None else (plot["state"] or "")).strip()
    pincode = str(data.get("pincode") if data.get("pincode") is not None else (plot["pincode"] or "")).strip()

    if pincode and not (pincode.isdigit() and len(pincode) == 6):
        return error_response("VALIDATION_ERROR", "PIN Code must be a 6-digit number.", 400, {"field": "pincode"})

    gps_lat = data.get("gps_latitude") if "gps_latitude" in data else plot["gps_latitude"]
    gps_lng = data.get("gps_longitude") if "gps_longitude" in data else plot["gps_longitude"]
    if gps_lat not in (None, ""):
        try:
            gps_lat = float(gps_lat)
            if gps_lat < -90 or gps_lat > 90:
                raise ValueError()
        except (ValueError, TypeError):
            return error_response("VALIDATION_ERROR", "GPS latitude must be between -90 and 90.", 400, {"field": "gps_latitude"})
    else:
        gps_lat = None
    if gps_lng not in (None, ""):
        try:
            gps_lng = float(gps_lng)
            if gps_lng < -180 or gps_lng > 180:
                raise ValueError()
        except (ValueError, TypeError):
            return error_response("VALIDATION_ERROR", "GPS longitude must be between -180 and 180.", 400, {"field": "gps_longitude"})
    else:
        gps_lng = None

    if not plot_name:
        return error_response("VALIDATION_ERROR", "Plot name is required.", 400, {"field": "plot_name"})
    if not survey_number:
        return error_response("VALIDATION_ERROR", "Survey number is required.", 400, {"field": "survey_number"})
    try:
        area = float(data.get("area", plot["area"]))
        if area <= 0:
            raise ValueError()
    except (ValueError, TypeError):
        return error_response("VALIDATION_ERROR", "Plot area must be a positive number.", 400, {"field": "area"})
    if area_unit not in VALID_AREA_UNITS:
        return error_response("VALIDATION_ERROR", f"Invalid area unit. Allowed: {', '.join(VALID_AREA_UNITS)}", 400)
    if irrigation_source not in VALID_IRRIGATION:
        return error_response("VALIDATION_ERROR", f"Invalid irrigation source. Allowed: {', '.join(VALID_IRRIGATION)}", 400)

    with db:
        db.execute(
            """
            UPDATE farm_plots
            SET plot_name = ?, survey_number = ?, hissa_number = ?, area = ?, area_unit = ?,
                soil_type = ?, irrigation_source = ?, address_line1 = ?, landmark = ?, village = ?,
                hobli = ?, taluk = ?, district = ?, state = ?, pincode = ?,
                gps_latitude = ?, gps_longitude = ?
            WHERE id = ?
            """,
            (
                plot_name, survey_number, hissa_number, area, area_unit,
                soil_type, irrigation_source, address_line1, landmark, village,
                hobli, taluk, district, state, pincode,
                gps_lat, gps_lng, plot_id,
            ),
        )

    return jsonify({"status": "success", "message": "Plot updated successfully."}), 200


@farm_bp.route("/plots/<int:plot_id>", methods=["DELETE"])
@login_required
def delete_plot(plot_id):
    """Deletes a farm plot."""
    db = get_db()
    plot = db.execute("SELECT * FROM farm_plots WHERE id = ?", (plot_id,)).fetchone()
    if not plot:
        return error_response("NOT_FOUND", "Plot not found.", 404)

    user = g.current_user
    if user["role"] not in ("admin", "operator") and not (user["role"] == "farmer" and plot["farmer_id"] == user["id"]):
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    with db:
        db.execute("DELETE FROM farm_plots WHERE id = ?", (plot_id,))

    return jsonify({"status": "success", "message": "Plot deleted successfully."}), 200


@farm_bp.route("/reverse-geocode", methods=["POST"])
@login_required
def reverse_geocode_plot_location():
    """
    Reverse-geocodes browser-captured farm GPS coordinates into editable address fields
    using OpenStreetMap Nominatim (rate-limited, cached, no personal data sent).
    """
    from app.services.geocoding_service import GeocodingError, reverse_geocode

    data = request.get_json(silent=True) or {}
    raw_lat = data.get("latitude")
    raw_lng = data.get("longitude")
    if raw_lat in (None, "") or raw_lng in (None, ""):
        return error_response(
            "VALIDATION_ERROR",
            "Both latitude and longitude are required.",
            400,
        )
    try:
        lat = float(raw_lat)
        lng = float(raw_lng)
    except (TypeError, ValueError):
        return error_response(
            "VALIDATION_ERROR",
            "Latitude and longitude must be valid numbers.",
            400,
        )
    if lat < -90 or lat > 90 or lng < -180 or lng > 180:
        return error_response(
            "VALIDATION_ERROR",
            "Coordinates out of range (latitude -90..90, longitude -180..180).",
            400,
        )

    try:
        result = reverse_geocode(lat, lng)
    except GeocodingError as err:
        from flask import current_app
        current_app.logger.warning("Reverse geocoding failed for (%s, %s): %s", lat, lng, err)
        return error_response(
            "GEOCODING_UNAVAILABLE",
            "Address lookup service could not be reached. Please enter the farm address manually.",
            502,
        )

    return jsonify({
        "status": "success",
        "latitude": lat,
        "longitude": lng,
        **result,
    }), 200


# ============================================================================
# 2. CROP RECORDS & CROP HISTORY ENDPOINTS
# ============================================================================

@farm_bp.route("/crops", methods=["GET"])
@login_required
def list_crops():
    """Lists crop cultivation records."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized or missing farmer ID.", 403)

    db = get_db()
    plot_id = request.args.get("plot_id")
    where = ["c.farmer_id = ?"]
    params = [farmer_id]
    if plot_id:
        where.append("c.plot_id = ?")
        params.append(plot_id)

    sql = f"""
        SELECT c.id, c.farmer_id, c.plot_id, p.plot_name, p.survey_number,
               c.crop_name, c.variety, c.year, c.season, c.sowing_date, c.harvest_date,
               c.actual_harvested_quantity, c.quantity_unit, c.notes, c.created_at
        FROM crop_records c
        JOIN farm_plots p ON c.plot_id = p.id
        WHERE {' AND '.join(where)}
        ORDER BY c.year DESC, c.id DESC
    """
    rows = db.execute(sql, params).fetchall()

    return jsonify({"status": "success", "crops": [dict(r) for r in rows]}), 200


@farm_bp.route("/crops", methods=["POST"])
@login_required
def add_crop_record():
    """Adds a new seasonal crop record."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized or missing farmer ID.", 403)

    data = request.get_json(silent=True) or {}
    plot_id = data.get("plot_id")
    raw_crop_name = data.get("crop_name", "").strip()
    variety = data.get("variety", "").strip()
    year = data.get("year")
    season = data.get("season", "Kharif").strip()
    sowing_date = data.get("sowing_date")
    harvest_date = data.get("harvest_date")
    unit = data.get("quantity_unit", "Quintals").strip()
    notes = data.get("notes", "").strip()

    if not plot_id:
        return error_response("VALIDATION_ERROR", "plot_id is required.", 400, {"field": "plot_id"})
    if not raw_crop_name:
        return error_response("VALIDATION_ERROR", "crop_name is required.", 400, {"field": "crop_name"})

    crop_name = standardize_crop_name(raw_crop_name)

    try:
        year = int(year)
        if year < 2000 or year > 2100:
            raise ValueError()
    except (ValueError, TypeError):
        return error_response("VALIDATION_ERROR", "year must be between 2000 and 2100.", 400, {"field": "year"})

    if season not in VALID_SEASONS:
        return error_response("VALIDATION_ERROR", f"Invalid season. Allowed: {', '.join(VALID_SEASONS)}", 400)
    if unit not in VALID_QUANTITY_UNITS:
        return error_response("VALIDATION_ERROR", f"Invalid quantity unit. Allowed: {', '.join(VALID_QUANTITY_UNITS)}", 400)

    db = get_db()
    plot = db.execute("SELECT id FROM farm_plots WHERE id = ? AND farmer_id = ?", (plot_id, farmer_id)).fetchone()
    if not plot:
        return error_response("NOT_FOUND", "Plot not found for this farmer.", 404)

    with db:
        cur = db.execute(
            """
            INSERT INTO crop_records (
                farmer_id, plot_id, crop_name, variety, year, season,
                sowing_date, harvest_date, actual_harvested_quantity, quantity_unit, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.0, ?, ?)
            """,
            (farmer_id, plot_id, crop_name, variety, year, season, sowing_date, harvest_date, unit, notes),
        )
        crop_id = cur.lastrowid

    return jsonify({
        "status": "success",
        "message": f"Crop record created for {crop_name}.",
        "crop_id": crop_id,
        "crop_name": crop_name,
    }), 201


# ============================================================================
# 3. HARVEST RECORDS ENDPOINTS
# ============================================================================

@farm_bp.route("/harvests", methods=["GET"])
@login_required
def list_harvests():
    """Lists harvest records for a crop or farmer."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    db = get_db()
    crop_id = request.args.get("crop_record_id")
    where = ["c.farmer_id = ?"]
    params = [farmer_id]
    if crop_id:
        where.append("h.crop_record_id = ?")
        params.append(crop_id)

    sql = f"""
        SELECT h.id, h.crop_record_id, c.crop_name, c.variety, c.season, c.year,
               h.harvest_date, h.total_quantity, h.quantity_unit, h.quality_grade,
               h.storage_location, h.notes, h.created_at
        FROM harvest_records h
        JOIN crop_records c ON h.crop_record_id = c.id
        WHERE {' AND '.join(where)}
        ORDER BY h.harvest_date DESC, h.id DESC
    """
    rows = db.execute(sql, params).fetchall()

    return jsonify({"status": "success", "harvests": [dict(r) for r in rows]}), 200


@farm_bp.route("/harvests", methods=["POST"])
@login_required
def add_harvest_record():
    """
    Records harvested yield and increments crop_records.actual_harvested_quantity.
    """
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    data = request.get_json(silent=True) or {}
    crop_record_id = data.get("crop_record_id")
    harvest_date = str(data.get("harvest_date") or "").strip()
    quality_grade = str(data.get("quality_grade") or "Grade A").strip()
    storage_loc = str(data.get("storage_location") or "Farm Godown / Home").strip()
    notes = str(data.get("notes") or "").strip()

    if not crop_record_id:
        return error_response("VALIDATION_ERROR", "crop_record_id is required.", 400, {"field": "crop_record_id"})
    if not harvest_date:
        return error_response("VALIDATION_ERROR", "harvest_date is required.", 400, {"field": "harvest_date"})
    if quality_grade not in VALID_QUALITY_GRADES:
        return error_response("VALIDATION_ERROR", f"Invalid quality_grade. Allowed: {', '.join(VALID_QUALITY_GRADES)}", 400)

    try:
        total_quantity = float(data.get("total_quantity", 0))
        if total_quantity <= 0:
            raise ValueError()
    except (ValueError, TypeError):
        return error_response("VALIDATION_ERROR", "total_quantity must be a positive number.", 400)

    db = get_db()
    crop = db.execute("SELECT * FROM crop_records WHERE id = ? AND farmer_id = ?", (crop_record_id, farmer_id)).fetchone()
    if not crop:
        return error_response("NOT_FOUND", "Crop record not found.", 404)

    unit = str(data.get("quantity_unit") or crop["quantity_unit"]).strip()
    if unit not in VALID_QUANTITY_UNITS:
        return error_response("VALIDATION_ERROR", f"Invalid quantity unit. Allowed: {', '.join(VALID_QUANTITY_UNITS)}", 400)

    converted_qty = convert_quantity(total_quantity, unit, crop["quantity_unit"])
    if converted_qty is None:
        return error_response(
            "VALIDATION_ERROR",
            f"Cannot mix unit '{unit}' with crop unit '{crop['quantity_unit']}'.",
            400,
            {"field": "quantity_unit"},
        )

    with db:
        cur = db.execute(
            """
            INSERT INTO harvest_records (crop_record_id, harvest_date, total_quantity, quantity_unit, quality_grade, storage_location, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (crop_record_id, harvest_date, total_quantity, unit, quality_grade, storage_loc, notes),
        )
        harvest_id = cur.lastrowid

        # Update cumulative harvested quantity on crop record in crop's canonical unit
        db.execute(
            """
            UPDATE crop_records
            SET actual_harvested_quantity = actual_harvested_quantity + ?,
                harvest_date = COALESCE(harvest_date, ?)
            WHERE id = ?
            """,
            (converted_qty, harvest_date, crop_record_id),
        )

    return jsonify({
        "status": "success",
        "message": f"Harvest of {total_quantity} {unit} recorded.",
        "harvest_id": harvest_id,
    }), 201


# ============================================================================
# 4. SALES RECORDS ENDPOINTS (TRANSPARENT REVENUE CALCULATIONS)
# ============================================================================

@farm_bp.route("/sales", methods=["GET"])
@login_required
def list_sales():
    """Lists sales transactions."""
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    db = get_db()
    crop_id = request.args.get("crop_record_id")
    where = ["c.farmer_id = ?"]
    params = [farmer_id]
    if crop_id:
        where.append("s.crop_record_id = ?")
        params.append(crop_id)

    sql = f"""
        SELECT s.id, s.crop_record_id, c.crop_name, c.variety, c.season, c.year,
               s.sale_date, s.quantity_sold, s.price_per_unit, s.gross_revenue,
               s.buyer_market, s.payment_status, s.notes, s.created_at
        FROM sales_records s
        JOIN crop_records c ON s.crop_record_id = c.id
        WHERE {' AND '.join(where)}
        ORDER BY s.sale_date DESC, s.id DESC
    """
    rows = db.execute(sql, params).fetchall()

    return jsonify({"status": "success", "sales": [dict(r) for r in rows]}), 200


@farm_bp.route("/sales", methods=["POST"])
@login_required
def add_sales_record():
    """
    Records a sale of harvested crop.
    Validates that quantity_sold does not exceed available harvested quantity.
    Calculates gross_revenue = quantity_sold * price_per_unit.
    Never labels gross revenue as profit.
    """
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    data = request.get_json(silent=True) or {}
    crop_record_id = data.get("crop_record_id")
    sale_date = str(data.get("sale_date") or "").strip()
    buyer_market = str(data.get("buyer_market") or "APMC Mandi").strip()
    payment_status = str(data.get("payment_status") or "Received").strip()
    notes = str(data.get("notes") or "").strip()

    if not crop_record_id:
        return error_response("VALIDATION_ERROR", "crop_record_id is required.", 400, {"field": "crop_record_id"})
    if not sale_date:
        return error_response("VALIDATION_ERROR", "sale_date is required.", 400, {"field": "sale_date"})
    if not buyer_market:
        return error_response("VALIDATION_ERROR", "buyer_market is required.", 400, {"field": "buyer_market"})
    if payment_status not in VALID_PAYMENT_STATUSES:
        return error_response("VALIDATION_ERROR", f"Invalid payment_status. Allowed: {', '.join(VALID_PAYMENT_STATUSES)}", 400)

    try:
        quantity_sold = float(data.get("quantity_sold", 0))
        price_per_unit = float(data.get("price_per_unit", 0))
        if quantity_sold <= 0 or price_per_unit <= 0:
            raise ValueError()
    except (ValueError, TypeError):
        return error_response("VALIDATION_ERROR", "quantity_sold and price_per_unit must be positive numbers.", 400)

    db = get_db()
    crop = db.execute("SELECT * FROM crop_records WHERE id = ? AND farmer_id = ?", (crop_record_id, farmer_id)).fetchone()
    if not crop:
        return error_response("NOT_FOUND", "Crop record not found.", 404)

    # Check total harvested vs already sold
    harvested_total = crop["actual_harvested_quantity"]
    already_sold_row = db.execute(
        "SELECT COALESCE(SUM(quantity_sold), 0) AS sold FROM sales_records WHERE crop_record_id = ?",
        (crop_record_id,),
    ).fetchone()
    already_sold = already_sold_row["sold"]

    available_stock = harvested_total - already_sold
    if quantity_sold > available_stock:
        return error_response(
            "VALIDATION_ERROR",
            f"Quantity sold ({quantity_sold} {crop['quantity_unit']}) exceeds available stock ({available_stock:.2f} {crop['quantity_unit']}). Total harvested: {harvested_total:.2f}, already sold: {already_sold:.2f}.",
            400,
            {"field": "quantity_sold", "available_stock": available_stock},
        )

    # Calculate gross revenue (strictly gross sales revenue, not profit)
    gross_revenue = round(quantity_sold * price_per_unit, 2)

    with db:
        cur = db.execute(
            """
            INSERT INTO sales_records (crop_record_id, sale_date, quantity_sold, price_per_unit, gross_revenue, buyer_market, payment_status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (crop_record_id, sale_date, quantity_sold, price_per_unit, gross_revenue, buyer_market, payment_status, notes),
        )
        sale_id = cur.lastrowid

    return jsonify({
        "status": "success",
        "message": f"Sale of {quantity_sold} {crop['quantity_unit']} recorded. Gross Revenue: ₹{gross_revenue:,.2f}.",
        "sale_id": sale_id,
        "gross_revenue": gross_revenue,
        "remaining_stock": round(available_stock - quantity_sold, 2),
    }), 201


# ============================================================================
# 5. FARM SUMMARY & STOCK OVERVIEW
# ============================================================================

@farm_bp.route("/summary", methods=["GET"])
@login_required
def get_farm_summary():
    """
    Returns aggregated farm metrics:
    - Total plots & acreage
    - Active crops
    - Total harvest & remaining stock
    - Cumulative gross sales revenue
    """
    farmer_id = get_target_farmer_id()
    if not farmer_id:
        return error_response("FORBIDDEN", "Unauthorized.", 403)

    db = get_db()

    plots = db.execute("SELECT id, area, area_unit FROM farm_plots WHERE farmer_id = ?", (farmer_id,)).fetchall()
    total_plots = len(plots)
    total_area_acres = sum(
        p["area"] * (1.0 if p["area_unit"] == "Acres" else (0.025 if p["area_unit"] == "Guntas" else 2.471))
        for p in plots
    )

    crops = db.execute("SELECT id, crop_name, actual_harvested_quantity, quantity_unit FROM crop_records WHERE farmer_id = ?", (farmer_id,)).fetchall()
    active_crops_count = len(crops)

    sales_by_crop_rows = db.execute(
        """
        SELECT c.quantity_unit,
               COALESCE(SUM(s.gross_revenue), 0) AS gross_rev,
               COALESCE(SUM(s.quantity_sold), 0) AS sold_qty
        FROM sales_records s
        JOIN crop_records c ON s.crop_record_id = c.id
        WHERE c.farmer_id = ?
        GROUP BY c.quantity_unit
        """,
        (farmer_id,),
    ).fetchall()

    unit_totals = {}
    for c in crops:
        u = c["quantity_unit"] or "Quintals"
        bucket = unit_totals.setdefault(u, {"harvested": 0.0, "sold": 0.0})
        bucket["harvested"] += float(c["actual_harvested_quantity"] or 0.0)

    total_gross_rev = 0.0
    for sr in sales_by_crop_rows:
        u = sr["quantity_unit"] or "Quintals"
        bucket = unit_totals.setdefault(u, {"harvested": 0.0, "sold": 0.0})
        bucket["sold"] += float(sr["sold_qty"] or 0.0)
        total_gross_rev += float(sr["gross_rev"] or 0.0)

    unit_breakdown = {
        u: {
            "harvested": round(vals["harvested"], 2),
            "sold": round(vals["sold"], 2),
            "remaining": round(max(0.0, vals["harvested"] - vals["sold"]), 2),
        }
        for u, vals in unit_totals.items()
    }

    has_mixed_units = len(unit_breakdown) > 1
    mass_only = bool(unit_breakdown) and all(u in MASS_UNIT_TO_KG for u in unit_breakdown)

    if len(unit_breakdown) == 0:
        primary_unit = "Quintals"
        total_harvested_quantity = 0.0
        total_sold_quantity = 0.0
        remaining_stock = 0.0
    elif len(unit_breakdown) == 1:
        primary_unit = next(iter(unit_breakdown))
        only = unit_breakdown[primary_unit]
        total_harvested_quantity = only["harvested"]
        total_sold_quantity = only["sold"]
        remaining_stock = only["remaining"]
    else:
        primary_unit = "Mixed"
        total_harvested_quantity = None
        total_sold_quantity = None
        remaining_stock = None

    mass_totals_kg = None
    if mass_only:
        h_kg = sum(vals["harvested"] * MASS_UNIT_TO_KG[u] for u, vals in unit_breakdown.items())
        s_kg = sum(vals["sold"] * MASS_UNIT_TO_KG[u] for u, vals in unit_breakdown.items())
        mass_totals_kg = {
            "harvested_kg": round(h_kg, 2),
            "sold_kg": round(s_kg, 2),
            "remaining_kg": round(max(0.0, h_kg - s_kg), 2),
        }

    return jsonify({
        "status": "success",
        "farmer_id": farmer_id,
        "total_plots": total_plots,
        "total_area_acres": round(total_area_acres, 2),
        "active_crops_count": active_crops_count,
        "primary_unit": primary_unit,
        "has_mixed_units": has_mixed_units,
        "unit_breakdown": unit_breakdown,
        "mass_totals_kg": mass_totals_kg,
        "total_harvested_quantity": total_harvested_quantity,
        "total_sold_quantity": total_sold_quantity,
        "remaining_stock": remaining_stock,
        "total_gross_revenue": round(total_gross_rev, 2),
    }), 200

