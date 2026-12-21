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
          <button onClick={onBack} aria-label="뒤로" className="-ml-2 w-10 h-10 shrink-0 flex items-center justify-center text-neutral-900"><ChevronLeft size={22} /></button>
          <h2 className="flex-1 text-screen font-bold text-neutral-900 tracking-[-0.01em]">폴더 편집</h2>
          <button onClick={onDone} className="min-h-[36px] px-1 text-body font-bold text-primary-800">완료</button>
        </div>
      </ScreenHeader>

      <div className="rounded-card bg-paper">
        {adding ? (
          <div className="flex items-center gap-2 px-4 py-3">
            <input aria-label="새 폴더 이름" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="새 폴더 이름"
              onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) submit(); if (e.key === 'Escape') { setAdding(false); setName(''); } }}
              className="flex-1 min-w-0 h-11 bg-neutral-100 rounded-control px-4 text-section outline-none" />
            <button onClick={submit} disabled={!name.trim()} className="min-h-touch px-3 text-body font-bold text-primary-600 disabled:opacity-40">만들기</button>
            <button onClick={() => { setAdding(false); setName(''); }} className="min-h-touch px-1 text-body text-neutral-500">취소</button>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="w-full text-left px-4 min-h-action text-section font-bold text-primary-600">+ 새 폴더</button>
        )}
      </div>

      <div className="flex items-center px-1 mt-4 mb-2">
        <p className="text-caption text-neutral-500">끌어서 순서를 바꿀 수 있어요</p>
        <button onClick={onSort} className="ml-auto min-h-[36px] px-1 text-caption font-bold text-primary-600">가나다순{sortDir === 'asc' ? ' ↑' : ' ↓'}</button>
      </div>

      <div className="rounded-card bg-paper overflow-hidden">
        {items.length === 0 && <p className="px-4 py-6 text-caption text-neutral-500 text-center">아직 폴더가 없어요. 새 폴더를 만들어 보세요.</p>}
        {items.map((it, i) => {
          const on = selected.has(it.id);
          const canDrag = drag.canDrag(it.id);
          return (
            <div key={it.id} data-fid={it.id}>
              {i > 0 && <Divider inset={18 + it.depth * 22} />}
              <div className={`flex items-center gap-3 min-h-[60px] pr-[10px] ${drag.draggingId === it.id ? 'bg-neutral-100' : on ? 'bg-primary-50' : ''}`} style={{ paddingLeft: 18 + it.depth * 22 }}>
                {it.shared ? (
                  <span className="shrink-0 w-[22px]" />
                ) : (
                  <button onClick={() => onToggle(it.id)} aria-label="선택" className="shrink-0 -m-2 p-2">
                    <span className={`w-[22px] h-[22px] rounded-full flex items-center justify-center ${on ? 'bg-primary-600' : 'border-[1.5px] border-primary-200'}`}>
                      {on && <Check size={14} strokeWidth={3} className="text-white" />}
                    </span>
                  </button>
                )}
                <Folder size={20} strokeWidth={1.8} className="shrink-0 text-primary-700" />
                <div className="flex-1 min-w-0">
                  <p className="text-section font-bold text-neutral-900 truncate">{it.name}{it.shared && <span className="ml-1.5 text-micro font-bold text-neutral-500">멘토</span>}</p>
                  <p className="text-caption text-neutral-500 mt-0.5">{it.count}단어</p>
                </div>
                {canDrag ? (
                  <button aria-label="순서 바꾸기" style={{ touchAction: 'none' }}
                    onPointerDown={e => drag.start(e, it.id)} onPointerMove={drag.move} onPointerUp={drag.end} onPointerCancel={drag.end}
                    className="shrink-0 w-10 h-10 flex items-center justify-center text-primary-300 cursor-grab"><GripVertical size={20} /></button>
                ) : <span className="shrink-0 w-10" />}
              </div>
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <button onClick={onShowHidden} className="mt-3 min-h-[40px] px-1 text-caption text-neutral-500">숨긴 폴더 {hiddenCount}개 · <span className="font-bold text-primary-600">다시 보기</span></button>
      )}

      <div className={`${stickyClass} z-20`}>
        <div className="rounded-card bg-paper shadow-[0_4px_20px_rgba(75,44,131,0.12)] px-4 py-3 flex items-center gap-2">
          <span className="text-body font-bold text-neutral-900 flex-1">{n}개 선택</span>
          <button onClick={onMove} disabled={n === 0} className="inline-flex items-center gap-1.5 min-h-touch px-4 rounded-control bg-primary-100 text-primary-800 text-body font-bold disabled:opacity-40"><FolderInput size={17} /> 옮기기</button>
          <button onClick={onDelete} disabled={n === 0} className="inline-flex items-center gap-1.5 min-h-touch px-4 rounded-control bg-danger-soft text-danger text-body font-bold disabled:opacity-40"><Trash2 size={17} /> 삭제</button>
        </div>
      </div>
    </div>
  );
}
