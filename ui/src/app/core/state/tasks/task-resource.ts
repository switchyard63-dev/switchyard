import { Injector, ResourceRef, Signal, computed, resource } from '@angular/core';

export interface TaskResource<Value> {
  /** What was read last, or the empty value until something has been. */
  readonly value: Signal<Value>;
  /** It could not be read, and there is nothing from earlier to show. */
  readonly failed: Signal<boolean>;
  /** Reads it again. What is there stays until the answer is. */
  refresh(): void;
}

interface TaskResourceOptions<Value> {
  /** The ID of what it belongs to. Undefined while there is nothing to read. */
  id: () => string | undefined;
  empty: Value;
  /** Asks the plugin. Undefined means it failed, and that the error has been shown: see Requests. */
  load: (id: string) => Promise<Value | undefined>;
  /** Needed where inject() does not work. */
  injector?: Injector;
}

/**
 * Something the plugin knows about one Task (or one Repo), as a resource() that belongs to its ID. Another ID empties it and drops the replies for the old one.
 * This adds what a resource() does not do by itself: a refresh asked for during a read is one more read after it, however often it is asked for,
 * so reads never overlap and a slow one always gets to show its answer; and a refresh that fails leaves what was there.
 */
export function taskResource<Value>({ id, empty, load, injector }: TaskResourceOptions<Value>): TaskResource<Value> {
  let last: { id: string; value: Value } | null = null;
  let again = false;
  const reading = resource({
    params: id,
    loader: async ({ params, abortSignal }) => {
      again = false;
      const value = await load(params);
      if (!abortSignal.aborted) {
        if (value !== undefined) last = { id: params, value };
        if (again) setTimeout(refresh); // once this answer is in
      }
      if (last?.id !== params) throw new Error('It could not be read');
      return last.value;
    },
    injector,
  });
  /** It says no while it is busy. */
  function refresh(): void {
    if (!reading.reload()) again = true;
  }
  return asTaskResource(reading, empty, refresh);
}

function asTaskResource<Value>(reading: ResourceRef<Value | undefined>, empty: Value, refresh: () => void) {
  return {
    value: computed(() => (reading.hasValue() ? reading.value() : empty)),
    failed: computed(() => reading.status() === 'error'),
    refresh,
  };
}
