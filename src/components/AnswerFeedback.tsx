import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ThumbsUp, ThumbsDown, Check } from 'lucide-react';

// AI 답변 만족도 조사 — 다시풀기·핵심복습·Q&A·맞춤문제 해설 아래에 붙인다.
//  👍/👎 + (👎면) 이유. answer_feedback에 저장 → 품질 KPI·지식베이스 검수 신호.
export function AnswerFeedback({ sourceType, sourceId, label = 'AI 답변이 도움이 됐나요?' }: {
  sourceType: 'redo' | 'core' | 'qa' | 'gen'; sourceId?: string; label?: string;
}) {
  const [rating, setRating] = useState<1 | -1 | null>(null);
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const [showReason, setShowReason] = useState(false);

  async function save(r: 1 | -1, why?: string) {
    setRating(r);
    await supabase.from('answer_feedback').insert({ source_type: sourceType, source_id: sourceId ?? null, rating: r, reason: why?.trim() || null });
    setSent(true);
  }

  if (sent && !showReason) {
    return <p className="text-micro text-neutral-500 mt-2 inline-flex items-center gap-1"><Check size={12} className="text-primary-800" /> 피드백 고마워!</p>;
  }

  return (
    <div className="mt-2.5 flex items-center gap-2 flex-wrap">
      {!rating && (
        <>
          <span className="text-micro text-neutral-500">{label}</span>
          <button onClick={() => save(1)} className="inline-flex items-center gap-1 text-micro font-bold text-primary-800 border border-primary-200 bg-paper rounded-lg px-2.5 py-1 hover:bg-primary-100">
            <ThumbsUp size={13} /> 도움됨
          </button>
          <button onClick={() => { setRating(-1); setShowReason(true); }} className="inline-flex items-center gap-1 text-micro font-bold text-danger border border-primary-100 bg-paper rounded-lg px-2.5 py-1 hover:bg-neutral-50">
            <ThumbsDown size={13} /> 아쉬움
          </button>
        </>
      )}
      {rating === -1 && showReason && (
        <div className="w-full mt-1 flex items-center gap-1.5">
          <input aria-label="아쉬운 점" value={reason} onChange={e => setReason(e.target.value)} placeholder="어떤 점이 아쉬웠나요? (선택)"
            className="flex-1 border border-line rounded-lg px-2.5 py-1.5 text-caption outline-none focus:border-primary-500 bg-paper" />
          <button onClick={() => { setShowReason(false); save(-1, reason); }} className="text-micro font-bold text-white bg-primary-600 rounded-lg px-3 py-1.5 shrink-0">보내기</button>
        </div>
      )}
    </div>
  );
}
