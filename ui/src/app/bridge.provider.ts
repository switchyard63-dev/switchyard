import { Provider } from '@angular/core';
import { Bridge } from './bridge';
import { NativeBridge } from './native-bridge';

/** The mock build swaps this file for bridge.provider.mock.ts (angular.json), so fake data never reaches the plugin. */
export const bridgeProvider: Provider = { provide: Bridge, useClass: NativeBridge };
