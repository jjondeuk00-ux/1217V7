import { createPortal } from 'react-dom';
import { useEffect, useRef } from 'react';
import { portalTarget, trapDialog } from '@/lib/appViewport';
import { AppButton } from '@/components/CommonControls';

// 피그마 v2 확인 창 (로그아웃 등). 브라우저 기본 confirm 대신 써요.
export function ConfirmDialog({ title, desc, okLabel, cancelLabel = '취소', danger, onOk, onCancel }: {
  title: string; desc?: string; okLabel: string; cancelLabel?: string; danger?: boolean; onOk: () => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => dialog.current ? trapDialog(dialog.current, () => cancel.current()) : undefined, []);
  return createPortal(
    <div ref={dialog} tabIndex={-1} className="fixed inset-0 z-[80] flex items-center justify-center bg-neutral-900/40 px-page" onClick={onCancel} role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-xs rounded-card bg-paper p-page shadow-floating" onClick={(e) => e.stopPropagation()}>
        <p className="text-section font-bold text-neutral-900">{title}</p>
        {desc && <p className="mt-2 text-body text-neutral-600">{desc}</p>}
        <div className="flex gap-2 mt-4">
          <AppButton variant="secondary" onClick={onCancel} className="min-w-0 flex-1">{cancelLabel}</AppButton>
          <AppButton onClick={onOk} className={`min-w-0 flex-1 ${danger ? '!bg-danger' : ''}`}>{okLabel}</AppButton>
        </div>
      </div>
    </div>, portalTarget());
}
