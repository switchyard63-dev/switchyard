import { TestBed } from '@angular/core/testing';
import { Dialogs } from './dialogs';

describe('The open dialog', () => {
  it('is one at a time, until it is closed', () => {
    const dialogs = TestBed.inject(Dialogs);
    expect(dialogs.current()).toBeNull();
    dialogs.open('repo');
    dialogs.open('settings');
    expect(dialogs.current()).toBe('settings');
    dialogs.close();
    expect(dialogs.current()).toBeNull();
  });

  it('knows which repo to show first in the instructions, each time they are opened', () => {
    const dialogs = TestBed.inject(Dialogs);
    dialogs.openInstructions('r2');
    expect([dialogs.current(), dialogs.instructionsRepo()]).toEqual(['instructions', 'r2']);
    dialogs.openInstructions();
    expect(dialogs.instructionsRepo()).toBeNull();
  });
});
