import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { Loader2, RotateCcw, Check, X, Eye, Volume2, Image as ImageIcon } from 'lucide-react';
import { fetchWordImage } from '@/lib/wordImage';
import { speakEn } from '@/lib/reviewStats';

// 단어장 복습(카드): 본인이 등록한 단어를 등록(또는 마지막 복습) 3일 후 카드로 다시 보여준다.
// 카드를 뒤집어 뜻을 확인하고, 외웠으면 졸업(learned), 아직이면 3일 뒤 다시 뜬다.

const DAY = 24 * 60 * 60 * 1000;

interface Card {
  id: string; en: string; ko: string; example?: string | null;
  wrong_count: number; attempt_count: number; created_at: string; reviewed_at?: string | null; learned: boolean;
}

export function VocabReview() {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<Card[]>([]);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [doneCount, setDoneCount] = useState(0);

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    const { data } = await supabase.from('vocabulary')
      .select('id, en, ko, example, wrong_count, attempt_count, created_at, reviewed_at, learned')
      .eq('user_id', profile.id)
      .eq('learned', false)
      .order('created_at', { ascending: true })
      .limit(500);
    const due = ((data || []) as Card[]).filter(r => {
      const base = r.reviewed_at ? new Date(r.reviewed_at).getTime() : new Date(r.created_at).getTime();
      return Date.now() - base >= 3 * DAY;
    });
    setCards(due);
    setIdx(0); setFlipped(false); setDoneCount(0);
    setLoading(false);
  }, [profile?.id]);
  useEffect(() => { load(); }, [load]);

  const cur = cards[idx];

  // 발음 듣기 — 사람 발음 우선(공용 speakEn)
  const speak = speakEn;

  // 그림으로 외우기 — 카드가 바뀌면 초기화, 열면 Openverse(CC 이미지)에서 단어 이미지를 찾아 표시
  const [imgOpen, setImgOpen] = useState(false);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgErr, setImgErr] = useState('');
  useEffect(() => { setImgOpen(false); setImgUrl(null); setImgErr(''); }, [idx, cards]);
  async function toggleImg() {
    const next = !imgOpen; setImgOpen(next);
    if (!next || imgUrl || imgLoading || !cur) return;
    setImgLoading(true); setImgErr('');
    const u = await fetchWordImage(cur.en);
    if (u) setImgUrl(u); else setImgErr('맞는 그림을 못 찾았어요.');
    setImgLoading(false);
  }

  async function grade(known: boolean) {
    if (!cur || saving) return;
    setSaving(true);
    const patch = known
      ? { learned: true, attempt_count: cur.attempt_count + 1, reviewed_at: new Date().toISOString() }
      : { wrong_count: cur.wrong_count + 1, attempt_count: cur.attempt_count + 1, reviewed_at: new Date().toISOString() };
    await supabase.from('vocabulary').update(patch).eq('id', cur.id);
    setSaving(false);
    setDoneCount(c => c + 1);
    setFlipped(false);
    setIdx(i => i + 1);
  }

  // 스와이프: 왼쪽=아직(못외움), 오른쪽=외웠어요. 탭(거의 안 움직임)=뒤집기.
  const [drag, setDrag] = useState(0);
  const startX = useRef<number | null>(null);
  const dragRef = useRef(0);
  const moved = useRef(false);
  const SWIPE = 90;
  function onDown(e: React.PointerEvent) {
    if (saving) return;
    startX.current = e.clientX; dragRef.current = 0; moved.current = false;
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  function onMove(e: React.PointerEvent) {
    if (startX.current == null) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) > 6) moved.current = true;
    dragRef.current = dx; setDrag(dx);
  }
  function onUp() {
    if (startX.current == null) return;
    const dx = dragRef.current;
    startX.current = null; dragRef.current = 0;
    setDrag(0);
    if (Math.abs(dx) > SWIPE) { grade(dx > 0); return; }
    if (!moved.current) setFlipped(f => !f);
  }

  if (loading) {
    return <div className="flex items-center justify-center py-16 text-neutral-500"><Loader2 className="animate-spin mr-2" size={18} /> 불러오고 있어요</div>;
  }

  if (!cur) {
    return (
      <div className="rounded-2xl border border-primary-100 bg-paper p-8 text-center">
                <p className="text-section font-bold text-neutral-600">
          {doneCount > 0 ? '오늘 단어 복습을 마쳤어요' : '지금 복습할 단어가 없어요'}
        </p>
        <p className="text-caption text-neutral-500 mt-1.5 leading-relaxed">
          단어를 등록하면 <b className="text-primary-600">3일 뒤</b>에 여기로 다시 나와요.
        </p>
        {doneCount > 0 && (
          <button onClick={load} className="mt-4 text-micro font-bold text-primary-600 hover:text-primary-700 inline-flex items-center gap-1">
            <RotateCcw size={13} /> 새로고침
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      {/* 오늘 복습할 단어 — 프로토 WF19 보라 히어로 헤더 */}
      <div className="rounded-2xl p-3.5 mb-3 bg-primary-700 text-white flex items-end justify-between">
        <div>
          <p className="text-micro opacity-90">오늘 복습할 단어 <span className="opacity-75">· {idx + 1}/{cards.length}{doneCount > 0 ? ` · 완료 ${doneCount}` : ''}</span></p>
          <p className="text-screen font-black leading-tight mt-0.5">{cards.length}개</p>
        </div>
        <button onClick={load} className="text-micro font-bold bg-paper/20 hover:bg-paper/30 rounded-full px-2.5 py-1 inline-flex items-center gap-1 transition-colors"><RotateCcw size={11} /> SRS</button>
      </div>

      {/* 카드 (스와이프: ← 아직 / 외웠어요 →, 탭=뒤집기) */}
      <div className="relative select-none">
        {drag < -30 && (
          <div className="absolute inset-0 z-10 flex items-center justify-start pl-6 pointer-events-none">
            <span className="text-danger font-extrabold text-section border-2 border-danger rounded-lg px-2 py-1 -rotate-[8deg] bg-paper/70">아직</span>
          </div>
        )}
        {drag > 30 && (
          <div className="absolute inset-0 z-10 flex items-center justify-end pr-6 pointer-events-none">
            <span className="text-primary-600 font-extrabold text-section border-2 border-primary-500 rounded-lg px-2 py-1 rotate-[8deg] bg-paper/70">외웠어요</span>
          </div>
        )}
        <div
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          style={{ transform: `translateX(${drag}px) rotate(${drag * 0.03}deg)`, transition: startX.current == null ? 'transform .18s ease' : 'none', touchAction: 'pan-y' }}
          className="relative overflow-hidden w-full min-h-[190px] rounded-2xl border border-primary-100 bg-paper p-6 flex flex-col items-center justify-center text-center cursor-grab active:cursor-grabbing"
        >
          {/* 카드 배경 이미지 (그림으로 외우기 켜면 텍스트 뒤에 깔림) */}
          {imgOpen && imgUrl && (
            <>
              <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: `url(${imgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
              <div className="absolute inset-0 pointer-events-none bg-paper/72" />
            </>
          )}
          <div className="relative z-10 flex flex-col items-center">
            {!flipped ? (
              <>
                <span className="text-screen font-extrabold text-neutral-800 break-words">{cur.en}</span>
                <span className="mt-3 text-micro text-neutral-600 inline-flex items-center gap-1"><Eye size={12} /> 탭해서 뜻 보기 · 좌우로 밀어서 채점</span>
                {cur.wrong_count > 0 && <span className="mt-1 text-micro text-danger font-semibold">틀린 적 {cur.wrong_count}회</span>}
              </>
            ) : (
              <>
                <span className="text-section text-neutral-600">{cur.en}</span>
                <span className="mt-1.5 text-screen font-extrabold text-primary-600 break-words">{cur.ko}</span>
                {cur.example && <span className="mt-2.5 text-caption text-neutral-800 italic break-words">{cur.example}</span>}
              </>
            )}
          </div>
        </div>
      </div>

      {/* 보조 도구: 발음 듣기 · 그림으로 외우기 (카드 밖이라 스와이프와 안 겹침) */}
      <div className="flex items-center gap-1.5 mt-2.5">
        <button onClick={() => cur && speak(cur.en)}
          className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2.5 py-1.5 border border-primary-100 bg-paper text-neutral-600 hover:border-primary-400 hover:text-primary-600">
          <Volume2 size={14} /> 발음 듣기
        </button>
        <button onClick={toggleImg}
          className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2.5 py-1.5 border transition-colors ${imgOpen ? 'text-[#2f7bb3] border-[#bcdcef] bg-neutral-100' : 'border-primary-100 bg-paper text-neutral-600 hover:text-[#2f7bb3]'}`}>
          <ImageIcon size={14} /> 그림으로 외우기
        </button>
      </div>
      {imgOpen && (imgLoading || imgErr) && (
        <p className="mt-1.5 text-micro text-center">
          {imgLoading
            ? <span className="inline-flex items-center gap-1 text-[#2f7bb3]"><Loader2 size={12} className="animate-spin" /> 그림을 찾고 있어요</span>
            : <span className="text-danger">{imgErr}</span>}
        </p>
      )}

      {/* 채점 */}
      <div className="flex gap-2 mt-3">
        <button
          onClick={() => grade(false)}
          disabled={saving}
          className="flex-1 flex items-center justify-center gap-1.5 py-3 rounded-xl border border-danger-soft bg-danger-soft text-danger text-caption font-bold hover:bg-danger-soft disabled:opacity-50"
        >
          <X size={16} /> 아직
        </button>
        <button
          onClick={() => grade(true)}
          disabled={saving}
          className="flex-1 flex items-center justify-center gap-1.5 py-3 rounded-xl bg-primary-600 text-white text-caption font-bold hover:bg-primary-700 disabled:opacity-50"
        >
          <Check size={16} /> 외웠어요
        </button>
      </div>
      <p className="text-micro text-neutral-500 text-center mt-2">카드를 <b className="text-danger">왼쪽=아직</b> · <b className="text-primary-600">오른쪽=외웠어요</b>로 밀어도 돼요. (버튼도 가능)</p>
    </div>
  );
}
