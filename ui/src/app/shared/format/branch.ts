/** A branch as a list shows it. It gets origin/ only if origin has it, which is not known until the repo has been read. */
export const branchLabel = (branch: string, onOrigin: readonly string[] = []): string =>
  onOrigin.includes(branch) ? 'origin/' + branch : branch;
