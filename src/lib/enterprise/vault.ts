// Enterprise Credential Vault — AES-256-GCM encrypted secret storage with
// key versioning, rotation, masking, format validation, and audit logging.
// Plaintext API keys are never returned to the client or written to logs.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db, getSetting, recordAuditEvent, upsertSetting } from '@/lib/db';
import { maskSecret } from '@/lib/auth';

const VAULT_KEY_SETTING = 'vault_master_key_v1';
const VAULT_VERSION_SETTING = 'vault_key_version';

export interface EncryptedBlob {
  encryptedValue: string;
  iv: string;
  authTag: string;
  keyVersion: number;
  maskedPreview: string;
}

async function getVaultKeyMaterial(): Promise<{ key: Buffer; version: number }> {
  const envKey = process.env.CORTEX_VAULT_KEY?.trim();
  const versionStr = await getSetting(VAULT_VERSION_SETTING);
  const version = Math.max(1, Number(versionStr || 1) || 1);

  if (envKey) {
    const key = createHash('sha256').update(envKey).digest();
    return { key, version };
  }

  let stored = await getSetting(VAULT_KEY_SETTING);
  if (!stored) {
    stored = randomBytes(32).toString('hex');
    await upsertSetting(VAULT_KEY_SETTING, stored);
    await upsertSetting(VAULT_VERSION_SETTING, String(version));
  }
  const key = Buffer.from(stored, 'hex');
  if (key.length !== 32) {
    return { key: createHash('sha256').update(stored).digest(), version };
  }
  return { key, version };
}

export function validateSecretFormat(providerSlug: string, rawKey: string): { ok: boolean; error?: string } {
  const trimmed = rawKey.trim();
  if (!trimmed) return { ok: false, error: 'Secret value cannot be empty.' };
  if (trimmed.length < 8 && providerSlug !== 'ollama' && providerSlug !== 'lmstudio') {
    return { ok: false, error: 'API key looks too short (minimum 8 characters).' };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'API key contains invalid control characters.' };
  }
  return { ok: true };
}

export async function encryptSecret(plaintext: string): Promise<EncryptedBlob> {
  const { key, version } = await getVaultKeyMaterial();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedValue: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion: version,
    maskedPreview: maskSecret(plaintext),
  };
}

export async function decryptSecret(blob: {
  encryptedValue: string;
  iv: string;
  authTag: string;
}): Promise<string> {
  const { key } = await getVaultKeyMaterial();
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(blob.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(blob.authTag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(blob.encryptedValue, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

export async function storeProviderSecret(
  providerId: string,
  providerSlug: string,
  rawSecret: string,
  actorId?: string | null
): Promise<{ maskedPreview: string; keyVersion: number }> {
  const check = validateSecretFormat(providerSlug, rawSecret);
  if (!check.ok) throw new Error(check.error);

  const blob = await encryptSecret(rawSecret.trim());
  await db.providerSecret.upsert({
    where: { providerId },
    update: {
      encryptedValue: blob.encryptedValue,
      iv: blob.iv,
      authTag: blob.authTag,
      keyVersion: blob.keyVersion,
      maskedPreview: blob.maskedPreview,
    },
    create: {
      providerId,
      encryptedValue: blob.encryptedValue,
      iv: blob.iv,
      authTag: blob.authTag,
      keyVersion: blob.keyVersion,
      maskedPreview: blob.maskedPreview,
    },
  });

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'vault.secret.stored',
    entityType: 'provider',
    entityId: providerSlug,
    details: { keyVersion: blob.keyVersion, maskedPreview: blob.maskedPreview },
  });

  return { maskedPreview: blob.maskedPreview, keyVersion: blob.keyVersion };
}

export async function readProviderSecret(providerId: string): Promise<string | null> {
  const row = await db.providerSecret.findUnique({ where: { providerId } });
  if (!row) return null;
  try {
    return await decryptSecret(row);
  } catch {
    return null;
  }
}

export async function deleteProviderSecret(providerId: string, providerSlug: string, actorId?: string | null): Promise<void> {
  await db.providerSecret.deleteMany({ where: { providerId } });
  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'vault.secret.deleted',
    entityType: 'provider',
    entityId: providerSlug,
  });
}

export async function rotateVaultKey(actorId?: string | null): Promise<{
  newKeyVersion: number;
  rotatedSecrets: number;
  rotatedMcpSecrets: number;
}> {
  if (process.env.CORTEX_VAULT_KEY?.trim()) {
    throw new Error('Vault master key is managed by environment infrastructure; rotate CORTEX_VAULT_KEY at the deployment layer.');
  }

  const current = await getVaultKeyMaterial();
  const nextVersion = current.version + 1;
  const nextKeyHex = randomBytes(32).toString('hex');
  const nextKey = Buffer.from(nextKeyHex, 'hex');

  const providerSecrets = await db.providerSecret.findMany();
  const mcpServers = await db.mCPServer.findMany({ where: { encryptedAuthJson: { not: null } } });

  const decryptWith = (blob: { encryptedValue: string; iv: string; authTag: string }, key: Buffer) => {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(blob.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(blob.encryptedValue, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  };

  const encryptWith = (plaintext: string, key: Buffer) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
      encryptedValue: enc.toString('base64'),
      iv: iv.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
    };
  };

  let rotatedSecrets = 0;
  for (const s of providerSecrets) {
    const plain = decryptWith(s, current.key);
    const reEnc = encryptWith(plain, nextKey);
    await db.providerSecret.update({
      where: { id: s.id },
      data: {
        encryptedValue: reEnc.encryptedValue,
        iv: reEnc.iv,
        authTag: reEnc.authTag,
        keyVersion: nextVersion,
      },
    });
    rotatedSecrets++;
  }

  let rotatedMcpSecrets = 0;
  for (const m of mcpServers) {
    if (!m.encryptedAuthJson) continue;
    const parsed = JSON.parse(m.encryptedAuthJson) as { encryptedValue: string; iv: string; authTag: string };
    const plain = decryptWith(parsed, current.key);
    const reEnc = encryptWith(plain, nextKey);
    await db.mCPServer.update({
      where: { id: m.id },
      data: { encryptedAuthJson: JSON.stringify({ ...reEnc, keyVersion: nextVersion }) },
    });
    rotatedMcpSecrets++;
  }

  await upsertSetting(VAULT_KEY_SETTING, nextKeyHex);
  await upsertSetting(VAULT_VERSION_SETTING, String(nextVersion));

  await recordAuditEvent({
    actorType: actorId ? 'user' : 'system',
    actorId: actorId ?? null,
    eventType: 'vault.key.rotated',
    entityType: 'vault',
    entityId: `v${nextVersion}`,
    details: { rotatedSecrets, rotatedMcpSecrets },
  });

  return { newKeyVersion: nextVersion, rotatedSecrets, rotatedMcpSecrets };
}

export async function getVaultSummary() {
  const versionStr = await getSetting(VAULT_VERSION_SETTING);
  const version = Math.max(1, Number(versionStr || 1) || 1);
  const secretCount = await db.providerSecret.count();
  const mcpSecretCount = await db.mCPServer.count({ where: { encryptedAuthJson: { not: null } } });
  return {
    backend: process.env.CORTEX_VAULT_KEY ? 'Environment Master Key + Encrypted SQLite' : 'AES-256-GCM Encrypted SQLite Vault',
    algorithm: 'AES-256-GCM',
    keyVersion: version,
    providerSecretsStored: secretCount,
    mcpSecretsStored: mcpSecretCount,
  };
}
