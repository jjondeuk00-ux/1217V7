import type { Subject } from '@/types';
import { getNoteConfig } from '@/types';

const colors: Record<string, string> = {
  독해: 'bg-amber-500',
  논리: 'bg-[#734db8]',
  문법: 'bg-blue-500',
};

export function AreaBadge({ area, subject }: { area: string; subject?: Subject }) {
  const cls = subject === 'math' ? 'bg-[#8f6bd0]' : (colors[area] ?? 'bg-slate-500');
  return (
    <span className={`inline-block text-[11px] font-black px-2.5 py-0.5 rounded-full text-white ${cls}`}>
      {area}
    </span>
  );
}

export function FieldLabel({ area, fieldKey, subject }: { area: string; fieldKey: string; subject?: Subject }) {
  const f = getNoteConfig({ area, subject }).fields.find(x => x.k === fieldKey);
  return <span className="font-bold text-[#6f6a80]">{f ? f.label : fieldKey}</span>;
}
