import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HealthService, ServiceState } from '../../core/health.service';
import { IconComponent } from '../../core/icon.component';
import { cfg } from '../../core/runtime';

/** "Network disconnected" error boundary from the design. Blocks signing; drafts stay in localStorage. */
@Component({
  selector: 'app-recovery-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './recovery-modal.component.html',
  styleUrl: './recovery-modal.component.css',
})
export class RecoveryModalComponent {
  protected readonly health = inject(HealthService);
  protected readonly cfg = cfg;
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected label(s: ServiceState): string {
    return { up: 'ONLINE', down: 'UNREACHABLE', timeout: 'TIMEOUT', checking: 'CHECKING' }[s];
  }
  protected async retry(): Promise<void> {
    this.busy.set(true);
    await this.health.check();
    this.busy.set(false);
  }
  protected async copy(): Promise<void> {
    await navigator.clipboard?.writeText(this.health.diagnostics());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }
}
