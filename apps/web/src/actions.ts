// SPDX-FileCopyrightText: 2026 Humdek, University of Bern
// SPDX-License-Identifier: MPL-2.0
/**
 * Side-effect seam for the manager web server.
 *
 * The HTTP layer never touches Docker, the network, or the filesystem
 * directly: it depends on this interface so it stays unit-testable with fakes.
 * The composition root (`main.ts`) supplies a real implementation backed by
 * the `tpfwb-manager` CLI actions (the single Docker-access surface) and
 * lightweight probes.
 */

export type CheckSeverity = 'ok' | 'warning' | 'error';

/** Outcome of one environment check (docker / internet / registry / resources). */
export interface CheckResult {
  ok: boolean;
  severity: CheckSeverity;
  detail?: string;
}

export interface DockerCheck {
  dockerAvailable: boolean;
  dockerComposeAvailable: boolean;
}

export interface RegistryCheck {
  ok: boolean;
  signatureVerified: boolean;
  detail?: string;
}

export interface ResourceCheck {
  /** Mirrors the preflight status: ok | warning | blocked. */
  status: 'ok' | 'warning' | 'blocked';
  detail?: string;
}

/** Result of the manager self-update check (mirrors the CLI's SelfUpdateCheck). */
export interface ManagerUpdateCheck {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  runtime: 'docker' | 'source';
  releaseUrl?: string;
  instructions: string[];
  error?: string;
}

/** Available release versions for the create wizard's version dropdown. */
export interface RegistryVersions {
  /** Versions on the requested channel, newest first. */
  versions: string[];
  /** Human detail when the list could not be fetched (UI falls back to free text). */
  detail?: string;
}

/** Environment probes used by the create-instance wizard's preflight step. */
export interface BootstrapActions {
  checkDocker(): Promise<DockerCheck>;
  checkInternet(): Promise<CheckResult>;
  checkRegistry(registryUrl: string): Promise<RegistryCheck>;
  checkResources(requiredPorts: number[]): Promise<ResourceCheck>;
  /** Optional: "is a newer manager released?" surfaced in the UI header. */
  checkManagerUpdate?(): Promise<ManagerUpdateCheck>;
  /**
   * Optional: list installable versions for a version dropdown. `kind` selects
   * the registry channel feed — `core` (the install/update target, default) or
   * `frontend` (the independently-released frontend, used by the frontend-only
   * update dialog).
   */
  listVersions?(registryUrl: string, channel: string, kind?: RegistryVersionKind): Promise<RegistryVersions>;
}

/** Which registry feed a version listing reads from. */
export type RegistryVersionKind = 'core' | 'frontend' | 'mobile-preview';

/** Map the typed sub-results onto the generic {@link CheckResult}. */
export function dockerToCheck(d: DockerCheck): CheckResult {
  if (d.dockerAvailable && d.dockerComposeAvailable) {
    return { ok: true, severity: 'ok', detail: 'Docker engine + Compose v2 available.' };
  }
  const missing = [
    !d.dockerAvailable ? 'Docker engine' : null,
    !d.dockerComposeAvailable ? 'Docker Compose v2' : null,
  ].filter(Boolean);
  return { ok: false, severity: 'error', detail: `Missing: ${missing.join(', ')}.` };
}

export function registryToCheck(r: RegistryCheck): CheckResult {
  if (r.ok && r.signatureVerified) {
    return { ok: true, severity: 'ok', detail: r.detail ?? 'Registry reachable and signature verified.' };
  }
  return {
    ok: false,
    severity: 'error',
    detail: r.detail ?? (!r.ok ? 'Registry unreachable.' : 'Registry signature could not be verified.'),
  };
}

export function resourceToCheck(r: ResourceCheck): CheckResult {
  if (r.status === 'blocked') return { ok: false, severity: 'error', detail: r.detail ?? 'Resource preflight blocked.' };
  if (r.status === 'warning') return { ok: true, severity: 'warning', detail: r.detail ?? 'Resource preflight warnings.' };
  return { ok: true, severity: 'ok', detail: r.detail ?? 'Resources sufficient.' };
}

/** Minimal shape of a provisioning step result (mirrors @tpfwb/manager-core's report). */
export interface ProvisionStepLike {
  name: string;
  status: 'done' | 'failed' | 'skipped';
  detail?: string;
}

/**
 * Human-readable provisioning failure: names the step that stopped the install
 * and carries its detail, instead of an opaque "Provisioning failed.".
 * Provisioning is fail-fast, so there is at most one failed step.
 */
export function provisionFailureDetail(steps: ProvisionStepLike[]): string {
  const failed = steps.find((s) => s.status === 'failed');
  if (!failed) return 'Provisioning failed.';
  return `Provisioning failed at "${failed.name}"${failed.detail ? `: ${failed.detail}` : '.'}`;
}
