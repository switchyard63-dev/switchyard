import { Component, computed, inject, signal } from '@angular/core';
import { Preferences } from '../../core/state/preferences';
import { DialogShell } from '../../shared/ui/dialog-shell';
import { Segmented } from '../../shared/ui/segmented';
import { AppStore } from '../../core/state/app-store';
import { Requests } from '../../core/state/requests';
import { Dialogs } from '../../core/state/dialogs';
import { THEMES } from '../../core/models/themes';
import { TOOL_VIEWS } from '../../core/models/tool-view';
import { HookFileDto } from '../../core/models/settings';

@Component({
  selector: 'sy-settings-dialog',
  imports: [DialogShell, Segmented],
  template: `<sy-dialog-shell #shell heading="Settings" [unsaved]="unsaved" (closed)="closed()">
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
    <label class="k" for="set-copilot">Copilot CLI command</label>
    <div class="bar">
      <input id="set-copilot" class="w sp" [value]="exe()" (input)="exe.set(val($event))" /><button
        class="out"
        (click)="saveExe()"
      >
        Save
      </button>
    </div>
    <label class="k" for="set-acp">Claude Code chat command (an ACP adapter)</label>
    <div class="bar">
      <input id="set-acp" class="w sp" [value]="claudeAcp()" (input)="claudeAcp.set(val($event))" /><button
        class="out"
        (click)="saveClaude()"
      >
        Save
      </button>
    </div>
    <label class="k" for="set-claude">Claude Code terminal command</label>
    <div class="bar">
      <input id="set-claude" class="w sp" [value]="claudeExe()" (input)="claudeExe.set(val($event))" />
    </div>
    <div class="sub">
      Claude Code needs the adapter package (the default runs it with npx) and a signed-in <code>claude</code>. Hooks
      below only apply to Copilot.
    </div>
    <label class="k" for="set-mcp">WebStorm MCP server URL (for database access)</label>
    <div class="bar">
      <input
        id="set-mcp"
        class="w sp"
        placeholder="http://127.0.0.1:64342/stream"
        [value]="ideMcpUrl()"
        (input)="ideMcpUrl.set(val($event))"
      /><button class="out" (click)="saveMcp()">Save</button>
    </div>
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
  private readonly dialogs = inject(Dialogs);
  protected readonly preferences = inject(Preferences);
  protected readonly toolViews = TOOL_VIEWS.map(([id, label]) => ({ id, label }));
  protected readonly themes = THEMES.map((t) => ({ id: t.id, label: t.name, note: t.tip, swatch: t.swatch }));
  toolViewTip() {
    return TOOL_VIEWS.find((v) => v[0] === this.preferences.toolView())?.[2] ?? '';
  }
  claudeAcp = signal(this.app.state()?.hooks?.claudeAcp ?? '');
  claudeExe = signal(this.app.state()?.hooks?.claudeExe ?? 'claude');
  exe = signal(this.app.state()?.hooks?.copilotExe ?? 'copilot');
  ideMcpUrl = signal(this.app.state()?.hooks?.ideMcpUrl ?? '');
  files = signal<HookFileDto[]>([]);
  hooks() {
    return this.app.state()?.hooks;
  }
  val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  /** What the plugin was last told, which is what counts as saved. Its own copy only arrives with the next state. */
  private readonly saved = signal(this.typed());
  private typed() {
    return {
      copilotExe: this.exe(),
      claudeAcp: this.claudeAcp(),
      claudeExe: this.claudeExe(),
      ideMcpUrl: this.ideMcpUrl(),
    };
  }
  readonly unsaved = computed(() => {
    const typed = this.typed(),
      saved = this.saved();
    return (Object.keys(typed) as (keyof typeof typed)[]).some((k) => typed[k].trim() !== saved[k].trim());
  });
  private async saveSome(some: Partial<ReturnType<SettingsDialog['typed']>>) {
    // undefined means it failed, and run() has said why.
    if ((await this.requests.run('setSettings', some, 'Saved.')) !== undefined)
      this.saved.update((all) => ({ ...all, ...some }));
  }
  closed() {
    this.dialogs.close();
  }
  saveMcp() {
    void this.saveSome({ ideMcpUrl: this.ideMcpUrl() }); // shows its own error
  }
  saveClaude() {
    void this.saveSome({ claudeAcp: this.claudeAcp(), claudeExe: this.claudeExe() }); // shows its own error
  }
  saveExe() {
    void this.saveSome({ copilotExe: this.exe() }); // shows its own error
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
