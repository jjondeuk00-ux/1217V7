import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { SettingsScreen } from '@/components/SettingsScreen';
import { X, LogOut, Pencil, Crown, Target, GraduationCap, Sparkles, BarChart3, Settings, ChevronRight, User } from 'lucide-react';
import { toast } from '@/lib/toast';

// 마이페이지: 로그인 후 내 정보·상태·간단 통계 개요. '프로필 수정'으로 상세 편집 모달을 연다.
export function MyPage({ notes = [], onClose, onEdit }: { notes?: Note[]; onClose: () => void; onEdit: () => void }) {
  const { profile, signOut, session } = useAuth();
  const [bestScore, setBestScore] = useState<number | null>(null);
  const [vocabLearned, setVocabLearned] = useState<number | null>(null);
  const [points, setPoints] = useState<number | null>(null);
  const [courses, setCourses] = useState<{ id: string; title: string; subject_area: string | null; total_lectures: number | null; done_lectures: number }[]>([]);

  useEffect(() => {
    if (!profile?.id) return;
    (async () => {
      const { data } = await supabase.from('exam_attempts')
        .select('correct, total, score, total_score').eq('user_id', profile.id);
      const rows = data || [];
      const best = rows.reduce((m, a) => {
        const pct = a.total_score && a.score != null ? Math.round((a.score / a.total_score) * 100)
          : (a.total ? Math.round((a.correct / a.total) * 100) : 0);
        return Math.max(m, pct);
      }, 0);
      setBestScore(rows.length ? best : null);
      const { count: vc } = await supabase.from('vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('learned', true);
      setVocabLearned(vc ?? 0);
      const { data: pts } = await supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle();
      setPoints((pts as { points?: number } | null)?.points ?? 0);
      const cres = await supabase.from('user_courses').select('id, title, subject_area, total_lectures, done_lectures').eq('user_id', profile.id).order('created_at');
      if (!cres.error && cres.data) setCourses(cres.data as typeof courses);
    })();
  }, [profile?.id]);

  const [deleting, setDeleting] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  async function handleDeleteAccount() {
    if (!confirm('정말 회원 탈퇴할까요? 내 오답노트·단어·일정·프로필이 모두 영구 삭제되고 되돌릴 수 없어요.')) return;
    if (!confirm('마지막 확인이에요. 계정과 모든 데이터가 삭제돼요. 진행할까요?')) return;
    setDeleting(true);
    const { data, error } = await supabase.functions.invoke('delete-account', { body: {} });
    if (error || !(data as { ok?: boolean })?.ok) { setDeleting(false); toast('탈퇴 처리에 실패했어요. 잠시 후 다시 시도해 주세요.'); return; }
    toast('회원 탈퇴가 완료됐어요. 그동안 함께해 주셔서 고마워요.');
    await signOut();
  }

  if (!profile) return null;
  const isMentor = profile.role === 'mentor';
  const premium = !!profile.premium;
  const total = notes.length;
  const initial = (profile.name || '?').trim().slice(0, 1);
  const targets = (profile.target_school || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  const p = profile as unknown as { study_mode?: string; target_dept?: string; prev_school?: string; prev_dept?: string; study_months?: string };
  const subtitle = [p.study_mode, p.study_months ? `공부 ${p.study_months}개월` : ''].filter(Boolean).join(' · ') || (session?.user?.email ?? '');
  const personaChips = [p.study_mode, p.study_months ? `공부 ${p.study_months}개월` : '', isMentor ? '멘토' : '학생'].filter(Boolean);

  // WF21 카드 래퍼
  const card = 'rounded-card bg-paper p-[15px] shadow-[0_7px_18px_rgba(107,77,158,0.1)]';
  const CardTitle = ({ icon, children, right }: { icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) => (
    <div className="flex items-center gap-1.5 w-full">
      {icon}
      <p className="text-body font-bold text-neutral-900">{children}</p>
      {right && <span className="ml-auto">{right}</span>}
    </div>
  );
  const Row = ({ label, value }: { label: string; value: string }) => (
    <div className="flex items-center justify-between gap-2 w-full">
      <span className="text-caption text-neutral-600 shrink-0">{label}</span>
      <span className="text-caption font-semibold text-neutral-900 truncate text-right">{value}</span>
    </div>
  );
  const Stat = ({ value, label, color }: { value: React.ReactNode; label: string; color: string }) => (
    <div className="flex-1 min-w-0 flex flex-col items-center gap-0.5">
      <span className="text-section font-black" style={{ color }}>{value}</span>
      <span className="text-micro text-neutral-600">{label}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-[460px] bg-primary-100 rounded-t-3xl sm:rounded-3xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-primary-100 flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-section font-black text-neutral-900">프로필</h2>
          <button onClick={onClose} className="text-neutral-500 hover:text-primary-600" aria-label="닫기"><X size={20} /></button>
        </div>

        <div className="px-4 pb-6 space-y-3">
          {/* 프로필 헤더 카드 */}
          <div className={card}>
            <div className="flex items-center gap-3">
              <span className="shrink-0 inline-flex items-center justify-center w-[54px] h-[54px] rounded-full bg-primary-600 text-white text-screen font-black">{initial}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-section font-bold text-neutral-900 truncate">{profile.name || '이름 없음'}</p>
                  {premium && <span className="inline-flex items-center gap-0.5 text-micro font-bold rounded-full px-1.5 py-0.5 bg-primary-100 text-primary-600"><Crown size={10} /> 프리미엄</span>}
                </div>
                <p className="text-micro text-neutral-600 mt-0.5 truncate">{subtitle}</p>
              </div>
              <button onClick={() => { onClose(); onEdit(); }} className="shrink-0 text-micro font-semibold text-primary-600 bg-primary-100 rounded-control px-3 py-2 hover:bg-primary-200">편집</button>
            </div>
          </div>

          {/* 나의 페르소나 */}
          <div className={`${card} space-y-2.5`}>
            <CardTitle icon={<Sparkles size={16} className="text-primary-600" />}>나의 페르소나</CardTitle>
            {personaChips.length > 0 ? (
              <div className="flex flex-wrap gap-[7px]">
                {personaChips.map(c => (
                  <span key={c} className="text-micro font-semibold text-white bg-primary-600 rounded-[15px] px-3 py-2">{c}</span>
                ))}
              </div>
            ) : (
              <p className="text-micro text-neutral-500">‘편집’에서 학습 성향(인강·독학형 등)을 설정하면 여기에 표시돼요.</p>
            )}
          </div>

          {/* 목표 */}
          <div className={`${card} space-y-2.5`}>
            <CardTitle icon={<Target size={16} className="text-primary-600" />}>목표</CardTitle>
            <Row label="목표 대학" value={profile.target_school || (targets.length ? targets.join(', ') : '미설정')} />
            <Row label="목표 학과" value={p.target_dept || '미설정'} />
          </div>

          {/* 전적대 */}
          <div className={`${card} space-y-2.5`}>
            <CardTitle icon={<GraduationCap size={16} className="text-primary-600" />}>전적대</CardTitle>
            <Row label="전적대" value={p.prev_school || '미설정'} />
            <Row label="전적대 학과" value={p.prev_dept || '미설정'} />
          </div>

          {/* 학습 리포트 — 4칸 통계 */}
          <div className={`${card} space-y-3`}>
            <CardTitle icon={<BarChart3 size={16} className="text-primary-600" />}>학습 리포트</CardTitle>
            <div className="flex items-start">
              <Stat value={total} label="오답" color="#d65454" />
              <Stat value={vocabLearned ?? '–'} label="외운 단어" color="#217049" />
              <Stat value={bestScore != null ? `${bestScore}점` : '–'} label="기출 최고" color="#734db8" />
              <Stat value={points ?? '–'} label="포도알" color="#734db8" />
            </div>
          </div>

          {/* 인강 커리큘럼 진도 */}
          {courses.length > 0 && (
            <div className={`${card} space-y-2.5`}>
              <CardTitle icon={<User size={16} className="text-primary-600" />}>인강 커리큘럼 진도</CardTitle>
              {courses.map(c => {
                const t = c.total_lectures || 0; const pct = t ? Math.round((c.done_lectures / t) * 100) : 0;
                return (
                  <div key={c.id}>
                    <div className="flex items-center justify-between">
                      <span className="text-caption font-bold text-neutral-900 truncate">{c.title}</span>
                      <span className="text-micro font-black text-primary-600 shrink-0 ml-2">{c.done_lectures}/{t || '-'}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-primary-100 mt-1.5 overflow-hidden"><div className="h-full rounded-full bg-primary-600" style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 프리미엄 업그레이드: 결제 방식이 정해지면 다시 열어요 (지금은 숨김) */}

          {/* 설정 */}
          <div className={`${card} space-y-1`}>
            <CardTitle icon={<Settings size={16} className="text-primary-600" />}>설정</CardTitle>
            <button onClick={() => { onClose(); onEdit(); }} className="w-full flex items-center gap-2.5 py-2.5 text-caption font-medium text-neutral-900">
              <Pencil size={15} className="text-neutral-600" /> 프로필 수정 <ChevronRight size={16} className="ml-auto text-primary-300" />
            </button>
            <button onClick={() => setShowSettings(true)} className="w-full flex items-center gap-2.5 py-2.5 text-caption font-medium text-neutral-900">
              <Settings size={15} className="text-neutral-600" /> 알림 · 계정 · 약관 · 로그아웃 <ChevronRight size={16} className="ml-auto text-primary-300" />
            </button>
          </div>
        </div>
      </div>
      {showSettings && <SettingsScreen onClose={() => setShowSettings(false)} onEditProfile={() => { onClose(); onEdit(); }} />}
    </div>
  );
}
