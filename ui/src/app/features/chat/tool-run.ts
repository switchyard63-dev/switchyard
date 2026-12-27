import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { DraftStore } from '../../core/state/draft-store';
import { Preferences } from '../../core/state/preferences';
import { Thought } from './thought';
import { ChipKind, ICON, LABEL, Run, counts, failedCount, kindOf, needsYou, summarise } from './tool-rows';
import { ToolStep } from './tool-step';
import { Spinner } from '../../shared/ui/spinner';

/** Tool calls in a row, with the thoughts between them, drawn as Settings says: a summary card, a timeline or chips. */
@Component({
  selector: 'sy-tool-run',
  imports: [NgTemplateOutlet, Spinner, Thought, ToolStep],
  template: `
    @switch (view()) {
      @case ('timeline') {
        <div class="ttl"><ng-container [ngTemplateOutlet]="parts" /></div>
      }
      @case ('chips') {
        <div class="tch">
          <div class="chips">
            @for (c of chips(); track c.k) {
              <button
                [class]="'chip2 k-' + c.k"
                [title]="'Show the ' + c.label.toLowerCase() + ' steps'"
                [attr.aria-expanded]="picked() === c.k"
                (click)="pick(c.k)"
              >
                <span class="ci" aria-hidden="true">{{ c.icon }}</span> {{ c.label }} <b>{{ c.n }}</b>
              </button>
            }
            @if (failed(); as n) {
              <span class="trf">{{ n }} failed</span>
            }
            <span class="mu">{{ run().steps.length }} steps</span>
          </div>
          @if (picked()) {
            <div class="tcl"><ng-container [ngTemplateOutlet]="parts" /></div>
          }
          @for (s of questions(); track s.it.id) {
            <sy-tool-step [chatId]="chatId()" [agentLabel]="agentLabel()" [step]="s" />
          }
          @if (current(); as step) {
            <div class="tnow"><sy-spinner class="spin" />{{ step.verb }} {{ step.target }}</div>
          }
        </div>
      }
      @default {
        <div class="trun" [class.open]="isOpen()">
          <button class="trh" [attr.aria-expanded]="isOpen()" (click)="flip()">
            <span class="chev" aria-hidden="true">›</span><span class="trs">{{ summary() }}</span>
            @if (failed(); as n) {
              <span class="trf">{{ n }} failed</span>
            }
            <span class="mu">{{ run().steps.length }} steps</span>
          </button>
          @if (isOpen()) {
            <div class="trb"><ng-container [ngTemplateOutlet]="parts" /></div>
          }
        </div>
      }
    }
    <ng-template #parts>
      @for (p of listed(); track (p.step?.it ?? p.thought)?.id) {
        @if (p.step; as step) {
          <sy-tool-step
            [chatId]="chatId()"
            [agentLabel]="agentLabel()"
            [step]="step"
            [timeline]="view() === 'timeline'"
          />
        } @else if (p.thought; as thought) {
          <sy-thought [chatId]="chatId()" [thoughtId]="thought.id" [text]="thought.text" />
        }
      }
    </ng-template>
  `,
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
    counts(this.run()).map(({ k, n }) => ({ k, n, icon: ICON[k], label: LABEL[k] })),
  );
  /** The kind of step whose chip is open, or ''. */
  protected readonly picked = computed(() => this.draft().chips[this.run().key] ?? '');
  /** The steps and thoughts to list: in the Chips view only those of the open chip. */
  protected readonly listed = computed(() =>
    this.view() === 'chips' ? this.run().parts.filter((p) => kindOf(p) === this.picked()) : this.run().parts,
  );
  /** Questions behind a chip that is shut are shown all the same, or they could be missed. */
  protected readonly questions = computed(() =>
    this.run().steps.filter((s) => s.it.permission && s.k !== this.picked()),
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
