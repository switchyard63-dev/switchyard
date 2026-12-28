import { SettingsDto } from '../../models/settings';
import { Handlers, MockStore } from './mock-store';
import { sampleCatalog } from './sample-models';
import { sampleDailyUsage, sampleTaskUsage } from './sample-usage';

/** Settings, hooks, usage and the model catalogue. */
export function settingsHandlers(store: MockStore): Handlers {
  return {
    getSettings: () => settings(store),
    setSettings: ({ subagentModel }) => {
      if (subagentModel !== undefined) store.subagentModel = String(subagentModel);
      return settings(store);
    },
    hooksPreview: () => [
      { path: '~/.copilot/hooks/switchyard.json', content: '{ "version": 1, "hooks": { "...": [] } }' },
    ],
    hooksInstall: () => setInstalled(store, true),
    hooksUninstall: () => setInstalled(store, false),
    projectStats: sampleTaskUsage,
    dailyStats: sampleDailyUsage,
    modelCatalog: sampleCatalog,
  };
}

function settings({ subagentModel }: MockStore): SettingsDto {
  return { copilotExe: 'copilot', claudeAcp: '', claudeExe: 'claude', ideMcpUrl: '', subagentModel };
}

function setInstalled(store: MockStore, installed: boolean) {
  store.state.hooks.installed = installed;
  return store.state.hooks;
}
