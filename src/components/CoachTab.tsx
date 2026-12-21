import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { uploadNoteImage } from '@/lib/storage';
import { useSignedUrl } from '@/lib/useSignedUrl';
import { enhancePhoto } from '@/lib/imageProcess';
import type { Note, Subject } from '@/types';
import { MathText } from '@/components/MathText';
import { AreaBadge } from '@/components/AreaBadge';
import { EmptyState } from '@/components/EmptyState';
import { ZoomableImage } from '@/components/ImageViewer';
import { CameraCapture } from '@/components/CameraCapture';
import { DrawCanvas } from '@/components/DrawCanvas';
import { GuidedReading } from '@/components/GuidedReading';
import { Send, Loader2, MessageCircle, RotateCcw, Camera, PenLine, Sigma, ChevronLeft } from 'lucide-react';

// 수식기호 팔레트: 버튼 → LaTeX 조각 삽입. cursor는 {} 안으로 보낸다(offset만큼 뒤로).
const MATH_SYMBOLS: { label: string; insert: string; back?: number }[] = [
  { label: 'x²', insert: '^{}', back: 1 },
  { label: 'x₁', insert: '_{}', back: 1 },
  { label: '√', insert: '\\sqrt{}', back: 1 },
  { label: 'ⁿ√', insert: '\\sqrt[]{}', back: 3 },
  { label: 'a/b', insert: '\\frac{}{}', back: 3 },
  { label: '∫', insert: '\\int_{}^{} ', back: 5 },
  { label: '∑', insert: '\\sum_{}^{} ', back: 5 },
  { label: 'lim', insert: '\\lim_{x \\to }', back: 1 },
  { label: 'π', insert: '\\pi ' },
  { label: 'θ', insert: '\\theta ' },
  { label: '∞', insert: '\\infty ' },
  { label: '≤', insert: '\\leq ' },
  { label: '≥', insert: '\\geq ' },
  { label: '≠', insert: '\\neq ' },
  { label: '±', insert: '\\pm ' },
  { label: '×', insert: '\\times ' },
  { label: '÷', insert: '\\div ' },
  { label: '·', insert: '\\cdot ' },
  { label: '→', insert: '\\to ' },
  { label: '( )', insert: '()', back: 1 },
];

// 문제복습 = 코치와 대화하며 푸는 형태 (영어·수학 공용).
// - 대화는 coach_sessions에 저장됨. 다시 열면 재생성하지 않고 이어봄.
// - 코치는 좁고 구체적인 질문을 하고, 가능하면 객관식 선택지를 준다 → 학생은 탭해서 답(서술형 부담 X).
// - 복습 횟수는 문제 옆에 동그라미로 자동 표시.

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const DOW_KEY = 'odap_review_days';

interface Msg { role: 'coach' | 'student'; text: string; image_url?: string }

function imgsOf(n: Note): string[] {
  const arr = [...(n.image_urls || []), ...(n.image_url ? [n.image_url] : [])].filter(Boolean) as string[];
  return [...new Set(arr)];
}

// 대화에 올린 내 풀이 사진. note-images 가 private 버킷이라 그릴 때 서명 URL을 받아야 한다.
function StudentPhoto({ path }: { path: string }) {
  const url = useSignedUrl(path);
  if (!url) return <div className="rounded-lg h-24 mb-1 bg-paper/25 animate-pulse" />;
  return <img src={url} alt="내 풀이" className="rounded-lg max-h-48 mb-1 bg-paper" />;
}

// 코치 메시지에서 마지막 줄 `[선택] ① .. ② .. ③ ..` 을 뽑아 본문/선택지로 분리
function parseCoach(text: string): { body: string; options: string[] } {
  const idx = text.lastIndexOf('[선택]');
  if (idx === -1) return { body: text.trim(), options: [] };
  const body = text.slice(0, idx).trim();
  const raw = text.slice(idx + 3);
  const options = raw.split(/[①②③④⑤⑥⑦⑧⑨]/).map(s => s.trim()).filter(Boolean);
  return { body: body || text.trim(), options };
}

