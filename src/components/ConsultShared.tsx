import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, Star } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SubHeader } from '@/components/SubHeader';

// 멘토 상담(학생·멘토 공용) 타입·계산·작은 UI 조각. 피그마 v2 보라 토큰을 직접 쓴다.

export const PRICE = 10000;
export const PRICE_LABEL = '30분 1만원'; // MVP 고정 안내 (상담료는 꼬집 계좌로 계좌이체)
export const SLOT_MIN = 30;

// 고민 유형 = 매칭 기준. 학생은 하나 선택(consult_requests.category), 멘토는 강점 여러 개(profiles.mentor_topics).
// 피그마 프로토타입(766:2521) 칩 순서를 따르고, 프로토타입에 없는 '어휘'·'수학'은 기능이 있어 맨 뒤에 둔다.
// 예전에 저장된 값(학습방향·슬럼프, 자소서·학업계획서, 면접)은 TOPIC_ALIAS 로 계속 같은 고민으로 매칭한다.
export const TOPICS = ['학습 방향', '슬럼프', '독해', '문법·구문', '학교별 전략', '자소서·면접', '생활·멘탈', '어휘', '수학'] as const;
const TOPIC_ALIAS: Record<string, string[]> = {
  '학습 방향': ['학습방향·슬럼프'],
  '슬럼프': ['학습방향·슬럼프', '생활·멘탈'],
  '자소서·면접': ['자소서·학업계획서', '면접'],
};

export type Req = {
  id: string; title: string; body: string; status: string; category?: string | null;
  chosen_mentor_id: string | null; created_at: string; room_id?: string | null;
  student_id?: string | null; chosen_at?: string | null;
};
export type MentorCard = {
  mentor_id: string; name: string; school: string | null; department: string | null;
  track: string | null; base_level: string | null; study_months: number | null;
  mentor_intro: string | null; mentor_topics?: string[] | null;
  consult_count: number; avg_rating: number; temperature: number;
  mentor_story?: string | null; admit_year?: string | null; admission_type?: string | null; // 합격 수기 · 인증된 합격 정보
  mentor_style_tags?: string[] | null; mentor_available?: string | null; // 상담 스타일 태그 · 가능한 시간
};
// '2025학년도 일반편입 합격' 같은 한 줄 (인증 승인된 정보만)
export function admitLine(m: Pick<MentorCard, 'admit_year' | 'admission_type'>): string {
  if (!m.admit_year && !m.admission_type) return '';
  return [m.admit_year ? `${String(m.admit_year).replace(/학년도$/, '')}학년도` : '', m.admission_type || '', '합격'].filter(Boolean).join(' ');
}
export const STYLE_TAGS = ['직설적', '꼼꼼해요', '계획을 같이 짜 줘요', '자료 공유', '동기부여', '질문 많이 받아요'] as const;

// 상담 희망 시간 선택지 (요청 폼 · 멘토 요청 상세 공용)
export const SLOT_DAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const;
export const SLOT_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23] as const;
export function hourLabel(h: number): string {
  if (h < 12) return `오전 ${h}시`;
  if (h === 12) return '낮 12시';
  if (h < 18) return `오후 ${h - 12}시`;
  if (h < 22) return `저녁 ${h - 12}시`;
  return `밤 ${h - 12}시`;
}

export type ReportPayload = {
  summary?: string;
  scores?: { count: number; avg_pct: number | null; items: Array<{ school: string; year: number; subject: string; track: string; score: number | null; total: number | null; pct: number | null }> };
  gichul_notes?: { total: number; understood: number; pass: number; by_area: Record<string, number>; by_subject?: Record<string, number>; top_causes: Array<{ cause: string; count: number }> };
};

// 요청 본문 끝의 [방식: 화상|채팅] 태그
export function channelOf(body: string): 'video' | 'chat' | null {
  const m = body.match(/\[방식:\s*(화상|채팅)\]/);
  return m ? (m[1] === '화상' ? 'video' : 'chat') : null;
}
export function stripChannel(body: string): string {
  return body.replace(/\n*\[방식:\s*(화상|채팅)\]\s*$/, '').trim();
}

