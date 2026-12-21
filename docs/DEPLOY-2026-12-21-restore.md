# Production restore, 2026-12-21

The owner asked for the app to be deployed so they could try it, and chose **"Restore production with real data"**
(overriding the 2026-12-19 "don't restore now"). Done by the agent through the runner's `/shell`, following the
"Deploying without Actions" sequence in `CLAUDE.md`.

## What runs now
Built from **58dc365**, the head of branch `claude/weekly-read-flow-setup-yft7if` (**PR #62, since merged to `main` as `1363fff`**), at
https://wwf.srv1231216.hstgr.cloud

| Service | Image |
|---|---|
| backend, scheduler | `weekly_weed_flow-backend:v93` |
| frontend | `wwf-growflow:v134` (shell `wwf-shell-v3.152.0`) |
| docengine | `growflow-docengine:v27` |
| capture-mcp | `wwf-capture-mcp:v2` |
| db-users, db-tasks, db-backup | `postgres:17-alpine` |

- Compose file: `/opt/stacks/wwf_app/compose.yaml`. It was backed up as `compose.yaml.bak.pre-restore-20261221`.
- The old `v92` / `v133` / `v26` images no longer existed on the host, so everything was rebuilt from the repo.

## Order followed
1. Disk checked: 18.7 GB free (90 %). The four builds cost about 1.3 GB.
2. Only the two DB containers started, on the existing volumes `wwf_users_pgdata` and `wwf_tasks_pgdata`.
3. Both DBs dumped, verified (`gzip -t` and dump marker) into `/opt/wwf-deploy/snapshots-restore-202612211115/`.
4. Build contexts shipped as `git archive` tarballs, sha256 checked on both ends.
5. The image's migration chains were checked against the repo: 14 users, 79 tasks, heads `0014` and `0079`.
6. **Migrations ran before any app container existed:** users `0012 → 0014`, tasks `0069 → 0079`.
7. Compose tags edited, then backend, docengine, scheduler, frontend, capture-mcp and db-backup were started one at a time.
8. Smoke tests:
   - `/health/ready` through the public edge returned `{"ready":true,"databases":{"users":"ok","tasks":"ok"}}`.
   - The new routes answer 401 (not 404).
   - No error lines in any service log.

## Things to know
- **The data is from 2026-11-02.** The volumes were last shut down that day. The DB dumps are tiny: users 12 KB, tasks 316 KB.
- **`backup-offsite` was not started.** It pushes backups to the owner's remote store and prunes by retention; the owner did not ask for that. Start it with `docker compose up -d --no-deps backup-offsite` in `/opt/stacks/wwf_app`.
- **Disk is 91 % full** (17.4 GB free) on a host shared with RAGFlow, Letta and others. Reclaim from old `build-*` directories under `/opt/wwf-deploy` and unused images. Never prune volumes.
- **PR #62 is now merged** (`1363fff`). The two commits after 58dc365 only changed docs and CI workflows, so what runs matches `main`. The tags above are for 58dc365.
- **Rollback of the migrations:** restore the two dumps in `snapshots-restore-202612211115` over the databases (they were made with `--clean --if-exists`). The old images `v92` / `v133` / `v26` are gone, so rolling back the code means rebuilding that commit.
- The nightly "Production liveness" CI check should go green again now.
