import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ChevronLeft, ChevronRight, BookMarked, Quote, Languages, Loader2 } from 'lucide-react';

// 오늘의 편입 교양 플래시카드 덱 — 배경지식·속담·숙어를 한 덱에서 좌우로 넘겨본다.
//  내용을 바로 보여주고(체크리스트 아님), 카드를 스와이프/화살표로 넘긴다. 날짜 기반(전원 동일).
function kstDay() { return Math.floor((Date.now() + 9 * 3600 * 1000) / 86400000); }

type Card =
  | { kind: 'bg'; category: string; title_ko: string; title_en: string; summary: string; keywords: string }
  | { kind: 'proverb' | 'idiom'; en: string; literal: string; meaning: string; theme: string };

export function TodayDeck() {
  const [cards, setCards] = useState<Card[]>([]);
  const [i, setI] = useState(0);
  const [loading, setLoading] = useState(true);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const day = kstDay();
      const [{ data: bg }, { data: pv }, { data: id }] = await Promise.all([
        supabase.from('daily_backgrounds').select('category,title_ko,title_en,summary,keywords').eq('id', (day % 34) + 1).maybeSingle(),
        supabase.from('daily_proverbs').select('en,literal,meaning,theme').eq('id', (day % 40) + 1).maybeSingle(),
        supabase.from('daily_idioms').select('en,literal,meaning,theme').eq('id', (day % 40) + 1).maybeSingle(),
      ]);
      const list: Card[] = [];
      if (bg) list.push({ kind: 'bg', ...(bg as Omit<Extract<Card, { kind: 'bg' }>, 'kind'>) });
      if (pv) list.push({ kind: 'proverb', ...(pv as { en: string; literal: string; meaning: string; theme: string }) });
      if (id) list.push({ kind: 'idiom', ...(id as { en: string; literal: string; meaning: string; theme: string }) });
      setCards(list);
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="rounded-2xl border border-line bg-primary-100 p-5 flex justify-center"><Loader2 size={20} className="animate-spin text-neutral-500" /></div>;
  if (!cards.length) return null;

  const go = (d: number) => setI(v => Math.min(cards.length - 1, Math.max(0, v + d)));
  const c = cards[i];

  return (
    <div
      className="rounded-2xl border border-line bg-paper p-5 shadow-sm select-none"
      onTouchStart={e => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (dx < -40) go(1); else if (dx > 40) go(-1);
        touchX.current = null;
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-body font-black inline-flex items-center gap-1.5 text-neutral-600">
          {c.kind === 'bg' ? <BookMarked size={16} className="text-primary-600" /> : c.kind === 'proverb' ? <Quote size={16} className="text-primary-600" /> : <Languages size={16} className="text-primary-600" />}
          {c.kind === 'bg' ? '오늘의 편입 배경지식' : c.kind === 'proverb' ? '오늘의 편입 속담' : '오늘의 편입 숙어'}
        </h2>
        <div className="flex items-center gap-1">
          <button onClick={() => go(-1)} disabled={i === 0} aria-label="이전" className="p-1 rounded-lg text-neutral-600 disabled:opacity-30 hover:bg-paper/60"><ChevronLeft size={18} /></button>
          <span className="text-micro font-bold text-neutral-600 tabular-nums">{i + 1}/{cards.length}</span>
          <button onClick={() => go(1)} disabled={i === cards.length - 1} aria-label="다음" className="p-1 rounded-lg text-neutral-600 disabled:opacity-30 hover:bg-paper/60"><ChevronRight size={18} /></button>
        </div>
      </div>

      {c.kind === 'bg' ? (
        <div>
          <span className="inline-block text-micro font-bold text-[#3f6487] bg-info-soft rounded-full px-2.5 py-0.5 mb-2">{c.category}</span>
          <p className="text-section font-black leading-snug text-[#23384a]">{c.title_ko}</p>
          <p className="text-micro mt-0.5 font-semibold italic text-neutral-600">{c.title_en}</p>
          <p className="mt-2.5 text-body text-[#2d4254] leading-relaxed">{c.summary}</p>
          {!!c.keywords && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {c.keywords.split(',').map(k => k.trim()).filter(Boolean).map(k => (
                <span key={k} className="text-micro font-semibold text-neutral-800 bg-paper/70 border border-line rounded-full px-2 py-0.5">{k}</span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div>
          <p className="text-screen font-black text-neutral-800 leading-snug" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>{c.en}</p>
          <p className="text-caption text-neutral-600 mt-1">{c.literal}</p>
          <div className="mt-3 rounded-xl bg-paper/60 border border-line p-3">
            <p className="text-micro font-extrabold text-primary-600 mb-0.5">💡 {c.kind === 'proverb' ? '비유적 의미' : '실제 뜻'}</p>
            <p className="text-body text-neutral-800 leading-relaxed">{c.meaning}</p>
          </div>
          {!!c.theme && <p className="text-micro text-neutral-600 mt-2">🔗 {c.theme}</p>}
        </div>
      )}

      <div className="flex justify-center gap-1.5 mt-4">
        {cards.map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-5 bg-primary-600' : 'w-1.5 bg-primary-200'}`} />)}
      </div>
    </div>
  );
}
