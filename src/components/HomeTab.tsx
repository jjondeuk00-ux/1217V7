import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { TodayReview } from '@/components/TodayReview';
import { AppButton, ProgressRing } from '@/components/CommonControls';
import { pickReviewNotes } from '@/components/ProblemReview';
import { normSchool } from '@/components/plan/planShared';
import { GrammarQuiz, grammarQuizStatus, prefetchGrammarQuiz } from '@/components/GrammarQuiz';
import { ChevronLeft, ChevronRight, Check, RefreshCw, HelpCircle, BookOpen, Sparkles } from 'lucide-react';

type GoTab = 'write' | 'notes' | 'list' | 'memo' | 'board' | 'plan' | 'profile' | 'target';
type Mission = 'review';

const DAILY_GRAPE_GOAL = 7;
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const WD = ['일', '월', '화', '수', '목', '금', '토'];

interface Assignment { id: string; title: string; detail: string | null; due_date: string | null; done: boolean | null; kind: string | null; status: string | null; progress: string | null; }

// 로그인 후 홈 (피그마 v2 · WF 28): 인사 + 포도알 카드 + 오늘 미션 3줄(복습·문법 퀴즈·학습계획) + 다가오는 일정.
// 문법 퀴즈는 복습과 별개인 '매일 새 5문제'(GrammarQuiz). 틀린 문제는 오답노트로 들어가요.
let lastOpenReview = 0;
export function HomeTab({ onGo, notes, right, onOpenPoints, openReview }: { onGo: (t: GoTab) => void; notes: Note[]; right?: ReactNode; onOpenPoints?: () => void; openReview?: number }) {
  const { profile } = useAuth();
  const [view, setView] = useState<'review' | 'plan' | 'quiz'>('review');
  const [active, setActive] = useState<Mission | null>(null);
  const [reviewDrill, setReviewDrill] = useState(false); // 오늘의 복습 안에서 문제·단어·구문·문법 복습 중이면 위 '‹ 오늘의 복습'을 숨겨 뒤로가기를 한 겹으로

  const [points, setPoints] = useState<number | null>(null);
  const [activity, setActivity] = useState<Record<string, number>>({});
  const [vocabDue, setVocabDue] = useState(0);
  const [sentDue, setSentDue] = useState(0);
  const [grammarDue, setGrammarDue] = useState(0);
  const [dday, setDday] = useState<number | null>(null);
  const [nextEvent, setNextEvent] = useState<{ label: string; date: string; d: number; sub?: string } | null>(null);
  const [started, setStarted] = useState<{ quiz: boolean; exam: boolean } | null>(null);
  const [guideHidden, setGuideHidden] = useState(() => { try { return localStorage.getItem('kkojib_start_guide_hidden') === '1'; } catch { return false; } });
  const [tasks, setTasks] = useState<Assignment[]>([]);


  const load = useCallback(async () => {
    if (!profile?.id) return;
    const now = kstNow();
    const today = now.toISOString().slice(0, 10);
    const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
    const weekStart = new Date(monday + 'T00:00:00+09:00').toISOString();
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const todayMs = start.getTime();
    const due = (r: string | null) => !r || new Date(r).getTime() < todayMs;

    const [vocab, sent, gram, pts, evs, asg, adm, ts, qz, ex] = await Promise.all([
      supabase.from('vocabulary').select('reviewed_at').eq('user_id', profile.id).eq('learned', false).limit(400),
      supabase.from('sentences').select('reviewed_at').eq('user_id', profile.id).eq('learned', false).limit(400),
      supabase.rpc('grammar_for_me'),
      supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle(),
      supabase.from('point_events').select('created_at').eq('user_id', profile.id).gt('delta', 0).gte('created_at', weekStart),
      supabase.from('assignments').select('id, title, detail, due_date, done, kind, status, progress').eq('owner_id', profile.id).eq('due_date', today),
      profile.target_school
        ? supabase.from('admissions').select('exam_date').eq('school', profile.target_school).eq('confirmed', true).not('exam_date', 'is', null).gte('exam_date', today).order('exam_date', { ascending: true }).limit(1)
        : Promise.resolve({ data: null }),
      supabase.from('transfer_schools').select('school, apply_start, apply_end, written_exam_date'),
      supabase.from('point_events').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).eq('source', 'grammar_quiz'),
      supabase.from('my_exams').select('id', { count: 'exact', head: true }).eq('user_id', profile.id),
    ]);
    setStarted({ quiz: (qz.count || 0) > 0 || grammarQuizStatus(profile.id).done, exam: (ex.count || 0) > 0 });
    // 목표 학교의 가장 가까운 공식 일정 (원서접수 시작 · 필기시험)
    if (profile.target_school && !ts.error) {
      const mine = ((ts.data || []) as { school: string; apply_start: string | null; apply_end: string | null; written_exam_date: string | null }[]).filter((r) => normSchool(r.school) === normSchool(profile.target_school || ''));
      // 접수 중이면 마감일 기준(원서접수 · D-n · M.D 마감), 시작 전이면 시작일 기준(원서접수 시작)
      const mdOf = (iso: string) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
      const evts = mine.flatMap((r) => [r.apply_start && r.apply_end && r.apply_start <= today && today <= r.apply_end ? { label: '원서접수', date: r.apply_end, sub: `${mdOf(r.apply_end)} 마감` } : r.apply_start ? { label: '원서접수 시작', date: r.apply_start } : null, r.written_exam_date ? { label: '필기시험', date: r.written_exam_date } : null]).filter((e): e is { label: string; date: string; sub?: string } => !!e && e.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
      const e0 = evts[0];
      setNextEvent(e0 ? { ...e0, d: Math.ceil((new Date(e0.date + 'T00:00:00+09:00').getTime() - new Date(today + 'T00:00:00+09:00').getTime()) / 86400000) } : null);
    }
    setVocabDue(((vocab.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length);
    setSentDue(((sent.data || []) as { reviewed_at: string | null }[]).filter((r) => due(r.reviewed_at)).length);
    {
      const gConcept = ((gram.data || []) as { learned: boolean }[]).filter((g) => !g.learned).length;
      const gWrong = notes.filter((n) => n.area === '문법' && !(n as { understood_at?: string | null }).understood_at && !n.corrected_at).length;
      void gConcept;
      setGrammarDue(gWrong); // 문법 복습 = 틀린 문법 문제 속 개념 요약
    }
    setPoints((pts.data as { points?: number } | null)?.points ?? 0);
    const days: Record<string, number> = {};
    for (const event of (evs.data || []) as { created_at: string }[]) {
      const time = new Date(event.created_at).getTime();
      if (!Number.isFinite(time)) continue;
      const key = new Date(time + 9 * 3600 * 1000).toISOString().slice(0, 10);
      days[key] = (days[key] || 0) + 1;
    }
    setActivity(days);
    setTasks((asg.data as Assignment[]) || []);
    const exam = (adm.data as { exam_date: string }[] | null)?.[0]?.exam_date;
    setDday(exam ? Math.ceil((new Date(exam + 'T00:00:00+09:00').getTime() - new Date(today + 'T00:00:00+09:00').getTime()) / 86400000) : null);
  }, [profile?.id, profile?.target_school, notes]);
  useEffect(() => { load(); }, [load]);

  const now = kstNow();
  const dateLabel = `${now.getUTCMonth() + 1}월 ${now.getUTCDate()}일 ${WD[now.getUTCDay()]}요일`;
  const bunches = points != null ? Math.floor(points / DAILY_GRAPE_GOAL) : 0;
  const inBunch = points != null ? points % DAILY_GRAPE_GOAL : 0;
  const left = DAILY_GRAPE_GOAL - inBunch;

  // 3단계: 미완 → 완료(✓) → 부분(△) → 미완
  const cycleTask = async (t: Assignment) => {
    const cur = t.done ? 'done' : t.status === 'partial' ? 'partial' : 'todo';
    const next = cur === 'todo' ? 'done' : cur === 'done' ? 'partial' : 'todo';
    const patch = { done: next === 'done', status: next };
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    await supabase.from('assignments').update(patch).eq('id', t.id);
  };
  const setTaskProgress = async (t: Assignment, text: string) => {
    setTasks((ts) => ts.map((x) => (x.id === t.id ? { ...x, progress: text } : x)));
    await supabase.from('assignments').update({ progress: text }).eq('id', t.id);
  };

  const [quizOpen, setQuizOpen] = useState(false);
  const [quiz, setQuiz] = useState(() => grammarQuizStatus(profile?.id));
  useEffect(() => { setQuiz(grammarQuizStatus(profile?.id)); prefetchGrammarQuiz(profile?.id); }, [profile?.id]);

  const problemDue = pickReviewNotes(notes, 5).length;
  const sentShown = Math.min(10, sentDue);
  const reviewDue = problemDue + vocabDue + sentShown + grammarDue;
  const tasksLeft = tasks.filter((t) => !t.done).length;
  const rows = [
    { id: 'review' as const, done: reviewDue === 0, title: '오늘의 복습', icon: RefreshCw,
      sub: reviewDue === 0 ? '오늘 복습할 건 다 했어요' : [vocabDue ? `단어 ${vocabDue}` : '', sentShown ? `구문 ${sentShown}` : '', grammarDue ? `문법 ${grammarDue}` : '', problemDue ? `오답 ${problemDue}` : ''].filter(Boolean).join(' · '), act: reviewDue === 0 ? '완료' : '시작' },
    { id: 'quiz' as const, done: quiz.done, title: '오늘의 문법 퀴즈', icon: HelpCircle,
      sub: quiz.done ? `5문제 중 ${quiz.correct}문제 맞혔어요` : quiz.answered ? `${quiz.answered}/5 풀었어요 · 이어서 풀기` : '매일 새 5문제 · 약 2분', act: quiz.done ? '결과' : quiz.answered ? '이어서' : '시작' },
    { id: 'plan' as const, done: tasks.length > 0 && tasksLeft === 0, title: '오늘의 학습계획', icon: BookOpen,
      sub: tasks.length === 0 ? '오늘 계획이 없어요 · 플랜에서 추가해요' : `${tasks[0].title}${tasks.length > 1 ? ` 외 ${tasks.length - 1}개` : ''}`, act: '보기' },
  ];
  const doneN = rows.filter((r) => r.done).length;
  const next = rows.find(row => !row.done);
  const estimate = next?.id === 'review' ? `약 ${Math.max(2, Math.ceil(reviewDue / 4))}분` : next?.id === 'quiz' ? '약 2분' : `남은 할 일 ${tasksLeft}개`;
  const targetD = dday ?? nextEvent?.d;
  const week = Array.from({ length: 7 }, (_, i) => new Date(now.getTime() + (i - (now.getUTCDay() + 6) % 7) * 864e5));

  const openRow = (id: 'review' | 'quiz' | 'plan') => {
    if (id === 'quiz') { setQuizOpen(true); return; }
    setView(id); setActive(id === 'review' ? 'review' : null);
  };
  const backHome = () => { setView('review'); setActive(null); load(); };
  // 플랜·알림에서 '오늘의 복습 시작'을 누르면 바로 복습 화면을 열어요 (같은 요청은 한 번만)
  useEffect(() => { if (openReview && openReview !== lastOpenReview) { lastOpenReview = openReview; setView('review'); setActive('review'); } }, [openReview]);

  const card = 'rounded-card bg-paper';
  // 꼬집 시작하기 (피그마 WF 28b): 처음 온 사람에게 첫 행동 4가지. 다 하면 사라져요.
  const guide = started ? [
    { k: 'school', title: '목표 학교 정하기', desc: '원서·시험 D-day를 맞춰 드려요', done: !!profile?.target_school, go: () => onGo('profile') },
    { k: 'quiz', title: '오늘의 문법 퀴즈 2분', desc: '5문제로 감 잡기', done: started.quiz || quiz.done, go: () => setQuizOpen(true) },
    { k: 'exam', title: '첫 기출 채점하기', desc: '틀린 이유까지 리포트로 정리해요', done: started.exam, go: () => onGo('list') },
    { k: 'note', title: '첫 오답노트 쓰기', desc: '내 생각을 적으면 교정해 드려요', done: notes.length > 0, go: () => onGo('write') },
  ] : [];
  const guideDone = guide.filter((g) => g.done).length;
  const showGuide = !guideHidden && guide.length > 0 && guideDone < guide.length;

  // 하위 화면: 오늘의 복습 / 오늘의 학습계획
  if (active === 'review' || view === 'plan') {
    return (
      <div className="mt-4 space-y-3">
        {!(view !== 'plan' && reviewDrill) && <button onClick={backHome} className="inline-flex items-center gap-1.5 text-screen font-bold text-neutral-900 tracking-[-0.01em]"><ChevronLeft size={24} className="shrink-0" /> {view === 'plan' ? '오늘의 학습계획' : '오늘의 복습'}</button>}
        {view === 'plan' ? (
          tasks.length === 0 ? (
            <div className={`${card} px-5 py-8 text-center`}>
              <p className="text-section font-bold text-neutral-800">오늘 계획된 할 일이 없어요</p>
              <p className="text-caption text-neutral-600 mt-1">플랜 탭에서 할 일을 추가해 보세요</p>
            </div>
          ) : (
            <div className={`${card} px-4`}>
              {tasks.map((t, i) => (
                <div key={t.id} className={`py-3.5 ${i < tasks.length - 1 ? 'border-b border-line' : ''}`}>
                  <div className="flex items-center gap-3">
                    <button onClick={() => cycleTask(t)} title="한 번=완료 · 두 번=일부 · 세 번=안 함" aria-label="완료 표시 바꾸기"
                      className={`w-6 h-6 rounded-[7px] border-2 flex items-center justify-center shrink-0 text-micro font-black leading-none ${t.done ? 'bg-primary-600 border-primary-600 text-white' : t.status === 'partial' ? 'bg-primary-100 border-primary-600 text-primary-600' : 'border-primary-300 text-transparent'}`}>
                      {t.status === 'partial' && !t.done ? '△' : <Check size={14} strokeWidth={3} />}
                    </button>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-body font-bold truncate ${t.done ? 'line-through text-neutral-500' : 'text-neutral-800'}`}>{t.title}</span>
                      {t.detail && <span className="block text-micro text-neutral-600 truncate">{t.detail.split('\n')[0]}</span>}
                    </span>
                  </div>
                  {t.status === 'partial' && !t.done && (
                    <div className="flex items-center gap-2 mt-2 pl-9">
                      <span className="text-micro font-bold text-primary-600 shrink-0">한 만큼</span>
                      <input defaultValue={t.progress || ''} onBlur={(e) => setTaskProgress(t, e.target.value)} placeholder="예: 3강 중 1강"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[10px] bg-neutral-100 text-micro focus:outline-none focus:ring-1 focus:ring-primary-400" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : (
          <TodayReview onDrill={setReviewDrill} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 pt-4">
      <header className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
          <h1 className="text-section text-neutral-900">{profile?.name ? `${profile.name}님` : '오늘의 공부'}</h1>
          <button onClick={() => onGo(targetD != null ? 'target' : 'profile')} title={profile?.target_school || '목표 학교 설정'} className="kk-chip whitespace-nowrap bg-primary-100 px-2.5 text-primary-800">
            {targetD != null ? targetD === 0 ? 'D-Day' : `D-${targetD}` : '목표 설정'}
          </button>
        </div>
        {right}
      </header>
      <section className="kk-card kk-mount space-y-3 border-primary-200 bg-primary-50">
        <div className="flex flex-wrap items-center justify-between gap-1 text-caption">
          <p className="font-bold text-primary-800">{next ? '지금 할 일' : '오늘의 공부 완료'}</p>
          <p className="text-neutral-600">{dateLabel}</p>
        </div>
        <h2 className="text-display text-neutral-900">{next?.title || '오늘 미션을 다 했어요!'}</h2>
        <p className="text-caption text-neutral-600">{next ? <><strong className="whitespace-nowrap font-bold text-primary-800">{estimate}</strong>{next.id === 'review' && ` · ${reviewDue}개 복습`}</> : '오늘 쌓은 한 걸음이 내일의 실력이 돼요.'}</p>
        {next ? <AppButton onClick={() => openRow(next.id)}>{next.id === 'plan' ? '학습계획 보기' : next.id === 'review' ? '복습 시작하기' : '문법 퀴즈 시작하기'}<ChevronRight size={18} aria-hidden="true" /></AppButton> : <Sparkles className="kk-check text-primary-700" size={26} aria-hidden="true" />}
      </section>
      <section aria-labelledby="home-missions">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 id="home-missions" className="text-screen text-neutral-900">오늘 미션</h2>
          <ProgressRing value={doneN} total={rows.length} label="오늘 미션" />
        </div>
        <ul className="kk-stagger divide-y divide-line rounded-card border border-line bg-paper px-card">
          {rows.map(r => <li key={r.id}>
            <button onClick={() => openRow(r.id)} className="flex min-h-touch w-full items-center gap-3 py-3 text-left">
              <span className={`grid size-tile shrink-0 place-items-center rounded-control ${r.done ? 'bg-success-soft text-success' : 'bg-primary-100 text-primary-700'}`}>{r.done ? <Check size={20} aria-hidden="true" /> : <r.icon size={20} aria-hidden="true" />}</span>
              <span className="min-w-0 flex-1"><span className="block text-body font-bold text-neutral-900">{r.title}{r.done && <span className="sr-only"> 완료</span>}</span><span className="mt-0.5 block text-caption text-neutral-600">{r.sub}</span></span>
              <ChevronRight size={17} className="shrink-0 text-neutral-500" aria-hidden="true" />
            </button>
          </li>)}
        </ul>
      </section>
      <section className="kk-card flex items-center gap-4" aria-label="포도알">
        <svg viewBox="0 0 88 96" className="h-24 w-20 shrink-0" role="img" aria-label={`포도알 7개 중 ${inBunch}개`}>
          <path d="M44 27Q42 14 53 8M45 17Q26 18 25 6Q40 4 45 17Z" className="fill-primary-200 stroke-primary-600 stroke-2" />
          {[[22,33],[44,34],[66,33],[32,54],[55,54],[44,74],[56,84]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === 6 ? 9 : 12} className={i < inBunch ? 'kk-check fill-primary-600 stroke-paper stroke-2 [transform-box:fill-box] [transform-origin:center]' : 'fill-primary-100 stroke-primary-300 stroke-2'} />)}
        </svg>
        <div className="min-w-0 flex-1">
          <h2 className="text-section text-neutral-900">포도알</h2>
          <p className="whitespace-nowrap text-display font-bold tabular-nums text-primary-800">{inBunch}<span className="text-caption text-neutral-600"> / 7알</span></p>
          <p className="mt-1 text-caption text-neutral-600">{left}알 더 모으면 한 송이예요</p>
          <AppButton variant="text" onClick={onOpenPoints} className="-ml-3 text-left">모은 포도 <span className="whitespace-nowrap">{bunches.toLocaleString('ko-KR')}송이</span><ChevronRight size={15} aria-hidden="true" /></AppButton>
        </div>
      </section>
      <section className="kk-card" aria-labelledby="home-week">
        <h2 id="home-week" className="text-section text-neutral-900">이번 주 공부 기록</h2>
        <ul className="mt-3 grid grid-cols-7 gap-2">
          {week.map(d => {
            const key = d.toISOString().slice(0, 10), n = activity[key] || 0;
            const day = WD[d.getUTCDay()];
            return <li key={key} aria-label={`${day}요일 · ${n ? `공부 기록 ${n}건` : '기록 없음'}`} aria-current={key === now.toISOString().slice(0, 10) ? 'date' : undefined} className="grid justify-items-center gap-1">
              <span aria-hidden="true" className="flex h-9 w-full items-end overflow-hidden rounded-control bg-neutral-100"><span className="w-full rounded-control bg-primary-600" style={{ height: `${Math.min(100, n * 25)}%` }} /></span>
              <span aria-hidden="true" className="text-micro font-bold text-neutral-600">{day}</span>
            </li>;
          })}
        </ul>
      </section>
      {showGuide && <details className="rounded-card border border-line bg-paper px-card">
        <summary className="min-h-touch cursor-pointer py-3 text-caption font-bold text-neutral-800">꼬집 시작하기 · <span className="whitespace-nowrap">{guideDone}/{guide.length}</span></summary>
        <ul className="divide-y divide-line">{guide.map(g => <li key={g.k}><button onClick={g.go} disabled={g.done} className="flex min-h-touch w-full items-center gap-2 py-2 text-left text-caption"><span className="flex-1">{g.title}</span>{g.done ? <Check size={16} className="text-success" aria-label="완료" /> : <ChevronRight size={16} aria-hidden="true" />}</button></li>)}</ul>
        <AppButton variant="text" onClick={() => { setGuideHidden(true); try { localStorage.setItem('kkojib_start_guide_hidden', '1'); } catch { /* ignore */ } }}>다음에 할게요 · 숨기기</AppButton>
      </details>}

      {quizOpen && (
        <GrammarQuiz
          onClose={(changed) => { setQuizOpen(false); setQuiz(grammarQuizStatus(profile?.id)); if (changed) load(); }}
          onGoNote={() => { setQuizOpen(false); setQuiz(grammarQuizStatus(profile?.id)); onGo('notes'); }}
        />
      )}
    </div>
  );
}
