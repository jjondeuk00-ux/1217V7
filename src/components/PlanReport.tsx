import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { buildPlanForUser, type ReversePlanOutput } from '@/lib/reversePlan';

// 홈: 오늘 할 일 + 이번주 할 일 보고. (시간은 학습 시작~완료로만 측정됨)
const DOW_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const fmtDur = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h > 0 ? `${h}시간 ${m}분` : `${m}분`; };

interface Block { s: string; e: string; label: string }

export function PlanReport() {
  const { profile } = useAuth();
  const [plan, setPlan] = useState<{ review_day?: string; day_minutes?: Record<string, number>; blocks?: Record<string, Block[]> } | null>(null);
  const [review, setReview] = useState<{ vocab_due?: number; wrong_words?: number; notes_todo?: number } | null>(null);
  const [doneSec, setDoneSec] = useState(0);
  const [doneTasks, setDoneTasks] = useState(0);
  const [miss, setMiss] = useState<ReversePlanOutput | null>(null);

  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const todayKey = DOW_KEY[kst.getUTCDay()];
  const kstDay = kst.toISOString().slice(0, 10);

  const loadLogs = useCallback(async () => {
    if (!profile?.id) return;
    const { data } = await supabase.from('study_logs').select('seconds').eq('user_id', profile.id).eq('log_date', kstDay);
    setDoneSec((data || []).reduce((a, b) => a + (b.seconds || 0), 0));
    const { count } = await supabase.from('day_done').select('block_key', { count: 'exact', head: true }).eq('user_id', profile.id).eq('done_date', kstDay);
    setDoneTasks(count || 0);
  }, [profile?.id, kstDay]);

  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('study_plan').select('review_day, day_minutes, blocks').eq('user_id', profile.id).maybeSingle().then(({ data }) => setPlan(data as typeof plan));
    supabase.from('weekly_review').select('summary').eq('user_id', profile.id).order('week_start', { ascending: false }).limit(1).then(({ data }) => setReview((data?.[0]?.summary as typeof review) ?? null));
    buildPlanForUser(profile.id).then(setMiss).catch(() => setMiss(null));
    loadLogs();
    const h = () => loadLogs();
    window.addEventListener('studylog', h);
    window.addEventListener('daydone', h);
    return () => { window.removeEventListener('studylog', h); window.removeEventListener('daydone', h); };
  }, [profile?.id, loadLogs]);

  const targetMin = plan?.day_minutes?.[todayKey] ?? 0;
  const blockN = plan?.blocks?.[todayKey]?.length ?? 0;
  const isReviewDay = plan?.review_day === todayKey;
  const rv = review || {};
  const reviewTotal = (rv.vocab_due || 0) + (rv.wrong_words || 0) + (rv.notes_todo || 0);

  return (
    <div className="space-y-2.5">
      {/* 오늘의 미션 (역산 엔진) */}
      <div className="rounded-2xl border border-line bg-paper p-3.5">
        <div className="flex items-center justify-between mb-2">
          <p className="text-micro font-extrabold text-primary-800">오늘 학습 플랜</p>
          <div className="flex items-center gap-1.5 text-micro">
            {miss?.daysLeft != null && <span className="font-bold text-primary-600">D-{miss.daysLeft}</span>}
            {miss && <span className="px-1.5 py-0.5 rounded-full bg-primary-100 text-primary-800 font-semibold">{miss.mode === 'material' ? '자료 기반' : '기출 맞춤'}</span>}
          </div>
        </div>
        {!miss ? (
          <p className="text-micro text-neutral-500">불러오는 중…</p>
        ) : miss.todayMissions.length === 0 ? (
          <p className="text-micro text-neutral-500 leading-relaxed">목표 학교·시험일을 설정하면 오늘 할 미션을 자동으로 짜줘.</p>
        ) : (
          <p className="text-micro text-neutral-800 leading-relaxed">
            오늘 공부량 <b className="text-primary-800">{miss.dailyMinutes}분</b>
            <span className="text-neutral-500"> (복습 {miss.reviewMinutes}분 + 학습 {miss.studyMinutes}분)</span><br />
            위 <b className="text-primary-800">🎯 오늘의 미션</b>에서 복습·오답·교양을 넘기면 돼.
          </p>
        )}
        {miss && miss.notes.length > 0 && (
          <p className="mt-2 text-micro text-primary-700 leading-snug">ⓘ {miss.notes.join(' · ')}</p>
        )}
      </div>

      {/* 오늘/이번주 요약 */}
      <div className="grid grid-cols-2 gap-2.5">
      {/* 오늘 할 일 */}
      <div className="rounded-2xl border border-line bg-paper p-3.5">
        <p className="text-micro font-extrabold text-primary-800 mb-1.5">오늘 할 일</p>
        <ul className="space-y-1 text-micro text-neutral-600">
          <li>· 공부 목표 <b className="text-neutral-800">{targetMin > 0 ? fmtDur(targetMin * 60) : '미설정'}</b></li>
          <li>· 지금까지 <b className="text-primary-800">{fmtDur(doneSec)}</b></li>
          <li>· 계획표 일정 <b className="text-neutral-800">{blockN}개</b>{blockN > 0 && <span className="text-neutral-500"> (한 일 <b className="text-primary-800">{doneTasks}</b>)</span>}</li>
          {isReviewDay && <li className="text-primary-800 font-bold">오늘은 복습일</li>}
        </ul>
      </div>

      {/* 이번주 할 일 */}
      <div className="rounded-2xl border border-line bg-paper p-3.5">
        <p className="text-micro font-extrabold text-neutral-600 mb-1.5">이번주 할 일</p>
        {reviewTotal > 0 ? (
          <ul className="space-y-1 text-micro text-neutral-600">
            <li>· 단어 복습 <b className="text-neutral-800">{rv.vocab_due || 0}개</b></li>
            <li>· 틀린 단어 <b className="text-red-500">{rv.wrong_words || 0}개</b></li>
            <li>· 오답노트 <b className="text-neutral-800">{rv.notes_todo || 0}개</b></li>
          </ul>
        ) : (
          <p className="text-micro text-neutral-500 leading-relaxed">일요일 아침 이번주 복습거리가 자동 정리돼. (플랜에서 미리 만들 수도 있어)</p>
        )}
      </div>
    </div>
    </div>
  );
}
