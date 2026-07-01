#!/usr/bin/env -S npx tsx
/**
 * Continuum terminal — CLI entry point.
 *
 * Handles top-level flags, prints the banner, constructs the app via the
 * composition root, and starts the interactive REPL.  All real logic lives in
 * src/; this file only parses argv and delegates.
 */
import { createApp, printWelcome } from '../src/app.js';
import { ConfigError } from '../src/config/config.js';

const HELP = `
continuum — terminal-first interface for the Continuum engine

Usage:
  continuum [options]

Options:
  --engine-url <url>   Override the engine base URL (default: $ENGINE_URL)
  --no-color           Disable ANSI colour output
  -h, --help           Show this help and exit

Environment:
  ENGINE_URL             Engine base URL (default http://localhost:8000)
  ENGINE_SERVICE_TOKEN   Bearer token for engine auth (required)
  CONTINUUM_STATE_DIR    State/history/session dir (default ~/.continuum)
  NO_COLOR               Disable colour when set
`;

interface CliArgs {
  engineUrl?: string;
  color?: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') args.help = true;
    else if (a === '--no-color') args.color = false;
    else if (a === '--engine-url') {
      args.engineUrl = argv[i + 1];
      i++;
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return;
  }

  let app;
  try {
    app = createApp({
      engineUrl: args.engineUrl,
      color: args.color,
    });
  } catch (err: unknown) {
    if (err instanceof ConfigError) {
      process.stderr.write(`\nConfiguration error:\n  ${err.message}\n\n`);
      process.exit(1);
    }
    throw err;
  }

  printWelcome(app.config);
  await app.repl.start();
}

main().catch((err: unknown) => {
  process.stderr.write(`Fatal: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
