import { useState } from 'react';
import { ChevronDown, Loader2, Upload } from 'lucide-react';
import { DropLabel } from '@/components/FileDrop';
import { toast } from '@/lib/toast';
import { BottomSheet, Segmented } from './Sheet';

export interface AddSheetProps {
  folderLabel: string;
  onClose: () => void;
  // 직접 입력
  wordsText: string; setWordsText: (v: string) => void; parsedCount: number; saving: boolean; onAdd: () => void;
  // 파일
  importing: string; onFile: (f: File) => void;
  // 기출
  examSchools: [string, string][];
  pickSchool: string | null; setPickSchool: (v: string | null) => void;
  pickYear: number | null; setPickYear: (v: number | null) => void;
  yearsOf: (sk: string) => number[];
  tracksOf: (sk: string, yr: number) => { track: string; n: number }[];
  onImportExam: (school: string, label: string, year: number, track?: string) => void;
  // 멘토 등록 그룹
  mentorGroups?: string[]; regGroups?: Set<string>; toggleRegGroup?: (g: string) => void;
}

const row = 'flex items-center gap-3 bg-neutral-100 rounded-control px-4 min-h-[48px] relative';

export function AddWordsSheet(p: AddSheetProps) {
  const [tab, setTab] = useState<'text' | 'file' | 'exam'>('text');
  const [pickTrack, setPickTrack] = useState<string>('__all__');
  const schoolLabel = p.examSchools.find(([k]) => k === p.pickSchool)?.[1] ?? '';
  const tracks = p.pickSchool && p.pickYear ? p.tracksOf(p.pickSchool, p.pickYear) : [];
  const trackSel = tracks.length === 1 ? tracks[0].track : pickTrack;
  const examCount = trackSel === '__all__' ? tracks.reduce((s, t) => s + t.n, 0) : (tracks.find(t => t.track === trackSel)?.n ?? 0);
  const importingExam = p.importing.includes(':') || (!!p.importing && p.importing !== '파일 읽는 중…');
  const showGroups = !!p.mentorGroups && p.mentorGroups.length > 1 && !!p.regGroups && !!p.toggleRegGroup;

  return (
    <BottomSheet title="단어 추가" sub={`${p.folderLabel}에 넣어요`} onClose={p.onClose}>
      <Segmented value={tab} onChange={setTab} items={[{ k: 'text', label: '직접 입력' }, { k: 'file', label: '파일' }, { k: 'exam', label: '기출' }]} />

      {showGroups && (
        <div className="mt-4">
          <p className="text-micro font-bold text-neutral-500 mb-1">등록할 그룹</p>
          <div className="flex flex-wrap gap-x-4">
            {p.mentorGroups!.map(g => (
              <label key={g} className="inline-flex items-center gap-2 min-h-[36px] text-body text-neutral-900 cursor-pointer">
                <input type="checkbox" checked={p.regGroups!.has(g)} onChange={() => p.toggleRegGroup!(g)} className="accent-primary-600 w-4 h-4" />
                {g}
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === 'text' && (
        <div className="mt-4">
          <textarea aria-label="추가할 단어" value={p.wordsText} onChange={e => p.setWordsText(e.target.value)}
            placeholder={'resilient, 회복력 있는\nambiguous : 모호한'}
            className="w-full h-[150px] bg-neutral-100 rounded-card px-4 py-3.5 text-section text-neutral-900 outline-none resize-none placeholder:text-[#b8b1c8]" />
          <p className="text-micro text-neutral-500 mt-2">한 줄에 하나씩 · 단어와 뜻은 , 또는 : 로 나눠요 · 뜻은 비워 둬도 돼요</p>
          <button onClick={p.onAdd} disabled={p.parsedCount === 0 || p.saving}
            className="mt-4 w-full min-h-[48px] rounded-card bg-primary-600 text-white text-section font-bold disabled:opacity-40">
            {p.saving ? '추가하는 중…' : p.parsedCount > 0 ? `${p.parsedCount}개 추가하기` : '추가하기'}
          </button>
        </div>
      )}

      {tab === 'file' && (
        <div className="mt-4">
          <DropLabel accept=".xlsx,.xls,.csv" multiple={false} disabled={!!p.importing}
            onFiles={fs => { if (fs[0]) p.onFile(fs[0]); }}
            onReject={() => toast('.xlsx / .xls / .csv 파일만 넣을 수 있어요.')}
            className="flex flex-col items-center justify-center gap-1.5 rounded-card border-[1.5px] border-dashed border-primary-300 bg-neutral-50 py-8 px-4 text-center">
            {p.importing === '파일 읽는 중…' ? (
              <span className="inline-flex items-center gap-1.5 text-body font-bold text-primary-600"><Loader2 size={16} className="animate-spin" /> {p.importing}</span>
            ) : (
              <>
                <Upload size={24} className="text-primary-600" />
                <span className="text-body font-bold text-primary-800">엑셀·CSV 파일을 끌어다 놓거나 눌러서 고르기</span>
                <span className="text-micro text-neutral-500">.xlsx · .xls · .csv</span>
              </>
            )}
          </DropLabel>
          <div className="mt-4 space-y-1.5 text-caption text-neutral-600 leading-relaxed">
            <p>1열 영단어 · 2열 뜻 (제목 줄은 건너뛰어요)</p>
            <p>탭이나 "Day 5" 같은 구분 줄마다 하위 폴더로 나눠 담아요</p>
            <p>이미 있는 단어는 건너뛰어요</p>
          </div>
        </div>
      )}

      {tab === 'exam' && (
        <div className="mt-4 space-y-2">
          <label className={row}>
            <span className="text-body text-neutral-500">학교</span>
            <span className="ml-auto text-body font-bold text-neutral-900">{schoolLabel || (p.examSchools.length ? '선택' : '불러오는 중…')}</span>
            <ChevronDown size={16} className="text-neutral-500" />
            <select value={p.pickSchool ?? ''} disabled={!!p.importing}
              onChange={e => { p.setPickSchool(e.target.value || null); p.setPickYear(null); setPickTrack('__all__'); }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
              <option value="">학교 선택</option>
              {p.examSchools.map(([sk, label]) => <option key={sk} value={sk}>{label}</option>)}
            </select>
          </label>
          <label className={row}>
            <span className="text-body text-neutral-500">연도</span>
            <span className="ml-auto text-body font-bold text-neutral-900">{p.pickYear ? `${p.pickYear}학년도` : '선택'}</span>
            <ChevronDown size={16} className="text-neutral-500" />
            <select value={p.pickYear ?? ''} disabled={!!p.importing || !p.pickSchool}
              onChange={e => { p.setPickYear(e.target.value ? Number(e.target.value) : null); setPickTrack('__all__'); }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
              <option value="">연도</option>
              {p.pickSchool && p.yearsOf(p.pickSchool).map(y => <option key={y} value={y}>{y}학년도</option>)}
            </select>
          </label>
          <div className={`${row} flex-wrap py-2`}>
            <span className="text-body text-neutral-500">계열</span>
            <div className="ml-auto flex flex-wrap gap-1.5 justify-end">
              {tracks.length === 0 && <span className="text-body font-bold text-[#b8b1c8]">선택</span>}
              {tracks.map(t => (
                <button key={t.track} onClick={() => setPickTrack(t.track)}
                  className={`min-h-[36px] px-3.5 rounded-full text-caption font-bold ${trackSel === t.track ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>{t.track}</button>
              ))}
              {tracks.length > 1 && (
                <button onClick={() => setPickTrack('__all__')}
                  className={`min-h-[36px] px-3.5 rounded-full text-caption font-bold ${trackSel === '__all__' ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600'}`}>전체</button>
              )}
            </div>
          </div>
          <p className="text-micro text-neutral-500 pt-1">가져온 단어는 "가져온 기출" 폴더에 학교·연도별로 모여요</p>
          <button disabled={!p.pickSchool || !p.pickYear || !!p.importing || tracks.length === 0}
            onClick={() => p.onImportExam(p.pickSchool!, schoolLabel, p.pickYear!, trackSel === '__all__' ? undefined : trackSel)}
            className="mt-2 w-full min-h-[48px] rounded-card bg-primary-600 text-white text-section font-bold disabled:opacity-40">
            {importingExam ? '가져오는 중…' : `${examCount}개 가져오기`}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}
