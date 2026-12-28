import { Component, input, output } from '@angular/core';

/** Stands where something should be that could not be read, so that it is not taken for nothing at all. Why it failed is in the message above the page. */
@Component({
  selector: 'sy-not-loaded',
  templateUrl: './not-loaded.html',
  styleUrl: './not-loaded.css',
})
export class NotLoaded {
  /** In a few words, such as "the changes". */
  readonly what = input.required<string>();
  readonly retry = output<void>();
}
