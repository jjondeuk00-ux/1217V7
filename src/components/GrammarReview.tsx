import { emitGrape } from '@/lib/grapeEvents';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { RotateCcw } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { DrillHeader, ProgressBar, Card, PrimaryButton, Loading } from '@/components/ReviewUI';

// 문법 복습 = 내가 틀린 문법 문제에서 나온 '개념'을 요약 카드로 다시 보기 (퀴즈 아님).
//  오답노트(area=문법)의 문제·내 생각·교정을 grammar-ox(mode:'concepts')에 보내 개념별로 묶은 요약을 받아요.
//  카드: 개념 이름 · 핵심 규칙 · 틀린 문장→고친 문장 · 내가 헷갈린 점 · 출처 문제. 다 보면 포도알 +1(하루 1번).
interface Concept { title: string; rule: string; wrong: string; right: string; trap: string; items: string[] }
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const isOx = (n: Note) => /^\[(O\/X|문법 퀴즈)\]/.test(n.problem_text || '');

export function GrammarReview({ notes, count = 6, onDone, onBack, doneLabel = '오늘 복습 끝내기' }: { notes?: Note[]; count?: number; onDone?: () => void; onBack?: () => void; doneLabel?: string }) {
  const { profile } = useAuth();
  const myId = profile?.id;
  // 틀린 문법 문제: 아직 이해 표시 안 한 것 → 최근 것 순, O/X 퀴즈에서 틀린 건 뒤로
  const pool = useMemo(() => {
    const g = (notes || []).filter(n => n.area === '문법' && ((n.problem_text || '').trim() || (n.one_line || '').trim()));
    const open = (n: Note) => !(n as Note & { understood_at?: string | null }).understood_at && !n.corrected_at;
    const byNew = (a: Note, b: Note) => (a.created_at < b.created_at ? 1 : -1);
    return [...g.filter(n => !isOx(n) && open(n)).sort(byNew), ...g.filter(n => !isOx(n) && !open(n)).sort(byNew), ...g.filter(isOx).sort(byNew)].slice(0, 12);
  }, [notes]);
  const byId = useMemo(() => new Map(pool.map(n => [n.id, n])), [pool]);
  const [cards, setCards] = useState<Concept[]>([]);
  const [order, setOrder] = useState<number[]>([]);
  const [pos, setPos] = useState(0);
  const [again, setAgain] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [total, setTotal] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);

  const gen = useCallback(async (force = false) => {
    if (!myId) return;
    setErr(''); setFinished(false); setPos(0); setAgain(new Set());
    if (!pool.length) { setCards([]); setOrder([]); setLoading(false); return; }
    setLoading(true);
    const cacheKey = `kkojib_gcon_${myId}_${kstToday()}_${pool.map(n => n.id.slice(0, 6)).join('')}`;
    if (!force) {
      try { const c = JSON.parse(localStorage.getItem(cacheKey) || 'null') as Concept[] | null; if (Array.isArray(c) && c.length) { setCards(c); setOrder(c.map((_, i) => i)); setLoading(false); return; } } catch { /* */ }
    }
    const items = pool.map(n => {
      const f = (n.fields || {}) as Record<string, string>;
      const src = [n.source, n.source_page ? (/^\d+$/.test(n.source_page) ? `${n.source_page}번` : n.source_page) : ''].filter(Boolean).join(' ');
      return { id: n.id, problem: (n.problem_text || '').replace(/^\[(O\/X|문법 퀴즈)\]\s*(다음 문장은 어법상 맞을까요\?\s*)?/, ''), my: f.thought || f.my_thought || f.my_pick || '', fix: [n.one_line, f.correction, f.fixed, f.answer ? `정답 ${f.answer}` : ''].filter(Boolean).join(' / '), source: src };
    });
    const { data, error } = await supabase.functions.invoke('grammar-ox', { body: { mode: 'concepts', items } });
    setLoading(false);
    const list = (data as { concepts?: Concept[] } | null)?.concepts;
    if (error || !Array.isArray(list) || !list.length) { setErr('개념 요약을 만들지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    const use = list.slice(0, Math.max(1, Math.min(6, count)));
    try {
      localStorage.setItem(cacheKey, JSON.stringify(use));
      for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('kkojib_gcon_') && k.includes(myId) && k !== cacheKey) localStorage.removeItem(k); }
    } catch { /* */ }
    setCards(use); setOrder(use.map((_, i) => i));
  }, [myId, pool, count]);
  useEffect(() => { gen(); }, [gen]);

  useEffect(() => { supabase.from('user_points').select('points').eq('user_id', myId || '').maybeSingle().then(({ data }) => setTotal((data as { points?: number } | null)?.points ?? 0)); }, [myId]);

  async function finish() {
    const doneKey = `kkojib_gox_done_${myId}_${kstToday()}`;
    let already = false; try { already = !!localStorage.getItem(doneKey); } catch { /* */ }
    if (!already) {
      const { data } = await supabase.rpc('award_review_points', { p_delta: 1, p_source: 'mission_grammar' });
      if (typeof data === 'number') setTotal(data);
      emitGrape(data, '문법 복습을 끝내서');
      try { localStorage.setItem(doneKey, JSON.stringify({ concepts: cards.length })); } catch { /* */ }
    }
    setFinished(true);
  }
  const ok = () => { if (pos + 1 >= order.length) finish(); else setPos(p => p + 1); };
  const later = () => {
    const ci = order[pos];
    if (again.has(ci)) { ok(); return; } // 한 번만 뒤로 보내요
    setAgain(s => new Set(s).add(ci)); setOrder(o => [...o, ci]); setPos(p => p + 1);
  };

  const title = <DrillHeader title="문법 복습" onBack={onBack} sub={cards.length && !finished ? `${Math.min(pos + 1, order.length)} / ${order.length} · 내가 틀린 문제에서 나온 문법 개념이에요` : '내가 틀린 문제에서 나온 문법 개념을 요약해서 보여 드려요'} />;

  if (loading) return <div className="space-y-3">{title}<Loading text="틀린 문법 문제에서 개념을 뽑아 요약하고 있어요" /></div>;
  if (!pool.length) {
    return (
      <div className="space-y-3">{title}
        <EmptyState title="아직 틀린 문법 문제가 없어요" desc="기출 채점이나 오답노트에서 문법 문제를 틀리면, 그 문제에 나온 개념을 요약해서 여기서 복습해요." />
        {onDone && <PrimaryButton className="!rounded-card !min-h-action py-3.5" onClick={onDone}>{doneLabel}</PrimaryButton>}
      </div>
    );
  }
  if (err) {
    return (
      <div className="space-y-3">{title}
        <Card className="text-center py-6">
          <p className="text-body font-bold text-neutral-800">{err}</p>
          <button onClick={() => gen(true)} className="mt-3 inline-flex items-center gap-1 px-4 py-2.5 rounded-control bg-primary-600 text-white text-caption font-bold"><RotateCcw size={14} /> 다시 시도</button>
        </Card>
      </div>
    );
  }
  if (finished) {
    return (
      <div className="space-y-3">{title}
        <Card className="text-center py-8">
          <p className="text-section font-bold text-success">오늘 문법 복습을 마쳤어요</p>
          <p className="text-caption text-neutral-600 mt-1">틀린 문제 {pool.length}개에서 나온 개념 {cards.length}개를 다시 봤어요 · 포도알 {total ?? 0}개</p>
        </Card>
        <div className="space-y-1.5">
          {cards.map((c, i) => <p key={i} className="text-caption text-neutral-800 px-1"><b className="text-primary-600">{c.title}</b> · {c.rule.split(/(?<=[.요다])\s/)[0]}</p>)}
        </div>
        {onDone && <PrimaryButton className="!rounded-card !min-h-action py-3.5" onClick={onDone}>{doneLabel}</PrimaryButton>}
      </div>
    );
  }

  const c = cards[order[pos]];
  const srcNotes = (c?.items || []).map(id => byId.get(id)).filter(Boolean) as Note[];
  return (
    <div className="space-y-3">
      {title}
      <ProgressBar value={pos + 1} total={order.length} />
      <Card>
        <span className="inline-block text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-1">{c.title}</span>
        <p className="text-section text-neutral-900 leading-relaxed mt-2.5">{c.rule}</p>
        {(c.wrong || c.right) && (
          <div className="mt-3 rounded-control bg-neutral-100 px-3.5 py-3 space-y-1.5">
            {c.wrong && <p className="text-body leading-relaxed"><span className="font-bold text-danger mr-1.5">×</span><span className="text-neutral-600 line-through decoration-danger/60">{c.wrong}</span></p>}
            {c.right && <p className="text-body leading-relaxed"><span className="font-bold text-success mr-1.5">○</span><span className="text-neutral-900">{c.right}</span></p>}
          </div>
        )}
      </Card>
      {c.trap && (
        <div className="rounded-2xl bg-primary-100 px-4 py-3.5">
          <p className="text-caption font-bold text-primary-600">내가 헷갈린 점</p>
          <p className="text-body text-neutral-800 leading-relaxed mt-0.5">{c.trap}</p>
        </div>
      )}
      {srcNotes.length > 0 && (
        <div className="rounded-2xl bg-paper px-4 py-3">
          <p className="text-caption font-bold text-neutral-600 mb-1">이 개념이 나온 내 오답 {srcNotes.length}개</p>
          {srcNotes.slice(0, 3).map(n => (
            <p key={n.id} className="text-caption text-neutral-800 leading-relaxed truncate">· {[n.source, n.source_page ? (/^\d+$/.test(n.source_page) ? `${n.source_page}번` : n.source_page) : ''].filter(Boolean).join(' ') || '오답노트'} — {(n.problem_text || n.one_line || '').replace(/^\[(O\/X|문법 퀴즈)\]\s*(다음 문장은 어법상 맞을까요\?\s*)?/, '').slice(0, 70)}</p>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={later} className="flex-1 min-h-action py-3.5 rounded-card bg-primary-100 text-primary-800 text-section font-bold">{again.has(order[pos]) ? '넘어가기' : '다시 볼래요'}</button>
        <button onClick={ok} className="flex-[1.4] min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold">{pos + 1 >= order.length ? '알겠어요 · 마치기' : '알겠어요'}</button>
      </div>
    </div>
  );
}
