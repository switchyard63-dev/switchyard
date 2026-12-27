import { provideLocationMocks } from '@angular/common/testing';
import { EnvironmentProviders, Provider, inject, provideEnvironmentInitializer } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { routes } from '../app/app.routes';
import { Bridge } from '../app/core/backend/bridge';
import { FakeBridge } from './fake-bridge';

/**
 * For a test in which pages change: the plugin stands behind [bridge], and the app has its real pages and starts on the board, as after bootstrap.
 * The address is kept in memory, because spec files can share one browser page. `TestBed.inject(Location)` is that address: use its back().
 */
export const runningApp = (bridge: FakeBridge): (Provider | EnvironmentProviders)[] => [
  { provide: Bridge, useValue: bridge },
  provideRouter(routes),
  provideLocationMocks(),
  provideEnvironmentInitializer(() => inject(Router).initialNavigation()),
];
