import type { ReactNode } from 'react';

// 시험지 본문 글꼴 — 앱 전체와 동일하게 Noto Sans KR 사용.
// (index.html 에서 두 글꼴을 불러와요. 못 불러오면 브라우저 기본 serif 로 떨어져요.)
export const EXAM_FONT = "'Times New Roman', 'Noto Serif', 'Noto Serif KR', 'Nanum Myeongjo', serif";

// 문제를 시험지처럼 재구성해서 보여 주는 종이 (오답노트 맨 위에 띄워 두고 보면서 쓰기)
//  - '_____' 빈칸은 시험지처럼 밑줄 칸으로, 칸 안에 문항 번호를 넣어요
//  - '[보기]' 아래 ' / '로 나눈 단어는 시험지의 보기 상자(텐블랭크 20개 등)로 그려요
//  - 글자는 선택·복사할 수 있어요
export const PAPER_BOX = '[보기]';
export function paperText(sentence: string, words: string[]) {
  return `${sentence.trim()}\n\n${PAPER_BOX}\n${words.join(' / ')}`;
}
function splitPaper(text: string): { body: string; words: string[] } {
  const i = text.indexOf(PAPER_BOX);
  if (i < 0) return { body: text, words: [] };
  const body = text.slice(0, i).trim();
  const words = text.slice(i + PAPER_BOX.length).split(/\s*\/\s*|\n+/).map((w) => w.replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
  return { body, words };
}
// PDF에서 뽑은 글은 시험지 줄 끝마다 줄바꿈이 들어 있어요 → 문단 안 줄바꿈은 이어 붙이고, 선지·문항 번호·문단 끝에서만 줄을 바꿔요
const KEEP_BREAK = /^\s*([①-⑳㉠-㉭ⓐ-ⓩⒶ-Ⓩ]|\[|\(?[A-E]\)|\d{1,2}\s*[.)]\s|-\s|[•·*])/;
export function reflow(body: string): string {
  const lines = body.split('\n').map((l) => l.trim());
  if (lines.length < 3) return body;
  const maxLen = Math.max(...lines.map((l) => l.length));
  const out: string[] = [];
  let lastRaw = '';
  for (const line of lines) {
    // 바로 앞 줄(원래 줄)이 짧게 끝났거나 '[26-28] …' 같은 안내문이면 거기서 문단이 끝난 거예요
    const ended = !lastRaw || (/[.?!"”’)\]:]$/.test(lastRaw) && (lastRaw.length < maxLen * 0.75 || /^\[/.test(lastRaw)));
    if (out.length && line && lastRaw && !KEEP_BREAK.test(line) && !ended) out[out.length - 1] += (/[A-Za-z]-$/.test(lastRaw) ? '' : ' ') + line;
    else out.push(line);
    lastRaw = line;
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
// 단어 누르기(내가 본 단서): 글 선택(드래그)은 그대로 두고, 그냥 눌렀을 때만 단어를 넘겨요
export const clueWord = (w: string) => w.replace(/^['’-]+|['’-]+$/g, '');
function withBlanks(body: string, no?: number | string, onWord?: (w: string) => void, marked?: string[]): ReactNode[] {
  return body.split(/(_{3,})/).map((part, i) => {
    if (/^_{3,}$/.test(part)) return <span key={i} className="inline-flex items-end justify-center min-w-[72px] mx-1 border-b-[1.5px] border-neutral-900 text-micro font-bold text-primary-600 leading-none pb-0.5 align-baseline">{no ?? ''}</span>;
    if (!onWord) return <span key={i}>{part}</span>;
    return <span key={i}>{part.split(/([A-Za-z가-힣][A-Za-z가-힣'’-]*)/).map((t, j) => {
      if (j % 2 === 0) return t;
      const w = clueWord(t);
      const on = !!marked?.includes(w);
      return <span key={j} role="button" onClick={() => { const sel = window.getSelection?.(); if (sel && !sel.isCollapsed) return; if (w) onWord(w); }}
        className={`cursor-pointer rounded-[3px] ${on ? 'bg-[#e7dcf8] text-primary-800' : 'hover:bg-[#f3effa]'}`}>{t}</span>;
    })}</span>;
  });
}

// 밑줄 친 단어 문항(이화 1~10번 등): 문항 글 끝의 '[밑줄] 단어' 줄을 읽어 본문에서 그 단어에 밑줄을 그어요
const UL_LINE = /^\[밑줄\]\s*(.+)$/m;
export function splitUnderline(text: string): { text: string; ul: string | null } {
  const m = text.match(UL_LINE);
  if (!m) return { text, ul: null };
  return { text: text.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim(), ul: m[1].trim() };
}
function withUnderline(body: string, ul: string | null, no?: number | string, onWord?: (w: string) => void, marked?: string[]): ReactNode[] {
  const at = ul ? body.indexOf(ul) : -1;
  if (!ul || at < 0) return withBlanks(body, no, onWord, marked);
  return [
    <span key="ul-a">{withBlanks(body.slice(0, at), no, onWord, marked)}</span>,
    <span key="ul-b" className="underline decoration-[1.5px] decoration-[#1a1721] underline-offset-[5px]">{withBlanks(ul, no, onWord, marked)}</span>,
    <span key="ul-c">{withBlanks(body.slice(at + ul.length), no, onWord, marked)}</span>,
  ];
}

// 드래그해서 고른 말(여러 단어)도 '내가 본 단서'로 담아요
export function pickSelection(onWord?: (w: string) => void) {
  return () => {
    if (!onWord) return;
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed) return;
    const t = sel.toString().replace(/\s+/g, ' ').trim();
    if (t && t.length <= 80) { onWord(t); sel.removeAllRanges(); }
  };
}

// 문제 글만 보여 주면서 단어 누르기·드래그로 단서를 담는 작은 본문 (일반 오답노트의 '내가 본 단서' 칸)
export function ClueText({ text, onWord, marked, className = '' }: { text: string; onWord: (w: string) => void; marked?: string[]; className?: string }) {
  const { text: plain, ul } = splitUnderline(text || '');
  const { body } = splitPaper(plain);
  const pick = pickSelection(onWord);
  return <p style={{ fontFamily: EXAM_FONT }} onMouseUp={pick} onTouchEnd={pick}
    className={`whitespace-pre-wrap select-text text-body leading-[1.8] text-neutral-900 break-words ${className}`}>{withUnderline(reflow(body), ul, undefined, onWord, marked)}</p>;
}

export function ExamPaper({ text, no, label, footer, className = '', onWord, marked }: { text: string; no?: number | string; label?: string; footer?: ReactNode; className?: string; onWord?: (w: string) => void; marked?: string[] }) {
  const { text: plain, ul } = splitUnderline(text || '');
  const { body, words } = splitPaper(plain);
  return (
    <div className={`rounded-card bg-paper p-[18px] ${className}`}>
      {(no != null || label) && (
        <div className="flex items-center gap-2 mb-3 pb-3 border-b border-line">
          {no != null && <span className="text-section font-bold text-neutral-900 tabular-nums">{no}.</span>}
          {label && <span className="text-micro font-bold text-primary-600 bg-primary-100 rounded-lg px-2 py-[3px]">{label}</span>}
        </div>
      )}
      {body && <p style={{ fontFamily: EXAM_FONT }} onMouseUp={onWord ? pickSelection(onWord) : undefined} onTouchEnd={onWord ? pickSelection(onWord) : undefined} className="whitespace-pre-wrap select-text text-section leading-[1.85] text-neutral-900 break-words">{withUnderline(reflow(body), ul, no, onWord, marked)}</p>}
      {words.length > 0 && (
        <div className="mt-4 border-[1.5px] border-neutral-900 rounded-lg px-3.5 py-3">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {words.map((w, i) => <span key={i} style={{ fontFamily: EXAM_FONT }} className="text-body text-neutral-900 select-text">{w}</span>)}
          </div>
        </div>
      )}
      {footer}
    </div>
  );
}
