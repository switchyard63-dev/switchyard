import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';
import { MdInline } from './md-inline';
import { ListGroup } from './md-structure';

/** One list, with the lists inside its items. The bullets and numbers are the agent's own, so the browser's are off. */
@Component({
  selector: 'sy-md-list',
  imports: [NgTemplateOutlet, MdInline],
  templateUrl: './md-list.html',
  styleUrl: './md-list.css',
})
export class MdList {
  readonly list = input.required<ListGroup>();
}
