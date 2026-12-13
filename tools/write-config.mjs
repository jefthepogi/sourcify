#!/usr/bin/env node

// Generates web/public/config.<mode>.json for the selected local runtime. Values come from tools/load-env.cjs.
// Usage:
//   node tools/write-config.mjs --mode development
//   node tools/write-config.mjs --mode persistent
//
// SOURCIFY_MODE may also be used by child processes such as Angular's
// npm "prestart" hook. Command-line --mode takes precedence.

import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const e = createRequire(import.meta.url)('./load-env.cjs');

function getMode() {
  const args = process.argv.slice(2);
  const modeIndex = args.indexOf('--mode');

  if (modeIndex !== -1) {
    const mode = args[modeIndex + 1];

    if (!mode) {
      throw new Error(
        'Missing value for --mode. Use "development" or "persistent".'
      );
    }

    return mode;
  }

  return process.env.SOURCIFY_MODE || 'development';
}

const mode = getMode();

if (mode !== 'development' && mode !== 'persistent') {
  throw new Error(
    `Invalid Sourcify mode "${mode}". Use "development" or "persistent".`
  );
}

const cfg = {
  mode,
  rpcUrl: e.rpcUrl(mode),
  chainId: e.chainId,
  chainName: e.chainName(mode),
  ipfsApi: e.ipfsApiUrl,
  ipfsGateway: e.ipfsGatewayUrl,
  serviceTimeoutMs: e.serviceTimeoutMs,
  healthIntervalMs: e.healthIntervalMs,
};

const outputDir = join(e.root, 'web', 'public');
const outputFile = join(outputDir, `config.${mode}.json`);

mkdirSync(outputDir, { recursive: true });

writeFileSync(
  outputFile,
  JSON.stringify(cfg, null, 2) + '\n'
);

console.log(
  `[config] mode=${mode} ` +
  `RPC=${cfg.rpcUrl}, ` +
  `IPFS=:${e.ports.ipfsApi}/:${e.ports.gateway}, ` +
  `chain=${e.chainId}`
);