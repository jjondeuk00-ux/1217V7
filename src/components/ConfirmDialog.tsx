import { createPortal } from 'react-dom';

// 피그마 v2 확인 창 (로그아웃 등). 브라우저 기본 confirm 대신 써요.
export function ConfirmDialog({ title, desc, okLabel, cancelLabel = '취소', danger, onOk, onCancel }: {
  title: string; desc?: string; okLabel: string; cancelLabel?: string; danger?: boolean; onOk: () => void; onCancel: () => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-9 bg-[rgba(26,23,33,0.32)]" onClick={onCancel} role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-[330px] rounded-[20px] bg-white px-5 pt-5 pb-4" onClick={(e) => e.stopPropagation()}>
        <p className="text-[18px] font-bold text-[#30253f]">{title}</p>
        {desc && <p className="text-[14px] text-[#6f6a80] mt-1.5 leading-relaxed">{desc}</p>}
        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} className="flex-1 py-3 rounded-[16px] bg-[#f1ecfa] text-[16px] font-bold text-[#4b2c83]">{cancelLabel}</button>
          <button onClick={onOk} className={`flex-1 py-3 rounded-[16px] text-[16px] font-bold text-white ${danger ? 'bg-[#d65454]' : 'bg-[#734db8]'}`}>{okLabel}</button>
        </div>
      </div>
    </div>, document.body);
}
