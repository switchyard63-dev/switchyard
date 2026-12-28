import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { settleHeld } from '../../../../testing/fake-bridge';
import { TaskResource, taskResource } from './task-resource';

describe('What is read about a Task', () => {
  const id = signal<string | undefined>('a');
  let asked: { id: string; answer: (value: string | undefined) => void }[];
  let read: TaskResource<string>;

  beforeEach(async () => {
    id.set('a');
    asked = [];
    read = TestBed.runInInjectionContext(() =>
      taskResource<string>({
        id,
        empty: 'nothing',
        load: (of) => new Promise((answer) => asked.push({ id: of, answer })),
      }),
    );
    await settleHeld();
  });
  async function answer(at: number, value: string | undefined): Promise<void> {
    asked[at]!.answer(value);
    await settleHeld();
  }
  const shown = () => [read.value(), read.failed()];

  it('is empty until it arrives', async () => {
    expect([asked.length, ...shown()]).toEqual([1, 'nothing', false]);
    await answer(0, 'first');
    expect(shown()).toEqual(['first', false]);
  });

  it('stays while it is read again, and also when that fails', async () => {
    await answer(0, 'first');
    read.refresh();
    await settleHeld();
    expect([asked.length, ...shown()]).toEqual([2, 'first', false]);
    await answer(1, undefined);
    expect(shown()).toEqual(['first', false]);
  });

  it('is read once more after a read, however often that was asked for meanwhile, so a slow one still shows', async () => {
    for (let i = 0; i < 5; i++) read.refresh();
    await settleHeld();
    expect(asked).toHaveLength(1);
    await answer(0, 'slow');
    expect([asked.length, read.value()]).toEqual([2, 'slow']);
    await answer(1, 'newest');
    expect([asked.length, read.value()]).toEqual([2, 'newest']);
  });

  it('says so when there is nothing to show, until a later read works', async () => {
    await answer(0, undefined);
    expect(shown()).toEqual(['nothing', true]);
    read.refresh();
    await settleHeld();
    await answer(1, 'second');
    expect(shown()).toEqual(['second', false]);
  });

  it('belongs to one ID: another empties it, and late answers for the old one are dropped', async () => {
    await answer(0, 'about a');
    read.refresh();
    await settleHeld();
    id.set('b');
    await settleHeld();
    expect([asked.at(-1)?.id, read.value()]).toEqual(['b', 'nothing']);
    await answer(1, 'more about a');
    expect(read.value()).toBe('nothing');
    await answer(2, undefined);
    expect(shown()).toEqual(['nothing', true]);
  });

  it('is not read while there is no ID', async () => {
    id.set(undefined);
    await settleHeld();
    read.refresh();
    await settleHeld();
    expect([asked.length, read.value()]).toEqual([1, 'nothing']);
  });
});
