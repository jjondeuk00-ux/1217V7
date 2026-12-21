// 플랜 탭 (피그마 WF 31 일간 · 32 주간 · 33 월간 · 상태: 플랜 처음)
// 하위 화면: 인강 커리큘럼(WF 34) · 주차별 계획(WF 48) · 일정(WF 20) · 할 일 추가(WF 47 → 35, 37)
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { ExamCalendar } from '@/components/ExamCalendar';
import { TransferCalendar } from '@/components/TransferCalendar';
import { MaterialsTab } from '@/components/MaterialsTab';
import { Plus, Check, Trash2, PencilLine, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, CalendarPlus } from 'lucide-react';
import {
  type Assignment, type Course, type Kind,
  kstNow, isoOf, addDays, dowOf, mdOf, mondayOf, daysBetween, kindOf, KIND_TAG, parseRange,
  getMakeupDay, makeupDateFrom, MAKEUP_KEY,
} from './plan/planShared';
import { AddTaskSheet, LectureAssignSheet } from './plan/AddTaskSheet';
import { CurriculumList, WeekPlan, BackHead } from './plan/Curriculum';
import { ScheduleView } from './plan/ScheduleView';
import { LoadingCards } from '@/components/LoadingCards';
import type { Note } from '@/types';
import { loadReviewCounts, type ReviewCounts } from '@/lib/reviewCounts';
import { AppButton, ProgressRing } from '@/components/CommonControls';
import { portalTarget } from '@/lib/appViewport';
import { createPortal } from 'react-dom';

type Seg = 'day' | 'week' | 'month' | 'curriculum' | 'weeks' | 'materials' | 'exam' | 'official' | 'schedule';
// 상단 1차 탭: 내 플랜(일/주/월 계획) vs 편입 일정(공식 달력). 플랜 들어가면 바로 탭으로 나뉘어 보임.
type TopTab = 'myplan' | 'official';
// 편입 공식 일정(주황) — 내 플랜(보라)과 색을 나눠 달력에 같이 보여 줘요.
// 학교: 목표 학교 + '편입 공식 일정'에서 고른 학교(ggozip_cal_schools). 날짜: 원서접수 시작·필기시험 (transfer_schools)
export interface OffEvt { date: string; school: string; kind: '원서접수' | '필기시험'; time: string | null; yego: boolean }
const OFF = { bg: 'bg-primary-100', text: 'text-primary-600', mark: 'bg-primary-400' };
// 학교명 맞추기: '홍익대학교 경영학과'→'홍익대', '이화여자대학교'→'이화여대', '서울여자대학교'→'서울여대'(서울대와 구분)
const nSch = (s: string) => { const t = (s || '').replace(/\s/g, '').replace(/여자대학교/, '여대').replace(/대학교/, '대'); const mm = t.match(/^(.+?(여대|대))/); const camp = t.match(/[A-Za-z가-힣]+캠퍼스|\([^)]+\)/)?.[0] || ''; return mm ? mm[1] + camp : t; };
const shortOff = (s: string) => s.replace(/여자대학교$/, '여대').replace(/대학교$/, '대').replace(/\s*\(.*\)$/, '');
function OffMark({ className = '' }: { className?: string }) { return <span className={`inline-block w-[7px] h-[7px] rotate-45 rounded-[1.5px] ${OFF.mark} ${className}`} />; }
function OffList({ evts, title, onPick, empty, undated = [] }: { evts: OffEvt[]; title: string; onPick?: () => void; empty?: string; undated?: { school: string; note: string }[] }) {
  if (!evts.length && !empty && !undated.length) return null;
  return (
    <div className={`rounded-card ${OFF.bg} px-4 py-3`}>
      <div className="flex items-center mb-1">
        <OffMark className="mr-1.5" />
        <p className={`text-body font-bold ${OFF.text}`}>{title}</p>
        {onPick && <button onClick={onPick} className={`ml-auto text-micro font-bold ${OFF.text}`}>학교 고르기</button>}
      </div>
      {evts.length ? evts.map((e, i) => (
        <p key={i} className="flex gap-2 text-caption py-0.5">
          <span className="w-[70px] shrink-0 font-bold text-primary-600 tabular-nums">{Number(e.date.slice(5, 7))}.{Number(e.date.slice(8))} {dowOf(e.date)}</span>
          <span className="min-w-0 text-neutral-800">{shortOff(e.school)} {e.kind}{e.time ? ` ${e.time}` : ''}{e.yego ? ' (예고)' : ''}</span>
        </p>
      )) : <p className="text-caption text-primary-600">{empty}</p>}
      {undated.map((u, i) => (
        <p key={'u' + i} className="text-micro text-primary-600 mt-1 leading-relaxed">날짜 미정 · {shortOff(u.school)} — {u.note}</p>
      ))}
    </div>
  );
}
type Sheet = null | { kind: 'add'; date: string } | { kind: 'lectureNew' };

const cardCls = 'rounded-card bg-paper';
const addBtnCls = 'w-full flex items-center justify-center gap-1.5 rounded-2xl bg-primary-100 py-3.5 text-body font-bold text-primary-800 hover:bg-primary-200 transition-colors';
const primaryBtn = 'w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold';
const shortSchool = (s: string) => s.replace(/여자대학교$/, '여대').replace(/대학교$/, '대');

