/** A long paste or a text file that was sent inside a message, shown folded. */
export interface PastedBlock {
  key: string;
  name: string;
  lines: number;
  body: string;
}
export interface MessageParts {
  /** What was typed, without the attachments and pasted blocks. */
  text: string;
  blocks: PastedBlock[];
  /** Names of the attached files. */
  attachments: string[];
}

const SAVED_FILES = /\n*Attached (?:image )?files \(saved on disk\):\n((?:- .+(?:\n|$))+)/;
const PIN_LINE = /^📎 (.+)$/;

/** Names of attachments in a message: the 📎 lines of a live message, or the saved paths an agent echoes back when a session is resumed. */
function attachmentNames(raw: string): string[] {
  const live = raw.split('\n').flatMap((line) => PIN_LINE.exec(line)?.[1] ?? []);
  const saved = (SAVED_FILES.exec(raw)?.[1] ?? '').split('\n').flatMap((line) => {
    const path = /^- (.+)$/.exec(line)?.[1];
    return path ? [path.split(/[\\/]/).pop()!.replace(/^\d+-/, '')] : [];
  });
  return [...new Set([...live, ...saved])];
}

/** A heading with the number of lines, then the text in a fence. */
const PASTED_BLOCK =
  /(?:^|\n)(?<name>Pasted text|File [^\n]+?) \((?<lines>\d+) lines\):\n(?<fence>```|~~~~)\n(?<body>[\s\S]*?)\n\k<fence>(?=\n|$)/g;

/** Takes a sent message apart again: Switchyard appends attachments and pasted text to what was typed. */
export function messageParts(raw: string): MessageParts {
  const blocks: PastedBlock[] = [];
  const text = raw
    .replace(SAVED_FILES, '')
    .replace(/^Please look at the attached (?:image|file)s?\.$/, '')
    .trim()
    .split('\n')
    .filter((line) => !PIN_LINE.test(line))
    .join('\n')
    .replace(PASTED_BLOCK, (_match, name: string, lines: string, _fence: string, body: string) => {
      blocks.push({ key: '#' + blocks.length, name, lines: +lines, body });
      return '';
    })
    .trim();
  return { text, blocks, attachments: attachmentNames(raw) };
}
