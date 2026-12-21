import { useEffect, useRef, useState } from 'react';
import { Eraser, RotateCcw, Check, X } from 'lucide-react';

// 손글씨 입력용 간단한 그리기 캔버스. '완료' 하면 그린 내용을 PNG File로 넘겨준다.
export function DrawCanvas({ onDone, onClose }: { onDone: (file: File) => void; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [erase, setErase] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * ratio; c.height = h * ratio;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  function pos(e: React.PointerEvent) {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e: React.PointerEvent) {
    e.preventDefault();
    drawing.current = true;
    last.current = pos(e);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return;
    const ctx = canvasRef.current!.getContext('2d')!;
    const p = pos(e);
    ctx.strokeStyle = erase ? '#ffffff' : '#1c1c1c';
    ctx.lineWidth = erase ? 22 : 3;
    ctx.beginPath();
    ctx.moveTo(last.current!.x, last.current!.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    if (!dirty) setDirty(true);
  }
  function up() { drawing.current = false; last.current = null; }

  function clear() {
    const c = canvasRef.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.clientWidth, c.clientHeight);
    setDirty(false);
  }
  function done() {
    const c = canvasRef.current!;
    c.toBlob(blob => {
      if (!blob) return;
      onDone(new File([blob], `handwriting-${Date.now()}.png`, { type: 'image/png' }));
    }, 'image/png');
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-md bg-paper rounded-2xl p-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-caption font-bold text-neutral-600">✏️ 손글씨로 풀이 쓰기</span>
          <button onClick={onClose} className="text-neutral-500 hover:text-neutral-600"><X size={18} /></button>
        </div>
        <canvas
          ref={canvasRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          className="w-full h-64 rounded-xl border border-line touch-none bg-paper"
          style={{ touchAction: 'none' }}
        />
        <div className="flex items-center gap-2 mt-2">
          <button onClick={() => setErase(v => !v)} className={`inline-flex items-center gap-1 text-micro font-bold px-2.5 py-2 rounded-lg border ${erase ? 'bg-danger-soft border-[#f6c1a8] text-primary-600' : 'bg-paper border-line text-neutral-600'}`}>
            <Eraser size={13} /> 지우개
          </button>
          <button onClick={clear} className="inline-flex items-center gap-1 text-micro font-bold px-2.5 py-2 rounded-lg border bg-paper border-line text-neutral-600">
            <RotateCcw size={13} /> 전체 지우기
          </button>
          <button
            onClick={done}
            disabled={!dirty}
            className="ml-auto inline-flex items-center gap-1 text-caption font-bold px-4 py-2 rounded-xl bg-primary-600 text-white hover:bg-primary-600 disabled:opacity-50"
          >
            <Check size={15} /> 이 풀이로 답하기
          </button>
        </div>
      </div>
    </div>
  );
}
