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
    <div className="h-2 overflow-hidden rounded-pill bg-primary-100" role="progressbar" aria-label="복습 진행률" aria-valuenow={pct}>
      <div className="h-full rounded-pill bg-primary-600 transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-paper p-4 ${className}`}>{children}</div>;
}

// 라벨 + 본문 카드 (그때 내 생각 / 내 교정 한 줄 / 정답 근거 등)
export function LabeledCard({ label, tone = 'plain', children }: { label: string; tone?: 'plain' | 'red' | 'violet'; children: ReactNode }) {
  const lc = tone === 'red' ? 'text-danger' : tone === 'violet' ? 'text-primary-600' : 'text-neutral-600';
  const bg = tone === 'violet' ? 'bg-primary-50' : 'bg-paper';
  return (
    <div className={`rounded-2xl p-4 ${bg}`}>
      <p className={`text-micro font-bold mb-1 ${lc}`}>{label}</p>
      <div className="text-body text-neutral-900 leading-relaxed whitespace-pre-wrap break-words">{children}</div>
    </div>
  );
}

// 결과 배너 (초록=정답 / 연보라=다시 보기)
export function ResultBanner({ ok, title, desc }: { ok: boolean; title: ReactNode; desc?: ReactNode }) {
  return (
    <div role="status" className={`rounded-2xl px-4 py-3.5 ${ok ? 'bg-success-soft' : 'bg-primary-50'}`}>
      <p className={`text-section font-bold leading-snug ${ok ? 'text-success' : 'text-neutral-800'}`}>{title}</p>
      {desc && <p className={`text-caption mt-1 leading-relaxed ${ok ? 'text-success' : 'text-neutral-600'}`}>{desc}</p>}
    </div>
  );
}

export function PrimaryButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`kk-primary ${className}`}>
      {children}
    </button>
  );
}

export function GhostButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`kk-secondary w-full disabled:opacity-60 ${className}`}>
      {children}
    </button>
  );
}

export function SpeakButton({ text, ipa }: { text: string; ipa?: string | null }) {
  return (
    <span className="inline-flex items-center gap-2 flex-wrap justify-center">
      {ipa && <span className="text-caption text-neutral-600">{ipa}</span>}
      <button onClick={() => speakEn(text)} className="inline-flex items-center gap-1 text-caption font-medium text-neutral-600 hover:text-primary-600">
        <Volume2 size={14} /> 발음 듣기
      </button>
    </span>
  );
}

export function BriefCards({ brief, loading }: { brief?: Brief | null; loading?: boolean }) {
  if (!brief && loading) {
    return <p className="text-micro text-neutral-500 inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> 교정 포인트를 정리하고 있어요</p>;
  }
  if (!brief) return null;
  return (
    <div className="space-y-2">
      {brief.must_know && <LabeledCard label="알아야 할 것" tone="violet">{brief.must_know}</LabeledCard>}
      {brief.caution && (
        <div className="rounded-2xl p-4 bg-primary-100">
          <p className="text-micro font-bold mb-1 text-primary-600">주의</p>
          <p className="text-body text-neutral-900 leading-relaxed whitespace-pre-wrap">{brief.caution}</p>
        </div>
      )}
    </div>
  );
}

export function Loading({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-center py-14 text-caption text-neutral-600">
      <Loader2 className="animate-spin mr-2" size={16} /> {text}
    </div>
  );
}

// 통계 3칸 (오늘 복습 · 보관 · 연속) — 피그마 WF19/23/24
export function StatRow({ items }: { items: { value: ReactNode; label: string; color: string }[] }) {
  return (
    <div className="flex items-stretch rounded-2xl bg-paper py-3">
      {items.map((it, i) => (
        <div key={i} className={`flex-1 flex flex-col items-center gap-0.5 ${i > 0 ? 'border-l border-primary-100' : ''}`}>
          <span className="text-section font-bold" style={{ color: it.color }}>{it.value}</span>
          <span className="text-micro text-neutral-600">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

export const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
