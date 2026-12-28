import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Bridge } from '../../../core/backend/bridge';
import { RequestOf } from '../../../core/backend/commands';
import { FakeBridge, settle, settleHeld } from '../../../../testing/fake-bridge';
import { taskPlan } from './task-plan';

const FORM: RequestOf<'planTask'> = {
  workspaceId: 'w1',
  ticket: 'TB-1',
  title: '',
  repoIds: ['web'],
  readOnlyRepoIds: [],
  baseBranches: {},
};
const plan = (branch: string) => ({ slug: 's', branch, worktrees: [] });

@Component({ template: '' })
class Host {
  readonly request = signal(FORM);
  readonly preview = taskPlan(this.request);
}

describe('taskPlan', () => {
  let bridge: FakeBridge;

  async function open() {
    bridge = new FakeBridge().answer('planTask', ({ ticket }) => plan(ticket));
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    const type = async (part: Partial<RequestOf<'planTask'>>) => {
      fixture.componentInstance.request.update((request) => ({ ...request, ...part }));
      await settle(fixture);
    };
    return { fixture, type, preview: fixture.componentInstance.preview };
  }
  const pause = () => new Promise((done) => setTimeout(done, 350));
  const asked = () => bridge.callsTo('planTask').length;

  it('asks at once for what it is opened with and for a choice', async () => {
    const { type } = await open();
    expect(asked()).toBe(1);
    await type({ repoIds: ['web', 'api'] });
    expect(asked()).toBe(2);
  });

  it('waits for a pause in typing, and keeps the last answer meanwhile', async () => {
    const { fixture, preview } = await open();
    // As a screen does: what was never read cannot be kept.
    expect(preview.plan()?.branch).toBe('TB-1');
    // Not settle(): it would wait out the pause.
    fixture.componentInstance.request.update((request) => ({ ...request, ticket: 'TB-12' }));
    await settleHeld();
    expect(asked()).toBe(1);
    expect(preview.plan()?.branch).toBe('TB-1');
    await pause();
    await settle(fixture);
    expect(asked()).toBe(2);
    expect(preview.plan()?.branch).toBe('TB-12');
  });

  it('asks nothing and shows nothing without a ticket or a repo', async () => {
    const { type, preview } = await open();
    await type({ repoIds: [] });
    expect([preview.plan(), preview.problem()]).toEqual([null, '']);
    await type({ repoIds: ['web'], ticket: ' ' });
    expect(preview.plan()).toBeNull();
    expect(asked()).toBe(1);
  });

  it('says why there is no plan, and asks again on refresh', async () => {
    const { fixture, preview } = await open();
    bridge.refuse('planTask', 'no git');
    preview.refresh();
    await settle(fixture);
    expect([preview.plan(), preview.problem()]).toEqual([null, 'no git']);
  });
});
