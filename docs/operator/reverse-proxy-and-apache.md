<!--
SPDX-FileCopyrightText: 2026 Humdek, University of Bern
SPDX-License-Identifier: MPL-2.0
-->

# Reverse proxy, ports 80/443 and an existing Apache/nginx

Audience: Server operators
Status: Active
Applies to: `tpfwb-manager` (manager tool `1.5.5+`, production mode with real domains + TLS)
Last verified: 2026-12-14 (rebrand close-out: old short names renamed, D296); 2026-06-16
Source of truth: `packages/traefik/src/index.ts`, `packages/docker/src/compose.ts`, `apps/cli/src/actions.ts` (`serverInit`, `ensureProxyRunning`, `serverStartProxy`, `serverProxyLogs`), `packages/core/src/preflight.ts`

> Command names: on a Docker-only install you run the manager through the `tpfwb`
> alias/wrapper from [install](install.md) (e.g. `tpfwb server start`). The
> in-image binary is `tpfwb-manager`; this page writes `tpfwb` for the commands you
> type and `tpfwb-manager` only when naming the tool itself. `docker ...` and
> system commands are unaffected.

Short version: **TPF Workbench ships its own reverse proxy** (a shared
[Traefik](https://traefik.io/) container) that terminates TLS and routes every
instance by domain. In production it **must own ports 80 and 443** on the host.
You do **not** need Apache (or nginx), and if one of them is already listening
on 80/443 your instance domain will not load and no certificate will be issued.

## Why the domain does not load / SSL is missing

When you install a production instance with a domain:

- The manager starts one shared **Traefik** proxy that binds host ports **80**
  and **443** and obtains a **Let's Encrypt** certificate automatically on the
  first request for each domain.
- Each instance's frontend (and the Mercure realtime hub) is routed by Traefik
  using `Host(\`your-domain\`)` labels on the instance's private network. The
  instance containers are **not** published on any host port in production —
  Traefik is the only entry point.

If **Apache or nginx already listens on 80/443**, two ports cannot be shared:

- Either the manager's Traefik proxy fails to start (`Bind for 0.0.0.0:443
  failed: port is already allocated`), so nothing routes your domain, or
- Apache/nginx answers the request itself (its default page or a 404) and, with
  no certificate for your domain, the browser shows a TLS error or plain HTTP.

Either way the symptom is the one you saw: **the TPF Workbench instance does not
appear and HTTPS is not set up.** `tpfwb-manager doctor` reports ports 80/443 as
in use in this situation.

## Do you need Apache at all?

For a host dedicated to Tpfwb: **no.** Traefik is the web server and the
reverse proxy. Remove or disable Apache and let Traefik own 80/443. This is the
supported, recommended setup.

Keep Apache only if this host **also** serves other, non-TPF Workbench sites that
you cannot move. See [Option B](#option-b-you-must-keep-apache-on-this-host).

## Option A (recommended): let Traefik own 80/443

1. **See what is holding the ports** (run as root):

   ```bash
   sudo ss -ltnp 'sport = :80'
   sudo ss -ltnp 'sport = :443'
   ```

   A line mentioning `apache2`/`httpd` (or `nginx`) is your conflict.

2. **Stop and disable Apache** so it does not come back after a reboot:

   ```bash
   sudo systemctl disable --now apache2     # Debian/Ubuntu (use httpd on RHEL/Alma)
   ```

   (Use `nginx` in place of `apache2` if nginx is the holder.)

3. **Confirm 80/443 are now free:**

   ```bash
   sudo ss -ltnp 'sport = :80'   # should print no listener
   tpfwb doctor                    # the ports check should pass
   ```

4. **Start the shared proxy** (the most common missing piece — see the note
   below). This is idempotent and safe to run any time:

   ```bash
   tpfwb server start
   # → "Shared Traefik proxy (re)started on network \"tpfwb_proxy\"."
   ```

   Then confirm it is running and serving 80/443:

   ```bash
   docker compose -f /opt/tpfwb/proxy/compose.yaml ps   # traefik should be Up
   ```

   If the instance itself also needs recreating, re-apply its address (this now
   ensures the proxy is up too):

   ```bash
   tpfwb instance set-address <id> --domain <your-domain>   # same domain is a valid repair
   ```

   The certificate is issued automatically on the first request once DNS and
   ports are correct (see the checklists below).

> **Why the proxy might be down.** The proxy is started by the first
> `server init`. If that first bring-up failed (an older manager's network bug,
> or Apache holding 80/443 at the time), the server still recorded itself as
> initialized, so later installs skipped init and the proxy never came up —
> `docker compose -f /opt/tpfwb/proxy/compose.yaml ps` shows nothing and every
> instance is unreachable. Manager `1.5.3+` self-heals this on every production
> `instance install` / `set-address` / `enable`; `tpfwb server start` is the
> explicit repair.

## Option B: you must keep Apache on this host

The manager's Traefik proxy always binds **80 and 443** and those ports are not
currently configurable, so Apache and TPF Workbench **cannot both use them on the
same IP**. Pick one of these instead — in order of preference:

1. **Move the other sites behind Traefik and drop Apache.** Traefik already
   routes many domains by host; migrating the remaining vhosts to containers (or
   to Traefik file-provider routes) lets one proxy serve everything and is the
   cleanest long-term answer.

2. **Run TPF Workbench on its own host or VM.** Give TPF Workbench a server (or a small
   VM/LXC) where Traefik can own 80/443, and point the TPF Workbench domain's DNS at
   that host. Apache keeps its current server untouched. This is the simplest
   reliable separation when the existing Apache must not change.

3. **Give the host a second public IP for TPF Workbench.** Bind Apache to its
   current IP and route the TPF Workbench domain's DNS to the second IP. This keeps
   both on one box but needs careful, host-specific networking and is **not**
   managed by `tpfwb-manager`; treat it as advanced/manual.

Putting Apache **in front** of Traefik as a TLS-terminating reverse proxy is
**not supported today**: it would require Traefik on alternate, non-TLS ports
and Apache owning Let's Encrypt (certbot), which the manager does not configure.
Do not attempt it expecting the built-in automatic-TLS flow to work.

## DNS checklist (production)

Do this **before** (or right after) install; the certificate cannot issue until
DNS is correct.

```bash
dig +short your-domain.example.org    # must return THIS server's public IP
```

- Create an **A** record (and **AAAA** for IPv6) for the hostname pointing at
  the server's public IP.
- DNS can take minutes to propagate. The install/address change **warns** (not
  blocks) on a mismatch unless you pass `--strict-dns`.
- Optionally set `TPFWB_PUBLIC_IP` so the manager compares against a known
  IP instead of guessing.

## TLS / Let's Encrypt checklist

- A bootstrap contact **email** must have been given to `server init` for
  production (Let's Encrypt account).
- Ports **80 and 443** must be free locally (Option A) **and** reachable from
  the internet — check any cloud/security-group/UFW firewall too, not just the
  host.
- DNS must resolve to this server first (above).
- Watch issuance in the proxy log — from the manager (no SSH needed) via the web
  console → **Server operations** → **Reverse proxy (TLS & routing)** →
  **View proxy logs** (filter `acme`), or `tpfwb server logs` (`1.5.5+`); the raw
  command remains:

  ```bash
  docker compose -f /opt/tpfwb/proxy/compose.yaml logs --tail=200 | grep -i acme
  ```

- On **Docker Engine 29+** the proxy must run **`traefik:v3.7.5`** (manager
  `1.5.5+`). Older Traefik can't talk to the newer Docker API, discovers no
  containers, and returns `404` for every domain with no certificate ever issued
  — update the manager and run `tpfwb server start`.
- Let's Encrypt rate-limits repeated failures — fix DNS/ports first, then retry,
  rather than reloading in a loop.

## "I updated the manager but still see the old GUI"

The web console is a single-page app **already loaded in your browser**, so it
does not change until the page reloads. Manager `1.5.2+` serves the app shell
with `Cache-Control: no-cache` (and content-hashed assets as immutable), so a
`tpfwb-manager self-update` is picked up on the next load.

1. **Reload the page.** Do **one** hard refresh to drop any previously cached
   shell: `Ctrl`+`Shift`+`R` (macOS: `Cmd`+`Shift`+`R`).

2. **You do NOT need to stop the SSH tunnel.** A common worry is that the tunnel
   "breaks" the update — it does not. The tunnel (`ssh -L 8765:127.0.0.1:8765
   you@your-server`) forwards to the host port that the recreated `tpfwb-manager-web`
   container re-publishes on `127.0.0.1:8765`. `self-update` briefly drops
   in-flight connections while it recreates the container; just reconnect the
   tunnel if your client dropped it and reload `http://127.0.0.1:8765`. Tearing
   the tunnel down is unnecessary and does not change the GUI version.

3. **Make sure the GUI container was actually recreated.** `self-update`
   recreates `tpfwb-manager-web` on the new image **only when it runs in a separate
   container** — use the wrapper from a normal shell (`./tpfwb.sh update` or
   `.\tpfwb.ps1 update`) or `tpfwb-manager self-update`. A `self-update` started
   *inside* the `tpfwb-manager-web` container cannot remove itself mid-run; it prints
   a note asking you to restart it (`./tpfwb.sh up`). After the recreate the CLI
   reminds you to reload the browser.

4. **Only one `tpfwb-manager web` process may run.** An old container left bound to
   `127.0.0.1:8765` keeps serving the previous version — stop it (`./tpfwb.sh down`)
   before starting the new one.

## See also

- [Domains, DNS and local ports](domains-and-ports.md) — DNS setup and changing
  an instance's address.
- [Troubleshooting](troubleshooting.md) — ports 80/443, TLS not issued, DNS,
  and the web-UI sections.
- [Install](install.md) — production prerequisites (domain + free 80/443).
- [Security hardening](security-hardening.md) — keep the console private (SSH
  tunnel), never expose it publicly.