function parseBase(s?: string | null): { t: string; n: number } | null {
  if (!s) return null;
  if (/토익|toeic/i.test(s)) return { t: 'toeic', n: parseInt(s.replace(/\D/g, '')) || 0 };
  if (/등급|수능/.test(s)) return { t: 'suneung', n: parseInt(s.replace(/\D/g, '')) || 0 };
  return null;
}
function splitList(s?: string | null): string[] {
  return (s || '').split(/[,/·]/).map(x => x.trim()).filter(Boolean);
}

// 적합도 0~100 = 고민유형↔멘토강점 30 + 목표학교 40 + 계열 15 + 시작실력 근접 10 + 학과 5
export type FitReason = { label: string; ok: boolean };
export function fitDetail(stu: Record<string, unknown> | null | undefined, m: MentorCard, reqCategory?: string | null): { score: number; reasons: FitReason[] } {
  const reasons: FitReason[] = [];
  if (!stu) return { score: 0, reasons };
  let s = 0;
  if (reqCategory) {
    const mine = [reqCategory, ...(TOPIC_ALIAS[reqCategory] || [])];
    const ok = Array.isArray(m.mentor_topics) && m.mentor_topics.some(t => mine.includes(t));
    if (ok) s += 30;
    reasons.push({ label: ok ? `${reqCategory} 강점` : '다른 강점 분야', ok });
  }
  const targets = splitList(stu.target_school as string);
  const mschool = (m.school || '').trim();
  if (mschool && targets.length) {
    const ok = targets.some(t => t && (t.includes(mschool) || mschool.includes(t)));
    if (ok) s += 40;
    reasons.push({ label: ok ? '같은 목표 학교' : '다른 학교', ok });
  }
  if (stu.track && m.track) {
    const ok = stu.track === m.track;
    if (ok) s += 15;
    reasons.push({ label: ok ? `같은 ${m.track} 계열` : '다른 계열', ok });
  }
  const a = parseBase(stu.base_level as string), b = parseBase(m.base_level);
  if (a && b && a.t === b.t) {
    const diff = a.t === 'toeic' ? Math.abs(a.n - b.n) / 50 : Math.abs(a.n - b.n) * 5;
    const pts = Math.max(0, 10 - Math.min(10, diff));
    s += pts;
    reasons.push({ label: pts >= 5 ? `${m.base_level} 시작` : '시작 실력 다름', ok: pts >= 5 });
  }
  const tdepts = splitList(stu.target_dept as string);
  if (m.department && tdepts.length) {
    const ok = tdepts.some(d => d && (d.includes(m.department!) || m.department!.includes(d)));
    if (ok) { s += 5; reasons.push({ label: '같은 목표 학과', ok }); }
  }
  return { score: Math.round(Math.min(100, s)), reasons };
}
export function fitScore(stu: Record<string, unknown> | null | undefined, m: MentorCard, reqCategory?: string | null): number {
  return fitDetail(stu, m, reqCategory).score;
}
export const FIT_NOTE = '적합도 = 고민 유형과 멘토 강점 30 + 목표 학교 40 + 계열 15 + 시작 실력 10 + 목표 학과 5';

export async function loadMentorCards(ids: string[]): Promise<MentorCard[]> {
  if (!ids.length) return [];
  const { data } = await supabase.rpc('get_mentor_cards', { mentor_ids: ids });
  return (data as MentorCard[]) || [];
}

// 합격자 인증 배지: mentor_verifications(승인) 있으면 true. 테이블이 없거나 못 읽으면 false.
export function useVerifiedBadge(mentorId: string | null | undefined): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!mentorId) return;
    let alive = true;
    supabase.from('mentor_verifications').select('id').eq('mentor_id', mentorId).eq('status', 'approved').limit(1)
      .then(({ data, error }) => { if (alive && !error && data && data.length) setOk(true); });
    return () => { alive = false; };
  }, [mentorId]);
  return ok;
}

// ── 화면 조각 ─────────────────────────────────────────────
export function ScreenHeader({ title, sub, onBack, right }: { title: ReactNode; sub?: ReactNode; onBack?: () => void; right?: ReactNode }) {
  return <SubHeader title={title} sub={sub} onBack={onBack} right={right} className="mb-4" />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[20px] bg-white p-[18px] ${className}`}>{children}</div>;
}

export function Avatar({ name, size = 44, dark }: { name?: string | null; size?: number; dark?: boolean }) {
  const initial = (name || '?').trim().charAt(0) || '?';
  return (
    <span
      className={`shrink-0 inline-grid place-items-center rounded-full font-bold text-white ${dark ? 'bg-[#30253f]' : 'bg-[#734db8]'}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >{initial}</span>
  );
}

