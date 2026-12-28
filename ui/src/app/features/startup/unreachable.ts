import { Component, inject } from '@angular/core';
import { Bridge } from '../../core/backend/bridge';

/** Shown in place of the whole app while there is no IDE to talk to. */
@Component({
  selector: 'sy-unreachable',
  templateUrl: './unreachable.html',
  styleUrl: './startup.css',
})
export class Unreachable {
  protected readonly bridge = inject(Bridge);
}
