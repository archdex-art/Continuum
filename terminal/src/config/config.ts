/**
 * Terminal configuration.
 *
 * Resolution order (highest precedence first):
 *   1. Explicit overrides passed to loadConfig() (used by tests / flags)
 *   2. Environment variables
 *   3. Config file at ~/.continuum/config.json
 *   4. Built-in defaults
 *
 * The config is validated once and returned as a frozen, typed object.
 */
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface TerminalConfig {
  /** Base URL of the Continuum engine, e.g. http://localhost:8000 */
  engineUrl: string;
  /** Bearer token for engine service authentication. */
  serviceToken: string;
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: number;
  /** Directory where session, history, and state files live. */
  stateDir: string;
  /** Whether ANSI colour output is enabled. */
  color: boolean;
}

export interface ConfigOverrides {
  engineUrl?: string;
  serviceToken?: string;
  requestTimeoutMs?: number;
  stateDir?: string;
  color?: boolean;
}

const DEFAULT_ENGINE_URL = 'http://localhost:8000';
const DEFAULT_TIMEOUT_MS = 60_000;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

interface FileConfig {
  engineUrl?: unknown;
  serviceToken?: unknown;
  requestTimeoutMs?: unknown;
  color?: unknown;
}

function readConfigFile(stateDir: string): FileConfig {
  const path = join(stateDir, 'config.json');
  if (!existsSync(path)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      return parsed as FileConfig;
    }
    return {};
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ConfigError(`Failed to parse ${path}: ${msg}`);
  }
}

function coerceString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function coerceNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/**
 * Load and validate the terminal configuration.
 * Throws ConfigError when a required value is missing or malformed.
 */
export function loadConfig(
  overrides: ConfigOverrides = {},
  env: NodeJS.ProcessEnv = process.env
): TerminalConfig {
  const stateDir =
    overrides.stateDir ??
    coerceString(env.CONTINUUM_STATE_DIR) ??
    join(homedir(), '.continuum');

  const file = readConfigFile(stateDir);

  const engineUrl =
    overrides.engineUrl ??
    coerceString(env.ENGINE_URL) ??
    coerceString(env.NEXT_PUBLIC_ENGINE_URL) ??
    coerceString(file.engineUrl) ??
    DEFAULT_ENGINE_URL;

  const serviceToken =
    overrides.serviceToken ??
    coerceString(env.ENGINE_SERVICE_TOKEN) ??
    coerceString(file.serviceToken);

  if (!serviceToken) {
    throw new ConfigError(
      'ENGINE_SERVICE_TOKEN is not set. The terminal cannot authenticate with the engine.\n' +
        '  Set it in your environment:  export ENGINE_SERVICE_TOKEN=...\n' +
        `  Or add it to ${join(stateDir, 'config.json')} as { "serviceToken": "..." }\n` +
        '  Generate one with:  openssl rand -hex 32'
    );
  }

  const requestTimeoutMs =
    overrides.requestTimeoutMs ??
    coerceNumber(env.CONTINUUM_TIMEOUT_MS) ??
    coerceNumber(file.requestTimeoutMs) ??
    DEFAULT_TIMEOUT_MS;

  if (requestTimeoutMs <= 0) {
    throw new ConfigError(`requestTimeoutMs must be positive, got ${requestTimeoutMs}`);
  }

  // Colour: default on for a TTY, off when piped; NO_COLOR disables it entirely.
  const colorDefault = Boolean(process.stdout.isTTY) && !env.NO_COLOR;
  const color =
    overrides.color ??
    (typeof file.color === 'boolean' ? file.color : undefined) ??
    colorDefault;

  return Object.freeze({
    engineUrl: engineUrl.replace(/\/$/, ''),
    serviceToken,
    requestTimeoutMs,
    stateDir,
    color,
  });
}
