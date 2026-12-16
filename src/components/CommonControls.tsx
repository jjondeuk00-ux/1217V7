import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export function AppButton({ children, className = '', variant = 'primary', busy, disabled, ...props }: ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'text'; busy?: boolean }) {
  return <button type="button" {...props} disabled={disabled || busy} aria-busy={busy || undefined} className={`kk-${variant} ${className}`}>
    {busy && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}{children}
  </button>;
}

export function ActionDock({ children }: { children: ReactNode }) {
  return <div className="h-action"><div className="kk-action-dock">{children}</div></div>;
}

export function ProgressRing({ value, total, label }: { value: number; total: number; label: string }) {
  return <span role="img" aria-label={`${label}: ${total}개 중 ${value}개 완료`} className="relative grid size-14 shrink-0 place-items-center whitespace-nowrap text-micro font-bold tabular-nums text-primary-800">
    <svg viewBox="0 0 48 48" aria-hidden="true" className="absolute inset-0 size-full -rotate-90 fill-none stroke-[4]">
      <circle cx="24" cy="24" r="20" className="stroke-primary-100" />
      <circle cx="24" cy="24" r="20" pathLength="100" strokeDasharray={`${total ? (value / total) * 100 : 0} 100`} strokeLinecap="round" className="stroke-primary-600 transition-all motion-reduce:transition-none" />
    </svg>
    <span aria-hidden="true">{value}/{total}</span>
  </span>;
}

export function CountUp({ value }: { value: number }) {
  const [count, setCount] = useState(value);
  useEffect(() => {
    if (!Number.isFinite(value) || matchMedia('(prefers-reduced-motion: reduce)').matches || value === 0) { setCount(value); return; }
    const start = performance.now();
    let frame: number;
    const step = (time: number) => {
      const t = Math.min(1, (time - start) / 350);
      setCount(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="tabular-nums"><span aria-hidden="true">{count}</span><span className="sr-only">{value}</span></span>;
}
