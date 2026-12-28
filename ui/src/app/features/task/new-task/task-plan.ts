import { Signal, computed, inject, linkedSignal, resource } from '@angular/core';
import { Bridge } from '../../../core/backend/bridge';
import { RequestOf } from '../../../core/backend/commands';
import { PlanDto } from '../../../core/models/task';

const TYPING_PAUSE = 300;

interface Outcome {
  plan: PlanDto | null;
  problem: string;
}
const NOTHING: Outcome = { plan: null, problem: '' };

type PlanRequest = Signal<RequestOf<'planTask'>>;

/** Each new set of choices or typed text, marked as typing when the choices are the same as before. */
function changesOf(request: PlanRequest) {
  const chosen = computed(() => {
    const { repoIds, readOnlyRepoIds, baseBranches } = request();
    return JSON.stringify([repoIds, readOnlyRepoIds, baseBranches]);
  });
  const typed = computed(() => JSON.stringify([request().ticket, request().title]));
  return linkedSignal<{ chosen: string; typed: string }, { typing: boolean }>({
    source: computed(() => ({ chosen: chosen(), typed: typed() })),
    computation: (now, before) => ({ typing: now.chosen === before?.source.chosen }),
  });
}

async function askForPlan(
  bridge: Bridge,
  request: PlanRequest,
  typing: boolean,
  abortSignal: AbortSignal,
): Promise<Outcome> {
  if (typing) await new Promise((done) => setTimeout(done, TYPING_PAUSE));
  // Out of date, or closed: whatever this returns is dropped.
  if (abortSignal.aborted) return NOTHING;
  try {
    return { plan: await bridge.call('planTask', request()), problem: '' };
  } catch (error) {
    return { plan: null, problem: (error as Error).message };
  }
}

/**
 * The branch and worktrees a new Task would get, asked again whenever something they depend on changes: after a pause in typing,
 * so that a word costs one request and not one for each letter, and at once for a choice. Only the answer about the form as it is now counts.
 */
export function taskPlan(request: PlanRequest) {
  const bridge = inject(Bridge);
  const change = changesOf(request);
  const possible = computed(() => !!request().ticket.trim() && !!request().repoIds.length);

  const asked = resource({
    params: () => (possible() ? change() : undefined),
    loader: ({ params, abortSignal }) => askForPlan(bridge, request, params.typing, abortSignal),
  });
  /** The last answer stays while the next is on its way. Otherwise the plan would blink, and the same error be read out after every pause in typing. */
  const shown = linkedSignal<Outcome | undefined | null, Outcome>({
    source: () => {
      if (!possible()) return null;
      return asked.hasValue() ? asked.value() : undefined;
    },
    computation: (now, before) => now ?? (now === null ? NOTHING : (before?.value ?? NOTHING)),
  });

  return {
    plan: computed(() => shown().plan),
    problem: computed(() => shown().problem),
    /** For a change in the repos themselves, not in the form. */
    refresh: () => void asked.reload(),
  };
}
