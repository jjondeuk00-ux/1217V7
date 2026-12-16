import { emitGrape } from '@/lib/grapeEvents';
import { supabase } from '@/lib/supabase';

// 복습 통계·보상 공용 헬퍼.
//  - 연속 일수/이번 주 복습한 날: point_events(복습 미션 보상 기록)에서 KST 날짜로 계산 (실데이터)
//  - 포도알: award_review_points RPC로만 적립. 복습 미션(mission_review)은 하루 1번.

const REVIEW_SOURCES = ['mission_review', 'mission_grammar'];
const KST = 9 * 3600 * 1000;
const kstDayKey = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
export const kstDayStartIso = () => new Date(kstDayKey(Date.now()) + 'T00:00:00+09:00').toISOString();

export interface ReviewStreak { streak: number; weekDays: number; doneToday: boolean }

export async function loadReviewStreak(uid: string): Promise<ReviewStreak> {
  const since = new Date(Date.now() - 120 * 86400000).toISOString();
  const { data, error } = await supabase.from('point_events').select('created_at, source')
    .eq('user_id', uid).in('source', REVIEW_SOURCES).gte('created_at', since).limit(1000);
  if (error) return { streak: 0, weekDays: 0, doneToday: false };
  const days = new Set(((data || []) as { created_at: string }[]).map(r => kstDayKey(new Date(r.created_at).getTime())));
  const today = kstDayKey(Date.now());
  const doneToday = days.has(today);
  // 오늘 아직 안 했으면 어제까지 이어진 연속도 인정
  let streak = 0;
  let cursor = Date.now() - (doneToday ? 0 : 86400000);
  while (days.has(kstDayKey(cursor)) && streak < 400) { streak++; cursor -= 86400000; }
  // 이번 주(월~일, KST)
  const nowK = new Date(Date.now() + KST);
  const dow = (nowK.getUTCDay() + 6) % 7; // 월=0
  let weekDays = 0;
  for (let i = 0; i <= dow; i++) if (days.has(kstDayKey(Date.now() - i * 86400000))) weekDays++;
  return { streak, weekDays, doneToday };
}

// 복습 미션 완료 보상: 오늘 이미 받았으면 다시 주지 않음. 새 총점(또는 null) 반환.
export async function awardReviewOnce(uid: string): Promise<{ awarded: boolean; total: number | null }> {
  const { data: ev, error } = await supabase.from('point_events').select('id')
    .eq('user_id', uid).eq('source', 'mission_review').gte('created_at', kstDayStartIso()).limit(1);
  if (!error && ev && ev.length) return { awarded: false, total: null };
  const { data } = await supabase.rpc('award_review_points', { p_delta: 1, p_source: 'mission_review' });
  emitGrape(data, '오늘의 복습을 끝내서');
  return { awarded: true, total: typeof data === 'number' ? data : null };
}

// 오늘 볼 항목인가 (오늘 0시 이전에 마지막으로 봤거나 한 번도 안 봄)
export function dueToday(reviewed_at: string | null | undefined) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return !reviewed_at || new Date(reviewed_at).getTime() < start.getTime();
}

// 발음 듣기 — 사전의 실제 '사람 발음'(mp3)을 우선 재생하고, 없으면 자연스러운 보이스의 브라우저 TTS로 폴백.
//  (기존 기본 TTS가 너무 로봇 같다는 피드백 → 단어는 원어민 녹음 음성으로)
let _pronAudio: HTMLAudioElement | null = null;
const _pronCache = new Map<string, string | null>(); // 단어 → mp3 URL (null = 사람 발음 없음)

async function humanPronUrl(word: string): Promise<string | null> {
  const key = word.trim().toLowerCase();
  if (_pronCache.has(key)) return _pronCache.get(key)!;
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`);
    if (!res.ok) { _pronCache.set(key, null); return null; }
    const data = await res.json();
    let url: string | null = null;
    for (const entry of (Array.isArray(data) ? data : [])) {
      for (const ph of (entry?.phonetics || [])) {
        const a = typeof ph?.audio === 'string' ? ph.audio.trim() : '';
        if (a) { url = a.startsWith('http') ? a : `https:${a}`; break; }
      }
      if (url) break;
    }
    _pronCache.set(key, url);
    return url;
  } catch { _pronCache.set(key, null); return null; }
}

function ttsFallback(text: string) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 0.92;
    const voices = window.speechSynthesis.getVoices();
    // 자연스러운(neural/google) 보이스 우선 → 로봇 느낌 완화
    const pick = voices.find(v => /en[-_]US/i.test(v.lang) && /(google|natural|neural|samantha|aria|jenny|libby|siri)/i.test(v.name))
      || voices.find(v => /en[-_]US/i.test(v.lang))
      || voices.find(v => /^en/i.test(v.lang));
    if (pick) u.voice = pick;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* TTS 미지원 */ }
}

export function speakEn(text: string) {
  const word = (text || '').trim();
  if (!word) return;
  // 여러 단어(문장)는 사전 발음이 없으니 자연 보이스 TTS로. 단어 하나면 사람 발음 우선.
  if (/\s/.test(word)) { ttsFallback(word); return; }
  humanPronUrl(word).then(url => {
    if (!url) { ttsFallback(word); return; }
    try {
      _pronAudio?.pause();
      _pronAudio = new Audio(url);
      _pronAudio.play().catch(() => ttsFallback(word));
    } catch { ttsFallback(word); }
  });
}

export type Brief = { must_know: string; caution: string };

// AI 교정 요약(알아야 할 것/주의) 1회 생성 + 행에 캐시
export async function fetchBrief(table: 'vocabulary' | 'sentences' | 'notes', id: string, body: { kind: string; front: string; back: string; example?: string }): Promise<Brief | null> {
  const { data, error } = await supabase.functions.invoke('review-brief', { body });
  const d = data as { must_know?: string; caution?: string } | null;
  if (error || !d || !(d.must_know || d.caution)) return null;
  const brief: Brief = { must_know: d.must_know || '', caution: d.caution || '' };
  supabase.from(table).update({ brief }).eq('id', id).then(() => {}, () => {});
  return brief;
}

// 추가 미션(오답노트 교정 저장 · 기출 오답노트 · 마켓 후기): 하루 1번·중복 방지는 서버(award_mission)가 판단해요.
// ref = 근거 id (노트 id, 마켓은 자료 id). 새 포도알이 들어왔을 때만 +1 화면을 띄워요.
export type MissionSource = 'mission_note' | 'mission_exam' | 'mission_review_market';
const MISSION_REASON: Record<MissionSource, string> = {
  mission_note: '오답노트를 교정받아 저장해서',
  mission_exam: '기출 오답노트를 저장해서',
  mission_review_market: '구매한 자료에 후기를 남겨서',
};
export async function awardMission(source: MissionSource, ref: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('award_mission', { p_source: source, p_ref: ref });
    if (error || typeof data !== 'number' || data < 0) return false;
    emitGrape(data, MISSION_REASON[source]);
    return true;
  } catch { return false; }
}
