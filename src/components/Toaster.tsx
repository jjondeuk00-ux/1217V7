import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { onToast, type ToastMsg } from '@/lib/toast';
import { portalTarget } from '@/lib/appViewport';
import { Check, AlertCircle } from 'lucide-react';

// 앱 맨 아래(하단 탭 위)에 2.5초 동안 떠요. 여러 개면 위로 쌓여요.
export function Toaster() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => onToast((m) => {
    setList((l) => [...l.slice(-2), m]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== m.id)), m.text.length > 40 ? 4000 : 2500);
  }), []);
  if (!list.length) return null;
  return createPortal(
    <div className="fixed inset-x-0 z-[100] flex flex-col items-center gap-2 px-4 pointer-events-none" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }} role="status" aria-live="polite">
      {list.map((m) => (
        <div key={m.id} className={`kk-toast whitespace-pre-line ${m.tone === 'error' ? '!bg-danger' : ''}`}>{m.tone === 'error' ? <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> : <Check size={18} className="kk-check mt-0.5 shrink-0" aria-hidden="true" />}{m.text}</div>
      ))}
    </div>, portalTarget());
}
