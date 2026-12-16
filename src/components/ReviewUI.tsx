import type { ReactNode } from 'react';
import { ArrowLeft, Loader2, Volume2 } from 'lucide-react';
import type { Brief } from '@/lib/reviewStats';
import { speakEn } from '@/lib/reviewStats';
import { SubHeader } from '@/components/SubHeader';

// 복습 화면 공용 조각 (피그마 v2 WF 09~18): 제목 헤더 · 진행 막대 · 카드 · 주 버튼

export function DrillHeader({ title, sub, onBack, right }: { title: string; sub?: ReactNode; onBack?: () => void; right?: ReactNode }) {
  return <SubHeader title={title} sub={sub} onBack={onBack} right={right} className="px-0.5" />;
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="h-[6px] rounded-full bg-[#e6def4] overflow-hidden">
      <div className="h-full rounded-full bg-[#734db8] transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-4 ${className}`}>{children}</div>;
}

// 라벨 + 본문 카드 (그때 내 생각 / 내 교정 한 줄 / 정답 근거 등)
export function LabeledCard({ label, tone = 'plain', children }: { label: string; tone?: 'plain' | 'red' | 'violet'; children: ReactNode }) {
  const lc = tone === 'red' ? 'text-[#d65454]' : tone === 'violet' ? 'text-[#734db8]' : 'text-[#6f6a80]';
  const bg = tone === 'violet' ? 'bg-[#f4f0fb]' : 'bg-white';
  return (
    <div className={`rounded-2xl p-4 ${bg}`}>
      <p className={`text-[12px] font-bold mb-1 ${lc}`}>{label}</p>
      <div className="text-[14px] text-[#1a1721] leading-relaxed whitespace-pre-wrap break-words">{children}</div>
    </div>
  );
}

// 결과 배너 (초록=정답 / 연보라=다시 보기)
export function ResultBanner({ ok, title, desc }: { ok: boolean; title: ReactNode; desc?: ReactNode }) {
  return (
    <div className={`rounded-2xl px-4 py-3.5 ${ok ? 'bg-[#e9f4ee]' : 'bg-[#f4f0fb]'}`}>
      <p className={`text-[16px] font-bold leading-snug ${ok ? 'text-[#3d8f61]' : 'text-[#30253f]'}`}>{title}</p>
      {desc && <p className={`text-[13px] mt-1 leading-relaxed ${ok ? 'text-[#3d8f61]' : 'text-[#6f6a80]'}`}>{desc}</p>}
    </div>
  );
}

export function PrimaryButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-full rounded-[14px] py-3.5 bg-[#734db8] text-white text-[16px] font-bold disabled:opacity-45 inline-flex items-center justify-center gap-1.5 ${className}`}>
      {children}
    </button>
  );
}

export function GhostButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-full rounded-[14px] py-3.5 bg-white border border-[#e6def4] text-[#734db8] text-[16px] font-bold disabled:opacity-45 inline-flex items-center justify-center gap-1.5 ${className}`}>
      {children}
    </button>
  );
}

export function SpeakButton({ text, ipa }: { text: string; ipa?: string | null }) {
  return (
    <span className="inline-flex items-center gap-2 flex-wrap justify-center">
      {ipa && <span className="text-[13px] text-[#6f6a80]">{ipa}</span>}
      <button onClick={() => speakEn(text)} className="inline-flex items-center gap-1 text-[13px] font-medium text-[#6f6a80] hover:text-[#734db8]">
        <Volume2 size={14} /> 발음 듣기
      </button>
    </span>
  );
}

export function BriefCards({ brief, loading }: { brief?: Brief | null; loading?: boolean }) {
  if (!brief && loading) {
    return <p className="text-[12px] text-[#8b859b] inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> 교정 포인트를 정리하고 있어요</p>;
  }
  if (!brief) return null;
  return (
    <div className="space-y-2">
      {brief.must_know && <LabeledCard label="알아야 할 것" tone="violet">{brief.must_know}</LabeledCard>}
      {brief.caution && (
        <div className="rounded-2xl p-4 bg-[#f1ecfa]">
          <p className="text-[12px] font-bold mb-1 text-[#734db8]">주의</p>
          <p className="text-[14px] text-[#1a1721] leading-relaxed whitespace-pre-wrap">{brief.caution}</p>
        </div>
      )}
    </div>
  );
}

export function Loading({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-center py-14 text-[13px] text-[#6f6a80]">
      <Loader2 className="animate-spin mr-2" size={16} /> {text}
    </div>
  );
}

// 통계 3칸 (오늘 복습 · 보관 · 연속) — 피그마 WF19/23/24
export function StatRow({ items }: { items: { value: ReactNode; label: string; color: string }[] }) {
  return (
    <div className="flex items-stretch rounded-2xl bg-white py-3">
      {items.map((it, i) => (
        <div key={i} className={`flex-1 flex flex-col items-center gap-0.5 ${i > 0 ? 'border-l border-[#f1ecfa]' : ''}`}>
          <span className="text-[16px] font-bold" style={{ color: it.color }}>{it.value}</span>
          <span className="text-[11px] text-[#6f6a80]">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

export const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
