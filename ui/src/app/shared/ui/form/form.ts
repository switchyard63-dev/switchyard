import { Directive, input, linkedSignal, signal } from '@angular/core';
import { FieldTree, SchemaPath, pattern, required, submit, validate } from '@angular/forms/signals';

/** Why a form that was filled in properly could not be sent. Without a field it is about the form as a whole. */
export interface Failure {
  message: string;
  field?: FieldTree<unknown>;
}
export type SendResult = Failure | readonly Failure[] | void;

/**
 * A form that is sent with `send`, by its button or by Enter. When something is wrong it sends nothing and moves to the first field that needs attention.
 * Give every other button in it `type="button"`: the browser takes the rest for the one that sends.
 *
 * Problems show only after the first try. If they came as a field is left, the box would grow between pressing and releasing
 * the mouse on Cancel, and the click would be lost.
 *
 * What `send` reports is kept here and not handed to Angular, which would count it as invalid and refuse to send the same text again.
 */
@Directive({
  selector: 'form[syForm]',
  host: { novalidate: '', '(submit)': '$event.preventDefault(); submit()', '(keydown)': 'holdEnter($event)' },
  exportAs: 'syForm',
})
export class Form {
  readonly tree = input.required<FieldTree<unknown>>({ alias: 'syForm' });
  /** Resolves to what went wrong, if anything did. It must not reject. */
  readonly send = input.required<() => Promise<SendResult>>();

  /** Turn off where sending cannot be taken back, so that it needs a press of the button. */
  readonly enterSends = input(true);

  private readonly tried = signal(false);
  /** From the last try, until something in the form changes. */
  private readonly failures = linkedSignal<unknown, readonly Failure[]>({
    source: () => this.tree()().value(),
    computation: () => [],
  });

  /** The problems to show beside a field, or for the form as a whole when given its own tree. */
  problems(field: FieldTree<unknown>): string[] {
    const failed = this.failures().filter((failure) => (failure.field ?? this.tree()) === field);
    const invalid = this.tried() ? field().errors() : [];
    return [...invalid.map((error) => error.message ?? ''), ...failed.map((failure) => failure.message)];
  }

  /** For a button that sends the form in another way than its own does, give that way. */
  submit(send = this.send()): void {
    void this.run(send); // `send` does not reject
  }

  /** The browser sends a form on Enter in any of its inputs, tick boxes too, and also with Shift held. */
  protected holdEnter(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !this.enterSends() && event.target instanceof HTMLInputElement) event.preventDefault();
  }

  private async run(send: () => Promise<SendResult>): Promise<void> {
    const form = this.tree();
    if (form().submitting()) return;
    this.tried.set(true);
    this.failures.set([]);
    await submit(form, {
      action: async () => {
        const result = await send();
        this.failures.set(result ? [result].flat() : []);
      },
      onInvalid: () => form().errorSummary()[0]?.fieldTree().focusBoundControl(),
    });
    this.failures()
      .find((failure) => failure.field)
      ?.field?.()
      .focusBoundControl();
  }
}

/** For an address that a browser can open. It may be left empty. */
export function webAddress(path: SchemaPath<string>): void {
  pattern(path, /^\s*(https?:\/\/.*)?$/i, { message: 'The address must start with http:// or https://.' });
}

/** For text that may not be left empty. Spaces do not count. */
export function filledIn(path: SchemaPath<string>, message: string): void {
  required(path, { message });
  validate(path, ({ value }) => (value() && !value().trim() ? { kind: 'blank', message } : undefined));
}
