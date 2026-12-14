# Release & publishing

Audience: Developers / maintainers
Status: Active
Applies to: `tpfwb-manager` (manager tool `0.1.0`) and the TPF Workbench 0.x pre-release platform line
Last verified: 2026-12-12
Source of truth: `packages/registry/src`, `packages/schemas/src`, `scripts/sign-fixtures.mts`, `package.json`, and (registry side) `tpfwb-registry/.github/workflows/publish-core-release.yml`

This page explains how versions, signatures, and the registry fit together, and
how the manager itself is released. The **registry-side** publishing steps (how a
release JSON gets signed and pushed to the official catalogue) live in the
`tpfwb-registry` repository — see its publishing guide
(`docs/operations/publishing.md`) and signing guide (`docs/operations/signing.md`)
at <https://github.com/humdek-unibe-ch/tpfwb-registry>.

## Two version axes

Do not conflate these:

1. **The manager tool** uses its own semver — currently **`0.1.0`**. Releases in
   the registry declare a `requiresManager` constraint (for example
   `>=0.1.0`); the manager refuses artifacts that require a newer manager than is
   installed. Because `requiresManager` is a hard compatibility gate, the tool's
   semver is part of a contract — do not bump it casually.
2. **The TPF Workbench platform** is currently the pre-release **`0.x`** line. The
   manager installs and updates the platform artifacts (core, frontend,
   scheduler, worker) at their own `0.x` versions (currently `0.1.0`), resolved
   from the registry. There is no `8.x` distribution; "TPF Workbench 8" was an earlier
   working label and is not a current version.

A single manager `0.1.0` installs and manages TPF Workbench `0.x` pre-release instances.

## The signing & trust model

Everything the manager installs is verified before it is used:

- **Canonical JSON** (`@tpfwb/manager-registry`) produces a deterministic byte
  representation of a release payload. It is byte-compatible with the registry
  signer and the host PHP `SignedPayloadBuilder`, so a signature made anywhere
  verifies everywhere.
- **Ed25519 signatures** sign the canonical payload. The client verifies them
  against the **trusted keys** file (`TPFWB_TRUSTED_KEYS`).
- **SHA-256 checksums** cover the artifacts. Both signature and checksum must pass
  before an artifact is unpacked/used.
- In production the client **refuses** unsigned, untrusted, or `dev`-keyed
  releases.
- **Advisories** in the registry can block or warn on a version; the resolver
  honours them during install and update.

### Compatibility fields

The resolver reads compatibility metadata from each release, including:

- `requiresManager` — the minimum (and optionally maximum) manager version.
- core ⇄ frontend ⇄ plugin ⇄ plugin-API compatibility constraints.

These are validated by `@tpfwb/manager-schemas` and exercised by the resolver tests
(`packages/resolver/src/*.test.ts`, `packages/schemas/src/validate.test.ts`).
Document schema majors that differ from the supported major (older or newer)
are refused; there is no soft path for older formats.

## Test fixtures (local signing)

The offline test suite uses a **signed fixture registry** so it can verify the
full signature path with no network. Regenerate the fixtures (and their
signatures) with:

```bash
npm run fixtures:sign
```

This re-signs `packages/schemas/examples/*` with the example keys. The example
trusted-keys file is for tests only — never use the example keys for a real
release.

## Releasing the manager

The manager ships as the single privileged Docker image
(`ghcr.io/humdek-unibe-ch/tpfwb-manager`). Release flow:

1. Bump the version in exactly **two** places (they must match, and they must
   match the tag you push in step 4):
   - `packages/schemas/src/version.ts` → `MANAGER_VERSION` — the single
     source of truth the CLI (`--version`), web UI, inventory stamps, and
     `requiresManager` checks all import;
   - the root `package.json` `version`.
2. Land changes with the gate green: `npm run check`
   (typecheck + lint + test + schema validation) and `npm run build`.
3. Update [`CHANGELOG.md`](../CHANGELOG.md) (versioning blurb + a new section).
4. Tag the release (`v<version>`) and let CI build and publish the image.
5. If the change alters a compatibility contract (`requiresManager`, schema
   versions, lock/manifest shape), coordinate it with the registry catalogue and
   the platform repos per the cross-repo compatibility process.

> **Release guard — the tag must match the code.** `manager-release.yml` runs
> `npm run version:check` (before the build) and fails the release when the git
> tag, the root `package.json` version, and `MANAGER_VERSION` do not all agree.
> This prevents a tag-only release (changelog/tag bumped but the code left at the
> previous version) from publishing an image that self-reports a stale version —
> the bug behind the `v1.6.2` image that kept reporting `1.6.1` after
> `self-update`. To check locally before tagging: `npm run version:check -- v<version>`.
> If a release ever ships mis-stamped, re-cut it from a commit that bumps both
> version files (operators then pick the corrected image up on the next
> `self-update`, which sees the higher released version and pulls it).

Operators update via `tpfwb-manager self-update` (checks the GitHub releases
feed, pulls the new image tags, and restarts the `tpfwb-manager-web` GUI
container; on a source checkout it runs `git pull --ff-only && npm ci &&
npm run build`). `tpfwb-manager self-update --check` only reports (exit `2`
when an update exists), and the "Manager version" card in the web operations
console shows the same status.

### Release notification email

There are two independent ways the `manager-release` workflow notifies a
maintainer when a tag is published (image built, scanned, signed, GitHub release
created). They mirror the frontend, so the manager emails you the same way.

