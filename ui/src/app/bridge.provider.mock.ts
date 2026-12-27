import { Provider } from '@angular/core';
import { Bridge } from './bridge';
import { MockBridge } from './mock-bridge';

export const bridgeProvider: Provider = { provide: Bridge, useClass: MockBridge };
