import { portalTarget } from '@/lib/appViewport';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, FileBarChart, BookOpen, CalendarDays, MessageCircle, Download, Users, Bell, LogOut, GraduationCap, ShieldCheck, ChevronLeft } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { SettingsScreen } from '@/components/SettingsScreen';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MentorApply } from '@/components/MentorMode';
import { OperatorTools } from '@/components/Market';

// 피그마 v2 · WF 21 프로필 (전체 화면). 프로필 수정 → ProfileModal, 알림 설정 → 설정(WF 70).
export type ProfileGo = 'report' | 'learn' | 'plan' | 'consult' | 'library' | 'community';

const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export function ProfilePage({ notes, onClose, onEdit, onGo, onOpenPoints }: { notes: Note[]; onClose: () => void; onEdit: () => void; onGo: (g: ProfileGo) => void; onOpenPoints?: () => void }) {
  const { profile, signOut } = useAuth();
  const [vocab, setVocab] = useState<number | null>(null);
  const [points, setPoints] = useState<number | null>(null);
  const [streak, setStreak] = useState<number | null>(null);
  const [dday, setDday] = useState<number | null>(null);
  const [consult, setConsult] = useState<{ open: number; done: number } | null>(null);
  const [bought, setBought] = useState<number | null>(null);
  const [settings, setSettings] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [apply, setApply] = useState(false);
  const [isOp, setIsOp] = useState(false);
  const [ops, setOps] = useState(false);

  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);

  useEffect(() => {
    if (!profile?.id) return;
    const uid = profile.id;
    (async () => {
      const today = kstDay(new Date());
      const since = new Date(Date.now() - 60 * 86400000).toISOString();
      const [v, p, ev, cr, mp, adm, op] = await Promise.all([
        supabase.from('vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('learned', true),
        supabase.from('user_points').select('points').eq('user_id', uid).maybeSingle(),
        supabase.from('point_events').select('created_at').eq('user_id', uid).gt('delta', 0).gte('created_at', since).limit(1000),
        supabase.from('consult_requests').select('status').eq('student_id', uid),
        supabase.from('market_purchases').select('id', { count: 'exact', head: true }).eq('buyer_id', uid).eq('status', 'active'),
        profile.target_school
          ? supabase.from('admissions').select('exam_date').eq('school', profile.target_school).eq('confirmed', true).not('exam_date', 'is', null).gte('exam_date', today).order('exam_date', { ascending: true }).limit(1)
          : Promise.resolve({ data: null }),
        supabase.from('profiles').select('is_operator').eq('id', uid).maybeSingle(),
      ]);
      setVocab(v.count ?? 0);
      setPoints((p.data as { points?: number } | null)?.points ?? 0);
      // 연속 학습일: 포도알을 받은 날(미션 완료)이 오늘(또는 어제)부터 끊기지 않고 이어진 날 수
      const days = new Set(((ev.data || []) as { created_at: string }[]).map((r) => kstDay(new Date(r.created_at))));
      let n = 0; const d0 = new Date();
      if (!days.has(kstDay(d0))) d0.setTime(d0.getTime() - 86400000);
      while (days.has(kstDay(new Date(d0.getTime() - n * 86400000)))) n++;
      setStreak(n);
      if (!cr.error) {
        const rows = (cr.data || []) as { status: string }[];
        setConsult({ open: rows.filter((r) => r.status === 'open' || r.status === 'matched').length, done: rows.filter((r) => r.status === 'done' || r.status === 'reviewed' || r.status === 'closed').length });
      }
      if (!mp.error) setBought(mp.count ?? 0);
      setIsOp(!!(op.data as { is_operator?: boolean } | null)?.is_operator);
      const exam = (adm.data as { exam_date: string }[] | null)?.[0]?.exam_date;
      if (exam) setDday(Math.ceil((new Date(exam + 'T00:00:00+09:00').getTime() - new Date(today + 'T00:00:00+09:00').getTime()) / 86400000));
    })();
  }, [profile?.id, profile?.target_school]);

  if (!profile) return null;
  const p = profile as unknown as { study_mode?: string | null; target_dept?: string | null };
  const sub = profile.role === 'mentor'
    ? [[profile.school, profile.department].filter(Boolean).join(' '), '합격자 멘토'].filter(Boolean).join(' · ')
    : [p.study_mode, profile.target_school ? `${profile.target_school}${p.target_dept ? ` ${p.target_dept}` : ''} 목표` : '', dday != null ? `D-${dday}` : ''].filter(Boolean).join(' · ');
  const go = (g: ProfileGo) => { onClose(); onGo(g); };

  const Stat = ({ v, l }: { v: ReactNode; l: string; c?: string }) => (
    <div className="rounded-card bg-paper px-3.5 py-3.5">
      <p className="text-screen font-bold tabular-nums text-neutral-900 leading-tight whitespace-nowrap">{v ?? <span className="kk-skeleton inline-block h-6 w-8 align-middle" aria-label="불러오는 중" />}</p>
      <p className="text-micro text-neutral-500 mt-0.5">{l}</p>
    </div>
  );
  const Row = ({ icon, title, desc, onClick, tint = '#f1ecfa', fg = '#734db8', danger }: { icon: ReactNode; title: string; desc?: string; onClick: () => void; tint?: string; fg?: string; danger?: boolean }) => (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3.5 text-left relative [&:not(:last-child)]:after:content-[''] [&:not(:last-child)]:after:absolute [&:not(:last-child)]:after:bottom-0 [&:not(:last-child)]:after:left-[68px] [&:not(:last-child)]:after:right-0 [&:not(:last-child)]:after:h-px [&:not(:last-child)]:after:bg-line">
      <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: tint, color: fg }}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className={`block text-section font-bold ${danger ? 'text-danger' : 'text-neutral-900'}`}>{title}</span>
        {desc && <span className="block text-caption text-neutral-600 mt-0.5 truncate">{desc}</span>}
      </span>
      {!danger && <ChevronRight size={17} className="text-neutral-500 shrink-0" />}
    </button>
  );
  const unreviewed = notes.filter((n) => !(n as { understood_at?: string | null }).understood_at).length;

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-primary-50 overflow-y-auto" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="max-w-[480px] mx-auto px-4 pb-10">
        <button onClick={onClose} className="mt-4 mb-4 inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900"><ChevronLeft size={24} className="shrink-0" />프로필</button>

        <div className="rounded-card bg-paper px-4 py-4">
          <p className="text-section font-bold text-neutral-900">{profile.name || '이름 없음'}</p>
          {sub && <p className="text-caption text-neutral-600 mt-1">{sub}</p>}
          <button onClick={() => { onClose(); onEdit(); }} className="mt-1.5 inline-flex items-center gap-0.5 text-caption font-bold text-primary-600">프로필 수정 <ChevronRight size={13} /></button>
        </div>

        <div className="grid grid-cols-4 gap-2 mt-3">
          <Stat v={notes.length} l="오답" c="#d65454" />
          <Stat v={vocab != null ? vocab.toLocaleString('ko-KR') : null} l="외운 단어" c="#217049" />
          <Stat v={streak != null ? `${streak}일` : null} l="연속 공부" c="#734db8" />
          <button onClick={onOpenPoints} className="text-left"><Stat v={points != null ? points.toLocaleString('ko-KR') : null} l="포도알" c="#734db8" /></button>
        </div>

        <p className="text-body font-bold text-neutral-800 mt-6 mb-2 px-1">내 학습</p>
        <div className="rounded-card bg-paper overflow-hidden">
          <Row icon={<FileBarChart size={18} />} title="맞춤 학습 리포트" desc="나의 약점 분석 · 학교별 분석" onClick={() => go('report')} />
          <Row icon={<BookOpen size={18} />} title="학습하기" desc={`오답노트 · 기출분석 · 복습노트${unreviewed ? ` · 미복습 ${unreviewed}` : ''}`} onClick={() => go('learn')} />
          <Row icon={<CalendarDays size={18} />} title="나의 플랜" desc="인강 커리큘럼 · 주간 플랜" onClick={() => go('plan')} />
        </div>

        <p className="text-body font-bold text-neutral-800 mt-6 mb-2 px-1">멘토</p>
        <div className="rounded-card bg-paper overflow-hidden">
          <Row icon={<MessageCircle size={18} />} title="멘토 상담" desc={consult ? `진행 중 ${consult.open} · 완료 ${consult.done}` : '합격자 선배에게 1:1 상담'} onClick={() => go('consult')} />
          {profile.role === 'mentor'
            ? <Row icon={<Download size={18} />} title="내 자료함" desc="내가 판매하는 자료 · 판매·정산" onClick={() => go('library')} />
            : <Row icon={<Download size={18} />} title="구매 목록" desc={bought != null ? `구매한 자료 ${bought}개` : '내 자료함'} onClick={() => go('library')} />}
          <Row icon={<Users size={18} />} title="커뮤니티" desc="멘티 커뮤니티 · 멘토에게 질문하기" onClick={() => go('community')} />
          {profile.role !== 'mentor' && <Row icon={<GraduationCap size={18} />} title="합격자 멘토로 활동하기" desc="합격 서류로 인증하면 상담·자료 판매를 할 수 있어요" onClick={() => setApply(true)} />}
        </div>

        <div className="rounded-card bg-paper mt-4 overflow-hidden">
          {isOp && <Row icon={<ShieldCheck size={18} />} title="운영진 도구" desc="입금·상담료 확인 · 자료 검수 · 멘토 인증·목록 · 유입·다운로드 · 정산" onClick={() => setOps(true)} />}
          <Row icon={<Bell size={18} />} title="알림 설정" desc="알림 · 계정 · 약관 · 회원 탈퇴" onClick={() => setSettings(true)} />
          <Row icon={<LogOut size={18} />} title="로그아웃" tint="#fdf0f0" fg="#d65454" onClick={() => setConfirmOut(true)} />
        </div>
      </div>
      {apply && <MentorApply onClose={() => setApply(false)} />}
      {ops && <OperatorTools onClose={() => setOps(false)} />}
      {settings && <SettingsScreen onClose={() => setSettings(false)} onEditProfile={() => { onClose(); onEdit(); }} />}
      {confirmOut && (
        <ConfirmDialog title="로그아웃할까요?" desc="다시 로그인하면 오답노트와 플랜은 그대로 있어요." okLabel="로그아웃"
          onCancel={() => setConfirmOut(false)} onOk={() => { setConfirmOut(false); onClose(); signOut(); }} />
      )}
    </div>, portalTarget());
}
