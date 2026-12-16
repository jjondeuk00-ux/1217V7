import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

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
      <span className="w-10 h-10 rounded-[12px] bg-[#f1ecfa] text-[#734db8] flex items-center justify-center mb-3"><Inbox size={20} strokeWidth={1.6} /></span>
      <p className="text-[16px] font-bold text-[#30253f]">{title}</p>
      {desc && <p className="text-[14px] text-[#6f6a80] mt-1.5 leading-relaxed max-w-[300px]">{desc}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
