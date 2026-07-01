import { describe, it, expect } from 'vitest';
import { loadConfig, ConfigError } from '../src/config/config.js';

const baseEnv = (over: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  ENGINE_SERVICE_TOKEN: 'tok',
  ...over,
});

describe('loadConfig', () => {
  it('uses defaults when only the token is provided', () => {
    const cfg = loadConfig({ stateDir: '/tmp/continuum-test-none' }, baseEnv());
    expect(cfg.engineUrl).toBe('http://localhost:8000');
    expect(cfg.serviceToken).toBe('tok');
    expect(cfg.requestTimeoutMs).toBe(60_000);
  });

  it('throws ConfigError when the service token is missing', () => {
    expect(() => loadConfig({ stateDir: '/tmp/continuum-test-x' }, {})).toThrow(ConfigError);
  });

  it('reads ENGINE_URL from the environment and strips a trailing slash', () => {
    const cfg = loadConfig(
      { stateDir: '/tmp/continuum-test-url' },
      baseEnv({ ENGINE_URL: 'https://api.example.com/' })
    );
    expect(cfg.engineUrl).toBe('https://api.example.com');
  });

  it('prefers explicit overrides over env vars', () => {
    const cfg = loadConfig(
      { engineUrl: 'http://override:9000', stateDir: '/tmp/continuum-test-ovr' },
      baseEnv({ ENGINE_URL: 'http://env:8000' })
    );
    expect(cfg.engineUrl).toBe('http://override:9000');
  });

  it('rejects a non-positive timeout', () => {
    expect(() =>
      loadConfig(
        { requestTimeoutMs: 0, stateDir: '/tmp/continuum-test-to' },
        baseEnv()
      )
    ).toThrow(ConfigError);
  });

  it('falls back to NEXT_PUBLIC_ENGINE_URL when ENGINE_URL is absent', () => {
    const cfg = loadConfig(
      { stateDir: '/tmp/continuum-test-pub' },
      baseEnv({ NEXT_PUBLIC_ENGINE_URL: 'http://pub:8000' })
    );
    expect(cfg.engineUrl).toBe('http://pub:8000');
  });
});
