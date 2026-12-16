export const portalTarget = () => document.getElementById('kkojip-overlays') ?? document.body;

const dialogs: HTMLElement[] = [];

export function trapDialog(node: HTMLElement, close: () => void) {
  const previous = document.activeElement as HTMLElement | null;
  dialogs.push(node);
  const isTop = () => dialogs[dialogs.length - 1] === node;
  const focusable = () => Array.from(node.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, summary, [tabindex], [contenteditable="true"]'))
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
  const frame = requestAnimationFrame(() => { if (isTop() && !node.contains(document.activeElement)) (focusable()[0] ?? node).focus({ preventScroll: true }); });
  const handle = (e: KeyboardEvent) => {
    if (!isTop() || e.defaultPrevented) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const controls = focusable(), first = controls[0], last = controls[controls.length - 1];
    const active = document.activeElement as HTMLElement;
    if (!first || !controls.includes(active) || active === (e.shiftKey ? first : last)) {
      e.preventDefault();
      ((e.shiftKey ? last : first) ?? node).focus();
    }
  };
  document.addEventListener('keydown', handle);
  return () => {
    const wasTop = isTop();
    dialogs.splice(dialogs.lastIndexOf(node), 1);
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', handle);
    if (wasTop && previous?.isConnected) previous.focus({ preventScroll: true });
  };
}

export function scrollAppTop() {
  const viewport = document.getElementById('kkojip-scroll');
  if (viewport && matchMedia('(min-width: 768px)').matches) viewport.scrollTo({ top: 0 });
  else window.scrollTo({ top: 0 });
}
