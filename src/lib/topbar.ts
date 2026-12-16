// 하위 화면 머리(SubHeader)가 화면에 보이면 앱 상단 바를 숨겨요 → 뒤로가기는 언제나 한 겹 (UX 개선 12.06).
// 숨김 처리된 탭(display:none)에 남아 있는 머리는 세지 않아요.
const els = new Set<HTMLElement>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function registerSubHeader(el: HTMLElement) { els.add(el); emit(); return () => { els.delete(el); emit(); }; }
export function onSubHeaderChange(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export function anySubHeaderVisible() {
  for (const el of els) if (el.isConnected && el.getClientRects().length > 0 && !el.closest('[data-overlay]')) return true;
  return false;
}
