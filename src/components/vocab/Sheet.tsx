import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { registerSubHeader } from '@/lib/topbar';

// 단어장 공용 바텀시트: 어두운 반투명 배경 + 흰 라운드 시트 + 손잡이 + 제목/닫기
export function BottomSheet({ title, sub, onClose, children, titleSize = 19 }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; titleSize?: number }) {
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#1a1721]/30" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-[560px] bg-white rounded-t-[28px] pt-2.5 px-5 pb-[calc(20px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto w-10 h-1 rounded-full bg-[#e3dcef] mb-3" />
        <div className="flex items-start gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[#1a1721] truncate" style={{ fontSize: titleSize }}>{title}</p>
            {sub && <p className="text-[13px] text-[#8b859b] mt-0.5">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="닫기" className="shrink-0 -mr-2 -mt-1 w-10 h-10 flex items-center justify-center text-[#8b859b]"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}

// 둥근 트랙 세그먼트 (단어 추가 시트 · 모르는/아는 단어)
export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { k: T; label: string }[] }) {
  return (
    <div className="flex bg-[#ebe4f8] rounded-[14px] p-1">
      {items.map((it) => (
        <button key={it.k} onClick={() => onChange(it.k)}
          className={`flex-1 min-h-[36px] text-[14px] font-bold py-2 rounded-[11px] transition-colors ${value === it.k ? 'bg-white text-[#4b2c83] shadow-sm' : 'text-[#6f6a80]'}`}>{it.label}</button>
      ))}
    </div>
  );
}

// 앱 상단 바를 숨기고(뒤로가기가 한 겹으로 보이게) 화면 머리를 그려요
export function ScreenHeader({ hideTopBar, children }: { hideTopBar?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (!hideTopBar || !ref.current) return; return registerSubHeader(ref.current); }, [hideTopBar]);
  return <div ref={ref}>{children}</div>;
}

// 흰 카드 안 목록 사이 가는 구분선 (왼쪽 들여쓰기)
export function Divider({ inset = 18 }: { inset?: number }) {
  return <div className="h-px bg-[#f0ebf7]" style={{ marginLeft: inset, marginRight: 18 }} />;
}
