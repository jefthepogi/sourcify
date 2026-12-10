import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { isAddress } from 'ethers';
import { ChainService } from '../../core/chain.service';
import { HealthService } from '../../core/health.service';
import { IconComponent } from '../../core/icon.component';
import { LedgerService } from '../../core/ledger.service';
import { RegistryService } from '../../core/registry.service';
import { short } from '../../core/util';

/** Owner-only issuer management (the owner authorises secondary issuer wallets). */
@Component({
  selector: 'app-issuers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: './issuers.component.ts',
  styleUrl: './issuers.component.css',
})
export class IssuersComponent {
  protected readonly chain = inject(ChainService);
  private readonly registry = inject(RegistryService);
  private readonly ledger = inject(LedgerService);
  private readonly health = inject(HealthService);
  protected readonly short = short;
  protected readonly addr = signal('');
  protected readonly nm = signal('');
  protected readonly busy = signal(false);
  protected readonly msg = signal<string | null>(null);
  protected readonly valid = computed(() => isAddress(this.addr()) && this.nm().trim().length > 0);
  /** Current issuers = replay of authorise/de-authorise events. */
  protected readonly issuers = computed(() => {
    const m = new Map<string, string>();
    for (const a of [...this.ledger.audit()].reverse()) {
      if (a.kind === 'issuer-authorized') {
        m.set(a.subject, a.detail);
      } else if (a.kind === 'issuer-deauthorized') {
        m.delete(a.subject);
      }
    }
    return [...m].map(([address, name]) => ({ address, name }));
  });
  constructor() {
    effect(() => {
      if (this.health.chainUp()) {
        untracked(() => void this.ledger.refresh());
      }
    });
  }
  protected async add(): Promise<void> {
    await this.run(() => this.registry.authorizeIssuer(this.addr(), this.nm().trim()));
    this.addr.set('');
    this.nm.set('');
  }
  protected remove(a: string): Promise<void> {
    return this.run(() => this.registry.deauthorizeIssuer(a));
  }
  private async run(fn: () => Promise<{ wait: (n: number) => Promise<unknown> }>): Promise<void> {
    this.busy.set(true);
    this.msg.set(null);
    try {
      await (await fn()).wait(1);
      await this.ledger.refresh();
    } catch (e: any) {
      this.msg.set(e?.shortMessage ?? e?.message ?? 'Transaction failed');
    }
    this.busy.set(false);
  }
}
