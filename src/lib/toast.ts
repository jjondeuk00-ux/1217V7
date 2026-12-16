// 화면 아래 토스트 (피그마 v2 · 00 공통 기준 · 토스트). 브라우저 alert 대신 써요.
export type ToastTone = 'info' | 'error';
export type ToastMsg = { id: number; text: string; tone: ToastTone };
const EV = 'kkojib:toast';
let seq = 0;
const ERR = /실패|못했|못 했|오류|에러|없어|확인해|차단|넘어|Error|error/;
export function toast(text: unknown, tone?: ToastTone) {
  const t = String(text ?? '');
  if (!t) return;
  window.dispatchEvent(new CustomEvent<ToastMsg>(EV, { detail: { id: ++seq, text: t, tone: tone ?? (ERR.test(t) ? 'error' : 'info') } }));
}
export function onToast(fn: (m: ToastMsg) => void) {
  const h = (e: Event) => fn((e as CustomEvent<ToastMsg>).detail);
  window.addEventListener(EV, h);
  return () => window.removeEventListener(EV, h);
}
