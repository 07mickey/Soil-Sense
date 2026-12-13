"""Automated localization completeness and persistence verification."""

import pathlib
import re


STATIC_JS = pathlib.Path(__file__).resolve().parent.parent / "app" / "static" / "js"
EN_FILE = STATIC_JS / "i18n" / "en.js"
KN_FILE = STATIC_JS / "i18n" / "kn.js"

KEY_VALUE_RE = re.compile(r'"([^"]+)"\s*:\s*"([^"]*)"')
STATIC_T_CALL_RE = re.compile(r'\bt\("([a-zA-Z0-9_.-]+)"\s*[,)]')


def _parse_dict(path: pathlib.Path) -> dict[str, str]:
    return dict(KEY_VALUE_RE.findall(path.read_text(encoding="utf-8")))


def test_en_and_kn_dictionary_parity_and_non_empty():
    en = _parse_dict(EN_FILE)
    kn = _parse_dict(KN_FILE)

    assert len(en) >= 350
    assert set(en.keys()) == set(kn.keys()), (
        f"Missing in kn: {sorted(set(en) - set(kn))}, "
        f"Extra in kn: {sorted(set(kn) - set(en))}"
    )

    empty_en = [k for k, v in en.items() if not v.strip()]
    empty_kn = [k for k, v in kn.items() if not v.strip()]
    assert not empty_en, f"Empty English translations: {empty_en}"
    assert not empty_kn, f"Empty Kannada translations: {empty_kn}"


def test_all_static_t_keys_exist_in_both_dictionaries():
    en = _parse_dict(EN_FILE)
    kn = _parse_dict(KN_FILE)

    missing_en = set()
    missing_kn = set()

    for js_file in STATIC_JS.rglob("*.js"):
        if js_file.parent.name == "i18n":
            continue
        text = js_file.read_text(encoding="utf-8")
        for key in STATIC_T_CALL_RE.findall(text):
            if key not in en:
                missing_en.add((js_file.name, key))
            if key not in kn:
                missing_kn.add((js_file.name, key))

    assert not missing_en, f"Missing English keys referenced in JS: {sorted(missing_en)}"
    assert not missing_kn, f"Missing Kannada keys referenced in JS: {sorted(missing_kn)}"


def test_language_preference_api_persistence(tmp_path):
    from app import create_app
    from app.db import init_db

    db_path = str(tmp_path / "i18n_test.db")
    app = create_app({"TESTING": True, "DATABASE": db_path})
    with app.app_context():
        init_db()
    client = app.test_client()
    csrf = client.get("/api/auth/csrf-token").get_json()["csrf_token"]
    headers = {"X-CSRF-Token": csrf}

    reg = client.post(
        "/api/auth/register",
        json={
            "name": "Kannada Farmer",
            "phone": "+919800001234",
            "password": "StrongPassword123",
            "preferred_language": "kn",
        },
        headers=headers,
    )
    assert reg.status_code == 201
    assert reg.get_json()["user"]["preferred_language"] == "kn"

    login = client.post(
        "/api/auth/login",
        json={"phone": "+919800001234", "password": "StrongPassword123"},
        headers=headers,
    )
    assert login.status_code == 200
    body = login.get_json()
    assert body["user"]["preferred_language"] == "kn"

    auth_headers = {"X-CSRF-Token": body["csrf_token"]}
    put_en = client.put(
        "/api/auth/language",
        json={"preferred_language": "en"},
        headers=auth_headers,
    )
    assert put_en.status_code == 200
    assert put_en.get_json()["preferred_language"] == "en"
    assert client.get("/api/auth/me").get_json()["user"]["preferred_language"] == "en"

    patch_kn = client.patch(
        "/api/auth/language",
        json={"preferred_language": "kn"},
        headers=auth_headers,
    )
    assert patch_kn.status_code == 200
    assert patch_kn.get_json()["preferred_language"] == "kn"
    assert client.get("/api/auth/me").get_json()["user"]["preferred_language"] == "kn"

    invalid = client.put(
        "/api/auth/language",
        json={"preferred_language": "fr"},
        headers=auth_headers,
    )
    assert invalid.status_code == 400
