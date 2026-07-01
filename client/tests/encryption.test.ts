import { describe, it, expect, beforeEach } from 'vitest';
import { encryptToken, decryptToken } from '@/server/lib/encryption';

describe('encryption', () => {
  it('round-trips a GitHub token', () => {
    const original = 'ghp_supersecrettoken1234567890abc';
    const { encryptedData, iv } = encryptToken(original);
    expect(decryptToken(encryptedData, iv)).toBe(original);
  });

  it('produces different ciphertexts for the same plaintext (random IV)', () => {
    const token = 'ghp_sametoken';
    const first = encryptToken(token);
    const second = encryptToken(token);
    expect(first.encryptedData).not.toBe(second.encryptedData);
    expect(first.iv).not.toBe(second.iv);
  });

  it('throws when encrypted string is malformed', () => {
    expect(() => decryptToken('no-colon-here', 'aabbccdd')).toThrow(
      'Invalid encrypted string format'
    );
  });

  it('throws when the auth tag is tampered', () => {
    const { encryptedData, iv } = encryptToken('legitimate-token');
    const [ciphertext] = encryptedData.split(':');
    // Replace the auth tag with garbage
    const tampered = `${ciphertext}:deadbeefdeadbeef`;
    expect(() => decryptToken(tampered, iv)).toThrow();
  });
});
