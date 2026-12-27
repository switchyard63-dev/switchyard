import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Clock } from '../../core/state/clock';
import { ChatDraft, DraftStore } from '../../core/state/draft-store';
import { Notifications } from '../../core/state/notifications';
import { Preferences } from '../../core/state/preferences';
import { LayoutStore } from '../../core/state/layout-store';
import { Requests } from '../../core/state/requests';
import { ChatStore } from '../../core/state/chat-store';
import { MessageQueue } from '../../core/state/message-queue';
import { PinStore } from '../../core/state/pin-store';
import { ImagePreview } from '../../shared/ui/image-preview';
import { MdView } from '../../shared/markdown/md-view';
import { OptionPicker } from '../../shared/ui/option-picker';
import { ElapsedPipe } from '../../shared/format/duration';
import { MoneyPipe, money } from '../../shared/format/money';
import { TokensPipe, tokens } from '../../shared/format/tokens';
import { ICON, LABEL, ChipKind, Run, Row, counts, failedCount, groupRows, needsYou, summarise } from './tool-rows';
import { ChatItemDto, ChatSubject, PermissionOption, SideDto } from '../../core/models/chat';
import { ModelOpt } from '../../core/models/model-catalog';

interface SlashCmd {
  name: string;
  description: string;
  hint: string;
  local?: boolean;
}
/** Things the agents' own terminal UIs do that Switchyard can do for them, so the menu is not missing the basics. */
const LOCAL_COMMANDS: SlashCmd[] = [
  { name: 'model', description: 'Pick the model (opens the Models tab)', hint: '', local: true },
  { name: 'effort', description: 'Set how hard the agent thinks (opens the Models tab)', hint: '', local: true },
  { name: 'clear', description: 'Start a new conversation', hint: '', local: true },
  { name: 'context', description: 'Show model, context and token use', hint: '', local: true },
  {
    name: 'terminal',
    description: 'Continue in the IDE terminal, where every CLI command works',
    hint: '',
    local: true,
  },
];

/** The same set with [key] added, or taken out if it was there. */
function flip(set: ReadonlySet<string>, key: string): Set<string> {
  const n = new Set(set);
  if (!n.delete(key)) n.add(key);
  return n;
}