export function PlanTab({ notes, onOpenReview, onOpenExam, targetReq, onTargetOpened }: { notes?: Note[]; onOpenReview?: () => void; onOpenExam?: (title?: string) => void; targetReq?: number; onTargetOpened?: () => void } = {}) {
  const { profile } = useAuth();
  const [seg, setSeg] = useState<Seg>('day');
  const [topTab, setTopTab] = useState<TopTab>('myplan');
  useEffect(() => { if (targetReq) { setTopTab('official'); onTargetOpened?.(); } }, [targetReq, onTargetOpened]);
  const [tasks, setTasks] = useState<Assignment[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [weeksCourseId, setWeeksCourseId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [dday, setDday] = useState<{ label: string; n: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [official, setOfficial] = useState<OffEvt[]>([]);
  const [offSchools, setOffSchools] = useState<string[]>([]);
  const [offUndated, setOffUndated] = useState<{ school: string; note: string }[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      let picked: string[] = [];
      try { picked = JSON.parse(localStorage.getItem('ggozip_cal_schools') || '[]'); } catch { picked = []; }
      const target = profile?.target_school || '';
      if (!picked.length && !target) { setOfficial([]); setOffSchools([]); setOffUndated([]); return; }
      const { data } = await supabase.from('transfer_schools').select('school, status, apply_start, written_exam_date, apply_period, written_exam');
      if (!alive) return;
      const rows = ((data || []) as { school: string; status: string | null; apply_start: string | null; written_exam_date: string | null; apply_period: string | null; written_exam: string | null }[])
        .filter(r => picked.includes(r.school) || (target && nSch(r.school) === nSch(target)));
      const tm = (t: string | null) => (t || '').match(/(\d{1,2}):(\d{2})/)?.[0] || null;
      const ev: OffEvt[] = [];
      for (const r of rows) {
        const yego = (r.status || '').includes('예고');
        if (r.apply_start && r.apply_start >= '2026-11-01') ev.push({ date: r.apply_start, school: r.school, kind: '원서접수', time: tm(r.apply_period), yego });
        if (r.written_exam_date && r.written_exam_date >= '2026-11-01') ev.push({ date: r.written_exam_date, school: r.school, kind: '필기시험', time: tm(r.written_exam), yego });
      }
      setOfficial(ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
      setOffSchools(rows.map(r => r.school));
      setOffUndated(rows.filter(r => !r.apply_start && !r.written_exam_date).map(r => ({ school: r.school, note: [r.apply_period ? `원서접수 ${r.apply_period}` : '', r.written_exam ? r.written_exam : ''].filter(Boolean).join(' · ') || (r.status || '일정 미발표') })));
    })();
    return () => { alive = false; };
  }, [profile?.target_school, seg]);

  const today = isoOf(kstNow());
  const [sel, setSel] = useState(today);

  const load = useCallback(async () => {
    if (!profile?.id) return;
    const { data } = await supabase.from('assignments').select('*').eq('owner_id', profile.id).order('due_date', { ascending: true });
    setTasks((data as Assignment[]) || []);
    // user_courses (테이블 미적용이면 조용히 빈 배열)
    const cres = await supabase.from('user_courses').select('*').eq('user_id', profile.id).order('created_at', { ascending: true });
    if (!cres.error && cres.data) setCourses(cres.data as Course[]);
    setLoading(false);
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  // D-day: 목표 학교 확정 시험일(admissions) → 없으면 내가 적은 목표 시험일
  useEffect(() => {
    if (!profile?.id) return;
    let alive = true;
    (async () => {
      const school = profile.target_school;
      if (school) {
        const { data } = await supabase.from('admissions').select('exam_date').eq('school', school).eq('confirmed', true).not('exam_date', 'is', null).gte('exam_date', today).order('exam_date', { ascending: true }).limit(1);
        const ex = (data as { exam_date: string }[] | null)?.[0]?.exam_date;
        if (ex && alive) { setDday({ label: `${shortSchool(school)}까지`, n: daysBetween(today, ex) }); return; }
      }
      const { data: p } = await supabase.from('profiles').select('target_exam_date').eq('id', profile.id).maybeSingle();
      const ed = (p as { target_exam_date?: string | null } | null)?.target_exam_date;
      if (alive) setDday(ed && ed >= today ? { label: '시험까지', n: daysBetween(today, ed) } : null);
    })();
    return () => { alive = false; };
  }, [profile?.id, profile?.target_school, today]);

  const toggleDone = async (t: Assignment) => {
    const next = !t.done;
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, done: next, status: next ? 'done' : 'todo' } : x)));
    await supabase.from('assignments').update({ done: next, status: next ? 'done' : 'todo' }).eq('id', t.id);
  };
  // 3단계: 안 함(todo) → 완료(done) → 일부(partial) → 안 함
  const cycleTask = async (t: Assignment) => {
    const cur = t.done ? 'done' : t.status === 'partial' ? 'partial' : 'todo';
    const next = cur === 'todo' ? 'done' : cur === 'done' ? 'partial' : 'todo';
    const patch = { done: next === 'done', status: next };
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    await supabase.from('assignments').update(patch).eq('id', t.id);
  };
  const setProgress = async (t: Assignment, text: string) => {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, progress: text } : x)));
    await supabase.from('assignments').update({ progress: text }).eq('id', t.id);
  };
  const removeTask = async (t: Assignment) => {
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    await supabase.from('assignments').delete().eq('id', t.id);
  };
  const moveTasks = async (moves: { id: string; due_date: string }[]) => {
    setTasks((ts) => ts.map((x) => { const m = moves.find((y) => y.id === x.id); return m ? { ...x, due_date: m.due_date, status: x.done ? x.status : 'todo' } : x; }));
    for (const m of moves) await supabase.from('assignments').update({ due_date: m.due_date }).eq('id', m.id);
  };

  const flash = (m?: string) => { if (!m) return; setToast(m); window.setTimeout(() => setToast((t) => (t === m ? '' : t)), 4000); };
  const onSheetSaved = (m?: string) => { setSheet(null); flash(m); load(); };
  const openAdd = (date: string) => setSheet({ kind: 'add', date });

  const main = seg === 'day' || seg === 'week' || seg === 'month';
  const isEmpty = !loading && tasks.length === 0 && courses.length === 0;
  const weeksCourse = courses.find((c) => c.id === weeksCourseId) || null;

  // '편입 공식 일정'은 상단 '편입 일정' 탭으로 올라갔으므로 아래 링크에서는 뺌(중복 방지).
  const links: { id: Seg; label: string }[] = [
    { id: 'curriculum', label: '커리큘럼 관리' }, { id: 'materials', label: '교재 진도' },
    { id: 'schedule', label: '시험 일정' },
  ];

  return (
    <div className="mt-4">
      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-[75] max-w-[90vw] px-4 py-2.5 rounded-control bg-neutral-800 text-white text-caption font-medium shadow-lg">{toast}</div>
      )}
      {sheet?.kind === 'add' && (
        <AddTaskSheet today={today} date={sheet.date < today ? today : sheet.date} profile={profile} courses={courses} tasks={tasks} onClose={() => setSheet(null)} onSaved={onSheetSaved} />
      )}
      {sheet?.kind === 'lectureNew' && (
        <LectureAssignSheet today={today} date={today} profile={profile} courses={courses} tasks={tasks} initialNew onBack={() => setSheet(null)} onSaved={onSheetSaved} />
      )}

      {/* 1차 탭: 내 플랜 / 편입 일정(공식 달력) — 플랜 들어가면 바로 보이게 */}
      <div className="kk-hubtabs mb-4 grid grid-cols-2 border-b border-line" aria-label="플랜 보기">
        {([['myplan', '내 플랜'], ['official', '편입 일정']] as [TopTab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => setTopTab(id)} aria-pressed={topTab === id}
            className={`min-h-touch border-b-2 text-body font-bold transition-colors ${topTab === id ? 'border-primary-600 text-primary-800' : 'border-transparent text-neutral-600'}`}>
            {label}
          </button>
        ))}
      </div>

      {topTab === 'official' ? (
        <TransferCalendar />
      ) : (
      <>
      {main && (
        <>
          {/* 탭 제목 '플랜'은 앱 상단 바에 있어요 */}
          {!isEmpty && <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
            <p className="text-caption font-bold text-neutral-700">학습 달력</p>
            <div className="flex items-center gap-1 rounded-control bg-neutral-100 p-1" aria-label="달력 범위">
              {([['day', '일', '일간'], ['week', '주', '주간'], ['month', '월', '월간']] as const).map(([id, label, full]) => (
                <button key={id} aria-label={full} aria-pressed={seg === id} onClick={() => { setSeg(id); setEditing(false); }}
                  className={`size-touch rounded-control text-caption font-bold ${seg === id ? 'bg-paper text-primary-800 shadow-card' : 'text-neutral-600'}`}>{label}</button>
              ))}
            </div>
          </div>}
          <div className="flex items-center justify-end">
            {seg === 'day' && !isEmpty && (
              <button onClick={() => setEditing((v) => !v)} aria-pressed={editing} className="kk-text">
                {editing ? <><Check size={14} /> 완료</> : <><PencilLine size={14} /> 편집</>}
              </button>
            )}
          </div>
        </>
      )}

      {loading ? (
        <LoadingCards />
      ) : main && isEmpty ? (
        <FirstPlan onRecommend={() => setSheet({ kind: 'lectureNew' })} onAdd={() => openAdd(today)} />
      ) : seg === 'day' ? (
        <DayView today={today} sel={sel} setSel={setSel} allTasks={tasks} dday={dday} editing={editing} notes={notes} onOpenReview={onOpenReview} onOpenExam={onOpenExam} official={official}
          onCycle={cycleTask} onProgress={setProgress} onRemove={removeTask} onMove={moveTasks} />
      ) : seg === 'week' ? (
        <WeekView tasks={tasks} today={today} onToggle={toggleDone} onMove={moveTasks} onAdd={(d) => openAdd(d)} official={official} onPickOfficial={() => setSeg('official')} />
      ) : seg === 'month' ? (
        <MonthView tasks={tasks} today={today} dday={dday} onToggle={toggleDone} onAdd={(d) => openAdd(d)} onPickDay={(d) => { setSel(d); setSeg('day'); }} official={official} hasOffSchools={offSchools.length > 0} offUndated={offUndated} onPickOfficial={() => setSeg('official')} />
      ) : seg === 'curriculum' ? (
        <CurriculumList courses={courses} tasks={tasks} onBack={() => setSeg('day')} onAdd={() => setSheet({ kind: 'lectureNew' })}
          onOpenWeeks={(c) => { setWeeksCourseId(c.id); setSeg('weeks'); }} onChanged={load} />
      ) : seg === 'weeks' && weeksCourse ? (
        <WeekPlan key={weeksCourse.id} course={weeksCourse} tasks={tasks} profile={profile} onBack={() => { setSeg('curriculum'); load(); }}
          onChanged={(m) => { flash(m); load(); }} />
      ) : seg === 'schedule' ? (
        <ScheduleView targetSchool={profile?.target_school} onBack={() => setSeg('week')} onOpenCalendar={() => setSeg('official')} />
      ) : seg === 'materials' ? (
        <><BackHead title="교재 진도" onBack={() => { setSeg('day'); load(); }} /><MaterialsTab /></>
      ) : seg === 'official' ? (
        <><BackHead title="편입 공식 일정" onBack={() => setSeg('day')} /><TransferCalendar /></>
      ) : seg === 'exam' ? (
        <><BackHead title="내 캘린더" onBack={() => setSeg('day')} /><ExamCalendar /></>
      ) : (
        <><BackHead title="플랜" onBack={() => setSeg('day')} /></>
      )}

      {main && !loading && (
        <div className="flex justify-center gap-4 mt-6 mb-2">
          {links.map((l) => (
            <button key={l.id} onClick={() => { setSeg(l.id); setEditing(false); }} className="text-caption font-bold text-neutral-600">{l.label}</button>
          ))}
        </div>
      )}
      {seg === 'day' && !loading && !isEmpty && !sheet && <div className="h-action">
        {createPortal(<div className="kk-plan-fab"><button type="button" onClick={() => openAdd(sel)} aria-label="할 일 추가" className="grid size-action place-items-center rounded-pill bg-primary-600 text-white shadow-floating hover:bg-primary-700"><Plus size={24} aria-hidden="true" /></button></div>, portalTarget())}
      </div>}
      </>
      )}
    </div>
  );
}

