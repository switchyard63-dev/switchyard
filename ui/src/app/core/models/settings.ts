export interface HookStatusDto {
  installed: boolean;
  disabledBySettings: boolean;
  configFile: string;
}
export interface SettingsDto {
  copilotExe: string;
  claudeAcp: string;
  claudeExe: string;
  ideMcpUrl: string;
  /** Empty when sub-agents use the main model. */
  subagentModel: string;
}
/** In the state, the plugin sends both as one object. */
export type HooksDto = HookStatusDto & SettingsDto;
export interface HookFileDto {
  path: string;
  content: string;
}
