import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Check, BookOpen, GraduationCap, Shuffle, ChevronLeft } from 'lucide-react';
import { AuthBg, GradButton, admissionCycleYear } from '@/components/AuthUi';

// 가입 후 학생 온보딩 — 피그마 WF40(1/3 학습형태·목표) → WF41(2/3 전적대·실력) → WF42(3/3 완료).
// 환영(WF39)은 로그인 전 LandingPage가 담당.
// 저장 컬럼(변경 없음): study_mode·target_school·target_dept·target_exam_date·prev_school·prev_dept·base_level.

const MODES: { v: string; label: string; desc: string; persona: string; icon: typeof BookOpen }[] = [
  { v: '인강·독학', label: '인강 · 독학', desc: '강의 들으며 혼자 공부해요', persona: '인강 독학러', icon: BookOpen },
  { v: '학원', label: '학원', desc: '오프라인 학원에 다녀요', persona: '학원 수강생', icon: GraduationCap },
  { v: '병행', label: '병행', desc: '인강 + 학원 같이 해요', persona: '인강·학원 병행', icon: Shuffle },
];
const LEVELS = ['토익', '수능', '기타', '노베이스'];

export function OnboardingWizard({ onDone }: { onDone: () => void }) {
  const { profile, refreshProfile } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState('');
  const [targetSchool, setTargetSchool] = useState('');
  const [targetDept, setTargetDept] = useState('');
  const [examDate, setExamDate] = useState('');
  const [prevSchool, setPrevSchool] = useState('');
  const [prevDept, setPrevDept] = useState('');
  const [levelKind, setLevelKind] = useState('');
  const [levelScore, setLevelScore] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const baseLevel = levelKind ? `${levelKind}${levelKind !== '노베이스' && levelScore.trim() ? ` ${levelScore.trim()}` : ''}` : '';
  const modeInfo = MODES.find((m) => m.v === mode);
  const dday = examDate ? Math.max(0, Math.ceil((new Date(examDate).getTime() - Date.now()) / 86400000)) : null;
  const name = profile?.name || '';
  const initial = name ? name.slice(0, 1) : '꼬';
  const cycle = admissionCycleYear(examDate || null);

  const [saveFailedOnce, setSaveFailedOnce] = useState(false);
  const save = async () => {
    if (saveFailedOnce) { onDone(); return; }
    if (!profile?.id) return;
    setSaving(true); setError('');
    const { error } = await supabase.from('profiles').update({
      study_mode: mode || null,
      target_school: targetSchool.trim() || null,
      target_dept: targetDept.trim() || null,
      target_exam_date: examDate || null,
      prev_school: prevSchool.trim() || null,
      prev_dept: prevDept.trim() || null,
      base_level: baseLevel || null,
    }).eq('id', profile.id);
    setSaving(false);
    if (error) {
      // 저장 실패 시 한 번 알리고, 다시 누르면 저장 없이 시작(내 정보에서 다시 입력 가능)
      setSaveFailedOnce(true);
      setError('저장하지 못했어요. 한 번 더 누르면 그대로 시작하고, 내 정보에서 다시 입력할 수 있어요.');
      return;
    }
    await refreshProfile();
    onDone();
  };

  // 진행 표시 — 현재 단계는 긴 알약
  const Progress = ({ active }: { active: 1 | 2 | 3 }) => (
    <div className="flex items-center gap-[6px]">
      {active > 1 && (
        <button type="button" onClick={() => setStep((active - 1) as 1 | 2)} aria-label="이전 단계" className="-ml-1 mr-1 text-neutral-600">
          <ChevronLeft size={18} strokeWidth={2.2} />
        </button>
      )}
      {[1, 2, 3].map((i) => (
        <span key={i} className={`h-2 rounded-full transition-all ${i === active ? 'w-[26px] bg-primary-600' : i < active ? 'w-2 bg-primary-600' : 'w-2 bg-primary-200'}`} />
      ))}
      <span className="ml-3 text-micro text-neutral-500">{active} / 3</span>
    </div>
  );
  const label = (t: string) => <p className="text-caption font-bold text-neutral-600 pt-1">{t}</p>;
  const input = (v: string, set: (s: string) => void, ph: string, type = 'text') => (
    <input aria-label={ph} value={v} onChange={(e) => set(e.target.value)} placeholder={ph} type={type}
      className="w-full px-[15px] py-[13px] rounded-control bg-paper text-body font-bold text-neutral-900 placeholder:text-neutral-500 placeholder:font-medium outline-none focus:ring-1 focus:ring-primary-400" />
  );

  return (
    <AuthBg className="pt-12 pb-0">
      {step === 1 && (
        // ── 1/3 학습형태·목표(WF40)
        <div className="flex-1 flex flex-col">
          <Progress active={1} />
          <h2 className="text-screen font-bold text-neutral-900 mt-4">지금 어떻게 공부하고 있나요?</h2>
          <p className="text-caption text-neutral-500 mt-1.5 mb-4">맞춤 플랜과 멘토 추천에 쓰여요</p>

          <div className="flex flex-col gap-3">
            {MODES.map((m) => {
              const Icon = m.icon;
              const on = mode === m.v;
              return (
                <button key={m.v} type="button" onClick={() => setMode(m.v)} aria-pressed={on}
                  className={`flex items-center gap-3.5 rounded-card bg-paper p-4 text-left border-2 transition-colors ${on ? 'border-primary-600' : 'border-transparent'}`}>
                  <span className="inline-flex items-center justify-center size-10 rounded-control bg-primary-100 text-primary-600 shrink-0"><Icon size={20} strokeWidth={2} /></span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-body font-bold text-neutral-900">{m.label}</span>
                    <span className="block text-micro text-neutral-600 mt-0.5">{m.desc}</span>
                  </span>
                  <span className={`inline-flex items-center justify-center size-6 rounded-full shrink-0 ${on ? 'bg-primary-600 text-white' : 'border-[1.5px] border-primary-300'}`}>{on && <Check size={13} strokeWidth={3} />}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 space-y-2.5">
            {label('목표 대학')}
            {input(targetSchool, setTargetSchool, '예: 한양대학교')}
            {label('목표 학과')}
            {input(targetDept, setTargetDept, '예: 영어영문학과')}
          </div>

          <div className="mt-auto sticky bottom-0 -mx-6 px-5 pt-3 pb-8 bg-paper/95 border-t border-primary-200">
            <GradButton onClick={() => setStep(2)} className="py-4 text-section">다음</GradButton>
          </div>
        </div>
      )}

      {step === 2 && (
        // ── 2/3 전적대·실력(WF41)
        <div className="flex-1 flex flex-col">
          <Progress active={2} />
          <h2 className="text-screen font-bold text-neutral-900 mt-4">지금 상황을 알려 주세요</h2>
          <p className="text-caption text-neutral-500 mt-1.5 mb-3">전적대와 현재 실력에 맞춰 난이도를 조절해요</p>

          <div className="space-y-2.5">
            {label('전적대')}
            {input(prevSchool, setPrevSchool, 'OO대학교')}
            {label('전적대 학과')}
            {input(prevDept, setPrevDept, '△△학과')}

            {label('시작 실력')}
            <div className="flex flex-wrap gap-[7px]">
              {LEVELS.map((l) => {
                const on = levelKind === l;
                return (
                  <button key={l} type="button" onClick={() => setLevelKind(on ? '' : l)} aria-pressed={on}
                    className={`text-micro font-bold px-3.5 py-2 rounded-full transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{l}</button>
                );
              })}
              {levelKind && levelKind !== '노베이스' && (
                <input aria-label={levelKind ? `${levelKind} 점수` : '점수'} value={levelScore} onChange={(e) => setLevelScore(e.target.value)} placeholder={levelKind === '토익' ? '점수 입력' : levelKind === '수능' ? '등급 입력' : '점수 입력'}
                  className="w-[110px] px-3 py-2 rounded-full bg-paper text-micro font-bold text-neutral-900 placeholder:text-neutral-500 placeholder:font-medium outline-none focus:ring-2 focus:ring-primary-600/30" />
              )}
            </div>

            {label('목표 시험일')}
            <div className="relative">
              {input(examDate, setExamDate, '목표 시험일', 'date')}
              {dday !== null && <span className="pointer-events-none absolute right-11 top-1/2 -translate-y-1/2 text-micro font-bold text-primary-600">D-{dday}</span>}
            </div>
            <p className="text-micro text-neutral-500 px-1">첫 시험 날짜를 넣으면 D-day와 학습 플랜에 쓰여요. 몰라도 넘어가도 돼요.</p>
          </div>

          <div className="mt-auto sticky bottom-0 -mx-6 px-5 pt-3 pb-8 bg-paper/95 border-t border-primary-200">
            <GradButton onClick={() => setStep(3)} className="py-4 text-section">다음</GradButton>
          </div>
        </div>
      )}

      {step === 3 && (
        // ── 3/3 완료(WF42)
        <div className="flex-1 flex flex-col justify-between">
          <Progress active={3} />
          <div className="flex flex-col items-center">
            <span className="inline-flex items-center justify-center size-[74px] rounded-[22px] bg-primary-600 text-white"><Check size={36} strokeWidth={3} /></span>
            <p className="text-screen font-bold text-neutral-900 mt-5">{cycle} 편입 준비를 시작해요</p>
            <p className="text-caption text-neutral-500 mt-1.5">{name ? `${name}님, ` : ''}합격할 때까지 꼬집이 함께할게요</p>

            {/* 프로필 요약 카드 — 입력한 값만 보여 준다 */}
            <div className="w-full rounded-card bg-paper p-4 mt-5 space-y-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center size-12 rounded-full bg-primary-100 text-primary-600 text-section font-bold shrink-0">{initial}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-section font-bold text-neutral-900 truncate">{name || '편입 준비생'}{modeInfo ? ` · ${modeInfo.persona}` : ''}</p>
                  <p className="text-micro text-neutral-600 truncate">
                    {targetSchool.trim() ? `${targetSchool.trim()}${targetDept.trim() ? ` ${targetDept.trim()}` : ''} 목표` : '목표는 나중에 정해도 돼요'}
                    {dday !== null ? ` · D-${dday}` : ''}
                  </p>
                </div>
              </div>
              {(modeInfo || baseLevel || prevSchool.trim()) && (
                <div className="flex flex-wrap gap-[7px]">
                  {[modeInfo && `${modeInfo.v}형`, baseLevel && `${baseLevel} 출발`, prevSchool.trim() && `${prevSchool.trim()}에서 편입`, mode === '인강·독학' && '복습 관리 필요'].filter(Boolean).map((c) => (
                    <span key={c as string} className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{c}</span>
                  ))}
                </div>
              )}
            </div>
            {error && <p className="text-micro text-danger mt-3 text-center leading-relaxed">{error}</p>}
          </div>

          <div className="-mx-6 px-5 pt-3 pb-8 bg-paper/95 border-t border-primary-200"><GradButton onClick={save} disabled={saving} className="py-4 text-section">{saving ? '저장 중…' : saveFailedOnce ? '그대로 시작하기' : '꼬집 시작하기'}</GradButton></div>
        </div>
      )}
    </AuthBg>
  );
}
