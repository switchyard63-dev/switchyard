import { Component, booleanAttribute, input } from '@angular/core';

/** The frame of a whole page: its heading, the chips beside that, and what it shows, which scrolls. */
@Component({
  selector: 'sy-page',
  template: `
    <div class="page">
      <div class="pg" [class.wide]="wide()">
        <div class="pgh">
          <h1 tabindex="-1">{{ heading() }}</h1>
          <ng-content select="sy-chip" />
        </div>
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }
    .page {
      flex: 1;
      overflow: auto;
      scroll-padding: 8px; /* room for the focus ring of a control at the edge */
      min-width: 0;
    }
    .pg {
      padding: 20px 28px;
      max-width: 1180px;
    }
    .pg.wide {
      max-width: none;
    }
    .pgh {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    h1 {
      font-size: 15px;
      font-weight: 600;
      margin: 0;
    }
  `,
})
export class Page {
  readonly heading = input.required<string>();
  /** Uses all the width there is, for what is laid out in columns. */
  readonly wide = input(false, { transform: booleanAttribute });
}
