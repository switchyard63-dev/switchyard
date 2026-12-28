import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../../core/state/chat/draft-store';
import { Preferences } from '../../../core/state/preferences';
import { Thought } from '../transcript/thought';
import { ChipKind, ICON, LABEL, Run, counts, failedCount, kindOf, needsYou, summarise } from './tool-rows';
import { ToolStep } from './tool-step';
import { Spinner } from '../../../shared/ui/status/spinner';

/** Tool calls in a row, with the thoughts between them, drawn as Settings says: a summary card, a timeline or chips. */
@Component({
  selector: 'sy-tool-run',
  imports: [NgTemplateOutlet, Spinner, Thought, ToolStep],
  templateUrl: './tool-run.html',
  styleUrl: './tool-run.css',
})
export class ToolRun {
  private readonly drafts = inject(DraftStore);
  protected readonly view = inject(Preferences).toolView;

  readonly chatId = input.required<string>();
  readonly agentLabel = input.required<string>();
  readonly run = input.required<Run>();
  /** The agent is working on it now. */
  readonly active = input.required<boolean>();

  private readonly draft = computed(() => this.drafts.of(this.chatId()));
  protected readonly failed = computed(() => failedCount(this.run()));
  protected readonly summary = computed(() => summarise(this.run()));
  /** Open by itself while it is being worked on, needs you or has a failure. A click on its header turns that round. */
  protected readonly isOpen = computed(() => {
    const byItself = this.active() || needsYou(this.run()) || this.failed() > 0;
    return byItself !== this.draft().flipped.has(this.run().key);
  });

  protected readonly chips = computed(() =>
    counts(this.run()).map(({ kind, count }) => ({ kind, count, icon: ICON[kind], label: LABEL[kind] })),
  );
  /** The kind of step whose chip is open, or ''. */
  protected readonly picked = computed(() => this.draft().chips[this.run().key] ?? '');
  /** The steps and thoughts to list: in the Chips view only those of the open chip. */
  protected readonly listed = computed(() =>
    this.view() === 'chips' ? this.run().parts.filter((part) => kindOf(part) === this.picked()) : this.run().parts,
  );
  /** Questions behind a chip that is shut are shown all the same, or they could be missed. */
  protected readonly questions = computed(() =>
    this.run().steps.filter((step) => step.call.permission && step.kind !== this.picked()),
  );
  protected readonly current = computed(() => (this.active() ? this.run().steps.at(-1) : undefined));

  protected flip(): void {
    this.drafts.toggle(this.chatId(), 'flipped', this.run().key);
  }
  protected pick(kind: ChipKind): void {
    const { key } = this.run();
    this.drafts.change(this.chatId(), ({ chips }) => ({
      chips: { ...chips, [key]: chips[key] === kind ? '' : kind },
    }));
  }
}
