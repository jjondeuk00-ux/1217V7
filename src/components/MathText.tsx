import katex from 'katex';
import 'katex/dist/katex.min.css';

// 텍스트 안의 LaTeX 수식을 KaTeX로 렌더링한다.
//  - $$...$$  → 별도 줄(디스플레이) 수식
//  - $...$    → 인라인 수식
//  - \( \), \[ \] 도 지원
// 나머지는 일반 텍스트(줄바꿈 보존). 수식이 없으면 그냥 텍스트로 보인다.
function render(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
}

// 경량 서식(네이버 카페 스타일). 이미 escape 된 텍스트에만 적용하므로,
// 우리가 넣는 고정 태그(strong/u/mark/span) 외의 HTML은 주입되지 않는다 → XSS 안전.
//   **굵게**  __밑줄__  ==형광펜==  !!빨강!!
function applyRich(s: string): string {
  return s
    .replace(/\*\*([^\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^\n]+?)__/g, '<u>$1</u>')
    .replace(/==([^\n]+?)==/g, '<mark class="bg-[#f1ecfa] rounded px-0.5">$1</mark>')
    .replace(/!!([^\n]+?)!!/g, '<span class="text-[#d65454] font-semibold">$1</span>');
}

// $$..$$, $..$, \[..\], \(..\) 를 찾아 조각으로 나눈다.
const RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g;

export function MathText({ text, className, rich }: { text: string; className?: string; rich?: boolean }) {
  const esc = (t: string) => (rich ? applyRich(escapeHtml(t)) : escapeHtml(t));
  const parts: string[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  RE.lastIndex = 0;
  while ((m = RE.exec(text)) !== null) {
    if (m.index > last) parts.push(esc(text.slice(last, m.index)));
    const display = m[1] != null || m[2] != null;
    const tex = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim();
    parts.push(render(tex, display));
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(esc(text.slice(last)));

  return (
    <div
      className={`whitespace-pre-wrap leading-relaxed break-words ${className ?? ''}`}
      // KaTeX 출력은 신뢰 가능한(자체 sanitize) HTML이고, 나머지 텍스트는 escape 처리함
      dangerouslySetInnerHTML={{ __html: parts.join('') }}
    />
  );
}
