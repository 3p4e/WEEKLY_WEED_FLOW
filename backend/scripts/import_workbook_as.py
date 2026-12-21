"""One-off operator import of the QC department workbook (73 weeks + year documents) into WWF.

Runs INSIDE the backend container. It calls the importer's own function (app.api.workbook.import_workbook,
the code behind POST /workbook/import) as the QC manager's real profile, so every row is attributed to that
account and the same validation, RLS and department scope apply. Idempotent: a period is replaced, never
duplicated; tasks match on their stable external_ref.
usage: python import_qc.py <username> <dir> [glob-pattern ...]"""
import asyncio, glob, json, sys, time
from app.db import init_pools, close_pools, users_admin_pool
from app.api.workbook import import_workbook

async def main(username, d, patterns):
    await init_pools()
    try:
        row = await users_admin_pool().fetchrow(
            "SELECT id, org_id, username, full_name, role, department_id, function_role, is_active, must_change_password"
            " FROM profiles WHERE username=$1 AND is_deleted=false AND is_active", username)
        if not row: sys.exit(f"no active profile {username}")
        actor = dict(row)
        print(f"acting as {actor['username']} role={actor['role']} dept_scoped={actor['department_id'] is not None}")
        files = []
        for p in patterns: files += sorted(glob.glob(f"{d}/{p}"))
        tot = {"created": 0, "updated": 0, "skipped": 0, "rows": 0}
        for f in files:
            payload = json.load(open(f))
            try:
                r = await import_workbook(payload=payload, force=False, actor=actor)
            except Exception as e:
                print(f"FAIL {f.split('/')[-1]}: {getattr(e, 'detail', e)}"); continue
            t = r["tasks"]; reg = r.get("registers") or {}
            tot["created"] += t["created"]; tot["updated"] += t["updated"]; tot["skipped"] += len(t["skipped"]); tot["rows"] += reg.get("rows", 0) if isinstance(reg, dict) else 0
            print(f"ok {r['period']:9} {r['format'][3:12]:6} status={r['status']:9} tasks +{t['created']}/~{t['updated']}/skip {len(t['skipped'])} registers={ {k: v for k, v in reg.items() if k != 'unknown_sections'} if isinstance(reg, dict) else reg} unknown={reg.get('unknown_sections') if isinstance(reg, dict) else ''}")
        print("TOTAL", tot)
    finally:
        await close_pools()

asyncio.run(main(sys.argv[1], sys.argv[2], sys.argv[3:]))
