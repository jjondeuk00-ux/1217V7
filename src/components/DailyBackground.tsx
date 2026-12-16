import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { BookMarked, Shuffle, CalendarDays, Loader2 } from 'lucide-react';

// 오늘의 편입 배경지식 — 홈 오늘 탭에서 속담 옆에. 34개 주제를 날짜에 따라 하루 하나씩(전원 동일).
//  편입 독해는 배경지식 지문이 많아, 주제의 큰 흐름과 핵심 영어 키워드를 미리 훑어두면 독해가 빨라진다.
interface Bg { id: number; category: string; title_ko: string; title_en: string; summary: string; keywords: string }
const TOTAL = 34;
function kstDay() { return Math.floor((Date.now() + 9 * 3600 * 1000) / 86400000); }
function todayId() { return (kstDay() % TOTAL) + 1; }

export function DailyBackground() {
  const [item, setItem] = useState<Bg | null>(null);
  const [loading, setLoading] = useState(true);
  const [browsing, setBrowsing] = useState(false);

  async function load(id: number, isBrowse: boolean) {
    setLoading(true);
    const { data } = await supabase.from('daily_backgrounds').select('*').eq('id', id).maybeSingle();
    setItem((data as Bg) ?? null); setLoading(false); setBrowsing(isBrowse);
  }
  useEffect(() => { load(todayId(), false); }, []);

  function shuffle() {
    let id = todayId();
    for (let i = 0; i < 6 && id === (item?.id ?? -1); i++) id = Math.floor(Math.random() * TOTAL) + 1;
    if (id === item?.id) id = (id % TOTAL) + 1;
    load(id, id !== todayId());
  }

  const keywords = (item?.keywords || '').split(',').map(k => k.trim()).filter(Boolean);

  return (
    <div className="rounded-2xl border border-[#eee7f8] bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <h2 className="text-[16px] font-black text-[#30253f] inline-flex items-center gap-1.5">
          <BookMarked size={16} className="text-[#734db8]" /> 오늘의 편입 배경지식
        </h2>
        <button onClick={shuffle} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6f6a80] bg-white/70 border border-[#eee7f8] rounded-lg px-2 py-1 hover:border-[#9fbdd6]">
          <Shuffle size={12} /> 랜덤
        </button>
      </div>

      {browsing && (
        <button onClick={() => load(todayId(), false)}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6f6a80] hover:text-[#30253f] mb-2">
          <CalendarDays size={12} /> 오늘 것으로
        </button>
      )}

      {loading || !item ? (
        <div className="py-8 flex justify-center"><Loader2 size={20} className="animate-spin text-[#9fbdd6]" /></div>
      ) : (
        <div>
          <span className="inline-block text-[11px] font-bold text-[#3f6487] bg-[#dce7f1] rounded-full px-2.5 py-0.5 mb-2.5">{item.category}</span>
          <p className="text-[18px] sm:text-[20px] font-black leading-snug text-[#23384a] tracking-tight">{item.title_ko}</p>
          <p className="text-[13px] mt-0.5 font-semibold" style={{ fontFamily: "'Noto Sans KR', sans-serif", color: '#6f6a80' }}>{item.title_en}</p>

          <p className="mt-3 text-[14px] text-[#2d4254] leading-relaxed">{item.summary}</p>

          {keywords.length > 0 && (
            <div className="mt-3">
              <p className="text-[11px] font-extrabold text-[#734db8] mb-1.5">핵심 키워드</p>
              <div className="flex flex-wrap gap-1.5">
                {keywords.map(k => (
                  <span key={k} className="text-[12px] font-semibold text-[#30253f] bg-white/70 border border-[#eee7f8] rounded-full px-2.5 py-0.5">{k}</span>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#86a0b7] mt-3">편입 독해는 배경지식 지문이 많아요. 주제의 큰 흐름과 영어 키워드를 미리 알아두면 지문이 훨씬 빨리 읽혀요.</p>
        </div>
      )}
    </div>
  );
}
