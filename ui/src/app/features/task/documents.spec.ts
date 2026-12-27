import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getAllByRole, getByRole, getByText, queryByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { aTask } from '../../../testing/fixtures';
import { Bridge } from '../../core/backend/bridge';
import { Documents } from './documents';

// The component test to copy: a fake bridge below, the rendered page above, and nothing in between. Find things by role and name,
// act as a person would, then `await settle(fixture)`. Never call detectChanges(): it hides updates the app itself would miss.
describe('Documents', () => {
  let bridge: FakeBridge;
  let fixture: ComponentFixture<Documents>;
  let page: HTMLElement;

  beforeEach(() => {
    bridge = new FakeBridge().answer('attachments', []).answer('agentDocs', []);
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
  });

  async function show(): Promise<void> {
    fixture = TestBed.createComponent(Documents);
    fixture.componentRef.setInput('task', aTask({ id: 't7' }));
    page = fixture.nativeElement;
    await settle(fixture);
  }

  const sent = {
    file: '1-notes.txt',
    name: 'notes.txt',
    path: '/tmp/1-notes.txt',
    size: 2048,
    createdAt: 1000,
    kind: 'text',
  };
  const made = {
    source: 'agent',
    repoId: 'r1',
    repoName: 'web',
    file: 'PLAN.md',
    name: 'PLAN.md',
    path: 'docs/PLAN.md',
    size: 10,
    createdAt: 2000,
    kind: 'text',
  };

  it('says so when there are no files', async () => {
    await show();
    expect(getByText(page, '0 files')).toBeTruthy();
    expect(getByText(page, /^Nothing yet/)).toBeTruthy();
    expect(queryByRole(page, 'button')).toBeNull();
  });

  it('lists files from the person and the agent together, newest first', async () => {
    bridge.answer('attachments', [sent]).answer('agentDocs', [made]);
    await show();
    expect(getByText(page, '2 files')).toBeTruthy();
    const names = [getByText(page, 'PLAN.md'), getByText(page, 'notes.txt')];
    expect(names[0].compareDocumentPosition(names[1])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(bridge.callsTo('attachments')).toEqual([{ taskId: 't7' }]);
  });

  it('says how old and how big each file is', async () => {
    const threeDaysAgo = Date.now() - 3 * 86_400_000;
    bridge.answer('attachments', [{ ...sent, createdAt: threeDaysAgo }]);
    await show();
    expect(getByText(page, /3d ago · 2 KB/)).toBeTruthy();
  });

  it('opens each kind of file with its own request', async () => {
    bridge
      .answer('attachments', [sent])
      .answer('agentDocs', [made])
      .answer('fileOpen', null)
      .answer('attachmentOpen', null);
    await show();
    getAllByRole(page, 'button', { name: 'IDE' })[0].click();
    getAllByRole(page, 'button', { name: 'Folder' })[1].click();
    await settle(fixture);
    expect(bridge.callsTo('fileOpen')).toEqual([{ taskId: 't7', repoId: 'r1', path: 'docs/PLAN.md', mode: 'ide' }]);
    expect(bridge.callsTo('attachmentOpen')).toEqual([{ taskId: 't7', file: '1-notes.txt', mode: 'folder' }]);
  });

  it('shows a picture once its data arrives', async () => {
    let arrive: (url: string) => void = () => {};
    bridge
      .answer('attachments', [{ ...sent, name: 'shot.png', kind: 'image' }])
      .answer('attachmentData', () => new Promise<string>((r) => (arrive = r)));
    await show();
    expect(queryByRole(page, 'img')).toBeNull();
    arrive('data:image/png;base64,AAAA');
    await settle(fixture);
    expect(getByRole(page, 'img', { name: 'shot.png' }).getAttribute('src')).toBe('data:image/png;base64,AAAA');
    bridge.answer('attachmentOpen', null);
    getByRole(page, 'button', { name: 'Open shot.png in the IDE' }).click();
    await settle(fixture);
    expect(bridge.callsTo('attachmentOpen')).toEqual([{ taskId: 't7', file: '1-notes.txt', mode: 'ide' }]);
  });

  it("still lists your files when the agent's cannot be read", async () => {
    bridge.answer('attachments', [sent]).refuse('agentDocs', 'Worktree is missing');
    await show();
    expect(getByText(page, '1 file')).toBeTruthy();
    expect(getByText(page, 'notes.txt')).toBeTruthy();
  });
});
