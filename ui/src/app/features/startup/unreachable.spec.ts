import { TestBed } from '@angular/core/testing';
import { getByRole } from '@testing-library/dom';
import { FakeBridge, settle } from '../../../testing/fake-bridge';
import { Bridge } from '../../core/backend/bridge';
import { Unreachable } from './unreachable';

describe('Unreachable', () => {
  it('tries again when Retry is pressed', async () => {
    const bridge = new FakeBridge();
    TestBed.configureTestingModule({ providers: [{ provide: Bridge, useValue: bridge }] });
    const fixture = TestBed.createComponent(Unreachable);
    await settle(fixture);
    getByRole(fixture.nativeElement as HTMLElement, 'button', { name: 'Retry' }).click();
    expect(bridge.retries).toBe(1);
  });
});
