import { useRef } from 'react';
import { Camera, Paperclip, X } from 'lucide-react';
import { PreviewThumb } from '@/components/ImageViewer';

export interface PhotoItem { file: File; preview: string }

// 게시글/오답노트 작성 시 사진 여러 장 첨부 — 카메라(1장씩) + 파일선택(여러 장) + 개별 삭제 가능한 그리드 미리보기
export function MultiPhotoAttach({
  items, onAdd, onRemove, onCameraClick, disabled,
}: {
  items: PhotoItem[];
  onAdd: (files: File[]) => void;
  onRemove: (index: number) => void;
  onCameraClick: () => void;
  disabled?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input
        ref={fileRef} type="file" accept="image/*" multiple className="hidden"
        onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) onAdd(files); }}
      />
      <div className="flex gap-2 mt-2">
        <button
          type="button" onClick={onCameraClick} disabled={disabled}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary-100 text-primary-800 text-caption font-bold hover:bg-success transition-colors disabled:opacity-60"
        >
          <Camera size={16} /> 카메라
        </button>
        <button
          type="button" onClick={() => fileRef.current?.click()} disabled={disabled}
          className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-paper text-neutral-600 border border-line text-caption font-bold hover:border-primary-500 transition-colors disabled:opacity-60"
        >
          <Paperclip size={16} /> 파일 첨부 (여러 장)
        </button>
      </div>
      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mt-2">
          {items.map((it, i) => (
            <div key={i} className="relative">
              <PreviewThumb src={it.preview} alt={`첨부 ${i + 1}`} className="w-full aspect-square object-cover rounded-lg border border-line bg-primary-100" />
              <button
                type="button" onClick={() => onRemove(i)}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70"
                aria-label="사진 제거"
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
