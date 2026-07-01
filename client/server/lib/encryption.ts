import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function resolveKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;

  if (!raw) {
    throw new Error(
      'ENCRYPTION_KEY environment variable is not set. ' +
      'Generate one with: openssl rand -hex 16  (produces a 32-char hex string = 32 bytes UTF-8)'
    );
  }

  const buf = Buffer.from(raw, 'utf8');

  if (buf.byteLength !== 32) {
    throw new Error(
      `ENCRYPTION_KEY must be exactly 32 bytes. ` +
      `Got ${buf.byteLength} bytes. ` +
      'Generate one with: openssl rand -hex 16'
    );
  }

  return buf;
}

// Resolved once at module load — the process will not start with a bad key.
const KEY_BUFFER = resolveKey();

export function encryptToken(text: string): { encryptedData: string; iv: string } {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY_BUFFER, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return {
    encryptedData: `${encrypted}:${authTag}`,
    iv: iv.toString('hex'),
  };
}

export function decryptToken(encryptedString: string, ivHex: string): string {
  const [encryptedData, authTagHex] = encryptedString.split(':');

  if (!encryptedData || !authTagHex) {
    throw new Error('Invalid encrypted string format');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY_BUFFER, iv, { authTagLength: 16 });

  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}