@Component({
  selector: 'sy-chat',
  host: {
    style: 'display:flex;flex-direction:column;flex:1;min-width:0;min-height:0',
    '(dragover)': 'over($event)',
    '(dragleave)': 'leave($event)',
    '(drop)': 'drop($event)',
  },
  template: `
    <div class="feed" #feed [class.tv-classic]="toolView() === 'classic'" (scroll)="onScroll()">
      @if (task().inTerminal) {
        <div class="idle">
          <h2>The agent is running in the IDE terminal</h2>
          <div class="mu">
            Chat is paused while the terminal tab is open, so two agents don't edit the same worktree.
          </div>
          <div class="bar" style="margin-top:12px;justify-content:center">
            <button class="pri" (click)="start(false)">Back to chat</button>
          </div>
        </div>
      } @else if (!chat() || (chat()!.state === 'STOPPED' && !chat()!.items.length)) {
        <div class="idle">
          <h2>Agent is not running</h2>
          <div class="mu">
            @if (task().ghost) {
              This ghost chat has ended. Close it and start a new one.
            } @else {
              {{ task().agentLabel }} starts in the primary repo and works on the other worktrees too. Your earlier
              session is picked up if the agent can resume it.
            }
          </div>
          @if (task().status !== 'DONE') {
            <div class="bar" style="margin-top:12px;justify-content:center">
              @if (!task().ghost) {
                <button class="pri" (click)="start(false)">Start agent</button>
              }
              @if (!task().ghost) {
                <button class="out" (click)="start(true)">New session</button>
              }
            </div>
          }
        </div>
      }
      @for (row of rows(); track row.key) {
        @if (row.run; as run) {
          <ng-container [ngTemplateOutlet]="runTpl" [ngTemplateOutletContext]="{ run: run, last: row.last }" />
        } @else {
          <ng-container [ngTemplateOutlet]="itemTpl" [ngTemplateOutletContext]="{ it: row.it }" />
        }
      }
      @for (p of pins.pins()[task().id] ?? []; track p.id) {
        <div class="sctx" [class.sent]="p.sent">
          <div>
            <b>⑂ Context from a side thread</b
            ><span class="mu"> · {{ p.sent ? 'sent with your last message' : 'goes with your next message' }}</span>
          </div>
          <div class="mu">Q: {{ p.q }}</div>
          <div>{{ headOf(p.a) }}</div>
          @if (!p.sent) {
            <button class="ghost" (click)="pins.unpin(task().id, p.id)">Remove</button>
          }
        </div>
      }
      @if (chat()?.state === 'WORKING' || chat()?.state === 'STARTING') {
        <div class="working">
          <span class="spin"></span
          >{{
            chat()!.state === 'STARTING'
              ? 'Starting ' + task().agentLabel + '…'
              : 'Working for ' + (chat()!.turnStartedAt | elapsed: now())
          }}
        </div>
      }
      @if (chat()?.state === 'ERROR') {
        <!-- White space shows here, so Prettier must not add any around the text. -->
        <!-- display: inline -->
        <div class="errbox"
          >{{ chat()!.error }}
          @if (!task().ghost) {
            <div class="bar" style="margin-top:8px">
              <button class="out" (click)="start(false)">Restart agent</button>
            </div>
          }
        </div>
      }
    </div>

    @if (zoom(); as z) {
      <sy-image-preview [url]="z" (closed)="zoom.set(null)" />
    }
    @if (dragging()) {
      <div class="dropzone">Drop images or text files to add them to your message</div>
    }
    <div class="composer">
      <div class="pbox2">
        @if (pastes().length) {
          <div class="pastes">
            @for (p of pastes(); track p.id) {
              <div class="pst">
                <div class="ph">
                  <span>📋</span><b>{{ p.name }}</b
                  ><span class="mu"
                    >{{ p.lines }} lines ·
                    {{ p.text.length > 9999 ? (p.text.length / 1000).toFixed(0) + 'k' : p.text.length }} chars</span
                  ><span class="sp"></span>
                  <button class="ghost" (click)="keep({ peek: peek() === p.id ? null : p.id })">
                    {{ peek() === p.id ? 'Hide' : 'View' }}
                  </button>
                  <button class="ghost" title="Remove" (click)="removePaste(p.id)">×</button>
                </div>
                @if (peek() === p.id) {
                  <pre class="pbody">{{ p.text }}</pre>
                }
              </div>
            }
          </div>
        }
        @if (files().length) {
          <div class="atts">
            @for (f of files(); track f.id) {
              <div class="att">
                @if (f.mime.startsWith('image/')) {
                  <img [src]="f.url" [alt]="f.name" />
                } @else {
                  <span class="fic">📄</span>
                }
                <span class="mu">{{ f.name }}</span><button class="ghost" title="Remove" (click)="removeFile(f.id)">
                  ×
                </button>
              </div>
            }
          </div>
        }
        @if (slash().length) {
          <div class="slash">
            @for (c of slash(); track c.name; let i = $index) {
              <button [class.on]="i === sel()" (mousedown)="$event.preventDefault(); pick(c)">
                <span class="mono">/{{ c.name }}</span
                ><span class="mu">{{ c.hint ? c.hint + ' · ' : '' }}{{ c.description }}</span>
                @if (c.local) {
                  <i class="tag">Switchyard</i>
                }
              </button>
            }
            <div class="slash-note">
              Commands the agent does not advertise here (for example /resume, /mcp, /theme) only work in the terminal.
              Type /terminal to switch.
            </div>
          </div>
        }
        @if (queued().length) {
          <div class="queue">
            @for (m of queued(); track m.id; let i = $index) {
              <div class="qm">
                <span class="qn">{{ i === 0 ? 'Next' : 'Queued' }}</span><span class="qt" [title]="m.text">{{
                  m.text || '📎 ' + m.images.length + ' image' + (m.images.length === 1 ? '' : 's')
                }}</span>
                <button
                  class="ghost"
                  title="Stop the agent's current turn and send this next"
                  (click)="messages.sendNow(task().id, m.id)"
                >
                  Send now
                </button>
                <button class="ghost" title="Remove from the queue" (click)="messages.unqueue(task().id, m.id)">
                  ×
                </button>
              </div>
            }
          </div>
        }
        <textarea
          #box
          rows="1"
          [disabled]="!canType()"
          [value]="draft()"
          (input)="typed(box)"
          (keyup)="syncCaret(box)"
          (click)="syncCaret(box)"
          (keydown)="keydown($event)"
          (paste)="paste($event)"
          placeholder="{{ placeholder() }}"
        ></textarea>
        <div class="pf2">
          <span class="meta"
            ><span class="mu">{{ task().agentLabel }}</span>
            @if (usage(); as u) {
              <span class="pks">
                @if (u.models?.length) {
                  <sy-pick
                    [options]="u.models!"
                    [value]="u.modelId"
                    [fallback]="u.model ?? 'Model'"
                    [disabled]="busy()"
                    label="Model"
                    title="Switch model. Applies from your next message."
                    (picked)="setModel($event)"
                  />
                } @else if (u.model) {
                  <span class="chip" title="Model reported by the agent">{{ u.model }}</span>
                }
                @if (u.efforts?.length) {
                  <sy-pick
                    [options]="u.efforts!"
                    [value]="u.effortId"
                    fallback="Effort"
                    [disabled]="busy()"
                    label="Effort"
                    title="Effort: how hard the agent thinks. Applies from your next message."
                    (picked)="setEffort($event.id)"
                  />
                }
              </span>
              @if (ctxPct() !== null) {
                <span
                  class="ctx"
                  [class.hot]="ctxPct()! >= 80"
                  [title]="
                    'Context window: ' + (u.contextUsed! | tokens) + ' of ' + (u.contextSize! | tokens) + ' tokens used'
                  "
                  ><i><b [style.width.%]="ctxPct()"></b></i>{{ ctxPct() }}% of {{ u.contextSize! | tokens }}</span
                >
              } @else if (u.contextUsed) {
                <span class="mu" title="Context tokens in use">{{ u.contextUsed | tokens }} ctx</span>
              }
              @if (u.totalTokens) {
                <span
                  class="mu"
                  [title]="
                    'This session: ' + (u.inputTokens ?? 0 | tokens) + ' in, ' + (u.outputTokens ?? 0 | tokens) + ' out'
                  "
                  >{{ u.totalTokens | tokens }} tokens</span
                >
              }
              @if (u.cost !== undefined) {
                <span class="mu" title="Cost reported by the agent">{{ u.cost | money: u.currency }}</span>
              }
            }
          </span>
          <span class="sp"></span>
          <button
            class="ghost"
            title="Attach any files (or drop or paste them)"
            [disabled]="!canType()"
            (click)="picker.click()"
          >
            Attach
          </button>
          <input #picker type="file" multiple hidden (change)="pickFiles($event)" />
          @if (busy()) {
            @if (canSend()) {
              <button
                class="pri send"
                (click)="send()"
                title="Add to the queue (Enter). It is sent when the agent is ready."
              >
                Queue
              </button>
            }
            <button class="out" (click)="cancel()">Stop</button>
          } @else {
            <button class="pri send" [disabled]="!canSend()" (click)="send()" title="Send (Enter)">Send</button>
          }
        </div>
      </div>
    </div>

    <ng-template #itemTpl let-it="it">
      @switch (it.kind) {
        @case ('user') {
          @if (stopped(it.text)) {
            <div class="intr"><span class="ic">■</span>Stopped by you</div>
          } @else {
            @let m = parts(it.text);
            <div class="umsg">
              <div>
                @if (m.thumbs.length) {
                  <div class="thumbs">
                    @for (t of m.thumbs; track $index) {
                      @if (t.url) {
                        <button type="button" class="th" [title]="t.name" (click)="zoom.set(t.url)">
                          <img [src]="t.url" [alt]="t.name" />
                        </button>
                      } @else {
                        <a class="th nf" [title]="'Open ' + t.name" (click)="openAtt(t.name)"
                          >{{ icon(t.name) }} {{ t.name }}</a
                        >
                      }
                    }
                  </div>
                }
                @if (m.text) {
                  <div>{{ m.text }}</div>
                }
                @for (b of m.blocks; track b.key) {
                  <div class="pst in">
                    <div class="ph">
                      <span>📋</span><b>{{ b.name }}</b
                      ><span class="mu">{{ b.lines }} lines</span><span class="sp"></span>
                      <!-- White space shows here, so Prettier must not add any around the text. -->
                      <!-- display: inline -->
                      <button class="ghost" (click)="toggleBlock(it.id + b.key)">{{
                        opened().has(it.id + b.key) ? 'Collapse' : 'Expand'
                      }}</button>
                    </div>
                    @if (opened().has(it.id + b.key)) {
                      <pre class="pbody">{{ b.body }}</pre>
                    }
                  </div>
                }
              </div>
            </div>
          }
        }
        @case ('agent') {
          <div class="amsg" [class.sel]="thOpen().has(it.id)">
            @if (canBranch()) {
              <div class="act">
                <button
                  class="ghost thbtn"
                  title="Ask in thread: ask about this message without touching the main chat"
                  aria-label="Ask in thread"
                  (click)="openThread(it.id)"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <circle cx="4" cy="3.5" r="1.6" />
                    <circle cx="4" cy="12.5" r="1.6" />
                    <circle cx="12" cy="6.5" r="1.6" />
                    <path d="M4 5.1v5.8M12 8.1c0 2.4-2.4 2.9-8 3.6" />
                  </svg>
                  @if (side(it.id)) {
                    <span class="thn">{{ qCount(side(it.id)!) }}</span>
                  }
                </button>
              </div>
            }
            <sy-md [text]="it.text" (linkClicked)="openLink($event)" />
          </div>
          <ng-container [ngTemplateOutlet]="thread" [ngTemplateOutletContext]="{ it: it, sd: side(it.id) }" />
        }
        @case ('thought') {
          <button class="thought" (click)="toggle(it.id)">
            {{ open().has(it.id) ? it.text : 'Thinking… ' + preview(it.text) }}
          </button>
        }
        @case ('plan') {
          <div class="plan">
            @for (e of it.entries; track $index) {
              <div class="pl-row" [class.done]="e.status === 'completed'">
                <span class="box">{{ e.status === 'completed' ? '✓' : e.status === 'in_progress' ? '…' : '' }}</span>{{
                  e.content
                }}
              </div>
            }
          </div>
        }
        @case ('notice') {
          @if (stopped(it.text)) {
            <div class="intr"><span class="ic">■</span>Stopped by you</div>
          } @else {
            <div class="notice">{{ it.text }}</div>
          }
        }
        @case ('tool') {
          <ng-container [ngTemplateOutlet]="toolTpl" [ngTemplateOutletContext]="{ it: it }" />
        }
      }
    </ng-template>
    <ng-template #toolTpl let-it="it">
      <div class="tool" [class.asks]="!!it.permission">
        <button class="trow2" (click)="toggle(it.id)" [disabled]="!it.output && !it.diffs.length">
          <span class="ts" [class]="'ts ' + it.status"></span>
          <span class="tt">{{ it.title || it.toolKind }}</span>
          @for (d of it.diffs; track d.path) {
            <span class="pl">+{{ d.added }}</span
            ><span class="mi">-{{ d.removed }}</span>
          }
        </button>
        @for (d of it.diffs; track d.path) {
          <div class="diff">
            <div class="dh">
              <span class="dp" [title]="d.path">{{ base(d.path) }}</span>
              <button class="ghost" title="Open this file in the editor at the changed line" (click)="openFile(d)">
                Open at line {{ d.line || 1 }}
              </button>
              <button class="ghost" title="Tell the agent what to change here" (click)="toggleCmt(it.id + d.path)">
                Comment
              </button>
            </div>
            @if (cmt()?.key === it.id + d.path) {
              <div class="cmtbox">
                <textarea
                  #cb
                  rows="2"
                  [value]="cmt()!.text"
                  (input)="keep({ comment: { key: it.id + d.path, text: cb.value } })"
                  placeholder="What should the agent change here? Ctrl+Enter sends."
                  (keydown)="cmtKey($event, d, cb.value)"
                ></textarea>
                <button class="pri" (click)="sendCmt(d, cb.value)">Send to agent</button>
              </div>
            }
            @for (l of shown(it, d.lines); track $index) {
              <!-- White space shows here, so Prettier must not add any around the text. -->
              <!-- display: inline -->
              <div [class]="'dl ' + (l.t === '+' ? 'add' : l.t === '-' ? 'del' : '')"
                ><span class="sg">{{ l.t }}</span
                >{{ l.text }}</div
              >
            }
            @if (d.lines.length > 12 && !open().has(it.id)) {
              <button class="ghost more" (click)="toggle(it.id)">Show {{ d.lines.length - 12 }} more lines</button>
            }
          </div>
        }
        @if (it.output && open().has(it.id)) {
          <pre class="codeblk">{{ it.output }}</pre>
        }
        @if (it.permission; as perm) {
          <div class="perm">
            <span class="mu">{{ task().agentLabel }} wants to run this.</span>
            @for (o of perm.options; track o.optionId) {
              <button [class]="isAllow(o) ? 'pri' : 'out'" (click)="answer(perm.requestId, o.optionId)">
                {{ o.name }}
              </button>
            }
          </div>
        }
      </div>
    </ng-template>
    <ng-template #stepTpl let-s="s">
      <div class="stp" [class.fail]="s.it.status === 'failed'">
        <button class="stpb" (click)="toggle(s.it.id)" [title]="s.raw">
          @if (s.it.status !== 'completed') {
            <span [class]="'ts ' + s.it.status"></span>
          }
          <span [class]="'sic k-' + s.k">{{ kindIcon(s.k) }}</span>
          <span class="sv">{{ s.verb }}</span><span class="stg">{{ s.target }}</span>
          @for (d of s.it.diffs; track d.path) {
            <span class="pl">+{{ d.added }}</span
            ><span class="mi">-{{ d.removed }}</span>
          }
        </button>
        @if (open().has(s.it.id) || s.it.permission) {
          <div class="stpd"><ng-container [ngTemplateOutlet]="toolTpl" [ngTemplateOutletContext]="{ it: s.it }" /></div>
        }
      </div>
    </ng-template>
    <ng-template #thoughtTpl let-it="it">
      <button class="thought" (click)="toggle(it.id)">
        {{ open().has(it.id) ? it.text : 'Thinking… ' + preview(it.text) }}
      </button>
    </ng-template>
    <ng-template #partsTpl let-run="run">
      @for (p of run.parts; track $index) {
        @if (p.step) {
          <ng-container [ngTemplateOutlet]="stepTpl" [ngTemplateOutletContext]="{ s: p.step }" />
        } @else {
          <ng-container [ngTemplateOutlet]="thoughtTpl" [ngTemplateOutletContext]="{ it: p.thought }" />
        }
      }
    </ng-template>
    <ng-template #runTpl let-run="run" let-last="last">
      @switch (toolView()) {
        @case ('timeline') {
          <div class="ttl" [class.hasfail]="failed(run) > 0">
            <ng-container [ngTemplateOutlet]="partsTpl" [ngTemplateOutletContext]="{ run: run }" />
          </div>
        }
        @case ('chips') {
          <div class="tch">
            <div class="chips">
              @for (c of counts(run); track c.k) {
                <button
                  class="chip2"
                  [class.on]="chipSel()[run.key] === c.k"
                  [class]="'chip2 k-' + c.k + (chipSel()[run.key] === c.k ? ' on' : '')"
                  (click)="pickChip(run.key, c.k)"
                  [title]="'Show the ' + label(c.k).toLowerCase() + ' steps'"
                >
                  <span class="ci">{{ kindIcon(c.k) }}</span> {{ label(c.k) }} <b>{{ c.n }}</b>
                </button>
              }
              @if (failed(run); as f) {
                <span class="trf">{{ f }} failed</span>
              }
              <span class="mu">{{ run.steps.length }} steps</span>
            </div>
            @if (chipSel()[run.key]; as sel) {
              <div class="tcl">
                @for (p of run.parts; track $index) {
                  @if (p.step && p.step.k === sel) {
                    <ng-container [ngTemplateOutlet]="stepTpl" [ngTemplateOutletContext]="{ s: p.step }" />
                  } @else if (p.thought && sel === 'think') {
                    <ng-container [ngTemplateOutlet]="thoughtTpl" [ngTemplateOutletContext]="{ it: p.thought }" />
                  }
                }
              </div>
            }
            @for (s of run.steps; track s.it.id) {
              @if (s.it.permission && chipSel()[run.key] !== s.k) {
                <ng-container [ngTemplateOutlet]="stepTpl" [ngTemplateOutletContext]="{ s: s }" />
              }
            }
            @if (last && busy() && run.steps.length) {
              <div class="tnow">
                <span class="spin"></span>{{ run.steps[run.steps.length - 1].verb }}
                {{ run.steps[run.steps.length - 1].target }}
              </div>
            }
          </div>
        }
        @default {
          <div class="trun" [class.open]="runOpen(run, last)">
            <button class="trh" (click)="flipRun(run.key)">
              <span class="chev">›</span><span class="trs">{{ summarise(run) }}</span>
              @if (failed(run); as f) {
                <span class="trf">{{ f }} failed</span>
              }
              <span class="mu">{{ run.steps.length }} steps</span>
            </button>
            @if (runOpen(run, last)) {
              <div class="trb">
                <ng-container [ngTemplateOutlet]="partsTpl" [ngTemplateOutletContext]="{ run: run }" />
              </div>
            }
          </div>
        }
      }
    </ng-template>
    <ng-template #thread let-it="it" let-sd="sd">
      @if (thOpen().has(it.id)) {
        <div class="inl">
          @for (m of sd?.items ?? []; track m.id) {
            @if (m.kind === 'notice') {
              <div class="mu">{{ m.text }}</div>
            } @else {
              <div class="rep">
                <span class="who">{{ m.kind === 'user' ? 'You' : 'Agent' }}</span>
                <div class="rbody">
                  @if (m.kind === 'agent') {
                    <sy-md [text]="m.text" (linkClicked)="openLink($event)" />
                  } @else {
                    {{ m.text }}
                  }
                </div>
                @if (m.kind === 'agent') {
                  <button
                    class="ghost pin"
                    (click)="pinAnswer(it, sd, m)"
                    title="Add this question and answer to the main chat: it goes to the agent with your next message"
                  >
                    {{ pins.isPinned(task().id, it.id + ':' + m.id) ? 'In main ✓' : '↥ Pin to main' }}
                  </button>
                }
              </div>
            }
          }
          @if (sd && (sd.state === 'WORKING' || sd.state === 'STARTING')) {
            <div class="mu"><span class="spin"></span> ⑂ answering…</div>
          }
          @if (sd?.state === 'ERROR') {
            <div class="bad">{{ sd.error }}</div>
          }
          <div class="rrow">
            <input
              #reply
              [placeholder]="sd ? 'Reply in thread…' : 'Ask about this message…'"
              [value]="thDraft()[it.id] ?? ''"
              (input)="setTh(it.id, reply.value)"
              (keydown.enter)="askThread(it.id)"
            />
            @if (thMenu() === it.id) {
              <button
                class="out"
                title="Each question with the start of its answer"
                (click)="exportThread(it, sd, 'short')"
              >
                Short summary
              </button>
              <button class="out" title="Each question with its whole answer" (click)="exportThread(it, sd, 'whole')">
                Whole thread
              </button>
            } @else {
              <button
                class="out"
                [disabled]="!hasAnswer(sd)"
                title="Put this thread into the main chat as context for the agent (sent with your next message)"
                (click)="keep({ threadMenu: it.id })"
              >
                Add to main ▾
              </button>
            }
            <button class="ghost" (click)="collapseThread(it.id)">Collapse</button>
            <button
              class="ghost dng"
              title="Close this thread and its read-only agent session"
              (click)="discardThread(it.id)"
            >
              Discard
            </button>
          </div>
        </div>
      } @else if (sd) {
        <div class="sum" (click)="openThread(it.id)">
          <span class="br">⑂ {{ qCount(sd) }} question{{ qCount(sd) > 1 ? 's' : '' }}</span
          ><span class="mu">Last: {{ headOf(lastAnswer(sd)) }}</span
          ><span class="br">Expand</span>
        </div>
      }
    </ng-template>
  `,
  imports: [NgTemplateOutlet, OptionPicker, MdView, ImagePreview, ElapsedPipe, MoneyPipe, TokensPipe],
})
export class Chat {
  private readonly requests = inject(Requests);
  private readonly chats = inject(ChatStore);
  protected readonly messages = inject(MessageQueue);
  protected readonly pins = inject(PinStore);
  private readonly layout = inject(LayoutStore);
  private readonly notifications = inject(Notifications);
  private readonly host = inject(ElementRef);
  readonly task = input.required<ChatSubject>();
  /** The ID on its own: a state push replaces the Task object many times a second, and per-Task state must not reset with it. */
  private readonly taskId = computed(() => this.task().id);
  private readonly drafts = inject(DraftStore);
  /** What is typed, attached and opened in this chat. It belongs to the Task, so it is swapped when the Task changes. */
  private readonly mine = computed(() => this.drafts.of(this.task().id));
  keep(part: Partial<ChatDraft>) {
    this.drafts.change(this.task().id, () => part);
  }
  readonly draft = computed(() => this.mine().text);
  readonly open = computed(() => this.mine().open);
  readonly now = inject(Clock).everySecond(() => this.chat()?.state === 'WORKING');
  private readonly feed = viewChild<ElementRef<HTMLElement>>('feed');
  private stick = true;

