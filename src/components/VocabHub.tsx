import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Note } from '@/types';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { VocabTab, type VocabData } from '@/components/VocabTab';
import { WordDrill } from '@/components/WordDrill';
import { ExamPack, type ExamAdd } from '@/components/ExamPack';
import { EmptyState } from '@/components/EmptyState';
import { nextReviewLabel } from '@/lib/vocabDue';
import { ChevronRight, Folder, GraduationCap, Library } from 'lucide-react';
import { Divider } from '@/components/vocab/Sheet';
import { LoadingCards } from '@/components/LoadingCards';

// 단어장 — [내 단어장 | 기출단어장] 두 탭으로 분류 (12.22)
//  · 내 단어장: 요약(오늘 복습 · 모은 단어 · 연속) → '오늘 단어 복습 시작' → 내 폴더(전체 단어 · 내가 만든 폴더 · 미분류) → 최근 추가한 단어
//  · 기출단어장: 가져온 기출 단어(학교 이름 폴더) → 학교별 기출 단어(ExamPack, 단어마다 '담기')
//  - 기출에서 담은 단어는 학교 이름 그대로의 폴더에 들어가고, 그 폴더는 '기출단어장' 탭에 모여요.
//    학교 이름 폴더 = 기출 학교 목록(exam_pack_catalog)의 학교 이름과 같은 내 폴더 + '이화 텐블랭크' + 예전 '📚 기출 단어장' 서재 안 폴더(채점에서 담은 단어 포함).
//  - '전체 단어'·'모은 단어'·오늘 복습은 기출에서 담은 단어까지 같이 세요(단어는 한 군데에만 있어요).
//  - 폴더를 누르면 기존 단어장 화면(VocabTab: 단어 카드·시험·폴더 관리)이 그 폴더로 열려요.
//  - VocabTab은 항상 마운트해서(화면은 숨김) 노트 단어 동기화와 데이터 로딩을 한 번만 해요.
// onGoWrite: 빈 화면의 '오답노트 쓰러 가기' (안 주면 버튼을 숨겨요)
// initialView 'pack' = 다른 화면(영역 더보기 등)에서 기출단어장 탭으로 바로 들어올 때
const EXAM_SHELF = '📚 기출 단어장';
const NONE = '__none__';
// 기출단어장에서 담기는 다른 폴더 (이화여대 텐블랭크 보기 단어)
const EXAM_EXTRA = new Set(['이화 텐블랭크']);
export function VocabHub({ notes, onGoWrite, initialView = 'mine', initialFolder, navNonce }: { notes: Note[]; onGoWrite?: () => void; initialView?: 'mine' | 'pack'; initialFolder?: string; navNonce?: number }) {
  const { profile } = useAuth();
  const [tab, setTab] = useState<'mine' | 'exam'>(initialView === 'pack' ? 'exam' : 'mine');
  const [screen, setScreen] = useState<'hub' | 'browse' | 'review'>('hub');
  // 다른 화면(예: 영역 더보기)에서 기출단어장으로 바로 들어올 때
  useEffect(() => { if (navNonce) { setTab(initialView === 'pack' ? 'exam' : 'mine'); setScreen('hub'); } }, [navNonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // 기출 학교 이름 목록 (학교 이름 폴더를 '기출단어장' 탭으로 분류할 때 써요)
  const [examLabels, setExamLabels] = useState<Set<string>>(new Set());
  useEffect(() => {
    supabase.rpc('exam_pack_catalog').then(({ data: cat }) => setExamLabels(new Set(((cat || []) as { school_label: string }[]).map((r) => (r.school_label || '').trim()).filter(Boolean))));
  }, []);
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
    const cTotal = (key: string) => counts.get(key)?.total ?? 0;
    const cDue = (key: string) => counts.get(key)?.due ?? 0;
    const kids = (id: string) => folders.filter((f) => f.parent_id === id);
    const tree = (id: string) => { const out = [id]; for (let i = 0; i < out.length; i++) for (const f of kids(out[i])) if (!out.includes(f.id)) out.push(f.id); return out; };
    // 예전 '기출 서재'는 건너뛰고 그 안 학교 폴더를 맨 위 폴더처럼 보여요.
    const shelf = folders.find((f) => !f.parent_id && f.name === EXAM_SHELF && f.user_id === myId);
    const hiddenIds = new Set<string>(); for (const h of hidden) for (const t of tree(h)) hiddenIds.add(t);
    // 모은 단어(전체) = 숨긴 폴더만 빼고 전부 + 미분류. 기출에서 가져온 학교 폴더도 같이 세요.
    let total = cTotal(NONE);
    let allDue = cDue(NONE);
    for (const [fid, c] of counts) if (fid !== NONE && !hiddenIds.has(fid)) { total += c.total; allDue += c.due; }
    // 오늘 복습: 복습 화면(WordDrill)에 실제로 나오는 내 단어 전부
    let due = 0; for (const c of counts.values()) due += c.due;
    const byOrder = (x: { sort_order?: number | null }, y: { sort_order?: number | null }) => (x.sort_order ?? 1e9) - (y.sort_order ?? 1e9);
    const tops = [
      ...folders.filter((f) => !f.parent_id && !hidden.has(f.id) && f.id !== shelf?.id).sort(byOrder),
      ...(shelf ? folders.filter((f) => f.parent_id === shelf.id && !hiddenIds.has(f.id)).sort(byOrder) : []),
    ];
    const kidInfo = (id: string) => {
      const cs = folders.filter((c) => c.parent_id === id && !hidden.has(c.id));
      return { kids: cs.length, label: cs.filter((c) => /^day/i.test(c.name.trim())).length * 2 > cs.length ? 'Day' : '폴더' };
    };
    const sumTree = (ids: Iterable<string>) => { let n = 0, d = 0; for (const t of ids) { n += cTotal(t); d += cDue(t); } return { n, due: d }; };
    // 분류: 예전 기출 서재 안 폴더 + 기출 학교 이름과 같은 내 폴더 → 기출단어장 탭, 나머지 → 내 단어장 탭
    const isExam = (f: typeof tops[number]) => (!!shelf && f.parent_id === shelf.id) || (f.user_id === myId && (examLabels.has(f.name.trim()) || EXAM_EXTRA.has(f.name.trim())));
    const row = (f: typeof tops[number]) => ({ id: f.id, name: f.name, shared: f.user_id !== myId, ...sumTree(tree(f.id)), ...kidInfo(f.id) });
    const list = tops.filter((f) => !isExam(f)).map(row);
    const examList = tops.filter(isExam).map(row);
    const exam = examList.reduce((a, f) => ({ n: a.n + f.n, due: a.due + f.due }), { n: 0, due: 0 });
    const none = cTotal(NONE) > 0 ? { id: NONE, name: '미분류', shared: false, ...sumTree([NONE]), kids: 0, label: '폴더' } : null;
    // 최근 단어의 위치: 'MVP 보카 › Day 1'처럼 맨 위 폴더부터 (예전 기출 서재 이름은 빼요)
    const folderName = (id: string | null) => {
      const path: string[] = [];
      for (let f = id ? folders.find((x) => x.id === id) : undefined; f && path.length < 4; f = f.parent_id ? folders.find((x) => x.id === f!.parent_id) : undefined) {
        if (f.id !== shelf?.id) path.unshift(f.name);
      }
      return path.length > 2 ? `${path[0]} › ${path[path.length - 1]}` : path.join(' › ');
    };
    return { total, due, allDue, list, examList, exam, none, recent, folderName, hasFolders: tops.length > 0 };
  }, [data, myId, examLabels]);

  // 기출 단어 담기 → 내 단어장의 '학교 이름' 폴더(맨 위 일반 폴더). 이미 내 단어장에 있는 단어는 건너뛰어요.
  const addExamWords = useCallback<ExamAdd>(async (school, words) => {
    if (!myId || !data) return null;
    const label = school.label.trim();
    if (!label) return null;
    const fs = data.folders;
    const shelf = fs.find((f) => !f.parent_id && f.name === EXAM_SHELF && f.user_id === myId);
    let folder = fs.find((f) => !f.parent_id && f.name === label && f.user_id === myId)
      ?? (shelf ? fs.find((f) => f.parent_id === shelf.id && f.name === label && f.user_id === myId) : undefined);
    if (!folder) {
      const { data: ins, error } = await supabase.from('vocab_folders').insert({ name: label, user_id: myId, parent_id: null, group_code: null })
        .select('id, name, user_id, parent_id, group_code').single();
      if (error || !ins) return null;
      folder = ins as typeof fs[number];
    }
    const keys = [...new Set(words.map((w) => w.word.trim().toLowerCase()))];
    const seen = new Set<string>();
    for (let i = 0; i < keys.length; i += 500) {
      const { data: got } = await supabase.rpc('vocab_existing_en_keys', { p_keys: keys.slice(i, i + 500) });
      for (const k of (got || []) as string[]) seen.add(k);
    }
    const rows: Record<string, unknown>[] = [];
    for (const w of words) {
      const k = w.word.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      rows.push({
        user_id: myId, en: w.word.trim(), ko: (w.ko || '').trim(), folder_id: folder.id, group_code: folder.group_code ?? null,
        example: w.example || '', synonyms: w.synonyms || '', collocations: w.collocations || '', derivatives: w.derivatives || '',
        enriched: !!(w.ko || '').trim(),
      });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from('vocabulary').insert(rows.slice(i, i + 500));
      if (error) return null;
    }
    setReloadKey((k) => k + 1); // 폴더·개수 다시 불러오기
    return { added: rows.length, folder: folder.name };
  }, [data, myId]);

  const openFolder = (id: string) => { setFocus({ id, n: Date.now() }); setScreen('browse'); };
  const back = () => { setScreen('hub'); };
  // 복습노트의 '폴더별 복습'에서 들어오면 데이터가 불러와진 뒤 그 폴더를 한 번 열어요
  const [openedInit, setOpenedInit] = useState(false);
  useEffect(() => {
    if (!initialFolder || openedInit || !data || data.loading) return;
    setOpenedInit(true); openFolder(initialFolder);
  }, [initialFolder, openedInit, data]);

  const loading = !data || data.loading;
  const empty = !loading && summary && summary.total === 0 && !summary.hasFolders;

  const editFolders = () => { setEditKey((k) => k + 1); setFocus({ id: 'all', n: Date.now() }); setScreen('browse'); };
  // 위 두 탭: 내 단어장 | 기출단어장
  const tabs = (
    <div role="tablist" aria-label="단어장 분류" className="flex rounded-control bg-primary-100 p-1">
      {([['mine', '내 단어장'], ['exam', '기출단어장']] as const).map(([k, l]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
          className={`flex-1 min-h-touch rounded-control text-body font-bold transition-colors ${tab === k ? 'bg-paper text-primary-800 shadow-card' : 'text-neutral-600'}`}>{l}</button>
      ))}
    </div>
  );
  // 폴더 한 줄 (내 폴더 · 가져온 기출 단어 공통)
  type Row = { id: string; name: string; shared: boolean; n: number; due: number; kids: number; label: string; all: boolean; school?: boolean };
  const folderRow = (f: Row, i: number) => {
    // 전체·미분류는 제목에 (N)을 붙이고, 일반 폴더는 보조문구에 'N단어 · Day N개 · 오늘 복습 N'
    const special = f.all || f.id === NONE;
    const meta = [special ? (f.all ? '기출에서 담은 단어까지 모든 단어' : '폴더에 넣지 않은 단어') : `${f.n.toLocaleString('ko-KR')}단어`,
      f.kids > 0 ? `${f.label} ${f.kids}개` : '', f.due > 0 ? `오늘 복습 ${f.due}` : ''].filter(Boolean).join(' · ');
    return (
      <li key={f.id}>
        {i > 0 && <Divider inset={68} />}
        <button onClick={() => openFolder(f.id)} className="flex w-full min-h-[64px] items-center gap-3 px-4 py-3 text-left hover:bg-primary-50">
          <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-control ${f.all ? 'bg-primary-600 text-white' : 'bg-primary-100 text-primary-700'}`}>
            {f.all ? <Library size={18} strokeWidth={2} /> : f.school ? <GraduationCap size={18} strokeWidth={2} /> : <Folder size={18} strokeWidth={2} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-body font-bold text-neutral-900">{f.name}{special ? <span className="kk-number ml-1 font-semibold text-neutral-600">({f.n.toLocaleString('ko-KR')})</span> : null}</span>
              {f.shared && <span className="shrink-0 rounded-pill bg-primary-50 px-1.5 text-micro font-bold text-neutral-600">멘토</span>}
            </span>
            <span className="kk-number mt-0.5 block truncate text-caption text-neutral-600">{meta}</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-neutral-500" aria-hidden="true" />
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-3 mt-3">
      {screen === 'hub' && tabs}

      {/* 기출단어장 탭: 가져온 기출 단어(학교 이름 폴더) → 학교별 기출 단어 담기 */}
      {screen === 'hub' && tab === 'exam' && (
        <>
          {summary && summary.examList.length > 0 && (
            <section aria-labelledby="vh-exam" className="rounded-card bg-paper overflow-hidden">
              <div className="flex items-baseline gap-2 px-4 pt-4 pb-1">
                <h2 id="vh-exam" className="text-section font-bold text-neutral-900">가져온 기출 단어</h2>
                <span className="kk-number text-caption text-neutral-600">{summary.examList.length}곳 · {summary.exam.n.toLocaleString('ko-KR')}단어{summary.exam.due > 0 ? ` · 오늘 복습 ${summary.exam.due}` : ''}</span>
              </div>
              <ul>{summary.examList.map((f, i) => folderRow({ ...f, all: false, school: true }, i))}</ul>
            </section>
          )}
          <ExamPack onAdd={addExamWords} />
        </>
      )}

      {/* 복습 카드 화면 */}
      {screen === 'review' && (
        // 단어 복습은 오늘의 복습·복습노트와 같은 화면(WordDrill)을 써요 (UX 개선 12.06)
        <WordDrill onBack={() => { setReloadKey((k) => k + 1); back(); }} onFinish={() => { setReloadKey((k) => k + 1); back(); }} finishLabel="단어장으로 돌아가기" />
      )}

      {/* 폴더 안 · 폴더 편집 (VocabTab이 자기 머리를 그려요) */}
      <div style={{ display: screen === 'browse' ? undefined : 'none' }}>
        <VocabTab notes={notes} collapsed={screen !== 'browse'} focus={focus} reloadKey={reloadKey} editKey={editKey} onBack={back} onData={onData} />
      </div>

      {/* 내 단어장 탭 */}
      {screen === 'hub' && tab === 'mine' && (
        loading ? (
          <LoadingCards />
        ) : empty ? (
          <div className="rounded-card bg-paper">
            <EmptyState
              title="아직 모은 단어가 없어요"
              desc="오답노트나 해설에서 모르는 단어를 ‘단어장에 담기’로 모으거나, 기출단어장에서 학교별 단어를 담아 보세요. 담은 단어는 잊기 전에 다시 보여 드려요."
              action={
                <div className="flex flex-col gap-2 w-[260px]">
                  <button onClick={() => setTab('exam')} className="w-full py-3 rounded-control bg-primary-600 text-white text-body font-bold">기출단어장 둘러보기</button>
                  {onGoWrite && <button onClick={onGoWrite} className="w-full py-3 rounded-control bg-primary-100 text-primary-800 text-body font-bold">오답노트 쓰러 가기</button>}
                  <button onClick={() => { setFocus({ id: 'all', n: Date.now() }); setScreen('browse'); }} className="text-caption font-bold text-neutral-600 py-1">단어 직접 추가하기</button>
                </div>
              }
            />
          </div>
        ) : summary && (
          <>
            {/* 1. 요약 (한 줄 세 칸) */}
            <div className="grid grid-cols-3 divide-x divide-line rounded-card bg-paper py-4 text-center">
              {([[summary.due, '개', '오늘 복습'], [summary.total, '개', '모은 단어'], [streak ?? 0, '일', '연속']] as const).map(([v, unit, l]) => (
                <div key={l} className="min-w-0 px-1">
                  <p className="kk-number text-section font-black text-neutral-900">{v.toLocaleString('ko-KR')}<span className="ml-0.5 text-caption font-bold text-neutral-600">{unit}</span></p>
                  <p className="text-micro text-neutral-500 mt-0.5">{l}</p>
                </div>
              ))}
            </div>

            {/* 2. 오늘 단어 복습 */}
            <button onClick={() => setScreen('review')} disabled={summary.due === 0}
              className="w-full min-h-action rounded-card bg-primary-600 text-white text-section font-bold disabled:opacity-50">
              {summary.due > 0 ? `오늘 단어 복습 ${summary.due}개 시작` : '오늘 복습할 단어를 다 봤어요'}
            </button>

            {/* 3. 내 폴더 */}
            <section aria-labelledby="vh-folders" className="rounded-card bg-paper overflow-hidden">
              <div className="flex items-center pl-[18px] pr-2.5 pt-2">
                <h2 id="vh-folders" className="text-section font-bold text-neutral-900">내 폴더</h2>
                <button onClick={editFolders} className="ml-auto min-h-touch px-2 text-body font-bold text-primary-600">편집</button>
              </div>
              <ul>
                {[
                  { id: 'all', name: '전체 단어', shared: false, n: summary.total, due: summary.allDue, kids: 0, label: '폴더', all: true },
                  ...summary.list.map((f) => ({ ...f, all: false })),
                  ...(summary.none ? [{ ...summary.none, all: false }] : []),
                ].map(folderRow)}
              </ul>
            </section>

            {/* 4. 최근 추가한 단어 */}
            {summary.recent.length > 0 && (
              <section aria-labelledby="vh-recent" className="rounded-card bg-paper overflow-hidden">
                <h2 id="vh-recent" className="px-4 pt-4 pb-1 text-section font-bold text-neutral-900">최근 추가한 단어</h2>
                {summary.recent.map((r, i) => {
                  const where = summary.folderName(r.folder_id) || '미분류';
                  const next = nextReviewLabel(r);
                  return (
                    <div key={r.id}>
                      {i > 0 && <Divider />}
                      <button onClick={() => openFolder(r.folder_id || NONE)} className="w-full px-4 py-3 min-h-[60px] text-left hover:bg-primary-50">
                        <span className="flex items-baseline gap-2 min-w-0">
                          <span className="text-body font-bold text-neutral-900 truncate">{r.en}</span>
                          {r.ko && <span className="text-caption text-neutral-600 truncate">{r.ko}</span>}
                        </span>
                        <span className="block text-micro text-neutral-500 mt-0.5 truncate">{where} · {r.learned ? '외운 단어' : `다음 복습 ${next}`}</span>
                      </button>
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )
      )}
    </div>
  );
}
