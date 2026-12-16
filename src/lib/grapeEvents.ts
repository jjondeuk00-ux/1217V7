// 포도알 적립 알림: 적립한 곳에서 emitGrape(총 포도알, 이유)를 부르면 App이 WF 63b/63c 화면을 띄워요.
export type GrapeEvent = { total: number; reason?: string };
const EV = 'kkojib:grape';
export function emitGrape(total: unknown, reason?: string) {
  if (typeof total !== 'number') return;
  window.dispatchEvent(new CustomEvent<GrapeEvent>(EV, { detail: { total, reason } }));
}
export function onGrape(fn: (e: GrapeEvent) => void) {
  const h = (e: Event) => fn((e as CustomEvent<GrapeEvent>).detail);
  window.addEventListener(EV, h);
  return () => window.removeEventListener(EV, h);
}
