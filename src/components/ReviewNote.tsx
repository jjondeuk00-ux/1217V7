import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Note } from '@/types';
import { EmptyState } from '@/components/EmptyState';
import { WordDrill } from '@/components/WordDrill';
import { VocabReview } from '@/components/VocabReview';
import { VocabHub } from '@/components/VocabHub';
import { SyntaxDrill } from '@/components/SyntaxDrill';
import { GrammarReview } from '@/components/GrammarReview';
import { nextReviewLabel } from '@/lib/vocabDue';
import { SentenceBook } from '@/components/SentenceBook';
import { GrammarBook } from '@/components/GrammarBook';
import { DrillHeader } from '@/components/ReviewUI';
import { loadReviewStreak, awardReviewOnce, dueToday } from '@/lib/reviewStats';
import { ChevronRight, RefreshCw, Layers, FolderOpen } from 'lucide-react';
import { SubHeader } from '@/components/SubHeader';
import { countDue, WORD_LIMIT } from '@/lib/reviewCounts';

// 복습노트 (피그마 학습 허브 → 복습노트 · WF 19 / 23 / 24)
//  탭: 단어 · 구문 · 문법 (프로토타입 WF19/23/24). '틀린문제'는 프로토타입처럼 오늘의 복습 ① 문제 복습(홈 미션)에서 다시 풀어요.
//   - 단어: 오늘 단어 복습(뜻 입력, WordDrill) · 폴더별 복습(단어장 폴더 + 기출단어장) · 최근 단어
//   - 구문: SentenceBook + 오늘 구문 복습(해석 입력, SyntaxDrill)
//   - 문법: GrammarBook + 오늘 문법 복습(GrammarReview)
export type ReviewNoteTab = 'wrong' | 'vocab' | 'syntax' | 'grammar'; // 'wrong'은 옛 호출 호환용(단어 탭으로 열려요)
type Sub = null | { kind: 'word' } | { kind: 'cards' } | { kind: 'syntax' } | { kind: 'grammar' } | { kind: 'vocabhub'; view: 'mine' | 'pack'; folder?: string };

const TABS: { id: ReviewNoteTab; label: string }[] = [
  { id: 'vocab', label: '단어' },
  { id: 'syntax', label: '구문' },
  { id: 'grammar', label: '문법' },
];
const TONES = [
  { bg: '#f1ecfa', fg: '#734db8' },
  { bg: '#f1ecfa', fg: '#734db8' },
  { bg: '#f1ecfa', fg: '#734db8' },
];

interface VRow { id: string; en: string; ko: string; wrong_count: number; reviewed_at: string | null; learned: boolean; created_at?: string; synonyms?: string | null }

