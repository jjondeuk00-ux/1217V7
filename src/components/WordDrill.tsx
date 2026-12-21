import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { EmptyState } from '@/components/EmptyState';
import { DrillHeader, ProgressBar, Card, ResultBanner, PrimaryButton, SpeakButton, BriefCards, Loading } from '@/components/ReviewUI';
import { dueToday, fetchBrief, type Brief } from '@/lib/reviewStats';
import { fetchWordImage } from '@/lib/wordImage';
import { fetchVocabExtra } from '@/lib/vocabExtra';
import { Loader2, Image as ImageIcon } from 'lucide-react';

// 단어 복습 (피그마 WF 10~14)
//  · 뜻 입력(타이핑): 뜻을 적으면 핵심 뜻이 맞는지 바로 채점
//  · 말하기: 뜻을 소리 내어 말한 뒤 확인 → 알았어요 / 몰랐어요 (좌우로 밀어도 됨)
//  맞히면 외운 단어로 졸업(learned), 틀리면 내일 다시(reviewed_at=오늘 → 내일 복습에 나옴).

interface Word {
  id: string; en: string; ko: string; example?: string | null;
  wrong_count: number; attempt_count: number; reviewed_at: string | null; brief?: Brief | null;
  synonyms?: string | null; collocations?: string | null; derivatives?: string | null;
  ipa?: string | null; etymology?: string | null;
}
type Mode = 'type' | 'speak';
interface Done { w: Word; correct: boolean; answer: string; mode: Mode }

// 뜻 비교용 정규화: 괄호 설명·기호 제거, 흔한 어미 떼기
function stem(s: string) {
  return s.replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase()
    .replace(/(하게|하는|하다|되다|되는|시키다|스럽다|스러운|적인|적으로|이다|한|된|히|적|의|함|다)$/, '');
}
// 핵심 뜻 중 하나라도 맞으면 정답
export function meaningMatches(answer: string, ko: string) {
  const a = stem(answer);
  if (!a) return false;
  const cores = ko.split(/[,，;／/·・\n]|\s{2,}|\d+\./).map(stem).filter(c => c.length > 0);
  return cores.some(c => c === a || (a.length >= 2 && c.includes(a)) || (c.length >= 2 && a.includes(c)));
}

const BASE = 'id, en, ko, example, wrong_count, attempt_count, reviewed_at, brief';

