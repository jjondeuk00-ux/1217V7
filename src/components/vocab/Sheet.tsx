import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { registerSubHeader } from '@/lib/topbar';
import { portalTarget, trapDialog } from '@/lib/appViewport';

// 단어장 공용 바텀시트: 어두운 반투명 배경 + 흰 라운드 시트 + 손잡이 + 제목/닫기
export function BottomSheet({ title, sub, onClose, children, titleSize = 19 }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; titleSize?: number }) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => panel.current ? trapDialog(panel.current, () => close.current()) : undefined, []);
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-neutral-900/40" onClick={onClose} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : '상세 옵션'}>
      <div ref={panel} tabIndex={-1} className="kk-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="kk-sheet-grip" aria-hidden="true"
          onPointerDown={(e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (drag.current !== null) panel.current?.style.setProperty('--kk-drag', `${Math.max(0, e.clientY - drag.current)}px`); }}
          onPointerCancel={() => { drag.current = null; panel.current?.style.removeProperty('--kk-drag'); }}
          onPointerUp={(e) => { if (drag.current !== null && e.clientY - drag.current > 72) onClose(); drag.current = null; panel.current?.style.removeProperty('--kk-drag'); }}>
          <span className="h-1 w-10 rounded-pill bg-neutral-300" />
        </div>
        <div className="flex items-start gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <p className={`font-bold text-neutral-900 ${titleSize >= 22 ? 'text-screen' : 'text-section'}`}>{title}</p>
            {sub && <p className="mt-1 text-caption text-neutral-600">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="닫기" className="kk-icon -mr-2 -mt-1"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>, portalTarget());
}

// 둥근 트랙 세그먼트 (단어 추가 시트 · 모르는/아는 단어)
export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { k: T; label: string }[] }) {
  return (
    <div className="kk-segment">
      {items.map((it) => (
        <button key={it.k} onClick={() => onChange(it.k)} aria-pressed={value === it.k}
          className={`kk-chip flex-1 !rounded-control ${value === it.k ? 'bg-paper text-primary-800 shadow-card' : 'text-neutral-600'}`}>{it.label}</button>
      ))}
    </div>
  );
}

// 앱 상단 바를 숨기고(뒤로가기가 한 겹으로 보이게) 화면 머리를 그려요
export function ScreenHeader({ hideTopBar, children }: { hideTopBar?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (!hideTopBar || !ref.current) return; return registerSubHeader(ref.current); }, [hideTopBar]);
  return <div ref={ref} data-subheader={hideTopBar ? '' : undefined}>{children}</div>;
}

// 흰 카드 안 목록 사이 가는 구분선 (왼쪽 들여쓰기)
export function Divider({ inset = 18 }: { inset?: number }) {
  return <div className="h-px bg-line" style={{ marginLeft: inset, marginRight: 18 }} />;
}
