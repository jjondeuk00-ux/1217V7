import { useEffect, useRef, useState } from 'react';
import { ImageIcon, FolderOpen, Images, ChevronDown } from 'lucide-react';

// "사진" 버튼 — 누르면 [앨범/사진에서] · [파일에서] 선택지를 드롭다운으로 보여준다.
// (웹에서는 둘 다 파일 선택창을 열지만, 모바일에선 앨범=사진보관함, 파일=파일앱으로 우선 안내됨)
export function PhotoPickButton({
  onPick,
  disabled,
  color = 'green',
  multiple = false,
}: {
  onPick: (file: File) => void;
  disabled?: boolean;
  color?: 'green' | 'violet';
  /** 여러 장 한 번에 선택 허용 — 선택한 장수만큼 onPick이 순서대로 호출됨 */
  multiple?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function handle(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setOpen(false);
    files.forEach(onPick);
  }

  const hover = color === 'violet' ? 'hover:border-primary-200' : 'hover:border-primary-500';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg bg-paper text-neutral-600 border border-line text-micro font-bold ${hover} transition-colors disabled:opacity-60`}
      >
        <ImageIcon size={13} /> 사진 <ChevronDown size={11} />
      </button>
      {open && (
        <div className="absolute left-0 bottom-full mb-1 z-30 w-40 bg-paper border border-line rounded-lg shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={() => albumRef.current?.click()}
            className="flex items-center gap-2 w-full px-3 py-2.5 text-micro font-semibold text-neutral-600 hover:bg-neutral-50"
          >
            <Images size={14} /> 앨범(사진)에서
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 w-full px-3 py-2.5 text-micro font-semibold text-neutral-600 hover:bg-neutral-50 border-t border-neutral-50"
          >
            <FolderOpen size={14} /> 파일·PDF에서
          </button>
        </div>
      )}
      {/* 앨범: 이미지 우선(모바일에서 사진보관함), 파일: 파일앱/브라우저 */}
      <input ref={albumRef} type="file" accept="image/*" multiple={multiple} className="hidden" onChange={handle} />
      <input ref={fileRef} type="file" accept="image/*,.heic,.heif,.webp,.pdf" multiple={multiple} className="hidden" onChange={handle} />
    </div>
  );
}
