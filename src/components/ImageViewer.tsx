import { useState } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw, FileText } from 'lucide-react';
import { useSignedUrl } from '@/lib/useSignedUrl';

// PDF 여부 판단 (URL 확장자 또는 data:application/pdf)
export function isPdf(src?: string) {
  return !!src && (/\.pdf($|\?)/i.test(src) || src.startsWith('data:application/pdf'));
}

// 전체화면 이미지 뷰어 — ＋/− 로 크기 조정, 커지면 스크롤로 이동
export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  return (
    <div className="fixed inset-0 z-[70] bg-black/90 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-end gap-2 px-3 py-2 shrink-0" onClick={e => e.stopPropagation()}>
        <button onClick={() => setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))} className="w-9 h-9 flex items-center justify-center rounded-lg bg-paper/15 text-white hover:bg-paper/25" aria-label="축소"><ZoomOut size={18} /></button>
        <span className="text-white text-caption font-semibold w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom(z => Math.min(5, +(z + 0.25).toFixed(2)))} className="w-9 h-9 flex items-center justify-center rounded-lg bg-paper/15 text-white hover:bg-paper/25" aria-label="확대"><ZoomIn size={18} /></button>
        <button onClick={() => setZoom(1)} className="w-9 h-9 flex items-center justify-center rounded-lg bg-paper/15 text-white hover:bg-paper/25" aria-label="원래대로"><RotateCcw size={16} /></button>
        <button onClick={onClose} className="ml-1 flex items-center gap-1 px-3 h-9 rounded-lg bg-paper/15 text-white text-caption font-bold hover:bg-paper/25"><X size={16} /> 닫기</button>
      </div>
      <div className="flex-1 overflow-auto flex items-start justify-center p-2" onClick={e => e.stopPropagation()}>
        <img
          src={src}
          alt="확대 이미지"
          style={{ width: `${zoom * 100}%`, maxWidth: 'none' }}
          className="rounded-lg select-none"
          draggable={false}
        />
      </div>
      <p className="text-center text-micro text-white/50 pb-2 shrink-0">＋/− 로 크기 조절 · 바깥을 누르면 닫혀요</p>
    </div>
  );
}

// 입력칸 첨부 미리보기 — 이미지면 그대로, PDF면 파일 칩
export function PreviewThumb({ src, alt, className }: { src: string; alt?: string; className?: string }) {
  if (isPdf(src)) {
    return (
      <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-primary-100 px-3 py-2 text-caption font-semibold text-neutral-600">
        <FileText size={16} className="text-danger" /> PDF 첨부됨
      </span>
    );
  }
  return <img src={src} alt={alt} className={className} />;
}

// 확대 뷰어 없이 그냥 보여주기만 하는 이미지 (썸네일 등).
// 저장된 스토리지 경로를 받아 서명 URL로 바꿔 그린다.
export function SignedImg({ src, alt, className }: { src: string; alt?: string; className?: string }) {
  const url = useSignedUrl(src);
  if (!url) return <div className={`${className ?? ''} bg-primary-100 animate-pulse`} />;
  return <img src={url} alt={alt} className={className} />;
}

// 여러 장 첨부된 사진을 그리드로 보여줌 (1장이면 그냥 크게, 2장 이상이면 그리드)
export function ImageGallery({ urls, alt, className }: { urls: string[]; alt?: string; className?: string }) {
  if (urls.length === 0) return null;
  if (urls.length === 1) return <ZoomableImage src={urls[0]} alt={alt} className={className} />;
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {urls.map((u, i) => (
        <ZoomableImage key={i} src={u} alt={`${alt ?? '첨부'} ${i + 1}`} className={`${className ?? ''} !max-h-[45vh]`} />
      ))}
    </div>
  );
}

// 썸네일을 누르면 전체화면 뷰어가 열리는 이미지
// src 로는 저장된 스토리지 경로를 받는다. note-images 는 private 버킷이라
// 그릴 때마다 서명 URL을 발급받아야 한다 (옛 공개 URL·data: 미리보기도 그대로 통과).
export function ZoomableImage({ src, alt, className }: { src: string; alt?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const url = useSignedUrl(src);

  // PDF는 확대 뷰어 대신 새 탭으로 열리는 링크 칩으로 표시
  if (isPdf(src)) {
    return (
      <a
        href={url ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={!url}
        className={`inline-flex items-center gap-2 rounded-lg border border-line bg-primary-100 px-3 py-2 text-caption font-semibold text-neutral-600 transition-colors ${url ? 'hover:border-primary-500' : 'opacity-60 pointer-events-none'}`}
      >
        <FileText size={16} className="text-danger" /> PDF 열기
      </a>
    );
  }

  // 서명 발급 전에는 같은 자리에 자리표시자를 둬서 화면이 튀지 않게 한다.
  if (!url) return <div className={`${className ?? ''} min-h-24 bg-primary-100 animate-pulse`} />;

  return (
    <>
      <img
        src={url}
        alt={alt}
        onClick={() => setOpen(true)}
        className={`${className ?? ''} cursor-zoom-in`}
      />
      {open && <ImageViewer src={url} onClose={() => setOpen(false)} />}
    </>
  );
}
