import type { ReactNode } from 'react';

// 편잇식 섹션 타이틀 — 크고 왼쪽정렬·여백 넉넉, 앱 전체에서 한 가지 크기로 통일.
// (색은 녹색 hex를 쓰지만 index.css 전역 remap으로 라벤더로 렌더됨 — 기존 리디자인 유지.)
export function PageTitle({
  title,
  sub,
  right,
  className = '',
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-end justify-between gap-3 pt-1.5 pb-0.5 px-0.5 mb-4 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-[24px] font-bold text-[#1a1721] tracking-[-0.01em] leading-[1.12]">{title}</h2>
        {sub && <p className="text-[13px] text-[#8b859b] font-semibold mt-1.5 leading-snug">{sub}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}
