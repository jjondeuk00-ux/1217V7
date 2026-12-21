import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Check, ChevronDown } from 'lucide-react';
import { LoadingCards } from '@/components/LoadingCards';

// 이화여대 텐블랭크 단어 (피그마 v2 · WF 58b 기출단어장 · 이화 텐블랭크 단어)
// 문제 풀이는 하지 않고, 41~50번 보기 20개를 연도별로 정리해서 보여줘요.
//  - 정답으로 쓰인 단어에는 '41번 정답'처럼 표시
//  - 외움/모름 체크(이 기기에 저장), 모르는 단어는 내 단어장 '이화 텐블랭크' 폴더로 담기
interface Box { no: number; w: string; ko?: string }
interface Item { no: number; sentence: string; answer: number }
interface Set_ { year: number; box: Box[]; items: Item[] }
type Mark = 'known' | 'unknown';
type Filter = 'all' | 'answer' | 'other' | 'unknown';

const MARK_KEY = 'kkojib_tenblank_marks';
const loadMarks = (): Record<string, Mark> => { try { return JSON.parse(localStorage.getItem(MARK_KEY) || '{}'); } catch { return {}; } };
const saveMarks = (m: Record<string, Mark>) => { try { localStorage.setItem(MARK_KEY, JSON.stringify(m)); } catch { /* ignore */ } };
const FOLDER = '이화 텐블랭크';

function speak(t: string) {
  try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.9; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch { /* TTS 미지원 */ }
}

