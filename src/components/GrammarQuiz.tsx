import { portalTarget } from '@/lib/appViewport';
import { emitGrape } from '@/lib/grapeEvents';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { X, Check, XCircle, CheckCircle2, PenLine, ChevronRight, Loader2, RotateCcw } from 'lucide-react';
import { WriteTab, type WriteInitial } from '@/components/WriteTab';
import { EXAM_FONT } from '@/components/ExamPaper';

// 오늘의 문법 퀴즈 (피그마 v2 · WF 29)
//  - 복습과 별개: 매일 새 편입 빈출 문법 5문제. 영어 문장 하나를 보고 어법상 맞으면 O, 틀리면 X.
//  - 틀린 문제는 오답노트(area=문법)에 자동으로 담겨서 3일 뒤 복습에 다시 나와요.
//  - '오답노트 쓰기'를 누르면 일반 오답노트와 같은 작성 화면(내 생각 쓰기, 다시 풀어보기, 사고 교정)이 열리고, 담긴 노트에 채워 넣어요.
//  - 5문제를 다 풀면 포도알 +1 (하루 1번).
// 문제 생성은 기존 grammar-ox 엣지함수를 '문장 판단형'으로 지시해서 씀. (나중에 문제은행으로 교체 예정)

export interface QuizQ { sentence: string; answer: 'O' | 'X'; topic: string; why: string; fix: string }
type Pick = 'O' | 'X';

const TOPICS = ['수일치', '시제', '관계사', '분사', '도치', '병치', '가정법', '대명사', '형용사·부사', '부정사·동명사', '태', '접속사', '비교', '어순', '조동사', '전치사'];

const kstDate = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const keyOf = (uid: string, d: string) => ({ qs: `kkojib_gquiz_${uid}_${d}`, picks: `kkojib_gquiz_picks_${uid}_${d}`, done: `kkojib_gquiz_done_${uid}_${d}`, notes: `kkojib_gquiz_notes_${uid}_${d}`, written: `kkojib_gquiz_written_${uid}_${d}` });
const QUIZ_SOURCE = '오늘의 문법 퀴즈';
const quizProblem = (s: string) => `[문법 퀴즈] 다음 문장은 어법상 맞을까요?\n${s}`;
const readJSON = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const writeJSON = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

// 날짜로 오늘의 주제 5개를 고름 (매일 바뀜)
function todayTopics(d: string) {
  let seed = 0; for (const c of d) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const pool = [...TOPICS]; const out: string[] = [];
  while (out.length < 5 && pool.length) { seed = (seed * 1103515245 + 12345) >>> 0; out.push(pool.splice(seed % pool.length, 1)[0]); }
  return out;
}

function parse(raw: { statement: string; answer: Pick; explanation: string }, fallbackTopic: string): QuizQ {
  const parts = (raw.explanation || '').split('|').map((s) => s.trim());
  if (parts.length >= 2) return { sentence: raw.statement.trim(), answer: raw.answer, topic: parts[0].slice(0, 8) || fallbackTopic, why: parts[1], fix: raw.answer === 'X' ? (parts[2] || '') : '' };
  return { sentence: raw.statement.trim(), answer: raw.answer, topic: fallbackTopic, why: raw.explanation || '', fix: '' };
}

// 오늘 문제 만들기 (AI 생성이 30초쯤 걸려서 홈에서 미리 만들어 둬요). 같은 날 같은 사람은 한 번만 요청해요.
const inflight = new Map<string, Promise<QuizQ[] | null>>();
async function fetchTodayQuiz(uid: string, today: string, force = false): Promise<QuizQ[] | null> {
  const keys = keyOf(uid, today);
  if (!force) { const c = readJSON<QuizQ[]>(keys.qs); if (c?.length) return c; }
  const id = `${uid}_${today}`;
  const running = inflight.get(id);
  if (running) return running;
  const job = (async () => {
    const topics = todayTopics(today);
    const points = [
      '[출제 형식 · 반드시 지킬 것] statement에는 한국어 설명을 쓰지 말고, 편입영어 시험에 나올 법한 자연스러운 영어 문장 딱 1개만 쓴다. 그 문장이 어법상 맞으면 answer="O", 어법 오류가 정확히 하나 있으면 answer="X". O와 X를 섞는다.',
      '[해설 형식 · 반드시 지킬 것] explanation은 "주제|해설|고친 문장" 세 부분을 | 기호로 나눈다. 주제는 2~6글자(예: 수일치), 해설은 해요체 한두 문장, 고친 문장은 X일 때만 전체 문장을 고쳐 쓰고 O면 비운다.',
      `[오늘의 문법 주제 · 문항마다 하나씩] ${topics.join(', ')}`,
    ];
    const { data, error } = await supabase.functions.invoke('grammar-ox', { body: { points, count: 5 } });
    const list = (data as { questions?: { statement: string; answer: Pick; explanation: string }[] } | null)?.questions;
    if (error || !Array.isArray(list) || !list.length) return null;
    const parsed = list.slice(0, 5).filter((q) => q?.statement && (q.answer === 'O' || q.answer === 'X')).map((q, i) => parse(q, topics[i] || '문법'));
    if (!parsed.length) return null;
    writeJSON(keys.qs, parsed);
    // 지난 날짜 캐시 정리
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('kkojib_gquiz_') && k.includes(uid) && !k.endsWith(today)) localStorage.removeItem(k); } } catch { /* ignore */ }
    return parsed;
  })().finally(() => inflight.delete(id));
  inflight.set(id, job);
  return job;
}
export function prefetchGrammarQuiz(uid?: string | null) {
  if (!uid) return;
  const today = kstDate();
  if (readJSON<QuizQ[]>(keyOf(uid, today).qs)?.length) return;
  fetchTodayQuiz(uid, today).catch(() => {});
}