export function ReviewNote({ notes, onBack, initialTab = 'vocab', onRefresh }: {
  notes: Note[];
  onBack?: () => void;              // 학습 허브로 돌아가기 (없으면 뒤로 버튼 숨김)
  initialTab?: ReviewNoteTab;
  onRefresh?: () => void;           // 노트가 바뀌면(PASS 등) 부모의 notes 새로고침
}) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [tab, setTab] = useState<ReviewNoteTab>(initialTab === 'wrong' ? 'vocab' : initialTab);
  const [sub, setSub] = useState<Sub>(null);
  const [streak, setStreak] = useState<number | null>(null);
  const [vocabTotal, setVocabTotal] = useState<number | null>(null);
  const [vocabDue, setVocabDue] = useState(0);
  const [folders, setFolders] = useState<{ id: string; name: string; n: number; due: number }[]>([]);
  const [recentWords, setRecentWords] = useState<VRow[]>([]);
  const [bookKey, setBookKey] = useState(0);   // 복습 후 목록 새로고침용
  const [changed, setChanged] = useState(false);

  const english = useMemo(() => notes.filter(n => n.subject !== 'math'), [notes]);
  const todayWords = Math.min(WORD_LIMIT, vocabDue); // 오늘 단어 복습 한 번에 나오는 개수 (홈 '오늘의 복습'과 같은 기준)
  const areaCount = (list: Note[], a: string) => list.filter(n => n.area === a).length;

  const loadStats = useCallback(async () => {
    if (!uid) return;
    const [st, cnt, due, recent, fo, vf] = await Promise.all([
      loadReviewStreak(uid),
      supabase.from('vocabulary').select('id', { count: 'exact', head: true }).eq('user_id', uid),
      countDue(uid, 'vocabulary'),
      supabase.from('vocabulary').select('id, en, ko, wrong_count, reviewed_at, learned, created_at, synonyms').eq('user_id', uid).order('created_at', { ascending: false }).limit(5),
      supabase.from('vocab_folders').select('id, name, parent_id, sort_order').eq('user_id', uid).order('sort_order', { ascending: true }).limit(200),
      supabase.from('vocabulary').select('folder_id, learned, reviewed_at').eq('user_id', uid).not('folder_id', 'is', null).limit(3000),
    ]);
    setStreak(st.streak);
    setVocabTotal(cnt.count ?? null);
    setVocabDue(due); // 정확한 개수 (목록으로 세면 1000개에서 잘려요)
    // 폴더별 복습: 내 최상위 폴더(하위 폴더 단어 포함). 기출단어장 책장은 따로 한 줄로 보여요.
    const fl = (fo.data || []) as { id: string; name: string; parent_id: string | null }[];
    const vr = (vf.data || []) as { folder_id: string; learned: boolean; reviewed_at: string | null }[];
    const tree = (id: string) => { const out = [id]; for (let i = 0; i < out.length; i++) for (const f of fl) if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id); return out; };
    setFolders(fl.filter(f => !f.parent_id && !f.name.includes('기출 단어장')).map(f => {
      const ids = new Set(tree(f.id));
      const inF = vr.filter(r => ids.has(r.folder_id));
      return { id: f.id, name: f.name, n: inF.length, due: inF.filter(r => !r.learned && dueToday(r.reviewed_at)).length };
    }));
    setRecentWords(((recent.data || []) as VRow[]).filter(r => r.en));
  }, [uid]);
  useEffect(() => { loadStats(); }, [loadStats]);

  async function done(didSomething: boolean) {
    if (didSomething && uid) await awardReviewOnce(uid);
    if (changed) { onRefresh?.(); setChanged(false); }
    setSub(null); setBookKey(k => k + 1); loadStats();
  }
  const back = () => done(false);

  // ── 하위 복습 화면
  if (sub) {
    if (sub.kind === 'vocabhub') {
      return (
        <div className="space-y-3">
          {/* 폴더를 열면 폴더 머리(뒤로가기)만 보이게 — 뒤로가기 두 겹 방지 */}
          <div className="kk-hubtabs"><DrillHeader title="단어장" onBack={back} /></div>
          <VocabHub notes={notes} initialView={sub.view} initialFolder={sub.folder} />
        </div>
      );
    }
    if (sub.kind === 'word') return <WordDrill onBack={back} limit={WORD_LIMIT} onFinish={s => done(s.done > 0)} />;
    if (sub.kind === 'cards') {
      return (
        <div className="space-y-3">
          <DrillHeader title="카드로 단어 복습" onBack={back} sub="등록하고 3일 지난 단어를 카드로 넘기며 외워요" />
          <VocabReview />
        </div>
      );
    }
    if (sub.kind === 'syntax') return <SyntaxDrill onBack={back} onFinish={s => done(s.done > 0)} />;
    if (sub.kind === 'grammar') {
      return <GrammarReview notes={english.filter(n => n.area === '문법')} onBack={back} onDone={back} doneLabel="복습노트로 돌아가기" />;
    }
  }

  return (
    <div className="space-y-3">
      <div className="px-0.5">
        {onBack ? (
          <SubHeader title="복습노트" onBack={onBack} className="" />
        ) : null}
        <p className="text-caption text-neutral-500 mt-0.5">잊기 전에 다시 꺼내 볼게요</p>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 rounded-control bg-primary-200">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`rounded-control py-2 text-body font-bold transition-colors ${tab === t.id ? 'bg-paper text-primary-800' : 'text-neutral-600'}`}>{t.label}</button>
        ))}
      </div>

      {tab === 'vocab' && (
        <>
          <div className="rounded-card bg-paper py-4 grid grid-cols-3 text-center">
            {[
              { value: `${todayWords}개`, label: '오늘 복습' },
              { value: vocabTotal != null ? `${vocabTotal.toLocaleString('ko-KR')}개` : '-', label: '보관 단어' },
              { value: `${streak ?? 0}일`, label: '연속 복습' },
            ].map(x => (
              <div key={x.label}>
                <p className="text-screen font-bold text-neutral-900 leading-tight">{x.value}</p>
                <p className="text-micro text-neutral-500 mt-0.5">{x.label}</p>
              </div>
            ))}
          </div>
          <button onClick={() => setSub({ kind: 'word' })} disabled={todayWords === 0}
            className="w-full rounded-control min-h-action py-3.5 bg-primary-600 text-white text-section font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50">
            <RefreshCw size={16} /> {todayWords > 0 ? `오늘 단어 ${todayWords}개 복습하기` : '오늘 단어 복습을 다 했어요'}
          </button>
          {vocabDue > WORD_LIMIT && (
            <p className="text-caption text-neutral-600 px-0.5 -mt-1">복습할 때가 된 단어 {vocabDue.toLocaleString('ko-KR')}개 중 틀렸던 단어부터 {WORD_LIMIT}개씩 뜻을 입력해요.</p>
          )}
          {folders.length > 0 && <>
            <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">폴더별 복습</p>
            <div className="rounded-card bg-paper overflow-hidden">
              {folders.map((f, i) => (
                <FolderRow key={f.id} tone={TONES[i % TONES.length]} icon={<FolderOpen size={19} />} title={f.name}
                  sub={f.n === 0 ? '아직 단어가 없어요' : `단어 ${f.n.toLocaleString('ko-KR')}${f.due ? ` · 복습 ${f.due.toLocaleString('ko-KR')}` : ''}`} muted={f.n === 0} onClick={() => setSub({ kind: 'vocabhub', view: 'mine', folder: f.id })} />
              ))}
            </div>
          </>}
          <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">다른 방법으로 복습</p>
          <div className="rounded-card bg-paper overflow-hidden">
            <FolderRow tone={TONES[0]} icon={<Layers size={19} />} title="카드로 넘기며 복습" sub="등록하고 3일 지난 단어 · 좌우로 밀어서 채점" onClick={() => setSub({ kind: 'cards' })} />
            <FolderRow tone={TONES[0]} icon={<Layers size={19} />} title="기출단어장" sub="학교별 기출 어휘" onClick={() => setSub({ kind: 'vocabhub', view: 'pack' })} />
          </div>
          <p className="text-body font-bold text-neutral-800 pt-1 px-0.5">최근 단어</p>
          {recentWords.length === 0 ? (
            <div className="rounded-card bg-paper"><EmptyState title="아직 단어가 없어요" desc="오답노트의 '몰랐던 단어'나 단어장에 넣은 단어가 여기에 모여요." /></div>
          ) : (
            <div className="rounded-card bg-paper overflow-hidden">
              {recentWords.map((w, wi) => {
                const info = [
                  w.learned ? '외운 단어' : `다음 복습 ${nextReviewLabel(w)}`,
                  (w.synonyms || '').trim() ? `유의어 ${(w.synonyms || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean).slice(0, 3).join(', ')}` : '',
                  w.wrong_count > 0 ? `틀린 적 ${w.wrong_count}회` : '',
                ].filter(Boolean).join(' · ');
                return (
                  <div key={w.id} className={`px-4 py-3.5 ${wi > 0 ? 'border-t border-line' : ''}`}>
                    <p className="text-section font-bold text-neutral-900 break-words">{w.en}<span className="text-body font-medium text-neutral-600">  ·  {w.ko}</span></p>
                    <p className="text-caption text-neutral-600 mt-0.5 truncate">{info}</p>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'syntax' && <SentenceBook key={`s${bookKey}`} onStartReview={() => setSub({ kind: 'syntax' })} streak={streak ?? 0} />}

      {tab === 'grammar' && (
        <>
          {english.some(n => n.area === '문법') && (
            <p className="text-micro text-neutral-500 px-0.5">틀린 문법 문제 {areaCount(english, '문법')}개도 오늘 문법 복습(O/X)에 함께 나와요.</p>
          )}
          <GrammarBook key={`g${bookKey}`} embedded onStartReview={() => setSub({ kind: 'grammar' })} streak={streak ?? 0} />
        </>
      )}
    </div>
  );
}

function FolderRow({ tone, icon, title, sub, onClick, muted }: { tone: { bg: string; fg: string }; icon: React.ReactNode; title: string; sub: string; onClick: () => void; muted?: boolean }) {
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-3 bg-paper px-4 py-3.5 text-left [&:not(:first-child)]:border-t border-line`}>
      <span className={`shrink-0 w-10 h-10 rounded-control flex items-center justify-center ${muted ? 'opacity-50' : ''}`} style={{ background: tone.bg, color: tone.fg }}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-section font-bold text-neutral-900 truncate">{title}</span>
        <span className="block text-caption text-neutral-600 truncate">{sub}</span>
      </span>
      <ChevronRight size={17} className="shrink-0 text-neutral-500" />
    </button>
  );
}
