import { ErrorHandler } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { DesktopErrorHandler, reportDesktopFailure } from './app/core/wails/desktop-errors';

if (window.runtime?.LogError) {
  appConfig.providers.push({ provide: ErrorHandler, useClass: DesktopErrorHandler });
  window.addEventListener('error', event => reportDesktopFailure(event.error ?? event.message));
  window.addEventListener('unhandledrejection', event => reportDesktopFailure(event.reason));
}

bootstrapApplication(AppComponent, appConfig).catch((error: unknown) => {
  console.error(error);
  reportDesktopFailure(error);
});
