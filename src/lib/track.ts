import { supabase } from '@/lib/supabase';

// 유입 추적: ref별 방문 → 받기 → 가입 전환 측정.
// 2026-12-21 확장: 인스타 DM(CTA)·프로필 링크·스레드·카톡으로 들어온 사람을 전부 세요.
//  - ref  : 링크에 붙인 출처 (?ref=ig, ?ref=ig_dm, ?utm_source=...). 없으면 'direct'
//  - src  : 어느 앱 안에서 눌렀는지 (인스타 앱 / 스레드 앱 / 카톡 / 페북 ...) - ref 가 없어도 인스타에서 왔는지 알 수 있어요
//  - item : 자료 링크(?item=)로 들어왔으면 그 자료
//  - visitor : 이 기기의 무작위 식별값 (localStorage, 개인정보 아님) - 비회원 → 가입 연결, 중복 제거용
export function getRef(): string {
  try {
    const q = new URLSearchParams(window.location.search);
    const r = q.get('ref') || q.get('utm_source');
    if (r === 'ig' || r === 'insta' || r === 'instagram') return 'ig';
    return r && r.trim() ? r.trim().slice(0, 30) : 'direct';
  } catch { return 'direct'; }
}

// 어느 앱의 인앱 브라우저인지 (스레드는 UA에 Instagram 이 같이 들어 있을 수 있어 Barcelona 먼저)
export function inAppSource(): string {
  try {
    const ua = navigator.userAgent || '';
    const host = document.referrer ? new URL(document.referrer).hostname : '';
    if (/forcreator|manychat/i.test(host)) return 'instagram_dm'; // 인스타 댓글 자동 DM 툴을 거쳐 온 링크
    if (/Barcelona/i.test(ua)) return 'threads';
    if (/Instagram/i.test(ua)) return 'instagram';
    if (/KAKAOTALK/i.test(ua)) return 'kakao';
    if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return 'facebook';
    if (/NAVER\(inapp|NAVER/i.test(ua)) return 'naver';
    if (/\bLine\//i.test(ua)) return 'line';
    if (!host || host === window.location.hostname) return 'web';
    if (/instagram\.com$/i.test(host)) return 'instagram';
    if (/threads\.(net|com)$/i.test(host)) return 'threads';
    if (/kakao/i.test(host)) return 'kakao';
    if (/naver/i.test(host)) return 'naver';
    if (/google\./i.test(host)) return 'google';
    return host.slice(0, 40);
  } catch { return 'web'; }
}

const VKEY = 'kkojib:visitor';
export function visitorId(): string {
  try {
    let v = localStorage.getItem(VKEY);
    if (!v) {
      v = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(VKEY, v);
    }
    return v;
  } catch { return `nostore-${Math.random().toString(36).slice(2, 14)}`; }
}

// 이번에 들어온 정보 (페이지 처음 열 때 한 번 읽어 둬요. 로그인하면서 주소가 지워져도 남게)
export type Entry = { ref: string; src: string; item: string | null; t: number };
const ENTRY_KEY = 'kkojib:entry';
const ENTRY_TTL = 7 * 86400_000; // 7일 안에 가입·받기하면 그 출처로 쳐요
let arrivedNow = false;
export function captureEntry() {
  try {
    const q = new URLSearchParams(window.location.search);
    const item = q.get('item');
    const e: Entry = { ref: getRef(), src: inAppSource(), item: item && /^[0-9a-f-]{36}$/i.test(item) ? item : null, t: Date.now() };
    arrivedNow = e.ref !== 'direct' || e.src !== 'web' || !!e.item;
    // 출처 있는 방문이 들어오면 갱신(마지막 터치), 그냥 다시 들어온 건 기존 출처 유지
    const prev = currentEntry();
    if (arrivedNow || !prev) localStorage.setItem(ENTRY_KEY, JSON.stringify(e));
    if (e.ref !== 'direct') localStorage.setItem('arrival_ref', e.ref);
    else if (!localStorage.getItem('arrival_ref')) localStorage.setItem('arrival_ref', e.src === 'instagram' ? 'ig' : e.src === 'threads' ? 'threads' : 'direct');
  } catch { /* ignore */ }
}
export function currentEntry(): Entry | null {
  try {
    const v = JSON.parse(localStorage.getItem(ENTRY_KEY) || 'null') as Entry | null;
    return v && Date.now() - v.t < ENTRY_TTL ? v : null;
  } catch { return null; }
}
// 링크·인앱으로 이번에 막 들어왔는지 (로그인한 사람도 방문으로 세기 위해)
export function arrivedViaLink() { return arrivedNow; }

async function insertVisit(row: Record<string, unknown>) {
  const { error } = await supabase.from('landing_visits').insert(row);
  // DB에 새 칸(item_id·visitor·src·kind)이 아직 없으면 예전 방식으로라도 남겨요
  if (error && row.kind !== 'cta') await supabase.from('landing_visits').insert({ ref: row.ref, path: row.path });
}

// 랜딩 로드 시: 방문 1회 기록(세션당). kind='cta' 는 비회원 화면에서 가입 버튼(기출분석·단어장·상담·더 많은 자료·로그인)을 누른 기록
export function trackVisit(kind: 'visit' | 'cta' = 'visit', target?: string) {
  try {
    const e = currentEntry();
    const ref = e?.ref || getRef();
    if (kind === 'visit') {
      if (sessionStorage.getItem('visit_logged')) return;
      sessionStorage.setItem('visit_logged', '1');
    }
    void insertVisit({ ref, path: window.location.pathname, item_id: e?.item ?? null, visitor: visitorId(), src: e?.src ?? inAppSource(), kind, target: target ?? null }).catch(() => {});
  } catch { /* ignore */ }
}

// 로그인 후 1회: 이 유저의 유입 출처를 기록(user_source는 user당 1행) + 이 기기에서 비회원으로 받은 기록을 내 계정에 연결
export async function recordSourceOnce() {
  try {
    if (!sessionStorage.getItem('visitor_linked')) {
      sessionStorage.setItem('visitor_linked', '1');
      void Promise.resolve(supabase.rpc('market_link_visitor', { p_visitor: visitorId() })).catch(() => {});
    }
    if (localStorage.getItem('source_recorded')) return;
    localStorage.setItem('source_recorded', '1');
    const e = currentEntry();
    const ref = e && e.ref !== 'direct' ? e.ref : localStorage.getItem('arrival_ref') || 'direct';
    const { error } = await supabase.from('user_source').insert({ ref, item_id: e?.item ?? null, visitor: visitorId(), src: e?.src ?? null });
    if (error && !/duplicate|unique/i.test(error.message || '')) await supabase.from('user_source').insert({ ref });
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
