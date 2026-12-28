import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { UsageDto, contextPercent } from '../../../core/models/usage';
import { TokensPipe, tokens } from '../../../shared/format/tokens';
import { ModelFacts } from './model-facts';

/** One model the agent offers, with its specs and ranks. Pressing it switches to it. */
@Component({
  selector: 'sy-model-card',
  imports: [DecimalPipe, TokensPipe],
  templateUrl: './model-card.html',
  styleUrl: './model-card.css',
})
export class ModelCard {
  readonly facts = input.required<ModelFacts>();
  /** What the agent uses now, if this is the model it runs on. */
  readonly inUse = input.required<UsageDto | null>();
  readonly disabled = input.required<boolean>();
  /** Whether the catalogue has arrived, so that nothing found means there is nothing. */
  readonly looked = input.required<boolean>();
  readonly picked = output<void>();

  protected readonly context = computed(() => {
    const usage = this.inUse();
    if (!usage?.contextSize) return null;
    const used = usage.contextUsed === undefined ? '' : tokens(usage.contextUsed) + ' of ';
    return { percent: contextPercent(usage) ?? 0, text: `${used}${tokens(usage.contextSize)} tokens` };
  });
}
