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

type Seg = 'day' | 'week' | 'month' | 'curriculum' | 'weeks' | 'materials' | 'exam' | 'official' | 'schedule';
// 상단 1차 탭: 내 플랜(일/주/월 계획) vs 편입 일정(공식 달력). 플랜 들어가면 바로 탭으로 나뉘어 보임.
type TopTab = 'myplan' | 'official';
// 편입 공식 일정(주황) — 내 플랜(보라)과 색을 나눠 달력에 같이 보여 줘요.
// 학교: 목표 학교 + '편입 공식 일정'에서 고른 학교(ggozip_cal_schools). 날짜: 원서접수 시작·필기시험 (transfer_schools)
export interface OffEvt { date: string; school: string; kind: '원서접수' | '필기시험'; time: string | null; yego: boolean }
const OFF = { bg: 'bg-[#f1ecfa]', text: 'text-[#734db8]', mark: 'bg-[#a58ad6]' };
// 학교명 맞추기: '홍익대학교 경영학과'→'홍익대', '이화여자대학교'→'이화여대', '서울여자대학교'→'서울여대'(서울대와 구분)
const nSch = (s: string) => { const t = (s || '').replace(/\s/g, '').replace(/여자대학교/, '여대').replace(/대학교/, '대'); const mm = t.match(/^(.+?(여대|대))/); const camp = t.match(/[A-Za-z가-힣]+캠퍼스|\([^)]+\)/)?.[0] || ''; return mm ? mm[1] + camp : t; };
const shortOff = (s: string) => s.replace(/여자대학교$/, '여대').replace(/대학교$/, '대').replace(/\s*\(.*\)$/, '');
function OffMark({ className = '' }: { className?: string }) { return <span className={`inline-block w-[7px] h-[7px] rotate-45 rounded-[1.5px] ${OFF.mark} ${className}`} />; }
function OffList({ evts, title, onPick, empty, undated = [] }: { evts: OffEvt[]; title: string; onPick?: () => void; empty?: string; undated?: { school: string; note: string }[] }) {
  if (!evts.length && !empty && !undated.length) return null;
  return (
    <div className={`rounded-[20px] ${OFF.bg} px-4 py-3`}>
      <div className="flex items-center mb-1">
        <OffMark className="mr-1.5" />
        <p className={`text-[14px] font-bold ${OFF.text}`}>{title}</p>
        {onPick && <button onClick={onPick} className={`ml-auto text-[12px] font-bold ${OFF.text}`}>학교 고르기</button>}
      </div>
      {evts.length ? evts.map((e, i) => (
        <p key={i} className="flex gap-2 text-[13px] py-0.5">
          <span className="w-[70px] shrink-0 font-bold text-[#734db8] tabular-nums">{Number(e.date.slice(5, 7))}.{Number(e.date.slice(8))} {dowOf(e.date)}</span>
          <span className="min-w-0 text-[#30253f]">{shortOff(e.school)} {e.kind}{e.time ? ` ${e.time}` : ''}{e.yego ? ' (예고)' : ''}</span>
        </p>
      )) : <p className="text-[13px] text-[#734db8]">{empty}</p>}
      {undated.map((u, i) => (
        <p key={'u' + i} className="text-[12px] text-[#734db8] mt-1 leading-relaxed">날짜 미정 · {shortOff(u.school)} — {u.note}</p>
      ))}
    </div>
  );
}
type Sheet = null | { kind: 'add'; date: string } | { kind: 'lectureNew' };

const cardCls = 'rounded-[20px] bg-white';
const addBtnCls = 'w-full flex items-center justify-center gap-1.5 rounded-2xl bg-[#f1ecfa] py-3.5 text-[14px] font-bold text-[#4b2c83] hover:bg-[#ebe4f8] transition-colors';
const primaryBtn = 'w-full py-[15px] rounded-2xl bg-[#734db8] text-white text-[16px] font-bold';
const shortSchool = (s: string) => s.replace(/여자대학교$/, '여대').replace(/대학교$/, '대');

