/**
 * Central, fail-closed access to security-sensitive environment variables.
 * No hard-coded fallbacks: a missing or placeholder secret throws.
 * (No Node-only imports here, so it is safe to use from proxy.ts as well.)
 */
const PLACEHOLDER = /change-?me|replace-?me|your[-_]|example|xxxx/i;

function requireSecret(name: string, minLength: number): string {
  const value = process.env[name]?.trim();
  if (!value || value.length < minLength || PLACEHOLDER.test(value)) {
    throw new Error(
      `${name} is missing, too short, or still a placeholder. Run "npm run setup:env" or set a strong value in your environment.`,
    );
  }
  return value;
}

export function getAuthSecret(): Uint8Array {
  return new TextEncoder().encode(requireSecret("AUTH_SECRET", 32));
}

/** 32-byte AES key, supplied as 64 hex characters. */
export function getEncryptionKey(): Buffer {
  const raw = requireSecret("TOKEN_ENCRYPTION_KEY", 64);
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be exactly 64 hex characters (openssl rand -hex 32).");
  }
  return Buffer.from(raw, "hex");
}

/** Returns null when not configured; callers must then refuse the request. */
export function getCronSecret(): string | null {
  const value = process.env.CRON_SECRET?.trim();
  if (!value || value.length < 16 || PLACEHOLDER.test(value)) return null;
  return value;
}

export function getAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is not set.");
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error('DATABASE_URL must start with "postgresql://" (not "postgresql+asyncpg://").');
  }
  return url;
}

export function isRegistrationAllowed(): boolean {
  const flag = process.env.ALLOW_REGISTRATION?.trim().toLowerCase();
  if (flag) return flag === "true";
  return process.env.NODE_ENV !== "production";
}