// 홈 카드에서 오늘 상태를 알 수 있게
export function grammarQuizStatus(uid?: string | null) {
  if (!uid) return { done: false, answered: 0 };
  const k = keyOf(uid, kstDate());
  const done = readJSON<{ correct: number }>(k.done);
  const picks = readJSON<Pick[]>(k.picks) || [];
  return { done: !!done, correct: done?.correct ?? 0, answered: picks.filter(Boolean).length };
}

export function GrammarQuiz({ onClose, onGoNote }: { onClose: (changed: boolean) => void; onGoNote?: () => void }) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const today = kstDate();
  const keys = useMemo(() => (uid ? keyOf(uid, today) : null), [uid, today]);

  const [qs, setQs] = useState<QuizQ[]>([]);
  const [picks, setPicks] = useState<(Pick | null)[]>([]);
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [finished, setFinished] = useState(false);
  const [changed, setChanged] = useState(false);
  // 틀린 문제마다 담긴 오답노트 id · 사고과정까지 쓴 문항
  const [noteIds, setNoteIds] = useState<Record<number, string>>(() => (keys ? readJSON<Record<number, string>>(keys.notes) || {} : {}));
  const [written, setWritten] = useState<number[]>(() => (keys ? readJSON<number[]>(keys.written) || [] : []));
  const pending = useRef<Partial<Record<number, Promise<string | null>>>>({});
  useEffect(() => { if (!keys) return; setNoteIds(readJSON<Record<number, string>>(keys.notes) || {}); setWritten(readJSON<number[]>(keys.written) || []); }, [keys]);
  const [writeFor, setWriteFor] = useState<{ i: number; noteId: string } | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const saveNoteId = (i: number, id: string) => setNoteIds((m) => { const n = { ...m, [i]: id }; if (keys) writeJSON(keys.notes, n); return n; });
  const markWritten = (i: number) => setWritten((w) => { if (w.includes(i)) return w; const n = [...w, i]; if (keys) writeJSON(keys.written, n); return n; });

  const load = useCallback(async (force = false) => {
    if (!uid || !keys) return;
    setLoading(true); setErr('');
    const cached = force ? null : readJSON<QuizQ[]>(keys.qs);
    if (cached?.length) {
      const p = readJSON<(Pick | null)[]>(keys.picks) || [];
      setQs(cached); setPicks(p);
      const done = !!readJSON(keys.done);
      const firstOpen = p.findIndex((x, i) => !x && i < cached.length);
      setFinished(done); setIdx(done ? cached.length - 1 : firstOpen === -1 ? Math.min(p.length, cached.length - 1) : firstOpen);
      setLoading(false); return;
    }
    const parsed = await fetchTodayQuiz(uid, today, force);
    setLoading(false);
    if (!parsed) { setErr('오늘의 문제를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    setQs(parsed); setPicks([]); setIdx(0); setFinished(false);
  }, [uid, keys, today]);
  useEffect(() => { load(); }, [load]);

  // 배경 스크롤 잠금
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);

  const cur = qs[idx];
  const picked = picks[idx] ?? null;
  const correctN = picks.filter((p, i) => p && qs[i] && p === qs[i].answer).length;
  const wrongIdx = qs.map((q, i) => (picks[i] && picks[i] !== q.answer ? i : -1)).filter((i) => i >= 0);

  const pick = (ans: Pick) => {
    if (!cur || picked || !keys) return;
    const next = [...picks]; next[idx] = ans; setPicks(next); writeJSON(keys.picks, next); setChanged(true);
    if (ans !== cur.answer) {
      // 틀린 문제 → 오답노트(문법). 복습 일정에 자동으로 들어가요. ('오답노트 쓰기'를 누르면 이 노트에 사고과정을 채워요)
      pending.current[idx] = insertStub(idx, cur, ans).catch(() => null);
    }
  };

  async function insertStub(i: number, q: QuizQ, ans: Pick): Promise<string | null> {
    const { data } = await supabase.from('notes').insert({
      subject: 'english', area: '문법', topic: q.topic, source: QUIZ_SOURCE, source_page: today,
      problem_text: quizProblem(q.sentence),
      fields: { answer: q.answer, my_pick: ans, type: 'grammar_quiz', fix: q.fix },
      causes: [], one_line: q.why || '',
    }).select('id').single();
    const id = (data as { id: string } | null)?.id ?? null;
    if (id) saveNoteId(i, id);
    return id;
  }

  // 작성 화면 열기: 담긴 노트를 찾아서(없으면 새로 담고) 일반 오답노트와 같은 작성 화면을 띄워요
  async function openWrite(i: number) {
    const q = qs[i]; const ans = picks[i];
    if (!q || !ans || !uid || opening !== null) return;
    setOpening(i);
    let id: string | null = noteIds[i] ?? null;
    if (!id && pending.current[i]) id = await pending.current[i];
    if (!id) {
      const { data } = await supabase.from('notes').select('id').eq('user_id', uid).eq('source', QUIZ_SOURCE).eq('source_page', today)
        .eq('problem_text', quizProblem(q.sentence)).order('created_at', { ascending: false }).limit(1).maybeSingle();
      id = (data as { id: string } | null)?.id ?? null;
      if (id) saveNoteId(i, id);
    }
    if (!id) id = await insertStub(i, q, ans).catch(() => null);
    setOpening(null);
    if (id) setWriteFor({ i, noteId: id });
  }

  const goNext = async () => {
    if (idx + 1 < qs.length) { setIdx(idx + 1); return; }
    if (keys && !readJSON(keys.done)) {
      const { data: tot } = await supabase.rpc('award_review_points', { p_delta: 1, p_source: 'grammar_quiz' });
      emitGrape(tot, '오늘의 문법 퀴즈를 끝내서');
      writeJSON(keys.done, { correct: correctN, total: qs.length });
    }
    setFinished(true);
  };

  const close = () => onClose(changed);

  // 오답노트 작성 화면 (일반 오답노트와 같은 WriteTab · 퀴즈가 담아 둔 노트에 채워 넣어요)
  const wq = writeFor ? qs[writeFor.i] : null;
  const writeInitial: WriteInitial | undefined = writeFor && wq ? {
    subject: 'english', area: '문법', sourceType: '기타', sourcePage: `${writeFor.i + 1}번`, problem: quizProblem(wq.sentence),
    quiz: {
      noteId: writeFor.noteId, label: `오늘의 문법 퀴즈 ${writeFor.i + 1}번`, source: QUIZ_SOURCE, sentence: wq.sentence,
      choices: ['O', 'X'], myPick: picks[writeFor.i] || '', answer: wq.answer, qtype: '어법',
      extraFields: { type: 'grammar_quiz', fix: wq.fix, why: wq.why, topic: wq.topic },
    },
  } : undefined;
  const writer = writeFor && writeInitial && uid ? createPortal(
    <div className="fixed inset-0 z-[70] bg-primary-50 overflow-y-auto" role="dialog" aria-modal="true" aria-label="오답노트 쓰기"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="w-full max-w-[480px] mx-auto px-4 pt-3 pb-10">
        <div className="flex justify-end">
          <button onClick={() => setWriteFor(null)} aria-label="작성 닫기" className="w-9 h-9 -mr-1 flex items-center justify-center rounded-full text-neutral-500 hover:bg-primary-100"><X size={20} strokeWidth={2.4} /></button>
        </div>
        <WriteTab key={writeFor.noteId} userId={uid} notes={[]} initial={writeInitial}
          onSaved={() => { markWritten(writeFor.i); setChanged(true); }}
          onFinished={() => { markWritten(writeFor.i); setWriteFor(null); }} />
      </div>
    </div>, portalTarget()) : null;

  const shell = (children: ReactNode) => (<>
    {createPortal(
    <div className="fixed inset-0 z-[60] bg-primary-50 flex flex-col" role="dialog" aria-modal="true" aria-label="오늘의 문법 퀴즈"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="w-full max-w-[480px] mx-auto flex-1 flex flex-col min-h-0">{children}</div>
    </div>, portalTarget())}
    {writer}
  </>);

  const TopBar = ({ step }: { step: number }) => (
    <div className="flex items-center gap-3.5 px-6 pt-4 pb-2">
      <button onClick={close} aria-label="닫기" className="w-9 h-9 -ml-2 flex items-center justify-center rounded-full text-neutral-500 hover:bg-primary-100"><X size={20} strokeWidth={2.4} /></button>
      <div className="flex-1 flex gap-1.5" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i < step - 1 ? 'bg-primary-600' : i === step - 1 ? 'bg-primary-400' : 'bg-primary-200'}`} />
        ))}
      </div>
      <span className="text-caption text-neutral-500 tabular-nums">{step}/5</span>
    </div>
  );

  if (loading) return shell(<>
    <TopBar step={1} />
    <div className="flex-1 flex flex-col items-center justify-center gap-2 text-neutral-600">
      <Loader2 className="animate-spin text-primary-400" size={26} />
      <p className="text-body font-medium">오늘의 문제를 만들고 있어요</p>
    </div>
  </>);

  if (err || !cur) return shell(<>
    <TopBar step={1} />
    <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 text-center">
      <p className="text-section font-bold text-neutral-800">{err || '오늘의 문제가 아직 없어요'}</p>
      <button onClick={() => load(true)} className="inline-flex items-center gap-1.5 px-5 min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold"><RotateCcw size={16} /> 다시 시도</button>
    </div>
  </>);

  // ---------- 결과 ----------
  if (finished) return shell(<>
    <div className="px-5 pt-4 pb-1"><button onClick={close} aria-label="닫기" className="w-9 h-9 -ml-2 flex items-center justify-center rounded-full text-neutral-500 hover:bg-primary-100"><X size={20} strokeWidth={2.4} /></button></div>
    <div className="flex-1 overflow-y-auto px-6 pb-6">
      <div className="text-center pt-2 pb-5">
        <p className="text-body text-neutral-600">오늘의 문법 퀴즈 미션 성공!</p>
        <p className="mt-1 leading-none"><span className="text-hero font-bold text-neutral-900 tabular-nums">{correctN}</span><span className="text-screen text-neutral-500"> / {qs.length}</span></p>
        <span className="inline-block mt-3 px-2 py-1 rounded-lg bg-primary-100 text-micro font-bold text-primary-600">포도알 +1</span>
      </div>
      <div className="rounded-card bg-paper px-4">
        {qs.map((q, i) => {
          const wrong = picks[i] && picks[i] !== q.answer;
          return (
            <div key={i} className={`flex items-center gap-3 py-3.5 ${i < qs.length - 1 ? 'border-b border-line' : ''}`}>
              <span className={`w-[26px] h-[26px] shrink-0 rounded-full flex items-center justify-center ${wrong ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                {wrong ? <X size={13} strokeWidth={3.2} /> : <Check size={13} strokeWidth={3.2} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-section font-bold text-neutral-900 leading-snug" style={{ fontFamily: EXAM_FONT }}>{q.sentence}</span>
                <span className="block text-micro text-neutral-600 mt-0.5">{q.topic} · 정답 {q.answer}</span>
              </span>
              {wrong && (written.includes(i)
                ? <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-100 text-micro font-bold text-primary-600"><Check size={12} strokeWidth={3} /> 작성함</span>
                : <button onClick={() => openWrite(i)} disabled={opening !== null} className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-600 text-micro font-bold text-white disabled:opacity-60">
                    {opening === i ? <Loader2 size={12} className="animate-spin" /> : null}오답노트 쓰기
                  </button>)}
            </div>
          );
        })}
      </div>
      {wrongIdx.length > 0 && (() => {
        const left = wrongIdx.filter((i) => !written.includes(i));
        return left.length > 0 ? (
          <button onClick={() => openWrite(left[0])} disabled={opening !== null} className="mt-3.5 w-full flex items-center gap-2.5 rounded-card bg-paper px-4 py-3.5 text-left">
            <PenLine size={20} className="text-primary-600 shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block text-body font-bold text-primary-800">틀린 문제 오답노트 쓰기 · {left.length}개 남음</span>
              <span className="block text-micro text-neutral-600 mt-0.5">일반 오답노트처럼 풀 때 한 생각을 적고 사고 교정을 받아요</span>
            </span>
            {opening !== null ? <Loader2 size={18} className="animate-spin text-primary-700 shrink-0" /> : <ChevronRight size={20} className="text-neutral-500 shrink-0" />}
          </button>
        ) : onGoNote ? (
          <button onClick={onGoNote} className="mt-3.5 w-full flex items-center gap-2.5 rounded-card bg-paper px-4 py-3.5 text-left">
            <span className="flex-1 min-w-0 text-body font-bold text-primary-800">틀린 {wrongIdx.length}문제 오답노트를 다 썼어요 · 오답노트에서 보기</span>
            <ChevronRight size={20} className="text-neutral-500 shrink-0" />
          </button>
        ) : null;
      })()}
      <p className="text-center text-caption text-neutral-500 mt-4">내일 새 5문제가 열려요</p>
    </div>
    <div className="px-5 pb-8 pt-3 bg-paper/95 border-t border-primary-200"><button onClick={close} className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">돌아가기</button></div>
  </>);

  // ---------- 문제 / 채점 ----------
  const right = picked && picked === cur.answer;
  const btn = (L: Pick) => {
    const isO = L === 'O';
    let cls = 'bg-paper text-neutral-900'; let sub = isO ? '맞아요' : '틀려요';
    if (picked) {
      if (L === cur.answer) { cls = 'bg-success-soft text-success'; sub = picked === L ? '내 답 · 정답' : '정답'; }
      else if (picked === L) { cls = 'bg-danger-soft text-danger'; sub = '내 답'; }
      else cls = 'bg-paper text-neutral-900 opacity-40';
    }
    return (
      <button key={L} onClick={() => pick(L)} disabled={!!picked} aria-label={isO ? 'O, 어법상 맞아요' : 'X, 어법상 틀려요'}
        className={`flex-1 rounded-card py-6 flex flex-col items-center gap-0.5 transition-transform active:scale-[0.98] ${cls}`}>
        <span className="text-hero font-bold leading-none">{L}</span>
        <span className="text-caption font-bold">{sub}</span>
      </button>
    );
  };

  return shell(<>
    <TopBar step={idx + 1} />
    <div className="flex-1 overflow-y-auto px-6 pt-9">
      <div className="flex gap-1.5">
        <span className="px-2 py-1 rounded-lg bg-primary-100 text-micro font-bold text-primary-600">{cur.topic}</span>
        <span className="py-1 text-micro text-neutral-500">편입 빈출</span>
      </div>
      <p className="text-body font-bold text-neutral-600 mt-4">이 문장, 어법상 맞을까요?</p>
      <p className="text-screen font-bold text-neutral-900 leading-[1.4] mt-3 break-words" style={{ fontFamily: EXAM_FONT }}>{cur.sentence}</p>
    </div>
    <div className="px-6 pb-2 pt-3 flex gap-3">{btn('O')}{btn('X')}</div>
    {picked ? (
      <div className={`bg-paper rounded-t-card px-5 pt-5 pb-8 mt-2`} aria-live="polite">
        <p className={`flex items-center gap-2 text-section font-bold ${right ? 'text-success' : 'text-danger'}`}>
          {right ? <CheckCircle2 size={26} strokeWidth={2.2} /> : <XCircle size={26} strokeWidth={2.2} />}
          {right ? '맞았어요!' : `아쉬워요, 정답은 ${cur.answer}예요`}
        </p>
        {!right && cur.fix && (
          <p className="mt-2.5 rounded-control bg-neutral-100 px-3 py-2.5 text-body"><span className="text-micro font-bold text-neutral-600 mr-2">고치면</span><span className="font-bold text-neutral-800">{cur.fix}</span></p>
        )}
        {cur.why && <p className="mt-2.5 text-body text-neutral-800 leading-relaxed">{cur.why}</p>}
        {!right && (
          <div className="mt-2.5 flex items-center gap-2 rounded-control bg-primary-100 px-3 py-2.5">
            <PenLine size={16} className="text-primary-600 shrink-0" />
            <span className="flex-1 text-micro font-medium text-primary-800">{written.includes(idx) ? '오답노트를 썼어요 · 3일 뒤 복습에 나와요' : '오답노트에 담았어요'}</span>
            {!written.includes(idx) && (
              <button onClick={() => openWrite(idx)} disabled={opening !== null} className="shrink-0 inline-flex items-center gap-1 text-micro font-bold text-primary-600 disabled:opacity-60">
                {opening === idx && <Loader2 size={12} className="animate-spin" />}사고과정 쓰기 <ChevronRight size={14} />
              </button>
            )}
          </div>
        )}
        <button onClick={goNext} className="mt-3.5 w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">
          {idx + 1 < qs.length ? '다음 문제' : '결과 보기'}
        </button>
      </div>
    ) : (
      <p className="text-center text-micro text-neutral-500 pb-4 pt-1">문장이 맞으면 O, 틀리면 X를 눌러요</p>
    )}
  </>);
}
