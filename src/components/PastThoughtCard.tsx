import { useState } from 'react';
import type { Note } from '@/types';
import { MathText } from '@/components/MathText';
import { Brain, ChevronDown, AlertTriangle, Check } from 'lucide-react';

// 사고과정 교정 전/후 직면 카드 (기둥1 Phase 1-2).
//  재도전(핵심복습·다시풀기) 때, 학생이 그때 적어둔 '틀린 사고(a1)'와 '스스로 세운 교정(a3)'을
//  다시 꺼내 눈앞에 들이민다. "지난번엔 이렇게 생각해서 틀렸지" — 범용 AI는 못 하는 직면.
//  데이터가 없으면(사고 기록이 비어있으면) 아무것도 렌더하지 않는다.

export function PastThoughtCard({ note, defaultOpen = false }: { note: Note; defaultOpen?: boolean }) {
  const isMath = note.subject === 'math';
  const wrong = (note.fields?.a1 || '').trim() || (note.last_wrong_reason || '').trim();
  const fix = (note.fields?.a3 || '').trim();
  const memo = (note.one_line || '').trim();
  const [open, setOpen] = useState(defaultOpen);

  if (!wrong && !fix && !memo) return null;

  const Body = ({ t, cls }: { t: string; cls: string }) =>
    isMath ? <MathText text={t} className={cls} /> : <p className={`whitespace-pre-wrap leading-relaxed ${cls}`}>{t}</p>;

  return (
    <div className="rounded-xl border border-[#eee7f8] bg-[#f1ecfa] overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-1.5 px-3 py-2 text-left"
      >
        <Brain size={14} className="text-[#734db8] shrink-0" />
        <span className="text-[12px] font-extrabold text-[#734db8]">지난번 내 사고 — 같은 함정 다시 안 빠지기</span>
        <ChevronDown size={15} className={`ml-auto text-[#a58ad6] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-0.5 space-y-2">
          {wrong && (
            <div className="rounded-lg bg-white border-l-[4px] border-[#a58ad6] px-3 py-2">
              <p className="text-[11px] font-bold text-[#734db8] mb-0.5 inline-flex items-center gap-1">
                <AlertTriangle size={11} /> 그때 이렇게 생각해서 틀렸어요
              </p>
              <Body t={wrong} cls="text-[13px] text-[#30253f]" />
            </div>
          )}
          {fix && (
            <div className="rounded-lg bg-white border-l-[4px] border-[#3d8f61] px-3 py-2">
              <p className="text-[11px] font-bold text-[#4b2c83] mb-0.5 inline-flex items-center gap-1">
                <Check size={11} /> 그때 내가 세운 교정
              </p>
              <Body t={fix} cls="text-[13px] text-[#30253f]" />
            </div>
          )}
          {memo && (
            <p className="text-[12px] text-[#734db8] bg-[#f1ecfa] rounded-lg px-2.5 py-1.5">
              시험장 메모: <span className="text-[#30253f]">{memo}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
