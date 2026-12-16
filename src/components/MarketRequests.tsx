import { useCallback, useEffect, useMemo, useState } from 'react';
import { Hand, Info, Check } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from '@/lib/toast';
import { SubHeader } from '@/components/SubHeader';
import { EmptyState } from '@/components/EmptyState';
import { LoadingCards } from '@/components/LoadingCards';
import { MARKET_CATEGORIES } from '@/components/Market';

// 마켓 · 필요한 자료 요청 (피그마 WF M9 목록 / M9b 작성 / M9c 멘토 참고)
// DB: market_requests / market_request_votes / market_items.request_id (migration 20261207180000_market_requests).
// 요청은 멘토에게 바로 가지 않아요. 멘토가 목록을 참고해 자료를 올리고, 판매 중이 되면 요청자·'나도 필요해요'를 누른 사람에게 알림이 가요.

export interface MarketRequest {
  id: string; category: string; title: string; body: string | null; school: string | null; status: 'open' | 'fulfilled';
  created_at: string; mine: boolean; vote_count: number; my_vote: boolean; items: { id: string; title: string }[]; my_item: boolean;
}
export interface RegisterPrefill { category: string; title: string; requestId: string }

const card = 'rounded-card bg-paper p-4';
const primaryBtn = 'w-full py-3.5 rounded-control bg-primary-600 text-white text-section font-bold disabled:opacity-50';
const catChip = (on: boolean) => `shrink-0 text-micro font-semibold px-2.5 py-1 rounded-lg ${on ? 'bg-primary-100 text-primary-800' : 'text-neutral-600'}`;

function useRequests() {
  const [rows, setRows] = useState<MarketRequest[] | null>(null);
  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc('market_request_list');
    if (error) { setRows([]); return; }
    setRows((data as MarketRequest[]) || []);
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { rows, setRows, reload };
}

function CatChips({ cat, setCat }: { cat: string; setCat: (c: string) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1 mb-3 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {['전체', ...MARKET_CATEGORIES].map((c) => <button key={c} onClick={() => setCat(c)} className={catChip(cat === c)}>{c}</button>)}
    </div>
  );
}

