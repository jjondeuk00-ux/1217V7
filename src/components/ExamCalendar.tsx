import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { downloadIcs, type IcsEvent } from '@/lib/ics';
import { ChevronLeft, ChevronRight, ChevronDown, ExternalLink, CalendarDays, Plus, Trash2, SlidersHorizontal, Smartphone, X } from 'lucide-react';

const OFFICIAL_TOEIC = 'https://exam.toeic.co.kr';
const SCHOOL_KEY = 'odap_exam_schools';

interface Toeic {
  id: string; exam_date: string; round: string | null;
  reg_start: string | null; reg_end: string | null; late_end: string | null;
  result_date: string | null; note: string | null; apply_url: string | null;
}
interface SchoolExam { school: string; exam_date: string; year: number | null; confirmed?: boolean; }
interface Assignment {
  id: string; group_code: string; owner_id: string | null;
  title: string; detail: string | null; start_date: string | null; due_date: string; created_by: string | null;
  all_day: boolean; start_time: string | null; end_time: string | null;
  kind: string; done: boolean;
  status: string; progress: string | null; // status: 'done'(○) | 'partial'(△) | 'none'(✕)
}
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const mdOf = (s: string) => { const [, mm, dd] = s.split('-'); return { m: Number(mm) - 1, d: Number(dd) }; };
const fmtMD = (s: string) => { const { m, d } = mdOf(s); return `${m + 1}/${d}`; };
const ymdLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// 기간 내에서 지정 요일에 해당하는 날짜들
function datesInRange(startIso: string, endIso: string, weekdays: number[]): string[] {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cur = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  const out: string[] = [];
  let guard = 0;
  while (cur <= end && guard++ < 400) {
    if (weekdays.includes(cur.getDay())) out.push(ymdLocal(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}
// 이번 주(월~일). now 기준 그 주의 월요일 날짜와 일요일 날짜.
function thisWeekBounds(now: Date): { mondayIso: string; sundayIso: string } {
  const day = now.getDay(); // 0=일 … 6=토
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (day === 0 ? -6 : 1 - day));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return { mondayIso: ymdLocal(monday), sundayIso: ymdLocal(sunday) };
}
const WD_LABEL = ['일', '월', '화', '수', '목', '금', '토'];
// 이번 주에서 지정 요일(dow)의 날짜
function weekdayDateThisWeek(now: Date, dow: number): string {
  const { mondayIso } = thisWeekBounds(now);
  const [y, m, d] = mondayIso.split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  const offset = dow === 0 ? 6 : dow - 1; // 월=0 … 일=6
  return ymdLocal(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset));
}

// 과제 진행상태 3단계 선택기 (○ 완료 / △ 부분 / ✕ 안함). △면 어디까지 했는지 입력.
const STATUS_OPTS: [string, string, string][] = [['done', '○', '완료'], ['partial', '△', '부분'], ['none', '✕', '안함']];
function statusOf(a: Assignment): string { return a.status || (a.done ? 'done' : 'none'); }
function StatusControl({ a, editable, onSet }: { a: Assignment; editable: boolean; onSet: (status: string, progress?: string | null) => void }) {
  const [prog, setProg] = useState(a.progress ?? '');
  useEffect(() => { setProg(a.progress ?? ''); }, [a.progress]);
  const cur = statusOf(a);
  if (!editable) {
    const o = STATUS_OPTS.find(x => x[0] === cur);
    const color = cur === 'done' ? 'text-primary-800' : cur === 'partial' ? 'text-primary-600' : 'text-danger';
    return (
      <span className={`shrink-0 text-body font-extrabold ${color}`} title={o?.[2]}>
        {o?.[1]}{cur === 'partial' && a.progress ? <span className="ml-1 text-micro font-bold text-primary-600">{a.progress}</span> : null}
      </span>
    );
  }
  return (
    <div className="shrink-0 flex flex-col gap-1">
      <div className="flex gap-0.5">
        {STATUS_OPTS.map(([v, sym, lbl]) => {
          const on = cur === v;
          const color = v === 'done' ? 'text-primary-800' : v === 'partial' ? 'text-primary-600' : 'text-danger';
          return (
            <button key={v} type="button" onClick={() => onSet(v)} title={lbl}
              className={`w-6 h-6 rounded-md text-caption font-extrabold border transition-colors ${on ? `bg-primary-100 border-primary-200 ${color}` : 'bg-paper border-line text-neutral-500 hover:border-primary-200'}`}>
              {sym}
            </button>
          );
        })}
      </div>
      {cur === 'partial' && (
        <input aria-label="진행 정도"
          value={prog}
          onChange={e => setProg(e.target.value)}
          onBlur={() => { if ((prog || '') !== (a.progress ?? '')) onSet('partial', prog); }}
          onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) (e.target as HTMLInputElement).blur(); }}
          placeholder="어디까지 했는지 (예: 3/5 · 절반)"
          className="w-36 border border-transparent bg-paper rounded-control px-2 py-1 text-micro outline-none focus:border-primary-600 bg-neutral-100"
        />
      )}
    </div>
  );
}

