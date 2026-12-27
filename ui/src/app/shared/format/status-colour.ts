import { Pipe, PipeTransform } from '@angular/core';

const KNOWN = ['WORKING', 'WAITING', 'READY', 'DONE', 'ERROR', 'STOPPED', 'IDLE'];

/** The colour of a Task status. The colours themselves are the --status-* variables in styles.css, so each theme can set its own. */
export function statusColour(status: string): string {
  return `var(--status-${KNOWN.includes(status) ? status.toLowerCase() : 'stopped'})`;
}

@Pipe({ name: 'statusColour' })
export class StatusColourPipe implements PipeTransform {
  readonly transform = statusColour;
}
