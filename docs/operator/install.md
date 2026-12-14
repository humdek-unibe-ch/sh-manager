# Install a server and your first instance

Audience: Server operators
Status: Active
Applies to: `tpfwb-manager` (manager tool `0.1.6+`, installs the TPF Workbench 0.x pre-release line)
Last verified: 2026-12-14 (rebrand close-out: old short names renamed, D296); 2026-06-16
Source of truth: `apps/cli/src/bin.ts`, `apps/web/src/bin.ts`, `apps/web/src/server.ts`

This installs TPF Workbench on a fresh server in two stages: **bootstrap the server**
(one shared reverse proxy + an inventory) and **install an instance** (an
isolated TPF Workbench site). You can do both from the **web wizard** or the **CLI**.

> Testing on a Windows machine instead of a server? Use the
> [Windows quickstart](windows-quickstart.md) — same flow in local mode
> (localhost ports, no domains/TLS).

## Before you start

- A Linux server with **Docker Engine + Docker Compose v2**.
- For a production install: a **domain name** whose DNS points at this server,
  and ports **80/443** free. The bundled Traefik proxy must own them — an
  existing **Apache/nginx** on 80/443 is the usual reason a domain does not load
  or has no TLS; see [reverse proxy & Apache](reverse-proxy-and-apache.md).
- The manager runs as the only privileged tool. Do not expose the wizard to the
  internet — it binds to `127.0.0.1`; reach it over an **SSH tunnel** for a
  remote server.

## Get the manager

The recommended way to run the manager is the published Docker image — nothing
to build or install beyond Docker itself. Install the image's generated wrapper
script as a **permanent `tpfwb` command** on your `PATH`. The wrapper bakes in the
Docker socket + state mounts, publishes the GUI port for `tpfwb web`, and adds the
lifecycle verbs (`up`/`down`/`update`/`reinstall`/`web`). `--state-root` bakes
`/opt/tpfwb` into the script so it works from any directory:

```bash
docker pull ghcr.io/humdek-unibe-ch/tpfwb-manager:latest

mkdir -p /opt/tpfwb
docker run --rm ghcr.io/humdek-unibe-ch/tpfwb-manager:latest \
  wrapper --shell bash --state-root /opt/tpfwb | sudo tee /usr/local/bin/tpfwb >/dev/null
sudo chmod +x /usr/local/bin/tpfwb
tpfwb --version
```

> **Use the installed command, not a shell `alias`.** A shell `alias tpfwb=...`
> only lives in the shell that defined it, so the next SSH session fails with
> `tpfwb: command not found` — the most common "it's broken" report. Installing the
> script to `/usr/local/bin/tpfwb` makes `tpfwb` permanent for every shell and user.
> Do not *symlink* the script onto `PATH` either: without `--state-root` it would
> look for state next to the symlink. Always generate it with `--state-root`.

The state mount must be present on **every** invocation — without it commands
fail with `ENOENT ... tpfwb.server.json` ("not initialized"). Mounting it
at `/opt/tpfwb` on both sides is the documented default; if you mount a
*different* host folder there, the manager discovers the engine-side path by
inspecting its own container and translates generated bind mounts
automatically (override with `TPFWB_ENGINE_ROOT`, see Configuration).
Where this page says `tpfwb-manager ...`, run `tpfwb ...`; for the web UI run
`tpfwb up` (background) or `tpfwb web` (foreground). Running from a
source checkout (`npm run cli -- ...`) is for development.

### Reinstall / rebuild the manager cleanly

The manager container is **disposable** — removing and recreating it never
touches instances or state. To rebuild the GUI on the latest published image:

```bash
tpfwb reinstall    # remove the old GUI container, docker pull, start fresh; state survives
tpfwb server status
```

`tpfwb update` does the same pull + recreate via `self-update`. Both keep every
instance, volume, secret, backup and manifest intact. (To recover a wrapper that
went missing — e.g. `tpfwb: command not found` after a rebuild — just re-run the
install block above; it is idempotent.)

## Option A — the web UI (recommended)

1. Start the web console on the server (localhost only):

```bash
# via the wrapper (recommended; runs in the background):
tpfwb up

# or directly from the Docker image (binds 0.0.0.0 inside the container; the
# published port stays loopback-only on the server):
docker run --rm -p 127.0.0.1:8765:8765 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /opt/tpfwb:/opt/tpfwb \
  ghcr.io/humdek-unibe-ch/tpfwb-manager:latest web --host 0.0.0.0

# or from a source checkout:
tpfwb-manager web --root /opt/tpfwb
# "TPF Workbench Manager console (vX.Y.Z): http://127.0.0.1:8765"
```

2. From your machine, open an SSH tunnel and browse to it:

```bash
ssh -L 8765:127.0.0.1:8765 you@your-server
# then open http://127.0.0.1:8765
```

3. **First run only**: the browser asks you to create the **operator
   account** (e-mail + password, localhost-only, possible only while zero
   operators exist). You are signed in right away; later starts show the
   normal sign-in page.

