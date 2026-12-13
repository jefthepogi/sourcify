import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { isAddress, type ContractTransactionResponse } from 'ethers';
import { ChainService } from '../../core/chain.service';
import { HealthService } from '../../core/health.service';
import { IconComponent } from '../../core/icon.component';
import { LedgerService } from '../../core/ledger.service';
import { RegistryService } from '../../core/registry.service';
import { short } from '../../core/util';
import { ConfirmModalComponent } from './confirm-modal.component';

/** Owner-only issuer management (the owner authorises secondary issuer wallets). */
@Component({
  selector: 'app-issuers',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, ConfirmModalComponent],
  templateUrl: './issuers.component.html',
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
  protected readonly removeTarget = signal<{ address: string; name: string } | null>(null);
  protected readonly removeError = signal<string | null>(null);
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
    const added = await this.run(() =>
      this.registry.authorizeIssuer(this.addr(), this.nm().trim()),
    );
    if (added!) {
      this.addr.set('');
      this.nm.set('');
    }
  }
  protected askRemove(issuer: { address: string; name: string }): void {
    this.removeError.set(null);
    this.removeTarget.set(issuer);
  }
  protected closeRemove(): void {
    if (this.busy()) return;
    this.removeTarget.set(null);
    this.removeError.set(null);
  }
  protected async remove(): Promise<void> {
    const target = this.removeTarget();
    if (!target || this.busy()) return;
    this.busy.set(true);
    this.removeError.set(null);
    try {
      const tx = await this.registry.deauthorizeIssuer(target.address);
      const receipt = await tx.wait(1);
      if (!receipt || receipt.status !== 1)
        throw new Error('Issuer removal did not confirm successfully.');
      this.removeTarget.set(null);
      await this.ledger.refresh();
      if (this.ledger.error())
        this.msg.set(
          'Issuer removal was confirmed, but the issuer list could not refresh. Use Refresh or reload the page.',
        );
    } catch (e) {
      this.removeError.set(this.registry.explainError(e, 'issuer removal'));
    } finally {
      this.busy.set(false);
    }
  }
  private async run(fn: () => Promise<ContractTransactionResponse>): Promise<boolean> {
    this.busy.set(true);
    this.msg.set(null);
    try {
      const tx = await fn();
      const receipt = await tx.wait(1);
      if (!receipt || receipt.status !== 1)
        throw new Error('The issuer update did not confirm successfully.');
      await this.ledger.refresh();
      if (this.ledger.error())
        this.msg.set(
          'The change was confirmed, but the issuer list could not refresh. Reload the page to see the latest state.',
        );
      return true;
    } catch (e) {
      this.msg.set(this.registry.explainError(e, 'issuer access update'));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
