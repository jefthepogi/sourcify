import { ChangeDetectionStrategy, Component, input, output, signal, computed } from '@angular/core';
import { ChainService } from '../../core/chain.service';
import { IconComponent } from '../../core/icon.component';
import { PreparedIssuance } from '../../core/issuance.service';
import { cfg, deployment } from '../../core/runtime';
import { inject } from '@angular/core';
import { short } from '../../core/util';

@Component({
  selector: 'app-review-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './review-modal.component.html',
  styleUrl: './review-modal.component.css'
})

export class ReviewModalComponent {
  readonly data = input.required<PreparedIssuance>();
  readonly gas = input<bigint | null>(null);
  protected readonly gasLabel = computed(() => {
    const g = this.gas();
    return g === null ? '—' : `${g.toLocaleString()} gas`;
  });
  readonly cancelled = output<void>();
  readonly confirm = output<void>();
  protected readonly chain = inject(ChainService);
  protected readonly ack = signal(false);
  protected readonly cfg = cfg;
  protected readonly contract = deployment?.address ?? '';
  protected readonly short = short;
}
