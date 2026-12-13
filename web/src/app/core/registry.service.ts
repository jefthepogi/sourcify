import { Injectable, inject } from '@angular/core';
import { Contract, ContractTransactionResponse, EventLog, Log } from 'ethers';
import { ChainService } from './chain.service';
import { AuditEvent, STATUS_BY_INDEX, VerifyResult } from './models';
import { deployment } from './runtime';

/** Index of Status.NotFound in the contract's Status enum. */
const NOT_FOUND = 0;

@Injectable({ providedIn: 'root' })
export class RegistryService {
  private readonly chain = inject(ChainService);
  private readonly blockTimes = new Map<number, number>();

  get deployed(): boolean {
    return !!deployment;
  }
  get address(): string {
    return deployment?.address ?? '';
  }

  private read(): Contract {
    if (!deployment) {
      throw new Error('Registry contract is not deployed. Run `npm run deploy`.');
    }
    return new Contract(deployment.address, deployment.abi as never, this.chain.provider);
  }
  private write(): Contract {
    const signer = this.chain.signer();
    if (!signer) {
      throw new Error('No wallet connected.');
    }
    return this.read().connect(signer) as Contract;
  }

  /**
   * The contract stores only { issuer, expiresAt, revoked } to keep issuance cheap. The metadata CID
   * and the issue/revoke times are rebuilt here from the CertificateIssued / CertificateRevoked events
   * (their block timestamps are the issue and revoke times). Pass `issuedLog` when the caller already
   * holds it, e.g. the ledger, to avoid one extra log query per row.
   */
  async verify(docHash: string, issuedLog?: EventLog): Promise<VerifyResult> {
    const contract = this.read();
    const [status, cert, label] = await contract['verify'](docHash);
    const statusIndex = Number(status);

    let metadataCID = '';
    let issuedAt = 0;
    let revokedAt = 0;

    if (statusIndex !== NOT_FOUND) {
      const issued = issuedLog ?? (await this.firstLog(contract, 'CertificateIssued', docHash));
      if (issued) {
        metadataCID = issued.args['metadataCID'];
        issuedAt = await this.blockTime(issued.blockNumber);
      }
      if (cert.revoked) {
        const revoked = await this.firstLog(contract, 'CertificateRevoked', docHash);
        if (revoked) {
          revokedAt = await this.blockTime(revoked.blockNumber);
        }
      }
    }

    return {
      status: STATUS_BY_INDEX[statusIndex],
      docHash,
      issuer: cert.issuer,
      issuerLabel: label,
      issuedAt,
      expiresAt: Number(cert.expiresAt),
      revokedAt,
      metadataCID,
    };
  }

  private async firstLog(
    contract: Contract,
    eventName: string,
    docHash: string,
  ): Promise<EventLog | null> {
    const logs = await contract.queryFilter(
      contract.filters[eventName](docHash),
      deployment?.deployedAtBlock ?? 0,
    );
    return (logs[0] as EventLog | undefined) ?? null;
  }

