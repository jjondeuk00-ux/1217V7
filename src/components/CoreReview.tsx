import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note, Subject } from '@/types';
import { MathText } from '@/components/MathText';
import { AreaBadge } from '@/components/AreaBadge';
import { EmptyState } from '@/components/EmptyState';
import { ZoomableImage } from '@/components/ImageViewer';
import { AnswerFeedback } from '@/components/AnswerFeedback';
import { PastThoughtCard } from '@/components/PastThoughtCard';
import { TrapAnalysis } from '@/components/TrapAnalysis';
import { Loader2, Sparkles, ChevronLeft, ChevronRight, Send, Check, RotateCw, MessageCircle } from 'lucide-react';

// 핵심 복습(부분 복습): 오답노트에서 틀렸던 문제의 '핵심적으로 알았어야 했던 것'을 빠르게 정리해 보여준 뒤,
// 학생이 그 핵심을 제대로 교정했는지 확인 질문으로 점검한다.
//  - 교정 완료 → "교정 완료"
//  - 틀림 → 다시 설명 + "한번 더!" + 3일 뒤 재출현 안내 + '다시풀기'로 의무 이관(redo_queue)
function imgsOf(n: Note): string[] {
  const arr = [...(n.image_urls || []), ...(n.image_url ? [n.image_url] : [])].filter(Boolean) as string[];
  return [...new Set(arr)];
}

// 핵심 결과를 섹션(🎯핵심 / 🧭방향성 / 🏗️구조 / 🔑다음 / 🧠트리거 / ⚠️실수 …)별 블록으로 쪼갠다.
const SECTION_RE = /^\s*([\u{1F3AF}\u{1F9ED}\u{1F3D7}\u{1F511}\u{1F9E0}⚠\u{1F4DD}\u{1F4A1}✅\u{1F4CC}\u{1F50D}\u{1F9E9}\u{1F5FA}⚖])️?\s*/u;
type Block = { emoji: string; title: string; body: string };
function parseBlocks(raw: string): Block[] {
  const out: Block[] = [];
  let cur: { emoji: string; title: string; body: string[] } | null = null;
  const flush = () => { if (cur) out.push({ emoji: cur.emoji, title: cur.title, body: cur.body.join('\n').trim() }); };
  for (const line of (raw || '').split('\n')) {
    const m = line.match(SECTION_RE);
    if (m) {
      flush();
      const rest = line.replace(SECTION_RE, '').trim();
      const ci = rest.search(/[:：]/);
      const title = ci >= 0 ? rest.slice(0, ci).trim() : rest;
      const inline = ci >= 0 ? rest.slice(ci + 1).trim() : '';
      cur = { emoji: m[1], title, body: inline ? [inline] : [] };
    } else if (cur) {
      cur.body.push(line);
    } else {
      cur = { emoji: '', title: '', body: [line] };
    }
  }
  flush();
  return out.filter(b => b.title || b.body);
}

const DAY = 24 * 60 * 60 * 1000;

// 지문에서 복습 구간(quote)을 형광펜으로 하이라이트. active 구간은 테두리 강조.
const HL = ['#f1ecfa', '#a39bb5', '#ffd6e7', '#cfe8ff', '#f1ecfa'];
function hlPassage(text: string, segs: { quote: string; comment: string }[], active: number): Array<string | JSX.Element> {
  const marks = segs.map((s, i) => ({ i, start: s.quote ? text.indexOf(s.quote) : -1, len: s.quote?.length || 0 }))
    .filter(m => m.start >= 0).sort((a, b) => a.start - b.start);
  const out: Array<string | JSX.Element> = []; let cursor = 0;
  for (const m of marks) {
    if (m.start < cursor) continue; // 겹치면 앞선 것 유지
    if (m.start > cursor) out.push(text.slice(cursor, m.start));
    out.push(<mark key={m.i} style={{ background: HL[m.i % HL.length], padding: '0 1px', borderRadius: 2, boxShadow: active === m.i ? '0 0 0 2px #a58ad6' : 'none' }}>{text.slice(m.start, m.start + m.len)}</mark>);
    cursor = m.start + m.len;
  }
  if (cursor < text.length) out.push(text.slice(cursor));
  return out.length ? out : [text];
}

