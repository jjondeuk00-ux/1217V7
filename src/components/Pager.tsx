import { ChevronLeft, ChevronRight } from 'lucide-react';

// 게시판/공지 등 목록의 페이지네이션. 한 페이지 10개.
export const PAGE_SIZE = 10;

export function Pager({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  if (totalPages <= 1) return null;
  const go = (p: number) => onChange(Math.max(1, Math.min(totalPages, p)));
  const win = 2; // 현재 페이지 좌우로 보여줄 개수
  const nums: number[] = [];
  for (let i = Math.max(1, page - win); i <= Math.min(totalPages, page + win); i++) nums.push(i);
  const numBtn = 'w-8 h-8 rounded-lg border text-caption font-bold shrink-0';
  return (
    <div className="flex items-center justify-center gap-1 mt-4 flex-wrap select-none">
      <button onClick={() => go(page - 1)} disabled={page === 1}
        className="w-8 h-8 flex items-center justify-center rounded-lg border border-line bg-paper text-neutral-600 disabled:opacity-40 hover:border-primary-500 shrink-0" aria-label="이전 페이지">
        <ChevronLeft size={16} />
      </button>
      {nums[0] > 1 && (
        <>
          <button onClick={() => go(1)} className={`${numBtn} bg-paper text-neutral-600 border-line hover:border-primary-500`}>1</button>
          {nums[0] > 2 && <span className="px-0.5 text-neutral-500">…</span>}
        </>
      )}
      {nums.map(n => (
        <button key={n} onClick={() => go(n)}
          className={`${numBtn} ${n === page ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line hover:border-primary-500'}`}>{n}</button>
      ))}
      {nums[nums.length - 1] < totalPages && (
        <>
          {nums[nums.length - 1] < totalPages - 1 && <span className="px-0.5 text-neutral-500">…</span>}
          <button onClick={() => go(totalPages)} className={`${numBtn} bg-paper text-neutral-600 border-line hover:border-primary-500`}>{totalPages}</button>
        </>
      )}
      <button onClick={() => go(page + 1)} disabled={page === totalPages}
        className="w-8 h-8 flex items-center justify-center rounded-lg border border-line bg-paper text-neutral-600 disabled:opacity-40 hover:border-primary-500 shrink-0" aria-label="다음 페이지">
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
