import { useEffect, useState } from 'react';
import type { Subject } from '@/types';
import { MyExamGrader } from '@/components/MyExamGrader';
import { ExamCropBrowser } from '@/components/ExamCropBrowser';
import { SchoolAnalysis } from '@/components/SchoolAnalysis';

// 기출문제 탭 (피그마 v2 · WF 18~22). 세 모드:
//  - '채점·리포트'(mine): 학교·연도 고르기 → 답안 입력 → 풀이 시간 적기 → 채점 결과 → 오답노트 → 기출 맞춤 리포트
//  - '문항 보며 오답노트'(bank): 적재된 기출 문항 크롭을 학교·연도로 훑어보고, 지문+선지를 보며 바로 오답노트
//  - '학교 분석'(school): 학교별 빈출 문법
export function CustomLearnTab({ startWith: ext }: { startWith?: { school: string; year: string; nonce: number } | null } = {}) {
  const [mode, setMode] = useState<'bank' | 'mine' | 'school'>('mine');
  const [subject, setSubject] = useState<Subject>('english');
  const [startWith, setStartWith] = useState<{ school: string; year: string; nonce: number } | null>(null);
  // 플랜의 '기출 1세트 · 시작'에서 오면 그 학교·연도 채점 화면을 바로 열어요
  useEffect(() => { if (ext?.nonce) { setStartWith(ext); setMode('mine'); } }, [ext?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mt-4">
      <div className="kk-hubtabs flex gap-1 p-1 rounded-control bg-primary-100 mb-3" role="tablist" aria-label="기출분석 보기">
        {([['mine', '채점·리포트'], ['bank', '문항 보기'], ['school', '학교 분석']] as [typeof mode, string][]).map(([m, l]) => (
          <button key={m} onClick={() => setMode(m)} role="tab" aria-selected={mode === m}
            className={`flex-1 min-h-[40px] text-caption font-bold px-2 py-2 rounded-control ${mode === m ? 'bg-paper text-primary-600' : 'text-neutral-600'}`}>{l}</button>
        ))}
      </div>

      {mode === 'bank' ? (
        <ExamCropBrowser />
      ) : mode === 'school' ? (
        <SchoolAnalysis onStart={(school, year) => { setStartWith({ school, year, nonce: Date.now() }); setMode('mine'); }} />
      ) : (
        <MyExamGrader subject={subject} onSubject={setSubject} startWith={startWith} />
      )}
    </div>
  );
}
