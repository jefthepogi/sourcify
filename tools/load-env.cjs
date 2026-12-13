// Single source of truth for local-environment settings.
//
// Every default value is declared ONCE, in DEFAULTS below. Each can be overridden from <repo>/.env or
// from the real environment (real environment variables always win). `.env.example` lists every name.
//
// Other tools must import values from here instead of repeating literals such as "127.0.0.1",
// a port, an institution or chain name, or a timeout.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

// ───────────────────────────── .env loading ─────────────────────────────
const file = path.join(root, ".env");
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) {
      const raw = m[2];
      const quoted = /^(['"]).*\1$/.test(raw);
      // Unquoted values may carry a trailing "# comment"; quoted values are kept as written.
      process.env[m[1]] = quoted ? raw.slice(1, -1) : raw.replace(/\s+#.*$/, "");
    }
  }
}

// ───────────────────────────── Defaults (declared once) ─────────────────────────────
const MODES = Object.freeze(["development", "persistent"]);

const DEFAULTS = Object.freeze({
  host: "127.0.0.1", // where local services listen and the app connects
  institutionName: "La Salle University - Ozamiz", // first issuer, registered at deploy time
  chainId: 1337,
  chainNames: Object.freeze({
    development: "Local Hardhat",
    persistent: "Local Persistent Geth",
  }),
  ports: Object.freeze({
    development_rpc: 8545,
    development_web: 4200,
    persistent_rpc: 7545,
    persistent_web: 4201,
    ipfsApi: 5001,
    gateway: 8080,
  }),
  serviceTimeoutMs: 3500, // health-check timeout used by the web app
  healthIntervalMs: 10000, // how often the web app re-checks services
  ipfsTimeoutMs: 10000, // upload timeout used by scripts/seed.js
});

// Must equal MAX_NAME_LENGTH in contracts/SourcifyRegistry.sol (the contract test suite asserts this).
const INSTITUTION_NAME_MAX_BYTES = 96;

// ───────────────────────────── Readers ─────────────────────────────
const get = (key, fallback) => process.env[key] ?? fallback;

// Trimmed text; empty or missing -> fallback.
const text = (key, fallback) => {
  const raw = String(get(key, "")).trim();
  return raw === "" ? fallback : raw;
};

// Whole number in [min, max]; empty or missing -> fallback. Always returns a number, never a string.
const integer = (key, fallback, { min, max, label }) => {
  const raw = String(get(key, "")).trim();
  if (raw === "") {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be ${label}, but is "${raw}". Check your .env file.`);
  }
  return value;
};

const port = (key, fallback) =>
  integer(key, fallback, { min: 1, max: 65535, label: "a port number between 1 and 65535" });

const milliseconds = (key, fallback) =>
  integer(key, fallback, { min: 1, max: 600000, label: "a duration in milliseconds (1 to 600000)" });

// ───────────────────────────── Values ─────────────────────────────
const host = text("SOURCIFY_HOST", DEFAULTS.host);
if (!/^[A-Za-z0-9.-]+$/.test(host)) {
  throw new Error(
    `SOURCIFY_HOST must be a bare host name or IPv4 address (no "http://", no port), but is "${host}". ` +
      "Check your .env file."
  );
}

// Chain IDs are not ports: real networks use values far above 65535.
const chainId = integer("SOURCIFY_CHAIN_ID", DEFAULTS.chainId, {
  min: 1,
  max: Number.MAX_SAFE_INTEGER,
  label: "a positive whole number",
});

const institution = text("INSTITUTION_NAME", DEFAULTS.institutionName);
if (Buffer.byteLength(institution, "utf8") > INSTITUTION_NAME_MAX_BYTES) {
  throw new Error(
    `INSTITUTION_NAME must be at most ${INSTITUTION_NAME_MAX_BYTES} bytes ` +
      `(the on-chain limit), but is ${Buffer.byteLength(institution, "utf8")}. Check your .env file.`
  );
}

const ports = {
  development_rpc: port("SOURCIFY_DEVELOPMENT_RPC_PORT", DEFAULTS.ports.development_rpc),
  development_web: port("SOURCIFY_DEVELOPMENT_WEB_PORT", DEFAULTS.ports.development_web),
  persistent_rpc: port("SOURCIFY_PERSISTENT_RPC_PORT", DEFAULTS.ports.persistent_rpc),
  persistent_web: port("SOURCIFY_PERSISTENT_WEB_PORT", DEFAULTS.ports.persistent_web),
  ipfsApi: port("IPFS_API_PORT", DEFAULTS.ports.ipfsApi),
  gateway: port("IPFS_GATEWAY_PORT", DEFAULTS.ports.gateway),
};

const serviceTimeoutMs = milliseconds("SOURCIFY_SERVICE_TIMEOUT_MS", DEFAULTS.serviceTimeoutMs);
const healthIntervalMs = milliseconds("SOURCIFY_HEALTH_INTERVAL_MS", DEFAULTS.healthIntervalMs);
const ipfsTimeoutMs = milliseconds("SOURCIFY_IPFS_TIMEOUT_MS", DEFAULTS.ipfsTimeoutMs);

// ───────────────────────────── Derived values ─────────────────────────────
const origin = (portNumber) => `http://${host}:${portNumber}`;

const assertMode = (mode) => {
  if (!MODES.includes(mode)) {
    throw new Error(`Unknown Sourcify runtime mode: ${mode}`);
  }
  return mode;
};

const rpcUrl = (mode) => origin(ports[`${assertMode(mode)}_rpc`]);
const webPort = (mode) => ports[`${assertMode(mode)}_web`];
const webUrl = (mode) => origin(webPort(mode));

// Display name of each local chain, e.g. SOURCIFY_PERSISTENT_CHAIN_NAME.
const chainName = (mode) =>
  text(`SOURCIFY_${assertMode(mode).toUpperCase()}_CHAIN_NAME`, DEFAULTS.chainNames[mode]);

// Local IPFS endpoints. Scripts that accept IPFS_API / IPFS_GATEWAY overrides apply them on top of these.
const ipfsApiUrl = origin(ports.ipfsApi);
const ipfsGatewayUrl = `${origin(ports.gateway)}/ipfs`;

module.exports = {
  root,
  MODES,
  host,
  chainId,
  institution,
  institutionNameMaxBytes: INSTITUTION_NAME_MAX_BYTES,
  ports,
  serviceTimeoutMs,
  healthIntervalMs,
  ipfsTimeoutMs,
  ipfsApiUrl,
  ipfsGatewayUrl,
  rpcUrl,
  webPort,
  webUrl,
  chainName,
};
