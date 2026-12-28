import { Component, Directive, computed, contentChild, inject, input } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { Form } from './form';

let fields = 0;

/**
 * A control with its label, a hint, and what is wrong with it, all linked for screen readers.
 * The control inside carries `syControl` and `[formField]`; other things, such as a button, may stand beside it.
 */
@Component({
  selector: 'sy-field',
  host: { '[class]': 'look()' },
  template: `
    <div class="top">
      <label [for]="id" [class.sr-only]="look() === 'bare'">{{ label() }}</label>
      @if (hint() && look() === 'strong') {
        <span class="mu" [id]="id + '-hint'">{{ hint() }}</span>
      }
    </div>
    <ng-content />
    @if (hint() && look() !== 'strong') {
      <div class="mu hint" [id]="id + '-hint'">{{ hint() }}</div>
    }
    @if (problems().length) {
      <div class="err" role="alert" [id]="id + '-error'">{{ problems().join(' ') }}</div>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: 10px;
    }
    .top {
      color: var(--mfg);
      font-size: 11.5px;
      margin-bottom: 4px;
    }
    :host(.strong) .top {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 11px;
    }
    :host(.strong) label {
      color: var(--fg);
      font-size: 11.5px;
      font-weight: 600;
    }
    :host(.bare),
    :host(.bare) .top {
      margin: 0;
    }
    .hint {
      margin-top: 6px;
    }
    .err {
      color: var(--er);
      margin: 6px 0;
    }
  `,
})
export class Field {
  readonly label = input.required<string>();
  readonly hint = input('');
  /** Strong has the hint beside a bold label. Bare has a label for screen readers only. */
  readonly look = input<'normal' | 'strong' | 'bare'>('normal');

  readonly id = 'field-' + ++fields;
  private readonly form = inject(Form);
  private readonly control = contentChild.required(FormField);
  readonly problems = computed(() => this.form.problems(this.control().state().fieldTree));
  readonly describedBy = computed(() => {
    const ids = [this.hint() && this.id + '-hint', this.problems().length && this.id + '-error'];
    return ids.filter(Boolean).join(' ') || null;
  });
}

/** Links an input, text area or select to the label, hint and problems of the `sy-field` around it. */
@Directive({
  selector: '[syControl]',
  host: {
    '[id]': 'field.id',
    '[attr.aria-describedby]': 'field.describedBy()',
    '[attr.aria-invalid]': 'field.problems().length ? true : null',
  },
})
export class FieldControl {
  protected readonly field = inject(Field);
}

/** What is wrong with the form as a whole, such as the plugin's reason for refusing it. */
@Component({
  selector: 'sy-form-problems',
  template: `
    @if (problems().length) {
      <div class="err" role="alert">
        @for (problem of problems(); track $index) {
          <div>{{ problem }}</div>
        }
      </div>
    }
  `,
  styles: `
    .err {
      color: var(--er);
      margin: 8px 0;
    }
  `,
})
export class FormProblems {
  private readonly form = inject(Form);
  protected readonly problems = computed(() => this.form.problems(this.form.tree()));
}
