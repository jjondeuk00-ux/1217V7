import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, FileText, Image as ImageIcon, X } from 'lucide-react';

// 파일 끌어다 놓기 공용 칸: 누르면 파일 고르기, 컴퓨터에서 끌어다 놓으면 바로 첨부.
// accept 와 맞지 않는 파일은 걸러서 onReject 로 알려 줘요.

export function matchesAccept(f: File, accept: string): boolean {
  const rules = accept.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return true;
  const type = (f.type || '').toLowerCase();
  const name = f.name.toLowerCase();
  return rules.some((r) => (r.startsWith('.') ? name.endsWith(r) : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : type === r || (r === 'application/pdf' && name.endsWith('.pdf'))));
}

// 칸 밖에 떨어뜨려도 브라우저가 파일을 열어 버리지 않게 (화면에 칸이 있는 동안만)
export function useWindowDropGuard() {
  useEffect(() => {
    const stop = (e: DragEvent) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, []);
}

export function DropLabel({ accept, multiple = true, onFiles, onReject, className = '', disabled, children }: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  onReject?: (rejected: File[]) => void;
  className?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [drag, setDrag] = useState(false);
  useWindowDropGuard();
  const take = (list: FileList | null | undefined) => {
    const all = Array.from(list || []);
    const ok = all.filter((f) => matchesAccept(f, accept));
    const bad = all.filter((f) => !matchesAccept(f, accept));
    if (bad.length) onReject?.(bad);
    const use = multiple ? ok : ok.slice(0, 1);
    if (use.length) onFiles(use);
  };
  return (
    <label
      onDragEnter={(e) => { if (disabled) return; e.preventDefault(); setDrag(true); }}
      onDragOver={(e) => { if (disabled) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!drag) setDrag(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (!disabled) take(e.dataTransfer.files); }}
      className={`relative ${disabled ? 'cursor-default' : 'cursor-pointer'} ${className} ${drag ? 'ring-2 ring-[#734db8] ring-offset-1 bg-[#f1ecfa]' : ''}`}
    >
      {children}
      {drag && (
        <span className="absolute inset-0 rounded-[inherit] bg-[#f1ecfa]/90 flex items-center justify-center text-[14px] font-bold text-[#734db8] pointer-events-none">
          여기에 놓으면 올라가요
        </span>
      )}
      <input type="file" accept={accept} multiple={multiple} disabled={disabled} className="hidden"
        onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
    </label>
  );
}

// 첨부한 파일 목록: 끌어다 놓거나 고른 뒤 무엇이 붙었는지 바로 보이게 (이름 · 크기 · 빼기)
export function AttachedFiles({ items, onRemove, className = '' }: {
  items: { id: string; name: string; size?: number | null }[];
  onRemove?: (id: string) => void;
  className?: string;
}) {
  if (!items.length) return null;
  const sz = (n?: number | null) => (n == null ? '' : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
  return (
    <div className={`rounded-2xl bg-white border border-[#e0d5f3] divide-y divide-[#e0d5f3] ${className}`}>
      {items.map((it) => {
        const pdf = /\.pdf$/i.test(it.name);
        const img = /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(it.name);
        return (
          <div key={it.id} className="flex items-center gap-2.5 px-3.5 py-2.5">
            <span className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 ${pdf ? 'bg-[#fdecec] text-[#d65454]' : 'bg-[#f1ecfa] text-[#734db8]'}`}>{img ? <ImageIcon size={15} /> : <FileText size={15} />}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-bold text-[#30253f] truncate">{it.name}</span>
              <span className="flex items-center gap-1 text-[12px] font-bold text-[#3d8f61]"><CheckCircle2 size={12} /> 첨부됐어요{it.size != null ? ` · ${sz(it.size)}` : ''}</span>
            </span>
            {onRemove && <button type="button" onClick={() => onRemove(it.id)} aria-label={`${it.name} 빼기`} className="shrink-0 p-1.5 rounded-lg text-[#8b859b] hover:bg-[#f4f0fb]"><X size={15} /></button>}
          </div>
        );
      })}
    </div>
  );
}
