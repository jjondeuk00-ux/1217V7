import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ChevronDown, ChevronRight, Search, Volume2 } from 'lucide-react';
import { EwhaTenBlank } from '@/components/EwhaTenBlank';
import { EXAM_FONT } from '@/components/ExamPaper';
import { ExamVocabReview } from '@/components/ExamVocabReview';
import { dueLabel, loadProgress, markWord, unmarkWord, wordKey, type Progress } from '@/lib/examSrs';

// 기출단어장 (읽기 전용, 최근 10개년 2017~2026) · 피그마 v2 WF 58
// 학교 → 연도 → 기출어휘 (뜻 · 동의어 · 반의어 · 콜로케이션 · 파생어 · 예문)
// 이화여대 텐블랭크는 연도별 보기 단어 정리(EwhaTenBlank).
// 빈출문법은 기출문제 > 학교 분석(SchoolAnalysis)으로 옮김 — GrammarPack을 export 해서 거기서 씀.

interface Cat { school: string; school_label: string; year: number; vocab_n: number; grammar_n: number }
interface Word {
  word: string; pos: string | null; ko: string; year: number; tracks: string; is_answer: boolean;
  example: string; collocations: string; synonyms: string; antonyms: string; derivatives: string;
}
interface GItem {
  id: number; school: string; school_label: string; year: number; track: string; no: number | null;
  format: string | null; category: string; point: string; evidence: string; answer: number | null; answer_source: string | null;
}
const FIELDS: { k: keyof Word; label: string; color: string }[] = [
  { k: 'synonyms', label: '동의어', color: '#734db8' },
  { k: 'antonyms', label: '반의어', color: '#734db8' },
  { k: 'collocations', label: '콜로케이션', color: '#734db8' },
  { k: 'derivatives', label: '파생어', color: '#734db8' },
  { k: 'example', label: '예문', color: '#734db8' },
];
const SKIP = new Set(['문법 문항 없음', '판독불가']);