export function CoreReview({ notes, subject, onGoRedo }: { notes: Note[]; subject: Subject; onGoRedo?: (note: Note) => void }) {
  const { profile } = useAuth();
  const isMath = subject === 'math';
  const fn = isMath ? 'math-solve-coach' : 'reading-coach';
  const accent = isMath ? 'violet' : 'green';
  // 다시풀기 큐(미해결): reason별로 갈림 — core_fail은 코치 탭(재교육)으로, retention_check는 여기(빠른 재확인)로.
  const [redoRows, setRedoRows] = useState<{ note_id: string; reason: string; due_at: string }[]>([]);
  const [handledIds, setHandledIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('redo_queue').select('note_id, reason, due_at').eq('user_id', profile.id).eq('subject', subject).eq('resolved', false)
      .then(({ data }) => setRedoRows((data || []) as { note_id: string; reason: string; due_at: string }[]));
  }, [profile?.id, subject]);
  const coreFailIds = new Set(redoRows.filter(r => r.reason === 'core_fail').map(r => r.note_id));
  // 한 번 통과했어도 장기기억 확인(retention_check)이 due 된 문제는 다시 떠서 재확인
  const retentionDueIds = new Set(redoRows.filter(r => r.reason === 'retention_check' && new Date(r.due_at).getTime() <= Date.now()).map(r => r.note_id));
  // 핵심복습에는 "아직 안 한 것"(재교육 대상 제외) + "장기기억 확인이 due된 것" + 방금 처리한 건 제외
  const rows = notes.filter(n =>
    (n.subject === 'math' ? 'math' : 'english') === subject
    && !handledIds.has(n.id)
    && ((!n.corrected_at && !coreFailIds.has(n.id)) || retentionDueIds.has(n.id)),
  );

  const [sel, setSel] = useState<Note | null>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [isRetentionCheck, setIsRetentionCheck] = useState(false);

  // 확인 질문/채점
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [grading, setGrading] = useState(false);
  const [verdict, setVerdict] = useState<{ pass: boolean; feedback: string } | null>(null);
  // 구간별 스텝 복습
  const [segments, setSegments] = useState<{ quote: string; comment: string }[]>([]);
  const [step, setStep] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [showFull, setShowFull] = useState(false);

  const weakOf = (n: Note) => [(n.causes || []).join(', '), n.one_line].filter(Boolean).join(' · ').slice(0, 400);
  async function loadSegments(n: Note, cached?: unknown) {
    if (Array.isArray(cached) && cached.length) { setSegments(cached as { quote: string; comment: string }[]); return; }
    const { data } = await supabase.functions.invoke('review-segments', { body: { problem_text: n.problem_text || '', subject, weak: weakOf(n) } });
    const segs = ((data?.steps || []) as { quote: string; comment: string }[]);
    setSegments(segs);
    if (profile?.id && segs.length) supabase.from('core_reviews').update({ segments: segs }).eq('user_id', profile.id).eq('source_id', n.id).then(() => {}, () => {});
  }

  async function open(n: Note, refresh = false) {
    const retention = retentionDueIds.has(n.id);
    setSel(n); setText(''); setErr(''); setLoading(true);
    setQuestion(''); setAnswer(''); setVerdict(null); setIsRetentionCheck(retention);
    setSegments([]); setStep(0); setReachedEnd(false); setShowFull(false);
    // 캐시된 핵심 정리가 있으면 재생성하지 않고 그대로 사용 (refresh면 새로 생성)
    if (!refresh && profile?.id) {
      const { data: cached } = await supabase.from('core_reviews')
        .select('summary, question, answer, verdict_pass, feedback, segments').eq('user_id', profile.id).eq('source_id', n.id).maybeSingle();
      if (cached?.summary) {
        setText(cached.summary); setQuestion(cached.question || '');
        // 장기기억 확인은 새로 답해야 하니 지난 채점 기록은 복원하지 않음
        if (!retention) {
          if (cached.answer) setAnswer(cached.answer);
          if (typeof cached.verdict_pass === 'boolean') setVerdict({ pass: cached.verdict_pass, feedback: cached.feedback || '' });
        }
        setLoading(false);
        loadSegments(n, cached.segments);
        return;
      }
    }
    // 핵심 정리 + 확인 질문 + 구간 스텝을 함께 생성
    const [core, chk, seg] = await Promise.all([
      supabase.functions.invoke(fn, { body: { source_type: 'note', source_id: n.id, mode: 'core' } }),
      supabase.functions.invoke('core-check', { body: { source_id: n.id, action: 'ask' } }),
      supabase.functions.invoke('review-segments', { body: { problem_text: n.problem_text || '', subject, weak: weakOf(n) } }),
    ]);
    setLoading(false);
    if (core.error || !core.data?.text) {
      let msg = '핵심 정리를 받지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (core.error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); return;
    }
    const summary = core.data.text as string;
    const question = (chk.data?.question as string) || '';
    const segs = ((seg.data?.steps || []) as { quote: string; comment: string }[]);
    setText(summary); setQuestion(question); setSegments(segs);
    // 캐시에 저장(다음부터 재생성 안 함)
    if (profile?.id) supabase.from('core_reviews').upsert({
      user_id: profile.id, source_id: n.id, subject, summary, question, segments: segs, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,source_id' }).then(() => {});
  }

  async function submitAnswer() {
    if (!sel || grading || !answer.trim()) return;
    setGrading(true); setErr('');
    const { data, error } = await supabase.functions.invoke('core-check', {
      body: { source_id: sel.id, action: 'grade', question, answer: answer.trim() },
    });
    setGrading(false);
    if (error || typeof data?.pass !== 'boolean') {
      let msg = '채점을 하지 못했어요. 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      setErr(msg); return;
    }
    const v = { pass: data.pass as boolean, feedback: (data.feedback as string) || '' };
    setVerdict(v);
    // 합격이든(→모아보기 완료) 불합격이든(→다시풀기) 핵심복습 목록에선 바로 사라지게
    setHandledIds(s => { const n = new Set(s); n.add(sel.id); return n; });
    if (!profile?.id) return;
    // 채점 결과(내 답·AI 피드백·통과) 저장 → 다시 열어도 유지
    supabase.from('core_reviews').update({
      answer: answer.trim(), verdict_pass: v.pass, feedback: v.feedback, updated_at: new Date().toISOString(),
    }).eq('user_id', profile.id).eq('source_id', sel.id).then(() => {});
    if (v.pass) {
      // 교정 완료 → '교정완료' 도장 기록
      supabase.from('notes').update({ corrected_at: new Date().toISOString() }).eq('id', sel.id).then(() => {});
      if (isRetentionCheck) {
        // 장기기억 확인까지 통과 → 완전히 종료 (더 이상 안 뜸)
        supabase.from('redo_queue').update({ resolved: true }).eq('user_id', profile.id).eq('note_id', sel.id).then(() => {});
      } else {
        // 첫 통과는 아직 단기 기억일 수 있음(spacing effect) → 7일 뒤 한 번 더 짧게 확인
        supabase.from('redo_queue').upsert({
          user_id: profile.id, note_id: sel.id, subject, reason: 'retention_check',
          created_at: new Date().toISOString(), due_at: new Date(Date.now() + 7 * DAY).toISOString(), resolved: false,
        }, { onConflict: 'user_id,note_id' }).then(() => {});
      }
    } else {
      // 틀림 → 도장 해제 + 다시풀기로 의무 이관 (3일 뒤 재출현)
      supabase.from('notes').update({ corrected_at: null }).eq('id', sel.id).then(() => {});
      supabase.from('redo_queue').upsert({
        user_id: profile.id, note_id: sel.id, subject, reason: 'core_fail',
        created_at: new Date().toISOString(), due_at: new Date(Date.now() + 3 * DAY).toISOString(), resolved: false,
      }, { onConflict: 'user_id,note_id' }).then(() => {});
    }
  }

  const Body = ({ t, cls }: { t: string; cls?: string }) => isMath ? <MathText text={t} className={cls} /> : <p className={`whitespace-pre-wrap leading-relaxed ${cls ?? ''}`}>{t}</p>;

  if (sel) {
    const images = imgsOf(sel);
    return (
      <div>
        <div className="flex items-center gap-2 mb-2.5">
          <button onClick={() => setSel(null)} className={`inline-flex items-center gap-1 text-caption font-bold text-neutral-600 ${accent === 'violet' ? 'hover:text-primary-600' : 'hover:text-primary-800'}`}>
            <ChevronLeft size={16} /> 문제 목록
          </button>
          <AreaBadge area={sel.area} subject={sel.subject} />
          {sel.topic && <span className="text-micro font-semibold text-primary-600">{sel.topic}</span>}
          {isRetentionCheck && (
            <span className="text-micro font-bold px-1.5 py-0.5 rounded bg-warning-soft text-warning">장기기억 확인</span>
          )}
          {text && !loading && (
            <button onClick={() => open(sel, true)} className={`ml-auto inline-flex items-center gap-1 text-micro font-bold text-neutral-500 ${accent === 'violet' ? 'hover:text-primary-600' : 'hover:text-primary-800'}`}><RotateCw size={12} /> 다시 생성</button>
          )}
        </div>

        <div className={`rounded-xl border p-3 mb-3 ${accent === 'violet' ? 'border-line bg-neutral-50' : 'border-line bg-primary-100'}`}>
          <p className="text-micro font-bold text-[#9a8fb5] mb-1">복습 중인 문제</p>
          {sel.problem_text && !segments.length && <Body t={sel.problem_text} cls="text-caption text-neutral-800 line-clamp-4" />}
          {sel.problem_text && segments.length > 0 && <p className="text-micro text-neutral-500">아래 지문에서 형광펜 구간을 하나씩 복습해 보세요.</p>}
          {images.length > 0 && (
            <div className="mt-2 space-y-2">
              {images.map((src, i) => <ZoomableImage key={i} src={src} className="w-full max-h-[70vh] object-contain rounded-lg border border-line bg-paper" />)}
            </div>
          )}
        </div>

        {/* 함정 해부 — 내가 왜 이 오답에 끌렸나 */}
        <div className="mb-3"><TrapAnalysis note={sel} /></div>

        {/* 핵심 정리 */}
        <div className={` rounded-2xl border p-3 ${accent === 'violet' ? 'border-primary-200 bg-primary-100' : 'border-primary-200 bg-primary-100'}`}>
          {loading ? (
            <div className="flex items-center justify-center py-8 text-neutral-500"><Loader2 className="animate-spin mr-2" size={16} /> 핵심만 뽑고 있어요</div>
          ) : err && !text ? (
            <div className="text-center py-4">
              <p className="text-caption text-danger mb-2">{err}</p>
              <button onClick={() => open(sel)} className={`text-micro font-bold text-white rounded-lg px-3 py-1.5 ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}>다시 시도</button>
            </div>
          ) : (() => {
            const full = (
              <div className="space-y-2.5">
                {parseBlocks(text).map((b, i) => (
                  <div key={i} className={`rounded-xl bg-paper shadow-sm border-l-[5px] pl-3.5 pr-3 py-3 ${accent === 'violet' ? 'border-primary-200' : 'border-primary-600'}`}>
                    {b.title && (
                      <p className="mb-1.5">
                        <span className={`text-section font-extrabold tracking-tight ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>{b.title}</span>
                      </p>
                    )}
                    {b.body && (isMath
                      ? <MathText text={b.body} className="text-section leading-[1.85] text-neutral-800" />
                      : <div className="space-y-2">
                          {b.body.split(/\n{2,}/).map((p, j) => (
                            <p key={j} className="text-section leading-[1.85] text-neutral-800 whitespace-pre-wrap tracking-[0.01em]">{p}</p>
                          ))}
                        </div>
                    )}
                  </div>
                ))}
              </div>
            );
            if (!segments.length) return full;
            const s = segments[Math.min(step, segments.length - 1)];
            const nextBtn = `ml-auto inline-flex items-center gap-1 text-caption font-bold text-white rounded-lg px-3.5 py-2 ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`;
            return (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className={`text-caption font-extrabold ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>구간 복습 {step + 1} / {segments.length}</span>
                  <button onClick={() => setShowFull(v => !v)} className="text-micro font-bold text-neutral-500 hover:text-primary-800">{showFull ? '구간 복습' : '전체 핵심'}</button>
                </div>
                {showFull ? full : (
                  <div>
                    {/* 시험지처럼 지문 재구성 + 형광펜 하이라이트(틀렸던·약했던·몰랐던 구간) */}
                    {!isMath && sel.problem_text && (
                      <div className="rounded-xl bg-paper border border-line p-3.5 mb-2">
                        <p className="text-body leading-[2] text-neutral-800 whitespace-pre-wrap" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>{hlPassage(sel.problem_text, segments, step)}</p>
                      </div>
                    )}
                    {/* 현재 구간 코멘트 */}
                    <div className="rounded-xl shadow-sm border-l-[5px] pl-3.5 pr-3 py-3" style={{ borderColor: accent === 'violet' ? '#e0d5f3' : '#734db8', background: HL[step % HL.length] + '55' }}>
                      {isMath && s.quote && <p className="text-body text-neutral-800 leading-[1.7] mb-2 pb-2 border-b border-dashed border-line">“{s.quote}”</p>}
                      {!isMath && s.quote && <p className="text-micro font-bold mb-1" style={{ color: accent === 'violet' ? '#734db8' : '#734db8' }}>형광펜 구간: “{s.quote.length > 40 ? s.quote.slice(0, 40) + '…' : s.quote}”</p>}
                      <p className="text-section leading-[1.8] text-neutral-800 whitespace-pre-wrap">{s.comment}</p>
                      <div className="flex items-center gap-2 mt-3">
                        {step > 0 && <button onClick={() => setStep(step - 1)} className="inline-flex items-center gap-0.5 text-micro font-bold text-neutral-500 px-2 py-1.5"><ChevronLeft size={13} /> 이전</button>}
                        {step < segments.length - 1
                          ? <button onClick={() => setStep(step + 1)} className={nextBtn}>다음 구간 <ChevronRight size={15} /></button>
                          : <button onClick={() => setReachedEnd(true)} className={nextBtn}>복습 끝 · 이해 확인 <ChevronRight size={15} /></button>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* 이해 확인 (교정 점검) */}
        {!loading && text && (segments.length === 0 || reachedEnd) && (
          <div className="mt-3">
            {!verdict ? (
              <div className={`rounded-2xl border p-3.5 ${accent === 'violet' ? 'border-primary-200 bg-paper' : 'border-primary-200 bg-paper'}`}>
                <p className={`text-caption font-extrabold mb-1.5 ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>이해 확인</p>
                <div className="mb-2.5"><PastThoughtCard note={sel} defaultOpen /></div>
                {question
                  ? <p className="text-section leading-[1.7] text-neutral-800 mb-2.5 whitespace-pre-wrap">{question}</p>
                  : <p className="text-caption text-neutral-500 mb-2.5">핵심을 내 말로 설명해 보세요. 제대로 교정했는지 확인해 드려요.</p>}
                <div className="flex items-end gap-1.5">
                  <textarea aria-label="핵심을 내 말로 설명하기"
                    rows={2} value={answer} onChange={e => setAnswer(e.target.value)}
                    onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && !e.shiftKey) { e.preventDefault(); submitAnswer(); } }}
                    placeholder="핵심을 내 말로 짧게 설명해 주세요 (Enter로 제출)"
                    disabled={grading}
                    className={`flex-1 border border-line rounded-xl px-3 py-2 text-body text-neutral-800 outline-none resize-y bg-paper disabled:bg-primary-100 ${accent === 'violet' ? 'focus:border-primary-200' : 'focus:border-primary-500'}`}
                  />
                  <button
                    onClick={submitAnswer} disabled={grading || !answer.trim()}
                    className={`shrink-0 flex items-center justify-center w-10 h-10 rounded-xl text-white transition-colors disabled:opacity-50 ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
                    aria-label="제출"
                  >{grading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button>
                </div>
                {err && <p className="text-micro text-danger mt-2">{err}</p>}
              </div>
            ) : verdict.pass ? (
              <div className="rounded-2xl border border-primary-200 bg-primary-100 p-4 text-center">
                <p className="text-section font-extrabold text-primary-800 mb-1 inline-flex items-center gap-1.5"><Check size={18} /> 교정 완료</p>
                {verdict.feedback && <p className="text-body leading-[1.7] text-neutral-800 whitespace-pre-wrap mt-1">{verdict.feedback}</p>}
                <AnswerFeedback sourceType="core" sourceId={sel.id} label="핵심 정리가 도움이 됐나요?" />
                <button onClick={() => setSel(null)} className="mt-3 text-caption font-bold text-primary-800 underline">다른 문제 복습하기</button>
              </div>
            ) : (
              <div className="rounded-2xl border border-warning/30 bg-primary-100 p-4">
                <p className="text-section font-extrabold text-warning mb-1 inline-flex items-center gap-1.5"><RotateCw size={16} /> 한 번 더 볼게요. 아직 핵심이 덜 잡혔어요</p>
                {verdict.feedback && <p className="text-body leading-[1.8] text-neutral-800 whitespace-pre-wrap mt-1.5">{verdict.feedback}</p>}
                <p className="text-caption text-warning bg-warning-soft/60 rounded-lg px-2.5 py-2 mt-3">이 문제는 <b>다시풀기</b>로 넘겼어요. <b>3일 뒤에 다시</b> 나와서 한 번 더 점검해요.</p>
                {onGoRedo && (
                  <button
                    onClick={() => onGoRedo(sel)}
                    className={`w-full mt-3 flex items-center justify-center gap-2 py-2.5 rounded-xl text-white text-caption font-bold ${accent === 'violet' ? 'bg-primary-600 hover:bg-primary-600' : 'bg-primary-600 hover:bg-primary-600'}`}
                  ><MessageCircle size={15} /> 지금 다시풀기로 가서 풀기</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <p className="text-micro text-neutral-500 mb-2 inline-flex items-center gap-1"><Sparkles size={12} /> 틀렸던 문제에서 <b className={accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}>핵심적으로 알았어야 했던 것</b>을 훑고, 제대로 교정했는지 확인해 보세요. 통과해도 <b>1주일 뒤 한 번 더</b> 짧게 확인해서 진짜 장기기억으로 남았는지 봐요.</p>
      {rows.length === 0 ? (
        <EmptyState emoji="🎯" title="핵심 복습할 오답이 없어요" desc="오답노트에 문제를 올리면 핵심만 빠르게 복습할 수 있어요." />
      ) : (
        <div className="space-y-2">
          {rows.map(n => (
            <button
              key={n.id}
              onClick={() => open(n)}
              className={`w-full text-left rounded-xl border bg-paper p-3 transition-colors ${accent === 'violet' ? 'border-line hover:border-primary-200' : 'border-line hover:border-primary-500'}`}
            >
              <div className="flex items-center gap-2 mb-1">
                <AreaBadge area={n.area} subject={n.subject} />
                {n.topic && <span className="text-micro font-semibold text-primary-600">{n.topic}</span>}
                {n.source && <span className="text-micro text-neutral-500">{n.source}</span>}
                {retentionDueIds.has(n.id) && (
                  <span className="text-micro font-bold px-1.5 py-0.5 rounded bg-warning-soft text-warning">장기기억 확인</span>
                )}
                <span className={`ml-auto inline-flex items-center gap-0.5 text-micro font-bold ${accent === 'violet' ? 'text-primary-600' : 'text-primary-800'}`}>핵심 보기 <ChevronRight size={13} /></span>
              </div>
              {n.problem_text
                ? <div className="max-h-[2.9em] overflow-hidden">{isMath ? <MathText text={n.problem_text} className="text-caption text-neutral-600" /> : <p className="text-caption text-neutral-600 break-words">{n.problem_text.replace(/\s+/g, ' ')}</p>}</div>
                : <p className="text-micro text-neutral-500">사진 문제</p>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
