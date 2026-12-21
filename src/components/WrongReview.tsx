import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Loader2, Check, ArrowRight, AlertTriangle } from 'lucide-react';

// 전날 오답 교정 복습 — 최근 오답(notes)을 '문제 요약 + 교정 핵심(알아야 할 것/주의)'으로 보여준다.
//  '이해했어'를 누를 때까지(understood_at) 다음날에도 계속 뜬다(carry-over). 교정 brief는 AI 1회 생성 후 캐시.
type Brief = { must_know: string; caution: string };
interface Item { id: string; problem: string; back: string; area: string; brief?: Brief | null }

export function WrongReview() {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [idx, setIdx] = useState(0);
  const [briefLoading, setBriefLoading] = useState(false);
  const [done, setDone] = useState(0);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const { data } = await supabase.from('notes')
      .select('id, problem_text, one_line, causes, area, brief, created_at')
      .eq('user_id', uid).is('understood_at', null).gte('created_at', since)
      .order('created_at', { ascending: false }).limit(12);
    const list: Item[] = ((data || []) as { id: string; problem_text: string | null; one_line: string | null; causes: string[] | null; area: string | null; brief: Brief | null }[])
      .filter(r => (r.problem_text || '').trim())
      .map(r => ({
        id: r.id,
        problem: String(r.problem_text).trim(),
        back: [r.one_line, Array.isArray(r.causes) && r.causes.length ? `오류유형: ${r.causes.join(', ')}` : ''].filter(Boolean).join(' / ') || '(해설 없음)',
        area: r.area || '오답',
        brief: r.brief ?? null,
      }));
    setItems(list); setIdx(0); setDone(0); setLoading(false);
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const cur = items[idx];

  // 카드가 바뀔 때 brief 없으면 AI로 1회 생성 → 상태 반영 + notes.brief 캐시.
  useEffect(() => {
    const c = items[idx];
    if (!c || c.brief) return;
    let cancelled = false;
    (async () => {
      setBriefLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke('review-brief', {
          body: { kind: 'note', front: c.problem.slice(0, 1500), back: c.back },
        });
        const d = data as { must_know?: string; caution?: string } | null;
        if (!cancelled && !error && d && (d.must_know || d.caution)) {
          const brief: Brief = { must_know: d.must_know || '', caution: d.caution || '' };
          setItems(prev => prev.map((it, k) => (k === idx ? { ...it, brief } : it)));
          supabase.from('notes').update({ brief }).eq('id', c.id);
        }
      } finally {
        if (!cancelled) setBriefLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [idx, items]);

  async function understood() {
    if (!cur || saving) return;
    setSaving(true);
    await supabase.from('notes').update({ understood_at: new Date().toISOString() }).eq('id', cur.id);
    setSaving(false); setDone(d => d + 1); setIdx(i => i + 1);
  }

  if (loading) return null;
  if (!items.length || idx >= items.length) {
    if (done === 0) return null;
    return (
      <div className="rounded-3xl border border-primary-200 bg-neutral-50 p-4 text-center">
        <p className="text-caption font-extrabold text-primary-800">전날 오답 교정 {done}개 확인 완료 👍</p>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-primary-100 bg-paper p-5 shadow-sm">
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-caption font-extrabold text-primary-600 inline-flex items-center gap-1.5"><AlertTriangle size={14} /> 전날 오답 교정 <span className="text-micro font-medium text-primary-700">{idx + 1} / {items.length}</span></p>
        <span className="text-micro font-bold text-primary-700 bg-primary-100 rounded-full px-2 py-0.5">{cur.area}</span>
      </div>

      <p className="text-caption text-neutral-800 leading-relaxed whitespace-pre-wrap bg-neutral-50 rounded-xl px-3 py-2.5 mb-2.5">
        {cur.problem.slice(0, 220)}{cur.problem.length > 220 ? '…' : ''}
      </p>

      {briefLoading && !cur.brief ? (
        <p className="text-micro text-neutral-500 inline-flex items-center gap-1 mb-2"><Loader2 size={11} className="animate-spin" /> 교정 포인트 뽑는 중…</p>
      ) : cur.brief ? (
        <div className="space-y-1.5 mb-3">
          <div className="rounded-xl bg-primary-100 border border-primary-200 px-3 py-2"><p className="text-micro leading-snug text-neutral-800"><b className="text-primary-800">✅ 알아야 할 것</b> · {cur.brief.must_know}</p></div>
          <div className="rounded-xl bg-primary-100 border border-primary-100 px-3 py-2"><p className="text-micro leading-snug text-neutral-800"><b className="text-primary-600">⚠️ 주의</b> · {cur.brief.caution}</p></div>
        </div>
      ) : null}

      <div className="flex gap-2">
        <button onClick={() => setIdx(i => i + 1)} disabled={saving}
          className="flex-1 py-2.5 rounded-xl border border-line bg-paper text-neutral-500 text-caption font-bold hover:bg-primary-100 disabled:opacity-50 inline-flex items-center justify-center gap-1">
          <ArrowRight size={14} /> 아직 (내일 또)
        </button>
        <button onClick={understood} disabled={saving}
          className="flex-1 py-2.5 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-600 disabled:opacity-50 inline-flex items-center justify-center gap-1">
          <Check size={15} /> 이해했어
        </button>
      </div>
    </div>
  );
}
