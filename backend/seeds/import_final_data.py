#!/usr/bin/env python3
"""Clear and reload HealthFix masters from healthfix_final_data.xlsx.

Representatives that already exist are kept. Only head-quarter mapping
(and user-name fill when a linked user is blank) is applied.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_EXCEL = Path(__file__).resolve().parent / "data" / "healthfix_final_data.xlsx"

HQ_ALIASES = {
    "HUBLI": "HUBLI",
    "HUBBALLI": "HUBLI",
    "GADAG": "GADAG",
    "BELAGAVI": "BELAGAVI",
    "BELAGAUM": "BELAGAVI",
    "BELAGAVI1": "BELAGAVI",
    "BELAGAVI 1": "BELAGAVI",
    "BELAGAVI2": "BELAGAVI",
    "BELAGAVI 2": "BELAGAVI",
    "BELAGAUM-2": "BELAGAVI",
    "BELAGAUM2": "BELAGAVI",
    "SIRSI": "SIRSI",
    "YELLAPUR": "SIRSI",
    "GOA": "GOA",
    "MADGOAN": "GOA",
    "MADGAON": "GOA",
}

DOCTOR_AREA_ALIASES = {
    "CHADRAGUTTI": "CHANDRAGUTTI",
    "GAJENDRAGAD": "GAJENDRAGADA",
    "NAVALAGUNDA/ HUBLI": "NAVALAGUNDA",
    "NAVALAGUNDA/HUBLI": "NAVALAGUNDA",
    "MBBS": "GADAG",
}

SKIP_AREAS = {"MBBS"}


def cell(v) -> str:
    if v is None:
        return ""
    return str(v).strip()


def norm_key(s: str) -> str:
    s = cell(s).upper().replace(".", " ")
    return re.sub(r"\s+", " ", s).strip()


def map_hq(raw: str) -> str | None:
    key = norm_key(raw)
    if not key:
        return None
    if key in HQ_ALIASES:
        return HQ_ALIASES[key]
    key = key.rstrip(".")
    return HQ_ALIASES.get(key)


def mobile10(v) -> str:
    digits = re.sub(r"\D", "", cell(v))
    if len(digits) > 10:
        digits = digits[-10:]
    return digits


def name_tokens(value: str) -> list[str]:
    text = norm_key(value).replace("HF ", " ")
    text = re.sub(r"[^A-Z0-9 ]", " ", text)
    return [tok for tok in text.split() if tok and tok != "HF"]


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            curr.append(min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = curr
    return prev[-1]


def tokens_match(a: str, b: str) -> bool:
    if a == b:
        return True
    if min(len(a), len(b)) >= 4 and (a.startswith(b) or b.startswith(a)):
        return True
    return levenshtein(a, b) <= 2


def names_match(excel_name: str, existing_name: str) -> bool:
    left = name_tokens(excel_name)
    right = name_tokens(existing_name)
    if not left or not right:
        return False
    if left[-1] and right[-1] and tokens_match(left[-1], right[-1]):
        return True
    return tokens_match(left[0], right[0]) and any(
        tokens_match(tok, other) for tok in left for other in right
    )


def activity_value(raw: str) -> str:
    value = cell(raw)
    if not value:
        return ""
    try:
        float(value)
        return ""
    except ValueError:
        return value


def product_norm(name: str) -> str:
    text = norm_key(name)
    replacements = {
        "TABLETS": "TABS",
        "TABLET": "TABS",
        "CAPSULES": "CAPS",
        "CAPSULE": "CAPS",
        "TAB": "TABS",
        "NERVE": "NERV",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    return re.sub(r"[^A-Z0-9]", "", text)


def load_excel(path: Path) -> dict:
    wb = load_workbook(path, data_only=True)
    hqs = [cell(r[0]) for r in list(wb["head_quarter"].iter_rows(values_only=True))[1:] if cell(r[0])]
    areas = []
    for row in list(wb["area_master"].iter_rows(values_only=True))[1:]:
        name, hq = cell(row[0]), cell(row[1] if len(row) > 1 else "")
        if not name or norm_key(name) in SKIP_AREAS:
            continue
        mapped = map_hq(hq)
        if not mapped:
            raise ValueError(f"Unknown HQ for area {name!r}: {hq!r}")
        areas.append({"name": name, "hq": mapped})

    doctors = []
    for row in list(wb["doctor_master"].iter_rows(values_only=True))[1:]:
        name = cell(row[0] if row else "")
        if not name:
            continue
        area = cell(row[1] if len(row) > 1 else "")
        hq = map_hq(cell(row[2] if len(row) > 2 else ""))
        degree = cell(row[4] if len(row) > 4 else "")
        area_key = norm_key(area)
        if area_key in DOCTOR_AREA_ALIASES:
            if area_key == "MBBS" and not degree:
                degree = "MBBS"
            area = DOCTOR_AREA_ALIASES[area_key]
        if not hq:
            raise ValueError(f"Unknown HQ for doctor {name!r}")
        doctors.append(
            {
                "full_name": name,
                "city": area,
                "hq": hq,
                "type_of_activity": activity_value(row[3] if len(row) > 3 else ""),
                "degree": degree,
                "mobile": mobile10(row[5] if len(row) > 5 else ""),
            }
        )

    chemists = []
    for row in list(wb["chemist_master"].iter_rows(values_only=True))[1:]:
        name = cell(row[0] if row else "")
        if not name:
            continue
        hq = map_hq(cell(row[2] if len(row) > 2 else ""))
        if not hq:
            raise ValueError(f"Unknown HQ for chemist {name!r}")
        chemists.append(
            {
                "name": name,
                "search_place": cell(row[1] if len(row) > 1 else ""),
                "hq": hq,
            }
        )

    reps = []
    for row in list(wb["rep_master"].iter_rows(values_only=True))[1:]:
        name = cell(row[0] if row else "")
        if not name:
            continue
        hq = map_hq(cell(row[1] if len(row) > 1 else ""))
        if not hq:
            raise ValueError(f"Unknown HQ for representative {name!r}")
        reps.append({"name": name, "hq": hq, "mobile": mobile10(row[2] if len(row) > 2 else "")})

    products = []
    for row in list(wb["product"].iter_rows(values_only=True))[1:]:
        name = cell(row[0] if row else "")
        if name:
            products.append({"name": name})

    return {
        "hqs": hqs,
        "areas": areas,
        "doctors": doctors,
        "chemists": chemists,
        "reps": reps,
        "products": products,
    }


def dsn_from_env() -> str:
    env_path = ROOT / ".env"
    dsn = os.environ.get("DB_CONNECTION_STRING", "").strip().strip('"')
    if not dsn and env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            if "DB_CONNECTION_STRING" in line and "=" in line:
                dsn = line.split("=", 1)[1].strip().strip('"')
                break
    if not dsn:
        dsn = "host=localhost user=postgres password=postpass dbname=healthfix port=5432 sslmode=disable"
    return dsn


def match_existing_rep(excel_rep: dict, existing: list[dict], used: set[int]) -> dict | None:
    mobile = excel_rep["mobile"]
    if mobile:
        for rep in existing:
            if rep["id"] in used:
                continue
            if mobile10(rep.get("mobile")) == mobile:
                return rep
    for rep in existing:
        if rep["id"] in used:
            continue
        if names_match(excel_rep["name"], rep.get("name") or ""):
            return rep
    return None


class SqlImporter:
    def __init__(self, dsn: str):
        import psycopg2

        self.conn = psycopg2.connect(dsn)
        self.conn.autocommit = False

    def close(self):
        self.conn.close()

    def run(self, data: dict):
        with self.conn.cursor() as cur:
            packing_by_norm = self._existing_packing(cur)
            self._detach_transactions(cur)
            hq_ids = self._replace_hqs(cur, data["hqs"])
            area_ids = self._replace_areas(cur, data["areas"], hq_ids)
            self._replace_doctors(cur, data["doctors"], hq_ids)
            self._replace_chemists(cur, data["chemists"], hq_ids)
            self._replace_products(cur, data["products"], packing_by_norm)
            self._map_representatives(cur, data["reps"], hq_ids)
            self._remap_stockists(cur, hq_ids)
            self._drop_unused_hqs(cur, set(hq_ids.values()))
        self.conn.commit()
        print("SQL import committed")

    def _existing_packing(self, cur) -> dict[str, str]:
        cur.execute("SELECT name, packing FROM product_masters")
        out = {}
        for name, packing in cur.fetchall():
            if packing:
                out[product_norm(name)] = packing
        return out

    def _detach_transactions(self, cur):
        cur.execute("SELECT COUNT(*) FROM daily_call_reports")
        dcr = cur.fetchone()[0]
        cur.execute("SELECT COUNT(*) FROM order_lines")
        orders = cur.fetchone()[0]
        print(f"Existing DCR rows: {dcr}; order lines: {orders}")
        if dcr:
            cur.execute(
                """
                UPDATE daily_call_reports
                SET doctor_id = NULL, chemist_id = NULL, area_id = NULL, assigned_area_id = NULL
                """
            )
        if orders:
            raise RuntimeError("order_lines exist; refusing to delete product masters")

    def _replace_hqs(self, cur, names: list[str]) -> dict[str, int]:
        ids = {}
        for name in names:
            cur.execute("SELECT id FROM area_masters WHERE LOWER(name) = LOWER(%s)", (name,))
            row = cur.fetchone()
            if row:
                cur.execute(
                    "UPDATE area_masters SET name = %s, status = 'active', updated_at = NOW() WHERE id = %s",
                    (name, row[0]),
                )
                ids[name] = row[0]
            else:
                cur.execute(
                    """
                    INSERT INTO area_masters (name, status, created_at, updated_at)
                    VALUES (%s, 'active', NOW(), NOW()) RETURNING id
                    """,
                    (name,),
                )
                ids[name] = cur.fetchone()[0]
        print("Head quarters:", ids)
        return ids

    def _replace_areas(self, cur, areas: list[dict], hq_ids: dict[str, int]) -> dict[str, int]:
        cur.execute("DELETE FROM head_quarter_areas")
        cur.execute("DELETE FROM areas")
        ids = {}
        for area in areas:
            cur.execute(
                """
                INSERT INTO areas (name, status, created_at, updated_at)
                VALUES (%s, 'active', NOW(), NOW()) RETURNING id
                """,
                (area["name"],),
            )
            area_id = cur.fetchone()[0]
            ids[area["name"]] = area_id
            cur.execute(
                "INSERT INTO head_quarter_areas (head_quarter_id, area_id) VALUES (%s, %s)",
                (hq_ids[area["hq"]], area_id),
            )
        print(f"Areas imported: {len(ids)}")
        return ids

    def _replace_doctors(self, cur, doctors: list[dict], hq_ids: dict[str, int]):
        cur.execute("DELETE FROM doctor_masters")
        for doc in doctors:
            cur.execute(
                """
                INSERT INTO doctor_masters (
                  full_name, degree, type_of_activity, number_of_visits, city, mobile,
                  area_id, status, created_at, updated_at
                ) VALUES (%s,%s,%s,0,%s,%s,%s,'active',NOW(),NOW())
                """,
                (
                    doc["full_name"],
                    doc["degree"],
                    doc["type_of_activity"],
                    doc["city"],
                    doc["mobile"],
                    hq_ids[doc["hq"]],
                ),
            )
        print(f"Doctors imported: {len(doctors)}")

    def _replace_chemists(self, cur, chemists: list[dict], hq_ids: dict[str, int]):
        cur.execute("DELETE FROM chemist_masters")
        for chem in chemists:
            cur.execute(
                """
                INSERT INTO chemist_masters (
                  name, search_place, area_id, status, created_at, updated_at
                ) VALUES (%s,%s,%s,'active',NOW(),NOW())
                """,
                (chem["name"], chem["search_place"], hq_ids[chem["hq"]]),
            )
        print(f"Chemists imported: {len(chemists)}")

    def _replace_products(self, cur, products: list[dict], packing_by_norm: dict[str, str]):
        cur.execute("DELETE FROM product_masters")
        for i, product in enumerate(products, 1):
            packing = packing_by_norm.get(product_norm(product["name"]), "")
            if not packing:
                needle = product_norm(product["name"])
                token = re.sub(r"[^A-Z0-9]", "", norm_key(product["name"]).split()[0])
                for old_norm, old_pack in packing_by_norm.items():
                    if needle[:6] and (needle[:6] in old_norm or old_norm.startswith(token[:6])):
                        packing = old_pack
                        break
            code = f"HF-MED-{i:03d}"
            cur.execute(
                """
                INSERT INTO product_masters (
                  product_code, name, packing, category, description, status, created_at, updated_at
                ) VALUES (%s,%s,%s,'medical',%s,'active',NOW(),NOW())
                """,
                (code, product["name"], packing, packing),
            )
        print(f"Products imported: {len(products)}")

    def _map_representatives(self, cur, excel_reps: list[dict], hq_ids: dict[str, int]):
        cur.execute("SELECT id, name, code, mobile, email, territory, status FROM representative_masters")
        existing = [
            {
                "id": r[0],
                "name": r[1],
                "code": r[2],
                "mobile": r[3],
                "email": r[4],
                "territory": r[5],
                "status": r[6],
            }
            for r in cur.fetchall()
        ]
        used: set[int] = set()
        for excel_rep in excel_reps:
            match = match_existing_rep(excel_rep, existing, used)
            hq_id = hq_ids[excel_rep["hq"]]
            if match:
                used.add(match["id"])
                cur.execute(
                    "UPDATE representative_masters SET territory = %s, updated_at = NOW() WHERE id = %s",
                    (excel_rep["hq"], match["id"]),
                )
                cur.execute(
                    "DELETE FROM representative_head_quarters WHERE representative_id = %s",
                    (match["id"],),
                )
                cur.execute(
                    """
                    INSERT INTO representative_head_quarters (representative_id, head_quarter_id)
                    VALUES (%s, %s)
                    """,
                    (match["id"], hq_id),
                )
                self._map_user_names(cur, match)
                print(f"  kept rep {match['id']} {match['name']} -> {excel_rep['hq']}")
            else:
                cur.execute(
                    """
                    INSERT INTO representative_masters (name, mobile, territory, status, created_at, updated_at)
                    VALUES (%s,%s,%s,'active',NOW(),NOW()) RETURNING id
                    """,
                    (excel_rep["name"].replace("HF ", "").strip(), excel_rep["mobile"], excel_rep["hq"]),
                )
                new_id = cur.fetchone()[0]
                cur.execute(
                    """
                    INSERT INTO representative_head_quarters (representative_id, head_quarter_id)
                    VALUES (%s, %s)
                    """,
                    (new_id, hq_id),
                )
                print(f"  created rep {new_id} {excel_rep['name']} -> {excel_rep['hq']}")

        for rep in existing:
            if rep["id"] in used:
                continue
            mapped = map_hq(rep.get("territory") or "")
            if not mapped or mapped not in hq_ids:
                print(f"  left unmapped extra rep {rep['id']} {rep['name']}")
                continue
            cur.execute(
                "DELETE FROM representative_head_quarters WHERE representative_id = %s",
                (rep["id"],),
            )
            cur.execute(
                """
                INSERT INTO representative_head_quarters (representative_id, head_quarter_id)
                VALUES (%s, %s)
                """,
                (rep["id"], hq_ids[mapped]),
            )
            self._map_user_names(cur, rep)
            print(f"  mapped extra rep {rep['id']} {rep['name']} -> {mapped}")

    def _map_user_names(self, cur, rep: dict):
        cur.execute(
            "SELECT id, firstname, lastname FROM users WHERE representative_id = %s",
            (rep["id"],),
        )
        for user_id, first, last in cur.fetchall():
            first = (first or "").strip()
            last = (last or "").strip()
            if first or last:
                continue
            parts = (rep.get("name") or "").split()
            new_first = parts[0] if parts else "Representative"
            new_last = " ".join(parts[1:]) if len(parts) > 1 else ""
            cur.execute(
                "UPDATE users SET firstname = %s, lastname = %s, updated_at = NOW() WHERE id = %s",
                (new_first, new_last, user_id),
            )
            print(f"    filled blank user name for user {user_id}")

    def _remap_stockists(self, cur, hq_ids: dict[str, int]):
        cur.execute("SELECT id, name FROM area_masters")
        current = {row[0]: row[1] for row in cur.fetchall()}
        cur.execute("SELECT id, area_id FROM stockist_masters")
        for stockist_id, area_id in cur.fetchall():
            if not area_id:
                continue
            mapped = map_hq(current.get(area_id, ""))
            if mapped and mapped in hq_ids and hq_ids[mapped] != area_id:
                cur.execute(
                    "UPDATE stockist_masters SET area_id = %s, updated_at = NOW() WHERE id = %s",
                    (hq_ids[mapped], stockist_id),
                )

    def _drop_unused_hqs(self, cur, keep_ids: set[int]):
        cur.execute("SELECT id, name FROM area_masters")
        for hq_id, name in cur.fetchall():
            if hq_id in keep_ids:
                continue
            cur.execute("SELECT COUNT(*) FROM doctor_masters WHERE area_id = %s", (hq_id,))
            doctors = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM chemist_masters WHERE area_id = %s", (hq_id,))
            chemists = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM stockist_masters WHERE area_id = %s", (hq_id,))
            stockists = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM representative_head_quarters WHERE head_quarter_id = %s", (hq_id,))
            reps = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM daily_call_reports WHERE area_id = %s", (hq_id,))
            dcr = cur.fetchone()[0]
            if any([doctors, chemists, stockists, reps, dcr]):
                print(f"Keeping unused HQ {name} because it is still referenced")
                continue
            cur.execute("DELETE FROM head_quarter_areas WHERE head_quarter_id = %s", (hq_id,))
            cur.execute("DELETE FROM area_masters WHERE id = %s", (hq_id,))
            print(f"Removed unused HQ {name}")


class ApiClient:
    def __init__(self, base: str, email: str, password: str):
        self.base = base.rstrip("/")
        login = self.request("POST", "/api/login", {"email": email, "password": password}, auth=False)
        self.token = login["token"]

    def request(self, method: str, path: str, payload=None, auth=True):
        data = None if payload is None else json.dumps(payload).encode()
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")
            raise RuntimeError(f"{method} {path} -> {e.code} {body}") from e

    def list_all(self, path: str) -> list[dict]:
        page = 1
        rows = []
        while True:
            body = self.request("GET", f"{path}?page={page}&limit=200")
            chunk = body.get("data") or []
            rows.extend(chunk)
            total = body.get("total") or 0
            if len(rows) >= total or not chunk:
                break
            page += 1
        return rows


class ApiImporter:
    def __init__(self, base: str, email: str, password: str):
        self.api = ApiClient(base, email, password)

    def run(self, data: dict):
        packing_by_norm = {}
        for product in self.api.list_all("/api/product-masters"):
            if product.get("packing"):
                packing_by_norm[product_norm(product.get("name") or "")] = product["packing"]

        hq_ids = self._upsert_hqs(data["hqs"])
        self._replace_areas(data["areas"], hq_ids)
        self._replace_collection("/api/doctor-masters", self._doctor_payloads(data["doctors"], hq_ids), "doctors")
        self._replace_collection("/api/chemist-masters", self._chemist_payloads(data["chemists"], hq_ids), "chemists")
        self._replace_products(data["products"], packing_by_norm)
        self._map_representatives(data["reps"], hq_ids)
        self._drop_unused_hqs(set(hq_ids.values()))
        print("API import finished")

    def _upsert_hqs(self, names: list[str]) -> dict[str, int]:
        existing = {norm_key(row["name"]): row for row in self.api.list_all("/api/head-quarter-masters")}
        ids = {}
        for name in names:
            row = existing.get(norm_key(name))
            if row:
                ids[name] = row["id"]
            else:
                created = self.api.request("POST", "/api/head-quarter-masters", {"name": name, "status": "active"})
                ids[name] = created["id"]
        print("Head quarters:", ids)
        return ids

    def _replace_areas(self, areas: list[dict], hq_ids: dict[str, int]):
        for hq_id in hq_ids.values():
            detail = self.api.request("GET", f"/api/head-quarter-masters/{hq_id}")
            self.api.request(
                "PUT",
                f"/api/head-quarter-masters/{hq_id}",
                {"name": detail["name"], "status": detail.get("status") or "active", "area_ids": []},
            )
        for row in self.api.list_all("/api/areas"):
            self.api.request("DELETE", f"/api/areas/{row['id']}")
        area_ids_by_hq: dict[int, list[int]] = {hq_id: [] for hq_id in hq_ids.values()}
        for area in areas:
            created = self.api.request("POST", "/api/areas", {"name": area["name"], "status": "active"})
            area_ids_by_hq[hq_ids[area["hq"]]].append(created["id"])
        for name, hq_id in hq_ids.items():
            self.api.request(
                "PUT",
                f"/api/head-quarter-masters/{hq_id}",
                {"name": name, "status": "active", "area_ids": area_ids_by_hq[hq_id]},
            )
        print(f"Areas imported: {len(areas)}")

    def _replace_collection(self, path: str, payloads: list[dict], label: str):
        existing = self.api.list_all(path)
        print(f"Deleting {len(existing)} {label}...")
        for row in existing:
            self.api.request("DELETE", f"{path}/{row['id']}")
        print(f"Creating {len(payloads)} {label}...")
        errors = []

        def create(payload):
            return self.api.request("POST", path, payload)

        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(create, payload) for payload in payloads]
            for fut in as_completed(futures):
                try:
                    fut.result()
                except Exception as e:
                    errors.append(str(e))
        if errors:
            raise RuntimeError(f"{label} create failed: {errors[:5]}")
        print(f"{label} imported: {len(payloads)}")

    def _doctor_payloads(self, doctors: list[dict], hq_ids: dict[str, int]) -> list[dict]:
        return [
            {
                "full_name": doc["full_name"],
                "city": doc["city"],
                "area_id": hq_ids[doc["hq"]],
                "degree": doc["degree"],
                "type_of_activity": doc["type_of_activity"],
                "mobile": doc["mobile"],
                "status": "active",
                "number_of_visits": 0,
            }
            for doc in doctors
        ]

    def _chemist_payloads(self, chemists: list[dict], hq_ids: dict[str, int]) -> list[dict]:
        return [
            {
                "name": chem["name"],
                "search_place": chem["search_place"],
                "area_id": hq_ids[chem["hq"]],
                "status": "active",
            }
            for chem in chemists
        ]

    def _replace_products(self, products: list[dict], packing_by_norm: dict[str, str]):
        existing = self.api.list_all("/api/product-masters")
        print(f"Deleting {len(existing)} products...")
        for row in existing:
            self.api.request("DELETE", f"/api/product-masters/{row['id']}")
        for i, product in enumerate(products, 1):
            packing = packing_by_norm.get(product_norm(product["name"]), "")
            if not packing:
                needle = product_norm(product["name"])
                token = re.sub(r"[^A-Z0-9]", "", norm_key(product["name"]).split()[0])
                for old_norm, old_pack in packing_by_norm.items():
                    if needle[:6] and (needle[:6] in old_norm or old_norm.startswith(token[:6])):
                        packing = old_pack
                        break
            self.api.request(
                "POST",
                "/api/product-masters",
                {
                    "product_code": f"HF-MED-{i:03d}",
                    "name": product["name"],
                    "packing": packing,
                    "description": packing,
                    "category": "medical",
                    "status": "active",
                },
            )
        print(f"Products imported: {len(products)}")

    def _map_representatives(self, excel_reps: list[dict], hq_ids: dict[str, int]):
        existing = self.api.list_all("/api/representative-masters")
        used: set[int] = set()
        users = self.api.request("GET", "/api/users")
        if isinstance(users, dict):
            users = users.get("data") or []

        def save_rep(rep: dict, hq_name: str):
            detail = self.api.request("GET", f"/api/representative-masters/{rep['id']}")
            payload = {
                "name": detail.get("name") or rep.get("name"),
                "code": detail.get("code") or "",
                "mobile": detail.get("mobile") or "",
                "email": detail.get("email") or "",
                "territory": hq_name or detail.get("territory") or "",
                "status": detail.get("status") or "active",
                "head_quarter_ids": [hq_ids[hq_name]] if hq_name in hq_ids else [],
            }
            self.api.request("PUT", f"/api/representative-masters/{rep['id']}", payload)
            self._map_user_names(users, detail)

        for excel_rep in excel_reps:
            match = match_existing_rep(excel_rep, existing, used)
            if match:
                used.add(match["id"])
                save_rep(match, excel_rep["hq"])
                print(f"  kept rep {match['id']} {match['name']} -> {excel_rep['hq']}")
            else:
                created = self.api.request(
                    "POST",
                    "/api/representative-masters",
                    {
                        "name": excel_rep["name"].replace("HF ", "").strip(),
                        "mobile": excel_rep["mobile"],
                        "territory": excel_rep["hq"],
                        "status": "active",
                        "head_quarter_ids": [hq_ids[excel_rep["hq"]]],
                    },
                )
                print(f"  created rep {created.get('id')} {excel_rep['name']} -> {excel_rep['hq']}")

        for rep in existing:
            if rep["id"] in used:
                continue
            mapped = map_hq(rep.get("territory") or "")
            if mapped and mapped in hq_ids:
                save_rep(rep, mapped)
                print(f"  mapped extra rep {rep['id']} {rep['name']} -> {mapped}")
            else:
                print(f"  left unmapped extra rep {rep['id']} {rep['name']}")

    def _map_user_names(self, users: list[dict], rep: dict):
        for user in users:
            if user.get("representative_id") != rep.get("id"):
                continue
            first = (user.get("firstname") or "").strip()
            last = (user.get("lastname") or "").strip()
            if first or last:
                continue
            parts = (rep.get("name") or "").split()
            payload = dict(user)
            payload["firstname"] = parts[0] if parts else "Representative"
            payload["lastname"] = " ".join(parts[1:]) if len(parts) > 1 else ""
            payload.pop("password", None)
            self.api.request("PUT", f"/api/users/{user['id']}", payload)
            print(f"    filled blank user name for user {user['id']}")

    def _drop_unused_hqs(self, keep_ids: set[int]):
        for row in self.api.list_all("/api/head-quarter-masters"):
            if row["id"] in keep_ids:
                continue
            try:
                self.api.request("DELETE", f"/api/head-quarter-masters/{row['id']}")
                print(f"Removed unused HQ {row['name']}")
            except Exception as e:
                print(f"Keeping HQ {row['name']}: {e}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--excel", default=str(DEFAULT_EXCEL))
    parser.add_argument("--mode", choices=["sql", "api"], default="sql")
    parser.add_argument("--dsn", default="")
    parser.add_argument("--api-base", default="http://127.0.0.1:8001")
    parser.add_argument("--email", default="admin@admin.com")
    parser.add_argument("--password", default="admin123")
    args = parser.parse_args()

    data = load_excel(Path(args.excel))
    print(
        "Excel loaded:",
        {k: len(v) for k, v in data.items()},
    )
    if args.mode == "sql":
        importer = SqlImporter(args.dsn or dsn_from_env())
        try:
            importer.run(data)
        except Exception:
            importer.conn.rollback()
            raise
        finally:
            importer.close()
    else:
        ApiImporter(args.api_base, args.email, args.password).run(data)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("IMPORT FAILED:", e, file=sys.stderr)
        raise
