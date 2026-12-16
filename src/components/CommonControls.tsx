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
