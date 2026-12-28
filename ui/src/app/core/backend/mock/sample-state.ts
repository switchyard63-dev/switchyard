import { AppState } from '../../models/app-state';
import { RepoDto } from '../../models/workspace';

export const sampleRepo = (id: string, name: string, path: string, defaultBranch: string): RepoDto => ({
  id,
  name,
  path,
  defaultBranch,
  instructions: '',
  runCommand: '',
  setupCommand: '',
  runUrl: '',
});

/** The state without its Tasks, which are made once the repos exist. */
export function sampleState(): AppState {
  return {
    ide: 'Browser mock',
    activeWorkspaceId: 'w1',
    workspaces: [
      {
        id: 'w1',
        name: 'Shop',
        repos: [
          sampleRepo('r1', 'web-ui', 'C:/src/web-ui', 'main'),
          sampleRepo('r2', 'orders-api', 'C:/src/orders-api', 'main'),
          sampleRepo('r3', 'orders-db', 'C:/src/orders-db', 'develop'),
        ],
      },
      {
        id: 'w2',
        name: 'Internal tools',
        repos: [sampleRepo('r9', 'admin-portal', 'C:/src/admin-portal', 'main')],
      },
    ],
    tasks: [],
    hooks: {
      installed: false,
      disabledBySettings: false,
      configFile: '~/.copilot/hooks/switchyard.json',
      copilotExe: 'copilot',
      claudeAcp: 'npx -y @agentclientprotocol/claude-agent-acp',
      claudeExe: 'claude',
      ideMcpUrl: '',
      subagentModel: '',
    },
    ghosts: [],
  };
}
