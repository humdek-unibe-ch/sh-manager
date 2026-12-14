# Quick reference (command cheat-sheet)

Audience: Server operators
Status: Active
Applies to: `tpfwb-manager` (manager tool `0.1.6+`)
Last verified: 2026-12-14 (rebrand close-out: old short names renamed, D296); 2026-06-12
Source of truth: `apps/cli/src/bin.ts`

The commands you reach for most. `<root>` is the TPF Workbench root (default
`/opt/tpfwb`); add `--root <dir>` to any command to override it. Replace
`website1` with your instance id.

Lifecycle-changing actions (install, update, remove, restore, clone, safe-mode)
go through `tpfwb-manager` so the inventory, manifest, and lock stay correct. Plain
`docker compose` is fine for read-only inspection and a transient restart, but
never for editing an instance's stack.

## Check status / health

| Task | Command |
| --- | --- |
| List instances + status | `tpfwb-manager instance list` |
| Instance health (backend + frontend) | `tpfwb-manager instance health website1` |
| Host resources / ports / Docker | `tpfwb-manager doctor` |
| Public readiness probe (via BFF) | `curl -fsS https://website1.example.ch/health` |
| In-CMS system view | open `/admin/system` in the CMS admin UI |

## View logs / containers / restart

Run against the instance's compose file (`<root>/instances/website1/compose.yaml`):

| Task | Command |
| --- | --- |
| Show containers | `docker compose -f <root>/instances/website1/compose.yaml ps` |
| Redacted logs (manager) | `tpfwb-manager instance logs website1 --service backend --tail 200` |
| Tail all logs | `docker compose -f <root>/instances/website1/compose.yaml logs -f --tail=200` |
| Logs for one service | `docker compose -f <root>/instances/website1/compose.yaml logs -f backend` |
| Restart one service | `docker compose -f <root>/instances/website1/compose.yaml restart backend` |
| Run a backend console cmd | `docker compose -f <root>/instances/website1/compose.yaml exec backend php bin/console <cmd>` |

`tpfwb-manager instance logs` (also the GUI **Logs…** button) reads a service's
recent logs with **secrets redacted** — handy when you cannot run raw
`docker compose`. These are the running container's logs (reset when the
container is recreated by an update); use a support bundle for a portable copy.

Services: `frontend`, `backend`, `worker`, `scheduler`, `mysql`, `redis`,
`mercure` (+ `mailpit` in local mode). `volume-init` is a one-shot init
container that chowns the data volumes and then exits — seeing it `Exited (0)` /
`Completed` is normal, not a half-started stack.

## Connect to the database (CLI / Workbench)

The MySQL port is private (internal Docker network only). Inspect it server-side
or via an SSH tunnel — see [Database access](database-access.md).

| Task | Command |
| --- | --- |
| Open a MySQL shell (app user) | `docker compose -f <root>/instances/website1/compose.yaml exec mysql sh -lc 'mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"'` |
| MySQL Workbench (Windows/Linux) | expose on the server loopback + SSH tunnel — full steps in [Database access](database-access.md) |

## Install / provision

| Task | Command |
| --- | --- |
| Host preflight | `tpfwb-manager doctor` |
| Bootstrap server (once) | `tpfwb-manager server init --server-id srv-001 --mode production --email ops@example.ch` |
| Bootstrap for local testing | `tpfwb-manager server init --server-id dev --mode local` |
| Install + provision | `tpfwb-manager instance install --id website1 --domain website1.example.ch --version latest --provision --admin-email ops@example.ch` |
| Install local (port, no SSL) | `tpfwb-manager instance install --id demo1 --mode local --port 8080 --version latest --provision --admin-email you@example.test` |
| Use a dev/test registry | add `--registry <url>` (default: the official registry) |
| Install with a real SMTP relay | add `--mailer-dsn smtp://user:pass@mail.example.org:587` |
| Web UI (localhost BFF) | `tpfwb-manager web` (alias: `tpfwb-manager-web --root /opt/tpfwb`; wrapper: `./tpfwb.sh up`) |
| Generate the `tpfwb` wrapper script | `tpfwb-manager wrapper --shell powershell\|bash > tpfwb.ps1` (save into the state folder) |
| Server initialized? | `tpfwb-manager server status` |

