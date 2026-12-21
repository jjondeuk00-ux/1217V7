import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { registerSubHeader } from '@/lib/topbar';

// 하위 화면 공용 머리 (피그마 00 · 화면 머리 규칙, V6): 뒤로 아이콘(ChevronLeft 24) + 제목 24 Bold + 부제 13 보조색.
// 뒤로가기(onBack)가 있으면 앱 상단 바를 숨겨서 뒤로가기가 두 겹으로 보이지 않게 해요.
export function SubHeader({ title, sub, onBack, right, className = 'mb-3' }: { title: ReactNode; sub?: ReactNode; onBack?: () => void; right?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (!onBack || !ref.current) return; return registerSubHeader(ref.current); }, [!!onBack]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} data-subheader={onBack ? '' : undefined} className={`kk-header ${className}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center">
          {onBack && (
            <button onClick={onBack} aria-label="뒤로" className="kk-icon -ml-2"><ChevronLeft size={24} /></button>
          )}
          <h2 className="kk-header-title">{title}</h2>
        </div>
        {sub && <p className={`text-caption text-neutral-600 ${onBack ? 'pl-9' : ''}`}>{sub}</p>}
      </div>
      {right && <div className="shrink-0 pt-1.5">{right}</div>}
    </div>
  );
}