4. The console opens the guided **create-instance wizard** automatically
   when no instances exist yet (later: the **New instance** button). Work
   through it:
   - **Welcome**: what the wizard will do.
   - **Preflight**: Docker, internet, registry, and resource checks run
     automatically. Each must pass (or warn) before you can continue —
     nothing is created yet.
   - **Basics**: display name, instance id, admin e-mail, and (optional) an
     **outbound-mail SMTP DSN** (defaults to the bundled Mailpit; change it
     any time later via the instance's **Email…** action).
   - **Address**: *Production server* = public domain (+ the **Let's Encrypt
     e-mail** on the very first install, which also bootstraps the shared
     proxy); *Local Docker test* = localhost port. Production validates DNS
     before installing.
   - **Release**: channel + version from the verified registry dropdown.
   - **Review**: confirm, then **Install**. The wizard initializes the server
     (first install only), creates Docker resources, writes files, runs
     provisioning, and streams the journaled install log live.

5. On success the result shows the public URL and the important paths. The
   **generated admin password is never shown in the browser**: it is saved on
   the server in the owner-only file `<instance>/secrets/admin_password`.
   Read it over SSH, store it in your password manager, and delete the file
   after your first sign-in.

See [GUI instance management](gui-instance-management.md) and
[security hardening](security-hardening.md) for the console and operator
model. The console is always reached the same way: localhost bind + SSH
tunnel, never internet-exposed.

## Option B — the CLI

### 1. Bootstrap the server (once)

```bash
tpfwb-manager server init --server-id srv-001 --mode production --email ops@example.ch
# Proxy compose: /opt/tpfwb/proxy/compose.yaml
# Inventory:     /opt/tpfwb/tpfwb.server.json
```

This writes the server inventory, creates the shared `tpfwb_proxy` Docker
network, and (production mode) starts the single shared Traefik proxy. Local
mode creates the network but starts no proxy container — local instances are
reached directly on their published ports. Re-running on an existing install
requires `--import` to acknowledge repair.

### 2. Check the host

```bash
tpfwb-manager doctor
```

Runs the host resource preflight (disk, memory, CPU, ports 80/443, Docker +
Compose availability).

### 3. Install an instance

Install and bring the stack up (the official registry is the default;
`--registry <url>` overrides it for dev/test registries):

```bash
tpfwb-manager instance install --id website1 --domain website1.example.ch \
  --version latest --up
```

Install **and fully provision** (wait for DB → migrate → create admin → install
plugins → warm caches → health-check). A strong admin password is generated and
printed **once** if you do not pass one:

```bash
tpfwb-manager instance install --id website1 --domain website1.example.ch \
  --version latest --provision --admin-email ops@example.ch
```

Useful flags:

| Flag | Meaning |
| --- | --- |
| `--mode production\|local` | Production (domain + TLS) or local (localhost port). |
| `--port <n>` | Localhost port (local mode). |
| `--registry <url>` | Registry base URL (default: the official registry). Signature verification against the pinned trusted keys applies regardless. |
| `--strict-dns` | Production: **block** (not just warn) when DNS does not resolve here. |
| `--channel stable\|beta\|nightly` | Registry channel. |
| `--version <v>` | Core version, or `latest`. |
| `--admin-password <pw>` | Provide the admin password instead of generating one. |
| `--plugin-manifest <path...>` | Plugin `plugin.json` paths to install during provisioning. |

A **generated** admin password is printed once **and** saved to the owner-only
file `<instance>/secrets/admin_password` (0600), so it survives a closed
terminal or a resumed install — a retried install reuses it instead of
regenerating. Store it in your password manager and delete the file after your
first sign-in. A password you supply yourself via `--admin-password` is used
as-is and never written to disk. Neither ever enters the manifest, lock file,
inventory, or logs.

### 4. Verify

```bash
tpfwb-manager instance list
tpfwb-manager instance health website1
```

## What gets created

Per instance, under `<root>/instances/<id>/` (root default `/opt/tpfwb`):

| File | Purpose |
| --- | --- |
| `compose.yaml` | The instance stack (no container mounts the Docker socket). |
| `.env` | Non-secret environment only. |
| `manifest.json` | What was installed (no secrets). |
| `lock.json` | Pinned image digests + versions. |
| `README.md` | Operator commands for this instance. |
| `backups/` | Checksummed backups. |

Persistent data (database, uploads, plugin artifacts, secrets) lives in Docker
volumes that **survive** updates and removals unless you explicitly full-delete.

## Configuration

| Env var | Purpose |
| --- | --- |
| `TPFWB_ROOT` | Root directory (default `/opt/tpfwb`). |
| `TPFWB_ENGINE_ROOT` | The Docker engine's view of the root when it differs from the manager container's (auto-discovered by self-inspection when containerized; set explicitly only if discovery is impossible, `off` disables translation). |
| `TPFWB_TRUSTED_KEYS` | Path to the registry trusted-keys file. Default: the pinned official production key shipped in the image (`packages/schemas/keys/official-trusted-keys.json`), so installs from the official registry verify out of the box. Override only for dev/test registries. |
| `TPFWB_PUBLIC_IP` | Optional: enables a hard server-IP DNS comparison. |
| `TPFWB_MANAGER_WEB_HOST` / `TPFWB_MANAGER_WEB_PORT` | Web BFF bind host/port (default `127.0.0.1:8765`). |

## Next steps

- [Post-install checklist](post-install-checklist.md)
- [Manage instances from the GUI](gui-instance-management.md)
- [Update an instance](update.md)
- [Back up and restore](backup-restore.md)
- [Security hardening](security-hardening.md)
