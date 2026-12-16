import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Quote, Shuffle, CalendarDays, Loader2 } from 'lucide-react';

// 오늘의 편입 속담/숙어 — 홈에서 미니퀴즈 아래 크게. 날짜에 따라 속담↔숙어가 매일 교대(전원 동일).
//  주제/제목 추론·독해에서 비유·관용 표현으로 자주 나옴. 글자 그대로가 아니라 '실제 의미'가 핵심.
interface Item { id: number; en: string; literal: string; meaning: string; theme: string; category: string }
type Kind = 'proverb' | 'idiom';
const TOTAL = 40;
const TABLE: Record<Kind, string> = { proverb: 'daily_proverbs', idiom: 'daily_idioms' };

function kstDay() { return Math.floor((Date.now() + 9 * 3600 * 1000) / 86400000); }
function todayKind(): Kind { return kstDay() % 2 === 0 ? 'proverb' : 'idiom'; }
function todayId() { return (kstDay() % TOTAL) + 1; }

export function DailyProverb() {
  const [kind, setKind] = useState<Kind>(todayKind());
  const [item, setItem] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [browsing, setBrowsing] = useState(false);

  const load = useCallback(async (k: Kind, id: number, isBrowse: boolean) => {
    setLoading(true);
    const { data } = await supabase.from(TABLE[k]).select('*').eq('id', id).maybeSingle();
    setItem((data as Item) ?? null); setLoading(false); setBrowsing(isBrowse);
  }, []);

  useEffect(() => { load(todayKind(), todayId(), false); }, [load]);

  function pickKind(k: Kind) {
    setKind(k);
    const isBrowse = !(k === todayKind());
    load(k, todayId(), isBrowse);
  }
  function shuffle() {
    let id = todayId();
    for (let i = 0; i < 6 && id === (item?.id ?? -1); i++) id = Math.floor(Math.random() * TOTAL) + 1;
    if (id === item?.id) id = (id % TOTAL) + 1;
    load(kind, id, kind !== todayKind() || id !== todayId());
  }

  const isProv = kind === 'proverb';
  const title = isProv ? '오늘의 편입 속담' : '오늘의 편입 숙어';
  const meaningLabel = isProv ? '💡 비유적 의미' : '💡 실제 뜻';
  const themeLabel = isProv ? '🔗 편입 주제' : '🔗 쓰임';
  const tip = isProv
    ? '주제·제목 추론에서 비유적 선지로 자주 나와요. 글자 그대로가 아니라 비유적 의미로 지문 주제와 연결해 고르세요.'
    : '독해·어휘에서 관용 표현으로 자주 나와요. 문자 그대로가 아니라 실제 뜻으로 파악하세요.';

  return (
    <div className="rounded-2xl border border-line bg-paper p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <h2 className="text-section font-black text-neutral-600 inline-flex items-center gap-1.5">
          <Quote size={17} className="text-primary-600" /> {title}
        </h2>
        <div className="flex items-center gap-1.5">
          {/* 속담 / 숙어 전환 */}
          <div className="inline-flex bg-paper/70 border border-line rounded-lg p-0.5">
            {(['proverb', 'idiom'] as Kind[]).map(k => (
              <button key={k} onClick={() => pickKind(k)}
                className={`text-micro font-bold px-2 py-0.5 rounded-md transition-colors ${kind === k ? 'bg-primary-600 text-white' : 'text-neutral-600'}`}>
                {k === 'proverb' ? '속담' : '숙어'}{k === todayKind() ? '·오늘' : ''}
              </button>
            ))}
          </div>
          <button onClick={shuffle} className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 bg-paper/70 border border-line rounded-lg px-2 py-1 hover:border-neutral-500">
            <Shuffle size={12} /> 랜덤
          </button>
        </div>
      </div>

      {browsing && (
        <button onClick={() => { setKind(todayKind()); load(todayKind(), todayId(), false); }}
          className="inline-flex items-center gap-1 text-micro font-bold text-neutral-600 hover:text-neutral-600 mb-2">
          <CalendarDays size={12} /> 오늘 것으로
        </button>
      )}

      {loading || !item ? (
        <div className="py-8 flex justify-center"><Loader2 size={20} className="animate-spin text-neutral-500" /></div>
      ) : (
        <div>
          <span className="inline-block text-micro font-bold text-primary-600 bg-primary-100 rounded-full px-2.5 py-0.5 mb-2.5">{item.category}</span>
          <p className="text-screen sm:text-screen font-black leading-snug text-neutral-800 tracking-tight" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
            “{item.en}”
          </p>
          <p className="text-body text-neutral-600 mt-2 font-semibold">{item.literal}</p>

          <div className="mt-3 rounded-xl bg-paper/70 border border-line px-3.5 py-3">
            <p className="text-micro font-extrabold text-primary-600 mb-0.5">{meaningLabel}</p>
            <p className="text-body font-bold text-neutral-800 leading-relaxed">{item.meaning}</p>
          </div>

          {item.theme && (
            <div className="mt-2.5 flex items-start gap-1.5">
              <span className="text-micro font-bold text-neutral-600 shrink-0 mt-0.5">{themeLabel}</span>
              <p className="text-caption text-neutral-600 leading-relaxed">{item.theme}</p>
            </div>
          )}

          <p className="text-micro text-primary-700 mt-3">{tip}</p>
        </div>
      )}
    </div>
  );
}
