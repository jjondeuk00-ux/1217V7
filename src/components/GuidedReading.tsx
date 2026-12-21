import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { AreaBadge } from '@/components/AreaBadge';
import { ZoomableImage } from '@/components/ImageViewer';
import { Loader2, RotateCcw, Check, X, ChevronRight, Image as ImageIcon, ChevronLeft } from 'lucide-react';

// 구조화된 독해 훈련: 시험지처럼 지문을 보여주고, 단계별로 문단에 박스·핵심에 밑줄을 쳐가며
// 하단에 코치멘트 + 구조화된 질문(대부분 객관식 탭)을 띄운다. AI는 한 번의 호출로 전체 계획(JSON)을 만든다.

interface Step { quote: string; mark: 'box' | 'underline'; comment: string; question: string; options: string[]; answer: number; explain: string }
interface Plan { passage: string; question?: string; steps: Step[]; summary?: string }

function imgsOf(n: Note): string[] {
  const arr = [...(n.image_urls || []), ...(n.image_url ? [n.image_url] : [])].filter(Boolean) as string[];
  return [...new Set(arr)];
}

export function GuidedReading({
  note, onBack, onSession, queueBar,
}: {
  note: Note; onBack: () => void;
  onSession?: (noteId: string, reviews: number) => void;
  queueBar?: ReactNode;
}) {
  const { profile } = useAuth();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [reviews, setReviews] = useState(0);
  const [idx, setIdx] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [openAns, setOpenAns] = useState('');
  const [done, setDone] = useState(false);
  const [booting, setBooting] = useState(true);
  const [err, setErr] = useState('');
  const [showImg, setShowImg] = useState(false);
  const activeRef = useRef<HTMLSpanElement>(null);
  const images = imgsOf(note);

  async function generate(rev: number, attempt = 0) {
    setBooting(true); setErr('');
    const { data, error } = await supabase.functions.invoke('reading-coach', {
      body: { source_type: 'note', source_id: note.id, mode: 'guided' },
    });
    if (error || !data?.plan) {
      // AI가 형식을 못 맞추는 간헐적 실패가 있어 한 번 자동 재시도
      if (attempt < 1) return generate(rev, attempt + 1);
      let msg = '훈련 계획을 받지 못했어요. 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); setBooting(false); return;
    }
    const p = data.plan as Plan;
    setPlan(p); setIdx(0); setChosen(null); setRevealed(false); setOpenAns(''); setDone(false); setReviews(rev); setBooting(false);
    if (profile?.id) {
      await supabase.from('coach_sessions').upsert({
        user_id: profile.id, source_type: 'note', source_id: note.id, subject: 'english',
        messages: [{ role: 'coach', text: JSON.stringify(p) }], reviews: rev, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,source_type,source_id' });
      onSession?.(note.id, rev);
    }
  }

  // 열 때: 저장된 계획 있으면 재사용, 없으면 생성
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setBooting(true); setErr('');
      const { data } = await supabase.from('coach_sessions')
        .select('messages, reviews').eq('source_type', 'note').eq('source_id', note.id).maybeSingle();
      if (cancelled) return;
      const saved = (data?.messages as { text?: string }[] | undefined)?.[0]?.text;
      if (saved) {
        try {
          const p = JSON.parse(saved) as Plan;
          if (p?.passage && Array.isArray(p.steps) && p.steps.length) {
            setPlan(p); setReviews(data?.reviews || 1); setIdx(0); setChosen(null); setRevealed(false); setDone(false); setBooting(false);
            return;
          }
        } catch { /* 형식이 옛 대화면 새로 생성 */ }
      }
      await generate(1);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const step = plan?.steps[idx];

  // 지금까지(0..idx) 친 마킹을 지문 오프셋으로 계산 (겹치면 앞선 것 우선)
  const marks = useMemo(() => {
    if (!plan) return [] as { start: number; end: number; type: 'box' | 'underline'; active: boolean }[];
    const res: { start: number; end: number; type: 'box' | 'underline'; active: boolean }[] = [];
    for (let k = 0; k <= idx && k < plan.steps.length; k++) {
      const q = plan.steps[k]?.quote;
      if (!q) continue;
      const start = plan.passage.indexOf(q);
      if (start < 0) continue;
      res.push({ start, end: start + q.length, type: plan.steps[k].mark === 'underline' ? 'underline' : 'box', active: k === idx });
    }
    res.sort((a, b) => a.start - b.start);
    const kept: typeof res = [];
    let lastEnd = -1;
    for (const m of res) { if (m.start >= lastEnd) { kept.push(m); lastEnd = m.end; } }
    return kept;
  }, [plan, idx]);

  useEffect(() => { activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [idx, plan]);

  function renderPassage() {
    if (!plan) return null;
    const P = plan.passage;
    const nodes: ReactNode[] = [];
    let cur = 0;
    marks.forEach((m, i) => {
      if (m.start > cur) nodes.push(<span key={`t${i}`}>{P.slice(cur, m.start)}</span>);
      const cls = m.type === 'box'
        ? (m.active ? 'rounded bg-yellow-100 shadow-[inset_0_0_0_2px_#a58ad6] px-0.5' : 'rounded shadow-[inset_0_0_0_1.5px_#e0d5f3] px-0.5')
        : (m.active ? 'border-b-[3px] border-danger/60 font-semibold' : 'border-b-2 border-primary-400');
      nodes.push(<span key={`m${i}`} ref={m.active ? activeRef : undefined} className={cls}>{P.slice(m.start, m.end)}</span>);
      cur = m.end;
    });
    if (cur < P.length) nodes.push(<span key="end">{P.slice(cur)}</span>);
    return nodes;
  }

  function choose(i: number) {
    if (revealed) return;
    setChosen(i); setRevealed(true);
  }
  function revealOpen() { if (!revealed) setRevealed(true); }
  function next() {
    if (!plan) return;
    if (idx + 1 < plan.steps.length) { setIdx(idx + 1); setChosen(null); setRevealed(false); setOpenAns(''); }
    else setDone(true);
  }

  const correct = step && step.answer >= 0 && chosen === step.answer;

  return (
    <div>
      <div className="flex items-center gap-2 mb-2.5">
        <button onClick={onBack} className="inline-flex items-center gap-1 text-caption font-bold text-neutral-600 hover:text-primary-800">
          <ChevronLeft size={16} /> 문제 목록
        </button>
        <AreaBadge area={note.area} subject={note.subject} />
        {note.topic && <span className="text-micro font-semibold text-primary-600">{note.topic}</span>}
        <button onClick={() => generate(reviews + 1)} disabled={booting} className="ml-auto inline-flex items-center gap-1 text-micro font-bold text-neutral-500 hover:text-neutral-600 disabled:opacity-50">
          <RotateCcw size={12} /> 새 회차
        </button>
      </div>

      {queueBar}

      {booting ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2 text-neutral-500">
          <Loader2 className="animate-spin text-primary-800" />
          <span className="text-caption">시험지 준비 중… (박스·밑줄 코칭 만드는 중)</span>
        </div>
      ) : err ? (
        <div className="text-center py-10">
          <p className="text-caption text-danger mb-3">{err}</p>
          <button onClick={() => generate(reviews || 1)} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-4 py-2">다시 시도</button>
        </div>
      ) : plan ? (
        <>
          {/* 진행 표시 */}
          <div className="flex items-center gap-1.5 mb-2">
            {plan.steps.map((_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < idx ? 'bg-primary-600' : i === idx ? 'bg-primary-600' : 'bg-neutral-100'}`} />
            ))}
          </div>

          {/* 시험지 지문 */}
          <div
            className="rounded-xl border border-line bg-neutral-50 px-4 py-4 max-h-[46vh] overflow-y-auto text-[#20242b]"
            style={{ fontFamily: "'Noto Sans KR', sans-serif", fontSize: 16, lineHeight: 1.95, letterSpacing: '0.01em' }}
          >
            {plan.question && <p className="text-caption font-sans font-bold text-neutral-600 mb-2 pb-2 border-b border-dashed border-line">Q. {plan.question}</p>}
            <div className="whitespace-pre-wrap break-words">{renderPassage()}</div>
          </div>

          {images.length > 0 && (
            <div className="mt-1.5">
              <button onClick={() => setShowImg(v => !v)} className="inline-flex items-center gap-1 text-micro font-semibold text-neutral-500 hover:text-neutral-600">
                <ImageIcon size={12} /> {showImg ? '원문 이미지 접기' : '원문 이미지 보기'}
              </button>
              {showImg && <div className="mt-1.5 space-y-2">{images.map((s, i) => <ZoomableImage key={i} src={s} className="w-full max-h-[60vh] object-contain rounded-lg border border-line bg-paper" />)}</div>}
            </div>
          )}

          {/* 하단 코치멘트 + 구조화 질문 */}
          {!done && step && (
            <div className="mt-3 rounded-2xl border border-primary-200 bg-paper p-3.5">
              <div className="flex items-start gap-2">
                <span className="text-section">🧑‍🏫</span>
                <div className="min-w-0 flex-1">
                  <p className="text-body text-neutral-800 leading-relaxed">{step.comment}</p>
                  {step.question && <p className="text-body font-bold text-neutral-800 mt-2">{step.question}</p>}

                  {/* 객관식 */}
                  {step.options?.length > 0 ? (
                    <div className="flex flex-col gap-1.5 mt-2">
                      {step.options.map((o, i) => {
                        const isAns = step.answer === i;
                        const picked = chosen === i;
                        const state = !revealed ? 'idle' : isAns ? 'right' : picked ? 'wrong' : 'idle';
                        return (
                          <button
                            key={i}
                            onClick={() => choose(i)}
                            disabled={revealed}
                            className={`text-left text-body rounded-xl border px-3 py-2 transition-colors disabled:cursor-default ${
                              state === 'right' ? 'border-primary-600 bg-primary-100 text-primary-800 font-semibold'
                                : state === 'wrong' ? 'border-danger/30 bg-danger-soft text-danger'
                                : 'border-line bg-paper text-neutral-800 hover:border-primary-500'
                            }`}
                          >
                            <span className="font-bold mr-1">{'①②③④⑤'[i] || '•'}</span>{o}
                            {revealed && isAns && <Check size={14} className="inline ml-1 text-primary-800" />}
                            {revealed && picked && !isAns && <X size={14} className="inline ml-1 text-danger" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    // 주관식(스스로 사고): 짧게 적고 확인 → 근거 공개
                    <div className="mt-2">
                      <textarea aria-label="내 생각"
                        value={openAns} onChange={e => setOpenAns(e.target.value)} rows={2}
                        placeholder="여기서는 직접 생각해서 짧게 적어 보세요" disabled={revealed}
                        className="w-full text-body border border-line rounded-xl px-3 py-2 outline-none resize-none focus:border-primary-500 disabled:bg-primary-100"
                      />
                      {!revealed && <button onClick={revealOpen} className="mt-1.5 text-micro font-bold text-white bg-primary-600 rounded-lg px-4 py-1.5">확인</button>}
                    </div>
                  )}

                  {/* 채점/해설 */}
                  {revealed && (
                    <div className="mt-2.5 rounded-xl bg-primary-100 px-3 py-2">
                      {step.options?.length > 0 && step.answer >= 0 && (
                        <p className={`text-caption font-bold mb-0.5 ${correct ? 'text-primary-800' : 'text-danger'}`}>{correct ? '정답이야 👍' : '아쉽지만 오답'}</p>
                      )}
                      {step.explain && <p className="text-caption text-neutral-600 leading-relaxed">{step.explain}</p>}
                      <button onClick={next} className="mt-2 inline-flex items-center gap-1 text-caption font-bold text-white bg-primary-600 rounded-lg px-4 py-1.5 hover:bg-primary-600">
                        {idx + 1 < plan.steps.length ? <>다음 <ChevronRight size={14} /></> : '마무리 보기 🎉'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 마무리 요약 */}
          {done && (
            <div className="mt-3 rounded-2xl border border-primary-200 bg-primary-100 p-3.5">
              <p className="text-caption font-extrabold text-primary-800 mb-1.5">✅ 오늘 핵심 사고</p>
              <p className="text-body text-neutral-800 whitespace-pre-wrap leading-relaxed">{plan.summary || '방향 신호와 글 구조를 중심으로 다시 떠올려 보세요.'}</p>
              <div className="flex gap-2 mt-3">
                <button onClick={() => { setDone(false); setIdx(0); setChosen(null); setRevealed(false); }} className="text-micro font-bold text-primary-800 border border-primary-200 rounded-lg px-3 py-1.5 hover:bg-primary-100">처음부터 다시 보기</button>
                <button onClick={onBack} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-4 py-1.5 hover:bg-primary-600">문제 목록으로</button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