  /** How runs of tool calls are drawn. Chosen in Settings. */
  readonly toolView = inject(Preferences).toolView;
  readonly rows = computed<Row[]>(() =>
    this.toolView() === 'classic'
      ? this.items().map((it, i, a) => ({ key: it.id, it, last: i === a.length - 1 }))
      : groupRows(this.items()),
  );
  readonly counts = counts;
  readonly summarise = summarise;
  readonly failed = failedCount;
  kindIcon(k: ChipKind) {
    return ICON[k];
  }
  label(k: ChipKind) {
    return LABEL[k];
  }
  /** A run is open by default while it is the one being worked on, or when it needs you or has a failure; clicking its header flips that. */
  private readonly flipped = computed(() => this.mine().flipped);
  runOpen(run: Run, last: boolean) {
    const auto = (last && this.busy()) || needsYou(run) || failedCount(run) > 0;
    return auto !== this.flipped().has(run.key);
  }
  flipRun(key: string) {
    this.keep({ flipped: flip(this.flipped(), key) });
  }
  readonly chipSel = computed(() => this.mine().chips);
  pickChip(key: string, k: string) {
    this.keep({ chips: { ...this.chipSel(), [key]: this.chipSel()[key] === k ? '' : k } });
  }

  readonly chat = () => this.chats.of(this.task().id);

