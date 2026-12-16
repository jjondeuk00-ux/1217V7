import { useState, type ReactNode } from 'react';
import { ListChecks, ChevronRight, EyeOff, FolderInput, FolderPlus, History, MessageCircle, Pencil, Trash2 } from 'lucide-react';
import { BottomSheet, Divider } from './Sheet';
import { TargetSheet, type Target } from './TargetSheet';

export interface PastQuiz { id: string; total: number; words: { id: string; en: string; ko: string }[]; results: Record<string, boolean>; created_at: string }

// 폴더 ⋯ 메뉴 (바텀시트). kind: 내 폴더 / 멘토(공유) 폴더 / 전체·미분류(시험 기록만)
export function FolderMenuSheet({ name, meta, kind, isMentor, note, quizzes, moveTargets, canMoveTop, onRename, onCreateSub, onMove, onOpenQuiz, onDelete, onHide, onSaveNote, onEditFolders, onSelect, subLabel = '하위 폴더 추가', onClose }: {
  name: string; meta: string;
  kind: 'mine' | 'shared' | 'virtual';
  isMentor?: boolean;
  note?: string | null;
  quizzes: PastQuiz[];
  moveTargets: Target[];
  canMoveTop: boolean;
  onRename: (v: string) => void;
  onCreateSub: (v: string) => void;
  onMove: (parent: string | null) => void;
  onOpenQuiz: (q: PastQuiz) => void;
  onDelete: () => void;
  onHide: () => void;
  onSaveNote: (v: string) => void;
  onEditFolders?: () => void;
  onSelect?: () => void;   // 단어 고르기 (옮기기 · 삭제)
  subLabel?: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<null | 'rename' | 'sub' | 'move' | 'history' | 'note'>(null);
  const [text, setText] = useState('');

  if (mode === 'move') {
    return <TargetSheet title="다른 폴더로 옮기기" sub={`${name}을(를) 옮길 곳을 골라 주세요`} targets={moveTargets}
      topOptions={canMoveTop ? [{ id: '__top__', label: '최상위로 빼기' }] : []}
      onPick={id => onMove(id === '__top__' ? null : id)} onClose={onClose} />;
  }

  const Item = ({ icon, label, onClick, danger, first }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; first?: boolean }) => (
    <>
      {!first && <Divider inset={32} />}
      <button onClick={onClick} className="w-full flex items-center gap-3 min-h-[52px] text-left">
        <span className={`shrink-0 ${danger ? 'text-[#d65454]' : 'text-[#4b2c83]'}`}>{icon}</span>
        <span className={`text-[16px] ${danger ? 'text-[#d65454]' : 'text-[#1a1721]'}`}>{label}</span>
        {!danger && <ChevronRight size={16} className="ml-auto text-[#c9bce6]" />}
      </button>
    </>
  );
  const inline = (placeholder: string, _init: string, multiline: boolean, submit: (v: string) => void, okLabel: string) => (
    <div className="pb-1">
      {multiline ? (
        <textarea autoFocus value={text} maxLength={200} rows={3} onChange={e => setText(e.target.value)} placeholder={placeholder}
          className="w-full bg-[#f6f3fb] rounded-[14px] px-4 py-3 text-[16px] outline-none resize-none" />
      ) : (
        <input autoFocus value={text} onChange={e => setText(e.target.value)} placeholder={placeholder}
          onKeyDown={e => { if (e.key === 'Enter' && text.trim()) submit(text); }}
          className="w-full h-12 bg-[#f6f3fb] rounded-[14px] px-4 text-[16px] outline-none" />
      )}
      <div className="flex gap-2 mt-3">
        <button onClick={() => setMode(null)} className="flex-1 min-h-[46px] rounded-[14px] bg-[#f1ecfa] text-[#4b2c83] text-[14px] font-bold">취소</button>
        <button onClick={() => (multiline || text.trim()) && submit(text)} disabled={!multiline && !text.trim()} className="flex-1 min-h-[46px] rounded-[14px] bg-[#734db8] text-white text-[14px] font-bold disabled:opacity-40">{okLabel}</button>
      </div>
    </div>
  );

  return (
    <BottomSheet title={name} sub={meta} onClose={onClose}>
      {mode === 'rename' && inline('새 이름', name, false, onRename, '바꾸기')}
      {mode === 'sub' && inline('하위 폴더 이름 (예: Day 1)', '', false, onCreateSub, '만들기')}
      {mode === 'note' && inline('이 폴더에 남길 짧은 코멘트 (학생들에게 보여요)', note ?? '', true, onSaveNote, '저장')}
      {mode === 'history' && (
        <div className="max-h-[50vh] overflow-y-auto">
          {quizzes.length === 0 && <p className="text-[13px] text-[#8b859b] py-4 text-center">아직 본 시험이 없어요.</p>}
          {quizzes.map((s, i) => {
            const done = Object.keys(s.results || {}).length;
            const correct = Object.values(s.results || {}).filter(Boolean).length;
            return (
              <div key={s.id}>
                {i > 0 && <Divider inset={0} />}
                <button onClick={() => onOpenQuiz(s)} className="w-full flex items-center gap-3 min-h-[52px] text-left">
                  <span className="text-[16px] font-bold text-[#1a1721]">{s.total}문항</span>
                  <span className="text-[13px] text-[#6f6a80]">{done > 0 ? `${correct}/${done} 정답` : '미완료'}</span>
                  <span className="ml-auto text-[12px] text-[#a39bb5]">{new Date(s.created_at).toLocaleDateString('ko-KR')}</span>
                  <ChevronRight size={16} className="text-[#c9bce6]" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {mode === null && (
        <div>
          {onSelect && <Item first icon={<ListChecks size={20} />} label="단어 고르기 (옮기기 · 삭제)" onClick={onSelect} />}
          {kind === 'mine' && (
            <>
              <Item first={!onSelect} icon={<Pencil size={20} />} label="이름 바꾸기" onClick={() => { setText(name); setMode('rename'); }} />
              <Item icon={<FolderPlus size={20} />} label={subLabel} onClick={() => { setText(''); setMode('sub'); }} />
              <Item icon={<FolderInput size={20} />} label="다른 폴더로 옮기기" onClick={() => setMode('move')} />
              {isMentor && <Item icon={<MessageCircle size={20} />} label="코멘트 남기기" onClick={() => { setText(note ?? ''); setMode('note'); }} />}
            </>
          )}
          {kind === 'shared' && <Item first={!onSelect} icon={<EyeOff size={20} />} label="숨기기" onClick={onHide} />}
          {kind === 'virtual' && onEditFolders && <Item first={!onSelect} icon={<FolderInput size={20} />} label="폴더 편집" onClick={onEditFolders} />}
          <Item first={kind === 'virtual' && !onEditFolders && !onSelect} icon={<History size={20} />} label="시험 기록" onClick={() => setMode('history')} />
          {kind === 'mine' && <Item danger icon={<Trash2 size={20} />} label="폴더 삭제" onClick={onDelete} />}
        </div>
      )}
    </BottomSheet>
  );
}
