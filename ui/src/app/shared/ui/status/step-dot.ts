import { Component, input } from '@angular/core';

/** How one step of an agent went, as a dot. It turns while the step is going on. */
@Component({
  selector: 'sy-step-dot',
  host: { '[class]': 'status()' },
  templateUrl: './step-dot.html',
  styleUrl: './step-dot.css',
})
export class StepDot {
  readonly status = input.required<string>();
}