1. **GitHub-native release email (no secrets, like the frontend).** The workflow
   publishes a real, non-draft "latest" GitHub Release with auto-generated notes
   (`softprops/action-gh-release`). Publishing a release makes GitHub email every
   user **watching the repository's releases** — this is exactly how the frontend
   (`frontend-release.yml`) notifies, and it needs no SMTP configuration. To
   receive it, watch `tpfwb-manager` on GitHub: **Watch → Custom → Releases** (the
   same subscription you have on the frontend repo).
2. **Optional explicit SMTP email (fixed recipient).** On top of the native
   email, the workflow can send mail to a fixed address even for someone who does
   not watch the repo. It is best-effort and non-blocking: it runs only when
   `NOTIFICATION_EMAIL` is set, and `continue-on-error` keeps an SMTP hiccup from
   failing an already-published release. Configure these repository **secrets**
   to enable it (leave them unset to use only the native email):

| Secret | Purpose |
| --- | --- |
| `NOTIFICATION_EMAIL` | Recipient address; **unset = the SMTP step is skipped**. |
| `MAIL_SERVER` | SMTP host (an authenticated relay reachable from GitHub runners). |
| `MAIL_PORT` | SMTP port (`465` implicit TLS or `587` STARTTLS). |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | SMTP credentials. |

`secure` is derived automatically (`true` for port `465`, `false`/STARTTLS for
`587`), so an implicit-TLS relay no longer silently fails to connect. The mail
body links to the release and the commit; no secrets are included. A passwordless
campus relay will not work from GitHub-hosted runners — use an authenticated
relay or a transactional-mail provider, or rely on the native email above.

## Publishing platform artifacts (core / frontend / scheduler / worker / plugins)

Building and publishing the **artifacts** the manager installs is done in the
`tpfwb-registry` repository, not here. That includes core, frontend,
scheduler, worker, and plugin releases, their checksums and signatures, the
trusted-keys file, advisories, and compatibility fields such as `requiresManager`.
See that repository's `docs/operations/publishing.md`,
`docs/reference/registry-layout.md`, and `CHANGELOG.md`
(<https://github.com/humdek-unibe-ch/tpfwb-registry>).

### Real public release (reviewed, manual) vs. rehearsal (`test` channel)

There are two distinct paths, and they never cross:

- **Real public release** — build + push the images (in `tpfwb-backend`
  `docker-release.yml` and `tpfwb-frontend` `frontend-release.yml`), capture
  the digests, then run the registry's **`publish-core-release`** workflow
  (`workflow_dispatch`). It assembles + signs with the **production** key (repo
  secret), validates, and opens a **reviewed pull request** — it never auto-merges
  and never publishes Pages; a human merge does. The end-to-end runbook with the
  do-not-auto-publish caveats is the registry's
  `docs/operations/publishing.md` ("Real public release: end-to-end runbook").
- **Rehearsal** — exercise the full publish → install → update → backup/restore/
  clone/rollback pipeline on the **`test`** channel against locally-built `:e2e`
  images and a **dev-signed, locally-served** registry. This never touches the
  public registry or the production key. The copy-paste runbook is
  [`operator/rehearsal-publish-install-update.md`](operator/rehearsal-publish-install-update.md);
  the automated equivalent is the manager Docker e2e (`TPFWB_MANAGER_E2E=1 npm run e2e`,
  `.github/workflows/e2e-docker.yml`).

## Mobile per-instance distribution (future / design)

The TPF Workbench **mobile** app differs from the web artifacts above: React Native
cannot safely load arbitrary JS at runtime, so the per-instance plugin set **and**
the private HeroUI Pro UI tier are **bundled per EAS profile** — each CMS instance
gets its own mobile binary. This is not built in the manager yet; it is recorded
here so it can be implemented later.

Intended shape (so a manager-side feature can target it):

1. A **private** CI job builds the Pro-enabled app for an instance/profile (the
   HeroUI Pro token is injected only in CI — never committed, never in the
   registry, never in docs), producing a versioned artifact/image.
2. The artifact is published to a private registry and referenced **by immutable
   image digest** (not a floating tag), mirroring how the platform artifacts above
   are pinned.
3. The manager records, per instance, the pinned mobile build digest plus the
   mobile plugin lock set (`tpfwb.plugins.mobile.lock.json`) and surfaces
   version drift against the live backend `/cms-api/v1/plugins/manifest`.
4. JS-only updates ship via `eas update --branch <profile>` without store review;
   native/Pro-dependency changes require a new binary.

Credential boundary (important):

- The only secret the **manager** ever holds for this is a **private
  Docker/registry pull credential** — it pulls the pre-built image **by digest**
  and never builds Pro UI itself.
- The **HeroUI Pro license token lives only in the private CI** that builds the
  image. It is never in the manager, never in `tpfwb-registry`, never in this repo,
  and never in any committed file or doc.
- There is **no npm publishing**: `@tpfwb/mobile_pro_ui` is a private,
  build-time-aliased package consumed only by the private CI build — it is not
  pushed to a registry and the manager does not install it.

The canonical, code-level description (the OSS vs Pro adapter contract,
build-time tier selection, and the private `@tpfwb/mobile_pro_ui` package) is
the mobile repo's developer doc
`tpfwb-mobile/docs/developer/mobile-ui-tiers-and-distribution.md`. Treat
that file as the source of truth and keep this section as the manager-side
pointer only.
