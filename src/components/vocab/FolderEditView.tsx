import { useState } from 'react';
import { Check, Folder, FolderInput, GripVertical, Trash2, ChevronLeft } from 'lucide-react';
import { Divider, ScreenHeader } from './Sheet';

export interface EditItem { id: string; name: string; depth: number; shared: boolean; count: number; none?: boolean }

// 폴더 편집 화면: 새 폴더 · 순서(끌기/가나다순) · 여러 개 골라 옮기기/삭제
export function FolderEditView({ items, selected, onToggle, onCreate, sortDir, onSort, drag, hiddenCount, onShowHidden, onBack, onDone, onMove, onDelete, stickyClass, hideTopBar }: {
  items: EditItem[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onCreate: (name: string) => void;
  sortDir: 'asc' | 'desc';
  onSort: () => void;
  drag: { draggingId: string | null; start: (e: React.PointerEvent, id: string) => void; move: (e: React.PointerEvent) => void; end: () => void; canDrag: (id: string) => boolean };
  hiddenCount: number;
  onShowHidden: () => void;
  onBack: () => void;
  onDone: () => void;
  onMove: () => void;
  onDelete: () => void;
  stickyClass: string;
  hideTopBar?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const submit = () => { if (!name.trim()) return; onCreate(name); setName(''); setAdding(false); };
  const n = selected.size;
  return (
    <div className="mt-3">
      <ScreenHeader hideTopBar={hideTopBar}>
        <div className="flex items-center gap-1 mb-3">
          <button onClick={onBack} aria-label="뒤로" className="-ml-2 w-10 h-10 shrink-0 flex items-center justify-center text-[#1a1721]"><ChevronLeft size={22} /></button>
          <h2 className="flex-1 text-[24px] font-bold text-[#1a1721] tracking-[-0.01em]">폴더 편집</h2>
          <button onClick={onDone} className="min-h-[36px] px-1 text-[14px] font-bold text-[#4b2c83]">완료</button>
        </div>
      </ScreenHeader>

      <div className="rounded-[20px] bg-white">
        {adding ? (
          <div className="flex items-center gap-2 px-[18px] py-3">
            <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="새 폴더 이름"
              onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') { setAdding(false); setName(''); } }}
              className="flex-1 min-w-0 h-11 bg-[#f6f3fb] rounded-[14px] px-4 text-[16px] outline-none" />
            <button onClick={submit} disabled={!name.trim()} className="min-h-[44px] px-3 text-[14px] font-bold text-[#734db8] disabled:opacity-40">만들기</button>
            <button onClick={() => { setAdding(false); setName(''); }} className="min-h-[44px] px-1 text-[14px] text-[#8b859b]">취소</button>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full text-left px-[18px] min-h-[52px] text-[16px] font-bold text-[#734db8]">+ 새 폴더</button>
        )}
      </div>

      <div className="flex items-center px-1 mt-4 mb-2">
        <p className="text-[13px] text-[#8b859b]">끌어서 순서를 바꿀 수 있어요</p>
        <button onClick={onSort} className="ml-auto min-h-[36px] px-1 text-[13px] font-bold text-[#734db8]">가나다순{sortDir === 'asc' ? ' ↑' : ' ↓'}</button>
      </div>

      <div className="rounded-[20px] bg-white overflow-hidden">
        {items.length === 0 && <p className="px-[18px] py-6 text-[13px] text-[#8b859b] text-center">아직 폴더가 없어요. 새 폴더를 만들어 보세요.</p>}
        {items.map((it, i) => {
          const on = selected.has(it.id);
          const canDrag = drag.canDrag(it.id);
          return (
            <div key={it.id} data-fid={it.id}>
              {i > 0 && <Divider inset={18 + it.depth * 22} />}
              <div className={`flex items-center gap-3 min-h-[60px] pr-[10px] ${drag.draggingId === it.id ? 'bg-[#f6f3fb]' : on ? 'bg-[#faf7ff]' : ''}`} style={{ paddingLeft: 18 + it.depth * 22 }}>
                {it.shared ? (
                  <span className="shrink-0 w-[22px]" />
                ) : (
                  <button onClick={() => onToggle(it.id)} aria-label="선택" className="shrink-0 -m-2 p-2">
                    <span className={`w-[22px] h-[22px] rounded-full flex items-center justify-center ${on ? 'bg-[#734db8]' : 'border-[1.5px] border-[#d8cfe9]'}`}>
                      {on && <Check size={14} strokeWidth={3} className="text-white" />}
                    </span>
                  </button>
                )}
                <Folder size={20} strokeWidth={1.8} className="shrink-0 text-[#8f6bd0]" />
                <div className="flex-1 min-w-0">
                  <p className="text-[16px] font-bold text-[#1a1721] truncate">{it.name}{it.shared && <span className="ml-1.5 text-[11px] font-bold text-[#8b859b]">멘토</span>}</p>
                  <p className="text-[13px] text-[#a39bb5] mt-0.5">{it.count}단어</p>
                </div>
                {canDrag ? (
                  <button aria-label="순서 바꾸기" style={{ touchAction: 'none' }}
                    onPointerDown={e => drag.start(e, it.id)} onPointerMove={drag.move} onPointerUp={drag.end} onPointerCancel={drag.end}
                    className="shrink-0 w-10 h-10 flex items-center justify-center text-[#c3b8db] cursor-grab"><GripVertical size={20} /></button>
                ) : <span className="shrink-0 w-10" />}
              </div>
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <button onClick={onShowHidden} className="mt-3 min-h-[40px] px-1 text-[13px] text-[#8b859b]">숨긴 폴더 {hiddenCount}개 · <span className="font-bold text-[#734db8]">다시 보기</span></button>
      )}

      <div className={`${stickyClass} z-20`}>
        <div className="rounded-[20px] bg-white shadow-[0_4px_20px_rgba(75,44,131,0.12)] px-4 py-3 flex items-center gap-2">
          <span className="text-[14px] font-bold text-[#1a1721] flex-1">{n}개 선택</span>
          <button onClick={onMove} disabled={n === 0} className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-[14px] bg-[#f1ecfa] text-[#4b2c83] text-[14px] font-bold disabled:opacity-40"><FolderInput size={17} /> 옮기기</button>
          <button onClick={onDelete} disabled={n === 0} className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-[14px] bg-[#fdf0f0] text-[#d65454] text-[14px] font-bold disabled:opacity-40"><Trash2 size={17} /> 삭제</button>
        </div>
      </div>
    </div>
  );
}
