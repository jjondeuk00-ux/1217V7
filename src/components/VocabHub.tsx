import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Note } from '@/types';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { VocabTab, type VocabData } from '@/components/VocabTab';
import { WordDrill } from '@/components/WordDrill';
import { ExamPack } from '@/components/ExamPack';
import { EmptyState } from '@/components/EmptyState';
import { nextReviewLabel } from '@/lib/vocabDue';
import { ChevronRight, Folder, Library } from 'lucide-react';
import { Divider } from '@/components/vocab/Sheet';
import { LoadingCards } from '@/components/LoadingCards';

// 단어장 (피그마 v2 · WF 57 내 단어장 / WF 58 기출단어장 / 상태 · 내 단어장 처음)
//  - 내 단어장: 오늘 복습·모은 단어·연속 복습 요약 → '오늘 단어 복습 시작' → 폴더 목록 → 최근 추가한 단어
//  - 폴더를 누르면 기존 단어장 화면(VocabTab: 단어 카드·시험·가져오기·폴더 관리)이 그 폴더로 열려요.
//  - VocabTab은 항상 마운트해서(화면은 숨김) 노트 단어 동기화와 데이터 로딩을 한 번만 해요.
// onGoWrite: 빈 화면의 '오답노트 쓰러 가기' (안 주면 버튼을 숨겨요)
export function VocabHub({ notes, onGoWrite, initialView = 'mine', initialFolder, navNonce }: { notes: Note[]; onGoWrite?: () => void; initialView?: 'mine' | 'pack'; initialFolder?: string; navNonce?: number }) {
  const { profile } = useAuth();
  const [view, setView] = useState<'mine' | 'pack'>(initialView);
  const [screen, setScreen] = useState<'hub' | 'browse' | 'review'>('hub');
  // 다른 화면(예: 영역 더보기)에서 기출단어장으로 바로 들어올 때
  useEffect(() => { if (navNonce) { setView(initialView); setScreen('hub'); } }, [navNonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState<VocabData | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | undefined>(undefined);
  const [reloadKey, setReloadKey] = useState(0);
  const [editKey, setEditKey] = useState(0);
  const [streak, setStreak] = useState<number | null>(null);

  // 연속 복습: '오늘의 복습' 미션을 끝낸 날(point_events.source = mission_review)이 오늘(또는 어제)부터 며칠 이어졌는지
  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('point_events').select('created_at').eq('user_id', profile.id).eq('source', 'mission_review')
      .order('created_at', { ascending: false }).limit(120)
      .then(({ data: ev, error }) => {
        if (error) { setStreak(null); return; }
        const days = new Set(((ev || []) as { created_at: string }[]).map((e) => new Date(new Date(e.created_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10)));
        const d = new Date(Date.now() + 9 * 3600e3);
        const key = () => d.toISOString().slice(0, 10);
        if (!days.has(key())) d.setUTCDate(d.getUTCDate() - 1); // 오늘 아직 안 했으면 어제부터 셈
        let n = 0;
        while (days.has(key())) { n++; d.setUTCDate(d.getUTCDate() - 1); }
        setStreak(n);
      });
  }, [profile?.id, reloadKey]);

  const onData = useCallback((d: VocabData) => setData(d), []);

  const myId = data?.myId;
  const summary = useMemo(() => {
    if (!data) return null;
    // 단어 전량(rows) 대신 폴더별 집계(counts) + 최근(recent)으로 요약을 그린다.
    const { folders, hidden, counts, recent } = data;
    const NONE = '__none__';
    const cTotal = (key: string) => counts.get(key)?.total ?? 0;
    const cDue = (key: string) => counts.get(key)?.due ?? 0;
    const cKnown = (key: string) => counts.get(key)?.known ?? 0;
    const kids = (id: string) => folders.filter((f) => f.parent_id === id);
    const tree = (id: string) => { const out = [id]; for (let i = 0; i < out.length; i++) for (const f of kids(out[i])) if (!out.includes(f.id)) out.push(f.id); return out; };
    const examShelf = folders.find((f) => !f.parent_id && f.name === '📚 기출 단어장' && f.user_id === myId);
    const examIds = new Set(examShelf ? tree(examShelf.id) : []);
    const hiddenIds = new Set<string>(); for (const h of hidden) for (const t of tree(h)) hiddenIds.add(t);
    const isOut = (fid: string) => examIds.has(fid) || hiddenIds.has(fid);
    // 모은 단어(전체): 기출서재·숨김 제외 + 미분류 포함
    let total = cTotal(NONE);
    let known = cKnown(NONE);
    for (const [fid, c] of counts) if (fid !== NONE && !isOut(fid)) total += c.total;
    for (const [fid, c] of counts) if (fid !== NONE && !isOut(fid)) known += c.known;
    // 오늘 복습(내 단어 due): 전체 합 / 보이는 것만
    let due = 0; for (const c of counts.values()) due += c.due;
    let allDue = cDue(NONE); for (const [fid, c] of counts) if (fid !== NONE && !isOut(fid)) allDue += c.due;
    const byOrder = (a: { sort_order?: number | null }, b: { sort_order?: number | null }) => (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9);
    const tops = folders.filter((f) => !f.parent_id && !hidden.has(f.id) && f.id !== examShelf?.id).sort(byOrder);
    const kidInfo = (id: string) => {
      const cs = folders.filter((c) => c.parent_id === id && !hidden.has(c.id));
      return { kids: cs.length, label: cs.filter((c) => /^day/i.test(c.name.trim())).length * 2 > cs.length ? 'Day' : '폴더' };
    };
    const sumTree = (ids: Iterable<string>) => { let n = 0, due = 0, known = 0; for (const t of ids) { n += cTotal(t); due += cDue(t); known += cKnown(t); } return { n, due, known }; };
    const list = tops.map(f => ({ id: f.id, name: f.name, shared: f.user_id !== myId, ...sumTree(tree(f.id)), ...kidInfo(f.id) }));
    const none = cTotal(NONE) > 0 ? { id: NONE, name: '미분류', shared: false, ...sumTree([NONE]), kids: 0, label: '폴더' } : null;
    const exam = examShelf ? { id: examShelf.id, name: '가져온 기출', shared: false, ...sumTree(examIds), ...kidInfo(examShelf.id) } : null;
    const folderName = (id: string | null) => (id ? folders.find((f) => f.id === id)?.name ?? '' : '');
    return { total, known, due, allDue, list, none, exam, recent, folderName, hasFolders: tops.length > 0 };
  }, [data, myId]);

  const openFolder = (id: string) => { setFocus({ id, n: Date.now() }); setScreen('browse'); };
  const back = () => { setScreen('hub'); };
  // 복습노트의 '폴더별 복습'에서 들어오면 데이터가 불러와진 뒤 그 폴더를 한 번 열어요
  const [openedInit, setOpenedInit] = useState(false);
  useEffect(() => {
    if (!initialFolder || openedInit || !data || data.loading) return;
    setOpenedInit(true); openFolder(initialFolder);
  }, [initialFolder, openedInit, data]);

  const segment = (
    <div className="flex bg-primary-200 rounded-control p-1">
      {([['mine', '내 단어장'], ['pack', '기출단어장']] as const).map(([k, l]) => (
        <button key={k} onClick={() => { setView(k); setScreen('hub'); }}
          className={`flex-1 text-body font-bold py-2 rounded-[11px] transition-colors ${view === k ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{l}</button>
      ))}
    </div>
  );

  const loading = !data || data.loading;
  const empty = !loading && summary && summary.total === 0 && !summary.hasFolders;

  return (
    <div className="space-y-3 mt-3">
      {screen === 'hub' && segment}

      {view === 'pack' && screen === 'hub' && <ExamPack />}

      {/* 복습 카드 화면 */}
      {view === 'mine' && screen === 'review' && (
        // 단어 복습은 오늘의 복습·복습노트와 같은 화면(WordDrill)을 써요 (UX 개선 12.06)
        <WordDrill onBack={() => { setReloadKey((k) => k + 1); back(); }} onFinish={() => { setReloadKey((k) => k + 1); back(); }} finishLabel="단어장으로 돌아가기" />
      )}

      {/* 폴더 안 · 폴더 편집 (VocabTab이 자기 머리를 그려요) */}
      <div style={{ display: view === 'mine' && screen === 'browse' ? undefined : 'none' }}>
        <VocabTab notes={notes} collapsed={!(view === 'mine' && screen === 'browse')} focus={focus} reloadKey={reloadKey} editKey={editKey} onBack={back} onData={onData} />
      </div>

      {/* 내 단어장 첫 화면 */}
      {view === 'mine' && screen === 'hub' && (
        loading ? (
          <LoadingCards />
        ) : empty ? (
          <div className="rounded-card bg-paper">
            <EmptyState
              title="아직 모은 단어가 없어요"
              desc="오답노트나 해설에서 모르는 단어를 ‘단어장에 담기’로 모아 보세요. 담은 단어는 잊기 전에 다시 보여 드려요."
              action={
                <div className="flex flex-col gap-2 w-[260px]">
                  <button onClick={() => setView('pack')} className="w-full py-3 rounded-control bg-primary-600 text-white text-body font-bold">기출단어장 둘러보기</button>
                  {onGoWrite && <button onClick={onGoWrite} className="w-full py-3 rounded-control bg-primary-100 text-primary-800 text-body font-bold">오답노트 쓰러 가기</button>}
                  <button onClick={() => { setFocus({ id: 'all', n: Date.now() }); setScreen('browse'); }} className="text-caption font-bold text-neutral-600 py-1">단어 직접 추가하기</button>
                </div>
              }
            />
          </div>
        ) : summary && (
          <>
            {/* 요약 */}
            <div className="rounded-card bg-paper py-4 grid grid-cols-3 text-center">
              {([[`${summary.due}개`, '오늘 복습'], [`${summary.total}개`, '모은 단어'], [`${streak ?? 0}일`, '연속 복습']] as const).map(([v, l]) => (
                <div key={l}>
                  <p className="text-section font-black text-neutral-900 tabular-nums">{v}</p>
                  <p className="text-micro text-neutral-500 mt-0.5">{l}</p>
                </div>
              ))}
            </div>

            <button onClick={() => setScreen('review')} disabled={summary.due === 0}
              className="w-full min-h-[52px] rounded-card bg-primary-600 text-white text-section font-bold disabled:opacity-50">
              {summary.due > 0 ? `오늘 단어 복습 ${summary.due}개 시작` : '오늘 복습할 단어를 다 봤어요'}
            </button>

            {/* 폴더 */}
            <div className="flex items-center px-0.5 pt-1">
              <p className="text-section font-bold text-neutral-900">폴더</p>
              <button onClick={() => { setEditKey((k) => k + 1); setFocus({ id: 'all', n: Date.now() }); setScreen('browse'); }} className="ml-auto min-h-[36px] px-1 text-body font-bold text-primary-600">편집</button>
            </div>
            <div className="space-y-2">
              {[
                { id: 'all', name: '전체 단어', shared: false, n: summary.total, known: summary.known, due: summary.allDue, kids: 0, label: '폴더', all: true },
                ...summary.list.map((f) => ({ ...f, all: false })),
                ...(summary.none ? [{ ...summary.none, all: false }] : []),
                ...(summary.exam ? [{ ...summary.exam, all: false }] : []),
              ].map(f => {
                const pct = f.n > 0 ? Math.min(100, Math.round(f.known / f.n * 100)) : 0;
                return <button key={f.id} onClick={() => openFolder(f.id)} className="kk-card flex w-full items-center gap-3 text-left hover:border-primary-300">
                    {f.all ? <Library size={20} strokeWidth={1.8} className="shrink-0 text-primary-700" /> : <Folder size={20} strokeWidth={1.8} className="shrink-0 text-primary-700" />}
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="text-section font-bold text-neutral-900">{f.name}</span>
                        {f.shared && <span className="shrink-0 text-micro font-bold text-neutral-500">멘토</span>}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-caption text-neutral-600"><span className="kk-number">{f.n}단어</span><span className="kk-number">외운 단어 {pct}%</span></span>
                      <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-pill bg-primary-100"><span className="block h-full rounded-pill bg-primary-600" style={{ width: `${pct}%` }} /></span>
                      {(f.kids > 0 || f.due > 0) && <span className="mt-1 block text-caption text-neutral-600">{f.kids > 0 ? `${f.label} ${f.kids}개` : `오늘 복습 ${f.due}개`}</span>}
                    </span>
                    <ChevronRight size={18} className="text-neutral-500 shrink-0" />
                  </button>;
              })}
            </div>

            {/* 최근 추가한 단어 */}
            {summary.recent.length > 0 && (
              <>
                <p className="text-section font-bold text-neutral-900 px-0.5 pt-1">최근 추가한 단어</p>
                <div className="rounded-card bg-paper overflow-hidden">
                  {summary.recent.map((r, i) => {
                    const where = summary.folderName(r.folder_id);
                    const next = nextReviewLabel(r);
                    return (
                      <div key={r.id}>
                        {i > 0 && <Divider />}
                        <button onClick={() => openFolder(r.folder_id || '__none__')} className="w-full px-[18px] py-3.5 min-h-[56px] text-left">
                          <span className="flex items-baseline gap-2 min-w-0">
                            <span className="text-section font-bold text-neutral-900 truncate">{r.en}</span>
                            {r.ko && <span className="text-caption text-neutral-600 truncate">{r.ko}</span>}
                          </span>
                          <span className="block text-micro text-neutral-500 mt-0.5">{where ? `${where} · ` : ''}{r.learned ? '외운 단어' : `다음 복습 ${next}`}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
