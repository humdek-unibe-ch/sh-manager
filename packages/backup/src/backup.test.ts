// SPDX-FileCopyrightText: 2026 Humdek, University of Bern
// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import type { BackupManifest } from '@tpfwb/manager-schemas';
import { buildBackupManifest, makeBackupId, nextBackupSeq, verifyBackupIntegrity } from './manifest.js';
import { planRestore, validateBackupForRestore, type RestoreRequest } from './restore.js';
import { planClone } from './clone.js';

const baseManifest: BackupManifest = buildBackupManifest({
  instanceId: 'website1',
  tpfwbVersion: '1.4.2',
  migrationVersion: 'Version20260605081254',
  plugins: [{ id: 'survey-js', version: '1.3.0' }],
  origin: 'manual',
  includedAreas: ['database', 'uploads', 'plugin_artifacts', 'manifest', 'lock'],
  files: [{ path: 'db.sql.gz', sha256: 'abc', bytes: 100 }],
  createdAt: '2026-06-05T10:00:00Z',
});

describe('backup manifest', () => {
  it('builds a deterministic backup id', () => {
    expect(makeBackupId('website1', new Date('2026-06-05T10:00:00Z'), 1)).toBe('backup-20260605-website1-001');
  });

  it('verifies integrity and detects mismatches', () => {
    expect(verifyBackupIntegrity(baseManifest, { 'db.sql.gz': 'abc' }).ok).toBe(true);
    const bad = verifyBackupIntegrity(baseManifest, { 'db.sql.gz': 'zzz' });
    expect(bad.ok).toBe(false);
    expect(bad.errors[0]).toMatch(/mismatch/i);
  });

  it('requires origin and preserves an explicit origin', () => {
    expect(baseManifest.origin).toBe('manual');
    const scheduled = buildBackupManifest({
      instanceId: 'website1',
      tpfwbVersion: '1.4.2',
      migrationVersion: 'V1',
      plugins: [],
      origin: 'scheduled',
      includedAreas: ['database'],
      files: [],
      createdAt: '2026-06-05T10:00:00Z',
    });
    expect(scheduled.origin).toBe('scheduled');
    expect(() =>
      buildBackupManifest({
        instanceId: 'website1',
        tpfwbVersion: '1.4.2',
        migrationVersion: 'V1',
        plugins: [],
        origin: undefined as unknown as 'manual',
        includedAreas: ['database'],
        files: [],
      }),
    ).toThrow(/origin is required/);
  });
});

describe('nextBackupSeq (same-day collision guard)', () => {
  const day = new Date('2026-06-05T10:00:00Z');

  it('starts at 1 for an empty backups directory', () => {
    expect(nextBackupSeq([], 'website1', day)).toBe(1);
  });

  it('continues after the highest existing same-day sequence', () => {
    const existing = ['backup-20260605-website1-001', 'backup-20260605-website1-003'];
    expect(nextBackupSeq(existing, 'website1', day)).toBe(4);
  });

  it('ignores other days, other instances and non-backup names', () => {
    const existing = [
      'backup-20260604-website1-009', // yesterday
      'backup-20260605-website2-001', // other instance
      'backup-20260605-website1-abc', // malformed seq
      'notes.txt',
    ];
    expect(nextBackupSeq(existing, 'website1', day)).toBe(1);
  });

  it('never reuses an id even when an instance id is a prefix of another', () => {
    // "website1" must not match "website1-copy" backups.
    const existing = ['backup-20260605-website1-copy-002'];
    expect(nextBackupSeq(existing, 'website1', day)).toBe(1);
    expect(nextBackupSeq(existing, 'website1-copy', day)).toBe(3);
  });
});

