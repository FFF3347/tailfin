/**
 * Cloud Lab overlay DOM: lot badge + DIAG + toggle/preset buttons,
 * left column under the existing DIAG FPS pill, clear of the
 * bottom-centre HUD and top-right quick actions (z-index 17).
 */
export interface CloudLabOverlay {
  readonly overlay: HTMLDivElement;
  readonly diag: HTMLDivElement;
  readonly toggleButton: HTMLButtonElement;
  readonly presetButton: HTMLButtonElement;
}

export function createCloudLabOverlay(
  container: HTMLElement,
  badgeLabel: string,
  cleanCapture: boolean,
): CloudLabOverlay {
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:absolute;left:max(12px,env(safe-area-inset-left));' +
    'top:calc(max(12px,env(safe-area-inset-top)) + 44px);z-index:17;' +
    'display:flex;flex-direction:column;gap:6px;align-items:flex-start;' +
    'font:600 11px/1.35 ui-monospace,monospace;color:#f6fafc;pointer-events:none;' +
    (cleanCapture ? 'display:none;' : '');
  const badge = document.createElement('div');
  badge.textContent = badgeLabel;
  badge.style.cssText =
    'padding:5px 10px;border-radius:999px;background:#f97316;color:#111;' +
    'font:800 11px/1.2 system-ui,sans-serif;box-shadow:0 4px 18px #0008;';
  const diag = document.createElement('div');
  diag.style.cssText =
    'padding:6px 9px;border-radius:8px;background:rgba(5,14,24,.68);' +
    'border:1px solid rgba(210,227,239,.18);white-space:pre-line;max-width:min(78vw,340px);';
  const buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;pointer-events:auto;';
  const buttonCss =
    'min-height:36px;padding:7px 12px;border-radius:999px;border:1px solid rgba(210,227,239,.25);' +
    'background:rgba(8,17,28,.78);color:#f6fafc;font:650 11px system-ui,sans-serif;cursor:pointer;';
  const toggleButton = document.createElement('button');
  toggleButton.type = 'button';
  toggleButton.style.cssText = buttonCss;
  const presetButton = document.createElement('button');
  presetButton.type = 'button';
  presetButton.style.cssText = buttonCss;
  buttons.append(toggleButton, presetButton);
  overlay.append(badge, diag, buttons);
  container.appendChild(overlay);
  return { overlay, diag, toggleButton, presetButton };
}
