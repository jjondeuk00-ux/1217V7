import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { MathText } from '@/components/MathText';
import { DrillHeader, ProgressBar, Card, LabeledCard, PrimaryButton, BriefCards, Loading } from '@/components/ReviewUI';
import { dueToday, fetchBrief, type Brief } from '@/lib/reviewStats';
import { Loader2 } from 'lucide-react';

// 구문 복습 (피그마 WF 15 · 16)
//  해석을 직접 써 보고 → 정답 해석·문장 구조·핵심 문법과 비교 → 맞았는지 스스로 체크.
//  분석이 아직 없는 문장은 확인할 때 AI 구문 분석(ai-syntax)을 1회 돌려 저장.
//  맞았어요 = 졸업(learned), 다시 볼게요 = 내일 다시(reviewed_at=오늘).

interface Grade { verdict: 'correct' | 'almost' | 'wrong'; title: string; comment: string; missed: { part: string; note: string }[]; parts: { label: string; text: string }[] }

interface Sent {
  id: string; sentence: string; translation: string | null; structure: string | null; grammar: string | null; vocab: string | null;
  analyzed: boolean; reviewed_at: string | null; wrong_count: number; brief?: Brief | null;
}

export function SyntaxDrill({ onBack, onFinish, limit = 10, finishLabel = '구문 복습 마치기' }: {
  onBack?: () => void; onFinish?: (stats: { done: number; correct: number }) => void; limit?: number; finishLabel?: string;
}) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Sent[]>([]);
  const [idx, setIdx] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [input, setInput] = useState('');
  const [checked, setChecked] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [ai, setAi] = useState<Grade | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const [override, setOverride] = useState<boolean | null>(null);
  const [stats, setStats] = useState({ done: 0, correct: 0 });

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    const { data } = await supabase.from('sentences')
      .select('id, sentence, translation, structure, grammar, vocab, analyzed, reviewed_at, wrong_count, brief')
      .eq('user_id', uid).eq('learned', false).order('created_at', { ascending: true }).limit(400);
    const due = ((data || []) as Sent[]).filter(r => r.sentence && dueToday(r.reviewed_at));
    setItems(due.slice(0, limit));
    setIdx(0); setFurthest(0); setInput(''); setChecked(false); setStats({ done: 0, correct: 0 });
    setLoading(false);
  }, [uid, limit]);
  useEffect(() => { load(); }, [load]);

  const cur = items[idx];
  const patchCur = (p: Partial<Sent>) => setItems(prev => prev.map((it, k) => (k === idx ? { ...it, ...p } : it)));

  async function check() {
    if (!cur || !input.trim()) return;
    setChecked(true); setErr(''); setAi(null); setAiFailed(false); setOverride(null);
    let s = cur;
    if (!cur.analyzed || !cur.translation) {
      setAnalyzing(true);
      const { data, error } = await supabase.functions.invoke('ai-syntax', { body: { sentence: cur.sentence } });
      setAnalyzing(false);
      if (error || !data || (!data.structure && !data.translation)) {
        setErr('구문 분석을 불러오지 못했어요. 내 해석만 보고 체크해도 돼요.');
      } else {
        const patch = { structure: data.structure ?? '', grammar: data.grammar ?? '', vocab: data.vocab ?? '', translation: data.translation ?? '', analyzed: true };
        await supabase.from('sentences').update(patch).eq('id', cur.id);
        patchCur(patch); s = { ...cur, ...patch };
      }
    }
    if (!s.brief && s.translation) {
      setBriefLoading(true);
      const brief = await fetchBrief('sentences', s.id, { kind: 'syntax', front: s.sentence, back: s.translation });
      setBriefLoading(false);
      if (brief) patchCur({ brief });
    }
    if (s.translation) {
      setAiLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke('syntax-grade', { body: { sentence: s.sentence, translation: input, reference: s.translation, structure: s.structure } });
        if (error || !data || !['correct', 'almost', 'wrong'].includes(data.verdict)) setAiFailed(true);
        else setAi({ verdict: data.verdict, title: data.title || '', comment: data.comment || '', missed: Array.isArray(data.missed) ? data.missed : [], parts: Array.isArray(data.parts) ? data.parts : [] });
      } catch { setAiFailed(true); }
      setAiLoading(false);
    } else setAiFailed(true);
  }

  function goPrev() { if (idx <= 0 || saving) return; setIdx(i => i - 1); setInput(''); setChecked(false); setErr(''); setAi(null); setAiFailed(false); setOverride(null); }

  async function grade(correct: boolean) {
    if (!cur || saving) return;
    setSaving(true);
    const nowIso = new Date().toISOString();
    await supabase.from('sentences').update(
      correct ? { learned: true, reviewed_at: nowIso } : { wrong_count: (cur.wrong_count || 0) + 1, reviewed_at: nowIso },
    ).eq('id', cur.id);
    setSaving(false);
    if (idx >= furthest) { setStats(st => ({ done: st.done + 1, correct: st.correct + (correct ? 1 : 0) })); setFurthest(idx + 1); }
    setIdx(i => i + 1); setInput(''); setChecked(false); setErr(''); setAi(null); setAiFailed(false); setOverride(null);
  }

  if (loading) return <Loading text="오늘 볼 문장을 모으고 있어요" />;
  if (!items.length) {
    return (
      <div className="space-y-3">
        <DrillHeader title="구문 복습" onBack={onBack} />
        <EmptyState title="오늘 복습할 구문이 없어요" desc="오답노트에 '해석이 안 됐던 문장'을 넣으면 다음 날부터 여기에 나와요." />
      </div>
    );
  }
  if (!cur) {
    return (
      <div className="space-y-3">
        <DrillHeader title="구문 복습" onBack={onBack} />
        <Card className="text-center py-8">
          <p className="text-section font-bold text-neutral-800">오늘 구문 복습을 마쳤어요</p>
          <p className="text-caption text-neutral-600 mt-1">{stats.done}문장 중 {stats.correct}문장을 맞혔어요. 다시 볼 문장은 내일 나와요.</p>
        </Card>
        <PrimaryButton onClick={() => onFinish?.(stats)}>{finishLabel}</PrimaryButton>
      </div>
    );
  }

  const nextLabel = idx === items.length - 1 ? finishLabel : '확인했어요 · 다음 문장';
  const prevLink = idx > 0 && <button type="button" onClick={goPrev} disabled={saving} className="block mx-auto text-caption font-bold text-primary-600">이전 문장</button>;

  const head = (
    <>
      <DrillHeader title="구문 복습" onBack={onBack} sub={`${idx + 1} / ${items.length} · ${checked ? '해석 피드백' : cur.wrong_count > 0 ? '틀렸던 문장' : '오늘 볼 문장'}`} />
      <ProgressBar value={idx + 1} total={items.length} />
    </>
  );

  // 해석 피드백 (WF 16)
  if (checked) {
    const aiCorrect = override ?? (ai?.verdict === 'correct');
    const tone = aiCorrect ? 'bg-success-soft' : 'bg-primary-100';
    return (
      <div className="space-y-3">
        {head}
        {aiLoading || analyzing ? (
          <div className="rounded-card px-4 py-3.5 bg-primary-50">
            <p className="text-body font-bold text-neutral-800 inline-flex items-center gap-1.5"><Loader2 size={14} className="animate-spin" /> 해석을 채점하고 있어요</p>
          </div>
        ) : ai ? (
          <div className={`rounded-card px-4 py-3.5 ${tone}`}>
            <p className="text-section font-bold text-neutral-800">{ai.title}</p>
            {ai.comment && <p className="text-caption text-neutral-600 mt-1 leading-relaxed">{ai.comment}</p>}
          </div>
        ) : (
          <div className="rounded-card px-4 py-3.5 bg-primary-50">
            <p className="text-section font-bold text-neutral-800">내 해석과 비교해 보세요</p>
            <p className="text-caption text-neutral-600 mt-1">정답 해석·문장 구조를 보고 맞았는지 체크해 주세요.</p>
          </div>
        )}
        <Card>
          <p className="text-section font-bold text-neutral-800 mb-1.5">원문과 내 해석</p>
          <p className="text-section font-bold text-neutral-900 leading-snug break-words">{cur.sentence}</p>
          <p className="text-micro font-bold text-neutral-600 mt-3">내 해석</p>
          <p className="text-body text-neutral-900 mt-0.5 whitespace-pre-wrap">{input}</p>
          <div className="mt-3 rounded-control bg-primary-50 px-4 py-3">
            <p className="text-micro font-bold text-primary-600">정답 해석</p>
            {analyzing ? <p className="text-caption text-neutral-600 mt-1 inline-flex items-center gap-1"><Loader2 size={13} className="animate-spin" /> 문장을 분석하고 있어요</p>
              : cur.translation ? <p className="text-section font-bold text-primary-600 mt-0.5 leading-relaxed">{cur.translation}</p>
              : <p className="text-caption text-neutral-600 mt-1">{err || '정답 해석이 아직 없어요.'}</p>}
          </div>
        </Card>
        {ai && ai.missed.length > 0 && (
          <LabeledCard label="놓친 부분">
            <ul className="space-y-2">
              {ai.missed.map((m, i) => (
                <li key={i} className="text-body text-neutral-800 leading-relaxed"><span className="font-bold">{m.part}</span>{m.note ? ` ${m.note}` : ''}</li>
              ))}
            </ul>
          </LabeledCard>
        )}
        {ai && ai.parts.length > 0 ? (
          <LabeledCard label="문장 구조 한눈에 보기">
            <div className="space-y-2">
              {ai.parts.map((p, i) => (
                <div key={i} className="flex items-start gap-2">
                  <span className="shrink-0 rounded-lg bg-primary-100 text-primary-600 text-micro font-bold px-2 py-1">{p.label}</span>
                  <span className="text-body text-neutral-900 leading-relaxed break-words min-w-0">{p.text}</span>
                </div>
              ))}
            </div>
          </LabeledCard>
        ) : cur.structure && <LabeledCard label="문장 구조 한눈에 보기"><MathText text={cur.structure} /></LabeledCard>}
        {cur.grammar && <LabeledCard label="핵심 문법"><MathText text={cur.grammar} /></LabeledCard>}
        {cur.vocab && <LabeledCard label="단어"><MathText text={cur.vocab} /></LabeledCard>}
        <BriefCards brief={cur.brief} loading={briefLoading} />
        {ai ? (
          <>
            <button onClick={() => grade(aiCorrect)} disabled={saving || analyzing || aiLoading} className="w-full rounded-control py-3.5 bg-primary-600 text-white text-section font-bold disabled:opacity-50">{nextLabel}</button>
            <button onClick={() => setOverride(!aiCorrect)} disabled={saving} className="block mx-auto text-caption text-primary-600 underline">{aiCorrect ? '다시 볼게요' : '맞은 걸로 할게요'}</button>
          </>
        ) : (
          <div className="flex gap-2">
            <button onClick={() => grade(false)} disabled={saving || analyzing || aiLoading} className="flex-1 rounded-control py-3.5 bg-primary-100 text-primary-800 text-section font-bold disabled:opacity-50">다시 볼게요</button>
            <button onClick={() => grade(true)} disabled={saving || analyzing || aiLoading} className="flex-1 rounded-control py-3.5 bg-primary-600 text-white text-section font-bold disabled:opacity-50">{idx === items.length - 1 ? finishLabel : '맞았어요 · 다음 문장'}</button>
          </div>
          )}
        {!aiCorrect && ai ? <p className="text-micro text-neutral-500 text-center">다시 볼 문장은 내일 복습에 다시 나와요.</p> : !ai && <p className="text-micro text-neutral-500 text-center">다시 볼게요를 누르면 내일 복습에 다시 나와요.</p>}
        {prevLink}
      </div>
    );
  }

  // 해석 입력 (WF 15)
  return (
    <div className="space-y-3">
      {head}
      <Card>
        <p className="text-caption text-neutral-600 mb-1.5">문장을 자연스럽게 해석해 보세요</p>
        <p className="text-section font-bold text-neutral-900 leading-snug break-words">{cur.sentence}</p>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2">내 해석</p>
        <textarea aria-label="내 해석" rows={3} value={input} onChange={e => setInput(e.target.value)} placeholder="해석을 입력해 주세요"
          className="w-full rounded-control border border-transparent bg-neutral-100 px-4 py-3 text-section text-neutral-900 outline-none focus:border-primary-400 resize-y" />
        <p className="text-micro text-neutral-600 mt-2">주어·동사·수식어를 빠짐없이 살펴봐요.</p>
      </Card>
      <PrimaryButton onClick={check} disabled={!input.trim()}>해석 확인</PrimaryButton>
    </div>
  );
}
