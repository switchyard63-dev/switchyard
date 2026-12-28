import { Component, computed, inject, signal } from '@angular/core';
import { FieldTree, FormField, form } from '@angular/forms/signals';
import { Preferences } from '../../core/state/preferences';
import { DialogShell } from '../../shared/ui/dialog/dialog-shell';
import { Segmented } from '../../shared/ui/form/segmented';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { Dialogs } from '../../core/state/layout/dialogs';
import { THEMES } from '../../core/models/themes';
import { TOOL_VIEWS } from '../../core/models/tool-view';
import { HookFileDto, SettingsDto } from '../../core/models/settings';
import { Bridge } from '../../core/backend/bridge';
import { Notifications } from '../../core/state/notifications';
import { lateFailure } from '../../core/state/late-failure';
import { Field, FieldControl, FormProblems } from '../../shared/ui/form/field';
import { Form, SendResult, webAddress } from '../../shared/ui/form/form';

type Commands = Omit<SettingsDto, 'subagentModel'>;

@Component({
  selector: 'sy-settings-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems, Segmented],
  templateUrl: './settings-dialog.html',
  styleUrls: ['../../shared/ui/dialog/dialog-form.css', './settings-dialog.css'],
})
export class SettingsDialog {
  private readonly app = inject(AppStore);
  private readonly requests = inject(Requests);
  private readonly bridge = inject(Bridge);
  private readonly notifications = inject(Notifications);
  private readonly failed = lateFailure();
  protected readonly dialogs = inject(Dialogs);
  protected readonly preferences = inject(Preferences);
  protected readonly toolViews = TOOL_VIEWS.map(([id, label]) => ({ id, label }));
  protected readonly themes = THEMES.map((theme) => ({
    id: theme.id,
    label: theme.name,
    note: theme.tip,
    swatch: theme.swatch,
  }));
  protected readonly files = signal<HookFileDto[]>([]);
  protected readonly hooks = computed(() => this.app.state()?.hooks);
  protected readonly toolViewTip = computed(
    () => TOOL_VIEWS.find(([id]) => id === this.preferences.toolView())?.[2] ?? '',
  );
  /** What the plugin was last told, which is what counts as saved. Its own copy only arrives with the next state. */
  private readonly saved = signal<Commands>({
    copilotExe: this.hooks()?.copilotExe ?? 'copilot',
    claudeAcp: this.hooks()?.claudeAcp ?? '',
    claudeExe: this.hooks()?.claudeExe ?? 'claude',
    ideMcpUrl: this.hooks()?.ideMcpUrl ?? '',
  });
  // Each has a Save of its own. A command may be left empty: the plugin then goes back to its default.
  protected readonly copilot = form(signal({ copilotExe: this.saved().copilotExe }));
  protected readonly claude = form(signal({ claudeAcp: this.saved().claudeAcp, claudeExe: this.saved().claudeExe }));
  protected readonly ide = form(signal({ ideMcpUrl: this.saved().ideMcpUrl }), (path) => webAddress(path.ideMcpUrl));
  protected readonly unsaved = computed(() => {
    const typed = { ...this.copilot().value(), ...this.claude().value(), ...this.ide().value() };
    const saved = this.saved();
    return (Object.keys(typed) as (keyof Commands)[]).some((name) => typed[name].trim() !== saved[name].trim());
  });

  protected readonly saveCopilot = () => this.save(this.copilot().value(), this.copilot.copilotExe);
  protected readonly saveClaude = () => this.save(this.claude().value());
  protected readonly saveIde = () => this.save(this.ide().value(), this.ide.ideMcpUrl);

  private async save(some: Partial<Commands>, field?: FieldTree<string>): Promise<SendResult> {
    try {
      await this.bridge.call('setSettings', some);
      this.saved.update((all) => ({ ...all, ...some }));
      this.notifications.info('Saved.');
    } catch (error) {
      return this.failed(error, field);
    }
  }

  protected async preview(): Promise<void> {
    this.files.set((await this.requests.run('hooksPreview', {})) ?? []);
  }

  protected async toggle(type: 'hooksInstall' | 'hooksUninstall'): Promise<void> {
    await this.requests.run(type, {}, type === 'hooksInstall' ? 'Hooks installed.' : 'Hooks removed.');
    const state = await this.requests.run('getState', {});
    if (state) this.app.receive(state);
  }
}
