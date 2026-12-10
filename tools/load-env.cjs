// Single source of truth for local-environment settings. Reads <repo>/.env (never overrides real env vars).
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const file = path.join(root, ".env");
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) {
      const raw = m[2];
      const quoted = /^(['"]).*\1$/.test(raw);
      process.env[m[1]] = quoted ? raw.slice(1, -1) : raw.replace(/\s+#.*$/, "");
    }
  }
}
const get = (k, d) => process.env[k] ?? d;
const port = (key, fallback) => {
  const raw = String(get(key, "")).trim();
  if (raw === "") {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(
      `${key} must be a port number between 1 and 65535, but is "${raw}". Check your .env file.`
    );
  }
  return value;
};

const ports = {
  development_rpc: port("SOURCIFY_DEVELOPMENT_RPC_PORT", "8545"),
  development_web: port("SOURCIFY_DEVELOPMENT_WEB_PORT", "4200"),
  persistent_rpc: port("SOURCIFY_PERSISTENT_RPC_PORT", "7545"),
  persistent_web: port("SOURCIFY_PERSISTENT_WEB_PORT", "4201"),
  ipfsApi: port("IPFS_API_PORT", "5001"),
  gateway: port("IPFS_GATEWAY_PORT", "8080"),
};

const rpcUrl = (mode) => {
  if (mode === "development") {
    return `http://127.0.0.1:${ports.development_rpc}`;
  }

  if (mode === "persistent") {
    return `http://127.0.0.1:${ports.persistent_rpc}`;
  }

  throw new Error(`Unknown Sourcify runtime mode: ${mode}`);
};

const webPort = (mode) => {
  if (mode === "development") {
    return `http://127.0.0.1:${ports.development_web}`;
  }

  if (mode === "persistent") {
    return `http://127.0.0.1:${ports.persistent_web}`;
  }

  throw new Error(`Unknown Sourcify runtime mode: ${mode}`);
};

module.exports = {
  root,
  chainId: port("SOURCIFY_CHAIN_ID", "1337"),
  ports,
  rpcUrl,
  webPort,
  institution: get("INSTITUTION_NAME", "La Salle University - Ozamiz"),
};