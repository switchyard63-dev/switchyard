export interface SlashCommand {
  name: string;
  description: string;
  hint: string;
  /** Switchyard does it itself, instead of sending it to the agent. */
  own?: boolean;
}

/** Things the agents' own terminal UIs do that Switchyard can do for them, so the menu is not missing the basics. */
const OWN: SlashCommand[] = [
  { name: 'model', description: 'Pick the model (opens the Models tab)', hint: '', own: true },
  { name: 'effort', description: 'Set how hard the agent thinks (opens the Models tab)', hint: '', own: true },
  { name: 'clear', description: 'Start a new conversation', hint: '', own: true },
  { name: 'context', description: 'Show model, context and token use', hint: '', own: true },
  { name: 'terminal', description: 'Continue in the IDE terminal, where every CLI command works', hint: '', own: true },
];

/** What the agent offers, plus Switchyard's own commands for the ones it does not. The agent's version wins when both have a name. */
export function allCommands(fromAgent: readonly SlashCommand[]): SlashCommand[] {
  const taken = new Set(fromAgent.map((command) => command.name.toLowerCase()));
  return [...fromAgent, ...OWN.filter((command) => !taken.has(command.name))];
}

/** A "/word" being typed: where it is, and the word. */
export interface SlashWord {
  start: number;
  end: number;
  word: string;
}

/** The "/word" that ends at the cursor, at the start of the message or after white space. A path has more slashes and is not one. */
export function slashWordAt(text: string, cursor: number): SlashWord | null {
  const end = Math.min(cursor, text.length);
  const word = /(?:^|\s)\/([^\s/]*)$/.exec(text.slice(0, end))?.[1];
  return word === undefined ? null : { start: end - word.length - 1, end, word };
}

/**
 * The commands to offer for a "/word" in a message, those that start with it first.
 * Switchyard's own do something (open a tab, start a new chat), so they are offered only when the whole message is that one command.
 */
export function matchingCommands(commands: readonly SlashCommand[], text: string, at: SlashWord): SlashCommand[] {
  const alone = at.start === 0 && !text.slice(at.end).trim();
  const word = at.word.toLowerCase();
  const rank = (command: SlashCommand) => (command.name.toLowerCase().startsWith(word) ? 0 : 1);
  return commands
    .filter((command) => (alone || !command.own) && command.name.toLowerCase().includes(word))
    .sort((a, b) => rank(a) - rank(b));
}

/** The message with the "/word" completed, and where the cursor belongs then: after the command and its space. */
export function complete(text: string, at: SlashWord, command: SlashCommand): { text: string; cursor: number } {
  const before = text.slice(0, at.start) + '/' + command.name + ' ';
  return { text: before + text.slice(at.end).replace(/^ /, ''), cursor: before.length };
}
