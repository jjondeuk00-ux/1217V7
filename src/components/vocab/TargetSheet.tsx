import { useState } from 'react';
import { Folder, Library } from 'lucide-react';
import { BottomSheet, Divider } from './Sheet';

export interface Target { id: string; label: string; depth: number; shared?: boolean }

// 폴더를 고르는 시트: (맨 위 특별 항목) + 폴더 목록 + (선택) 새 폴더로 묶기
export function TargetSheet({ title, sub, targets, topOptions = [], onPick, onNewFolder, onClose }: {
  title: string; sub?: string;
  targets: Target[];
  topOptions?: { id: string; label: string }[];
  onPick: (id: string) => void;
  onNewFolder?: (name: string) => void;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const rowCls = 'w-full flex items-center gap-3 min-h-action text-left';
  return (
    <BottomSheet title={title} sub={sub} onClose={onClose}>
      <div className="max-h-[52vh] overflow-y-auto">
        {topOptions.map((o, i) => (
          <div key={o.id}>
            {i > 0 && <Divider inset={32} />}
            <button onClick={() => onPick(o.id)} className={rowCls}>
              <Library size={20} className="shrink-0 text-primary-800" />
              <span className="text-section text-neutral-900">{o.label}</span>
            </button>
            <Divider inset={32} />
          </div>
        ))}
        {targets.map((t, i) => (
          <div key={t.id}>
            {i > 0 && <Divider inset={32 + t.depth * 22} />}
            <button onClick={() => onPick(t.id)} className={rowCls} style={{ paddingLeft: t.depth * 22 }}>
              <Folder size={20} strokeWidth={1.8} className="shrink-0 text-primary-700" />
              <span className="text-section text-neutral-900 truncate">{t.label}</span>
              {t.shared && <span className="text-micro font-bold text-neutral-500">멘토</span>}
            </button>
          </div>
        ))}
        {targets.length === 0 && topOptions.length === 0 && <p className="text-caption text-neutral-500 py-4 text-center">옮길 수 있는 폴더가 없어요.</p>}
      </div>
      {onNewFolder && (
        <div className="mt-3 pt-3 border-t border-line">
          {adding ? (
            <div className="flex items-center gap-2">
              <input aria-label="새 폴더 이름" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="새 폴더 이름"
                onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) && name.trim()) onNewFolder(name); }}
                className="flex-1 min-w-0 h-11 bg-neutral-100 rounded-control px-4 text-section outline-none" />
              <button onClick={() => name.trim() && onNewFolder(name)} disabled={!name.trim()} className="min-h-touch px-4 rounded-control bg-primary-600 text-white text-body font-bold disabled:opacity-40">묶기</button>
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="min-h-touch text-section font-bold text-primary-600">+ 새 폴더로 묶기</button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
