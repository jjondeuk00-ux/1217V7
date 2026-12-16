import { useMemo, useState } from 'react';
import { Check, Eye, RotateCcw, Volume2, X } from 'lucide-react';
import { gradeReview, SRS_STEPS, type Progress } from '@/lib/examSrs';
import { speakEn } from '@/lib/reviewStats';

// 오늘 복습할 기출단어: 복습 주기(1·3·7·14·30일)에 맞춰 due 된 단어를 카드로 복습
export function ExamVocabReview({ prog, onUpdate }: { prog: Map<string, Progress>; onUpdate: (p: Progress) => void }) {
  const all = useMemo(() => [...prog.values()], [prog]);
  const due = useMemo(() => all.filter(p => new Date(p.due_at).getTime() <= Date.now())
    .sort((a, b) => a.stage - b.stage || a.due_at.localeCompare(b.due_at)), [all]);
  const unknownN = all.filter(p => p.status === 'unknown').length;
  const knownN = all.filter(p => p.status === 'known').length;
  const [session, setSession] = useState<Progress[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState({ ok: 0, again: 0 });

  function start() { setSession(due); setIdx(0); setFlipped(false); setDone({ ok: 0, again: 0 }); }
  const cur = session?.[idx];
  async function grade(ok: boolean) {
    if (!cur || saving) return;
    setSaving(true);
    const next = await gradeReview(cur, ok);
    onUpdate(next);
    setDone(d => ({ ok: d.ok + (ok ? 1 : 0), again: d.again + (ok ? 0 : 1) }));
    setSaving(false); setFlipped(false); setIdx(i => i + 1);
  }
  const speak = speakEn; // 사람 발음 우선(공용)

  if (!all.length) return null;

  if (session) {
    if (!cur) return (
      <div className="rounded-card bg-paper p-5 text-center">
        <p className="text-section font-bold text-neutral-800">오늘 기출단어 복습을 끝냈어요</p>
        <p className="text-caption text-neutral-600 mt-1">외운 단어 {done.ok}개 · 아직 {done.again}개. 아직인 단어는 내일 다시 나와요.</p>
        <button onClick={() => setSession(null)} className="mt-3 text-caption font-bold text-primary-600 inline-flex items-center gap-1"><RotateCcw size={13} /> 돌아가기</button>
      </div>
    );
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-micro font-bold text-neutral-600">
          <span>기출단어 복습 {idx + 1}/{session.length}</span>
          <button onClick={() => setSession(null)} className="text-neutral-500">그만하기</button>
        </div>
        <button onClick={() => setFlipped(f => !f)} className="w-full min-h-[170px] rounded-card bg-paper p-5 flex flex-col items-center justify-center text-center">
          {!flipped ? (
            <>
              <span className="text-screen font-bold text-primary-800 break-words">{cur.word}</span>
              <span className="mt-2 text-micro text-neutral-600 inline-flex items-center gap-1"><Eye size={12} /> 눌러서 뜻 보기</span>
              <span className="mt-1 text-micro text-neutral-500">{cur.school_label} {cur.year} 기출{cur.wrong_count ? ` · 틀린 적 ${cur.wrong_count}회` : ''}</span>
            </>
          ) : (
            <>
              <span className="text-body text-neutral-600">{cur.word}</span>
              <span className="mt-1.5 text-section font-bold text-primary-600 break-words">{cur.ko || '(뜻 없음)'}</span>
            </>
          )}
        </button>
        <button onClick={() => speak(cur.word)} className="inline-flex items-center gap-1 text-micro font-bold rounded-[10px] px-2.5 py-1.5 bg-paper text-primary-600"><Volume2 size={14} /> 발음 듣기</button>
        <div className="flex gap-2">
          <button disabled={saving} onClick={() => grade(false)} className="flex-1 py-3 rounded-2xl bg-danger-soft text-danger text-body font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50"><X size={15} /> 아직 (내일 다시)</button>
          <button disabled={saving} onClick={() => grade(true)} className="flex-1 py-3 rounded-2xl bg-primary-600 text-white text-body font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50"><Check size={15} /> 외웠어요 ({SRS_STEPS[Math.min(cur.stage + 1, SRS_STEPS.length - 1)]}일 뒤)</button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-card p-[18px] bg-primary-600 text-white">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-micro opacity-90">오늘 복습할 기출단어</p>
          <p className="text-screen font-bold leading-tight">{due.length}개</p>
        </div>
        <div className="text-right text-micro font-bold opacity-90">
          <p>모름 {unknownN} · 외움 {knownN}</p>
          <p className="opacity-80">주기 1·3·7·14·30일</p>
        </div>
      </div>
      <button disabled={!due.length} onClick={start} className="mt-3 w-full rounded-2xl bg-paper text-primary-800 text-body font-bold py-3 disabled:opacity-70">
        {due.length ? '복습 시작' : '오늘 복습을 다 했어요'}
      </button>
    </div>
  );
}
