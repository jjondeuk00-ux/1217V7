import type { ReactNode } from 'react';

// 빈 화면 안내 (피그마 v2): 연보라 선 아이콘 + 제목 + 설명 + 다음 행동 버튼
// emoji는 예전 호출과 호환용으로 받기만 하고, 화면에는 선 아이콘을 보여줘요.
export function EmptyState({
  title,
  desc,
  action,
}: {
  emoji?: string;
  title: string;
  desc?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <svg className="mb-4 size-16 text-primary-600" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="7" y="6" width="50" height="50" rx="17" className="fill-primary-100" />
        <path d="M20 18h20a4 4 0 0 1 4 4v23H24a4 4 0 0 1-4-4V18Zm6 8h12m-12 7h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="44" cy="44" r="7" className="fill-primary-400 stroke-paper" strokeWidth="2" />
        <circle cx="51" cy="39" r="5" className="fill-primary-500 stroke-paper" strokeWidth="2" />
      </svg>
      <p className="text-section font-bold text-neutral-900">{title}</p>
      {desc && <p className="mt-2 max-w-xs text-body text-neutral-600">{desc}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