export function PlanTab({ notes, onOpenReview, onOpenExam }: { notes?: Note[]; onOpenReview?: () => void; onOpenExam?: (title?: string) => void } = {}) {
  const { profile } = useAuth();
  const [seg, setSeg] = useState<Seg>('day');
  const [topTab, setTopTab] = useState<TopTab>('myplan');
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
        <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-[75] max-w-[90vw] px-4 py-2.5 rounded-[14px] bg-[#30253f] text-white text-[13px] font-medium shadow-lg">{toast}</div>
      )}
      {sheet?.kind === 'add' && (
        <AddTaskSheet today={today} date={sheet.date < today ? today : sheet.date} profile={profile} courses={courses} tasks={tasks} onClose={() => setSheet(null)} onSaved={onSheetSaved} />
      )}
      {sheet?.kind === 'lectureNew' && (
        <LectureAssignSheet today={today} date={today} profile={profile} courses={courses} tasks={tasks} initialNew onBack={() => setSheet(null)} onSaved={onSheetSaved} />
      )}

      {/* 1차 탭: 내 플랜 / 편입 일정(공식 달력) — 플랜 들어가면 바로 보이게 */}
      <div className="flex gap-1 p-1 rounded-[14px] bg-[#ebe4f8] mb-4">
        {([['myplan', '내 플랜'], ['official', '편입 일정']] as [TopTab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => setTopTab(id)}
            className={`flex-1 text-[14px] font-bold py-2 rounded-[10px] transition-colors ${topTab === id ? 'bg-white text-[#4b2c83] shadow-sm' : 'text-[#6f6a80]'}`}>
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
          <div className="flex items-center justify-end -mt-1 mb-2 px-0.5">
            {seg === 'day' && !isEmpty && (
              <button onClick={() => setEditing((v) => !v)} className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] text-[13px] font-bold ${editing ? 'bg-[#734db8] text-white' : 'bg-[#f1ecfa] text-[#4b2c83]'}`}>
                {editing ? <><Check size={14} /> 완료</> : <><PencilLine size={14} /> 편집</>}
              </button>
            )}
          </div>
          {!isEmpty && (
            <div className="flex gap-1 p-1 rounded-[14px] bg-[#ebe4f8] mb-4">
              {([['day', '일간'], ['week', '주간'], ['month', '월간']] as [Seg, string][]).map(([id, label]) => (
                <button key={id} onClick={() => { setSeg(id); setEditing(false); }}
                  className={`flex-1 text-[14px] font-bold py-2 rounded-[10px] transition-colors ${seg === id ? 'bg-white text-[#4b2c83] shadow-sm' : 'text-[#6f6a80]'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {loading ? (
        <LoadingCards />
      ) : main && isEmpty ? (
        <FirstPlan onRecommend={() => setSheet({ kind: 'lectureNew' })} onAdd={() => openAdd(today)} />
      ) : seg === 'day' ? (
        <DayView today={today} sel={sel} setSel={setSel} allTasks={tasks} dday={dday} editing={editing} notes={notes} onOpenReview={onOpenReview} onOpenExam={onOpenExam} official={official}
          onCycle={cycleTask} onProgress={setProgress} onRemove={removeTask} onMove={moveTasks} onAdd={() => openAdd(sel)} />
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
            <button key={l.id} onClick={() => { setSeg(l.id); setEditing(false); }} className="text-[13px] font-bold text-[#6f6a80]">{l.label}</button>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}

// ---------- 상태 · 플랜 처음 ----------
function FirstPlan({ onRecommend, onAdd }: { onRecommend: () => void; onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center text-center pt-14 pb-6 px-2">
      <CalendarPlus size={52} strokeWidth={1.5} className="text-[#b9a3e8] mb-4" />
      <p className="text-[18px] font-bold text-[#1a1721]">첫 플랜을 만들어 볼까요?</p>
      <p className="text-[14px] text-[#6f6a80] mt-2 leading-relaxed max-w-[330px]">듣는 인강과 수강 기간을 알려 주면 주간 플랜을 먼저 짜 드려요. 마음에 안 들면 바로 고칠 수 있어요.</p>
      <button onClick={onRecommend} className={`${primaryBtn} mt-7`}>추천 플랜 받기</button>
      <button onClick={onAdd} className="w-full mt-2.5 py-[15px] rounded-2xl bg-[#f1ecfa] text-[#4b2c83] text-[16px] font-bold">할 일 직접 추가</button>
    </div>
  );
}

// ---------- 일간 (WF 31) ----------
const ORDER_KEY = (d: string) => `kkojib_plan_order_${d}`;
const KIND_RANK: Record<Kind, number> = { lecture: 0, exam: 1, custom: 2 };
function DayView({ today, sel, setSel, allTasks, dday, editing, notes, onOpenReview, onOpenExam, official = [], onCycle, onProgress, onRemove, onMove, onAdd }: {
  today: string; sel: string; setSel: (d: string) => void; allTasks: Assignment[]; dday: { label: string; n: number } | null; editing: boolean;
  notes?: Note[]; onOpenReview?: () => void; onOpenExam?: (title?: string) => void; official?: OffEvt[];
  onCycle: (t: Assignment) => void; onProgress: (t: Assignment, text: string) => void; onRemove: (t: Assignment) => void;
  onMove: (m: { id: string; due_date: string }[]) => Promise<void>; onAdd: () => void;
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
    return [...list].sort((a, b) => rank(a) - rank(b));
  }, [allTasks, sel, order]);
  const moveOrder = (idx: number, dir: -1 | 1) => {
    const ids = tasks.map((t) => t.id); const j = idx + dir; if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    setOrder(ids); try { localStorage.setItem(ORDER_KEY(sel), JSON.stringify(ids)); } catch { /* ignore */ }
  };
  const doneN = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneN / tasks.length) * 100) : 0;
  const isToday = sel === today;
  const dotOf = (d: string) => {
    const ts = allTasks.filter((t) => t.due_date === d); if (!ts.length) return 'none';
    const dn = ts.filter((t) => t.done).length; return dn === ts.length ? 'done' : dn > 0 || ts.some((t) => t.status === 'partial') ? 'part' : d < today ? 'miss' : 'todo';
  };
  const dotCls: Record<string, string> = { done: 'bg-[#3d8f61]', part: 'bg-[#b9a3e8]', miss: 'bg-[#8f6bd0]', todo: 'bg-[#e5d9f5]', none: 'bg-transparent' };

  // 밀린 할 일 → 보강일로 옮기기 / 되돌리기
  const makeup = getMakeupDay();
  const overdue = allTasks.filter((t) => t.due_date && t.due_date < today && !t.done);
  const [undo, setUndo] = useState<{ moves: { id: string; due_date: string }[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const moveOverdue = async () => {
    if (busy || !overdue.length) return;
    setBusy(true);
    const tgt = makeupDateFrom(today, makeup);
    const prev = overdue.map((t) => ({ id: t.id, due_date: t.due_date as string }));
    await onMove(overdue.map((t) => ({ id: t.id, due_date: tgt })));
    setUndo({ moves: prev, label: `할 일 ${overdue.length}개를` });
    setBusy(false);
  };
  const doUndo = async () => { if (!undo) return; setBusy(true); await onMove(undo.moves); setUndo(null); setBusy(false); };
  const dateLabel = `${Number(sel.slice(5, 7))}월 ${Number(sel.slice(8, 10))}일 ${dowOf(sel)}요일`;
  const left = tasks.filter((t) => !t.done);
  const leftSummary = (['lecture', 'exam', 'custom'] as Kind[]).map((k) => [KIND_TAG[k][0], left.filter((t) => kindOf(t.kind) === k).length] as [string, number]).filter(([, n]) => n > 0).map(([l, n]) => `${l} ${n}`).join(' · ');

  return (
    <div className="space-y-3.5">
      {/* 이번 주 날짜 띠 */}
      <div className={`${cardCls} flex justify-between px-2 py-2.5`}>
        {weekDays.map((d) => {
          const on = d === sel; const dot = dotOf(d);
          return (
            <button key={d} onClick={() => setSel(d)} className={`w-[42px] flex flex-col items-center gap-1 py-1.5 rounded-xl ${on ? 'bg-[#734db8]' : ''}`}>
              <span className={`text-[12px] font-medium ${on ? 'text-[#e9defb]' : dowOf(d) === '일' ? 'text-[#734db8]' : 'text-[#6f6a80]'}`}>{dowOf(d)}</span>
              <span className={`text-[16px] font-bold ${on ? 'text-white' : d === today ? 'text-[#734db8]' : 'text-[#30253f]'}`}>{Number(d.slice(8, 10))}</span>
              <span className="flex items-center gap-1 h-[7px]"><span className={`w-1.5 h-1.5 rounded-full ${on && dot !== 'none' ? 'bg-white' : dotCls[dot]}`} />{official.some(e => e.date === d) && <OffMark />}</span>
            </button>
          );
        })}
      </div>

      {/* 요약 */}
      <div className="rounded-2xl px-4 py-4 text-white bg-[#734db8]">
        <div className="flex items-center">
          <p className="text-[13px] font-medium text-[#e9defb]">{dateLabel}{isToday ? '' : sel < today ? ' · 지난 날' : ''}</p>
          {dday && <p className="ml-auto text-[13px] font-bold">{dday.label} {dday.n === 0 ? 'D-day' : `D-${dday.n}`}</p>}
        </div>
        <p className="text-[18px] font-bold mt-1">{tasks.length === 0 ? '계획된 할 일이 없어요' : doneN === tasks.length ? `할 일 ${tasks.length}개를 모두 끝냈어요` : `할 일 ${tasks.length}개 중 ${doneN}개 완료`}</p>
        <div className="h-2 rounded-full bg-white/25 mt-2.5 overflow-hidden"><div className="h-full rounded-full bg-white transition-all" style={{ width: `${pct}%` }} /></div>
        {left.length > 0 && <p className="text-[13px] text-[#efe6fc] mt-2">남은 할 일 {leftSummary}</p>}
        {(() => {
          if (!isToday) return null;
          const exams = left.filter((t) => kindOf(t.kind) === 'exam').length;
          const rev = review && review.total > 0 ? 1 : 0;
          const n = exams + rev;
          if (n === 0) return null;
          const what = exams > 0 && rev > 0 ? '기출 1세트와 오늘의 복습을' : exams > 0 ? '기출 1세트를' : '오늘의 복습을';
          return <p className="text-[13px] text-[#efe6fc] mt-1">{what} 끝내면 + 포도알 {n}알</p>;
        })()}
      </div>

      {/* 보강일 안내 */}
      {undo ? (
        <div className="flex items-center gap-2 rounded-xl bg-[#f1ecfa] px-3.5 py-2.5">
          <p className="flex-1 text-[13px] text-[#6f6a80]">못 한 {undo.label} {makeup}요일 보강일로 옮겼어요.</p>
          <button onClick={doUndo} disabled={busy} className="text-[13px] font-bold text-[#734db8] shrink-0 disabled:opacity-50">되돌리기</button>
        </div>
      ) : overdue.length > 0 && isToday ? (
        <div className="flex items-center gap-2 rounded-xl bg-[#f1ecfa] px-3.5 py-2.5">
          <p className="flex-1 text-[13px] text-[#6f6a80]">못 끝낸 할 일이 {overdue.length}개 있어요. {makeup}요일 보강일로 옮길까요?</p>
          <button onClick={moveOverdue} disabled={busy} className="text-[13px] font-bold text-[#734db8] shrink-0 disabled:opacity-50">{busy ? '옮기는 중' : '옮기기'}</button>
        </div>
      ) : null}

      {/* 공식 일정(주황) — 내 할 일과 나눠서 */}
      <OffList evts={official.filter(e => e.date === sel)} title={`${isToday ? '오늘' : '이날'} 편입 공식 일정`} />

      {/* 할 일 */}
      <div className="flex items-center px-0.5">
        <p className="text-[14px] font-bold text-[#30253f]">{isToday ? '오늘 할 일' : '이날 할 일'}</p>
        <p className="ml-auto text-[12px] text-[#a39bb5]">{editing ? '화살표로 순서를 바꿔요' : '한 번 누르면 완료 · 두 번 일부'}</p>
      </div>
      <div className={`${cardCls} overflow-hidden`}>
      {tasks.length === 0 && !(sel === today && review && onOpenReview) && (
        <p className="text-[13px] text-[#6f6a80] text-center py-6">할 일이 없어요. 아래에서 추가해 보세요.</p>
      )}
      {tasks.map((t, idx) => {
        const kd = kindOf(t.kind); const [tag, bg, fg] = KIND_TAG[kd];
        const sub = (t.detail || '').split('\n')[0];
        return (
          <div key={t.id} className={`px-4 py-3.5 ${idx > 0 ? 'border-t border-[#f0ebf7]' : ''}`}>
            <div className="flex items-center gap-3">
              <button onClick={() => onCycle(t)} aria-label="완료 표시 바꾸기"
                className={`w-[24px] h-[24px] rounded-[7px] border-2 flex items-center justify-center shrink-0 text-[12px] font-black leading-none ${t.done ? 'bg-[#734db8] border-[#734db8] text-white' : t.status === 'partial' ? 'bg-[#f1ecfa] border-[#734db8] text-[#734db8]' : 'border-[#c9bce6] text-transparent'}`}>
                {t.status === 'partial' && !t.done ? '△' : <Check size={14} strokeWidth={3} />}
              </button>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 mb-1">
                  <span className="px-1.5 py-[1px] rounded-md text-[11px] font-bold" style={{ background: bg, color: fg }}>{tag}</span>
                  {t.status === 'partial' && !t.done && <span className="px-1.5 py-[1px] rounded-md text-[11px] font-bold bg-[#f1ecfa] text-[#734db8]">일부</span>}
                </span>
                <span className={`block text-[16px] font-bold truncate ${t.done ? 'line-through text-[#8b859b]' : 'text-[#1a1721]'}`}>{t.title}</span>
                {(sub || t.done) && <span className="block text-[12px] text-[#6f6a80] truncate mt-0.5">{[sub, t.done ? '끝냈어요' : ''].filter(Boolean).join(' · ')}</span>}
              </span>
              {!editing && !t.done && kd === 'exam' && onOpenExam && (
                <button onClick={() => onOpenExam(t.title)} className="shrink-0 px-3.5 py-2 rounded-xl bg-[#f1ecfa] text-[#4b2c83] text-[13px] font-bold">시작</button>
              )}
              {editing && (
                <span className="flex items-center gap-0.5 shrink-0">
                  <button onClick={() => moveOrder(idx, -1)} disabled={idx === 0} aria-label="위로" className="p-1 text-[#6f6a80] disabled:opacity-30"><ChevronUp size={18} /></button>
                  <button onClick={() => moveOrder(idx, 1)} disabled={idx === tasks.length - 1} aria-label="아래로" className="p-1 text-[#6f6a80] disabled:opacity-30"><ChevronDown size={18} /></button>
                  <button onClick={() => onRemove(t)} aria-label="할 일 삭제" className="p-1 text-[#d65454]"><Trash2 size={16} /></button>
                </span>
              )}
            </div>
            {t.status === 'partial' && !t.done && (
              <div className="flex items-center gap-2 mt-2.5 pl-[36px]">
                <span className="text-[12px] font-bold text-[#734db8] shrink-0">한 만큼</span>
                <input defaultValue={t.progress || ''} onBlur={(e) => onProgress(t, e.target.value)} placeholder="예: 3강 중 1강 · 20단어"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#f6f3fb] text-[12px] focus:outline-none" />
              </div>
            )}
          </div>
        );
      })}
      {sel === today && review && onOpenReview && (
        <div className={`px-4 py-3.5 ${tasks.length > 0 ? 'border-t border-[#f0ebf7]' : ''}`}>
          <div className="flex items-center gap-3">
            <span className={`w-[24px] h-[24px] rounded-[7px] border-2 flex items-center justify-center shrink-0 ${review.total === 0 ? 'bg-[#734db8] border-[#734db8] text-white' : 'border-[#c9bce6] text-transparent'}`}><Check size={14} strokeWidth={3} /></span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 mb-1">
                <span className="px-1.5 py-[1px] rounded-md text-[11px] font-bold bg-[#f1ecfa] text-[#734db8]">복습</span>
                <span className="px-1.5 py-[1px] rounded-md text-[11px] font-bold bg-[#f1ecfa] text-[#734db8]">+1알</span>
              </span>
              <span className={`block text-[16px] font-bold truncate ${review.total === 0 ? 'line-through text-[#8b859b]' : 'text-[#1a1721]'}`}>{review.total === 0 ? '오늘의 복습' : `오늘의 복습 ${review.total}개`}</span>
              <span className="block text-[12px] text-[#6f6a80] truncate mt-0.5">{review.sub}</span>
            </span>
            {review.total > 0 && <button onClick={onOpenReview} className="shrink-0 px-3.5 py-2 rounded-xl bg-[#f1ecfa] text-[#4b2c83] text-[13px] font-bold">시작</button>}
          </div>
        </div>
      )}
      </div>
      <button onClick={onAdd} className={addBtnCls}><Plus size={16} /> 할 일 추가</button>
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
  if (!goals.length) return <p className={`${cardCls} text-[13px] text-[#6f6a80] text-center py-6`}>{empty}</p>;
  return (
    <div className={`${cardCls} px-4`}>
      {goals.map((g, i) => {
        const pct = g.total ? Math.round((g.done / g.total) * 100) : 0;
        const color = '#734db8';
        const isOpen = open === g.key;
        return (
          <div key={g.key} className={`py-3.5 ${i < goals.length - 1 ? 'border-b border-[#f0ebf7]' : ''}`}>
            <button onClick={() => setOpen(isOpen ? null : g.key)} className="w-full flex items-center gap-2 text-left">
              <span className="flex-1 min-w-0 truncate">
                <span className="text-[14px] font-bold text-[#1a1721]">{g.title}</span>
                {(percent || g.sub) && <span className="text-[12px] text-[#6f6a80] ml-1.5">{percent ? `${g.done} / ${g.total}${g.unit}` : g.sub}</span>}
              </span>
              <span className="text-[13px] font-bold shrink-0 tabular-nums" style={{ color }}>{percent ? `${pct}%` : `${g.done}/${g.total}${g.unit}`}</span>
            </button>
            <div className="h-[6px] rounded-full bg-[#f1ecfa] mt-2 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${Math.max(pct, 2)}%`, background: color }} /></div>
            {isOpen && (
              <div className="mt-2.5 space-y-1.5">
                {g.tasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-2.5">
                    <button onClick={() => onToggle(t)} aria-label="완료 표시" className={`w-[20px] h-[20px] rounded-[6px] border-2 flex items-center justify-center shrink-0 ${t.done ? 'bg-[#734db8] border-[#734db8] text-white' : 'border-[#c9bce6] text-transparent'}`}><Check size={12} strokeWidth={3} /></button>
                    <span className={`flex-1 min-w-0 truncate text-[13px] ${t.done ? 'line-through text-[#8b859b]' : 'text-[#30253f]'}`}>{t.title}</span>
                    <span className="text-[12px] text-[#6f6a80] shrink-0">{t.due_date ? `${mdOf(t.due_date)} (${dowOf(t.due_date)})` : ''}</span>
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
        <button onClick={() => setOffset((o) => o - 1)} aria-label="이전 주" className="p-1 text-[#6f6a80]"><ChevronLeft size={18} /></button>
        <p className="text-[16px] font-bold text-[#1a1721]">{Number(monday.slice(5, 7))}월 {Number(monday.slice(8))}일 – {sameMonth ? '' : `${Number(weekDays[6].slice(5, 7))}월 `}{Number(weekDays[6].slice(8))}일{wkLabel}</p>
        <button onClick={() => setOffset((o) => o + 1)} aria-label="다음 주" className="p-1 text-[#6f6a80]"><ChevronRight size={18} /></button>
      </div>

      <div className={`${cardCls} p-4`}>
        <div className="flex items-center">
          <p className="text-[16px] font-bold text-[#1a1721]">{wt.length ? `${wt.length}개 중 ${wDone}개 끝냈어요` : '이 주에는 할 일이 없어요'}</p>
          <p className="ml-auto text-[16px] font-bold text-[#734db8] tabular-nums">{wPct}%</p>
        </div>
        <div className="flex justify-between items-end mt-3.5">
          {weekDays.map((d) => {
            const ts = tasks.filter((t) => t.due_date === d); const dn = ts.filter((t) => t.done).length;
            const h = ts.length ? Math.max(dn ? 12 : 0, Math.round((dn / ts.length) * 64)) : 0;
            const isT = d === today; const mk = dowOf(d) === makeupDay;
            const col = dn === ts.length ? '#3d8f61' : isT ? '#734db8' : '#b9a3e8';
            return (
              <div key={d} className="flex flex-col items-center gap-1">
                <div className="w-[28px] h-16 rounded-lg bg-[#f1ecfa] relative overflow-hidden"><div className="absolute bottom-0 inset-x-0 rounded-lg" style={{ height: h, background: col }} /></div>
                <span className={`text-[11px] font-bold tabular-nums ${isT ? 'text-[#734db8]' : 'text-[#6f6a80]'}`}>{dn}/{ts.length}</span>
                <span className={`text-[12px] ${isT ? 'font-bold text-[#734db8]' : mk ? 'font-medium text-[#734db8]' : 'font-medium text-[#30253f]'}`}>{mk ? `${dowOf(d)} 보강` : dowOf(d)}</span>
                <span className="h-[7px]">{official.some(e => e.date === d) && <OffMark />}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 -mt-1">
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6f6a80]"><span className="w-[7px] h-[7px] rounded-full bg-[#b9a3e8]" />내 플랜</span>
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6f6a80]"><OffMark />편입 공식 일정</span>
      </div>
      <OffList evts={official.filter(e => weekSet.has(e.date))} title="이 주 편입 공식 일정" onPick={onPickOfficial} />

      <div className="rounded-xl bg-[#f1ecfa] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[13px] text-[#6f6a80]">{makeupDay}요일은 보강일이에요. 못 끝낸 할 일은 이날 채우세요.</p>
          <button onClick={() => setPickDay((v) => !v)} className="text-[13px] font-bold text-[#734db8] shrink-0">요일 변경</button>
        </div>
        {pickDay && (
          <div className="flex gap-1.5 mt-2">
            {['월', '화', '수', '목', '금', '토', '일'].map((d) => (
              <button key={d} onClick={() => setMakeup(d)} className={`flex-1 py-1.5 rounded-lg text-[12px] font-bold ${makeupDay === d ? 'bg-[#734db8] text-white' : 'bg-white text-[#734db8]'}`}>{d}</button>
            ))}
          </div>
        )}
      </div>

      {overdue.length > 0 && (
        <>
          <div className="flex items-center px-0.5">
            <p className="text-[14px] font-bold text-[#30253f]">밀린 할 일 <span className="text-[#a39bb5]">{overdue.length}</span></p>
            <button onClick={gatherOverdue} disabled={moving} className="ml-auto text-[13px] font-bold text-[#734db8] disabled:opacity-50">{moving ? '옮기는 중...' : `${makeupDay}요일에 모아서 하기`}</button>
          </div>
          <div className={`${cardCls} overflow-hidden`}>
            {overdue.map((t, i) => (
              <div key={t.id} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-[#f0ebf7]' : ''}`}>
                <button onClick={() => onToggle(t)} aria-label="완료" className="w-[22px] h-[22px] rounded-[7px] border-2 border-[#c9bce6] flex items-center justify-center shrink-0 text-transparent hover:border-[#734db8]"><Check size={13} strokeWidth={3} /></button>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-bold text-[#1a1721] truncate">{t.title}{t.detail ? ` · ${t.detail.split('\n')[0]}` : ''}</span>
                  <span className="block text-[12px] text-[#6f6a80]">{t.due_date ? `${mdOf(t.due_date)} ${dowOf(t.due_date)}요일에 못 함` : ''}</span>
                </span>
                <span className="shrink-0 px-2 py-[3px] rounded-lg bg-[#f1ecfa] text-[11px] font-bold text-[#734db8]">{makeupDay}요일</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="flex items-center px-0.5">
        <p className="text-[14px] font-bold text-[#30253f]">{offset === 0 ? '이번 주 목표' : '이 주 목표'}</p>
        <p className="ml-auto text-[12px] text-[#a39bb5]">범위와 수량으로 정해요 · 눌러서 펼치기</p>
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
  const dot: Record<string, string> = { done: 'bg-[#3d8f61]', part: 'bg-[#b9a3e8]', miss: 'bg-[#f0d0d0]' };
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
        <button onClick={() => setOffset((o) => o - 1)} aria-label="이전 달" className="p-0.5 text-[#6f6a80]"><ChevronLeft size={18} /></button>
        <p className="text-[16px] font-bold text-[#1a1721]">{ym.slice(0, 4)}년 {Number(ym.slice(5))}월</p>
        <button onClick={() => setOffset((o) => o + 1)} aria-label="다음 달" className="p-0.5 text-[#6f6a80]"><ChevronRight size={18} /></button>
        {dday && <span className="ml-auto px-2 py-1 rounded-lg bg-[#f1ecfa] text-[12px] font-bold text-[#4b2c83]">{dday.label} {dday.n === 0 ? 'D-day' : `D-${dday.n}`}</span>}
      </div>
      <div className={`${cardCls} px-3 py-3.5`}>
        <div className="grid grid-cols-7 text-center mb-1.5">
          {['월', '화', '수', '목', '금', '토', '일'].map((d) => <span key={d} className={`text-[12px] font-medium ${d === '일' ? 'text-[#734db8]' : 'text-[#6f6a80]'}`}>{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {cells.map((d, i) => {
            const inMonth = d.slice(0, 7) === ym; const isT = d === today; const st = inMonth ? stateOf(d) : null;
            return (
              <button key={d} onClick={() => onPickDay(d)} className={`mx-auto w-10 h-11 rounded-xl flex flex-col items-center justify-center gap-1 ${isT ? 'bg-[#734db8]' : ''}`}>
                <span className={`text-[14px] ${isT ? 'font-bold text-white' : !inMonth ? 'font-medium text-[#cfc9da]' : i % 7 === 6 ? 'font-medium text-[#734db8]' : 'font-medium text-[#30253f]'}`}>{Number(d.slice(8))}</span>
                <span className="flex items-center gap-1 h-[7px]">
                  <span className={`w-1.5 h-1.5 rounded-full ${isT ? 'bg-white' : st ? dot[st] : inMonth && planOf(d) ? 'bg-[#734db8]' : 'bg-transparent'}`} />
                  {inMonth && official.some(e => e.date === d) && <OffMark />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 px-1">
          <span className="text-[11px] font-bold text-[#734db8]">내 플랜</span>
          {[['할 일', 'bg-[#734db8]'], ['완료', 'bg-[#3d8f61]'], ['진행중', 'bg-[#b9a3e8]'], ['미완료', 'bg-[#f0d0d0]']].map(([l, c]) => <span key={l} className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6f6a80]"><span className={`w-[7px] h-[7px] rounded-full ${c}`} />{l}</span>)}
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#734db8]"><OffMark />편입 공식 일정</span>
        </div>
      </div>

      {hasOffSchools
        ? <OffList evts={official.filter(e => e.date.slice(0, 7) === ym)} title={`${Number(ym.slice(5))}월 편입 공식 일정`} onPick={onPickOfficial} empty="이 달엔 고른 학교의 원서접수·필기 날짜가 없어요." undated={offUndated} />
        : (
          <button onClick={onPickOfficial} className={`w-full text-left rounded-[20px] ${OFF.bg} px-4 py-3`}>
            <span className={`flex items-center gap-1.5 text-[14px] font-bold ${OFF.text}`}><OffMark />편입 공식 일정도 같이 볼까요?</span>
            <span className="block text-[13px] text-[#734db8] mt-0.5">목표 학교를 정하거나 편입 공식 일정에서 학교를 고르면, 원서접수·필기 날짜가 내 플랜 달력에 같이 떠요.</span>
          </button>
        )}

      <div className="grid grid-cols-3 gap-2">
        {[[`${studied}일`, '공부한 날'], [`${streak}일`, '연속 학습'], [`${doneN}개`, '끝낸 할 일']].map(([a, b]) => (
          <div key={b} className={`${cardCls} px-3 py-3`}><p className="text-[28px] leading-tight font-bold text-[#1a1721]">{a}</p><p className="text-[12px] text-[#6f6a80]">{b}</p></div>
        ))}
      </div>

      <div className="flex items-center px-0.5">
        <p className="text-[14px] font-bold text-[#30253f]">{offset === 0 ? '이번 달 목표' : '이 달 목표'}</p>
        {goals.length > 0 && <p className="ml-auto text-[13px] font-bold text-[#734db8]">평균 {avg}%</p>}
      </div>
      <GoalList goals={goals} onToggle={onToggle} percent empty="이 달 목표가 없어요. 아래에서 추가해 보세요." />
      <button onClick={() => onAdd(first > today ? first : today)} className={addBtnCls}><Plus size={16} /> 월간 목표 추가</button>
    </div>
  );
}
