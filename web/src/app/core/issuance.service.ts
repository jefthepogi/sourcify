import { Injectable, computed, inject, signal } from '@angular/core';
import { ChainService } from './chain.service';
import { IpfsService } from './ipfs.service';
import { CredentialManifest } from './models';
import { QrService } from './qr.service';
import { RegistryService } from './registry.service';
import { fmtTime, formatBytes, short } from './util';

export type StepState = 'queued' | 'active' | 'done' | 'failed';
export interface IssuanceStep {
  id: 'pin' | 'sign' | 'mint' | 'confirm';
  label: string;
  detail: string;
  state: StepState;
  evidence?: string;
}
export interface PreparedIssuance {
  file: File;
  docHash: string;
  manifest: CredentialManifest;
  expiresAt: number;
  documentCID: string;
  metadataCID: string;
  previewGasEstimate: bigint | null;
}
export interface IssuanceResult {
  docHash: string;
  txHash: string;
  blockNumber: number;
  qrDataUrl: string;
  verifyUrl: string;
}

const FRESH: IssuanceStep[] = [
  {
    id: 'pin',
    label: 'Pinning to IPFS',
    detail: 'Pins the certificate file and its metadata manifest.',
    state: 'queued',
  },
  {
    id: 'sign',
    label: 'Awaiting wallet signature',
    detail: 'Your wallet will ask you to sign the registry transaction.',
    state: 'queued',
  },
  {
    id: 'mint',
    label: 'Minting to blockchain',
    detail: 'Transaction broadcast; waiting for one block confirmation.',
    state: 'queued',
  },
  {
    id: 'confirm',
    label: 'Transaction confirmed',
    detail: 'Final receipt and verification QR code will appear here.',
    state: 'queued',
  },
];

type Tx = Awaited<ReturnType<RegistryService['issue']>>;
interface WalletError {
  code?: string | number;
  shortMessage?: string;
  message?: string;
  info?: { error?: { code?: number } };
}
function userMessage(e: unknown): string {
  const err = (e ?? {}) as WalletError;
  const rejected = err.code === 'ACTION_REJECTED' || err.info?.error?.code === 4001;
  if (rejected) {
    return 'Signature rejected. Nothing was submitted to the chain.';
  }
  return err.shortMessage ?? err.message ?? 'Unexpected error';
}

/**
 * Pin-then-sign pipeline. The approved design signs before pinning, but the transaction carries the metadata CID,
 * so the pin must come first (see docs/ARCHITECTURE_LOG.md, A-06).
 */
@Injectable({ providedIn: 'root' })
export class IssuanceService {
  private currentStep: IssuanceStep['id'] = 'pin';

  private readonly ipfs = inject(IpfsService);
  private readonly registry = inject(RegistryService);
  private readonly chain = inject(ChainService);
  private readonly qr = inject(QrService);

  readonly steps = signal<IssuanceStep[]>(FRESH.map((s) => ({ ...s })));
  readonly running = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<IssuanceResult | null>(null);
  readonly elapsedMs = signal(0);
  readonly log = signal<string[]>([]);
  readonly elapsed = computed(() => {
    const s = this.elapsedMs() / 1000;
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  });

  reset(): void {
    this.steps.set(FRESH.map((s) => ({ ...s })));
    this.error.set(null);
    this.result.set(null);
    this.log.set([]);
    this.elapsedMs.set(0);
  }