export function CoachTab({ notes, subject, initialNote, onConsumeInitial }: {
  notes: Note[]; subject: Subject; initialNote?: Note | null; onConsumeInitial?: () => void;
}) {
  const { profile } = useAuth();
  const isMath = subject === 'math';
  const fn = isMath ? 'math-solve-coach' : 'reading-coach';
  const accent = isMath ? 'violet' : 'green';
  const subjectNotes = notes.filter(n => (n.subject === 'math' ? 'math' : 'english') === subject);

  // 매주 복습 요일 (전체 공통, 이 기기 저장)
  const [days, setDays] = useState<Set<number>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(DOW_KEY) || '[]')); } catch { return new Set(); }
  });
  function toggleDay(d: number) {
    setDays(prev => {
      const n = new Set(prev);
      n.has(d) ? n.delete(d) : n.add(d);
      localStorage.setItem(DOW_KEY, JSON.stringify([...n]));
      return n;
    });
  }

  // 문제별 코치 세션 정보 (복습 횟수 = 동그라미, 마지막 복습시각 = 3일 due 계산)
  const [sessionMap, setSessionMap] = useState<Record<string, { reviews: number; updated_at: string }>>({});
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('coach_sessions').select('source_id, reviews, updated_at').eq('user_id', profile.id)
      .then(({ data }) => {
        const m: Record<string, { reviews: number; updated_at: string }> = {};
        for (const r of (data || []) as { source_id: string; reviews: number; updated_at: string }[]) m[r.source_id] = { reviews: r.reviews, updated_at: r.updated_at };
        setSessionMap(m);
      });
  }, [profile?.id]);
  // 오늘 복습할 문제: 만든 지(또는 마지막 복습 후) 3일 지난 것, 오래된 것부터 순서대로
  const DAY = 24 * 60 * 60 * 1000;
  const dueList = subjectNotes
    .filter(n => {
      if (n.corrected_at) return false; // 핵심복습 완료된 건 제외(→모아보기)
      const s = sessionMap[n.id];
      const base = s?.updated_at ? new Date(s.updated_at).getTime() : new Date(n.created_at).getTime();
      return Date.now() - base >= 3 * DAY;
    })
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  // 다시풀기 큐: 핵심복습에서 틀려 넘어온(또는 수동) 문제. due_at 지나면 '복습 필요'.
  const [redoRows, setRedoRows] = useState<{ note_id: string; due_at: string; reason: string }[]>([]);
  useEffect(() => {
    if (!profile?.id) { setRedoRows([]); return; }
    supabase.from('redo_queue').select('note_id, due_at, reason').eq('user_id', profile.id).eq('subject', subject).eq('resolved', false)
      .then(({ data }) => setRedoRows((data || []) as { note_id: string; due_at: string; reason: string }[]));
  }, [profile?.id, subject]);
  async function resolveRedo(noteId: string) {
    if (!profile?.id) return;
    await supabase.from('redo_queue').update({ resolved: true }).eq('user_id', profile.id).eq('note_id', noteId);
    setRedoRows(rows => rows.filter(r => r.note_id !== noteId));
  }
  // core_fail(재교육 필요)만 여기서 다룸 — retention_check(장기기억 확인)는 핵심복습 탭에서 처리
  const redoList = redoRows
    .filter(r => r.reason === 'core_fail')
    .map(r => { const n = subjectNotes.find(nn => nn.id === r.note_id); return n ? { note: n, due_at: r.due_at } : null; })
    .filter((x): x is { note: Note; due_at: string } => !!x);
  // 아래 '골라서 다시풀기' 목록: 완료(corrected)·이미 다시풀기 큐에 있는 건 제외 → 해야 할 것만
  const browseList = subjectNotes.filter(n => !n.corrected_at && !redoRows.some(r => r.note_id === n.id));

  // 순서대로 복습 큐
  const [queue, setQueue] = useState<Note[]>([]);
  const [qIdx, setQIdx] = useState(0);

  const [sel, setSel] = useState<Note | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [reviews, setReviews] = useState(0);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [booting, setBooting] = useState(false);
  const [err, setErr] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, loading]);

  async function saveSession(note: Note, messages: Msg[], rev: number) {
    if (!profile?.id) return;
    await supabase.from('coach_sessions').upsert({
      user_id: profile.id, source_type: 'note', source_id: note.id, subject,
      messages, reviews: rev, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,source_type,source_id' });
    setSessionMap(prev => ({ ...prev, [note.id]: { reviews: rev, updated_at: new Date().toISOString() } }));
  }

  async function callCoach(note: Note, history: Msg[]): Promise<string | null> {
    setErr('');
    const { data, error } = await supabase.functions.invoke(fn, {
      body: { source_type: 'note', source_id: note.id, history },
    });
    if (error || !data?.text) {
      let msg = '코치 답변을 받지 못했어요. 잠시 후 다시 시도해 주세요.';
      try {
        const ctx = (error as { context?: Response })?.context;
        if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error; }
      } catch { /* keep generic */ }
      setErr(msg);
      return null;
    }
    return data.text as string;
  }

  // 영어(독해)는 GuidedReading이 자체적으로 계획을 로드/생성 → 여기선 선택만.
  // 문제 열기: 저장된 대화 있으면 그대로 로드(재생성 X), 없으면 새 복습 시작
  async function open(note: Note) {
    if (!isMath) { setSel(note); setErr(''); return; }
    setSel(note); setMsgs([]); setInput(''); setErr(''); setReviews(0); setBooting(true);
    const { data } = await supabase.from('coach_sessions')
      .select('messages, reviews').eq('source_type', 'note').eq('source_id', note.id).maybeSingle();
    const saved = (data?.messages as Msg[] | undefined) || [];
    if (saved.length > 0) {
      setMsgs(saved); setReviews(data?.reviews || 1); setBooting(false);
      return;
    }
    // 첫 복습
    const first = await callCoach(note, []);
    setBooting(false);
    if (first) {
      const m: Msg[] = [{ role: 'coach', text: first }];
      setMsgs(m); setReviews(1);
      saveSession(note, m, 1);
    }
  }

  // 핵심복습에서 '다시풀기로 가기'로 넘어온 문제를 자동으로 연다.
  useEffect(() => {
    if (initialNote) { setQueue([]); open(initialNote); onConsumeInitial?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNote?.id]);

  async function sendAnswer(payload: { text?: string; image_url?: string }) {
    const t = (payload.text || '').trim();
    if ((!t && !payload.image_url) || loading || !sel) return;
    const msg: Msg = { role: 'student', text: t || (payload.image_url ? '(내 풀이 사진)' : ''), image_url: payload.image_url };
    const next = [...msgs, msg];
    setMsgs(next); setInput(''); setLoading(true);
    const reply = await callCoach(sel, next);
    setLoading(false);
    if (reply) {
      const m: Msg[] = [...next, { role: 'coach', text: reply }];
      setMsgs(m);
      saveSession(sel, m, reviews);
    } else {
      saveSession(sel, next, reviews);
    }
  }

  // 촬영/손글씨 이미지를 업로드해 학생 답변으로 전송
  const [showCam, setShowCam] = useState(false);
  const [showDraw, setShowDraw] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [uploading, setUploading] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  async function sendImage(file: File, enhance: boolean) {
    if (!profile?.id || !sel) return;
    setShowCam(false); setShowDraw(false); setUploading(true); setErr('');
    try {
      const f = enhance ? await enhancePhoto(file).catch(() => file) : file;
      const { path, error } = await uploadNoteImage(f, profile.id);
      if (error || !path) { setErr('사진을 올리지 못했어요. 다시 시도해 주세요.'); return; }
      await sendAnswer({ image_url: path });
    } finally {
      setUploading(false);
    }
  }

  // 수식기호 팔레트: 커서 위치에 LaTeX 삽입
  function insertSymbol(sym: { insert: string; back?: number }) {
    const ta = taRef.current;
    const start = ta ? ta.selectionStart : input.length;
    const end = ta ? ta.selectionEnd : input.length;
    const next = input.slice(0, start) + sym.insert + input.slice(end);
    setInput(next);
    const caret = start + sym.insert.length - (sym.back || 0);
    requestAnimationFrame(() => { if (ta) { ta.focus(); ta.setSelectionRange(caret, caret); } });
  }

  // 다시 복습(새 회차) — 복습 횟수 +1, 대화 초기화
  async function restart() {
    if (!sel || loading || booting) return;
    const rev = reviews + 1;
    setMsgs([]); setReviews(rev); setBooting(true); setErr('');
    const first = await callCoach(sel, []);
    setBooting(false);
    if (first) {
      const m: Msg[] = [{ role: 'coach', text: first }];
      setMsgs(m);
      saveSession(sel, m, rev);
    }
  }

  const dotCls = accent === 'violet' ? 'bg-primary-600' : 'bg-primary-600';
  function Dots({ n }: { n: number }) {
    if (!n) return null;
    return (
      <span className="inline-flex items-center gap-0.5" title={`복습 ${n}회`}>
        {Array.from({ length: Math.min(n, 5) }).map((_, i) => <span key={i} className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />)}
        {n > 5 && <span className="text-micro text-neutral-500 ml-0.5">+{n - 5}</span>}
      </span>
    );
  }

  // ── 문제 선택 화면 ──
  if (!sel) {
    return (
      <div>
        <div className={`rounded-2xl border ${accent === 'violet' ? 'border-line' : 'border-line'} bg-paper p-3.5 mb-3`}>
          <p className="text-caption font-extrabold text-neutral-600 mb-2">🗓️ 매주 복습할 요일</p>
          <div className="flex gap-1.5">
            {DOW.map((d, i) => (
              <button
                key={i}
                onClick={() => toggleDay(i)}
                className={`w-9 h-9 rounded-full text-caption font-bold border transition-colors ${
                  days.has(i)
                    ? (accent === 'violet' ? 'bg-primary-600 text-white border-primary-600' : 'bg-primary-600 text-white border-primary-600')
                    : 'bg-paper text-neutral-500 border-line'
                }`}
              >{d}</button>
            ))}
          </div>
          <p className="text-micro text-neutral-500 mt-2">고른 요일 + 틀린 지 3일 뒤에 복습 대상이 돼요.</p>
        </div>

        {/* 핵심복습에서 넘어온(또는 수동) 다시 풀 문제 */}
        {redoList.length > 0 && (
          <div className="mb-3">
            <p className="text-caption font-extrabold text-neutral-600 mb-1.5">🔁 다시 풀 문제 <span className="text-micro font-semibold text-neutral-500">· 핵심복습에서 넘어온 것</span></p>
            <div className="space-y-2">
              {redoList.map(({ note: n, due_at }) => {
                const due = Date.now() >= new Date(due_at).getTime();
                return (
                  <div key={n.id} className={`rounded-xl border p-3 ${accent === 'violet' ? 'border-primary-200 bg-neutral-50' : 'border-primary-200 bg-primary-100'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <AreaBadge area={n.area} subject={n.subject} />
                      {n.topic && <span className="text-micro font-semibold text-primary-600">{n.topic}</span>}
                      <span className={`text-micro font-bold px-1.5 py-0.5 rounded ${due ? 'bg-warning-soft text-warning' : 'bg-primary-100 text-neutral-500'}`}>{due ? '복습 필요' : '3일 뒤 알림'}</span>
                      <button
                        onClick={() => { setQueue([]); open(n); }}
                        className={`ml-auto inline-flex items-center gap-1 text-micro font-bold px-2.5 py-1 rounded-lg text-white ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
                      ><MessageCircle size={12} /> 코치와 풀기</button>
                    </div>
                    {n.problem_text
                      ? <div className="max-h-[2.9em] overflow-hidden">{isMath ? <MathText text={n.problem_text} className="text-caption text-neutral-600" /> : <p className="text-caption text-neutral-600 break-words">{n.problem_text.replace(/\s+/g, ' ')}</p>}</div>
                      : <p className="text-micro text-neutral-500">📷 사진 문제</p>}
                    <button onClick={() => resolveRedo(n.id)} className="mt-1.5 text-micro text-neutral-500 hover:text-neutral-600">✓ 복습 완료로 빼기</button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {dueList.length > 0 && (
          <button
            onClick={() => { setQueue(dueList); setQIdx(0); open(dueList[0]); }}
            className={`w-full mb-3 flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-caption font-bold transition-colors ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
          >
            오늘 복습 시작 <span className="opacity-90">{dueList.length}개 · 순서대로 ▶</span>
          </button>
        )}

        <p className="text-micro text-neutral-500 mb-2">코치와 다시 풀 문제를 골라봐. 질문에 탭/짧은 답으로 대답하면서 한 스텝씩 풀어가.</p>
        {browseList.length === 0 ? (
          <EmptyState emoji="🗣️" title="다시 풀 오답이 없어요" desc="핵심복습에서 틀린 문제나 복습할 오답이 여기로 와요. 지금은 해야 할 게 없어요!" />
        ) : (
          <div className="space-y-2">
            {browseList.map(n => (
              <button
                key={n.id}
                onClick={() => { setQueue([]); open(n); }}
                className={`w-full text-left rounded-xl border bg-paper p-3 transition-colors ${accent === 'violet' ? 'border-line hover:border-primary-200' : 'border-line hover:border-primary-500'}`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <AreaBadge area={n.area} subject={n.subject} />
                  {n.topic && <span className="text-micro font-semibold text-primary-600">{n.topic}</span>}
                  <Dots n={sessionMap[n.id]?.reviews || 0} />
                  <span className={`ml-auto inline-flex items-center gap-1 text-micro font-bold ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>
                    <MessageCircle size={12} /> {sessionMap[n.id]?.reviews ? '이어서' : '코치와 풀기'}
                  </span>
                </div>
                {n.problem_text
                  ? <div className="max-h-[2.9em] overflow-hidden">{isMath ? <MathText text={n.problem_text} className="text-caption text-neutral-600" /> : <p className="text-caption text-neutral-600 break-words">{n.problem_text.replace(/\s+/g, ' ')}</p>}</div>
                  : <p className="text-micro text-neutral-500">📷 사진 문제 — 문제를 읽어서 코칭해줄게요</p>}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── 영어 독해: 구조화된 훈련 화면 (시험지 + 박스·밑줄 + 하단 코치멘트) ──
  if (!isMath) {
    const queueBar = queue.length > 0 ? (
      <div className="flex items-center justify-between gap-2 mb-2 px-3 py-2 rounded-xl bg-primary-100">
        <span className="text-micro font-bold text-neutral-600">오늘 복습 {qIdx + 1} / {queue.length}</span>
        {qIdx + 1 < queue.length ? (
          <button onClick={() => { const ni = qIdx + 1; setQIdx(ni); open(queue[ni]); }} className="inline-flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-lg text-white bg-primary-600 hover:bg-primary-600">다음 문제 ▶</button>
        ) : (
          <button onClick={() => { setSel(null); setQueue([]); }} className="inline-flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-lg border border-primary-200 bg-paper text-primary-800 hover:bg-primary-100">복습 끝 🎉</button>
        )}
      </div>
    ) : null;
    return (
      <GuidedReading
        note={sel}
        onBack={() => { setSel(null); setQueue([]); }}
        onSession={(id, rev) => setSessionMap(prev => ({ ...prev, [id]: { reviews: rev, updated_at: new Date().toISOString() } }))}
        queueBar={queueBar}
      />
    );
  }

  // ── 대화 화면 (수학) ──
  const images = imgsOf(sel);
  const lastCoach = [...msgs].reverse().find(m => m.role === 'coach');
  const options = !loading && !booting && lastCoach ? parseCoach(lastCoach.text).options : [];

  return (
    <div>
      <div className="flex items-center gap-2 mb-2.5">
        <button onClick={() => setSel(null)} className={`inline-flex items-center gap-1 text-caption font-bold text-neutral-600 ${accent === 'violet' ? 'hover:text-primary-600' : 'hover:text-primary-800'}`}>
          <ChevronLeft size={16} /> 문제 목록
        </button>
        <AreaBadge area={sel.area} subject={sel.subject} />
        {sel.topic && <span className="text-micro font-semibold text-primary-600">{sel.topic}</span>}
        <Dots n={reviews} />
        <button onClick={restart} disabled={loading || booting} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-neutral-500 hover:text-neutral-600 disabled:opacity-50">
          <RotateCcw size={12} /> 새 회차
        </button>
      </div>

      {/* 순서대로 복습 진행 */}
      {queue.length > 0 && (
        <div className={`flex items-center justify-between gap-2 mb-2 px-3 py-2 rounded-xl ${accent === 'violet' ? 'bg-neutral-100' : 'bg-primary-100'}`}>
          <span className="text-micro font-bold text-neutral-600">오늘 복습 {qIdx + 1} / {queue.length}</span>
          {qIdx + 1 < queue.length ? (
            <button
              onClick={() => { const ni = qIdx + 1; setQIdx(ni); open(queue[ni]); }}
              className={`inline-flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-lg text-white ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
            >다음 문제 ▶</button>
          ) : (
            <button
              onClick={() => { setSel(null); setQueue([]); }}
              className="inline-flex items-center gap-1 text-caption font-bold px-3 py-1.5 rounded-lg border border-primary-200 bg-paper text-primary-800 hover:bg-primary-100"
            >복습 끝 🎉</button>
          )}
        </div>
      )}

      {/* 문제 원문 — 문제집처럼 지문·선지를 크게 보며 함께 풀어내려간다 */}
      <div className={`rounded-xl border p-3.5 mb-3 ${accent === 'violet' ? 'border-primary-200 bg-neutral-50' : 'border-primary-200 bg-primary-100'}`}>
        <p className="text-micro font-extrabold text-neutral-600 mb-1.5">📖 지금 푸는 문제</p>
        {sel.problem_text && (isMath
          ? <MathText text={sel.problem_text} className="text-body text-neutral-800" />
          : <p className="text-body text-neutral-800 whitespace-pre-wrap leading-relaxed">{sel.problem_text}</p>)}
        {images.length > 0 && (
          <div className="mt-2 space-y-2">
            {images.map((src, i) => (
              <ZoomableImage key={i} src={src} className="w-full max-h-[75vh] object-contain rounded-lg border border-line bg-paper" />
            ))}
          </div>
        )}
      </div>

      {/* 대화 */}
      <div ref={scrollRef} className={`rounded-2xl border p-3 space-y-2.5 max-h-[46vh] overflow-y-auto ${accent === 'violet' ? 'border-line' : 'border-line'} bg-paper`}>
        {msgs.map((m, i) => {
          const body = m.role === 'coach' ? parseCoach(m.text).body : m.text;
          return (
            <div key={i} className={`flex ${m.role === 'student' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-body leading-relaxed ${m.role === 'coach' ? '' : ''} ${
                m.role === 'student'
                  ? (accent === 'violet' ? 'bg-primary-600 text-white' : 'bg-primary-600 text-white')
                  : (accent === 'violet' ? 'bg-neutral-100 text-neutral-800' : 'bg-neutral-50 text-neutral-800')
              }`}>
                {m.role === 'coach'
                  ? (<><span className={`block text-micro font-bold mb-0.5 ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>🧑‍🏫 코치</span>{isMath ? <MathText text={body} className="text-body" /> : <span className="whitespace-pre-wrap">{body}</span>}</>)
                  : (<>
                      {m.image_url && <StudentPhoto path={m.image_url} />}
                      {(!m.image_url || (m.text && m.text !== '(내 풀이 사진)')) && <span className="whitespace-pre-wrap">{body}</span>}
                    </>)}
              </div>
            </div>
          );
        })}
        {(loading || booting || uploading) && (
          <div className="flex justify-start">
            <div className={`rounded-2xl px-3.5 py-2 text-caption inline-flex items-center gap-1.5 ${accent === 'violet' ? 'bg-neutral-100' : 'bg-neutral-50'} text-neutral-500`}>
              <Loader2 size={13} className="animate-spin" /> {uploading ? '사진 올리는 중…' : '코치가 생각 중…'}
            </div>
          </div>
        )}
        {err && <p className="text-micro text-danger text-center">{err}</p>}
      </div>

      {/* 객관식 선택지 */}
      {options.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {options.map((o, i) => (
            <button
              key={i}
              onClick={() => sendAnswer({ text: o })}
              disabled={loading || uploading}
              className={`text-caption font-semibold rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-50 ${
                accent === 'violet' ? 'border-primary-200 bg-primary-50 text-primary-600 hover:bg-primary-100' : 'border-primary-200 bg-primary-100 text-primary-800 hover:bg-primary-100'
              }`}
            >{isMath ? <MathText text={`${'①②③④⑤⑥⑦⑧⑨'[i] || '•'} ${o}`} /> : `${'①②③④⑤⑥⑦⑧⑨'[i] || '•'} ${o}`}</button>
          ))}
        </div>
      )}

      {/* 입력 도구: 수학이면 수식기호·촬영·손글씨 */}
      {isMath && msgs.length > 0 && (
        <div className="flex items-center gap-1.5 mt-2 flex-wrap">
          <button onClick={() => setShowPalette(v => !v)} disabled={loading || uploading} className={`inline-flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${showPalette ? 'bg-primary-100 border-primary-200 text-primary-600' : 'bg-paper border-line text-neutral-600 hover:border-primary-200'}`}>
            <Sigma size={13} /> 수식기호
          </button>
          <button onClick={() => setShowCam(true)} disabled={loading || uploading} className="inline-flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-lg border bg-paper border-line text-neutral-600 hover:border-primary-200 disabled:opacity-50">
            <Camera size={13} /> 촬영
          </button>
          <button onClick={() => setShowDraw(true)} disabled={loading || uploading} className="inline-flex items-center gap-1 text-micro font-bold px-2.5 py-1.5 rounded-lg border bg-paper border-line text-neutral-600 hover:border-primary-200 disabled:opacity-50">
            <PenLine size={13} /> 손글씨
          </button>
        </div>
      )}
      {isMath && showPalette && (
        <div className="flex flex-wrap gap-1 mt-1.5 p-2 rounded-xl border border-line bg-neutral-50">
          {MATH_SYMBOLS.map((s, i) => (
            <button key={i} onClick={() => insertSymbol(s)} className="min-w-8 h-8 px-2 rounded-lg border border-line bg-paper text-caption text-neutral-800 hover:border-primary-200 hover:bg-primary-100">
              {s.label}
            </button>
          ))}
        </div>
      )}

      {/* 주관식 입력 */}
      <div className="flex items-end gap-1.5 mt-2">
        <textarea aria-label="코치에게 답하기"
          ref={taRef}
          rows={1}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && !e.shiftKey) { e.preventDefault(); sendAnswer({ text: input }); } }}
          placeholder={booting ? '코치를 기다리는 중…' : isMath ? '답과 풀이를 적거나, 수식 기호·촬영·손글씨로 답해 주세요' : options.length ? '위에서 고르거나 직접 답을 적어도 돼요' : '짧게 답해 보세요 (Enter로 보내기)'}
          disabled={loading || booting || uploading || msgs.length === 0}
          className={`flex-1 border border-line rounded-xl px-3 py-2 text-caption text-neutral-800 outline-none resize-y bg-paper disabled:bg-primary-100 ${accent === 'violet' ? 'focus:border-primary-200' : 'focus:border-primary-500'}`}
        />
        <button
          onClick={() => sendAnswer({ text: input })}
          disabled={loading || booting || uploading || !input.trim()}
          className={`shrink-0 flex items-center justify-center w-9 h-9 rounded-xl text-white transition-colors disabled:opacity-50 ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
          aria-label="전송"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
        </button>
      </div>

      {showCam && <CameraCapture onCapture={(file) => sendImage(file, true)} onClose={() => setShowCam(false)} />}
      {showDraw && <DrawCanvas onDone={(file) => sendImage(file, false)} onClose={() => setShowDraw(false)} />}
    </div>
  );
}