## Outbound mail (SMTP)

| Task | Command |
| --- | --- |
| Show the instance mailer config | `tpfwb-manager instance mailer website1` (credentials redacted) |
| Set an SMTP relay | `tpfwb-manager instance mailer website1 --set smtp://user:pass@mail.example.org:587` |
| Back to the default (bundled Mailpit) | `tpfwb-manager instance mailer website1 --clear` |
| Write only, apply later | add `--no-restart` |

## Environment variables (non-secret `.env`)

| Task | Command |
| --- | --- |
| Show the effective environment | `tpfwb-manager instance env website1` (managed/secret keys flagged read-only) |
| Override an editable value | `tpfwb-manager instance env website1 --set JWT_TOKEN_TTL=7200` |
| Add a custom variable | `tpfwb-manager instance env website1 --set MY_FLAG=on` |
| Remove an override (back to default) | `tpfwb-manager instance env website1 --unset JWT_TOKEN_TTL` |
| Write only, apply later | add `--no-restart` |

> Manager-owned keys (instance id, internal URLs, JWT key paths, plugin trust)
> and `MAILER_DSN` are protected. Use `instance mailer` for SMTP credentials —
> they go into the restricted `secrets.env`, never the plain `.env`.

## Update

| Task | Command |
| --- | --- |
| Dry-run (plan + preflight) | `tpfwb-manager instance update website1 --dry-run` |
| Apply (backup-first, auto-rollback) | `tpfwb-manager instance update website1` |
| Target a version | `tpfwb-manager instance update website1 --version 0.1.1` |
| Accept destructive migration | `tpfwb-manager instance update website1 --accept-migration-risk` |
| Frontend-only dry-run | `tpfwb-manager instance update-frontend website1 --dry-run` |
| Frontend-only apply | `tpfwb-manager instance update-frontend website1` |
| Frontend-only target a version | `tpfwb-manager instance update-frontend website1 --version 0.1.7` |
| Process a CMS-requested update | `tpfwb-manager instance process-operations website1` (execs into the backend container; `--backend-url`/`--token` only for remote setups) |
| Update the manager itself | `tpfwb-manager self-update` (pulls the new image + restarts the web GUI container; source: git pull + build) — wrapper: `./tpfwb.sh update` |
| Only check for a manager update | `tpfwb-manager self-update --check` (exit `2` = update available) |
| Stop / start / reinstall the manager GUI | `./tpfwb.sh down` · `./tpfwb.sh up` · `./tpfwb.sh reinstall` (instances keep running; state survives) |

## Back up / restore / clone

| Task | Command |
| --- | --- |
| Backup | `tpfwb-manager instance backup website1` |
| Second backup same day | `tpfwb-manager instance backup website1` (sequence auto-increments) |
| Nightly schedule on/off | `tpfwb-manager instance backup-schedule website1 --enable --time 02:00` · `--disable` |
| Show schedule + footprint | `tpfwb-manager instance backup-schedule website1` |
| Preview / apply retention | `tpfwb-manager instance backup-prune website1 --dry-run` · without `--dry-run` |
| Run due scheduled backups now | `tpfwb-manager server run-scheduled-backups` |
| Validate + plan a restore | `tpfwb-manager instance restore website1 <backupId>` |
| Restore in place | `tpfwb-manager instance restore website1 <backupId> --apply` |
| Restore as a clone | `tpfwb-manager instance restore website1 <backupId> --mode restore_as_clone --new-domain copy.example.ch --apply` |
| Clone a live instance (production source) | `tpfwb-manager instance clone website1 website1-staging --domain staging.example.ch --apply` |
| Clone a live instance (local source) | `tpfwb-manager instance clone localtest localtest-copy --target-local-port 9124 --apply` |

## Change address (domain / port)

