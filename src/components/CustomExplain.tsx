import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { MathText } from '@/components/MathText';
import { X, Loader2, Check, AlertCircle, Sparkles, RotateCw } from 'lucide-react';

// AI 맞춤해설 (WF05) — 저장 직후, 학생 사고에 맞춘 구조화 해설을 보여준다.
interface Explain {
  area_type: string;
  my_answer: string; my_answer_word: string;
  correct_answer: string; correct_word: string; correct_gloss: string;
  my_thought: string; direction_ok: string; where_wrong: string;
  answer_reason: string; answer_expression: string;
  distractors: { label: string; word: string; reason: string }[];
}

export function CustomExplain({ noteId, isMath = false, onClose }: { noteId: string; isMath?: boolean; onClose: () => void }) {
  const [explain, setExplain] = useState<Explain | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = async (force = false) => {
    setLoading(true); setErr('');
    const { data: note } = await supabase.from('notes').select('problem_text, exam_sheet').eq('id', noteId).maybeSingle();
    let p = (note?.problem_text as string) || '';
    const sh = note?.exam_sheet as { passage?: string; question?: string } | null;
    if (!p && sh) p = sh.passage || sh.question || '';
    setProblem(p);
    const { data, error } = await supabase.functions.invoke('custom-explain', { body: { note_id: noteId, force } });
    setLoading(false);
    const ex = (data as { explain?: Explain } | null)?.explain;
    if (error || !ex) { setErr((data as { error?: string } | null)?.error || '맞춤해설을 만들지 못했어요. 다시 시도해 주세요.'); return; }
    setExplain(ex);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [noteId]);

  const T = (t: string) => (isMath ? <MathText text={t} /> : <span className="whitespace-pre-wrap">{t}</span>);

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-[460px] bg-[#f3effb] rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-[#f3effb] flex items-center justify-between px-5 pt-4 pb-2">
          <div>
            <h2 className="text-section font-black text-neutral-800">AI 맞춤해설</h2>
            <p className="text-micro text-neutral-600">내 생각에 맞춰 꼬집어 드려요</p>
          </div>
          <button onClick={onClose} className="text-neutral-500 hover:text-primary-600" aria-label="닫기"><X size={20} /></button>
        </div>

        <div className="px-4 pb-6 space-y-3">
          {loading ? (
            <div className="rounded-[18px] bg-paper p-8 text-center shadow-[0_7px_18px_rgba(107,77,158,0.1)]">
              <Loader2 size={22} className="animate-spin text-primary-600 mx-auto mb-2" />
              <p className="text-caption text-neutral-600">사고과정을 보고 해설을 만드는 중이에요…</p>
            </div>
          ) : err ? (
            <div className="rounded-[18px] bg-paper p-6 text-center shadow-[0_7px_18px_rgba(107,77,158,0.1)]">
              <p className="text-caption text-red-500 mb-3">{err}</p>
              <button onClick={() => load(true)} className="inline-flex items-center gap-1 text-caption font-bold text-white bg-primary-600 rounded-xl px-4 py-2"><RotateCw size={14} /> 다시 시도</button>
            </div>
          ) : explain && (
            <>
              {/* 문제·답안 비교 */}
              <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)] space-y-2.5">
                <p className="text-micro font-bold text-primary-600">{explain.area_type}</p>
                {problem && <div className="text-body text-neutral-800 leading-[1.5]">{T(problem)}</div>}
                {(explain.my_answer || explain.correct_answer) && (
                  <div className="flex gap-2.5">
                    <div className="flex-1 rounded-[12px] bg-[#fbeff3] p-2.5">
                      <p className="text-micro font-bold text-[#a64163]">내 답 {explain.my_answer}</p>
                      {explain.my_answer_word && <p className="text-section font-bold text-[#a64163] mt-1 break-words">{explain.my_answer_word}</p>}
                    </div>
                    <div className="flex-1 rounded-[12px] bg-[#eee4fc] p-2.5">
                      <p className="text-micro font-bold text-primary-600">정답 {explain.correct_answer}</p>
                      {explain.correct_word && <p className="text-section font-bold text-primary-600 mt-1 break-words">{explain.correct_word}</p>}
                      {explain.correct_gloss && <p className="text-micro text-primary-600 mt-0.5">{explain.correct_gloss}</p>}
                    </div>
                  </div>
                )}
              </div>

              {/* 내 사고과정 짚어보기 */}
              <div className="flex items-center gap-1.5 pt-1 px-0.5">
                <Sparkles size={17} className="text-primary-600" />
                <p className="text-section font-black text-neutral-800">내 사고과정 짚어보기</p>
              </div>

              {explain.my_thought && (
                <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)]">
                  <p className="text-micro font-bold text-neutral-600 mb-1.5">내가 적은 생각</p>
                  <p className="text-body text-neutral-800 leading-[1.5] whitespace-pre-wrap">“{explain.my_thought}”</p>
                </div>
              )}

              {explain.direction_ok && (
                <div className="rounded-[18px] bg-primary-100 p-4">
                  <p className="text-section font-bold text-success mb-1.5 inline-flex items-center gap-1"><Check size={16} strokeWidth={3} /> 방향은 제대로 잡았어요</p>
                  <p className="text-body text-neutral-800 leading-[1.5] whitespace-pre-wrap">{explain.direction_ok}</p>
                </div>
              )}

              {explain.where_wrong && (
                <div className="rounded-[18px] bg-[#fbeff3] p-4">
                  <p className="text-section font-bold text-[#a64163] mb-1.5 inline-flex items-center gap-1"><AlertCircle size={16} /> 여기서 방향이 틀어졌어요</p>
                  <p className="text-body text-neutral-800 leading-[1.5] whitespace-pre-wrap">{explain.where_wrong}</p>
                </div>
              )}

              {explain.answer_reason && (
                <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)] space-y-2.5">
                  <p className="text-section font-bold text-primary-600">그래서 정답은 {explain.correct_answer}{explain.correct_word ? ` ${explain.correct_word}` : ''}</p>
                  <p className="text-body text-neutral-800 leading-[1.5] whitespace-pre-wrap">{explain.answer_reason}</p>
                  {explain.answer_expression && (
                    <div className="rounded-[12px] bg-[#f2ecfa] p-3">
                      <p className="text-body font-bold text-primary-600 leading-[1.5] whitespace-pre-wrap">{explain.answer_expression}</p>
                    </div>
                  )}
                </div>
              )}

              {/* 나머지 선지 소거 */}
              {explain.distractors.length > 0 && (
                <div className="rounded-[18px] bg-paper p-4 shadow-[0_7px_18px_rgba(107,77,158,0.1)] space-y-2.5">
                  <p className="text-section font-bold text-neutral-800">나머지 선지는 왜 정답이 아닐까?</p>
                  {explain.distractors.map((d, i) => (
                    <div key={i} className="rounded-[12px] bg-[#f8f5fc] p-3">
                      <p className="text-body font-bold text-primary-600">{d.label} {d.word}</p>
                      {d.reason && <p className="text-caption text-neutral-600 mt-1 leading-[1.4] whitespace-pre-wrap">{d.reason}</p>}
                    </div>
                  ))}
                </div>
              )}

              <button onClick={onClose} className="w-full py-3.5 rounded-card bg-primary-600 text-white text-body font-bold shadow-[0_8px_18px_rgba(107,71,143,0.33)] hover:brightness-105 mt-1">
                이해했어요
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