describe('validateBackupForRestore', () => {
  const required = ['database', 'uploads', 'manifest', 'lock'];

  it('accepts a matching, complete backup', () => {
    const req: RestoreRequest = { targetInstanceId: 'website1', backupId: baseManifest.backupId, mode: 'same_instance' };
    expect(validateBackupForRestore(req, baseManifest, required).ok).toBe(true);
  });

  it('refuses a backup belonging to a different instance', () => {
    const req: RestoreRequest = { targetInstanceId: 'website2', backupId: baseManifest.backupId, mode: 'same_instance' };
    const r = validateBackupForRestore(req, baseManifest, required);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/belongs to instance/);
  });

  it('allows cross-instance restore only under disaster-recovery import', () => {
    const req: RestoreRequest = {
      targetInstanceId: 'website2',
      backupId: baseManifest.backupId,
      mode: 'same_instance',
      disasterRecoveryImport: true,
    };
    expect(validateBackupForRestore(req, baseManifest, required).ok).toBe(true);
  });

  it('refuses when a required data area is missing', () => {
    const manifest = { ...baseManifest, includedAreas: ['database'] };
    const req: RestoreRequest = { targetInstanceId: 'website1', backupId: baseManifest.backupId, mode: 'same_instance' };
    const r = validateBackupForRestore(req, manifest, required);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toMatch(/required data area/);
  });
});

describe('planRestore', () => {
  it('preserves volumes and secrets on same-instance restore', () => {
    const plan = planRestore(
      { targetInstanceId: 'website1', backupId: baseManifest.backupId, mode: 'same_instance' },
      baseManifest,
    );
    expect(plan.preserveSecrets).toBe(true);
    expect(plan.preservedDuringStop).toContain('mysql_data');
    expect(plan.forbiddenCommands.join(' ')).toContain('down -v');
  });

  it('generates new secrets on restore-as-clone', () => {
    const plan = planRestore(
      { targetInstanceId: 'website1-copy', backupId: baseManifest.backupId, mode: 'restore_as_clone', newDomain: 'copy.example.ch' },
      baseManifest,
    );
    expect(plan.generateNewSecrets).toBe(true);
    expect(plan.preserveSecrets).toBe(false);
  });
});

describe('planClone', () => {
  const sourceLock = {
    lockfileVersion: 1,
    generatedAt: '2026-06-05T10:00:00Z',
    registry: { id: 'x', url: 'https://r/', metadataSha256: 'sha256:a' },
    core: {
      version: '1.4.2',
      backendImageDigest: 'sha256:b',
      frontendImageDigest: 'sha256:f',
      schedulerImageDigest: 'sha256:s',
      workerImageDigest: 'sha256:w',
      migrationVersion: 'V1',
      pluginApiVersion: '2.1',
      signedPayloadSha256: 'sha256:p',
      requiredFrontendRange: '>=1.4.0 <1.5.0',
    },
    services: {
      mysql: { image: 'mysql:8.4', digest: 'sha256:m' },
      redis: { image: 'redis:7.2', digest: 'sha256:r' },
      mercure: { image: 'dunglas/mercure:0.18', digest: 'sha256:me' },
    },
    plugins: {},
  } as const;

  it('preserves versions and generates new secrets', () => {
    const plan = planClone(
      { sourceInstanceId: 'website1', targetInstanceId: 'website1-staging', targetDomain: 'staging.example.ch' },
      sourceLock,
    );
    expect(plan.preserveVersions).toBe(true);
    expect(plan.generateNewSecrets).toBe(true);
    expect(plan.newlyGeneratedSecrets).toContain('APP_SECRET');
  });

  it('refuses cloning onto the same id or domain', () => {
    expect(() =>
      planClone({ sourceInstanceId: 'a', targetInstanceId: 'a', targetDomain: 'x.example.ch' }, sourceLock),
    ).toThrow(/differ/);
    expect(() =>
      planClone(
        { sourceInstanceId: 'a', targetInstanceId: 'b', targetDomain: 'dup.example.ch', sourceDomain: 'dup.example.ch' },
        sourceLock,
      ),
    ).toThrow(/reuse the source domain/);
  });

  it('refuses to skip new-secret generation', () => {
    expect(() =>
      planClone(
        { sourceInstanceId: 'a', targetInstanceId: 'b', targetDomain: 'x.example.ch', generateNewSecrets: false },
        sourceLock,
      ),
    ).toThrow(/separate security boundary/);
  });
});
