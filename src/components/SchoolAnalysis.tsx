import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { GrammarPack } from '@/components/ExamPack';
import { SchoolReport } from '@/components/MyExamGrader';

// 기출문제 > 학교 분석 (피그마 WF 22b · 학교 리포트)
// 학교를 고르면 그 학교 전체 분석을 보여 줘요.
//  - 학교 리포트: 2027 전형 정보(원서·필기·발표·모집인원), 꼬집 기출 정답 보유 연도, 출제 분석·출제 구성(영역 더보기)·풀이 전략, 내 점수 추이·영역별 내 오답
//  - 빈출 문법: 최근 5개년 빈출 문법 순위와 문항 포인트 (예전 '학교 분석' 내용)
interface Cat { school: string; school_label: string; year: number; vocab_n: number; grammar_n: number }
const label = (s: string) => (s === '한국외국어대' ? '한국외대' : s === '시립대' ? '서울시립대' : s);
// '이화여자대학교'→'이화여대', '홍익대학교 경영학과'→'홍익대' (서울여대·서울대 구분)
const nS = (s: string) => { const t = (s || '').replace(/\s/g, '').replace(/여자대학교/, '여대').replace(/대학교/, '대'); const mm = t.match(/^(.+?(여대|대))/); const camp = t.match(/[A-Za-z가-힣]+캠퍼스|\([^)]+\)/)?.[0] || ''; return mm ? mm[1] + camp : t; };

export function SchoolAnalysis({ onStart }: { onStart?: (school: string, year: string) => void } = {}) {
  const { profile } = useAuth();
  const [subject, setSubject] = useState<'english' | 'math'>('english');
  const [cat, setCat] = useState<Cat[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [school, setSchool] = useState('');
  const [seg, setSeg] = useState<'report' | 'grammar'>('report');
  const [year, setYear] = useState<number | null>(null);

  useEffect(() => { supabase.rpc('exam_pack_catalog').then(({ data }) => setCat((data || []) as Cat[])); }, []);
  // 분석·정답 데이터가 있는 학교 목록 (출제 프로파일 · 꼬집 정답표 · 이화 텐블랭크)
  useEffect(() => {
    let alive = true;
    (async () => {
      const [tp, sp, kb] = await Promise.all([
        supabase.from('exam_type_profiles').select('school').eq('subject', subject),
        supabase.from('exam_style_profiles').select('school').eq('subject', subject),
        supabase.from('exam_bank').select('school').eq('subject', subject).not('answer_key', 'is', null),
      ]);
      if (!alive) return;
      const all = [...((tp.data || []) as { school: string }[]), ...((sp.data || []) as { school: string }[]), ...((kb.data || []) as { school: string }[])].map(r => label(r.school));
      if (subject === 'english') all.push('이화여대');
      const seen = new Map<string, string>();
      for (const s of all) if (s && !seen.has(nS(s))) seen.set(nS(s), s);
      setNames([...seen.values()].sort((a, b) => a.localeCompare(b, 'ko')));
    })();
    return () => { alive = false; };
  }, [subject]);
  // 목표 학교가 목록에 있으면 먼저 골라 둬요
  useEffect(() => {
    if (school || !names.length) return;
    const t = profile?.target_school || '';
    const hit = names.find(n => t && nS(t) === nS(n));
    setSchool(hit || names[0]);
  }, [names, school, profile?.target_school]);

  const catKey = useMemo(() => cat.find(r => r.grammar_n > 0 && nS(r.school_label) === nS(school))?.school || '', [cat, school]);
  const years = useMemo(() => cat.filter(r => r.school === catKey && r.grammar_n > 0).sort((a, b) => b.year - a.year), [cat, catKey]);
  const chip = (on: boolean) => `text-caption font-bold px-3 py-1.5 rounded-full ${on ? 'on bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`;
  const segBtn = (on: boolean) => `flex-1 py-2 rounded-[11px] text-body font-bold ${on ? 'bg-paper text-primary-800' : 'text-neutral-600'}`;

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-paper p-4">
        <div className="flex items-center">
          <p className="text-section font-bold text-neutral-800">학교 분석</p>
          <div className="ml-auto inline-flex gap-1 p-0.5 rounded-full bg-primary-200">
            {([['english', '영어'], ['math', '수학']] as ['english' | 'math', string][]).map(([s, l]) => (
              <button key={s} onClick={() => { setSubject(s); setSchool(''); setSeg('report'); }} className={`text-micro font-bold px-3 py-1 rounded-full ${subject === s ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>{l}</button>
            ))}
          </div>
        </div>
        <p className="text-caption text-neutral-500 mt-1">학교를 고르면 전형 일정·모집인원, 출제 구성과 풀이 전략, 내 기록, 빈출 문법까지 한 번에 볼 수 있어요.</p>
        <div className="flex gap-1.5 flex-wrap mt-3 [&>button:not(.on)]:bg-neutral-100">
          {names.map(n => <button key={n} onClick={() => { setSchool(n); setYear(null); }} className={chip(school === n)}>{n}</button>)}
          {!names.length && <span className="text-micro text-neutral-500">학교 목록을 불러오고 있어요</span>}
        </div>
      </div>
      {school && (
        <>
          {catKey && (
            <div className="flex gap-1 p-1 rounded-control bg-primary-200">
              <button onClick={() => setSeg('report')} className={segBtn(seg === 'report')}>{school} 리포트</button>
              <button onClick={() => setSeg('grammar')} className={segBtn(seg === 'grammar')}>빈출 문법</button>
            </div>
          )}
          {seg === 'grammar' && catKey ? (
            <>
              <div className="flex gap-1.5 flex-wrap">
                <button onClick={() => setYear(null)} className={chip(year === null)}>5개년 전체</button>
                {years.map((y) => <button key={y.year} onClick={() => setYear(y.year)} className={chip(year === y.year)}>{y.year} <span className="opacity-70 font-semibold">{y.grammar_n}</span></button>)}
              </div>
              <GrammarPack school={catKey} label={school} year={year} />
            </>
          ) : (
            <SchoolReport key={school + subject} school={school} subject={subject} onStart={onStart ? (y) => onStart(school, y) : undefined} />
          )}
        </>
      )}
    </div>
  );
}