export function WordDrill({ onBack, onFinish, limit = 20, finishLabel = '단어 복습 마치기' }: {
  onBack?: () => void; onFinish?: (stats: { done: number; correct: number }) => void; limit?: number; finishLabel?: string;
}) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Word[]>([]);
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<Mode>('type');
  const [input, setInput] = useState('');
  const [revealed, setRevealed] = useState(false);   // 말하기: 뜻 확인
  const [result, setResult] = useState<Done | null>(null);
  const [history, setHistory] = useState<Done[]>([]);
  const [viewPrev, setViewPrev] = useState(false);
  const [saving, setSaving] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [imgState, setImgState] = useState<'idle' | 'loading' | 'none'>('idle');

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    const q = (cols: string) => supabase.from('vocabulary').select(cols)
      .eq('user_id', uid).eq('learned', false).order('created_at', { ascending: true }).limit(400);
    let res: { data: unknown; error: unknown } = await q(`${BASE}, synonyms, collocations, derivatives, ipa, etymology`);
    if (res.error) res = await q(BASE); // 확장 칼럼이 없으면 기본 칼럼만
    const due = (((res.data as Word[] | null) || [])).filter(r => r.en && r.ko && dueToday(r.reviewed_at))
      // 틀린 적 있는 단어 먼저
      .sort((a, b) => (b.wrong_count || 0) - (a.wrong_count || 0));
    setItems(due.slice(0, limit));
    setIdx(0); setHistory([]); setResult(null); setInput(''); setRevealed(false);
    setLoading(false);
  }, [uid, limit]);
  useEffect(() => { load(); }, [load]);

  const cur = items[idx];
  useEffect(() => { setImgUrl(null); setImgState('idle'); }, [idx]);
  // 발음기호가 없으면 단어를 보여 줄 때 한 번만 채워 와요(실패하면 발음 듣기만)
  const curId = cur?.id; const curIpa = cur?.ipa;
  useEffect(() => {
    if (!curId || curIpa) return;
    let alive = true;
    fetchVocabExtra(curId).then(x => {
      if (!alive || !x || (!x.ipa && !x.etymology)) return;
      const patch = { ipa: x.ipa, etymology: x.etymology };
      setItems(prev => prev.map(it => (it.id === curId ? { ...it, ...patch } : it)));
      setResult(r => (r && r.w.id === curId ? { ...r, w: { ...r.w, ...patch } } : r));
      setHistory(h => h.map(d => (d.w.id === curId ? { ...d, w: { ...d.w, ...patch } } : d)));
    });
    return () => { alive = false; };
  }, [curId, curIpa]);

  async function grade(correct: boolean, answer: string) {
    if (!cur || saving) return;
    setSaving(true);
    const nowIso = new Date().toISOString();
    await supabase.from('vocabulary').update(
      correct ? { learned: true, reviewed_at: nowIso, attempt_count: cur.attempt_count + 1 }
        : { wrong_count: cur.wrong_count + 1, attempt_count: cur.attempt_count + 1, reviewed_at: nowIso },
    ).eq('id', cur.id);
    setSaving(false);
    const d: Done = { w: cur, correct, answer, mode };
    setResult(d);
    setHistory(h => [...h, d]);
    // 교정 요약(알아야 할 것/주의)이 없으면 1회 생성
    if (!cur.brief) {
      setBriefLoading(true);
      const brief = await fetchBrief('vocabulary', cur.id, { kind: 'word', front: cur.en, back: cur.ko, example: cur.example || undefined });
      setBriefLoading(false);
      if (brief) {
        setItems(prev => prev.map(it => (it.id === cur.id ? { ...it, brief } : it)));
        setResult(r => (r && r.w.id === cur.id ? { ...r, w: { ...r.w, brief } } : r));
      }
    }
  }

  async function enrich(w: Word) {
    if (enriching) return;
    setEnriching(true);
    const { data, error } = await supabase.functions.invoke('enrich-vocab', { body: { vocab_id: w.id } });
    setEnriching(false);
    const d = (data as { data?: Partial<Word> } | null)?.data;
    if (error || !d) return;
    const patch = { synonyms: d.synonyms ?? null, collocations: d.collocations ?? null, derivatives: d.derivatives ?? null, example: d.example ?? w.example };
    setItems(prev => prev.map(it => (it.id === w.id ? { ...it, ...patch } : it)));
    setResult(r => (r && r.w.id === w.id ? { ...r, w: { ...r.w, ...patch } } : r));
  }

  async function showImage(en: string) {
    if (imgState === 'loading' || imgUrl) return;
    setImgState('loading');
    const u = await fetchWordImage(en);
    if (u) { setImgUrl(u); setImgState('idle'); } else setImgState('none');
  }

  function next() {
    setResult(null); setInput(''); setRevealed(false); setViewPrev(false);
    setIdx(i => i + 1);
  }

  // 말하기 모드 스와이프 (왼쪽=몰랐어요 / 오른쪽=알았어요)
  const [drag, setDrag] = useState(0);
  const startX = useRef<number | null>(null);
  function onDown(e: React.PointerEvent) { if (!revealed || saving) return; startX.current = e.clientX; }
  function onMove(e: React.PointerEvent) { if (startX.current != null) setDrag(e.clientX - startX.current); }
  function onUp() {
    if (startX.current == null) return;
    const dx = drag; startX.current = null; setDrag(0);
    if (Math.abs(dx) > 90) grade(dx > 0, '');
  }

  const correctN = history.filter(h => h.correct).length;
  const header = (sub: string) => (
    <>
      <DrillHeader title="단어 복습" onBack={onBack} sub={sub} />
      <ProgressBar value={Math.min(idx + 1, items.length)} total={items.length} />
    </>
  );

  if (loading) return <Loading text="오늘 볼 단어를 모으고 있어요" />;
  if (!items.length) {
    return (
      <div className="space-y-3">
        <DrillHeader title="단어 복습" onBack={onBack} />
        <EmptyState title="오늘 복습할 단어가 없어요" desc="오답노트의 '몰랐던 단어'나 단어장에 단어를 넣으면 다음 날부터 여기에 나와요." />
      </div>
    );
  }
  if (!cur && !viewPrev) {
    return (
      <div className="space-y-3">
        <DrillHeader title="단어 복습" onBack={onBack} />
        <Card className="text-center py-8">
          <p className="text-section font-bold text-neutral-800">오늘 단어 복습을 마쳤어요</p>
          <p className="text-caption text-neutral-600 mt-1">{history.length}개 중 {correctN}개를 맞혔어요. 틀린 단어는 내일 다시 나와요.</p>
        </Card>
        <PrimaryButton onClick={() => onFinish?.({ done: history.length, correct: correctN })}>{finishLabel}</PrimaryButton>
      </div>
    );
  }

  // 결과 화면 (WF 11 정답 / WF 12 오답과 확장 학습) · 이전 카드 보기도 같은 화면
  const shown = viewPrev ? history[history.length - (result ? 2 : 1)] : result;
  if (shown) {
    const w = shown.w;
    const hasMore = !!(w.synonyms || w.derivatives || w.collocations || w.etymology);
    const pos = viewPrev ? history.indexOf(shown) + 1 : idx + 1;
    return (
      <div className="space-y-3">
        {header(`${pos} / ${items.length} · ${shown.correct ? '복습 결과' : '다시 기억해 두기'}`)}
        {shown.correct
          ? <ResultBanner ok title="정답이에요" desc="잘 기억하고 있어요. 외운 단어로 옮겨 둘게요." />
          : <ResultBanner ok={false} title="내일 한 번 더 볼게요" desc="내일 복습 미션에서 다시 나와요." />}
        <Card>
          {w.wrong_count > 0 && <p className="text-micro font-bold text-primary-600 mb-1">틀린 적 {w.wrong_count}회</p>}
          <p className="text-display font-bold text-neutral-800 leading-tight break-words">{w.en}</p>
          <div className="mt-1"><SpeakButton text={w.en} ipa={w.ipa} /></div>
          {!shown.correct && (
            <div className="mt-3">
              {imgUrl ? <img src={imgUrl} alt={w.en} className="w-full max-h-48 object-contain rounded-xl bg-neutral-50" />
                : <button onClick={() => showImage(w.en)} disabled={imgState === 'loading'}
                    className="inline-flex items-center gap-1 text-micro font-medium text-primary-600 bg-primary-50 rounded-full px-3 py-1.5">
                    {imgState === 'loading' ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />} {imgState === 'none' ? '맞는 그림을 못 찾았어요' : '그림으로 외우기'}
                  </button>}
            </div>
          )}
          <div className={`mt-3 rounded-control px-4 py-3 ${shown.correct ? 'bg-success-soft' : 'bg-primary-50'}`}>
            {!shown.correct && shown.answer && <p className="text-caption text-danger mb-1">오답 : {shown.answer}</p>}
            <p className={`text-section font-bold ${shown.correct ? 'text-success' : 'text-primary-600'}`}>정답 : {w.ko}{shown.correct ? '' : ''}</p>
          </div>
          {w.example && (
            <div className="mt-3">
              <p className="text-micro font-bold text-neutral-600 mb-0.5">예문</p>
              <p className="text-body text-neutral-900 leading-relaxed whitespace-pre-wrap">{w.example}</p>
            </div>
          )}
        </Card>

        {!shown.correct && (
          <Card>
            <p className="text-section font-bold text-neutral-800 mb-2">더보기</p>
            {hasMore ? (
              <div className="space-y-2.5">
                {w.synonyms && <div><p className="text-micro font-bold text-primary-600">동의어</p><p className="text-body text-neutral-900 whitespace-pre-wrap">{w.synonyms}</p></div>}
                {w.derivatives && <div><p className="text-micro font-bold text-primary-600">파생어</p><p className="text-body text-neutral-900 whitespace-pre-wrap">{w.derivatives}</p></div>}
                {w.collocations && <div><p className="text-micro font-bold text-primary-600">콜로케이션</p><p className="text-body text-neutral-900 whitespace-pre-wrap">{w.collocations}</p></div>}
                {w.etymology && <div><p className="text-micro font-bold text-primary-600">어원 <span className="text-micro font-medium text-neutral-500 ml-1">AI 정리</span></p><p className="text-body text-neutral-900 whitespace-pre-wrap">{w.etymology}</p></div>}
              </div>
            ) : (
              <button onClick={() => enrich(w)} disabled={enriching} className="text-caption font-bold text-primary-600 inline-flex items-center gap-1">
                {enriching ? <><Loader2 size={13} className="animate-spin" /> 불러오고 있어요</> : '동의어 · 파생어 · 콜로케이션 불러오기'}
              </button>
            )}
          </Card>
        )}
        <BriefCards brief={w.brief} loading={briefLoading && !viewPrev} />

        {viewPrev
          ? <PrimaryButton onClick={() => setViewPrev(false)}>지금 카드로 돌아가기</PrimaryButton>
          : <PrimaryButton onClick={next}>{shown.correct ? '다음 단어로' : '확인했어요 · 다음 단어'}</PrimaryButton>}
        {!viewPrev && history.length > 1 && (
          <button onClick={() => setViewPrev(true)} className="block mx-auto text-caption font-bold text-primary-600">이전 카드</button>
        )}
      </div>
    );
  }

  // 프로토타입(WF10)에는 모드 전환 칩이 없어요. 말하기 진입 경로는 지우지 않고 작은 링크로만 남겨요.
  const modeChips = (
    <button onClick={() => { setMode(m => (m === 'type' ? 'speak' : 'type')); setRevealed(false); setInput(''); }}
      className="block mx-auto text-caption font-medium text-neutral-500 underline underline-offset-2">
      {mode === 'type' ? '소리 내어 말하며 복습하기' : '뜻을 입력하며 복습하기'}
    </button>
  );
  const prevLink = history.length > 0 && (
    <button onClick={() => setViewPrev(true)} className="block mx-auto text-caption font-bold text-primary-600">이전 카드</button>
  );
  const tag = cur.wrong_count > 0 ? '틀렸던 단어 · 어휘' : '오늘 복습 · 어휘';

  // 말하기 모드 (WF 13 · 14)
  if (mode === 'speak') {
    return (
      <div className="space-y-3">
        {header(`${idx + 1} / ${items.length} · 뜻을 소리 내어 말해 보세요`)}
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          style={{ transform: `translateX(${drag}px) rotate(${drag * 0.03}deg)`, transition: startX.current == null ? 'transform .18s ease' : 'none', touchAction: 'pan-y' }}
          className="rounded-card bg-paper px-5 py-7 text-center select-none">
          <p className="text-caption text-neutral-600">뜻을 소리 내어 말해 보세요</p>
          <p className="text-hero font-bold text-neutral-800 mt-2 break-words">{cur.en}</p>
          <div className="mt-1"><SpeakButton text={cur.en} ipa={cur.ipa} /></div>
          {revealed ? (
            <div className="mt-4 rounded-control bg-primary-50 px-4 py-3">
              <p className="text-micro font-bold text-primary-600">정답</p>
              <p className="text-section font-bold text-neutral-800 mt-0.5">{cur.ko}</p>
            </div>
          ) : (
            <div className="mt-4 rounded-control bg-neutral-100 px-4 py-3">
              <p className="text-body font-bold text-neutral-800">뜻을 말한 뒤 확인해요</p>
              <p className="text-micro text-neutral-600 mt-0.5">정답을 보기 전에 먼저 떠올려 보세요.</p>
            </div>
          )}
          {drag < -30 && <p className="mt-3 text-caption font-bold text-danger">몰랐어요</p>}
          {drag > 30 && <p className="mt-3 text-caption font-bold text-success">알았어요</p>}
        </div>
        {revealed ? (
          <>
            <div className="flex gap-2">
              <button onClick={() => grade(false, '')} disabled={saving} className="flex-1 rounded-control py-3.5 bg-danger-soft text-danger text-section font-bold disabled:opacity-50">몰랐어요</button>
              <button onClick={() => grade(true, '')} disabled={saving} className="flex-1 rounded-control py-3.5 bg-primary-600 text-white text-section font-bold disabled:opacity-50">알았어요</button>
            </div>
            <p className="text-micro text-neutral-500 text-center">왼쪽으로 밀면 몰랐어요, 오른쪽으로 밀면 알았어요</p>
          </>
        ) : (
          <PrimaryButton onClick={() => setRevealed(true)}>완료</PrimaryButton>
        )}
        {prevLink}
        {modeChips}
      </div>
    );
  }

  // 뜻 입력 모드 (WF 10)
  const submit = () => { if (input.trim()) grade(meaningMatches(input, cur.ko), input.trim()); };
  return (
    <div className="space-y-3">
      {header(`${idx + 1} / ${items.length} · 뜻을 떠올려 보고 입력해요.`)}
      <Card>
        <p className="text-micro font-bold text-primary-600">{tag}</p>
        <p className="text-hero font-bold text-neutral-800 mt-1 leading-tight break-words">{cur.en}</p>
        <div className="mt-1"><SpeakButton text={cur.en} ipa={cur.ipa} /></div>
      </Card>
      <Card>
        <p className="text-section font-bold text-neutral-800 mb-2">단어의 뜻</p>
        <input aria-label="단어의 뜻" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) submit(); }}
          placeholder="뜻을 입력하세요" autoFocus disabled={saving}
          className="w-full rounded-control border border-transparent bg-neutral-100 px-4 py-3.5 text-section text-neutral-900 outline-none focus:border-primary-400" />
        <p className="text-micro text-neutral-600 mt-2">핵심 단어가 맞으면 정답으로 처리해요.</p>
      </Card>
      <PrimaryButton onClick={submit} disabled={!input.trim() || saving}>{saving ? <Loader2 size={16} className="animate-spin" /> : '정답 확인'}</PrimaryButton>
      {prevLink}
      {modeChips}
    </div>
  );
}