  private setStep(id: IssuanceStep['id'], patch: Partial<IssuanceStep>): void {
    this.steps.update((s) => s.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }
  private note(message: string): void {
    this.log.update((l) => [...l, `${fmtTime(new Date())}  ${message}`]);
  }
  private enter(id: IssuanceStep['id'], detail: string): void {
    this.currentStep = id;
    this.setStep(id, { state: 'active', detail });
  }

  async run(p: PreparedIssuance): Promise<void> {
    this.reset();
    this.currentStep = 'pin';
    this.running.set(true);
    const t0 = performance.now();
    const timer = setInterval(() => this.elapsedMs.set(performance.now() - t0), 100);
    try {
      await this.pinStep(p);
      const { tx,  estimatedGas } = await this.signStep(p);
      const receipt = await this.mintStep(tx, estimatedGas);
      await this.confirmStep(p, tx.hash, receipt.blockNumber);
    } catch (e) {
      this.fail(e);
    } finally {
      clearInterval(timer);
      this.running.set(false);
    }
  }

  private fail(e: unknown): void {
    const msg = userMessage(e);
    this.setStep(this.currentStep, { state: 'failed', detail: msg });
    this.error.set(msg);
    this.note(`ERROR ${msg}`);
  }

  private async pinStep(p: PreparedIssuance): Promise<void> {
    const current_step = 'pin';
    this.enter(current_step, 'Pinning the certificate file and metadata manifest…');
    const doc = await this.ipfs.add(p.file, p.file.name);
    const meta = await this.ipfs.add(JSON.stringify(p.manifest), 'metadata.json');
    if (doc.cid !== p.documentCID || meta.cid !== p.metadataCID) {
      throw new Error(
        'Pinned CIDs differ from the reviewed values. Return to edit and review again.',
      );
    }
    this.note(`pinned document ${doc.cid}`);
    this.note(`pinned manifest ${meta.cid}`);
    this.setStep(current_step, {
      state: 'done',
      detail: 'Certificate file and metadata pinned to the local IPFS node.',
      evidence: `CID: ${short(meta.cid, 12, 4)} · ${formatBytes(doc.size)} document`,
    });
  }

  private async signStep(p: PreparedIssuance): Promise<{tx: Tx; estimatedGas: bigint }> {
    const current_step = 'sign';
    const prompt =
      this.chain.mode() === 'injected'
        ? 'Confirm the transaction in MetaMask.'
        : 'Signing with the local development account…';
    this.enter(current_step, prompt + ' Estimating gas and preparing transaction...');

    // Record the estimate originally shown in the review screen.
    this.note(
      `GAS_PREVIEW: ${p.previewGasEstimate?.toString() ?? 'unavailable'}`
    );
    const estimatedGas = await this.registry.estimateIssue(
      p.docHash, 
      p.metadataCID, 
      p.expiresAt
    );
    this.note(`GAS_ESTIMATE: ${estimatedGas.toString()}`);
    
    const tx = await this.registry.issue(
      p.docHash, 
      p.metadataCID, 
      p.expiresAt
    );
    this.note(`signed by ${this.chain.account()} → TX_SUBMITTED: ${tx.hash} | gasLimit=${estimatedGas.toString()}`);

    this.setStep(current_step, {
      state: 'done',
      detail: `Signature accepted by ${short(this.chain.account(), 6, 4)} at ${fmtTime(new Date())}.`,
      evidence: `tx: ${short(tx.hash, 10, 4)}`,
    });
    return { tx, estimatedGas };
  }

  private async mintStep(tx: Tx, estimatedGas: bigint) {
    this.enter('mint', 'Transaction broadcast. Waiting for one block confirmation.');
    this.setStep('mint', { evidence: `tx: ${short(tx.hash, 10, 4)} · pending` });

    const receipt = await tx.wait(1);

    if (!receipt || receipt.status !== 1) {
      throw new Error('The transaction was mined but reverted.');
    }

    const actualGas = receipt.gasUsed; // the primary measurement of actual gas consumption.
    const difference = actualGas - estimatedGas;
    const absoluteDifference = difference < 0n ? -difference : difference;

    // Calculate percentage difference without converting gas values into JavaScript numbers.
    const percentage = estimatedGas > 0n
      ? absoluteDifference * 10000n / estimatedGas
      : 0n;
    const percentageText = `${percentage / 100n}.${(percentage % 100n)
      .toString()
      .padStart(2, '0')}%`;
    const comparison = 
      difference === 0n
      ? 'MATCH'
      : difference > 0n
        ? 'ACTUAL ABOVE ESTIMATE'
        : 'ACTUAL BELOW ESTIMATE';

    this.note(`GAS_ACTUAL: ${actualGas.toString()}`);
    this.note(
      `GAS_COMPARISON: ${comparison} | ` +
      `Difference: ${absoluteDifference.toString()} | ` +
      `${percentageText}`
    );

    this.note(`BLOCK: ${receipt.blockNumber}`);
    this.setStep('mint', {
      state: 'done',
      detail: 'Block confirmation received.',
      evidence: `block ${receipt.blockNumber} · ${receipt.gasUsed} gas`,
    });
    return receipt;
  }

  private async confirmStep(
    p: PreparedIssuance,
    txHash: string,
    blockNumber: number,
  ): Promise<void> {
    this.currentStep = 'confirm'; // no 'active' state here, same as the original
    const verifyUrl = this.qr.verifyUrl(p.docHash);
    const qrDataUrl = await this.qr.toDataUrl(verifyUrl, 360);
    this.setStep('confirm', {
      state: 'done',
      detail: 'Credential anchored. Share the QR code or link with the recipient.',
      evidence: `docHash: ${short(p.docHash, 10, 6)}`,
    });
    this.result.set({ docHash: p.docHash, txHash, blockNumber, qrDataUrl, verifyUrl });
  }
}
