import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { ChainService } from '../../core/chain.service';
import { HealthService } from '../../core/health.service';
import { IconComponent } from '../../core/icon.component';
import { ConfirmModalComponent } from './confirm-modal.component';
import { LedgerService } from '../../core/ledger.service';
import { LedgerEntry } from '../../core/models';
import { RegistryService } from '../../core/registry.service';
import { fmtDate, short } from '../../core/util';

type View = 'credentials' | 'recipients' | 'transactions' | 'audit';
const TITLES: Record<View, [string, string]> = {
  credentials: [
    'Credentials',
    'Every record anchored by connected issuer contracts, with live status.',
  ],
  recipients: [
    'Recipients',
    'Recipients derived from IPFS manifests. E-mail addresses are never stored here.',
  ],
  transactions: ['Transactions', 'Block and transaction references for each anchored record.'],
  audit: [
    'Audit log',
    'Chronological, tamper-evident trail of issuance, revocation and access changes.',
  ],
};

/** One read-only ledger page rendering four lenses on the same chain-derived data. */
@Component({
  selector: 'app-ledger',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, ConfirmModalComponent],
  templateUrl: './ledger.component.html',
  styleUrl: './ledger.component.css',
})
export class LedgerComponent {
  readonly view = input<string>('credentials');
  protected readonly ledger = inject(LedgerService);
  protected readonly registry = inject(RegistryService);
  protected readonly chain = inject(ChainService);
  private readonly health = inject(HealthService);
  protected readonly short = short;
  protected readonly fmtDate = fmtDate;
  protected readonly q = signal('');
  protected readonly revoking = signal<string | null>(null);
  protected readonly revokeTarget = signal<LedgerEntry | null>(null);
  protected readonly revokeReason = signal('');
  protected readonly revokeBusy = signal(false);
  protected readonly revokeError = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly v = computed<View>(() =>
    ['credentials', 'recipients', 'transactions', 'audit'].includes(this.view())
      ? (this.view() as View)
      : 'credentials',
  );
  protected readonly title = computed(() => TITLES[this.v()]);
  protected readonly rows = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.ledger
      .entries()
      .filter(
        (e) =>
          !q ||
          [
            e.docHash,
            e.manifest?.recipient.name,
            e.manifest?.credential.program,
            e.issuerLabel,
          ].some((x) => x?.toLowerCase().includes(q)),
      );
  });
  protected readonly recipients = computed(() => {
    const m = new Map<string, { name: string; did?: string; count: number; last: number }>();
    for (const e of this.rows()) {
      const n = e.manifest?.recipient.name ?? 'Unknown (metadata unavailable)';
      const cur = m.get(n) ?? { name: n, did: e.manifest?.recipient.did, count: 0, last: 0 };
      cur.count++;
      cur.last = Math.max(cur.last, e.issuedAt);
      m.set(n, cur);
    }
    return [...m.values()];
  });
  constructor() {
    effect(() => {
      if (this.health.chainUp()) {
        untracked(() => void this.ledger.refresh());
      }
    });
  }

  protected canRevoke(e: LedgerEntry): boolean {
    const a = this.chain.account()?.toLowerCase();
    return (
      e.status === 'valid' && !!a && (this.chain.role() === 'owner' || e.issuer.toLowerCase() === a)
    );
  }
  protected openRevoke(e: LedgerEntry): void {
    this.message.set(null);
    this.revokeError.set(null);
    this.revokeReason.set('');
    this.revokeTarget.set(e);
      }
      protected closeRevoke(): void {
        if (this.revokeBusy()) return;
        this.revokeTarget.set(null);
        this.revokeReason.set('');
        this.revokeError.set(null);
      }
      protected async confirmRevoke(): Promise<void> {
        const entry = this.revokeTarget();
        if (!entry || this.revokeBusy()) return;
        this.revokeBusy.set(true);
        this.revokeError.set(null);
        try {
          const tx = await this.registry.revoke(entry.docHash, this.revokeReason().trim());
          const receipt = await tx.wait(1);
          if (!receipt || receipt.status !== 1) {
            throw new Error('The revocation transaction did not confirm successfully.');
          }
          this.revokeTarget.set(null);
          this.revokeReason.set('');
      await this.ledger.refresh();
      
            if (this.ledger.error()) {
                this.message.set('Revocation was confirmed, but the ledger could not refresh. Use Refresh to reload the latest chain state.');
              }
            } catch (err) {
              this.revokeError.set(this.registry.explainError(err, 'credential revocation'));
            } finally {
              this.revokeBusy.set(false);
             }
  }
  protected kindLabel(k: string): string {
    return (
      {
        issued: 'Issued',
        revoked: 'Revoked',
        'issuer-authorized': 'Issuer authorized',
        'issuer-deauthorized': 'Issuer removed',
      } as Record<string, string>
    )[k];
  }
}