  estimateIssue(docHash: string, cid: string, expiresAt: number): Promise<bigint> {
    return this.write()['issueCertificate'].estimateGas(docHash, cid, expiresAt);
  }
  issue(docHash: string, cid: string, expiresAt: number): Promise<ContractTransactionResponse> {
    return this.write()['issueCertificate'](docHash, cid, expiresAt);
  }
  async revoke(docHash: string, reason: string): Promise<ContractTransactionResponse> {
    const contract = this.write();
    // Simulate first so permission, unknown-record, and already-revoked errors appear
    // before the wallet opens. The mined transaction is still checked by the caller.
    await contract['revokeCertificate'].staticCall(docHash, reason);
    return contract['revokeCertificate'](docHash, reason);
  }
  /** Convert wallet, RPC, and registry custom errors into messages suitable for the UI. */
  explainError(error: unknown, action = 'transaction'): string {
    const err = (error ?? {}) as {
      code?: string | number;
      shortMessage?: string;
      message?: string;
      reason?: string;
    };
    const code = String(err.code ?? '');
    const nestedCode = (error as any)?.info?.error?.code;

    if (code === 'ACTION_REJECTED' || code === '4001' || nestedCode === 4001) {
      return 'The wallet request was rejected. No transaction was submitted.';
    }
    if (code === 'INSUFFICIENT_FUNDS') {
      return 'The connected wallet does not have enough native currency to pay the transaction fee.';
    }

    const revertData = this.extractRevertData(error);
    if (revertData) {
      try {
        const parsed = this.read().interface.parseError(revertData);
        if (parsed) {
          const messages: Record<string, string> = {
            NotIssuer:
              'This wallet is not authorized to issue credentials. Connect an authorized issuer wallet.',
            InvalidDocHash:
              'The document hash is invalid. Re-select the final certificate file and try again.',
            InvalidCID: 'The metadata CID is invalid. Check IPFS pinning and retry.',
            InvalidExpiry: 'The expiration date must be later than the current blockchain time.',
            AlreadyRegistered:
              'A credential with this document hash is already registered. A different document hash is required.',
            UnknownCertificate:
              'This credential was not found in the registry. Refresh the ledger and try again.',
            AlreadyRevoked: 'This credential has already been revoked.',
            NotAllowedToRevoke:
              'Only the original issuer or the contract owner can revoke this credential.',
            InvalidRevocationReason:
              'The revocation reason is too long. Keep it to 280 UTF-8 bytes or fewer.',
            InvalidName: 'The issuer address or institution name is invalid.',
            AccessControlUnauthorizedAccount:
              'This wallet does not have permission for this action. Connect the contract owner account.',
          };
          if (messages[parsed.name]) return messages[parsed.name];
        }
      } catch {
        // The error may come from a different contract or an older deployment ABI.
      }
    }

    const raw = err.shortMessage ?? err.reason ?? err.message ?? '';
    const lower = raw.toLowerCase();
    if (
      ['NETWORK_ERROR', 'SERVER_ERROR', 'TIMEOUT'].includes(code) ||
      /failed to fetch|network error|econnrefused|could not detect network|connection refused/.test(
        lower,
      )
    ) {
      return 'The blockchain RPC is unreachable. Check that the selected local chain is running and that the wallet is connected to the configured network.';
    }
    if (/nonce too low|nonce has already been used/.test(lower)) {
      return 'The wallet transaction nonce is out of date. Refresh the wallet connection and retry.';
    }
    if (/insufficient funds/.test(lower)) {
      return 'The connected wallet does not have enough native currency to pay the transaction fee.';
    }
    if (raw && !/execution reverted|missing revert data|call exception/i.test(raw)) {
      return raw;
    }
    return `Could not complete the ${action}. Check the connected wallet, permissions, and network, then retry.`;
  }
  private extractRevertData(value: unknown, depth = 0): string | null {
    if (depth > 4 || value == null) return null;
    if (typeof value === 'string') {
      if (/^0x[0-9a-f]{8,}$/i.test(value)) return value;
      if (value.startsWith('{')) {
        try {
          return this.extractRevertData(JSON.parse(value), depth + 1);
        } catch {
          return null;
        }
      }
      return null;
    }
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      for (const key of ['data', 'error', 'info', 'cause']) {
        const found = this.extractRevertData(record[key], depth + 1);
        if (found) return found;
      }
    }
    return null;
  }
  authorizeIssuer(address: string, name: string): Promise<ContractTransactionResponse> {
    return this.write()['authorizeIssuer'](address, name);
  }
  deauthorizeIssuer(address: string): Promise<ContractTransactionResponse> {
    return this.write()['deauthorizeIssuer'](address);
  }

  /** Where and when a record was anchored (used for the "chain proof" line). */
  async issuedAt(docHash: string): Promise<{ blockNumber: number; txHash: string } | null> {
    const c = this.read();
    const logs = await c.queryFilter(
      c.filters['CertificateIssued'](docHash),
      deployment!.deployedAtBlock,
    );
    const l = logs[0];
    return l ? { blockNumber: l.blockNumber, txHash: l.transactionHash } : null;
  }

  async issuedLogs(): Promise<EventLog[]> {
    const c = this.read();
    return (await c.queryFilter(
      c.filters['CertificateIssued'](),
      deployment!.deployedAtBlock,
    )) as EventLog[];
  }

  async auditTrail(): Promise<AuditEvent[]> {
    const c = this.read();
    const logs = (await c.queryFilter('*' as never, deployment!.deployedAtBlock)).filter(
      (l): l is EventLog => 'eventName' in l,
    );
    const out: AuditEvent[] = [];
    for (const l of logs) {
      const base = {
        blockNumber: l.blockNumber,
        txHash: l.transactionHash,
        logIndex: l.index,
        timestamp: await this.blockTime(l.blockNumber),
      };
      switch (l.eventName) {
        case 'CertificateIssued':
          out.push({
            ...base,
            kind: 'issued',
            actor: l.args['issuer'],
            subject: l.args['docHash'],
            detail: l.args['metadataCID'],
          });
          break;
        case 'CertificateRevoked':
          out.push({
            ...base,
            kind: 'revoked',
            actor: l.args['revokedBy'],
            subject: l.args['docHash'],
            detail: l.args['reason'],
          });
          break;
        case 'IssuerAuthorized':
          out.push({
            ...base,
            kind: 'issuer-authorized',
            actor: '',
            subject: l.args['issuer'],
            detail: l.args['name'],
          });
          break;
        case 'IssuerDeauthorized':
          out.push({
            ...base,
            kind: 'issuer-deauthorized',
            actor: '',
            subject: l.args['issuer'],
            detail: '',
          });
          break;
      }
    }
    return out.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
  }

  async blockTime(blockNumber: number): Promise<number> {
    const hit = this.blockTimes.get(blockNumber);
    if (hit) {
      return hit;
    }
    const ts = (await this.chain.provider.getBlock(blockNumber))?.timestamp ?? 0;
    this.blockTimes.set(blockNumber, ts);
    return ts;
  }

  isLog(l: Log | EventLog): l is EventLog {
    return 'eventName' in l;
  }
}
