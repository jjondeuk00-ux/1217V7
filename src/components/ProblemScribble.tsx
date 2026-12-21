import { useRef, useState } from 'react';
import { AnnotateOverlay, type AnnotateHandle } from '@/components/AnnotateOverlay';
import { Pencil, Eraser, Undo2, Trash2 } from 'lucide-react';

// 문제(지문·선지) 위에 태블릿 펜슬로 필기할 수 있는 범용 래퍼. 저장 없이 일회성(ephemeral).
// 필기 ON이면 오버레이가 포인터를 받아 지문·선지 위에 그린다. OFF면 평소처럼 선택/스크롤.
const PEN_COLORS = ['#111111', '#e02424', '#2563eb'];

export function ProblemScribble({ children }: { children: React.ReactNode }) {
  const [on, setOn] = useState(false);
  const [color, setColor] = useState(PEN_COLORS[0]);
  const [erase, setErase] = useState(false);
  const [penWidth, setPenWidth] = useState(3.5);
  const ref = useRef<AnnotateHandle>(null);

  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
        <button onClick={() => { setOn(o => !o); setErase(false); }}
          className={`inline-flex items-center gap-1 text-micro font-bold rounded-md px-2 py-1 border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line hover:border-primary-500'}`}>
          <Pencil size={13} /> 펜 필기{on ? ' 켜짐' : ''}
        </button>
        {on && (
          <>
            {PEN_COLORS.map(c => (
              <button key={c} onClick={() => { setColor(c); setErase(false); }} aria-label="펜 색"
                className={`w-6 h-6 rounded-full border-2 ${!erase && color === c ? 'border-primary-600 scale-110' : 'border-paper'} shadow`} style={{ background: c }} />
            ))}
            {[2, 3.5, 6].map(w => (
              <button key={w} onClick={() => { setPenWidth(w); setErase(false); }} aria-label="펜 굵기"
                className={`w-6 h-6 rounded-lg border flex items-center justify-center ${!erase && penWidth === w ? 'border-primary-600 bg-primary-100' : 'border-line bg-paper'}`}>
                <span className="rounded-full bg-[#333]" style={{ width: w + 1, height: w + 1 }} />
              </button>
            ))}
            <button onClick={() => setErase(e => !e)} className={`inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 border ${erase ? 'bg-warning-soft border-warning/30 text-warning' : 'bg-paper border-line text-neutral-600'}`}><Eraser size={13} /> 지우개</button>
            <button onClick={() => ref.current?.undo()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-line text-neutral-600"><Undo2 size={13} /></button>
            <button onClick={() => ref.current?.clear()} className="inline-flex items-center gap-1 text-micro font-bold rounded-lg px-2 py-1 bg-paper border border-danger-soft text-danger"><Trash2 size={13} /></button>
          </>
        )}
      </div>
      <div className="relative" style={{ touchAction: on ? 'none' : undefined }}>
        {children}
        {on && <AnnotateOverlay ref={ref} ephemeral idValue="scribble" page={0} active color={color} erase={erase} penWidth={penWidth} />}
      </div>
    </div>
  );
}
