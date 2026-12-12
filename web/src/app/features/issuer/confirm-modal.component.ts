import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IconComponent } from '../../core/icon.component';

/** Reusable confirmation dialog for destructive issuer actions. */
@Component({
  selector: 'app-confirm-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './confirm-modal.component.html',
  styleUrl: './confirm-modal.component.css',
})
export class ConfirmModalComponent {
  readonly eyebrow = input('Confirmation required');
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly target = input.required<string>();
  readonly detail = input<string | null>(null);
  readonly showReason = input(false);
  readonly reason = input('');
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly confirmLabel = input('Confirm');
  readonly confirmIcon = input('shield-alert');
  readonly cancelled = output<void>();
  readonly confirmed = output<void>();
  readonly reasonChange = output<string>();
  protected readonly reasonBytes = computed(() => new TextEncoder().encode(this.reason()).length);

  protected dismiss(): void {
    if (!this.busy()) this.cancelled.emit();
  }
}
