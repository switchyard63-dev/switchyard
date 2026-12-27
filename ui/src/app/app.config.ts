import { ApplicationConfig, inject } from '@angular/core';
import {
  provideRouter,
  withHashLocation,
  withNavigationErrorHandler,
  withRouterConfig,
  type NavigationError,
} from '@angular/router';
import { routes } from './app.routes';
import { bridgeProvider } from './core/backend/bridge.provider';
import { Notifications } from './core/state/notifications';

export const appConfig: ApplicationConfig = {
  providers: [
    bridgeProvider,
    provideRouter(
      routes,
      // The plugin serves the app under a secret path, which only the part after the # can leave alone.
      withHashLocation(),
      withNavigationErrorHandler(({ error }: NavigationError) =>
        inject(Notifications).error(`Could not open the page: ${(error as Error).message}`),
      ),
      // The handler above has told the person, so whoever asked for the page need not.
      withRouterConfig({ resolveNavigationPromiseOnError: true }),
    ),
  ],
};
