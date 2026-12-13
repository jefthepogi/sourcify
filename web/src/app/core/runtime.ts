/** Runtime configuration (public/config.<mode>.json) and the contract deployment (public/deployment/<mode>.json). */
export interface RuntimeConfig {
  rpcUrl: string;
  chainId: number;
  chainName: string;
  ipfsApi: string;
  ipfsGateway: string;
  serviceTimeoutMs: number;
  healthIntervalMs: number;
}

export interface Deployment {
  chainId: number;
  address: string;
  owner: string;
  deployedAtBlock: number;
  abi: unknown[];
}

declare const SOURCIFY_MODE: 'development' | 'persistent' | undefined;

type Mode = 'development' | 'persistent';

/** Set at build time by the `define` option in angular.json, so two dev servers can run side by side. */
const MODE: Mode = typeof SOURCIFY_MODE === 'undefined' ? 'development' : SOURCIFY_MODE;

/**
 * Fallbacks, used ONLY when config.<mode>.json cannot be loaded. The real values are generated from
 * `.env` by tools/write-config.mjs (via tools/load-env.cjs). Keep this block in step with DEFAULTS
 * in tools/load-env.cjs; it is the only place in the web app that repeats them.
 */
const FALLBACK = {
  host: '127.0.0.1',
  chainId: 1337,
  rpcPort: { development: 8545, persistent: 7545 },
  ipfsApiPort: 5001,
  ipfsGatewayPort: 8080,
  chainName: { development: 'Local Hardhat', persistent: 'Local Persistent Geth' },
  serviceTimeoutMs: 3500,
  healthIntervalMs: 10000,
} as const;

const origin = (port: number): string => `http://${FALLBACK.host}:${port}`;

export const cfg: RuntimeConfig = {
  rpcUrl: origin(FALLBACK.rpcPort[MODE]),
  chainId: FALLBACK.chainId,
  chainName: FALLBACK.chainName[MODE],
  ipfsApi: origin(FALLBACK.ipfsApiPort),
  ipfsGateway: `${origin(FALLBACK.ipfsGatewayPort)}/ipfs`,
  serviceTimeoutMs: FALLBACK.serviceTimeoutMs,
  healthIntervalMs: FALLBACK.healthIntervalMs,
};

export const SCHEMA_ID = 'sourcify.credential.v1';
export let deployment: Deployment | null = null;

export async function loadRuntime(): Promise<void> {
  try {
    const res = await fetch(`config.${MODE}.json`, { cache: 'no-store' });
    if (res.ok) {
      Object.assign(cfg, await res.json());
    }
  } catch {
    /* defaults apply */
  }
  try {
    const res = await fetch(`deployment/${MODE}.json`, { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      if (json?.address && Array.isArray(json?.abi)) {
        deployment = json as Deployment;
      }
    }
  } catch {
    /* "not deployed" is surfaced by HealthService */
  }
}
