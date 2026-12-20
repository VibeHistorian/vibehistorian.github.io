import { ErrorHandler, Injectable } from '@angular/core';

let lastReport = -Infinity;

// Keep the warning independent of Angular rendering so it also works during
// bootstrap and when the failing component cannot render its own notification.
export function reportDesktopFailure(error: unknown, warn = true): void {
  const runtime = window.runtime;
  if (!runtime?.LogError) return;
  const message = error instanceof Error ? error.message : String(error);
  if (performance.now() - lastReport >= 5000) {
    lastReport = performance.now();
    const detail = error instanceof Error ? error.stack || message : message;
    try {
      runtime.LogError('VC frontend failure: ' + detail.slice(0, 16384));
    } catch (failure) {
      console.warn('Desktop logging unavailable', failure);
    }
  }
  if (!warn || document.getElementById('vc-desktop-warning')) return;
  const warning = document.createElement('div');
  warning.id = 'vc-desktop-warning';
  warning.setAttribute('role', 'alert');
  warning.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
    'background:#392921;color:#fff4da;border:1px solid #edb464;padding:12px;max-width:640px;overflow-wrap:anywhere';
  warning.textContent = 'Something went wrong. Check your changes before continuing. ' + message.slice(0, 240) + ' ';
  const dismiss = document.createElement('button');
  dismiss.textContent = 'Dismiss';
  dismiss.onclick = () => warning.remove();
  warning.append(dismiss);
  document.body.append(warning);
}

@Injectable()
export class DesktopErrorHandler extends ErrorHandler {
  override handleError(error: unknown): void {
    super.handleError(error);
    reportDesktopFailure(error);
  }
}

export function traceProjectImport(stage: string): void {
  try {
    window.runtime?.LogPrint?.('Project import: ' + stage);
  } catch {
    // An unavailable diagnostic channel must not interrupt file handling.
  }
}