  constructor() {
    effect(() => {
      const id = this.task().id;
      for (const it of this.items())
        if (it.kind === 'user') for (const n of this.attNames(it.text)) void this.chats.wantThumb(id, n); // shows its own error
    });
    effect(() => {
      const id = this.task().id;
      if (!this.chats.of(id)) void this.chats.load(id); // shows its own error
    });
    // Open task, start its agent: the model and effort pickers only exist once the agent has reported them.
    effect(() => {
      const t = this.task(),
        c = this.chats.of(t.id);
      if (!c || t.ghost || t.status === 'DONE' || t.inTerminal || this.autoStarted.has(t.id)) return;
      if (c.state === 'STOPPED' && !c.items.length) {
        this.autoStarted.add(t.id);
        void this.start(false); // shows its own error
      }
    });
    effect(() => {
      const c = this.chat();
      // follow new content unless the reader scrolled up
      if (c && this.stick) setTimeout(() => this.scrollDown());
    });
    // Keeps the box the right height whenever the text changes, also when it is cleared after sending (it used to stay tall until the next keystroke).
    afterRenderEffect(() => {
      this.draft();
      const el = this.box()?.nativeElement;
      if (el) this.grow(el);
    });
  }

  busy() {
    const s = this.chat()?.state;
    return s === 'WORKING' || s === 'WAITING' || s === 'STARTING';
  }
  /** Items worth drawing: empty thoughts, empty messages and tool calls with nothing to show only add blank gaps. */
  items(): ChatItemDto[] {
    return (this.chat()?.items ?? []).filter((it) => {
      if (it.kind === 'thought' || it.kind === 'agent') return it.text.trim().length > 0;
      if (it.kind === 'tool') return !!(it.title || it.toolKind || it.diffs.length || it.output || it.permission);
      return true;
    });
  }
  readonly files = computed(() => this.mine().files);
  readonly dragging = signal(false);

