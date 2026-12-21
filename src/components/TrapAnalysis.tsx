import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { MathText } from '@/components/MathText';
import { Crosshair, Loader2, ChevronDown } from 'lucide-react';

// 함정 해부 — "내가 고른 오답에 왜 끌렸나 + 무슨 함정인가" 역분석(사고교정).
//  복습 맥락에서 쓰는 단발 분석. '내가 고른 오답'을 적으면 더 정확하고, 안 적으면 처음 판단(a1)으로 추론.
export function TrapAnalysis({ note }: { note: Note }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const [err, setErr] = useState('');

  const a1 = (note.fields?.a1 || '').trim() || (note.last_wrong_reason || '').trim();

  async function run() {
    if (loading) return;
    setLoading(true); setErr(''); setResult('');
    const { data, error } = await supabase.functions.invoke('trap-analysis', {
      body: {
        subject: note.subject, area: note.area,
        problem_text: note.problem_text || '',
        picked_wrong: picked.trim(),
        my_thought: a1,
      },
    });
    setLoading(false);
    if (error || !data?.text) {
      let msg = '분석하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      if (data?.error) msg = data.error;
      setErr(msg); return;
    }
    setResult(data.text);
  }

  return (
    <div className="rounded-xl border border-line bg-primary-100 overflow-hidden">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-1.5 px-3 py-2 text-left">
        <Crosshair size={14} className="text-primary-600 shrink-0" />
        <span className="text-micro font-extrabold text-neutral-800">함정 해부 — 내가 왜 이 오답에 끌렸나</span>
        <ChevronDown size={15} className={`ml-auto text-primary-700 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-0.5">
          <p className="text-micro text-neutral-600 mb-1.5">정답이 아니라 ‘네 선택의 함정’을 짚어줘요. 고른 오답을 적으면 더 정확해요(선택).</p>
          <div className="flex items-end gap-1.5">
            <input aria-label="내가 고른 오답"
              value={picked} onChange={e => setPicked(e.target.value)}
              placeholder="내가 고른 오답 (예: ③ / 또는 그 선지 내용)"
              className="flex-1 min-w-0 text-caption border border-line rounded-lg px-2.5 py-2 outline-none focus:border-primary-400 bg-paper"
            />
            <button onClick={run} disabled={loading}
              className="shrink-0 inline-flex items-center gap-1 text-micro font-bold text-white bg-primary-600 hover:bg-primary-600 rounded-lg px-3 py-2 disabled:opacity-60">
              {loading ? <Loader2 size={13} className="animate-spin" /> : <Crosshair size={13} />} {result ? '다시' : '해부'}
            </button>
          </div>
          {err && <p className="text-micro text-danger mt-1.5">{err}</p>}
          {result && (
            <div className="mt-2 rounded-lg bg-paper border border-primary-100 p-2.5">
              <MathText text={result} className="text-caption text-neutral-800 leading-relaxed whitespace-pre-wrap" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