function speak(t: string) {
  try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.9; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch { /* TTS 미지원 */ }
}
const chip = (on: boolean) => `text-caption font-bold px-3 py-1.5 rounded-full whitespace-nowrap transition-colors ${on ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;

function SelectRow({ prefix, value, onChange, children, tone = 'card' }: { prefix: string; value: string; onChange: (v: string) => void; children: React.ReactNode; tone?: 'card' | 'white' }) {
  return (
    <label className={`relative flex items-center rounded-control px-3.5 py-3 ${tone === 'card' ? 'bg-primary-100' : 'bg-paper'}`}>
      <select value={value} onChange={e => onChange(e.target.value)} aria-label={prefix}
        className={`absolute inset-0 w-full h-full opacity-0 cursor-pointer text-caption`}>{children}</select>
      <span className={`flex-1 min-w-0 truncate text-caption ${tone === 'card' ? 'font-bold text-primary-800' : 'font-medium text-neutral-800'}`}>{prefix}</span>
      <ChevronDown size={16} className={tone === 'card' ? 'text-primary-600' : 'text-neutral-500'} />
    </label>
  );
}

// 한 번에 최대 1000행만 내려와서, 10개년 전체처럼 긴 목록은 나눠 받는다.
const PAGE = 1000;
async function fetchWords(school: string, year: number | null): Promise<Word[]> {
  const all: Word[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.rpc('exam_vocab_pack', { p_school: school, p_year: year }).range(from, from + PAGE - 1);
    if (error) return [];
    all.push(...((data || []) as Word[]));
    if (!data || data.length < PAGE) return all;
  }
}

export function ExamPack() {
  const [cat, setCat] = useState<Cat[]>([]);
  const [school, setSchool] = useState('');
  const [year, setYear] = useState<number | null>(null);
  const [ewha, setEwha] = useState(false); // 이화여대 텐블랭크 모드
  // 기출단어 외움/모름 + 복습 진도 (학생별)
  const [prog, setProg] = useState<Map<string, Progress>>(new Map());
  useEffect(() => { loadProgress().then(setProg); }, []);
  const upd = (p: Progress | null, key?: string) => setProg(m => { const n = new Map(m); if (p) n.set(p.word_key, p); else if (key) n.delete(key); return n; });

  useEffect(() => { supabase.rpc('exam_pack_catalog').then(({ data }) => setCat((data || []) as Cat[])); }, []);
  const schools = useMemo(() => [...new Map(cat.map(r => [r.school, r.school_label])).entries()], [cat]);
  const years = useMemo(() => cat.filter(r => r.school === school).sort((a, b) => b.year - a.year), [cat, school]);
  const label = schools.find(([k]) => k === school)?.[1] ?? '';

  return (
    <div className="space-y-3">
      <ExamVocabReview prog={prog} onUpdate={p => upd(p)} />
      <div className="rounded-card bg-paper p-[18px]">
        <p className="text-section font-bold text-neutral-900">기출단어장 <span className="text-micro font-medium text-neutral-500">최근 10개년 · 2017~2026</span></p>
        <p className="text-caption text-neutral-600 mt-1">학교를 고르면 연도별 기출 어휘를 볼 수 있어요.</p>
        <div className="mt-3">
          <SelectRow prefix={`학교 · ${ewha ? '이화여대 텐블랭크' : label || '선택해 주세요'}`} value={ewha ? '__ewha' : school}
            onChange={v => { if (v === '__ewha') { setEwha(true); setSchool(''); } else { setEwha(false); setSchool(v); setYear(null); } }}>
            {!ewha && !school && <option value="">{schools.length ? '학교를 선택해 주세요' : '불러오는 중…'}</option>}
            {schools.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            <option value="__ewha">이화여대 텐블랭크</option>
          </SelectRow>
        </div>
      </div>

      {ewha && <EwhaTenBlank />}
      {!ewha && !school && schools.length > 0 && (
        <p className="text-caption text-neutral-500 text-center py-6">위에서 학교를 골라 주세요.</p>
      )}

      {!ewha && school && (
        <>
          <SelectRow tone="white" prefix={`연도 · ${year ?? '10개년 전체'}`} value={year === null ? '' : String(year)} onChange={v => setYear(v ? Number(v) : null)}>
            <option value="">10개년 전체</option>
            {years.map(y => <option key={y.year} value={y.year}>{y.year} ({y.vocab_n}개)</option>)}
          </SelectRow>
          <VocabPack school={school} label={label} year={year} prog={prog} onUpdate={upd} />
        </>
      )}
    </div>
  );
}

function VocabPack({ school, label, year, prog, onUpdate }: { school: string; label: string; year: number | null; prog: Map<string, Progress>; onUpdate: (p: Progress | null, key?: string) => void }) {
  const [mark, setMark] = useState<'all' | 'unknown' | 'known' | 'new'>('all');
  const [busy, setBusy] = useState('');
  async function setStatus(w: Word, status: 'known' | 'unknown') {
    const key = wordKey(w.word); const prev = prog.get(key);
    setBusy(key);
    if (prev?.status === status) { await unmarkWord(key); onUpdate(null, key); }
    else onUpdate(await markWord({ word: w.word, ko: w.ko, school, school_label: label, year: w.year }, status, prev));
    setBusy('');
  }
  const [words, setWords] = useState<Word[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const [onlyAnswer, setOnlyAnswer] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true); setOpenKey(null);
    fetchWords(school, year).then(list => { if (alive) { setWords(list); setLoading(false); } });
    return () => { alive = false; };
  }, [school, year]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return words.filter(w => {
      const st = prog.get(wordKey(w.word))?.status;
      if (mark === 'unknown' && st !== 'unknown') return false;
      if (mark === 'known' && st !== 'known') return false;
      if (mark === 'new' && st) return false;
      return (!onlyAnswer || w.is_answer) && (!k || w.word.toLowerCase().includes(k) || w.ko.includes(k));
    });
  }, [words, q, onlyAnswer, mark, prog]);
  const cnt = useMemo(() => { let u = 0, kn = 0; const seen = new Set<string>(); for (const w of words) { const key = wordKey(w.word); if (seen.has(key)) continue; seen.add(key); const st = prog.get(key)?.status; if (st === 'unknown') u++; else if (st === 'known') kn++; } return { u, kn, n: seen.size - u - kn }; }, [words, prog]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="단어·뜻 검색"
            className="w-full border border-transparent rounded-control pl-9 pr-3 py-2.5 text-body bg-paper outline-none focus:border-primary-400" />
        </div>
        <button onClick={() => setOnlyAnswer(v => !v)} className={chip(onlyAnswer)}>정답어만</button>
        <button onClick={() => { setAllOpen(v => !v); setOpenKey(null); }} className={chip(allOpen)}>{allOpen ? '모두 접기' : '모두 펼치기'}</button>
      </div>
      <div className="flex gap-1.5 flex-wrap">
        {([['all', '전체', null], ['unknown', '모름', cnt.u], ['known', '외움', cnt.kn], ['new', '안 본 단어', cnt.n]] as const).map(([k, l, n]) => (
          <button key={k} onClick={() => setMark(k)} className={chip(mark === k)}>{l}{n !== null ? <span className="ml-1 opacity-70 font-semibold">{n}</span> : null}</button>
        ))}
      </div>
      <p className="text-micro text-neutral-500 px-0.5">{loading ? '불러오는 중…' : `${label} ${year ?? '10개년'} 기출어휘 ${shown.length}개`}</p>
      {!loading && words.length === 0 && <p className="rounded-card bg-paper px-4 py-6 text-caption text-neutral-500 text-center">이 연도에는 정리된 기출 어휘가 아직 없어요.</p>}
      {shown.length > 0 && <div className="rounded-card bg-paper px-[18px]">
      {shown.map((w, wi) => {
        const key = `${w.year}-${w.word}`;
        const open = allOpen || openKey === key;
        const toggle = () => setOpenKey(open && !allOpen ? null : key);
        return (
          <div key={key} className={wi < shown.length - 1 ? 'border-b border-line' : ''}>
            <div className="flex items-center gap-2 py-3.5">
              <button className="flex-1 min-w-0 text-left" onClick={toggle}>
                <p className="text-section font-bold text-neutral-900 truncate">
                  {w.word}{w.pos ? <span className="ml-1.5 text-micro font-medium text-neutral-500">{w.pos}</span> : null}
                  {w.is_answer ? <span className="ml-1.5 align-middle text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-[3px]">정답</span> : null}
                </p>
                {w.ko && <p className="text-caption text-neutral-600 truncate mt-0.5">{w.ko}</p>}
              </button>
              {(() => { const p = prog.get(wordKey(w.word)); return p ? <span className={`shrink-0 text-micro font-bold rounded-lg px-2 py-[3px] ${p.status === 'known' ? 'text-success bg-success-soft' : 'text-danger bg-danger-soft'}`}>{dueLabel(p)}</span> : <span className="shrink-0 text-micro text-neutral-500">{w.year}{w.tracks && w.tracks !== '공통' ? ` ${w.tracks}` : ''}</span>; })()}
              <button onClick={() => speak(w.word)} aria-label="발음 듣기" className="shrink-0 text-primary-600"><Volume2 size={15} /></button>
              <button onClick={toggle} aria-label="자세히" className="shrink-0 text-neutral-500">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
            </div>
            {open && (
              <div className="pb-4 space-y-2.5 text-caption">
                {FIELDS.map(f => (w[f.k] ? (
                  <div key={f.k}>
                    <span className="text-micro font-bold" style={{ color: f.color }}>{f.label}</span>
                    <p className="text-neutral-800 whitespace-pre-wrap leading-relaxed">{String(w[f.k])}</p>
                  </div>
                ) : null))}
                {(() => { const st = prog.get(wordKey(w.word))?.status; const b = busy === wordKey(w.word); return (
                  <div className="flex items-center gap-2 pt-1">
                    <div className="flex rounded-[11px] overflow-hidden bg-primary-200 p-[3px] gap-[3px]">
                      <button disabled={b} onClick={() => setStatus(w, 'known')} className={`px-3.5 py-1.5 rounded-lg text-micro font-bold transition-colors ${st === 'known' ? 'bg-paper text-success' : 'text-neutral-600'}`}>외움</button>
                      <button disabled={b} onClick={() => setStatus(w, 'unknown')} className={`px-3.5 py-1.5 rounded-lg text-micro font-bold transition-colors ${st === 'unknown' ? 'bg-paper text-danger' : 'text-neutral-600'}`}>모름</button>
                    </div>
                    <span className="text-micro text-neutral-500">{st === 'unknown' ? '1·3·7·14·30일 주기로 복습해요' : st === 'known' ? '14일 뒤 한 번 더 확인해요' : '고르면 복습 카드에 들어가요'}</span>
                  </div>
                ); })()}
              </div>
            )}
          </div>
        );
      })}
      </div>}
    </div>
  );
}

export function GrammarPack({ school, label, year }: { school: string; label: string; year: number | null }) {
  const [items, setItems] = useState<GItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [pickCat, setPickCat] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setPickCat(null);
    supabase.rpc('exam_grammar_pack', { p_school: school })
      .then(({ data }) => { if (alive) { setItems((data || []) as GItem[]); setLoading(false); } });
    return () => { alive = false; };
  }, [school]);

  const inYear = items.filter(i => year === null || i.year === year);
  const real = inYear.filter(i => i.no !== null && !SKIP.has(i.category));
  const rank = [...real.reduce((m, i) => m.set(i.category, (m.get(i.category) || 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  const max = rank[0]?.[1] || 1;
  const papers = [...new Map(inYear.map(i => [`${i.year}|${i.track}`, i])).keys()];
  const list = real.filter(i => !pickCat || i.category === pickCat);

  if (loading) return <p className="text-caption text-neutral-500 text-center py-6">불러오는 중…</p>;
  if (!items.length) return <p className="text-caption text-neutral-500 text-center py-6">{label} 문법 분석 자료가 아직 없어요.</p>;

  return (
    <div className="space-y-3">
      <div className="rounded-card bg-paper p-[18px]">
        <p className="text-body font-bold text-neutral-800">{label} {year ?? '5개년'} 빈출문법 순위 <span className="text-micro font-medium text-neutral-500">문법 {real.length}문항 · 시험지 {papers.length}개</span></p>
        {rank.length === 0 ? (
          <p className="text-caption text-neutral-600 mt-2">이 범위 시험지에는 문법(어법) 문항이 없어요. 어휘·독해에 집중하는 게 좋아요.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {rank.map(([c, n], i) => (
              <button key={c} onClick={() => setPickCat(pickCat === c ? null : c)} className="w-full flex items-center gap-2 text-left">
                <span className="w-4 text-micro font-bold text-neutral-500 tabular-nums">{i + 1}</span>
                <span className={`w-28 shrink-0 text-caption font-bold ${pickCat === c ? 'text-primary-600' : 'text-neutral-800'}`}>{c}</span>
                <span className="flex-1 h-2 rounded-full bg-primary-200 overflow-hidden"><span className="block h-full rounded-full bg-primary-600" style={{ width: `${(n / max) * 100}%` }} /></span>
                <span className="w-7 text-right text-micro font-bold text-primary-600">{n}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {list.length > 0 && <div className="rounded-card bg-paper px-[18px] divide-y divide-line">
      {list.map(i => (
        <div key={i.id} className="py-3.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-[8px] px-2 py-[3px]">{i.category}</span>
            <span className="text-micro text-neutral-500">{i.year} {i.track !== '공통' ? i.track : ''} {i.no}번 · {i.format}</span>
            {i.answer_source === '추정' && <span className="text-micro font-bold text-primary-600">정답 추정</span>}
          </div>
          <p className="text-body text-neutral-800 mt-1.5 leading-relaxed">{i.point}</p>
          {i.evidence && <p className="text-body text-neutral-600 mt-1 leading-relaxed" style={{ fontFamily: EXAM_FONT }}>{i.evidence}</p>}
        </div>
      ))}
      </div>}
      {inYear.filter(i => i.no === null).map(i => (
        <p key={i.id} className="text-micro text-neutral-500 px-1">{i.year} {i.track}: {i.category}</p>
      ))}
    </div>
  );
}

// (기출 시험지·정답 PDF는 '기출문제 뱅크'에서 열람 — 단어장에서는 제거)
