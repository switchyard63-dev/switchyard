import { Pipe, PipeTransform } from '@angular/core';

/** A file's size: 512 B, 12 KB, 3.4 MB. */
export function fileSize(bytes: number): string {
  if (bytes >= 1_048_576) return (bytes / 1_048_576).toFixed(1) + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}

@Pipe({ name: 'fileSize' })
export class FileSizePipe implements PipeTransform {
  readonly transform = fileSize;
}