export function EwhaTenBlank() {
  const { profile } = useAuth();
  const [sets, setSets] = useState<Set_[]>([]);
  const [year, setYear] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [marks, setMarks] = useState<Record<string, Mark>>(loadMarks);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    supabase.from('ewha_tenblank').select('year, box, items').order('year', { ascending: false })
      .then(({ data }) => { const s = (data || []) as Set_[]; setSets(s); if (s.length) setYear(s[0].year); });
  }, []);
  const cur = useMemo(() => sets.find((s) => s.year === year) ?? null, [sets, year]);

  // 보기 번호 → 그 보기가 정답인 문항 번호
  const answerOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const it of cur?.items || []) m.set(it.answer, it.no);
    return m;
  }, [cur]);
  const words = useMemo(() => [...(cur?.box || [])].sort((a, b) => (answerOf.has(a.no) ? 0 : 1) - (answerOf.has(b.no) ? 0 : 1) || a.no - b.no), [cur, answerOf]);
  const key = (w: string) => `${year}:${w.toLowerCase()}`;
  const shown = words.filter((b) => filter === 'all' || (filter === 'answer' ? answerOf.has(b.no) : filter === 'other' ? !answerOf.has(b.no) : marks[key(b.w)] === 'unknown'));
  const unknownWords = words.filter((b) => marks[key(b.w)] === 'unknown');

  const toggle = (w: string) => {
    // 체크 → 모름 → 외움 → 체크
    const k = key(w); const next = { ...marks };
    if (!next[k]) next[k] = 'unknown'; else if (next[k] === 'unknown') next[k] = 'known'; else delete next[k];
    setMarks(next); saveMarks(next); setSavedMsg('');
  };

  async function saveUnknown() {
    if (!profile?.id || !unknownWords.length || saving) return;
    setSaving(true); setSavedMsg('');
    const { data } = await supabase.from('vocab_folders').select('id, name, parent_id, user_id');
    const mine = ((data || []) as { id: string; name: string; parent_id: string | null; user_id: string }[]).filter((f) => f.user_id === profile.id);
    let folderId = mine.find((f) => f.name === FOLDER && !f.parent_id)?.id ?? null;
    if (!folderId) { const { data: ins } = await supabase.from('vocab_folders').insert({ name: FOLDER }).select('id').single(); folderId = ins?.id ?? null; }
    const { error } = await supabase.from('vocabulary').insert(unknownWords.map((b) => ({ en: b.w, ko: b.ko || '', folder_id: folderId })));
    setSaving(false);
    setSavedMsg(error ? '담지 못했어요. 잠시 후 다시 시도해 주세요.' : `내 단어장 '${FOLDER}' 폴더에 ${unknownWords.length}개를 담았어요.`);
  }

  if (!sets.length) return <LoadingCards />;

  const answerN = words.filter((b) => answerOf.has(b.no)).length;
    const filters: [Filter, string][] = [['all', `전체 ${words.length}`], ['answer', `정답어 ${answerN}`], ['other', `오답 보기 ${words.length - answerN}`], ['unknown', `모름 ${unknownWords.length}`]];
  const pill = (on: boolean) => `text-caption font-bold px-3.5 py-1.5 rounded-full transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;

  return (
    <div className="space-y-4">
      <label className="relative flex items-center rounded-control bg-paper px-3.5 py-3">
        <select value={year ?? ''} onChange={(e) => { setYear(Number(e.target.value)); setSavedMsg(''); }} aria-label="연도"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-caption">
          {sets.map((s) => <option key={s.year} value={s.year}>{s.year}</option>)}
        </select>
        <span className="flex-1 text-caption font-medium text-neutral-800">연도 · {year}</span>
        <ChevronDown size={16} className="text-neutral-500" />
      </label>

      <div className="flex gap-1.5 flex-wrap">
        {filters.map(([f, l]) => (
          <button key={f} onClick={() => setFilter(f)} className={pill(filter === f)}>{l}</button>
        ))}
      </div>

      <div className="rounded-card bg-paper px-4">
        {shown.length === 0 && <p className="text-caption text-neutral-600 text-center py-6">해당하는 단어가 없어요</p>}
        {shown.map((b, i) => {
          const q = answerOf.get(b.no); const m = marks[key(b.w)];
          return (
            <div key={b.no} className={`flex items-center gap-2.5 py-3.5 ${i < shown.length - 1 ? 'border-b border-line' : ''}`}>
              <button onClick={() => speak(b.w)} className="flex-1 min-w-0 text-left" aria-label={`${b.w} 발음 듣기`}>
                <span className={`block text-section font-bold text-neutral-900`}>{b.w}</span>
                {b.ko && <span className="block text-caption text-neutral-600 mt-0.5">{b.ko}</span>}
              </button>
              {q && <span className="shrink-0 text-micro text-neutral-500" title="이 문항의 정답">{q}번</span>}
              <button onClick={() => toggle(b.w)} aria-label="외움·모름 바꾸기" title="누를 때마다 체크, 모름, 외움 순서로 바뀌어요"
                className={`shrink-0 min-w-[46px] px-2 py-1 rounded-lg text-micro font-bold ${m === 'unknown' ? 'bg-danger-soft text-danger' : m === 'known' ? 'bg-success-soft text-success' : 'bg-neutral-100 text-neutral-600'}`}>
                {m === 'unknown' ? '모름' : m === 'known' ? <span className="inline-flex items-center gap-0.5"><Check size={10} strokeWidth={3} />외움</span> : '체크'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 pt-2">
      <button onClick={saveUnknown} disabled={!unknownWords.length || saving}
        className="w-full min-h-action py-3.5 rounded-control bg-primary-600 text-white text-section font-bold shadow-[0_8px_24px_rgba(75,44,131,0.18)] disabled:opacity-40 disabled:shadow-none">
        {saving ? '저장하는 중…' : unknownWords.length ? `모르는 단어 ${unknownWords.length}개 저장하기` : '모르는 단어 저장하기'}
      </button>
      </div>
      {savedMsg && <p className="text-caption text-center text-primary-600 font-medium">{savedMsg}</p>}
      <p className="text-micro text-neutral-500">출처: 이화여대 편입학 필답고사 영어(인문) {cur?.year}학년도 41~50번 보기</p>
    </div>
  );
}