export function Chip({ children, on, onClick, muted }: { children: ReactNode; on?: boolean; onClick?: () => void; muted?: boolean }) {
  const cls = on ? 'bg-[#734db8] text-white'
    : muted ? 'bg-[#f4f1f8] text-[#8b859b]'
    : 'bg-[#f1ecfa] text-[#4b2c83]';
  if (!onClick) return <span className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[13px] font-bold ${cls}`}>{children}</span>;
  return <button onClick={onClick} className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[13px] font-bold transition-colors ${cls}`}>{children}</button>;
}

export function PrimaryButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-full py-3.5 rounded-2xl bg-[#734db8] text-white text-[16px] font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${className}`}>
      {children}
    </button>
  );
}
export function GhostButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-full py-3 rounded-[14px] bg-[#f1ecfa] text-[#4b2c83] text-[14px] font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${className}`}>
      {children}
    </button>
  );
}

export function Row({ label, value, tone }: { label: string; value: ReactNode; tone?: 'red' | 'green' | 'purple' }) {
  const c = tone === 'red' ? 'text-[#d65454]' : tone === 'green' ? 'text-[#3d8f61]' : tone === 'purple' ? 'text-[#734db8]' : 'text-[#1a1721]';
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-[13px] text-[#6f6a80]">{label}</span>
      <span className={`text-[13px] font-bold text-right ${c}`}>{value}</span>
    </div>
  );
}