export function ExamCalendar() {
  const { profile } = useAuth();
  const isMentor = profile?.role === 'mentor';

  const [toeic, setToeic] = useState<Toeic[]>([]);
  const [schoolExams, setSchoolExams] = useState<SchoolExam[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [cur, setCur] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [sel, setSel] = useState<string | null>(null);

  // 원하는 학교만 필터 (localStorage 저장). 빈 집합 = 전체 표시.
  const [picked, setPicked] = useState<Set<string>>(() => {
    try { const raw = localStorage.getItem(SCHOOL_KEY); return raw ? new Set(JSON.parse(raw) as string[]) : new Set(); } catch { return new Set(); }
  });
  const [showFilter, setShowFilter] = useState(false);
  useEffect(() => { try { localStorage.setItem(SCHOOL_KEY, JSON.stringify([...picked])); } catch { /* ignore */ } }, [picked]);

  // 멘토: 멘티 목록 + 지금 보고 있는 멘티(null=내 캘린더)
  const [students, setStudents] = useState<{ id: string; name: string }[]>([]);
  const [viewMentee, setViewMentee] = useState<string | null>(null);
  useEffect(() => {
    if (!isMentor || !profile?.group_code) return;
    supabase.from('profiles').select('id, name').eq('group_code', profile.group_code).eq('role', 'student')
      .then(({ data }) => setStudents((data || []) as { id: string; name: string }[]));
  }, [isMentor, profile?.group_code]);

  // 일정 추가 폼 (target: self=내일정, group=그룹전체 과제, student=특정 멘티 과제)
  //  split=주간 분할(기간 내 선택 요일마다 하나씩 생성), total=총량(입력 시 하루 분량 자동 계산)
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', detail: '', start_date: '', due_date: '', target: 'self' as 'self' | 'group' | 'student', targetStudent: '', all_day: true, start_time: '', end_time: '', split: false, weekdays: [1, 2, 3, 4, 5, 6, 0] as number[], total: '', kind: 'todo' as 'todo' | 'event' });
  const [saving, setSaving] = useState(false);
  const [formMsg, setFormMsg] = useState('');
  const [reviewMsg, setReviewMsg] = useState('');

  // 핸드폰 캘린더 구독
  const [showMonth, setShowMonth] = useState(false); // 이번 달 일정 목록은 토글로만 펼침
  const [subOpen, setSubOpen] = useState(false);
  const [feedUrl, setFeedUrl] = useState('');
  const [copied, setCopied] = useState(false);

  async function loadAssignments() {
    const { data } = await supabase.from('assignments').select('*').order('due_date', { ascending: true });
    setAssignments((data || []) as Assignment[]);
  }

  async function setStatus(a: Assignment, status: string, progress?: string | null) {
    if (viewMentee) return; // 멘티 캘린더 열람 중엔 수정 안 함(권한/혼동 방지)
    const prog = status === 'partial' ? (progress ?? a.progress ?? '') : null;
    setAssignments(prev => prev.map(x => x.id === a.id ? { ...x, status, progress: prog, done: status === 'done' } : x));
    await supabase.from('assignments').update({ status, progress: prog, done: status === 'done' }).eq('id', a.id);
  }

  // 구독 토큰을 확보(없으면 생성)하고 webcal 피드 URL을 만든다.
  async function openSubscribe() {
    setSubOpen(true);
    if (feedUrl || !profile) return;
    let { data: row } = await supabase.from('calendar_tokens').select('token').eq('user_id', profile.id).maybeSingle();
    if (!row) {
      await supabase.from('calendar_tokens').insert({ user_id: profile.id });
      ({ data: row } = await supabase.from('calendar_tokens').select('token').eq('user_id', profile.id).maybeSingle());
    }
    if (row?.token) {
      const base = (import.meta.env.VITE_SUPABASE_URL as string) || '';
      setFeedUrl(`${base}/functions/v1/calendar-feed?token=${row.token}`);
    }
  }
  const webcalUrl = feedUrl.replace(/^https?:\/\//, 'webcal://');
  useEffect(() => {
    (async () => {
      const [t, a] = await Promise.all([
        supabase.from('toeic_exams').select('*').order('exam_date', { ascending: true }),
        supabase.from('admissions').select('school, exam_date, year, confirmed').not('exam_date', 'is', null),
      ]);
      setToeic((t.data || []) as Toeic[]);
      setSchoolExams((a.data || []) as SchoolExam[]);
      await loadAssignments();
      setLoading(false);
    })();
  }, []);

  const today = new Date();
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());

  const allSchools = useMemo(() => [...new Set(schoolExams.map(s => s.school))].sort(), [schoolExams]);
  const visibleSchoolExams = schoolExams.filter(s => picked.size === 0 || picked.has(s.school));

  const grid = useMemo(() => {
    const first = new Date(cur.y, cur.m, 1).getDay();
    const days = new Date(cur.y, cur.m + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < first; i++) cells.push(null);
    for (let d = 1; d <= days; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [cur]);

  const toeicOnDay = (d: number) => toeic.filter(t => t.exam_date === iso(cur.y, cur.m, d));
  // 학교 편입 시험일은 '작년 기준' → 월/일을 현재 보는 연도에 투영
  const schoolOnDay = (d: number) => visibleSchoolExams.filter(s => { const md = mdOf(s.exam_date); return md.m === cur.m && md.d === d; });
  // 멘토가 멘티를 고르면 그 멘티 캘린더(그 멘티 과제/일정 + 그룹 과제), 아니면 내 것(+그룹 과제)
  const activeOwner = (isMentor && viewMentee) ? viewMentee : (profile?.id ?? '');
  const shownAssignments = assignments.filter(a => a.owner_id === activeOwner || a.owner_id === null);
  const assignOnDay = (d: number) => { const day = iso(cur.y, cur.m, d); return shownAssignments.filter(a => (a.start_date || a.due_date) <= day && day <= a.due_date); };

  const monthToeic = toeic.filter(t => { const [yy, mm] = t.exam_date.split('-'); return Number(yy) === cur.y && Number(mm) - 1 === cur.m; });
  const monthSchool = visibleSchoolExams.filter(s => mdOf(s.exam_date).m === cur.m).sort((a, b) => mdOf(a.exam_date).d - mdOf(b.exam_date).d);
  const monthAssign = shownAssignments.filter(a => { const md = mdOf(a.due_date); const [yy] = a.due_date.split('-'); return Number(yy) === cur.y && md.m === cur.m; })
    .sort((a, b) => mdOf(a.due_date).d - mdOf(b.due_date).d);

  function move(delta: number) {
    setSel(null);
    setCur(c => { const nm = c.m + delta; return { y: c.y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 }; });
  }

  // ── ICS(캘린더 추가) ──────────────────────────────
  const toeicIcs = (t: Toeic): IcsEvent => ({
    uid: `toeic-${t.id}@odapnote`, start: t.exam_date, title: `TOEIC ${t.round || '정기시험'}`,
    url: t.apply_url || OFFICIAL_TOEIC,
    desc: [t.reg_start && `접수 ${fmtMD(t.reg_start)}~${t.reg_end ? fmtMD(t.reg_end) : ''}`, t.result_date && `성적발표 ${fmtMD(t.result_date)}`, `응시신청 ${t.apply_url || OFFICIAL_TOEIC}`].filter(Boolean).join('\n'),
  });
  const schoolIcs = (s: SchoolExam, year: number): IcsEvent => {
    const md = mdOf(s.exam_date);
    return { uid: `school-${s.school}-${s.exam_date}@odapnote`, start: s.confirmed ? s.exam_date : iso(year, md.m, md.d), title: `${s.school} 편입시험${s.confirmed ? '' : ' (작년 기준)'}`, desc: s.confirmed ? '2027학년도 공식 사전안내 기준. 세부 일정은 모집요강을 꼭 확인하세요.' : '작년 시험일 기준 예상. 공식 발표를 꼭 확인하세요.' };
  };
  const assignIcs = (a: Assignment): IcsEvent => (
    a.all_day || !a.start_time
      ? { uid: `assign-${a.id}@odapnote`, start: a.start_date || a.due_date, end: a.due_date, title: (a.owner_id ? '📝 ' : '📌 과제: ') + a.title, desc: a.detail || '' }
      : { uid: `assign-${a.id}@odapnote`, start: a.due_date, startTime: a.start_time, endTime: a.end_time || a.start_time, title: (a.owner_id ? '📝 ' : '📌 과제: ') + a.title, desc: a.detail || '' }
  );

  function addAllToCalendar() {
    const yr = new Date().getFullYear();
    const events: IcsEvent[] = [
      ...toeic.map(toeicIcs),
      ...visibleSchoolExams.map(s => schoolIcs(s, yr)),
      ...assignments.map(assignIcs),
    ];
    downloadIcs('odapnote-일정.ics', events);
  }

  async function saveAssignment() {
    if (!form.title.trim()) { setFormMsg('제목을 입력해 주세요.'); return; }
    if (!form.all_day && !form.start_time) { setFormMsg('시간을 정하거나 종일로 바꿔 주세요.'); return; }
    if (isMentor && form.target === 'student' && !form.targetStudent) { setFormMsg('과제를 낼 멘티를 골라 주세요.'); return; }
    if (!profile) return;
    const owner_id = !isMentor ? profile.id
      : form.target === 'group' ? null
      : form.target === 'student' ? form.targetStudent
      : profile.id;
    const base = {
      group_code: profile.group_code || '',
      owner_id,
      detail: form.detail.trim() || null,
      all_day: form.all_day,
      start_time: form.all_day ? null : (form.start_time || null),
      end_time: form.all_day ? null : (form.end_time || null),
      kind: form.kind,
      created_by: profile.id,
    };

    let rows: Record<string, unknown>[];
    if (form.split) {
      // 주간 분할: 기간 내 선택 요일마다 하나씩 생성
      if (!form.start_date || !form.due_date) { setFormMsg('나눠서 넣으려면 시작일과 종료일을 골라 주세요.'); return; }
      if (form.weekdays.length === 0) { setFormMsg('요일을 하나 이상 골라 주세요.'); return; }
      const days = datesInRange(form.start_date, form.due_date, form.weekdays);
      if (days.length === 0) { setFormMsg('기간과 요일에 맞는 날짜가 없어요.'); return; }
      const total = parseInt(form.total.replace(/[^\d]/g, ''), 10);
      const per = total > 0 ? Math.ceil(total / days.length) : 0;
      rows = days.map((d, i) => ({
        ...base,
        title: form.title.trim() + (per ? ` (${per}개)` : ` (${i + 1}/${days.length})`),
        start_date: null,
        due_date: d,
      }));
    } else {
      if (!form.due_date) { setFormMsg('날짜(마감일)를 골라 주세요.'); return; }
      rows = [{ ...base, title: form.title.trim(), start_date: form.start_date || null, due_date: form.due_date }];
    }

    setSaving(true); setFormMsg('');
    const { error } = await supabase.from('assignments').insert(rows);
    setSaving(false);
    if (error) { setFormMsg('저장하지 못했어요. 인터넷 연결과 권한을 확인해 주세요.'); return; }
    setAdding(false);
    setForm({ title: '', detail: '', start_date: '', due_date: '', target: 'self', targetStudent: '', all_day: true, start_time: '', end_time: '', split: false, weekdays: [1, 2, 3, 4, 5, 6, 0], total: '', kind: 'todo' });
    loadAssignments();
  }
  async function removeAssignment(a: Assignment) {
    if (!confirm(`'${a.title}' 일정을 삭제할까요?`)) return;
    const { error } = await supabase.from('assignments').delete().eq('id', a.id);
    if (!error) loadAssignments();
  }

  // 복습 요일(0=일 … 6=토). 정한 요일에 그 주 복습 플랜이 자동 등록됨.
  const [reviewDow, setReviewDow] = useState<number>(() => {
    try { const v = localStorage.getItem('review_weekday'); return v !== null ? Number(v) : 0; } catch { return 0; }
  });
  useEffect(() => { try { localStorage.setItem('review_weekday', String(reviewDow)); } catch { /* ignore */ } }, [reviewDow]);

  // 이번 주 쌓인 오답노트·단어·질문을 모아 '복습 요일'에 복습 플랜으로 등록
  const [reviewing, setReviewing] = useState(false);
  async function createWeeklyReview(silent = false) {
    if (!profile || reviewing) return;
    const now = new Date();
    const { mondayIso, sundayIso } = thisWeekBounds(now);
    const dueDate = weekdayDateThisWeek(now, reviewDow);
    if (assignments.some(a => a.owner_id === profile.id && a.due_date === dueDate && a.title.startsWith('📚 이번 주 복습'))) {
      if (!silent) setReviewMsg('이번 주 복습 플랜은 이미 등록돼 있어요.');
      return;
    }
    setReviewing(true);
    const weekStart = `${mondayIso}T00:00:00`;
    const [notesRes, vocabRes, qRes] = await Promise.all([
      supabase.from('notes').select('id, subject, area, source').eq('user_id', profile.id).gte('created_at', weekStart),
      supabase.from('vocabulary').select('id, en').eq('user_id', profile.id).gte('created_at', weekStart),
      supabase.from('board_posts').select('id, source').eq('author_id', profile.id).eq('board_type', 'question').gte('created_at', weekStart),
    ]);
    const notes = notesRes.data || [];
    const vocab = vocabRes.data || [];
    const qs = qRes.data || [];
    if (notes.length === 0 && vocab.length === 0 && qs.length === 0) {
      setReviewing(false);
      if (!silent) setReviewMsg('이번 주에 쌓인 오답노트·단어·질문이 아직 없어요.');
      return;
    }
    const mathN = notes.filter(n => n.subject === 'math').length;
    const lines = ['[이번 주 복습 체크리스트]'];
    if (notes.length) lines.push(`· 오답노트 ${notes.length}개 다시 풀기 (영어 ${notes.length - mathN} · 수학 ${mathN})`);
    if (qs.length) lines.push(`· 질문했던 문제 ${qs.length}개 확인: ${[...new Set(qs.map(q => q.source).filter(Boolean))].slice(0, 5).join(', ') || '게시판 질문'}`);
    if (vocab.length) lines.push(`· 이번 주 새 단어 ${vocab.length}개 복습: ${vocab.slice(0, 8).map(v => v.en).filter(Boolean).join(', ')}${vocab.length > 8 ? ' 외' : ''}`);
    lines.push('', '일요일에 한 번에 훑어보자 💪');
    const { error } = await supabase.from('assignments').insert({
      group_code: profile.group_code || '', owner_id: profile.id,
      title: `📚 이번 주 복습 (${fmtMD(mondayIso)}~${fmtMD(sundayIso)})`,
      detail: lines.join('\n'), start_date: null, due_date: dueDate,
      all_day: true, start_time: null, end_time: null, created_by: profile.id,
    });
    setReviewing(false);
    if (error) { if (!silent) setReviewMsg('복습 플랜을 만들지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setReviewMsg(`${WD_LABEL[reviewDow]}요일(${fmtMD(dueDate)}) 복습 플랜을 등록했어요. 캘린더에서 확인해 보세요.`);
    loadAssignments();
  }

  // 정한 복습 요일이 되면 자동으로 이번 주 복습 플랜 등록(중복 방지). 버튼 안 눌러도 알아서.
  const autoReviewRan = useRef(false);
  useEffect(() => {
    if (autoReviewRan.current || loading || !profile) return;
    if (new Date().getDay() !== reviewDow) return;
    autoReviewRan.current = true;
    createWeeklyReview(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, profile, reviewDow]);

  const selDay = sel ? Number(sel.split('-')[2]) : 0;
  const selToeic = sel ? toeicOnDay(selDay) : [];
  const selSchool = sel ? schoolOnDay(selDay) : [];
  const selAssign = sel ? assignOnDay(selDay) : [];

  return (
    <div className="bg-paper rounded-card p-4 mt-4">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-1.5">
          <CalendarDays size={17} className="text-primary-800" />
          <h2 className="text-body font-bold text-neutral-800">{isMentor && viewMentee ? `${students.find(s => s.id === viewMentee)?.name || '멘티'} 캘린더` : '내 학습 캘린더'}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setShowFilter(v => !v)} className="flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-control bg-primary-100 text-primary-800">
            <SlidersHorizontal size={12} /> 학교{picked.size > 0 ? ` ${picked.size}` : ''}
          </button>
          <button onClick={openSubscribe} className="flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-lg bg-primary-600 text-white">
            <Smartphone size={12} /> 핸드폰 연동
          </button>
        </div>
      </div>
      <p className="text-micro text-neutral-500 mb-2">토익 시험·학교별 편입 일정·멘토 과제를 한 곳에.</p>
      <button onClick={openSubscribe} className="w-full flex items-center justify-center gap-1.5 mb-3 py-2.5 rounded-control bg-primary-100 text-micro font-bold text-primary-800 hover:bg-primary-200">
        <Smartphone size={13} /> 한 번 연동하면 → 여기 추가한 일정이 폰 캘린더에 자동으로 떠
      </button>

      {isMentor && students.length > 0 && (
        <div className="flex items-center gap-2 mb-3 p-2 rounded-control bg-primary-100">
          <span className="text-micro font-bold text-neutral-600 shrink-0">볼 캘린더</span>
          <select aria-label="볼 캘린더" value={viewMentee ?? ''} onChange={e => setViewMentee(e.target.value || null)} className="flex-1 min-w-0 rounded-control px-2 py-1.5 text-body bg-paper outline-none">
            <option value="">내 캘린더</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.name || '이름없음'} 멘티</option>)}
          </select>
        </div>
      )}

      {/* 핸드폰 캘린더 구독 연동 */}
      {subOpen && (
        <div className="rounded-control p-3 mb-3 bg-neutral-100">
          <div className="flex items-center justify-between mb-1">
            <p className="text-micro font-bold text-neutral-600">핸드폰 캘린더에 자동 연동</p>
            <button onClick={() => setSubOpen(false)} className="text-neutral-500 hover:text-primary-800" aria-label="닫기"><X size={15} /></button>
          </div>
          <p className="text-micro text-neutral-600 mb-2">한 번 구독하면 <b>지금 일정은 물론, 앞으로 여기서 추가하는 새 일정·과제도 버튼 없이 자동으로</b> 폰 캘린더에 들어와. (폰 캘린더가 주기적으로 알아서 새로고침 — 보통 몇 시간 내)</p>
          {feedUrl ? (
            <>
              <a href={webcalUrl} className="block w-full text-center py-2.5 rounded-lg bg-primary-600 text-white text-caption font-bold mb-2">캘린더에 구독 추가 (탭)</a>
              <div className="flex gap-1.5">
                <input aria-label="캘린더 구독 주소" readOnly value={feedUrl} onFocus={e => e.currentTarget.select()} className="flex-1 min-w-0 border border-transparent bg-paper rounded-control px-2 py-1.5 text-micro text-neutral-600 bg-paper" />
                <button onClick={() => { navigator.clipboard?.writeText(feedUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="shrink-0 px-3 py-1.5 rounded-lg border border-primary-200 text-micro font-bold text-primary-800">{copied ? '복사됨' : '복사'}</button>
              </div>
              <p className="text-micro text-neutral-500 mt-2 leading-relaxed">
                <b>아이폰</b>: 위 '구독 추가' 탭 → "구독".<br />
                <b>삼성/안드로이드</b>: 링크 복사 → PC/웹 Google 캘린더 → '다른 캘린더 +' → 'URL로 추가'에 붙여넣기 (삼성 캘린더가 구글 계정과 동기화됨).
              </p>
              <button onClick={addAllToCalendar} className="mt-2 text-micro font-bold text-primary-800 underline">또는 지금 일정만 한 번 내보내기(.ics)</button>
            </>
          ) : <p className="text-micro text-neutral-500 py-2">구독 링크 생성 중…</p>}
        </div>
      )}

      {/* 학교 필터 */}
      {showFilter && (
        <div className="rounded-control p-2.5 mb-3 bg-primary-100">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-micro font-bold text-neutral-600">보고 싶은 학교만 선택 (없으면 전체)</span>
            {picked.size > 0 && <button onClick={() => setPicked(new Set())} className="text-micro font-bold text-primary-800">전체 보기</button>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allSchools.length === 0 && <span className="text-micro text-neutral-500">등록된 학교 일정이 아직 없어요.</span>}
            {allSchools.map(s => {
              const on = picked.has(s);
              return (
                <button key={s} onClick={() => setPicked(prev => { const n = new Set(prev); n.has(s) ? n.delete(s) : n.add(s); return n; })}
                  className={`text-micro font-semibold px-2.5 py-1 rounded-full transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
                  {s}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 범례 */}
      <div className="flex items-center gap-3 mb-2 text-micro flex-wrap">
        <span className="inline-flex items-center gap-1 text-info"><span className="w-2 h-2 rounded-full bg-info" /> 토익</span>
        <span className="inline-flex items-center gap-1 text-primary-800"><span className="w-2 h-2 rounded-full bg-primary-600" /> 편입 시험일</span>
        <span className="inline-flex items-center gap-1 text-primary-600"><span className="w-2 h-2 rounded-full bg-primary-600" /> 과제·내 일정</span>
      </div>

      {/* 월 네비 */}
      <div className="flex items-center justify-between mb-2">
        <button onClick={() => move(-1)} className="p-1.5 rounded-lg hover:bg-primary-100 text-neutral-600" aria-label="이전 달"><ChevronLeft size={18} /></button>
        <span className="text-caption font-bold text-neutral-800">{cur.y}년 {cur.m + 1}월</span>
        <button onClick={() => move(1)} className="p-1.5 rounded-lg hover:bg-primary-100 text-neutral-600" aria-label="다음 달"><ChevronRight size={18} /></button>
      </div>

      <div className="grid grid-cols-7 text-center text-micro font-bold text-neutral-500 mb-1">
        {WEEK.map((w, i) => <div key={w} className={i === 0 ? 'text-danger' : i === 6 ? 'text-info' : ''}>{w}</div>)}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {grid.map((d, i) => {
          if (d === null) return <div key={i} />;
          const dateIso = iso(cur.y, cur.m, d);
          const hasT = toeicOnDay(d).length > 0;
          const hasS = schoolOnDay(d).length > 0;
          const hasA = assignOnDay(d).length > 0;
          const isToday = dateIso === todayIso;
          const isSel = dateIso === sel;
          const dow = (new Date(cur.y, cur.m, d)).getDay();
          return (
            <button key={i} onClick={() => setSel(isSel ? null : dateIso)}
              className={`aspect-square flex flex-col items-center justify-center rounded-lg text-caption transition-colors ${
                isSel ? 'bg-primary-600 text-white' : isToday ? 'bg-primary-100 text-primary-800 font-bold' : 'hover:bg-primary-100'
              } ${!isSel && dow === 0 ? 'text-danger' : !isSel && dow === 6 ? 'text-info' : !isSel ? 'text-neutral-800' : ''}`}>
              <span>{d}</span>
              <span className="flex gap-0.5 h-1.5 mt-0.5">
                {hasT && <span className={`w-1.5 h-1.5 rounded-full ${isSel ? 'bg-paper' : 'bg-info'}`} />}
                {hasS && <span className={`w-1.5 h-1.5 rounded-full ${isSel ? 'bg-success' : 'bg-primary-600'}`} />}
                {hasA && <span className={`w-1.5 h-1.5 rounded-full ${isSel ? 'bg-primary-100' : 'bg-primary-600'}`} />}
              </span>
            </button>
          );
        })}
      </div>

      {/* 선택 날짜 상세 */}
      {sel && (
        <div className="mt-3 rounded-control p-3 bg-neutral-100 space-y-2">
          <p className="text-micro font-bold text-neutral-600">{cur.m + 1}월 {selDay}일 {sel === todayIso && <span className="text-primary-800">· 오늘</span>}</p>

          {selToeic.map(t => (
            <div key={t.id}>
              <p className="text-caption font-bold text-info">TOEIC {t.round || '정기시험'}</p>
              {(t.reg_start || t.reg_end) && <p className="text-micro text-neutral-600">접수 {t.reg_start ? fmtMD(t.reg_start) : ''}~{t.reg_end ? fmtMD(t.reg_end) : ''}{t.late_end ? ` (추가 ~${fmtMD(t.late_end)})` : ''}</p>}
              {t.result_date && <p className="text-micro text-neutral-600">성적발표 {fmtMD(t.result_date)}</p>}
              <div className="flex gap-1.5 mt-1">
                <a href={t.apply_url || OFFICIAL_TOEIC} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-micro font-bold px-3 py-1.5 rounded-lg bg-info text-white hover:bg-info"><ExternalLink size={12} /> 응시 신청</a>
              </div>
            </div>
          ))}
          {selSchool.map((s, i) => (
            <p key={`s${i}`} className="text-caption text-primary-800"><b>{s.school}</b> 편입 시험 {s.confirmed ? <span className="text-micro font-bold text-primary-800">(확정)</span> : <span className="text-micro text-neutral-500">(작년 기준)</span>}</p>
          ))}

          {/* 그날 플랜 — 시간순 정렬, 할 일은 체크 가능 */}
          {[...selAssign].sort((a, b) => {
            const at = a.all_day ? '99:99' : (a.start_time || '00:00');
            const bt = b.all_day ? '99:99' : (b.start_time || '00:00');
            return at < bt ? -1 : at > bt ? 1 : 0;
          }).map(a => {
            const tag = a.owner_id === null ? '그룹 과제' : (a.created_by !== a.owner_id ? '멘토 과제' : '');
            return (
              <div key={a.id} className="flex items-start gap-2">
                {a.kind === 'todo'
                  ? <StatusControl a={a} editable={!viewMentee} onSet={(s, p) => setStatus(a, s, p)} />
                  : <span className="mt-1 shrink-0 w-1.5 h-1.5 rounded-full bg-primary-600" />}
                <div className="flex-1 min-w-0">
                  <p className={`text-caption font-semibold ${statusOf(a) === 'done' ? 'line-through text-neutral-500' : a.kind === 'todo' ? 'text-neutral-800' : 'text-primary-600'}`}>
                    {a.title}{tag && <span className="ml-1 text-micro font-bold text-neutral-500">· {tag}</span>}
                  </p>
                  {a.detail && <p className="text-micro text-neutral-600 whitespace-pre-wrap">{a.detail}</p>}
                  <p className="text-micro text-neutral-500">
                    {a.all_day
                      ? `${a.start_date ? `${fmtMD(a.start_date)}~` : ''}${fmtMD(a.due_date)}${a.owner_id === null ? ' 마감' : ''}`
                      : `${a.start_time?.slice(0, 5)}${a.end_time ? `~${a.end_time.slice(0, 5)}` : ''}`}
                  </p>
                </div>
                {a.created_by === profile?.id && (
                  <button onClick={() => removeAssignment(a)} className="text-danger hover:text-danger shrink-0" aria-label="삭제"><Trash2 size={13} /></button>
                )}
              </div>
            );
          })}

          {selToeic.length === 0 && selSchool.length === 0 && selAssign.length === 0 && (
            <p className="text-micro text-neutral-500">이 날 등록된 일정이 없어요. 아래에서 추가해 보세요.</p>
          )}
        </div>
      )}

      {/* 일정 추가 */}
      <div className="mt-3">
        {adding ? (
          <div className="rounded-control p-3 bg-neutral-100">
            <p className="text-micro font-bold text-neutral-600 mb-2">{isMentor && form.target !== 'self' ? '과제 내기' : '내 학습 일정 추가'}</p>
            {isMentor && (
              <div className="mb-2">
                <div className="flex gap-1.5">
                  {([['self', '내 일정'], ['group', '그룹 전체'], ['student', '특정 멘티']] as ['self' | 'group' | 'student', string][]).map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setForm(f => ({ ...f, target: v }))}
                      className={`flex-1 text-micro font-bold py-1.5 rounded-control transition-colors ${form.target === v ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{l}</button>
                  ))}
                </div>
                {form.target === 'student' && (
                  <select aria-label="과제 낼 멘티" value={form.targetStudent} onChange={e => setForm(f => ({ ...f, targetStudent: e.target.value }))} className="w-full mt-2 border border-transparent bg-paper rounded-control px-2 py-2 text-caption outline-none focus:border-primary-400 bg-paper">
                    <option value="">과제 낼 멘티 선택…</option>
                    {students.map(s => <option key={s.id} value={s.id}>{s.name || '이름없음'}</option>)}
                  </select>
                )}
                {form.target === 'student' && <p className="text-micro text-neutral-500 mt-1">이 과제는 선택한 멘티의 캘린더에만 보여요.</p>}
              </div>
            )}
            <div className="flex gap-2 mb-2">
              {([['todo', '할 일'], ['event', '일정']] as ['todo' | 'event', string][]).map(([v, l]) => (
                <button key={v} type="button" onClick={() => setForm(f => ({ ...f, kind: v }))}
                  className={`flex-1 text-micro font-bold py-2 rounded-control transition-colors ${form.kind === v ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{l}</button>
              ))}
            </div>
            <input aria-label="일정 제목" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder={form.kind === 'todo' ? '할 일 (예: 어휘 Day1~5 복습)' : '일정 (예: 학원 모의고사)'} className="w-full border border-transparent bg-paper rounded-control px-2.5 py-2 text-caption outline-none focus:border-primary-400 bg-paper mb-2" />
            <textarea aria-label="상세 내용" value={form.detail} onChange={e => setForm(f => ({ ...f, detail: e.target.value }))} rows={2} placeholder="상세 내용 (선택)" className="w-full border border-transparent bg-paper rounded-control px-2.5 py-2 text-caption outline-none focus:border-primary-400 resize-y bg-paper mb-2" />
            <label className="flex items-center gap-1.5 text-micro font-semibold text-neutral-600 mb-2">
              <input type="checkbox" checked={form.split} onChange={e => setForm(f => ({ ...f, split: e.target.checked }))} className="w-4 h-4 accent-primary-600" />
              기간 동안 요일별로 나눠서 등록 (하루 분량 자동 분할)
            </label>
            <div className="flex gap-2 mb-2">
              <label className="flex-1 text-micro font-bold text-neutral-600">{form.split ? '시작일 *' : form.all_day ? '시작일' : '날짜'}<input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} className="w-full border border-transparent bg-paper rounded-control px-2 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper mt-0.5" /></label>
              <label className="flex-1 text-micro font-bold text-neutral-600">{form.split ? '종료일 *' : form.all_day ? '마감일 *' : '날짜(마감) *'}<input type="date" value={form.due_date} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} className="w-full border border-transparent bg-paper rounded-control px-2 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper mt-0.5" /></label>
            </div>
            {form.split && (
              <div className="mb-2">
                <div className="flex gap-1 mb-2">
                  {WD_LABEL.map((w, i) => {
                    const on = form.weekdays.includes(i);
                    return (
                      <button key={i} type="button"
                        onClick={() => setForm(f => ({ ...f, weekdays: on ? f.weekdays.filter(x => x !== i) : [...f.weekdays, i] }))}
                        className={`flex-1 text-micro font-bold py-1.5 rounded-control transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'} ${i === 0 ? 'text-danger' : ''}`}>
                        {w}
                      </button>
                    );
                  })}
                </div>
                <input aria-label="총량" value={form.total} onChange={e => setForm(f => ({ ...f, total: e.target.value }))} inputMode="numeric" placeholder="총량 (선택, 예: 단어 350 → 하루 분량 자동 계산)" className="w-full border border-transparent bg-paper rounded-control px-2.5 py-2 text-caption outline-none focus:border-primary-400 bg-paper" />
                <p className="text-micro text-neutral-500 mt-1">선택한 요일마다 할 일이 하나씩 생겨요. 총량을 넣으면 "하루 OO개"로 나눠 붙여 드려요.</p>
              </div>
            )}
            <div className="flex gap-2 mb-2">
              {([[true, '종일'], [false, '시간 설정']] as [boolean, string][]).map(([v, l]) => (
                <button key={l} type="button" onClick={() => setForm(f => ({ ...f, all_day: v }))}
                  className={`flex-1 text-micro font-bold py-2 rounded-control transition-colors ${form.all_day === v ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>
                  {l}
                </button>
              ))}
            </div>
            {!form.all_day && (
              <div className="flex gap-2 mb-2">
                <label className="flex-1 text-micro font-bold text-neutral-600">시작 시간 *<input type="time" value={form.start_time} onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))} className="w-full border border-transparent bg-paper rounded-control px-2 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper mt-0.5" /></label>
                <label className="flex-1 text-micro font-bold text-neutral-600">종료 시간<input type="time" value={form.end_time} onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))} className="w-full border border-transparent bg-paper rounded-control px-2 py-1.5 text-caption outline-none focus:border-primary-400 bg-paper mt-0.5" /></label>
              </div>
            )}
            {formMsg && <p className="text-micro text-danger mb-2">{formMsg}</p>}
            <div className="flex gap-2">
              <button onClick={saveAssignment} disabled={saving} className="flex-1 py-2 rounded-control bg-primary-600 text-white text-body font-bold disabled:opacity-60">{saving ? '저장 중…' : '저장'}</button>
              <button onClick={() => setAdding(false)} className="px-4 py-2 rounded-control bg-primary-100 text-body font-bold text-primary-800">취소</button>
            </div>
          </div>
        ) : (
          <button onClick={() => { setForm(f => ({ ...f, target: (isMentor && viewMentee) ? 'student' : 'self', targetStudent: viewMentee ?? '' })); setAdding(true); }} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-control bg-primary-100 text-body font-bold text-primary-800">
            <Plus size={15} /> {isMentor && viewMentee ? `${students.find(s => s.id === viewMentee)?.name || '멘티'}에게 과제 내기` : isMentor ? '과제·일정 추가' : '내 학습 일정 추가'}
          </button>
        )}
      </div>

      {/* 주간 복습 아카이브 → 일요일 복습 플랜 */}
      {!viewMentee && (
        <div className="mt-2">
          <div className="flex items-center justify-center gap-2 mb-1.5">
            <span className="text-micro font-bold text-neutral-600">복습 요일</span>
            <select aria-label="복습 요일" value={reviewDow} onChange={e => setReviewDow(Number(e.target.value))} className="rounded-control px-2 py-1.5 text-body bg-paper outline-none">
              {WD_LABEL.map((w, i) => <option key={i} value={i}>{w}요일</option>)}
            </select>
            <span className="text-micro text-neutral-500">마다 자동 등록</span>
          </div>
          <button onClick={() => createWeeklyReview(false)} disabled={reviewing}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-control bg-primary-100 text-body font-bold text-primary-800 disabled:opacity-60">
            {reviewing ? '정리 중…' : '지금 이번 주 복습 만들기'}
          </button>
          <p className="text-micro text-neutral-500 mt-1 text-center">이번 주 오답노트·질문·새 단어를 모아 <b>{WD_LABEL[reviewDow]}요일 복습 플랜</b>으로 등록돼요. 그날이 되면 자동으로도 등록돼요.</p>
          {reviewMsg && <p className="text-micro text-primary-800 mt-1 text-center font-semibold">{reviewMsg}</p>}
        </div>
      )}

      {/* 이번 달 일정 — 기본은 접힘, 토글로 펼침 */}
      <div className="mt-3">
        <button
          onClick={() => setShowMonth(v => !v)}
          className="w-full flex items-center justify-between text-micro font-bold text-neutral-600 py-1.5 hover:text-primary-800"
        >
          <span>{cur.m + 1}월 일정 전체보기 <span className="text-neutral-500 font-semibold">({monthToeic.length + monthSchool.length + monthAssign.length})</span></span>
          <ChevronDown size={15} className={`transition-transform ${showMonth ? 'rotate-180' : ''}`} />
        </button>
        {showMonth && (loading ? (
          <p className="text-caption text-neutral-500 py-3 text-center">불러오는 중…</p>
        ) : monthToeic.length === 0 && monthSchool.length === 0 && monthAssign.length === 0 ? (
          <p className="text-micro text-neutral-500 py-3 text-center">이 달 일정이 없어요. 공식 일정은 자동으로 채워지고, 과제·개인 일정은 위에서 추가할 수 있어요.</p>
        ) : (
          <div className="space-y-1.5 pt-1">
            {monthToeic.map(t => (
              <div key={t.id} className="flex items-center gap-2 text-caption">
                <span className="shrink-0 w-10 font-bold text-info">{fmtMD(t.exam_date)}</span>
                <span className="text-neutral-800">TOEIC {t.round || '정기시험'}</span>
                <a href={t.apply_url || OFFICIAL_TOEIC} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-micro font-bold text-info hover:underline inline-flex items-center gap-0.5"><ExternalLink size={11} /> 신청</a>
              </div>
            ))}
            {monthSchool.map((s, i) => (
              <div key={`s${i}`} className="flex items-center gap-2 text-caption">
                <span className="shrink-0 w-10 font-bold text-primary-800">{fmtMD(s.exam_date)}</span>
                <span className="text-neutral-800">{s.school} 편입 시험 {s.confirmed ? <span className="text-micro font-bold text-primary-800">(확정)</span> : <span className="text-micro text-neutral-500">(작년 기준)</span>}</span>
              </div>
            ))}
            {monthAssign.map(a => (
              <div key={a.id} className="flex items-center gap-2 text-caption">
                <span className="shrink-0 w-10 font-bold text-primary-600">{fmtMD(a.due_date)}</span>
                {a.kind === 'todo' && <StatusControl a={a} editable={!viewMentee} onSet={(s, p) => setStatus(a, s, p)} />}
                <span className={statusOf(a) === 'done' ? 'line-through text-neutral-500' : 'text-neutral-800'}>
                  {a.kind === 'event' ? '📅 ' : ''}{a.title}{!a.all_day && a.start_time ? <span className="text-micro text-neutral-500"> {a.start_time.slice(0, 5)}</span> : null}{a.owner_id === null ? <span className="text-micro text-neutral-500"> (과제)</span> : null}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
