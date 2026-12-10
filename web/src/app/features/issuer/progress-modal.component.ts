import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { IconComponent } from '../../core/icon.component';
import { IssuanceService, StepState } from '../../core/issuance.service';
import { cfg } from '../../core/runtime';

@Component({
  selector: 'app-progress-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './progress-modal.component.html',
  styleUrl: './progress-modal.component.css',
})
export class ProgressModalComponent {
  protected readonly s = inject(IssuanceService);
  readonly dismissed = output<void>();
  readonly retry = output<void>();
  protected readonly cfg = cfg;
  protected readonly logOpen = signal(false);
  protected readonly copied = signal(false);
  protected icon(st: StepState): string {
    return { done: 'check', active: 'radio', failed: 'x', queued: 'circle' }[st];
  }
  protected stateText(st: StepState): string {
    return { done: 'Complete', active: 'In progress', failed: 'Failed', queued: 'Queued' }[st];
  }
  protected async copy(url: string): Promise<void> {
    await navigator.clipboard?.writeText(url);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }
}
