/** A file sent in a Task's chat. */
export interface AttachmentDto {
  /** The stored name, which starts with the time it was saved. */
  file: string;
  name: string;
  path: string;
  size: number;
  createdAt: number;
  kind: 'image' | 'pdf' | 'text' | 'file';
}
/** A document or image the agent added to one of the Task's worktrees. */
export interface AgentDocDto {
  source: 'agent';
  repoId: string;
  repoName: string;
  file: string;
  name: string;
  path: string;
  size: number;
  createdAt: number;
  kind: 'image' | 'pdf' | 'text';
}
