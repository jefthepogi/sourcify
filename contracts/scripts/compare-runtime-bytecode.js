#!/usr/bin/env node
/**
 * Compare SourcifyRegistry runtime bytecode on Hardhat and persistent Geth,
 * and compare each deployment with the current Hardhat build output.
 *
 * Run from the contracts directory, with both RPC nodes running:
 *   npx hardhat compile
 *   node scripts/compare-runtime-bytecode.js
 */

const fs = require('node:fs');
const path = require('node:path');
const hre = require('hardhat');
const { JsonRpcProvider, keccak256 } = require('ethers');
const env = require('../../tools/load-env.cjs');

const ROOT = path.resolve(__dirname, '../..');
const DEPLOYMENT_DIR = path.join(ROOT, 'web/public/deployment');

function collectRanges(value, output = []) {
  if (!value || typeof value !== 'object') return output;

  if (
    Array.isArray(value) &&
    value.every((item) =>
      item && Number.isInteger(item.start) && Number.isInteger(item.length)
    )
  ) {
    output.push(...value);
    return output;
  }

  for (const nested of Object.values(value)) {
    collectRanges(nested, output);
  }
  return output;
}

function normalizeBytecode(bytecode, immutableReferences, linkReferences) {
  if (typeof bytecode !== 'string' || !bytecode.startsWith('0x') || bytecode === '0x') {
    throw new Error('Missing or invalid runtime bytecode.');
  }

  const chars = bytecode.slice(2).toLowerCase().split('');
  if (chars.join('').includes('__')) {
    throw new Error('Unresolved library placeholders found in runtime bytecode.');
  }

  // Constructor-set immutable values differ by deployment. Library link locations
  // are also normalized so only executable-code differences are compared.
  for (const refs of [immutableReferences, linkReferences]) {
    for (const { start, length } of collectRanges(refs)) {
      for (let i = start * 2; i < (start + length) * 2; i += 1) {
        if (i < chars.length) chars[i] = '0';
      }
    }
  }

  return `0x${chars.join('')}`;
}

function readDeployment(filename) {
  const fullPath = path.join(DEPLOYMENT_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    console.error(`[missing] ${fullPath}`);
    return null;
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

async function inspectDeployment(mode, compiledRuntime) {
  const filename = mode === 'development' ? 'development.json' : 'persistent.json';
  const deployment = readDeployment(filename);
  if (!deployment) return null;

  const rpcUrl = env.rpcUrl(mode);
  const provider = new JsonRpcProvider(rpcUrl);

  try {
    const network = await provider.getNetwork();
    const chainId = Number(network.chainId);
    const deployedCode = await provider.getCode(deployment.address);

    console.log(`\n=== ${mode.toUpperCase()} ===`);
    console.log(`RPC: ${rpcUrl}`);
    console.log(`Chain ID: ${chainId} (record: ${deployment.chainId})`);
    console.log(`Contract address: ${deployment.address}`);

    if (chainId !== Number(deployment.chainId)) {
      console.warn('[warning] RPC chain ID differs from the deployment record.');
    }
    if (!deployedCode || deployedCode === '0x') {
      console.error('[error] No contract runtime bytecode at this address.');
      return null;
    }

    const normalizedDeployed = normalizeBytecode(
      deployedCode,
      compiledRuntime.immutableReferences,
      compiledRuntime.linkReferences,
    );
    const normalizedCompiled = normalizeBytecode(
      `0x${compiledRuntime.object}`,
      compiledRuntime.immutableReferences,
      compiledRuntime.linkReferences,
    );

    const deployedHash = keccak256(normalizedDeployed);
    const compiledHash = keccak256(normalizedCompiled);
    const matchesCurrentBuild = deployedHash === compiledHash;

    console.log(`Runtime code size: ${(deployedCode.length - 2) / 2} bytes`);
    console.log(`Deployed normalized hash: ${deployedHash}`);
    console.log(`Compiled normalized hash: ${compiledHash}`);
    console.log(`Matches current build: ${matchesCurrentBuild ? 'YES' : 'NO'}`);

    return { mode, deployedHash, matchesCurrentBuild };
  } finally {
    await provider.destroy();
  }
}

async function main() {
  const artifact = await hre.artifacts.readArtifact('SourcifyRegistry');
  const fullyQualifiedName = `${artifact.sourceName}:${artifact.contractName}`;
  const buildInfo = await hre.artifacts.getBuildInfo(fullyQualifiedName);

  if (!buildInfo) {
    throw new Error(
      `Could not find Hardhat build information for ${fullyQualifiedName}. Run npx hardhat compile first.`,
    );
  }

  const compiledRuntime =
    buildInfo.output.contracts[artifact.sourceName][artifact.contractName].evm.deployedBytecode;

  const development = await inspectDeployment('development', compiledRuntime);
  const persistent = await inspectDeployment('persistent', compiledRuntime);

  console.log('\n=== FINAL COMPARISON ===');
  if (!development || !persistent) {
    console.error('Could not compare both environments. Check both RPC nodes and deployment JSON files.');
    process.exitCode = 2;
    return;
  }

  const environmentsMatch = development.deployedHash === persistent.deployedHash;
  console.log(`Hardhat and Geth runtime bytecode match: ${environmentsMatch ? 'YES' : 'NO'}`);

  if (!environmentsMatch) {
    console.error('The two deployed registries have different runtime code.');
    process.exitCode = 1;
  } else if (!development.matchesCurrentBuild || !persistent.matchesCurrentBuild) {
    console.error('Both chains match each other but not the current build; both may be running an older contract.');
    process.exitCode = 1;
  } else {
    console.log('Both deployments match the currently compiled SourcifyRegistry.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
