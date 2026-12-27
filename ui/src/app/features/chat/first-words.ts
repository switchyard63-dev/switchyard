/** The start of a text on one line, for a summary. */
export function firstWords(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 90 ? line.slice(0, 90) + '…' : line;
}
