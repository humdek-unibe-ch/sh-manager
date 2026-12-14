# Windows quickstart: run the manager from the Docker image

Audience: Operators and developers testing TPF Workbench on a Windows machine
Status: Active
Applies to: `tpfwb-manager` >= 0.1.6 (Docker image), Windows 10/11 + Docker Desktop (WSL2 backend)
Last verified: 2026-12-14 (rebrand close-out: old short names renamed, D296); 2026-06-12
Source of truth: `apps/cli/src/bin.ts`, `apps/cli/src/wrapper.ts`, `packages/docker/src/host-paths.ts`, `Dockerfile`, [install.md](install.md)

This guide runs the **published manager image** on Windows — no Node.js, no
git checkout, no path tricks. You get the same bits a Linux production server
runs. Use it to:

- install one or **several** TPF Workbench instances side by side on different
  localhost ports (local mode: plain HTTP, no domains, no SSL certificates),
- open the **GUI** (operations console with a guided create-instance wizard)
  in your browser,
- test the CMS, update instances, and update / remove / reinstall the manager
  itself.

If you want to hack on the manager/CMS source and publish test releases to a
local registry instead, use the
[local Windows walkthrough](local-windows-walkthrough.md) (from-source).
Production servers: [install.md](install.md).

## 0. One-time setup

1. Install **Docker Desktop** with the **WSL2 backend** and start it (wait
   until the whale icon is steady).
2. Open **PowerShell** (everything below is PowerShell; Git Bash users: see
   the note at the end of this section).
3. If you have never run a local PowerShell script on this machine, allow them
   once (locally created scripts only; this is the standard developer setting):

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 1. Get the manager + its wrapper script

Pick a folder on a local drive for all TPF Workbench state (instances, configs,
backups) — for example `D:\tpfwb` — and let the image generate its own
wrapper script into it:

```powershell
docker pull ghcr.io/humdek-unibe-ch/tpfwb-manager:latest

mkdir D:\tpfwb
cd D:\tpfwb
docker run --rm ghcr.io/humdek-unibe-ch/tpfwb-manager:latest wrapper --shell powershell > tpfwb.ps1
```

That's the whole setup. `tpfwb.ps1` runs the manager image with the Docker
socket and the state folder mounted; its state folder is **the folder the
script lives in**, so it works from anywhere and every call is consistent.
The manager discovers how the Docker engine sees that folder by itself — you
never have to know about Docker Desktop's internal VM paths.

> Git Bash instead of PowerShell? Generate the bash flavor — it handles the
> MSYS path-mangling pitfalls internally:
> `docker run --rm ghcr.io/humdek-unibe-ch/tpfwb-manager:latest wrapper --shell bash > tpfwb.sh && chmod +x tpfwb.sh`,
> then use `./tpfwb.sh` wherever this page says `.\tpfwb.ps1`.

## 2. Initialize the server (local mode)

```powershell
.\tpfwb.ps1 server init --server-id win-test --mode local
.\tpfwb.ps1 instance list
```

Local mode = instances on `http://localhost:<port>`, no domains, no
Let's Encrypt, no Traefik container. `server init` also creates the shared
`tpfwb_proxy` Docker network instances attach to.

## 3. Install instances — one port each

The official registry is the default, so a test install is one line:

```powershell
.\tpfwb.ps1 instance install --id demo1 --mode local --port 8080 --provision --admin-email admin@example.test

# a second instance for another test - just a different id + port
.\tpfwb.ps1 instance install --id demo2 --mode local --port 8090 --provision --admin-email admin@example.test
```

`--provision` waits for the DB, runs migrations, creates the CMS admin
(password printed **once** — save it), installs plugins, warms caches, and
health-checks. Each instance is fully isolated: own MySQL/Redis/Mercure
containers, own volumes, own secrets.

Test the CMS: open `http://localhost:8080`, log in with the admin email +
printed password. Repeat on `:8090` for `demo2`.

```powershell
.\tpfwb.ps1 instance list
.\tpfwb.ps1 instance health demo1
```

## 4. The GUI

```powershell
.\tpfwb.ps1 up     # background (recommended); .\tpfwb.ps1 web runs it in the foreground
```

Open the printed URL, <http://localhost:8765> (the wrapper publishes the port
loopback-only and binds the UI correctly inside the container; the manager
version is shown in the page header). There is **one UI — the operations
console**:

