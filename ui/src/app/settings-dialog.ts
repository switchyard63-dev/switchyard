import { Component, inject, signal } from '@angular/core';
import { DialogShell } from './dialog-shell';
import { Store } from './store';
import { THEMES } from './themes';
import { TOOL_VIEWS } from './tool-rows';
import { HookFileDto } from './types';

@Component({
  selector: 'sy-settings-dialog',
  imports: [DialogShell],
  template: `<sy-dialog-shell #shell heading="Settings" [unsaved]="unsaved()" (closed)="closed()">
    <div class="k">Theme</div>
    <div class="themes" role="radiogroup" aria-label="Theme">
      @for (t of themes; track t.id) {
        <button
          class="theme-c"
          role="radio"
          [class.on]="store.theme() === t.id"
          [attr.aria-checked]="store.theme() === t.id"
          (click)="store.setTheme(t.id)"
        >
          <span class="theme-sw">
            @for (c of t.swatch; track $index) {
              <i [style.background]="c"></i>
            }
          </span>
          <b>{{ t.name }}</b><span class="mu">{{ t.tip }}</span>
        </button>
      }
    </div>
    <div class="k">Commands in chat</div>
    <div class="bar">
      <span class="ps-seg" role="group" aria-label="Command view">
        @for (v of toolViews; track v[0]) {
          <button [class.on]="store.toolView() === v[0]" (click)="store.setToolView(v[0])">{{ v[1] }}</button>
        }
      </span>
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
      <div class="err">Copilot has hooks disabled in its settings (disableAllHooks), so these will not run.</div>
    }
    <div class="mu">
      Copilot config file: <code>{{ hooks()?.configFile }}</code>
    </div>
    @if (files().length) {
      @for (f of files(); track f.path) {
        <div class="mu" style="margin-top:8px">{{ f.path }}</div>
        <pre>{{ f.content }}</pre>
      }
    }
    <div class="bar" style="margin-top:10px">
      <button class="out" (click)="preview()">Show files</button><span class="sp"></span>
      @if (hooks()?.installed) {
        <button class="dng" (click)="toggle('hooksUninstall')">Uninstall hooks</button>
      } @else {
        <button class="pri" (click)="toggle('hooksInstall')">Enable status hooks</button>
      }
    </div>
    <div class="bar" style="margin-top:14px">
      <span class="sp"></span><button (click)="shell.dismiss()">Close</button>
    </div>
  </sy-dialog-shell>`,
})
export class SettingsDialog {
  readonly store = inject(Store);
  readonly toolViews = TOOL_VIEWS;
  readonly themes = THEMES;
  toolViewTip() {
    return TOOL_VIEWS.find((v) => v[0] === this.store.toolView())?.[2] ?? '';
  }
  claudeAcp = signal(this.store.state()?.hooks?.claudeAcp ?? '');
  claudeExe = signal(this.store.state()?.hooks?.claudeExe ?? 'claude');
  exe = signal(this.store.state()?.hooks?.copilotExe ?? 'copilot');
  ideMcpUrl = signal(this.store.state()?.hooks?.ideMcpUrl ?? '');
  files = signal<HookFileDto[]>([]);
  hooks() {
    return this.store.state()?.hooks;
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
  unsaved() {
    const typed = this.typed(),
      saved = this.saved();
    return (Object.keys(typed) as (keyof typeof typed)[]).some((k) => typed[k].trim() !== saved[k].trim());
  }
  private async saveSome(some: Partial<ReturnType<SettingsDialog['typed']>>) {
    // undefined means it failed, and run() has said why.
    if ((await this.store.run('setSettings', some, 'Saved.')) !== undefined)
      this.saved.update((all) => ({ ...all, ...some }));
  }
  closed() {
    this.store.dialog.set(null);
  }
  saveMcp() {
    void this.saveSome({ ideMcpUrl: this.ideMcpUrl() });
  }
  saveClaude() {
    void this.saveSome({ claudeAcp: this.claudeAcp(), claudeExe: this.claudeExe() });
  }
  saveExe() {
    void this.saveSome({ copilotExe: this.exe() });
  }
  async preview() {
    this.files.set((await this.store.run('hooksPreview', {})) ?? []);
  }
  async toggle(type: 'hooksInstall' | 'hooksUninstall') {
    await this.store.run(type, {}, type === 'hooksInstall' ? 'Hooks installed.' : 'Hooks removed.');
    const s = await this.store.bridge.state();
    this.store.state.set(s);
  }
}