| Task | Command |
| --- | --- |
| Move a production instance to a new domain | `tpfwb-manager instance set-address website1 --domain new.example.ch` |
| Move a local instance to a new port | `tpfwb-manager instance set-address localtest --port 9200` |
| Write the config only (apply later) | `tpfwb-manager instance set-address website1 --domain new.example.ch --no-restart` |
| Hard-fail when DNS does not point here | `tpfwb-manager instance set-address website1 --domain new.example.ch --strict-dns` |

## Recover

| Task | Command |
| --- | --- |
| Enable plugin-free safe mode | `tpfwb-manager instance safe-mode enable website1` |
| Disable safe mode | `tpfwb-manager instance safe-mode disable website1` |
| Repair a broken instance (missing manifest) | `tpfwb-manager instance repair website1` |
| Redacted support bundle | `tpfwb-manager instance support-bundle website1` |

## Remove (deliberate)

| Task | Command |
| --- | --- |
| Disable (reversible) | `tpfwb-manager instance remove website1 --mode disable` |
| Remove containers, keep data | `tpfwb-manager instance remove website1 --mode remove_containers_keep_data` |
| Full delete (keeps volumes/backups) | `tpfwb-manager instance remove website1 --mode full_delete --confirm "delete website1"` |
| Full delete + wipe data | `tpfwb-manager instance remove website1 --mode full_delete --delete-volumes --delete-backups --confirm "delete website1"` |
| **Full server purge** (every instance + proxy + state; keeps backups) | `tpfwb-manager server purge --confirm "purge tpfwb"` |
| Full server purge incl. backups | `tpfwb-manager server purge --confirm "purge tpfwb" --delete-backups` |

## Operators (web UI)

The web console manages the full instance lifecycle from the browser
(list, health, backups, update dry-run + execute, restore, clone, change
address, outbound mail, remove, live operation logs) — see
[GUI instance management](gui-instance-management.md).

| Task | Command |
| --- | --- |
| Start the management UI | `tpfwb-manager web` (reach it via SSH tunnel; first run offers in-browser operator creation) |
| Create operator | `tpfwb-manager admin create --email ops@example.ch --roles server_owner --name "Ops"` (no `--password` = generated + shown once) |
| Grant a role | `tpfwb-manager admin role grant ops@example.ch instance_operator` |
| List / disable | `tpfwb-manager admin list` · `tpfwb-manager admin disable old@example.ch` |

## Paths and env vars

| Path | What |
| --- | --- |
| `<root>/tpfwb.server.json` | Server inventory. |
| `<root>/proxy/compose.yaml` | Shared Traefik proxy. |
| `<root>/instances/<id>/compose.yaml` | Instance stack. |
| `<root>/instances/<id>/manifest.json` · `lock.json` | What's installed · pinned digests. |
| `<root>/instances/<id>/README.md` | Per-instance operator commands. |
| `<root>/instances/<id>/backups/` | Checksummed backups. |
| `<root>/manager/operators.json` | Operator store (web UI sign-in). |

| Env var | Purpose |
| --- | --- |
| `TPFWB_ROOT` | Root directory (default `/opt/tpfwb`). |
| `TPFWB_TRUSTED_KEYS` | Registry trusted-keys file (default: the pinned official prod key shipped with the manager). |
| `TPFWB_MANAGER_TOKEN` | Per-instance token for `process-operations` (generated at install, injected via the instance's secrets env). |
| `TPFWB_MANAGER_CMS_POLL_SECONDS` | CMS-operations drain interval of the persistent web UI (default `15`, `0` disables). |
| `TPFWB_PUBLIC_IP` | Enables a hard server-IP DNS comparison. |
| `TPFWB_MANAGER_WEB_HOST` / `TPFWB_MANAGER_WEB_PORT` | Web BFF bind host/port (default `127.0.0.1:8765`). |
| `TPFWB_LOCALHOST_PROBE_HOST` | Host substituted for `localhost` in health probes when the manager runs in a container (auto: `host.docker.internal`; `off` disables). |
| `TPFWB_ENGINE_ROOT` | The engine's view of the state root when it differs from the container's (auto-discovered by self-inspection; `off` disables translation). |

## See also

- [Operations runbook](operations-runbook.md) — the end-to-end walkthrough.
- [Troubleshooting](troubleshooting.md) — when a command fails.