- **First run**: the browser asks you to create the **operator account**
  (e-mail + password; localhost-only, possible only while no operator
  exists). Alternatively create it from the CLI:
  `.\tpfwb.ps1 admin create --email you@example.test --roles server_owner`
  (the generated password is printed once; add `--password ...` to choose one).
- **No instances yet?** The guided **create-instance wizard** opens
  automatically (Welcome → Preflight → Basics → Address → Release → Review →
  live install log) — you can do the whole first install from the GUI instead
  of step 2/3 above, including the server initialization.
- The console gives you live environment checks, manager version + update
  status, and full **instance management** — list/health/backups, update
  dry-run + execute, restore, clone, change address, outbound e-mail, remove,
  with live operation logs (see
  [GUI instance management](gui-instance-management.md)).

Stop it with `.\tpfwb.ps1 down` (foreground runs: `Ctrl+C`). Instances keep
running — the GUI container is just the management interface.

In Docker Desktop the GUI container is named `tpfwb-manager-web` (CLI calls run as
short-lived `tpfwb-manager-cli-<pid>` containers); instance stacks are grouped
under `tpfwb_<instance-id>`.

## 5. Update an instance

```powershell
.\tpfwb.ps1 instance update demo1 --dry-run     # plan + preflight only
.\tpfwb.ps1 instance update demo1               # backup-first, rollback-on-failure
```

Or from the CMS: **Admin → System → Maintenance & updates** requests an
update; the manager executes it. The wiring is automatic — the per-instance
manager token is generated at install and injected into the backend, and the
manager execs into the backend container to claim operations (no URL, no
manual token):

```powershell
.\tpfwb.ps1 instance process-operations demo1
```

Even easier: keep the GUI running in the background (`.\tpfwb.ps1 up`) — it
drains CMS-requested operations for all instances every 15 seconds and shows
each run's log in the operation history (see
[GUI instance management](gui-instance-management.md)). An instance installed
by an older manager gets the token backfilled by its next
`instance update` or `instance repair`.

## 6. Manager lifecycle: update, remove, reinstall

The manager container is **disposable** — all state lives in your state
folder, so removing or reinstalling the manager never touches instances, and
a fresh manager **reconnects to every existing instance automatically**
(check with `.\tpfwb.ps1 server status`).

```powershell
.\tpfwb.ps1 update                # self-update: pull the new image + restart the GUI on it
.\tpfwb.ps1 self-update --check   # check only (exit 2 = update available)

.\tpfwb.ps1 down                  # remove the manager GUI container (instances keep running)
.\tpfwb.ps1 up                    # start it again

.\tpfwb.ps1 reinstall             # down + docker pull + up: a fresh manager container
                                # that shows all existing instances again
```

