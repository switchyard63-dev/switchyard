import { Service, inject } from '@angular/core';
import { DraftStore } from '../../core/state/draft-store';
import { Notifications } from '../../core/state/notifications';

const MAX_FILES = 6;
const MAX_SIZE = 8 * 1024 * 1024;
/** A longer text file is attached instead of being put in the message. */
const MAX_TEXT_SIZE = 200 * 1024;
const TEXT_NAME =
  /\.(txt|md|json|ya?ml|xml|csv|log|ts|tsx|js|jsx|mjs|cs|csproj|sln|kt|kts|java|py|rb|go|rs|c|h|cpp|hpp|css|scss|html|sql|sh|ps1|bat|toml|ini|env|gradle|properties)$/i;

/** Reads files that were picked, dropped or pasted into the draft of a chat. */
@Service()
export class Attachments {
  private readonly drafts = inject(DraftStore);
  private readonly notifications = inject(Notifications);

  /** A short text or code file goes into the message as a fenced block; any other file is attached and saved on disk for the agent. */
  add(chatId: string, files: readonly File[]): void {
    for (const file of files) {
      const isText = !file.type.startsWith('image/') && (file.type.startsWith('text/') || TEXT_NAME.test(file.name));
      if (isText && file.size <= MAX_TEXT_SIZE) {
        this.read(file, 'readAsText', (text) => this.drafts.addPaste(chatId, 'File ' + file.name, text));
        continue;
      }
      if (file.size > MAX_SIZE) {
        this.notifications.error(file.name + ' is larger than 8 MB.');
        continue;
      }
      if (this.drafts.of(chatId).files.length >= MAX_FILES) {
        this.notifications.error('At most 6 files per message.');
        break;
      }
      const name = file.name || 'pasted-image.png';
      const mime = file.type || 'application/octet-stream';
      this.read(file, 'readAsDataURL', (url) => this.drafts.addFile(chatId, { name, mime, url }));
    }
  }

  private read(file: File, how: 'readAsText' | 'readAsDataURL', done: (content: string) => void): void {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string); // both ways of reading give text
    // A folder that was dropped, or a file that has gone or may not be opened.
    reader.onerror = () => this.notifications.error(`Could not read ${file.name}, so it is not attached.`);
    reader[how](file);
  }
}
