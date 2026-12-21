import { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Eraser, PenLine, Trash2, Check } from 'lucide-react';

export interface DrawTarget {
  key: string;
  label: string;
}

// 아이패드(애플펜슬)·마우스로 손글씨 풀이를 그려 이미지(PNG)로 저장하는 필기 패드.
// 저장 시 그린 그림을 선택한 칸(문제/내 풀이/정답 풀이/풀이 교정) 모두에 넣어준다.
export function DrawingPad({
  targets,
  initialTarget,
  onCapture,
  onClose,
}: {
  targets: DrawTarget[];
  initialTarget: string;
  onCapture: (file: File, targetKeys: string[]) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const toolRef = useRef<'pen' | 'eraser'>('pen');
  toolRef.current = tool;

  // 펜 색 / 펜 두께(5) / 지우개 크기(5)
  const PEN_COLORS = ['#111111', '#e02424', '#1d4ed8', '#3d8f61', '#7c3aed', '#d97706'];
  const PEN_WIDTHS = [1.6, 2.8, 4.2, 6.5, 10];
  const ERASER_SIZES = [14, 24, 36, 54, 78];
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [penIdx, setPenIdx] = useState(1);
  const [eraserIdx, setEraserIdx] = useState(2);
  const colorRef = useRef(penColor); colorRef.current = penColor;
  const penWRef = useRef(PEN_WIDTHS[penIdx]); penWRef.current = PEN_WIDTHS[penIdx];
  const eraserWRef = useRef(ERASER_SIZES[eraserIdx]); eraserWRef.current = ERASER_SIZES[eraserIdx];

  // 애플펜슬(펜) 사용이 감지되면 손가락(터치)은 무시 — 팜 리젝션
  const penSeen = useRef(false);
  // 더블탭 제스처(펜으로 빠르게 두 번 톡톡) → 펜↔지우개 전환
  const downT = useRef(0);
  const moved = useRef(false);
  const lastTap = useRef(0);

  // 패널 크기 (우측 하단 손잡이를 드래그해 조절)
  const [size, setSize] = useState<{ w: number; h: number }>(() => ({
    w: Math.min(900, window.innerWidth - 24),
    h: Math.round(window.innerHeight * 0.7),
  }));
  const resizing = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  function onResizeMove(e: PointerEvent) {
    const r = resizing.current;
    if (!r) return;
    setSize({
      w: Math.max(320, Math.min(window.innerWidth - 16, r.w + (e.clientX - r.x))),
      h: Math.max(300, Math.min(window.innerHeight - 16, r.h + (e.clientY - r.y))),
    });
  }
  function onResizeUp() {
    resizing.current = null;
    window.removeEventListener('pointermove', onResizeMove);
    window.removeEventListener('pointerup', onResizeUp);
  }
  function onResizeDown(e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', onResizeUp);
  }
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(targets.some(t => t.key === initialTarget) ? [initialTarget] : targets[0] ? [targets[0].key] : []),
  );

  function toggleTarget(k: string) {
    setSelected(prev => {
      const n = new Set(prev);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  }

  // 마운트 + 크기 변경 시 캔버스 재설정 (리사이즈해도 그린 내용 보존)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // 이전 그림 백업
    const prev = document.createElement('canvas');
    prev.width = canvas.width;
    prev.height = canvas.height;
    prev.getContext('2d')?.drawImage(canvas, 0, 0);
    const prevW = canvas.width, prevH = canvas.height;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 백업본을 원래 크기 그대로(좌상단 고정) 다시 그림 → 캔버스 영역만 커지고 그림은 안 늘어남
    if (prevW > 0 && prevH > 0) {
      ctx.drawImage(prev, 0, 0, prevW / dpr, prevH / dpr);
    }
  }, [size]);

  function posOf(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  // 이 포인터를 무시해야 하나? (펜이 감지된 뒤엔 손가락 터치 무시)
  function ignore(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === 'pen') penSeen.current = true;
    return e.pointerType === 'touch' && penSeen.current;
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (ignore(e)) return;
    e.preventDefault();
    canvasRef.current?.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = posOf(e);
    downT.current = e.timeStamp;
    moved.current = false;
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (ignore(e) || !drawing.current || !last.current) return;
    e.preventDefault();
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = posOf(e);
    if (Math.abs(p.x - last.current.x) > 1.5 || Math.abs(p.y - last.current.y) > 1.5) moved.current = true;
    const pressure = e.pressure && e.pressure > 0 ? e.pressure : 0.5;
    if (toolRef.current === 'eraser') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = eraserWRef.current;
    } else {
      ctx.strokeStyle = colorRef.current;
      // 선택한 두께를 기준으로 필압에 따라 살짝 변화
      const base = penWRef.current;
      ctx.lineWidth = base * (0.75 + pressure * 0.5);
    }
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  }

  function onUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (drawing.current && e.pointerType === 'pen' && !moved.current && e.timeStamp - downT.current < 250) {
      // 펜으로 톡 (거의 안 움직이고 짧게) → 더블탭이면 지우개 전환
      if (lastTap.current && e.timeStamp - lastTap.current < 400) {
        setTool(t => (t === 'pen' ? 'eraser' : 'pen'));
        lastTap.current = 0;
      } else {
        lastTap.current = e.timeStamp;
      }
    }
    drawing.current = false;
    last.current = null;
  }

  function clearAll() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.width, rect.height);
  }

  function save() {
    const keys = selected.size ? [...selected] : [initialTarget];
    canvasRef.current?.toBlob(blob => {
      if (!blob) return;
      onCapture(new File([blob], `handwriting-${Date.now()}.png`, { type: 'image/png' }), keys);
    }, 'image/png');
  }

  const toolBtn = (active: boolean) =>
    `flex items-center gap-1.5 px-3 py-2 rounded-xl text-caption font-bold whitespace-nowrap transition-colors ${
      active ? 'bg-primary-600 text-white' : 'bg-paper text-neutral-600 border border-line'
    }`;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3">
      <div
        className="relative bg-neutral-800 rounded-2xl flex flex-col overflow-hidden shadow-xl max-w-full max-h-full"
        style={{ width: size.w, height: size.h }}
      >
        <div className="flex items-center gap-2 px-3 py-2 bg-neutral-900">
          <button onClick={() => setTool('pen')} className={toolBtn(tool === 'pen')}>
            <PenLine size={16} /> 펜
          </button>
          <button onClick={() => setTool('eraser')} className={toolBtn(tool === 'eraser')}>
            <Eraser size={16} /> 지우개
          </button>
          <button onClick={clearAll} aria-label="전체 지우기" title="전체 지우기" className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl text-caption font-bold whitespace-nowrap bg-paper text-danger border border-line">
            <Trash2 size={16} /> <span className="hidden sm:inline">전체 지우기</span>
          </button>
          <div className="ml-auto flex gap-2">
            <button onClick={onClose} aria-label="취소" title="취소" className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl text-caption font-bold whitespace-nowrap bg-paper/10 text-white">
              <X size={16} /> <span className="hidden sm:inline">취소</span>
            </button>
            <button onClick={save} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-caption font-bold whitespace-nowrap bg-primary-600 text-white hover:bg-primary-600">
              <Check size={16} /> 저장
            </button>
          </div>
        </div>

        {/* 펜 색·두께 / 지우개 크기 */}
        <div className="flex items-center gap-3 flex-wrap px-3 py-2 bg-neutral-800 border-t border-paper/5">
          {tool === 'pen' ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-micro text-white/60 font-semibold mr-0.5">색</span>
                {PEN_COLORS.map(c => (
                  <button
                    key={c}
                    onClick={() => setPenColor(c)}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${penColor === c ? 'border-paper scale-110' : 'border-paper/25'}`}
                    style={{ backgroundColor: c }}
                    aria-label={`펜 색 ${c}`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-micro text-white/60 font-semibold mr-0.5">두께</span>
                {PEN_WIDTHS.map((w, i) => (
                  <button
                    key={w}
                    onClick={() => setPenIdx(i)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${penIdx === i ? 'bg-primary-600' : 'bg-paper/10'}`}
                    aria-label={`펜 두께 ${i + 1}`}
                  >
                    <span className="rounded-full bg-paper block" style={{ width: Math.min(18, w + 3), height: Math.min(18, w + 3) }} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="text-micro text-white/60 font-semibold mr-0.5">지우개 크기</span>
              {ERASER_SIZES.map((w, i) => (
                <button
                  key={w}
                  onClick={() => setEraserIdx(i)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${eraserIdx === i ? 'bg-primary-600' : 'bg-paper/10'}`}
                  aria-label={`지우개 크기 ${i + 1}`}
                >
                  <span className="rounded-full border border-paper/70 bg-paper/30 block" style={{ width: Math.min(24, w / 3 + 6), height: Math.min(24, w / 3 + 6) }} />
                </button>
              ))}
            </div>
          )}
        </div>

        {targets.length > 1 && (
          <div className="flex items-center gap-1.5 flex-wrap px-3 py-2 bg-neutral-800 border-t border-paper/5">
            <span className="text-micro text-white/60 font-semibold mr-1">넣을 칸:</span>
            {targets.map(t => {
              const on = selected.has(t.key);
              return (
                <button
                  key={t.key}
                  onClick={() => toggleTarget(t.key)}
                  className={`text-micro font-bold px-2.5 py-1 rounded-full border transition-colors ${
                    on ? 'bg-primary-100 text-primary-600 border-primary-200' : 'bg-transparent text-white/70 border-paper/25'
                  }`}
                >
                  {on ? '✓ ' : ''}{t.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 p-2 min-h-0">
          <canvas
            ref={canvasRef}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onUp}
            className="w-full h-full rounded-lg bg-paper"
            style={{ touchAction: 'none' }}
          />
        </div>
        <p className="text-center text-micro text-white/50 pb-2">애플펜슬로 화면을 빠르게 두 번 톡 치면 지우개로 바뀌어요. 펜을 쓰면 손(손바닥)은 인식하지 않아요.</p>

        {/* 우측 하단 리사이즈 손잡이 — 드래그해서 패널 크기 조절 */}
        <div
          onPointerDown={onResizeDown}
          className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1.5 cursor-nwse-resize touch-none"
          style={{ touchAction: 'none' }}
          aria-label="크기 조절"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" className="text-white/55">
            <path d="M11 1 L1 11 M11 5 L5 11 M11 9 L9 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" />
          </svg>
        </div>
      </div>
    </div>,
    document.body,
  );
}
