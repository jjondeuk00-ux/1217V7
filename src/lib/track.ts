import { supabase } from '@/lib/supabase';

// 유입 추적: ref별 방문 → 가입 전환 측정.
export function getRef(): string {
  try {
    const r = new URLSearchParams(window.location.search).get('ref');
    if (r === 'ig' || r === 'insta' || r === 'instagram') return 'ig';
    return r && r.trim() ? r.trim().slice(0, 30) : 'direct';
  } catch { return 'direct'; }
}

// 랜딩 로드 시: 방문 1회 기록(세션당) + 도착 ref 저장(가입 귀속용, 비-direct 우선 유지).
export function trackVisit() {
  try {
    const ref = getRef();
    const prev = localStorage.getItem('arrival_ref');
    if (!(prev && prev !== 'direct' && ref === 'direct')) localStorage.setItem('arrival_ref', ref);
    if (sessionStorage.getItem('visit_logged')) return;
    sessionStorage.setItem('visit_logged', '1');
    supabase.from('landing_visits').insert({ ref, path: window.location.pathname }).then(() => {}, () => {});
  } catch { /* ignore */ }
}

// 로그인 후 1회: 이 유저의 유입 출처를 기록(user_source는 user당 1행).
export async function recordSourceOnce() {
  try {
    if (localStorage.getItem('source_recorded')) return;
    localStorage.setItem('source_recorded', '1');
    const ref = localStorage.getItem('arrival_ref') || 'direct';
    await supabase.from('user_source').insert({ ref });
  } catch { /* 이미 있으면 무시 */ }
}

// 딥링크: ?item=<마켓 자료 id> 로 들어오면 저장해 두고, 로그인 후 그 자료 화면(무료로 받기/열기)을 바로 열어요.
// 구글 로그인처럼 주소가 바뀌어 돌아와도 남도록 localStorage에 1시간 보관.
const DEEP_KEY = 'deep_item';
export function captureDeepItem() {
  try {
    const id = new URLSearchParams(window.location.search).get('item');
    if (id && /^[0-9a-f-]{36}$/i.test(id)) localStorage.setItem(DEEP_KEY, JSON.stringify({ id, t: Date.now() }));
  } catch { /* ignore */ }
}
export function hasDeepItem(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(DEEP_KEY) || 'null') as { id: string; t: number } | null;
    return !!v && Date.now() - v.t < 3600_000;
  } catch { return false; }
}
export function takeDeepItem(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(DEEP_KEY) || 'null') as { id: string; t: number } | null;
    localStorage.removeItem(DEEP_KEY);
    return v && Date.now() - v.t < 3600_000 ? v.id : null;
  } catch { return null; }
}

// 비회원 자료 화면에서 '기출분석·단어장·합격자 상담·더 많은 자료'를 누르면 기억해 두고, 로그인 후 그 화면으로 바로 이동해요.
export type GoIntent = 'exam' | 'word' | 'consult' | 'market';
const GO_KEY = 'go_intent';
export function setGoIntent(to: GoIntent) {
  try { localStorage.setItem(GO_KEY, JSON.stringify({ to, t: Date.now() })); } catch { /* ignore */ }
}
export function takeGoIntent(): GoIntent | null {
  try {
    const v = JSON.parse(localStorage.getItem(GO_KEY) || 'null') as { to: GoIntent; t: number } | null;
    localStorage.removeItem(GO_KEY);
    return v && Date.now() - v.t < 3600_000 ? v.to : null;
  } catch { return null; }
}
