import { Component, input } from '@angular/core';

/** How a Task stands, as a dot. Whoever shows it gives the words for it too. Without a status the owner sets the colour. */
@Component({
  selector: 'sy-dot',
  host: { '[class]': 'status()' },
  templateUrl: './status-dot.html',
  styleUrl: './status-dot.css',
})
export class StatusDot {
  readonly status = input('');
}
