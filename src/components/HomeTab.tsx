import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { TodayReview } from '@/components/TodayReview';
import { CountUp } from '@/components/CommonControls';
import { pickReviewNotes } from '@/components/ProblemReview';
import { normSchool } from '@/components/plan/planShared';
import { GrammarQuiz, grammarQuizStatus, prefetchGrammarQuiz } from '@/components/GrammarQuiz';
import { ChevronLeft, ChevronRight, Check, RefreshCw, HelpCircle, BookOpen } from 'lucide-react';

type GoTab = 'write' | 'notes' | 'list' | 'memo' | 'board' | 'plan' | 'profile';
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
  const [todayGrapes, setTodayGrapes] = useState(0);
  const [vocabDue, setVocabDue] = useState(0);
  const [sentDue, setSentDue] = useState(0);
  const [grammarDue, setGrammarDue] = useState(0);
  const [dday, setDday] = useState<number | null>(null);
  const [nextEvent, setNextEvent] = useState<{ label: string; date: string; d: number; sub?: string } | null>(null);
  const [started, setStarted] = useState<{ quiz: boolean; exam: boolean } | null>(null);
  const [guideHidden, setGuideHidden] = useState(() => { try { return localStorage.getItem('kkojib_start_guide_hidden') === '1'; } catch { return false; } });
  const [tasks, setTasks] = useState<Assignment[]>([]);

  const wrongTodo = notes.filter((n) => !(n as { understood_at?: string | null }).understood_at).length;

  const load = useCallback(async () => {
    if (!profile?.id) return;
    const now = kstNow();
    const today = now.toISOString().slice(0, 10);
    const dayStartUtc = new Date(today + 'T00:00:00+09:00').toISOString();
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const todayMs = start.getTime();
    const due = (r: string | null) => !r || new Date(r).getTime() < todayMs;

    const [vocab, sent, gram, pts, evs, asg, adm, ts, qz, ex] = await Promise.all([
      supabase.from('vocabulary').select('reviewed_at').eq('user_id', profile.id).eq('learned', false).limit(400),
      supabase.from('sentences').select('reviewed_at').eq('user_id', profile.id).eq('learned', false).limit(400),
      supabase.rpc('grammar_for_me'),
      supabase.from('user_points').select('points').eq('user_id', profile.id).maybeSingle(),
      supabase.from('point_events').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).gt('delta', 0).gte('created_at', dayStartUtc),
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
    setTodayGrapes(Math.min(DAILY_GRAPE_GOAL, evs.count || 0));
    setTasks((asg.data as Assignment[]) || []);
    const exam = (adm.data as { exam_date: string }[] | null)?.[0]?.exam_date;
    if (exam) setDday(Math.ceil((new Date(exam + 'T00:00:00+09:00').getTime() - new Date(today + 'T00:00:00+09:00').getTime()) / 86400000));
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
    { id: 'review' as const, done: reviewDue === 0, title: '오늘의 복습', grape: true, icon: RefreshCw, tint: '#f1ecfa', fg: '#734db8',
      sub: reviewDue === 0 ? '오늘 복습할 건 다 했어요' : [vocabDue ? `단어 ${vocabDue}` : '', sentShown ? `구문 ${sentShown}` : '', grammarDue ? `문법 ${grammarDue}` : '', problemDue ? `오답 ${problemDue}` : ''].filter(Boolean).join(' · '), act: reviewDue === 0 ? '완료' : '시작' },
    { id: 'quiz' as const, done: quiz.done, title: '오늘의 문법 퀴즈', grape: true, icon: HelpCircle, tint: '#f1ecfa', fg: '#734db8',
      sub: quiz.done ? `5문제 중 ${quiz.correct}문제 맞혔어요` : quiz.answered ? `${quiz.answered}/5 풀었어요 · 이어서 풀기` : '매일 새 5문제 · 약 2분', act: quiz.done ? '결과' : quiz.answered ? '이어서' : '시작' },
    { id: 'plan' as const, done: tasks.length > 0 && tasksLeft === 0, title: '오늘의 학습계획', grape: false, icon: BookOpen, tint: '#f1ecfa', fg: '#734db8',
      sub: tasks.length === 0 ? '오늘 계획이 없어요 · 플랜에서 추가해요' : `${tasks[0].title}${tasks.length > 1 ? ` 외 ${tasks.length - 1}개` : ''}`, act: '보기' },
  ];
  const doneN = rows.filter((r) => r.done).length;
  const left3 = rows.length - doneN;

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
  const isNew = showGuide && guideDone <= 1 && notes.length === 0;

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
    <div className="mt-4 space-y-3.5">
      {/* 인사 */}
      <div className="px-0.5 pt-1">
        <div className="flex items-center gap-3 min-h-[44px]">
          <p className="flex-1 min-w-0 text-body font-bold text-primary-600 truncate">{profile?.name ? `${profile.name}님` : ''}</p>
          {right}
        </div>
        <h2 className="mt-1 text-display font-bold text-neutral-900 max-[390px]:text-screen">
          {isNew ? '꼬집에 오신 걸 환영해요' : left3 === 0 ? '오늘 할 일을 다 했어요' : `오늘 할 일 ${left3}개 남았어요`}
        </h2>
        <p className="text-caption text-neutral-500 mt-1">{dateLabel}{dday != null && profile?.target_school ? ` · ${profile.target_school}까지 D-${dday}` : ''}</p>
      </div>

      {showGuide && (
        <div className={`${card} px-4 pt-4 pb-2`}>
          <div className="flex items-center">
            <p className="text-body font-bold text-neutral-800">꼬집 시작하기</p>
            <p className="ml-auto text-caption text-neutral-500 tabular-nums">{guideDone} / {guide.length} 완료</p>
          </div>
          <p className="text-caption text-neutral-600 mt-0.5">하나씩 해 보면 꼬집이 내 공부에 맞춰져요</p>
          <div className="mt-1.5">
            {guide.map((g) => (
              <button key={g.k} onClick={g.go} disabled={g.done} className="w-full flex items-center gap-3 py-2.5 text-left">
                <span className={`w-[22px] h-[22px] rounded-full shrink-0 flex items-center justify-center ${g.done ? 'bg-primary-600 text-white' : 'border-[1.5px] border-primary-300'}`}>{g.done && <Check size={13} strokeWidth={3} />}</span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-body font-bold ${g.done ? 'text-neutral-500' : 'text-neutral-900'}`}>{g.title}</span>
                  <span className="block text-micro text-neutral-600">{g.desc}</span>
                </span>
                <span className={`text-caption font-bold ${g.done ? 'text-neutral-500' : 'text-primary-600'}`}>{g.done ? '완료' : '시작'}</span>
              </button>
            ))}
          </div>
          <button onClick={() => { setGuideHidden(true); try { localStorage.setItem('kkojib_start_guide_hidden', '1'); } catch { /* ignore */ } }} className="w-full py-2 text-micro font-medium text-neutral-500">다음에 할게요 · 숨기기</button>
        </div>
      )}

      {/* 피그마 WF28b(꼬집 시작하기가 보일 때): 포도알 → 오늘 미션 / WF28: 오늘 미션 → 포도알 */}
      {showGuide ? <>
      {/* 포도알 */}
      <div className={`${card} px-[18px] py-[18px]`}>
        <div className="flex items-center">
          <p className="text-body font-bold text-neutral-800">포도알</p>
          <button onClick={onOpenPoints} className="kk-text ml-auto">모은 포도 <CountUp value={bunches} />송이 <ChevronRight size={14} /></button>
        </div>
        <div className="flex items-center mt-3.5">
          <div className="flex gap-[7px]" aria-label={`포도알 ${inBunch}개 / 7개`}>
            {Array.from({ length: DAILY_GRAPE_GOAL }, (_, i) => (
              <span key={i} className={`relative w-[26px] h-[26px] rounded-full ${i < inBunch ? 'bg-[#8c66cf]' : i === inBunch ? 'bg-[#fbf9fe] border border-dashed border-primary-400' : 'bg-primary-100'}`}>
                
              </span>
            ))}
          </div>
          <p className="ml-auto leading-none"><span className="text-screen font-bold text-primary-600 tabular-nums">{inBunch}</span><span className="text-caption text-neutral-500">/7</span></p>
        </div>
        <p className="text-caption text-neutral-600 mt-3">{left > 0 && inBunch > 0 ? `${left}알 더 모으면 한 송이 완성` : inBunch === 0 && bunches > 0 ? '새 송이를 시작했어요' : `미션을 끝낼 때마다 한 알씩 모여요`}</p>
      </div>

      {/* 오늘 미션 */}
      <div className="flex items-center px-0.5 pt-1.5">
        <p className="text-body font-bold text-neutral-800">오늘 미션</p>
        <p className="ml-auto text-caption text-neutral-500 tabular-nums">{doneN} / {rows.length} 완료</p>
      </div>
      <div className={`${card} px-4`}>
        {rows.map((r, i) => {
          const Icon = r.icon;
          return (
            <button key={r.id} onClick={() => openRow(r.id)}
              className={`w-full flex items-center gap-3 py-3.5 text-left ${i < rows.length - 1 ? 'border-b border-line' : ''}`}>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: r.tint, color: r.fg }}>
                {r.done ? <Check size={20} strokeWidth={2.6} /> : <Icon size={20} strokeWidth={2} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className={`text-section font-bold ${r.done ? 'text-neutral-500' : 'text-neutral-800'}`}>{r.title}</span>
                  {r.grape && !r.done && <span className="px-2 py-[3px] rounded-lg bg-primary-100 text-micro font-bold text-primary-600">+1알</span>}
                </span>
                <span className="block text-micro text-neutral-600 mt-0.5 truncate">{r.sub}</span>
              </span>
              <span className={`shrink-0 px-3.5 py-2 rounded-full text-caption font-bold ${r.done || r.id === 'plan' ? 'bg-primary-100 text-primary-800' : 'bg-primary-600 text-white'}`}>{r.act}</span>
            </button>
          );
        })}
      </div>

      </> : <>
      {/* 오늘 미션 */}
      <div className="flex items-center px-0.5 pt-1.5">
        <p className="text-body font-bold text-neutral-800">오늘 미션</p>
        <p className="ml-auto text-caption text-neutral-500 tabular-nums">{doneN} / {rows.length} 완료</p>
      </div>
      <div className={`${card} px-4`}>
        {rows.map((r, i) => {
          const Icon = r.icon;
          return (
            <button key={r.id} onClick={() => openRow(r.id)}
              className={`w-full flex items-center gap-3 py-3.5 text-left ${i < rows.length - 1 ? 'border-b border-line' : ''}`}>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: r.tint, color: r.fg }}>
                {r.done ? <Check size={20} strokeWidth={2.6} /> : <Icon size={20} strokeWidth={2} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className={`text-section font-bold ${r.done ? 'text-neutral-500' : 'text-neutral-800'}`}>{r.title}</span>
                  {r.grape && !r.done && <span className="px-2 py-[3px] rounded-lg bg-primary-100 text-micro font-bold text-primary-600">+1알</span>}
                </span>
                <span className="block text-micro text-neutral-600 mt-0.5 truncate">{r.sub}</span>
              </span>
              <span className={`shrink-0 px-3.5 py-2 rounded-full text-caption font-bold ${r.done || r.id === 'plan' ? 'bg-primary-100 text-primary-800' : 'bg-primary-600 text-white'}`}>{r.act}</span>
            </button>
          );
        })}
      </div>

      {/* 포도알 */}
      <div className={`${card} px-[18px] py-[18px]`}>
        <div className="flex items-center">
          <p className="text-body font-bold text-neutral-800">포도알</p>
          <button onClick={onOpenPoints} className="kk-text ml-auto">모은 포도 <CountUp value={bunches} />송이 <ChevronRight size={14} /></button>
        </div>
        <div className="flex items-center mt-3.5">
          <div className="flex gap-[7px]" aria-label={`포도알 ${inBunch}개 / 7개`}>
            {Array.from({ length: DAILY_GRAPE_GOAL }, (_, i) => (
              <span key={i} className={`relative w-[26px] h-[26px] rounded-full ${i < inBunch ? 'bg-[#8c66cf]' : i === inBunch ? 'bg-[#fbf9fe] border border-dashed border-primary-400' : 'bg-primary-100'}`}>
                
              </span>
            ))}
          </div>
          <p className="ml-auto leading-none"><span className="text-screen font-bold text-primary-600 tabular-nums">{inBunch}</span><span className="text-caption text-neutral-500">/7</span></p>
        </div>
        <p className="text-caption text-neutral-600 mt-3">{left > 0 && inBunch > 0 ? `${left}알 더 모으면 한 송이 완성` : inBunch === 0 && bunches > 0 ? '새 송이를 시작했어요' : `미션을 끝낼 때마다 한 알씩 모여요`}</p>
      </div>

      </>}

      {/* 다가오는 일정: 목표 학교의 가장 가까운 공식 일정 (없으면 확정 시험일) */}
      {profile?.target_school && (nextEvent || dday != null) && (
        <button onClick={() => onGo('plan')} className={`${card} w-full px-4 py-3.5 flex items-center gap-3 text-left`}>
          <span className="px-2 py-[3px] rounded-lg bg-danger-soft text-micro font-bold text-danger tabular-nums shrink-0">D-{nextEvent ? nextEvent.d : dday}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-body font-bold text-neutral-800 truncate">{profile.target_school} {nextEvent ? nextEvent.label : '편입시험'}</span>
            <span className="block text-micro text-neutral-600">{nextEvent ? (nextEvent.sub ?? nextEvent.date.replace(/-/g, '.')) : '다가오는 목표 시험일'}</span>
          </span>
          <ChevronRight size={18} className="text-neutral-500 shrink-0" />
        </button>
      )}

      {quizOpen && (
        <GrammarQuiz
          onClose={(changed) => { setQuizOpen(false); setQuiz(grammarQuizStatus(profile?.id)); if (changed) load(); }}
          onGoNote={() => { setQuizOpen(false); setQuiz(grammarQuizStatus(profile?.id)); onGo('notes'); }}
        />
      )}
    </div>
  );
}