// ---------- 상태 · 플랜 처음 ----------
function FirstPlan({ onRecommend, onAdd }: { onRecommend: () => void; onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center text-center pt-14 pb-6 px-2">
      <CalendarPlus size={52} strokeWidth={1.5} className="text-primary-400 mb-4" />
      <p className="text-section font-bold text-neutral-900">첫 플랜을 만들어 볼까요?</p>
      <p className="text-body text-neutral-600 mt-2 leading-relaxed max-w-[330px]">듣는 인강과 수강 기간을 알려 주면 주간 플랜을 먼저 짜 드려요. 마음에 안 들면 바로 고칠 수 있어요.</p>
      <button onClick={onRecommend} className={`${primaryBtn} mt-7`}>추천 플랜 받기</button>
      <button onClick={onAdd} className="w-full mt-2.5 min-h-action py-3.5 rounded-2xl bg-primary-100 text-primary-800 text-section font-bold">할 일 직접 추가</button>
    </div>
  );
}

// ---------- 일간 (WF 31) ----------
const ORDER_KEY = (d: string) => `kkojib_plan_order_${d}`;
const KIND_RANK: Record<Kind, number> = { lecture: 0, exam: 1, custom: 2 };
function DayView({ today, sel, setSel, allTasks, dday, editing, notes, onOpenReview, onOpenExam, official = [], onCycle, onProgress, onRemove, onMove }: {
  today: string; sel: string; setSel: (d: string) => void; allTasks: Assignment[]; dday: { label: string; n: number } | null; editing: boolean;
  notes?: Note[]; onOpenReview?: () => void; onOpenExam?: (title?: string) => void; official?: OffEvt[];
  onCycle: (t: Assignment) => void; onProgress: (t: Assignment, text: string) => void; onRemove: (t: Assignment) => void;
  onMove: (m: { id: string; due_date: string }[]) => Promise<void>;
}) {
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(sel), i)), [sel]);
  const { profile } = useAuth();
  // 오늘의 복습 (홈과 같은 계산) · 피그마 WF 31 '복습 +1알 · 오늘의 복습 N개 · 시작'
  const [review, setReview] = useState<ReviewCounts | null>(null);
  useEffect(() => {
    if (!profile?.id || !onOpenReview) return;
    let alive = true;
    loadReviewCounts(profile.id, notes || []).then((r) => { if (alive) setReview(r); }).catch(() => {});
    return () => { alive = false; };
  }, [profile?.id, notes, onOpenReview]);
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => { try { setOrder(JSON.parse(localStorage.getItem(ORDER_KEY(sel)) || '[]')); } catch { setOrder([]); } }, [sel]);
  const tasks = useMemo(() => {
    const list = allTasks.filter((t) => t.due_date === sel);
    const rank = (t: Assignment) => { const i = order.indexOf(t.id); return i >= 0 ? i : 1000 + KIND_RANK[kindOf(t.kind)]; };
    return [...list].sort((a, b) => (editing ? 0 : Number(!!a.done) - Number(!!b.done)) || rank(a) - rank(b));
  }, [allTasks, sel, order, editing]);
  const moveOrder = (idx: number, dir: -1 | 1) => {
    const ids = tasks.map((t) => t.id); const j = idx + dir; if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    setOrder(ids); try { localStorage.setItem(ORDER_KEY(sel), JSON.stringify(ids)); } catch { /* ignore */ }
  };
  const doneN = tasks.filter((t) => t.done).length;
  const isToday = sel === today;
  const dotOf = (d: string) => {
    const ts = allTasks.filter((t) => t.due_date === d); if (!ts.length) return 'none';
    const dn = ts.filter((t) => t.done).length; return dn === ts.length ? 'done' : dn > 0 || ts.some((t) => t.status === 'partial') ? 'part' : d < today ? 'miss' : 'todo';
  };
  const dotCls: Record<string, string> = { done: 'bg-success', part: 'bg-primary-400', miss: 'bg-primary-600', todo: 'bg-primary-200', none: 'bg-transparent' };

  // 밀린 할 일 → 보강일로 옮기기 / 되돌리기
  const makeup = getMakeupDay();
  const overdue = allTasks.filter((t) => t.due_date && t.due_date < today && !t.done);
  const [undo, setUndo] = useState<{ moves: { id: string; due_date: string }[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const moveOverdue = async (task: Assignment) => {
    if (busy || !task.due_date) return;
    setBusy(true);
    const tgt = makeupDateFrom(today, makeup);
    await onMove([{ id: task.id, due_date: tgt }]);
    setUndo({ moves: [{ id: task.id, due_date: task.due_date }], label: task.title });
    setBusy(false);
  };
  const doUndo = async () => { if (!undo) return; setBusy(true); await onMove(undo.moves); setUndo(null); setBusy(false); };
  const dateLabel = `${Number(sel.slice(5, 7))}월 ${Number(sel.slice(8, 10))}일 ${dowOf(sel)}요일`;
  const left = tasks.filter((t) => !t.done);
  const leftSummary = (['lecture', 'exam', 'custom'] as Kind[]).map((k) => [KIND_TAG[k][0], left.filter((t) => kindOf(t.kind) === k).length] as [string, number]).filter(([, n]) => n > 0).map(([l, n]) => `${l} ${n}`).join(' · ');

  return (
    <div className="space-y-3.5">
      {/* 이번 주 날짜 띠 */}
      <div className={`${cardCls} grid grid-cols-7 py-2`}>
        {weekDays.map((d) => {
          const on = d === sel; const dot = dotOf(d);
          return (
            <button key={d} onClick={() => setSel(d)} aria-pressed={on} className={`flex min-h-touch min-w-0 flex-col items-center gap-1 rounded-control py-1.5 ${on ? 'bg-primary-600' : ''}`}>
              <span className={`text-caption font-medium ${on ? 'text-white' : dowOf(d) === '일' ? 'text-primary-700' : 'text-neutral-600'}`}>{dowOf(d)}</span>
              <span className={`text-section font-bold ${on ? 'text-white' : d === today ? 'text-primary-600' : 'text-neutral-800'}`}>{Number(d.slice(8, 10))}</span>
              <span className="flex items-center gap-1 h-[7px]"><span className={`w-1.5 h-1.5 rounded-full ${on && dot !== 'none' ? 'bg-paper' : dotCls[dot]}`} />{official.some(e => e.date === d) && <OffMark />}</span>
            </button>
          );
        })}
      </div>

      {/* 요약 */}
      <section className="kk-card flex items-center gap-3 border-primary-200 bg-primary-50">
        <ProgressRing value={doneN} total={tasks.length} label="계획 진행률" />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium text-neutral-600">{dateLabel}{isToday ? '' : sel < today ? ' · 지난 날' : ''}</p>
          <h2 className="mt-1 text-section text-neutral-900">{tasks.length ? `할 일 ${tasks.length}개 중 ${doneN}개 완료` : '계획된 할 일이 없어요'}</h2>
          <p className="mt-1 text-caption text-neutral-700">{left.length ? `남은 할 일 · ${leftSummary}` : tasks.length ? '계획한 공부를 다 했어요.' : '새 할 일을 추가해 보세요.'}</p>
          {dday && <p className="mt-1 text-caption text-primary-800">{dday.label} <span className="kk-number font-bold">{dday.n === 0 ? 'D-Day' : `D-${dday.n}`}</span></p>}
        </div>
      </section>
      {undo && <div className="flex items-center gap-2 text-caption" role="status"><span className="flex-1">{undo.label} · {makeup}요일로 옮겼어요.</span><AppButton variant="text" onClick={doUndo} disabled={busy}>되돌리기</AppButton></div>}
      {isToday && overdue.length > 0 && <section className="divide-y divide-line rounded-card border border-line bg-paper px-card" aria-label="못 끝낸 할 일">
        {overdue.map(t => <div key={t.id} className="flex items-center gap-2 py-2">
          <span className="min-w-0 flex-1"><span className="block text-caption font-bold text-neutral-800">{t.title}</span><span className="text-micro font-medium text-neutral-600">못 끝낸 할 일 · {mdOf(t.due_date!)}</span></span>
          <AppButton variant="text" onClick={() => void moveOverdue(t)} disabled={busy}>옮기기</AppButton>
        </div>)}
      </section>}

      {/* 공식 일정(주황) — 내 할 일과 나눠서 */}
      <OffList evts={official.filter(e => e.date === sel)} title={`${isToday ? '오늘' : '이날'} 편입 공식 일정`} />

      {/* 할 일 */}
      <div className="flex items-center px-0.5">
        <p className="text-body font-bold text-neutral-800">{isToday ? '오늘 할 일' : '이날 할 일'}</p>
        <p className="ml-auto text-micro text-neutral-500">{editing ? '화살표로 순서를 바꿔요' : '한 번 누르면 완료 · 두 번 일부'}</p>
      </div>
      <div className={`${cardCls} overflow-hidden`}>
      {tasks.length === 0 && !(sel === today && review && onOpenReview) && (
        <p className="text-caption text-neutral-600 text-center py-6">할 일이 없어요. 아래에서 추가해 보세요.</p>
      )}
      {tasks.map((t, idx) => {
        const kd = kindOf(t.kind); const [tag, bg, fg] = KIND_TAG[kd];
        const sub = (t.detail || '').split('\n')[0];
        return (
          <div key={t.id} className={`px-4 py-3.5 ${idx > 0 ? 'border-t border-line' : ''}`}>
            <div className="flex items-center gap-3">
              <button onClick={() => onCycle(t)} aria-label="완료 표시 바꾸기" aria-pressed={!!t.done}
                className="grid size-touch shrink-0 place-items-center rounded-control">
                <span className={`grid size-6 place-items-center rounded-md border-2 text-micro font-bold ${t.done ? 'bg-primary-600 border-primary-600 text-white' : t.status === 'partial' ? 'bg-primary-100 border-primary-600 text-primary-700' : 'border-neutral-300 text-transparent'}`}>
                  {t.status === 'partial' && !t.done ? '△' : <Check key={String(t.done)} size={14} strokeWidth={3} className={t.done ? 'kk-check' : ''} />}
                </span>
              </button>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 mb-1">
                  <span className="px-1.5 py-px rounded-md text-micro font-bold" style={{ background: bg, color: fg }}>{tag}</span>
                  {t.status === 'partial' && !t.done && <span className="px-1.5 py-px rounded-md text-micro font-bold bg-primary-100 text-primary-600">일부</span>}
                </span>
                <span className={`block text-section font-bold ${t.done ? 'line-through text-neutral-500' : 'text-neutral-900'}`}>{t.title}</span>
                {(sub || t.done) && <span className="mt-0.5 block text-caption text-neutral-600">{[sub, t.done ? '끝냈어요' : ''].filter(Boolean).join(' · ')}</span>}
              </span>
              {!editing && !t.done && kd === 'exam' && onOpenExam && (
                <button onClick={() => onOpenExam(t.title)} className="shrink-0 px-3.5 py-2 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">시작</button>
              )}
            </div>
            {editing && (
              <div className="flex justify-end gap-0.5">
                <button onClick={() => moveOrder(idx, -1)} disabled={idx === 0} aria-label="위로" className="kk-icon text-neutral-600 disabled:opacity-30"><ChevronUp size={18} /></button>
                <button onClick={() => moveOrder(idx, 1)} disabled={idx === tasks.length - 1} aria-label="아래로" className="kk-icon text-neutral-600 disabled:opacity-30"><ChevronDown size={18} /></button>
                <button onClick={() => onRemove(t)} aria-label="할 일 삭제" className="kk-icon text-danger"><Trash2 size={16} /></button>
              </div>
            )}
            {t.status === 'partial' && !t.done && (
              <div className="flex items-center gap-2 mt-2.5 pl-[36px]">
                <span className="text-caption font-bold text-primary-700 shrink-0">한 만큼</span>
                <input aria-label="진행 메모" defaultValue={t.progress || ''} onBlur={(e) => onProgress(t, e.target.value)} placeholder="예: 3강 중 1강 · 20단어"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-control bg-neutral-100 text-caption focus:outline-none" />
              </div>
            )}
          </div>
        );
      })}
      {sel === today && review && onOpenReview && (
        <div className={`px-4 py-3.5 ${tasks.length > 0 ? 'border-t border-line' : ''}`}>
          <div className="flex items-center gap-3">
            <span className={`w-[24px] h-[24px] rounded-lg border-2 flex items-center justify-center shrink-0 ${review.total === 0 ? 'bg-primary-600 border-primary-600 text-white' : 'border-primary-300 text-transparent'}`}><Check size={14} strokeWidth={3} /></span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 mb-1">
                <span className="px-1.5 py-px rounded-md text-micro font-bold bg-primary-100 text-primary-600">복습</span>
                <span className="px-1.5 py-px rounded-md text-micro font-bold bg-primary-100 text-primary-600">+1알</span>
              </span>
              <span className={`block text-section font-bold truncate ${review.total === 0 ? 'line-through text-neutral-500' : 'text-neutral-900'}`}>{review.total === 0 ? '오늘의 복습' : `오늘의 복습 ${review.total}개`}</span>
              <span className="block text-micro text-neutral-600 truncate mt-0.5">{review.sub}</span>
            </span>
            {review.total > 0 && <button onClick={onOpenReview} className="shrink-0 px-3.5 py-2 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold">시작</button>}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

// ---------- 목표 묶기 (주간·월간) ----------
interface Goal { key: string; title: string; sub: string; done: number; total: number; unit: string; tasks: Assignment[] }
function groupGoals(list: Assignment[]): Goal[] {
  const m = new Map<string, Assignment[]>();
  for (const t of list) {
    const r = kindOf(t.kind) === 'lecture' ? parseRange(t.title) : null;
    const k = r ? `L:${r.base}` : `T:${t.title || '기타'}`;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(t);
  }
  return [...m.entries()].map(([key, ts]) => {
    if (key.startsWith('L:')) {
      let a = Infinity, b = 0, done = 0, total = 0, unit = '강';
      for (const t of ts) { const r = parseRange(t.title)!; a = Math.min(a, r.a); b = Math.max(b, r.b); unit = r.unit; const n = r.b - r.a + 1; total += n; if (t.done) done += n; }
      return { key, title: key.slice(2), sub: a === b ? `${a}${unit}` : `${a}~${b}${unit}`, done, total, unit, tasks: ts };
    }
    const dets = [...new Set(ts.map((t) => (t.detail || '').split('\n')[0].trim()).filter(Boolean))];
    return { key, title: key.slice(2), sub: dets.slice(0, 2).join(' · '), done: ts.filter((t) => t.done).length, total: ts.length, unit: kindOf(ts[0].kind) === 'exam' ? '회' : '개', tasks: ts };
  });
}
function GoalList({ goals, onToggle, empty, percent }: { goals: Goal[]; onToggle: (t: Assignment) => void; empty: string; percent?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!goals.length) return <p className={`${cardCls} text-caption text-neutral-600 text-center py-6`}>{empty}</p>;
  return (
    <div className={`${cardCls} px-4`}>
      {goals.map((g, i) => {
        const pct = g.total ? Math.round((g.done / g.total) * 100) : 0;
        const color = '#734db8';
        const isOpen = open === g.key;
        return (
          <div key={g.key} className={`py-3.5 ${i < goals.length - 1 ? 'border-b border-line' : ''}`}>
            <button onClick={() => setOpen(isOpen ? null : g.key)} className="w-full flex items-center gap-2 text-left">
              <span className="flex-1 min-w-0 truncate">
                <span className="text-body font-bold text-neutral-900">{g.title}</span>
                {(percent || g.sub) && <span className="text-micro text-neutral-600 ml-1.5">{percent ? `${g.done} / ${g.total}${g.unit}` : g.sub}</span>}
              </span>
              <span className="text-caption font-bold shrink-0 tabular-nums" style={{ color }}>{percent ? `${pct}%` : `${g.done}/${g.total}${g.unit}`}</span>
            </button>
            <div className="h-[6px] rounded-full bg-primary-100 mt-2 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${Math.max(pct, 2)}%`, background: color }} /></div>
            {isOpen && (
              <div className="mt-2.5 space-y-1.5">
                {g.tasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-2.5">
                    <button onClick={() => onToggle(t)} aria-label="완료 표시" className={`w-[20px] h-[20px] rounded-[6px] border-2 flex items-center justify-center shrink-0 ${t.done ? 'bg-primary-600 border-primary-600 text-white' : 'border-primary-300 text-transparent'}`}><Check size={12} strokeWidth={3} /></button>
                    <span className={`flex-1 min-w-0 truncate text-caption ${t.done ? 'line-through text-neutral-500' : 'text-neutral-800'}`}>{t.title}</span>
                    <span className="text-micro text-neutral-600 shrink-0">{t.due_date ? `${mdOf(t.due_date)} (${dowOf(t.due_date)})` : ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------- 주간 (WF 32) ----------
function WeekView({ tasks, today, onToggle, onMove, onAdd, official = [], onPickOfficial }: {
  tasks: Assignment[]; today: string; onToggle: (t: Assignment) => void; onMove: (m: { id: string; due_date: string }[]) => Promise<void>; onAdd: (d: string) => void; official?: OffEvt[]; onPickOfficial?: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const monday = addDays(mondayOf(today), offset * 7);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const [moving, setMoving] = useState(false);
  const [pickDay, setPickDay] = useState(false);
  const [makeupDay, setMakeupDay] = useState<string>(getMakeupDay);
  const setMakeup = (d: string) => { setMakeupDay(d); setPickDay(false); try { localStorage.setItem(MAKEUP_KEY, d); } catch { /* ignore */ } };
  const weekSet = new Set(weekDays);
  const wt = tasks.filter((t) => t.due_date && weekSet.has(t.due_date));
  const overdue = tasks.filter((t) => t.due_date && t.due_date < today && !t.done);
  const goals = groupGoals(wt);
  const wDone = wt.filter((t) => t.done).length;
  const wPct = wt.length ? Math.round((wDone / wt.length) * 100) : 0;
  const gatherOverdue = async () => {
    if (moving || !overdue.length) return;
    setMoving(true);
    const tgt = makeupDateFrom(today, makeupDay);
    await onMove(overdue.map((t) => ({ id: t.id, due_date: tgt })));
    setMoving(false);
  };
  const wkLabel = offset === 0 ? ' · 이번 주' : offset === -1 ? ' · 지난 주' : offset === 1 ? ' · 다음 주' : '';
  const sameMonth = monday.slice(5, 7) === weekDays[6].slice(5, 7);
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-center gap-3">
        <button onClick={() => setOffset((o) => o - 1)} aria-label="이전 주" className="p-1 text-neutral-600"><ChevronLeft size={18} /></button>
        <p className="text-section font-bold text-neutral-900">{Number(monday.slice(5, 7))}월 {Number(monday.slice(8))}일 – {sameMonth ? '' : `${Number(weekDays[6].slice(5, 7))}월 `}{Number(weekDays[6].slice(8))}일{wkLabel}</p>
        <button onClick={() => setOffset((o) => o + 1)} aria-label="다음 주" className="p-1 text-neutral-600"><ChevronRight size={18} /></button>
      </div>

      <div className={`${cardCls} p-4`}>
        <div className="flex items-center">
          <p className="text-section font-bold text-neutral-900">{wt.length ? `${wt.length}개 중 ${wDone}개 끝냈어요` : '이 주에는 할 일이 없어요'}</p>
          <p className="ml-auto text-section font-bold text-primary-600 tabular-nums">{wPct}%</p>
        </div>
        <div className="flex justify-between items-end mt-3.5">
          {weekDays.map((d) => {
            const ts = tasks.filter((t) => t.due_date === d); const dn = ts.filter((t) => t.done).length;
            const h = ts.length ? Math.max(dn ? 12 : 0, Math.round((dn / ts.length) * 64)) : 0;
            const isT = d === today; const mk = dowOf(d) === makeupDay;
            const col = dn === ts.length ? '#3d8f61' : isT ? '#734db8' : '#b9a3e8';
            return (
              <div key={d} className="flex flex-col items-center gap-1">
                <div className="w-[28px] h-16 rounded-lg bg-primary-100 relative overflow-hidden"><div className="absolute bottom-0 inset-x-0 rounded-lg" style={{ height: h, background: col }} /></div>
                <span className={`text-micro font-bold tabular-nums ${isT ? 'text-primary-600' : 'text-neutral-600'}`}>{dn}/{ts.length}</span>
                <span className={`text-micro ${isT ? 'font-bold text-primary-600' : mk ? 'font-medium text-primary-600' : 'font-medium text-neutral-800'}`}>{mk ? `${dowOf(d)} 보강` : dowOf(d)}</span>
                <span className="h-[7px]">{official.some(e => e.date === d) && <OffMark />}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 -mt-1">
        <span className="inline-flex items-center gap-1 text-micro font-medium text-neutral-600"><span className="w-[7px] h-[7px] rounded-full bg-primary-400" />내 플랜</span>
        <span className="inline-flex items-center gap-1 text-micro font-medium text-neutral-600"><OffMark />편입 공식 일정</span>
      </div>
      <OffList evts={official.filter(e => weekSet.has(e.date))} title="이 주 편입 공식 일정" onPick={onPickOfficial} />

      <div className="rounded-xl bg-primary-100 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-caption text-neutral-600">{makeupDay}요일은 보강일이에요. 못 끝낸 할 일은 이날 채우세요.</p>
          <button onClick={() => setPickDay((v) => !v)} className="text-caption font-bold text-primary-600 shrink-0">요일 변경</button>
        </div>
        {pickDay && (
          <div className="flex gap-1.5 mt-2">
            {['월', '화', '수', '목', '금', '토', '일'].map((d) => (
              <button key={d} onClick={() => setMakeup(d)} className={`flex-1 py-1.5 rounded-lg text-micro font-bold ${makeupDay === d ? 'bg-primary-600 text-white' : 'bg-paper text-primary-600'}`}>{d}</button>
            ))}
          </div>
        )}
      </div>

      {overdue.length > 0 && (
        <>
          <div className="flex items-center px-0.5">
            <p className="text-body font-bold text-neutral-800">밀린 할 일 <span className="text-neutral-500">{overdue.length}</span></p>
            <button onClick={gatherOverdue} disabled={moving} className="ml-auto text-caption font-bold text-primary-600 disabled:opacity-50">{moving ? '옮기는 중...' : `${makeupDay}요일에 모아서 하기`}</button>
          </div>
          <div className={`${cardCls} overflow-hidden`}>
            {overdue.map((t, i) => (
              <div key={t.id} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-line' : ''}`}>
                <button onClick={() => onToggle(t)} aria-label="완료" className="w-[22px] h-[22px] rounded-lg border-2 border-primary-300 flex items-center justify-center shrink-0 text-transparent hover:border-primary-600"><Check size={13} strokeWidth={3} /></button>
                <span className="flex-1 min-w-0">
                  <span className="block text-body font-bold text-neutral-900 truncate">{t.title}{t.detail ? ` · ${t.detail.split('\n')[0]}` : ''}</span>
                  <span className="block text-micro text-neutral-600">{t.due_date ? `${mdOf(t.due_date)} ${dowOf(t.due_date)}요일에 못 함` : ''}</span>
                </span>
                <span className="shrink-0 px-2 py-1 rounded-lg bg-primary-100 text-micro font-bold text-primary-600">{makeupDay}요일</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="flex items-center px-0.5">
        <p className="text-body font-bold text-neutral-800">{offset === 0 ? '이번 주 목표' : '이 주 목표'}</p>
        <p className="ml-auto text-micro text-neutral-500">범위와 수량으로 정해요 · 눌러서 펼치기</p>
      </div>
      <GoalList goals={goals} onToggle={onToggle} empty="이 주 목표가 없어요. 아래에서 추가해 보세요." />
      <button onClick={() => onAdd(monday > today ? monday : today)} className={addBtnCls}><Plus size={16} /> 주간 목표 추가</button>
    </div>
  );
}

// ---------- 월간 (WF 33) ----------
function MonthView({ tasks, today, dday, onToggle, onAdd, onPickDay, official = [], hasOffSchools = false, offUndated = [], onPickOfficial }: {
  tasks: Assignment[]; today: string; dday: { label: string; n: number } | null; onToggle: (t: Assignment) => void; onAdd: (d: string) => void; onPickDay: (d: string) => void;
  official?: OffEvt[]; hasOffSchools?: boolean; offUndated?: { school: string; note: string }[]; onPickOfficial?: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const base = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + offset, 1));
  const ym = isoOf(base).slice(0, 7);
  const monthTasks = tasks.filter((t) => t.due_date && t.due_date.slice(0, 7) === ym);
  const goals = groupGoals(monthTasks);
  const doneN = monthTasks.filter((t) => t.done).length;
  const avg = goals.length ? Math.round(goals.reduce((s, g) => s + (g.total ? g.done / g.total : 0), 0) / goals.length * 100) : 0;
  const first = ym + '-01';
  const startPad = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
  const cells: string[] = [];
  for (let i = startPad; i > 0; i--) cells.push(addDays(first, -i));
  for (let i = 0; i < daysIn; i++) cells.push(addDays(first, i));
  while (cells.length % 7) cells.push(addDays(cells[cells.length - 1], 1));
  // 앞으로 잡힌 할 일도 '내 플랜'(보라)으로 보여 줘요
  const planOf = (d: string) => d > today && tasks.some((t) => t.due_date === d);
  const stateOf = (d: string) => {
    const ts = tasks.filter((t) => t.due_date === d); if (!ts.length || d > today) return null;
    const dn = ts.filter((t) => t.done).length; return dn === ts.length ? 'done' : dn > 0 || ts.some((t) => t.status === 'partial') ? 'part' : 'miss';
  };
  const dot: Record<string, string> = { done: 'bg-success', part: 'bg-primary-400', miss: 'bg-danger/30' };
  const studied = cells.filter((d) => d.slice(0, 7) === ym && (stateOf(d) === 'done' || stateOf(d) === 'part')).length;
  let streak = 0;
  for (let d = today, i = 0; i < 400; d = addDays(d, -1), i++) {
    const st = stateOf(d);
    if (st === 'done' || st === 'part') streak++;
    else if (d !== today) break;
  }
  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-2 px-0.5">
        <button onClick={() => setOffset((o) => o - 1)} aria-label="이전 달" className="p-0.5 text-neutral-600"><ChevronLeft size={18} /></button>
        <p className="text-section font-bold text-neutral-900">{ym.slice(0, 4)}년 {Number(ym.slice(5))}월</p>
        <button onClick={() => setOffset((o) => o + 1)} aria-label="다음 달" className="p-0.5 text-neutral-600"><ChevronRight size={18} /></button>
        {dday && <span className="ml-auto px-2 py-1 rounded-lg bg-primary-100 text-micro font-bold text-primary-800">{dday.label} {dday.n === 0 ? 'D-day' : `D-${dday.n}`}</span>}
      </div>
      <div className={`${cardCls} px-3 py-3.5`}>
        <div className="grid grid-cols-7 text-center mb-1.5">
          {['월', '화', '수', '목', '금', '토', '일'].map((d) => <span key={d} className={`text-micro font-medium ${d === '일' ? 'text-primary-600' : 'text-neutral-600'}`}>{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {cells.map((d, i) => {
            const inMonth = d.slice(0, 7) === ym; const isT = d === today; const st = inMonth ? stateOf(d) : null;
            return (
              <button key={d} onClick={() => onPickDay(d)} className={`mx-auto w-10 h-11 rounded-xl flex flex-col items-center justify-center gap-1 ${isT ? 'bg-primary-600' : ''}`}>
                <span className={`text-body ${isT ? 'font-bold text-white' : !inMonth ? 'font-medium text-neutral-500' : i % 7 === 6 ? 'font-medium text-primary-600' : 'font-medium text-neutral-800'}`}>{Number(d.slice(8))}</span>
                <span className="flex items-center gap-1 h-[7px]">
                  <span className={`w-1.5 h-1.5 rounded-full ${isT ? 'bg-paper' : st ? dot[st] : inMonth && planOf(d) ? 'bg-primary-600' : 'bg-transparent'}`} />
                  {inMonth && official.some(e => e.date === d) && <OffMark />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 px-1">
          <span className="text-micro font-bold text-primary-600">내 플랜</span>
          {[['할 일', 'bg-primary-600'], ['완료', 'bg-success'], ['진행중', 'bg-primary-400'], ['미완료', 'bg-danger/30']].map(([l, c]) => <span key={l} className="inline-flex items-center gap-1 text-micro font-medium text-neutral-600"><span className={`w-[7px] h-[7px] rounded-full ${c}`} />{l}</span>)}
          <span className="inline-flex items-center gap-1 text-micro font-bold text-primary-600"><OffMark />편입 공식 일정</span>
        </div>
      </div>

      {hasOffSchools
        ? <OffList evts={official.filter(e => e.date.slice(0, 7) === ym)} title={`${Number(ym.slice(5))}월 편입 공식 일정`} onPick={onPickOfficial} empty="이 달엔 고른 학교의 원서접수·필기 날짜가 없어요." undated={offUndated} />
        : (
          <button onClick={onPickOfficial} className={`w-full text-left rounded-card ${OFF.bg} px-4 py-3`}>
            <span className={`flex items-center gap-1.5 text-body font-bold ${OFF.text}`}><OffMark />편입 공식 일정도 같이 볼까요?</span>
            <span className="block text-caption text-primary-600 mt-0.5">목표 학교를 정하거나 편입 공식 일정에서 학교를 고르면, 원서접수·필기 날짜가 내 플랜 달력에 같이 떠요.</span>
          </button>
        )}

      <div className="grid grid-cols-3 gap-2">
        {[[`${studied}일`, '공부한 날'], [`${streak}일`, '연속 학습'], [`${doneN}개`, '끝낸 할 일']].map(([a, b]) => (
          <div key={b} className={`${cardCls} px-3 py-3`}><p className="text-display leading-tight font-bold text-neutral-900">{a}</p><p className="text-micro text-neutral-600">{b}</p></div>
        ))}
      </div>

      <div className="flex items-center px-0.5">
        <p className="text-body font-bold text-neutral-800">{offset === 0 ? '이번 달 목표' : '이 달 목표'}</p>
        {goals.length > 0 && <p className="ml-auto text-caption font-bold text-primary-600">평균 {avg}%</p>}
      </div>
      <GoalList goals={goals} onToggle={onToggle} percent empty="이 달 목표가 없어요. 아래에서 추가해 보세요." />
      <button onClick={() => onAdd(first > today ? first : today)} className={addBtnCls}><Plus size={16} /> 월간 목표 추가</button>
    </div>
  );
}