  over(e: DragEvent) {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    this.dragging.set(true);
  }
  leave(e: DragEvent) {
    const host = e.currentTarget as HTMLElement;
    if (!e.relatedTarget || !host.contains(e.relatedTarget as Node)) this.dragging.set(false);
  }
  drop(e: DragEvent) {
    e.preventDefault();
    this.dragging.set(false);
    this.addFiles([...(e.dataTransfer?.files ?? [])]);
  }
  paste(e: ClipboardEvent) {
    const imgs = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (imgs.length) {
      e.preventDefault();
      this.addFiles(imgs);
      return;
    }
    const t = e.clipboardData?.getData('text/plain') ?? '';
    if (t.length > 1200 || t.split('\n').length > 12) {
      e.preventDefault();
      this.drafts.addPaste(this.task().id, 'Pasted text', t);
    }
  }
  pickFiles(e: Event) {
    const input = e.target as HTMLInputElement;
    this.addFiles([...(input.files ?? [])]);
    input.value = '';
  }
  removeFile(id: number) {
    this.keep({ files: this.files().filter((f) => f.id !== id) });
  }
  isText(f: File) {
    return (
      f.type.startsWith('text/') ||
      /\.(txt|md|json|ya?ml|xml|csv|log|ts|tsx|js|jsx|mjs|cs|csproj|sln|kt|kts|java|py|rb|go|rs|c|h|cpp|hpp|css|scss|html|sql|sh|ps1|bat|toml|ini|env|gradle|properties)$/i.test(
        f.name,
      )
    );
  }
  /** A text or code file is pasted into the message as a fenced block; any other file is attached and saved on disk for the agent. */
  private addText(chatId: string, f: File) {
    const r = new FileReader();
    r.onload = () => this.drafts.addPaste(chatId, 'File ' + f.name, String(r.result));
    r.readAsText(f);
  }
  private addFiles(list: File[]) {
    const chatId = this.task().id; // the Task can change while a file is being read
    for (const f of list) {
      if (!f.type.startsWith('image/') && this.isText(f) && f.size <= 200 * 1024) {
        this.addText(chatId, f);
        continue;
      }
      if (f.size > 8 * 1024 * 1024) {
        this.notifications.error(f.name + ' is larger than 8 MB.');
        continue;
      }
      if (this.files().length >= 6) {
        this.notifications.error('At most 6 files per message.');
        break;
      }
      const r = new FileReader();
      r.onload = () =>
        this.drafts.addFile(chatId, {
          name: f.name || 'pasted-image.png',
          mime: f.type || 'application/octet-stream',
          url: String(r.result),
        });
      r.readAsDataURL(f);
    }
  }