// 멘토 프로필 본문 (WF 56): 학생이 볼 때·멘토가 미리볼 때 공용.
// 합격 수기: 길면 접어 두고 '더 보기'
export function StoryCard({ story, title = '합격 수기' }: { story: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const long = story.length > 280 || story.split('\n').length > 7;
  return (
    <Card>
      <p className="text-[16px] font-bold text-[#30253f] mb-2">{title}</p>
      <p className={`text-[14px] text-[#30253f] leading-relaxed whitespace-pre-wrap ${!open && long ? 'line-clamp-6' : ''}`}>{story}</p>
      {long && <button onClick={() => setOpen(o => !o)} className="mt-1.5 text-[13px] font-bold text-[#734db8]">{open ? '접기' : '더 보기'}</button>}
    </Card>
  );
}

export function MentorProfileBody({ m, verified, fit, reasons }: { m: MentorCard; verified?: boolean; fit?: number; reasons?: FitReason[] }) {
  const sub = [m.school, m.department].filter(Boolean).join(' ');
  const rated = m.consult_count > 0 && m.avg_rating > 0;
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-center gap-3">
          <Avatar name={m.name} size={56} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[16px] font-bold text-[#1a1721]">{m.name} 멘토</span>
              {verified && <span className="text-[11px] font-bold text-[#3d8f61] bg-[#e9f5ee] rounded-lg px-2 py-0.5">합격자 인증</span>}
            </div>
            <p className="text-[13px] font-bold text-[#30253f] mt-0.5 truncate">{sub || '학교 정보 없음'}</p>
            {admitLine(m) && <p className="text-[12px] font-bold text-[#3d8f61] mt-0.5">{admitLine(m)}</p>}
            <p className="text-[12px] text-[#6f6a80] mt-0.5">
              상담 {m.consult_count}회{rated ? <> · <Star size={11} className="inline -mt-0.5 text-[#734db8] fill-[#734db8]" /> {m.avg_rating.toFixed(1)}</> : ' · 새 멘토'}
            </p>
          </div>
        </div>
      </Card>
      {Array.isArray(m.mentor_topics) && m.mentor_topics.length > 0 && (
        <Card>
          <p className="text-[16px] font-bold text-[#30253f] mb-2.5">강점</p>
          <div className="flex flex-wrap gap-1.5">{m.mentor_topics.map(t => <Chip key={t}>{t}</Chip>)}</div>
        </Card>
      )}
      {(m.study_months || m.base_level || m.track) && (
        <Card>
          <p className="text-[16px] font-bold text-[#30253f] mb-1.5">준비 과정</p>
          {m.study_months ? <Row label="준비 기간" value={`${m.study_months}개월`} /> : null}
          {m.base_level ? <Row label="시작할 때 실력" value={m.base_level} /> : null}
          {m.track ? <Row label="계열" value={m.track} /> : null}
        </Card>
      )}
      {m.mentor_story && <StoryCard story={m.mentor_story} />}
      {((m.mentor_style_tags && m.mentor_style_tags.length > 0) || m.mentor_intro) && (
        <Card>
          <p className="text-[16px] font-bold text-[#30253f] mb-2">상담 스타일</p>
          {m.mentor_style_tags && m.mentor_style_tags.length > 0 && <div className="flex flex-wrap gap-1.5 mb-2">{m.mentor_style_tags.map(t => <Chip key={t}>{t}</Chip>)}</div>}
          {m.mentor_intro && <p className="text-[13px] text-[#30253f] leading-relaxed bg-[#f4f0fb] rounded-xl p-3 whitespace-pre-wrap">{m.mentor_intro}</p>}
        </Card>
      )}
      {reasons && reasons.length > 0 && (
        <Card>
          <div className="flex items-center justify-between mb-2.5">
            <p className="text-[16px] font-bold text-[#30253f]">나와의 적합도</p>
            {fit != null && <span className="text-[14px] font-bold text-[#734db8]">{fit}%</span>}
          </div>
          <div className="flex flex-wrap gap-1.5">{reasons.map(r => <Chip key={r.label} on={r.ok} muted={!r.ok}>{r.label}</Chip>)}</div>
        </Card>
      )}
      <Card>
        <p className="text-[16px] font-bold text-[#30253f] mb-1.5">상담 방식</p>
        <Row label="상담료" value={PRICE_LABEL} />
        <Row label="방식" value="화상 · 채팅" />
        {m.mentor_available ? <Row label="가능한 시간" value={m.mentor_available} /> : null}
        <Row label="결제" value="꼬집 계좌로 계좌이체" />
      </Card>
    </div>
  );
}

// ── 상담방 특수 메시지 (약속·시간 열기·구글미트 링크) ───────────────────
// messages 테이블에 칼럼을 늘리지 않고 본문 끝에 보이지 않는 마커(U+E012)+JSON을 붙인다.
// 보이는 앞부분은 일반 문장이라 알림·미리보기에도 자연스럽게 보인다.
export const CONSULT_MARK = '\uE012';
export type Appt = { t: 'appt'; s: string; d: number; ch: 'video' | 'chat'; st: 'confirmed' | 'cancelled' };
export type Slots = { t: 'slots'; slots: string[] };
export type Meet = { t: 'meet'; url: string };
export type Special = Appt | Slots | Meet;

export function encodeSpecial(label: string, sp: Special): string {
  return `${label}${CONSULT_MARK}${JSON.stringify(sp)}`;
}
export function parseSpecial(body: string): { text: string; sp: Special | null } {
  const i = body.indexOf(CONSULT_MARK);
  if (i < 0) return { text: body, sp: null };
  try {
    const sp = JSON.parse(body.slice(i + CONSULT_MARK.length)) as Special;
    if (sp && (sp.t === 'appt' || sp.t === 'slots' || sp.t === 'meet')) return { text: body.slice(0, i), sp };
  } catch { /* 일반 메시지로 취급 */ }
  return { text: body, sp: null };
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = (n: number) => String(n).padStart(2, '0');
export function fmtDay(d: Date) { return `${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]})`; }
export function fmtTime(d: Date) { return `${p2(d.getHours())}:${p2(d.getMinutes())}`; }
export function fmtRange(iso: string, min: number) {
  const a = new Date(iso); const b = new Date(a.getTime() + min * 60000);
  return `${fmtDay(a)} ${fmtTime(a)} – ${fmtTime(b)}`;
}
export function ymdLocal(d: Date) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
export function normalizeMeet(u: string): string | null {
  const s = u.trim();
  if (!s) return null;
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try { const url = new URL(withProto); return url.hostname.includes('.') ? url.toString() : null; } catch { return null; }
}