// M9 · 목록 (학생)
export function RequestsList({ onBack, onWrite, onOpenItem }: { onBack: () => void; onWrite: () => void; onOpenItem: (id: string) => void }) {
  const { rows, setRows } = useRequests();
  const [tab, setTab] = useState<'all' | 'mine'>('all');
  const [cat, setCat] = useState('전체');
  const [busy, setBusy] = useState('');
  const mineCount = (rows || []).filter((r) => r.mine).length;
  const shown = useMemo(() => (rows || []).filter((r) => (tab === 'all' || r.mine) && (cat === '전체' || r.category === cat)), [rows, tab, cat]);

  async function toggle(r: MarketRequest) {
    if (busy) return;
    setBusy(r.id);
    const on = !r.my_vote;
    setRows((l) => (l || []).map((x) => (x.id === r.id ? { ...x, my_vote: on, vote_count: x.vote_count + (on ? 1 : -1) } : x)));
    const { error } = on
      ? await supabase.from('market_request_votes').insert({ request_id: r.id })
      : await supabase.from('market_request_votes').delete().eq('request_id', r.id);
    if (error && !(on && error.code === '23505')) {
      setRows((l) => (l || []).map((x) => (x.id === r.id ? { ...x, my_vote: r.my_vote, vote_count: r.vote_count } : x)));
      toast('잠시 후 다시 시도해 주세요');
    }
    setBusy('');
  }

  return (
    <div className="pb-6">
      <SubHeader title="자료 요청" onBack={onBack} />
      <p className="text-caption text-neutral-600 -mt-2 mb-3 px-0.5">필요한 자료를 적어 두면, 멘토가 참고해서 자료를 올려요</p>
      <div className="flex bg-primary-200 rounded-control p-1 mb-3">
        {([['all', `전체 ${rows?.length ?? 0}`], ['mine', `내 요청 ${mineCount}`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2 rounded-[11px] text-caption font-bold ${tab === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
        ))}
      </div>
      <CatChips cat={cat} setCat={setCat} />
      {rows === null ? <LoadingCards /> : shown.length === 0 ? (
        <EmptyState title={tab === 'mine' ? '아직 올린 요청이 없어요' : '아직 올라온 요청이 없어요'} desc="필요한 자료를 적어 두면 멘토가 참고해서 자료를 올려요." />
      ) : (
        <div className="rounded-card bg-paper divide-y divide-line">
          {shown.map((r) => {
            const done = r.status === 'fulfilled' || r.items.length > 0;
            return (
              <div key={r.id} className="px-[18px] py-4">
                <div className="flex items-start gap-2">
                  <p className="flex-1 text-section font-bold text-neutral-900">{r.title}</p>
                  <span className={`shrink-0 text-micro font-bold rounded-lg px-2 py-[3px] ${done ? 'text-success bg-success-soft' : 'text-primary-600 bg-primary-100'}`}>{done ? '자료 올라옴' : '요청 중'}</span>
                </div>
                <p className="text-caption text-neutral-600 mt-0.5">{[r.category, r.school, r.mine ? '내 요청' : null].filter(Boolean).join(' · ')}</p>
                {r.body && <p className="text-caption text-neutral-600 mt-1 whitespace-pre-line">{r.body}</p>}
                <div className="flex items-center mt-3 gap-2">
                  <button onClick={() => toggle(r)} aria-pressed={r.my_vote}
                    className={`inline-flex items-center gap-1.5 text-caption font-bold rounded-full px-3 py-1.5 ${r.my_vote ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-800'}`}>
                    <Hand size={13} /> 나도 필요해요 {r.vote_count}
                  </button>
                  {done && r.items[0] && (
                    <button onClick={() => onOpenItem(r.items[0].id)} className="ml-auto text-caption font-bold text-primary-600">
                      {r.mine ? '자료 확인하기' : '마켓에서 보기'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <button onClick={onWrite} className={`${primaryBtn} mt-4`}>필요한 자료 요청하기</button>
    </div>
  );
}

// M9b · 작성
export function RequestWrite({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [cat, setCat] = useState<string>(MARKET_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [school, setSchool] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const ok = title.trim().length >= 2 && body.trim().length >= 2 && !saving;
  const label = 'text-caption font-bold text-neutral-800 mb-1.5 block';
  const input = 'w-full rounded-control bg-neutral-100 px-3.5 py-3 text-body outline-none border border-transparent focus:border-primary-400';

  async function submit() {
    if (!ok) return;
    setSaving(true); setErr('');
    const { error } = await supabase.from('market_requests').insert({ category: cat, title: title.trim(), body: body.trim() || null, school: school.trim() || null });
    setSaving(false);
    if (error) { setErr('요청을 올리지 못했어요. 잠시 후 다시 시도해 주세요.'); return; }
    toast('요청을 올렸어요');
    onDone();
  }

  return (
    <div className="pb-6">
      <SubHeader title="필요한 자료 요청" onBack={onBack} />
      <p className="text-caption text-neutral-600 -mt-2 mb-4 px-0.5">어떤 자료가 있으면 좋을지 적어 주세요</p>
      <span className={label}>분류</span>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {MARKET_CATEGORIES.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`text-caption font-bold px-3 py-1.5 rounded-full ${cat === c ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{c}</button>
        ))}
      </div>
      <label className="block mb-4"><span className={label}>제목</span>
        <input className={input} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="예: 논리 빈칸 신호어 정리 (however/yet 등)" />
      </label>
      <label className="block mb-4"><span className={label}>어떤 자료가 필요한가요?</span>
        <textarea className={input} rows={4} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} placeholder="신호어별로 빈칸 방향을 어떻게 잡는지 예문과 함께 정리된 자료가 있으면 좋겠어요." />
      </label>
      <label className="block mb-4"><span className={label}>목표 학교 (선택)</span>
        <input className={input} value={school} maxLength={40} onChange={(e) => setSchool(e.target.value)} placeholder="예: 한양대학교" />
      </label>
      <p className="text-micro text-neutral-600 mb-4 px-1 leading-relaxed">멘토에게 바로 전달되지 않고, 멘토가 요청 목록을 참고해 자료를 올려요. 자료가 올라오면 알림이 가요. 기출 원문은 요청할 수 없어요.</p>
      {err && <p className="text-caption text-danger mb-2">{err}</p>}
      <button onClick={submit} disabled={!ok} className={primaryBtn}>{saving ? '올리는 중' : '요청 올리기'}</button>
    </div>
  );
}

// M9c · 멘토 · 자료 요청 참고
export function MentorRequests({ onBack, onRegister }: { onBack: () => void; onRegister: (p?: RegisterPrefill) => void }) {
  const { rows } = useRequests();
  const [sort, setSort] = useState<'votes' | 'new'>('votes');
  const [cat, setCat] = useState('전체');
  const shown = useMemo(() => {
    const l = (rows || []).filter((r) => r.status === 'open' && (cat === '전체' || r.category === cat));
    return [...l].sort((a, b) => (sort === 'votes' ? b.vote_count - a.vote_count || b.created_at.localeCompare(a.created_at) : b.created_at.localeCompare(a.created_at)));
  }, [rows, sort, cat]);
  return (
    <div className="pb-6">
      <SubHeader title="자료 요청 참고" onBack={onBack} />
      <p className="text-caption text-neutral-600 -mt-2 mb-3 px-0.5">학생들이 필요하다고 한 자료예요. 참고해서 자료를 올려 보세요</p>
      <div className="flex gap-3 text-caption font-bold mb-2 px-0.5">
        {([['votes', '많이 필요해요 순'], ['new', '최신순']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setSort(k)} className={sort === k ? 'text-primary-800' : 'text-neutral-500'}>{l}</button>
        ))}
      </div>
      <CatChips cat={cat} setCat={setCat} />
      {rows === null ? <LoadingCards /> : shown.length === 0 ? (
        <EmptyState title="참고할 요청이 아직 없어요" desc="학생들이 자료를 요청하면 여기에 모여요." />
      ) : (
        <div className="rounded-card bg-paper divide-y divide-line">
          {shown.map((r) => (
            <div key={r.id} className="px-[18px] py-4">
              <div className="flex items-start gap-2">
                <p className="flex-1 text-section font-bold text-neutral-900">{r.title}</p>
                <span className="shrink-0 text-micro font-bold rounded-lg px-2 py-[3px] text-primary-600 bg-primary-100">{r.vote_count}명 필요</span>
              </div>
              <p className="text-caption text-neutral-600 mt-0.5">{r.category}</p>
              {r.body && <p className="text-caption text-neutral-600 mt-1 whitespace-pre-line">{r.body}</p>}
              {r.my_item
                ? <p className="mt-3 inline-flex items-center gap-1 text-caption font-bold text-success"><Check size={14} /> 내가 올린 자료 연결됨</p>
                : <button onClick={() => onRegister({ category: r.category, title: r.title, requestId: r.id })} className="mt-3 w-full py-2.5 rounded-control bg-primary-100 text-primary-800 text-caption font-bold">이 요청으로 자료 올리기</button>}
            </div>
          ))}
        </div>
      )}
      <button onClick={() => onRegister()} className={`${primaryBtn} mt-4`}>+ 자료 등록</button>
    </div>
  );
}
