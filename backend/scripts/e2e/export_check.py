"""Dev-only: download every admin export with a saved staff session and validate the files.

  python -m scripts.e2e.export_check PHONE      (run staff_rbac_check verify PHONE first)
"""
from __future__ import annotations

import csv
import io
import sys

from openpyxl import load_workbook

from scripts.e2e.staff_rbac_check import VAR, _client

URLS = [f"/api/v1/admin/finance/reports/{k}" for k in ("payments", "refunds", "topups", "orders", "profit", "wallet_liabilities", "payouts")] + [
    "/api/v1/admin/orders-export", "/api/v1/admin/users-export", "/api/v1/admin/audit-logs"]


def main() -> int:
    c = _client(sys.argv[1])
    out = VAR / "tmp" / "exports"
    out.mkdir(parents=True, exist_ok=True)
    bad = 0
    for u in URLS:
        for fmt in ("csv", "xlsx"):
            r = c.get(u, params={"format": fmt})
            name = u.rsplit("/", 1)[-1] + "." + fmt
            if r.status_code != 200:
                print(f"FAIL {name}: HTTP {r.status_code} {r.text[:120]}"); bad += 1; continue
            (out / name).write_bytes(r.content)
            disp = r.headers.get("content-disposition", "")
            if fmt == "csv":
                bom = r.content.startswith(b"\xef\xbb\xbf")
                rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
                sci = [c_ for row in rows for c_ in row if "E+" in c_ and c_.replace(".", "").replace("E+", "").isdigit()]
                inj = [c_ for row in rows[1:] for c_ in row if c_[:1] in ("=", "+", "@") or (c_[:1] == "-" and not c_[1:2].isdigit())]
                ok = bom and rows and not sci and not inj and "attachment" in disp
                print(f"{'ok  ' if ok else 'FAIL'} {name:28} rows={len(rows)-1:<4} bom={bom} sci={sci[:2]} inj={inj[:2]} header={rows[0][:4] if rows else None}")
            else:
                wb = load_workbook(io.BytesIO(r.content))
                ws = wb.active
                vals = list(ws.iter_rows(values_only=True))
                sci = [v for row in vals for v in row if isinstance(v, str) and "E+" in v]
                nums = [v for row in vals[1:] for v in row if isinstance(v, (int, float)) and not isinstance(v, bool)]
                ok = ws.sheet_view.rightToLeft and not sci and "attachment" in disp
                print(f"{'ok  ' if ok else 'FAIL'} {name:28} rows={len(vals)-1:<4} rtl={ws.sheet_view.rightToLeft} numeric_cells={len(nums)} sample={vals[1][:5] if len(vals) > 1 else None}")
            bad += 0 if ok else 1
    print("files in", out, "| failures:", bad)
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
