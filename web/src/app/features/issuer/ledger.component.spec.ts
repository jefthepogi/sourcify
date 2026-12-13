import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ChainService } from '../../core/chain.service';
import { HealthService } from '../../core/health.service';
import { LedgerService } from '../../core/ledger.service';
import { LedgerEntry } from '../../core/models';
import { RegistryService } from '../../core/registry.service';
import { LedgerComponent } from './ledger.component';

const ACCOUNT = '0x' + '1'.repeat(40);
const OTHER_ACCOUNT = '0x' + '2'.repeat(40);
const DOC_HASH = '0x' + 'ab'.repeat(32);
const RECIPIENT = 'Test Recipient';

function ledgerEntry(issuer = ACCOUNT): LedgerEntry {
  return {
    status: 'valid',
    docHash: DOC_HASH,
    issuer,
    issuerLabel: 'Test Issuer',
    issuedAt: 1_700_000_000,
    expiresAt: 0,
    revokedAt: 0,
    metadataCID: 'bafytest',
    blockNumber: 1,
    txHash: '0x' + 'cd'.repeat(32),
    manifest: {
      recipient: { name: RECIPIENT },
      credential: { program: 'BSc Testing' },
    } as unknown as LedgerEntry['manifest'],
  };
}

function setup(options: { role?: string; issuer?: string; revokeFails?: boolean } = {}) {
  const wait = vi.fn().mockResolvedValue({ status: 1 });
  const revoke = options.revokeFails
    ? vi.fn().mockRejectedValue(new Error('rpc down'))
    : vi.fn().mockResolvedValue({ wait });
  const refresh = vi.fn().mockResolvedValue(undefined);

  TestBed.configureTestingModule({
    providers: [
      {
        provide: LedgerService,
        useValue: {
          entries: signal([ledgerEntry(options.issuer)]),
          audit: signal([]),
          loading: signal(false),
          error: signal<string | null>(null),
          refresh,
        },
      },
      {
        provide: RegistryService,
        useValue: { revoke, explainError: vi.fn(() => 'Revocation could not be completed.') },
      },
      {
        provide: ChainService,
        useValue: { account: signal(ACCOUNT), role: signal(options.role ?? 'issuer') },
      },
      { provide: HealthService, useValue: { chainUp: signal(true) } },
    ],
  });

  const fixture = TestBed.createComponent(LedgerComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const modal = () => el.querySelector('app-confirm-modal');
  const rowRevokeButton = () =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('td.acts button')).find((b) =>
      b.textContent?.includes('Revoke'),
    );

  return { fixture, el, revoke, refresh, settle, modal, rowRevokeButton };
}

describe('LedgerComponent revocation', () => {
  it('shows a Revoke button for a credential the connected issuer can revoke', () => {
    const { rowRevokeButton } = setup();
    expect(rowRevokeButton()).toBeTruthy();
  });

  it('hides Revoke for another issuer’s credential unless the user is the owner', () => {
    expect(setup({ issuer: OTHER_ACCOUNT }).rowRevokeButton()).toBeUndefined();
    TestBed.resetTestingModule();
    expect(setup({ issuer: OTHER_ACCOUNT, role: 'owner' }).rowRevokeButton()).toBeTruthy();
  });

  it('opens the confirmation modal when Revoke is clicked', async () => {
    const { rowRevokeButton, settle, modal } = setup();
    expect(modal()).toBeNull();

    rowRevokeButton()!.click();
    await settle();

    const dialog = modal();
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('Revoke this credential?');
    expect(dialog!.textContent).toContain('Revocation is permanent');
    expect(dialog!.textContent).toContain(RECIPIENT);
    expect(dialog!.textContent).toContain('BSc Testing');
  });

  it('revokes with the typed reason, refreshes the ledger and closes the modal', async () => {
    const { el, rowRevokeButton, settle, modal, revoke, refresh } = setup();
    rowRevokeButton()!.click();
    await settle();

    const reason = el.querySelector<HTMLTextAreaElement>('app-confirm-modal textarea')!;
    reason.value = 'Issued in error';
    reason.dispatchEvent(new Event('input'));
    await settle();

    el.querySelector<HTMLButtonElement>('app-confirm-modal button.danger')!.click();
    await settle();

    expect(revoke).toHaveBeenCalledWith(DOC_HASH, 'Issued in error');
    expect(refresh).toHaveBeenCalled();
    expect(modal()).toBeNull();
  });

  it('closes without revoking when Cancel is clicked', async () => {
    const { el, rowRevokeButton, settle, modal, revoke } = setup();
    rowRevokeButton()!.click();
    await settle();

    const cancel = Array.from(
      el.querySelectorAll<HTMLButtonElement>('app-confirm-modal .footer button'),
    ).find((b) => b.textContent?.includes('Cancel'))!;
    cancel.click();
    await settle();

    expect(revoke).not.toHaveBeenCalled();
    expect(modal()).toBeNull();
  });

  it('keeps the modal open and shows the error when the revocation fails', async () => {
    const { el, rowRevokeButton, settle, modal } = setup({ revokeFails: true });
    rowRevokeButton()!.click();
    await settle();

    el.querySelector<HTMLButtonElement>('app-confirm-modal button.danger')!.click();
    await settle();

    expect(modal()).not.toBeNull();
    expect(modal()!.textContent).toContain('Revocation could not be completed.');
  });
});
