// 오늘의 학습 플랜 (역산 엔진 배선) — 시험일·가용시간·복습일 입력 + reversePlan 결과 표시.
// 엔진: src/lib/reversePlan.ts (buildPlanForUser). HomeTab에 <StudyPlanToday/> 1줄로 마운트.
// 부모 레인(HomeTab/PlanTab/WriteTab) 미접촉 — 자체 완결 컴포넌트.
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { buildPlanForUser, type ReversePlanOutput } from '@/lib/reversePlan';
import { Target, Settings2, AlertTriangle, Check } from 'lucide-react';

const DOW: [string, string][] = [['sun', '일'], ['mon', '월'], ['tue', '화'], ['wed', '수'], ['thu', '목'], ['fri', '금'], ['sat', '토']];
const KIND_LABEL: Record<string, string> = { review: '복습', material: '학습', type: '유형' };

export function StudyPlanToday() {
  const { profile } = useAuth();
  const [out, setOut] = useState<ReversePlanOutput | null>(null);
  const [examDate, setExamDate] = useState('');
  const [weeklyHours, setWeeklyHours] = useState('');
  const [reviewDay, setReviewDay] = useState('sun');
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id) return;
    const [{ data: prof }, { data: sp }] = await Promise.all([
      supabase.from('profiles').select('target_exam_date').eq('id', profile.id).maybeSingle(),
      supabase.from('study_plan').select('weekly_hours, review_day').eq('user_id', profile.id).maybeSingle(),
    ]);
    const ed = prof?.target_exam_date || '';
    const wh = sp?.weekly_hours || 0;
    setExamDate(ed);
    setWeeklyHours(wh ? String(wh) : '');
    setReviewDay(sp?.review_day || 'sun');
    const ok = !!ed && wh > 0;
    setConfigured(ok);
    setEditing(!ok);
    if (ok) buildPlanForUser(profile.id).then(setOut).catch(() => setOut(null));
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!profile?.id || !examDate || !weeklyHours) return;
    setBusy(true);
    await supabase.from('profiles').update({ target_exam_date: examDate }).eq('id', profile.id);
    await supabase.from('study_plan').upsert(
      { user_id: profile.id, weekly_hours: Number(weeklyHours), review_day: reviewDay, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
    setBusy(false);
    setEditing(false);
    load();
  }

  const inCls = 'px-3 py-2 rounded-xl border border-line text-body focus:outline-none focus:border-primary-600';

  return (
    <div className="rounded-2xl border border-line bg-paper p-3.5">
      <div className="flex items-center justify-between mb-2">
        <p className="inline-flex items-center gap-1.5 text-caption font-extrabold text-primary-800"><Target size={15} /> 오늘의 학습 플랜</p>
        <div className="flex items-center gap-1.5">
          {out?.daysLeft != null && <span className="text-micro font-bold text-primary-600">D-{out.daysLeft}</span>}
          {configured && out && <span className="px-1.5 py-0.5 rounded-full bg-primary-100 text-primary-800 text-micro font-semibold">{out.mode === 'material' ? '자료 기반' : '기출 맞춤'}</span>}
          {configured && !editing && (
            <button onClick={() => setEditing(true)} className="text-neutral-500 hover:text-primary-800"><Settings2 size={15} /></button>
          )}
        </div>
      </div>

      {editing ? (
        <div className="space-y-2.5">
          <p className="text-micro text-neutral-500">시험일과 주당 가용시간을 넣으면 오늘 할 공부량을 역산해 줄게.</p>
          <div className="flex items-center gap-2">
            <label className="text-micro font-bold text-neutral-600 w-20 shrink-0">시험일</label>
            <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className={`flex-1 ${inCls} text-neutral-800`} />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-micro font-bold text-neutral-600 w-20 shrink-0">주당 가용</label>
            <input value={weeklyHours} onChange={(e) => setWeeklyHours(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="예: 20" className={`flex-1 ${inCls}`} />
            <span className="text-micro text-neutral-500">시간</span>
          </div>
          <div className="flex items-start gap-2">
            <label className="text-micro font-bold text-neutral-600 w-20 shrink-0 pt-1.5">복습 요일</label>
            <div className="flex gap-1 flex-wrap">
              {DOW.map(([k, l]) => (
                <button key={k} onClick={() => setReviewDay(k)} className={`w-8 h-8 rounded-lg text-micro font-bold border ${reviewDay === k ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'}`}>{l}</button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 pt-0.5">
            {configured && <button onClick={() => { setEditing(false); load(); }} className="ml-auto px-3 py-2 rounded-xl border border-line text-neutral-600 text-caption font-bold">취소</button>}
            <button onClick={save} disabled={busy || !examDate || !weeklyHours} className={`${configured ? '' : 'ml-auto'} inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-primary-600 text-white text-caption font-bold disabled:opacity-60`}>
              <Check size={14} /> {busy ? '저장 중…' : '플랜 짜기'}
            </button>
          </div>
        </div>
      ) : !out ? (
        <p className="text-micro text-neutral-500">불러오는 중…</p>
      ) : out.todayMissions.length === 0 ? (
        <p className="text-micro text-neutral-500 leading-relaxed">오늘 배정할 미션이 없어. 자료를 등록하거나 복습거리가 쌓이면 여기에 떠.</p>
      ) : (
        <div>
          <p className="text-micro text-neutral-800 leading-relaxed mb-2">
            오늘 공부량 <b className="text-primary-800">{out.dailyMinutes}분</b>
            <span className="text-neutral-500"> (복습 {out.reviewMinutes}분 + 학습 {out.studyMinutes}분)</span>
          </p>
          <ul className="space-y-1.5">
            {out.todayMissions.map((m, i) => (
              <li key={i} className="flex items-start gap-2 rounded-xl bg-[#f7faf8] border border-[#eef1ec] px-3 py-2">
                <span className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded-md text-micro font-bold ${m.kind === 'review' ? 'bg-[#eaf1fb] text-[#3b6fb0]' : m.kind === 'material' ? 'bg-primary-100 text-primary-800' : 'bg-primary-100 text-primary-600'}`}>{KIND_LABEL[m.kind] || m.kind}</span>
                <div className="min-w-0">
                  <p className="text-caption font-bold text-neutral-800">{m.title} <span className="text-neutral-500 font-semibold">· {m.estMinutes}분</span></p>
                  {m.reason && <p className="text-micro text-neutral-500 leading-snug">{m.reason}</p>}
                </div>
              </li>
            ))}
          </ul>
          {out.notes.length > 0 && (
            <p className="mt-2 inline-flex items-start gap-1 text-micro text-primary-700 leading-snug"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {out.notes.join(' · ')}</p>
          )}
        </div>
      )}
    </div>
  );
}