`update`/`self-update` pulls the new image tags and — when the
`tpfwb-manager-web` GUI container is running — recreates it on the new image with
the same port, mounts, and arguments (the GUI comes back on
<http://localhost:8765> after a few seconds). Every next `.\tpfwb.ps1 ...` call
uses the new image — the wrapper always runs `:latest` and `--rm` containers
carry no state; everything lives in your state folder. The GUI shows the same
information on the operations console ("Manager version" card).

## 7. Clean up

```powershell
# remove one instance (containers + volumes; typed confirmation required)
.\tpfwb.ps1 instance remove demo2 --mode full_delete --delete-volumes --confirm "delete demo2"

# OR: full purge — every instance, the shared proxy, all server state
# (keeps backups unless --delete-backups):
.\tpfwb.ps1 server purge --confirm "purge tpfwb"

# then stop the GUI and (optionally) delete the state folder:
.\tpfwb.ps1 down
cd \
Remove-Item -Recurse -Force D:\tpfwb
```

After a purge the same state folder can be reused immediately: `.\tpfwb.ps1 up`
starts the console again and the wizard walks you through a fresh first
install.

## How this works (and the manual alternative)

The manager container drives the **host's** Docker engine through the mounted
socket, so paths in generated compose files must make sense to the *engine*,
not to the manager container. Since 0.1.5 the manager inspects its own
container at startup, learns where the engine sees the state folder (on Docker
Desktop: `/run/desktop/mnt/host/d/tpfwb` for `D:\tpfwb`), and translates
every engine-bound path automatically. Older versions required you to mount
the state folder at that VM path yourself.

So the wrapper is convenience, not magic — a plain `docker run` works too:

```powershell
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v D:\tpfwb:/opt/tpfwb ghcr.io/humdek-unibe-ch/tpfwb-manager:latest instance list
```

Escape hatch: if self-inspection is impossible in your setup (e.g. a custom
`--hostname` on the manager container), set `-e TPFWB_ENGINE_ROOT=<path>`
to the engine's view of the state folder, or `off` to disable translation.

> Why a folder and not a named volume? Instance stacks bind-mount files from
> the state folder (compose files, secrets), and you want to inspect it with
> Explorer. Keep it on a local NTFS drive.

## Troubleshooting

| Symptom | Cause / fix |
|---------|-------------|
| `.\tpfwb.ps1` fails with "running scripts is disabled on this system" | One-time: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (step 0). |
| `unknown command 'tpfwb-manager'` | Fixed in >= 0.1.6: a redundant leading `tpfwb-manager` token (`.\tpfwb.ps1 tpfwb-manager instance list`) is now stripped by the wrapper and the CLI. On older images, drop the `tpfwb-manager` word — the wrapper already *is* the manager. |
| `Instance "<id>" not found in this state root` | The manifest is missing or the id is misspelled. The message lists the known instances; `.\tpfwb.ps1 instance list` shows `broken` entries, and `.\tpfwb.ps1 instance repair <id>` reconstructs a lost manifest from the newest backup or the remaining metadata. |
| `ENOENT ... tpfwb.server.json` + "not initialized" on every command | The state mount differs between calls. Use the wrapper script (it bakes the folder in); if running `docker run` by hand, pass the exact same `-v <folder>:/opt/tpfwb` every time. |
| `invalid reference format` or a path like `C:\Program Files\Git\run\...` in errors | Git Bash path mangling on hand-written `docker run` commands. Use the generated `tpfwb.sh` (it disables the mangling) or prefix manual commands with `MSYS_NO_PATHCONV=1`. |
| Instance containers start but secrets/JWT files appear empty | Manager < 0.1.5 with a state mount that differs between the engine and the container. Update the image, or use the old same-path mount (`-v /run/desktop/mnt/host/d/tpfwb:/run/desktop/mnt/host/d/tpfwb`). |
| `network tpfwb_proxy declared as external, but could not be found` | Server was bootstrapped by a manager < 0.1.4. Run `docker network create tpfwb_proxy` once, or re-run any `instance install --up` with a current image (it re-ensures the network). |
| Health probe fails but `http://localhost:<port>` works in the browser | Manager < 0.1.4 probed `localhost` inside its own container. Update the image; or set `TPFWB_LOCALHOST_PROBE_HOST=host.docker.internal`. |
| GUI port unreachable | Use `.\tpfwb.ps1 web` (it publishes `127.0.0.1:8765` and binds `0.0.0.0` inside the container), then browse `http://localhost:8765` — never `http://0.0.0.0:8765`, which is a bind address, not a URL. For manual `docker run`, add `-p 127.0.0.1:8765:8765` and `web --host 0.0.0.0`. |
| Wizard says "Provisioning failed at …" (e.g. `admin`, `wait_db`) | The checklist marks the failing step and the red box carries the underlying error. First thing to try: `docker pull ghcr.io/humdek-unibe-ch/tpfwb-manager:latest` — `:latest` is only re-resolved when you pull, so a stale image keeps already-fixed provisioning bugs (e.g. the pre-1.0.6 backend `MERCURE_URL` bug that broke admin creation). Then hit **Retry installation**. |
| `wait_db` fails with `Unable to read the "/app/.env" environment file` | Core images up to 0.1.2 ship no `/app/.env`, which Symfony requires to boot. Fixed in manager >= 1.0.10: the instance's `.env` is bind-mounted at `/app/.env`, so every published core installs. Pull the latest manager image and reinstall — it continues where it stopped. |
| Retry after a failed install says "This server is already bootstrapped" | Fixed in manager >= 1.0.10, **including after a manager update/restart in between**: the install resumes the half-bootstrapped state automatically as long as no *other* instance exists on the server (inventory/proxy/instance folder are reused, secrets on disk are kept so the DB volume still matches its credentials). Nothing needs to be deleted — re-run the wizard with the same instance id. On an old image, delete the instance folder and `tpfwb.server.json` from the state folder and start over. |
| Everything is slow | Keep the state folder on a local NTFS drive (not a network share); make sure Docker Desktop uses the WSL2 backend. |

## Where to go next

- Production install on a Linux server (domains + HTTPS): [install.md](install.md)
- From-source Windows development + local test registry:
  [local-windows-walkthrough.md](local-windows-walkthrough.md)
- Updates in depth (plans, rollback, CMS-requested):
  [update.md](update.md)
