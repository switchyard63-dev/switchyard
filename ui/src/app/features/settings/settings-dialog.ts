import { Component, computed, inject, signal } from '@angular/core';
import { FieldTree, FormField, form, pattern } from '@angular/forms/signals';
import { Preferences } from '../../core/state/preferences';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Segmented } from '../../shared/ui/segmented';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { Dialogs } from '../../core/state/dialogs';
import { THEMES } from '../../core/models/themes';
import { TOOL_VIEWS } from '../../core/models/tool-view';
import { HookFileDto, SettingsDto } from '../../core/models/settings';
import { Bridge } from '../../core/backend/bridge';
import { Notifications } from '../../core/state/notifications';
import { lateFailure } from '../../core/state/late-failure';
import { Field, FieldControl, FormProblems } from '../../shared/ui/field';
import { Form, SendResult } from '../../shared/ui/form';

type Commands = Omit<SettingsDto, 'subagentModel'>;

@Component({
  selector: 'sy-settings-dialog',
  imports: [DialogShell, Form, Field, FieldControl, FormField, FormProblems, Segmented],
  template: `<sy-dialog-shell #shell heading="Settings" [unsaved]="unsaved" (closed)="dialogs.close()">
    <div class="k">Theme</div>
    <sy-segmented
      look="themes"
      label="Theme"
      [options]="themes"
      [value]="preferences.theme()"
      (valueChange)="preferences.setTheme($event)"
    />
    <div class="k">Commands in chat</div>
    <div class="bar">
      <sy-segmented
        look="pill"
        label="Command view"
        [options]="toolViews"
        [value]="preferences.toolView()"
        (valueChange)="preferences.setToolView($event)"
      />
    </div>
    <div class="sub">{{ toolViewTip() }}</div>
    <form [syForm]="copilot" [send]="saveCopilot">
      <sy-field label="Copilot CLI command">
        <div class="bar">
          <input syControl class="w sp" [formField]="copilot.copilotExe" />
          <button type="submit" class="out">Save</button>
        </div>
      </sy-field>
    </form>
    <form [syForm]="claude" [send]="saveClaude">
      <sy-field label="Claude Code chat command (an ACP adapter)">
        <div class="bar">
          <input syControl class="w sp" [formField]="claude.claudeAcp" />
          <button type="submit" class="out">Save</button>
        </div>
      </sy-field>
      <sy-field label="Claude Code terminal command">
        <input syControl class="w" [formField]="claude.claudeExe" />
      </sy-field>
      <sy-form-problems />
    </form>
    <div class="sub">
      Claude Code needs the adapter package (the default runs it with npx) and a signed-in <code>claude</code>. Hooks
      below only apply to Copilot.
    </div>
    <form [syForm]="ide" [send]="saveIde">
      <sy-field label="WebStorm MCP server URL (for database access)">
        <div class="bar">
          <input syControl class="w sp" placeholder="http://127.0.0.1:64342/stream" [formField]="ide.ideMcpUrl" />
          <button type="submit" class="out">Save</button>
        </div>
      </sy-field>
    </form>
    <div class="sub">
      In WebStorm: Settings | Tools | MCP Server, enable it, then use Copy HTTP Stream Config and paste the URL here.
      The agent can then use the IDE's database tools on tasks that ask for them. The server also offers terminal and
      file tools; turn those off under Exposed Tools if you only want the database ones.
    </div>
    <div class="k">Status hooks</div>
    <div class="sub">
      Hooks let Copilot tell Switchyard when it is working or waiting. Without them Switchyard watches the worktrees for
      changes, which is less precise. Nothing is written until you click Enable.
    </div>
    @if (hooks()?.disabledBySettings) {
      <div class="err" role="alert">
        Copilot has hooks disabled in its settings (disableAllHooks), so these will not run.
      </div>
    }
    <div class="mu">
      Copilot config file: <code>{{ hooks()?.configFile }}</code>
    </div>
    @if (files().length) {
      @for (f of files(); track f.path) {
        <div class="mu file">{{ f.path }}</div>
        <pre>{{ f.content }}</pre>
      }
    }
    <div class="bar hooks">
      <button class="out" (click)="preview()">Show files</button><span class="sp"></span>
      @if (hooks()?.installed) {
        <button class="dng" (click)="toggle('hooksUninstall')">Uninstall hooks</button>
      } @else {
        <button class="pri" (click)="toggle('hooksInstall')">Enable status hooks</button>
      }
    </div>
    <div class="bar buttons"><span class="sp"></span><button (click)="shell.dismiss()">Close</button></div>
  </sy-dialog-shell>`,
  styleUrl: '../../shared/ui/dialog-form.css',
  styles: `
    .file {
      margin-top: 8px;
    }
    .hooks {
      margin-top: 10px;
    }
  `,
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
  protected readonly themes = THEMES.map((t) => ({ id: t.id, label: t.name, note: t.tip, swatch: t.swatch }));
  protected readonly files = signal<HookFileDto[]>([]);
  protected readonly hooks = computed(() => this.app.state()?.hooks);
  toolViewTip() {
    return TOOL_VIEWS.find((v) => v[0] === this.preferences.toolView())?.[2] ?? '';
  }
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
  protected readonly ide = form(signal({ ideMcpUrl: this.saved().ideMcpUrl }), (p) =>
    pattern(p.ideMcpUrl, /^\s*(https?:\/\/.*)?$/i, { message: 'The address must start with http:// or https://.' }),
  );
  protected readonly unsaved = computed(() => {
    const typed = { ...this.copilot().value(), ...this.claude().value(), ...this.ide().value() };
    const saved = this.saved();
    return (Object.keys(typed) as (keyof Commands)[]).some((k) => typed[k].trim() !== saved[k].trim());
  });

  protected readonly saveCopilot = () => this.save(this.copilot().value(), this.copilot.copilotExe);
  protected readonly saveClaude = () => this.save(this.claude().value());
  protected readonly saveIde = () => this.save(this.ide().value(), this.ide.ideMcpUrl);

  private async save(some: Partial<Commands>, field?: FieldTree<string>): Promise<SendResult> {
    try {
      await this.bridge.call('setSettings', some);
      this.saved.update((all) => ({ ...all, ...some }));
      this.notifications.info('Saved.');
    } catch (e) {
      return this.failed(e, field);
    }
  }
  async preview() {
    this.files.set((await this.requests.run('hooksPreview', {})) ?? []);
  }
  async toggle(type: 'hooksInstall' | 'hooksUninstall') {
    await this.requests.run(type, {}, type === 'hooksInstall' ? 'Hooks installed.' : 'Hooks removed.');
    const s = await this.requests.run('getState', {});
    if (s) this.app.receive(s);
  }
}