  readonly usage = computed(() => {
    const u = this.chat()?.usage;
    return u && Object.keys(u).length ? u : null;
  });
  async setModel(m: ModelOpt) {
    const taskId = this.task().id;
    await this.requests.run('chatSetModel', { taskId, modelId: m.id }, 'Switched to ' + m.name);
    await this.chats.load(taskId);
  }
  async setEffort(value: string) {
    const e = this.usage()?.efforts?.find((x) => x.id === value);
    await this.requests.run('chatSetEffort', { taskId: this.task().id, value }, 'Effort set to ' + (e?.name ?? value));
  }
  readonly ctxPct = computed(() => {
    const u = this.usage();
    return u?.contextUsed != null && u.contextSize
      ? Math.min(100, Math.round((u.contextUsed / u.contextSize) * 100))
      : null;
  });

  readonly queued = computed(() => this.messages.queue()[this.task().id] ?? []);
  readonly sel = linkedSignal({ source: this.taskId, computation: () => 0 });
  /** Where the text cursor is, so a "/command" can be completed anywhere in the message, not only at its start. */
  readonly caret = linkedSignal({ source: this.taskId, computation: () => untracked(this.draft).length });
  /** Start of a "/word" whose menu was closed with Escape. Typing again opens it. */
  private readonly slashOff = linkedSignal({ source: this.taskId, computation: () => -1 });
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  syncCaret(el: HTMLTextAreaElement) {
    if (el.value !== this.draft()) return; // the box has not caught up with a change made in code yet: its cursor is stale
    this.caret.set(el.selectionStart ?? el.value.length);
  }
  typed(el: HTMLTextAreaElement) {
    this.keep({ text: el.value });
    this.grow(el);
    this.syncCaret(el);
    this.slashOff.set(-1);
  }
  /** The "/word" being typed at the cursor: at the start of the message or after a space or line break. */
  private slashToken(): { start: number; end: number; q: string } | null {
    const d = this.draft(),
      c = Math.min(this.caret(), d.length);
    const m = /(^|\s)\/([^\s/]*)$/.exec(d.slice(0, c));
    return m ? { start: c - m[2].length - 1, end: c, q: m[2] } : null;
  }
  /**
   * Commands matching the "/word" at the cursor. Works while the agent is busy (the message is queued) and in the middle of a message.
   * Switchyard's own commands do things (open a tab, start a new chat), so they are offered only when the whole message is that one command.
   */
  slash() {
    if (!this.canType()) return [];
    const t = this.slashToken();
    if (!t || t.start === this.slashOff()) return [];
    const whole = t.start === 0 && this.draft().slice(t.end).trim() === '';
    const q = t.q.toLowerCase();
    return this.allCommands()
      .filter((c) => (whole || !c.local) && c.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
  }
  /** What the agent advertises, plus Switchyard's own commands for the ones it does not (the agent's version wins on a name clash). */
  readonly allCommands = computed<SlashCmd[]>(() => {
    const agent: SlashCmd[] = this.chat()?.commands ?? [];
    const have = new Set(agent.map((c) => c.name.toLowerCase()));
    return [...agent, ...LOCAL_COMMANDS.filter((c) => !have.has(c.name))];
  });
  pick(c: SlashCmd) {
    if (c.local) {
      this.keep({ text: '' });
      this.runLocal(c.name);
      return;
    }
    const t = this.slashToken(),
      d = this.draft(),
      ins = '/' + c.name + ' ';
    const next = t ? d.slice(0, t.start) + ins + d.slice(t.end).replace(/^ /, '') : ins;
    const pos = (t ? t.start : 0) + ins.length;
    this.keep({ text: next });
    this.sel.set(0);
    this.caret.set(pos);
    setTimeout(() => {
      const el = this.box()?.nativeElement;
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }
  /** Runs a Switchyard command. Returns false when the text is not one. */
  private runLocal(name: string): boolean {
    const id = this.task().id;
    switch (name) {
      case 'model':
      case 'effort':
        if (this.task().ghost) {
          this.notifications.info('Use the model and effort pickers under the message box.');
          return true;
        }
        this.layout.requestSideTab(id, 'models');
        return true;
      case 'clear':
      case 'new':
        // While the agent is busy this waits in the queue and runs when it is ready, like any queued message.
        if (this.busy()) {
          this.messages.enqueue(id, '/' + name, []);
          this.notifications.info('Queued: a new conversation starts when the agent is ready.');
          return true;
        }
        void this.start(true); // shows its own error
        return true;
      case 'terminal':
        this.requests.tell('openTask', { taskId: id, mode: 'auto' });
        return true;
      case 'context':
      case 'usage': {
        const u = this.usage();
        this.notifications.info(
          u
            ? [
                u.model,
                this.ctxPct() !== null ? this.ctxPct() + '% of ' + tokens(u.contextSize!) + ' context' : '',
                u.totalTokens ? tokens(u.totalTokens) + ' tokens' : '',
                u.cost != null ? money(u.cost, u.currency) : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : 'The agent has not reported any usage yet.',
        );
        return true;
      }
    }
    return false;
  }
  canType() {
    return this.chat()?.state === 'READY' || this.busy();
  }
  canSend() {
    return (
      (this.chat()?.state === 'READY' || this.busy()) &&
      (this.draft().trim().length > 0 || this.files().length > 0 || this.pastes().length > 0)
    );
  }
  placeholder() {
    const s = this.chat()?.state;
    return s === 'READY'
      ? 'Ask anything…'
      : s === 'WORKING' || s === 'STARTING'
        ? 'The agent is working. Type to queue a message…'
        : s === 'WAITING'
          ? 'Waiting for your answer above. You can queue a message too'
          : 'Start the agent to chat';
  }
  preview(t: string) {
    return t.length > 80 ? t.slice(0, 80) + '…' : t;
  }
  isAllow(o: PermissionOption) {
    return o.kind.startsWith('allow');
  }
  shown(it: ChatItemDto, lines: { t: ' ' | '+' | '-'; text: string }[]) {
    return this.open().has(it.id) ? lines : lines.slice(0, 12);
  }

  toggle(id: string) {
    this.keep({ open: flip(this.open(), id) });
  }
  onScroll() {
    const el = this.feed()?.nativeElement;
    if (el) this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
  private scrollDown() {
    const el = this.feed()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }
  grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 180) + 'px';
  }
  keydown(e: KeyboardEvent) {
    const list = this.slash();
    if (list.length) {
      const i = Math.min(this.sel(), list.length - 1),
        t = this.slashToken();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.sel.set((i + 1) % list.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.sel.set((i - 1 + list.length) % list.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && t?.q.toLowerCase() !== list[i].name.toLowerCase())) {
        e.preventDefault();
        this.pick(list[i]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this.slashOff.set(t?.start ?? -1);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send(); // shows its own error
    }
  }

  async start(fresh: boolean) {
    if (this.task().ghost) return; // a ghost chat that has ended is closed, not restarted
    const taskId = this.task().id;
    await this.chats.start(taskId, fresh);
  }
  private readonly autoStarted = new Set<string>();
  readonly zoom = linkedSignal<string, string | null>({ source: this.taskId, computation: () => null });
  icon(n: string) {
    return /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(n) ? '🖼' : '📄';
  }
  openAtt(name: string) {
    this.requests.tell('openAttachment', { taskId: this.task().id, name });
  }
  readonly pastes = computed(() => this.mine().pastes);
  readonly peek = computed(() => this.mine().peek);
  readonly opened = computed(() => this.mine().blocks);
  toggleBlock(k: string) {
    this.keep({ blocks: flip(this.opened(), k) });
  }
  removePaste(id: number) {
    this.keep({ pastes: this.pastes().filter((p) => p.id !== id) });
  }
  private serialize(p: { name: string; text: string; lines: number }) {
    const fence = p.text.includes('```') ? '~~~~' : '```';
    return `${p.name} (${p.lines} lines):\n${fence}\n${p.text}\n${fence}`;
  }
  readonly cmt = computed(() => this.mine().comment);
  toggleCmt(key: string) {
    this.keep({ comment: this.cmt()?.key === key ? null : { key, text: '' } });
  }
  base(p: string) {
    return p.split(/[\\/]/).slice(-2).join('/');
  }
  /** In the system browser: following it here would replace the app. */
  protected openLink(url: string) {
    this.requests.tell('openLink', { url });
  }
  openFile(d: { path: string; line?: number }) {
    this.requests.tell('openFile', { taskId: this.task().id, path: d.path, line: d.line || 1 });
  }
  cmtKey(e: KeyboardEvent, d: { path: string; line?: number }, v: string) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void this.sendCmt(d, v); // shows its own error
    }
  }
  async sendCmt(d: { path: string; line?: number }, v: string) {
    const t = v.trim();
    if (!t) return;
    this.keep({ comment: null });
    const text = `Change request for ${d.path}${d.line ? ' (around line ' + d.line + ')' : ''}:\n${t}`;
    if (this.chat()?.state !== 'READY') {
      this.messages.enqueue(this.task().id, text, []);
      return;
    }
    await this.messages.send(this.task().id, text, []);
  }
  stopped(t: string) {
    return /^\s*\[Request interrupted[^\]]*\]\s*$/i.test(t);
  }
  /** Splits the "📎 name" lines Switchyard appends to a message into thumbnails of the images sent from this window. */
  private static readonly ATT = /\n*Attached (?:image )?files \(saved on disk\):\n((?:- .+(?:\n|$))+)/;
  /** Names of attachments in a message: the 📎 lines of a live message, or the saved paths an agent echoes back when a session is resumed. */
  attNames(t: string): string[] {
    const out: string[] = [];
    for (const m of t.matchAll(/^📎 (.+)$/gm)) out.push(m[1]);
    const a = Chat.ATT.exec(t);
    if (a)
      for (const l of a[1].split('\n')) {
        const p = /^- (.+)$/.exec(l)?.[1];
        if (p) {
          const base = p.split(/[\\/]/).pop()!;
          out.push(base.replace(/^\d+-/, ''));
        }
      }
    return [...new Set(out)];
  }
  parts(t0: string) {
    const t = t0
      .replace(Chat.ATT, '')
      .replace(/^Please look at the attached (?:image|file)s?\.$/, '')
      .trim();
    const names = this.attNames(t0);
    const lines = t.split('\n'),
      rest: string[] = [];
    const thumbs = names.map((n) => ({ name: n, url: this.chats.thumb(this.task().id, n) }));
    for (const l of lines) if (!/^📎 (.+)$/.test(l)) rest.push(l);
    const blocks: { key: string; name: string; lines: number; body: string }[] = [];
    const text = rest
      .join('\n')
      .replace(
        /(?:^|\n)(Pasted text|File [^\n]+?) \((\d+) lines\):\n(```|~~~~)\n([\s\S]*?)\n\3(?=\n|$)/g,
        (_m, name: string, n: string, _f: string, body: string) => {
          blocks.push({ key: '#' + blocks.length, name, lines: +n, body });
          return '';
        },
      )
      .trim();
    return { thumbs, text, blocks };
  }
  async send() {
    if (!this.canSend()) return;
    const typed = this.draft().trim();
    const text = [typed, ...this.pastes().map((p) => this.serialize(p))].filter(Boolean).join('\n\n');
    const word = /^\/(\S+)\s*$/.exec(text)?.[1]?.toLowerCase();
    if (
      word &&
      !this.files().length &&
      !this.pastes().length &&
      !(this.chat()?.commands ?? []).some((c) => c.name.toLowerCase() === word) &&
      this.runLocal(word)
    ) {
      this.keep({ text: '' });
      return;
    }
    for (const f of this.files()) if (f.mime.startsWith('image/')) this.chats.setThumb(this.task().id, f.name, f.url);
    const images = this.files().map((f) => ({ name: f.name, mime: f.mime, data: f.url.slice(f.url.indexOf(',') + 1) }));
    this.drafts.messageSent(this.task().id);
    this.stick = true;
    if (this.chat()?.state !== 'READY') {
      this.messages.enqueue(this.task().id, text, images);
      return;
    }
    await this.messages.send(this.task().id, text, images);
  }
  // ---- side threads (inline): a read-only agent session answers questions about one message ----
  readonly thOpen = computed(() => this.mine().threads);
  readonly thDraft = computed(() => this.mine().questions);
  readonly thMenu = computed(() => this.mine().threadMenu);
  hasAnswer(sd: SideDto | null) {
    return !!sd && sd.items.some((i) => i.kind === 'agent');
  }
  /** Pins every question and answer of a thread, as a short summary (the start of each answer) or whole. Pinned again, it replaces what was pinned before. */
  exportThread(anchor: ChatItemDto, sd: SideDto, mode: 'short' | 'whole') {
    const tid = this.task().id;
    sd.items.forEach((m, i) => {
      if (m.kind !== 'agent') return;
      const q = [...sd.items.slice(0, i)].reverse().find((x) => x.kind === 'user')?.text ?? '';
      const t = m.text.replace(/\s+/g, ' ').trim();
      this.pins.pin(tid, {
        id: anchor.id + ':' + m.id,
        anchorId: anchor.id,
        anchorText: anchor.text,
        q,
        a: mode === 'short' && t.length > 240 ? t.slice(0, 240) + '…' : mode === 'short' ? t : m.text,
      });
    });
    this.keep({ threadMenu: null });
  }
  canBranch() {
    const s = this.chat()?.state;
    return !this.task().ghost && !this.task().inTerminal && !!s && s !== 'STOPPED' && s !== 'ERROR';
  }
  side(id: string) {
    return this.chat()?.sides?.[id] ?? null;
  }
  qCount(sd: SideDto) {
    return sd.items.filter((i) => i.kind === 'user').length;
  }
  lastAnswer(sd: SideDto) {
    return [...sd.items].reverse().find((i) => i.kind === 'agent')?.text ?? '…';
  }
  headOf(t: string) {
    const s = t.replace(/\s+/g, ' ').trim();
    return s.length > 90 ? s.slice(0, 90) + '…' : s;
  }
  setTh(id: string, v: string, chatId = this.task().id) {
    this.drafts.change(chatId, (d) => ({ questions: { ...d.questions, [id]: v } }));
  }
  openThread(id: string) {
    this.keep({ threads: new Set(this.thOpen()).add(id) });
    setTimeout(
      () =>
        (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('.inl input').forEach((e) => {
          if (!e.value) e.focus();
        }),
      0,
    );
  }
  collapseThread(id: string) {
    this.keep({ threads: new Set([...this.thOpen()].filter((x) => x !== id)) });
  }
  async discardThread(id: string) {
    this.collapseThread(id);
    await this.requests.run('sideClose', { taskId: this.task().id, anchorId: id });
  }
  async askThread(id: string) {
    const text = (this.thDraft()[id] ?? '').trim();
    if (!text) return;
    const chatId = this.task().id;
    this.setTh(id, '');
    const r = await this.requests.run('sideAsk', { taskId: chatId, anchorId: id, text });
    if (r === undefined) this.setTh(id, text, chatId); // refused (still answering, agent stopped): keep what was typed
  }
  pinAnswer(anchor: ChatItemDto, sd: SideDto, m: { id: string; text: string }) {
    const key = anchor.id + ':' + m.id,
      tid = this.task().id;
    if (this.pins.isPinned(tid, key)) {
      this.pins.unpin(tid, key);
      return;
    }
    const at = sd.items.findIndex((i) => i.id === m.id);
    const q = [...sd.items.slice(0, at)].reverse().find((i) => i.kind === 'user')?.text ?? '';
    this.pins.pin(tid, { id: key, anchorId: anchor.id, anchorText: anchor.text, q, a: m.text });
  }
  cancel() {
    this.requests.tell('chatCancel', { taskId: this.task().id });
  }
  answer(requestId: string | number, optionId: string) {
    this.requests.tell('chatAnswer', { taskId: this.task().id, requestId, optionId });
  }
}
