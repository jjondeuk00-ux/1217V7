import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Subject } from '@/types';
import { MathText } from '@/components/MathText';
import { Brain, Loader2 } from 'lucide-react';

// 실시간 사고 교정 — 오답노트 '작성 중' 처음 판단(a1)을 쓰면 저장 전에 AI가 사고를 즉시 진단.
//  정답을 주지 않고 사고 오류 유형 + 교정 질문만. thought-check 엣지함수 단발 호출.
export function ThoughtCheck({ subject, area, problemText, thought }: {
  subject: Subject; area: string; problemText: string; thought: string;
}) {
  const isMath = subject === 'math';
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const [err, setErr] = useState('');
  const btn = isMath ? 'text-primary-600 border-primary-200 hover:bg-primary-100' : 'text-primary-800 border-primary-200 hover:bg-primary-100';

  async function run() {
    if (loading) return;
    if ((thought || '').trim().length < 5) { setErr('처음 판단을 조금 더 적고 눌러 주세요.'); return; }
    setLoading(true); setErr(''); setResult('');
    const { data, error } = await supabase.functions.invoke('thought-check', {
      body: { subject, area, problem_text: problemText, thought },
    });
    setLoading(false);
    if (error || !data?.text) {
      let msg = '사고 점검을 하지 못했어요. 잠시 후 다시 시도해 주세요.';
      try { const ctx = (error as { context?: Response })?.context; if (ctx?.json) { const j = await ctx.json(); if (j?.error) msg = j.error; } } catch { /* keep */ }
      if (data?.error) msg = data.error;
      setErr(msg); return;
    }
    setResult(data.text);
  }

  return (
    <div className="mt-1.5">
      <button
        type="button" onClick={run} disabled={loading}
        className={`inline-flex items-center gap-1.5 text-micro font-bold px-2.5 py-1.5 rounded-lg border bg-paper transition-colors disabled:opacity-60 ${btn}`}
      >
        {loading ? <Loader2 size={13} className="animate-spin" /> : <Brain size={13} />}
        {loading ? '사고 진단 중…' : result ? '다시 점검' : '내 사고 점검 (AI)'}
      </button>
      <p className="text-micro text-neutral-500 mt-1">정답 대신, 네 ‘생각의 구멍’을 짚어줘요. 교정해서 아래 칸들을 채워봐요.</p>
      {err && <p className="text-micro text-red-500 mt-1">{err}</p>}
      {result && (
        <div className="mt-1.5 rounded-xl border border-line bg-primary-100 p-2.5">
          <MathText text={result} className="text-caption text-neutral-800 leading-relaxed whitespace-pre-wrap" />
        </div>
      )}
    </div>
  );
}
