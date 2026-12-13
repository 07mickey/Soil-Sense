import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse"
MIN_INTERVAL_SECONDS = 1.0
PINCODE_RE = re.compile(r"^\d{6}$")

_rate_lock = threading.Lock()
_last_request_ts = 0.0
_cache_lock = threading.Lock()
_lookup_cache = {}


class GeocodingError(Exception):
    """Raised when the upstream reverse-geocoding provider cannot return a result."""


def clear_cache():
    """Clears the in-memory reverse-geocoding cache (useful for tests)."""
    with _cache_lock:
        _lookup_cache.clear()


def _build_user_agent():
    contact = (os.environ.get("GEOCODING_CONTACT") or "").strip()
    if contact:
        return f"SOIL-SENSE-SoilTestingPortal/1.0 ({contact})"
    return "SOIL-SENSE-SoilTestingPortal/1.0"


def map_nominatim_address(raw_address):
    """
    Carefully maps OpenStreetMap Nominatim address components into Soil Sense farm plot fields.
    Only populates fields that are reliably present and never invents missing values.
    """
    addr = raw_address if isinstance(raw_address, dict) else {}

    road = (
        addr.get("road")
        or addr.get("street")
        or addr.get("pedestrian")
        or addr.get("neighbourhood")
        or addr.get("residential")
        or ""
    ).strip()
    house_number = str(addr.get("house_number") or "").strip()
    address_line1 = f"{house_number} {road}".strip() if (house_number and road) else road

    landmark = (
        addr.get("amenity")
        or addr.get("building")
        or addr.get("shop")
        or addr.get("tourism")
        or addr.get("historic")
        or addr.get("leisure")
        or ""
    ).strip()
    if landmark and landmark.lower() == address_line1.lower():
        landmark = ""

    village = (
        addr.get("village")
        or addr.get("hamlet")
        or addr.get("town")
        or addr.get("suburb")
        or ""
    ).strip()

    # Nominatim does not reliably include Indian hobli boundaries.
    hobli = str(addr.get("hobli") or "").strip()

    taluk = (addr.get("county") or addr.get("subdistrict") or "").strip()
    district = (addr.get("state_district") or addr.get("district") or "").strip()
    state = (addr.get("state") or "").strip()

    raw_postcode = str(addr.get("postcode") or "").replace(" ", "").strip()
    pincode = raw_postcode if PINCODE_RE.match(raw_postcode) else ""

    mapped = {
        "address_line1": address_line1,
        "landmark": landmark,
        "village": village,
        "hobli": hobli,
        "taluk": taluk,
        "district": district,
        "state": state,
        "pincode": pincode,
    }
    detected_fields = [k for k, v in mapped.items() if v]
    return mapped, detected_fields


def _fetch_nominatim_json(latitude, longitude, base_url=None, timeout=6):
    """Performs a single rate-limited HTTP GET against the configured reverse-geocoding URL."""
    global _last_request_ts

    url_base = (base_url or os.environ.get("GEOCODING_PROVIDER_URL") or DEFAULT_NOMINATIM_URL).strip()
    params = urllib.parse.urlencode({
        "format": "jsonv2",
        "lat": f"{latitude:.6f}",
        "lon": f"{longitude:.6f}",
        "addressdetails": 1,
        "zoom": 18,
    })
    url = f"{url_base}?{params}"

    with _rate_lock:
        now = time.monotonic()
        wait = MIN_INTERVAL_SECONDS - (now - _last_request_ts)
        if wait > 0:
            time.sleep(wait)
        _last_request_ts = time.monotonic()

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": _build_user_agent(),
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
            return json.loads(body)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as err:
        raise GeocodingError(f"Reverse-geocoding lookup failed: {err}") from err


def reverse_geocode(latitude, longitude, base_url=None):
    """
    Resolves latitude/longitude into structured address fields using cached,
    rate-limited OpenStreetMap Nominatim reverse geocoding.
    """
    cache_key = (round(float(latitude), 4), round(float(longitude), 4))
    with _cache_lock:
        cached = _lookup_cache.get(cache_key)
    if cached is not None:
        return {**cached, "cached": True}

    payload = _fetch_nominatim_json(float(latitude), float(longitude), base_url=base_url)
    if not isinstance(payload, dict) or "error" in payload:
        raise GeocodingError("No address found for the supplied coordinates.")

    address, detected_fields = map_nominatim_address(payload.get("address"))
    result = {
        "address": address,
        "detected_fields": detected_fields,
        "display_name": str(payload.get("display_name") or "").strip(),
        "attribution": "Address data © OpenStreetMap contributors",
        "cached": False,
    }
    with _cache_lock:
        _lookup_cache[cache_key] = result
    return result
