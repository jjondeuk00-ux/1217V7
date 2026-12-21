import type { Role } from '@/types';

// 피그마 WF57 가입 · 역할 선택 — 준비생(student) / 합격자(mentor) 카드 2개.
// 저장 값은 기존 profiles.role 그대로('student' | 'mentor').
const OPTIONS: { v: Role; title: string; desc: string; items: string[] }[] = [
  {
    v: 'student',
    title: '편입 준비생이에요',
    desc: '지금 편입을 준비하고 있어요.',
    items: ['오답노트와 맞춤 분석/해설', '학습 플랜', '합격자 멘토 상담 신청'],
  },
  {
    v: 'mentor',
    title: '편입 합격자예요',
    desc: '편입에 합격했고, 준비생을 도와주고 싶어요.',
    items: ['합격 인증 후 멘토 프로필 만들기', '채팅 · 화상 상담', '상담료 정산'],
  },
];

export function RoleSelect({ value, onChange }: { value: Role | null; onChange: (r: Role) => void }) {
  return (
    <div className="flex flex-col gap-3.5">
      {OPTIONS.map((o) => {
        const on = value === o.v;
        return (
          <button key={o.v} type="button" onClick={() => onChange(o.v)} aria-pressed={on}
            className={`w-full text-left rounded-2xl bg-paper p-4 border-2 transition-colors ${on ? 'border-primary-600' : 'border-transparent'}`}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-section font-black text-neutral-900">{o.title}</p>
                <p className="text-caption text-neutral-600 mt-1">{o.desc}</p>
              </div>
              <span className={`mt-0.5 inline-flex items-center justify-center size-[22px] rounded-full shrink-0 ${on ? 'border-[6px] border-primary-600 bg-paper' : 'border-[1.5px] border-neutral-300'}`} />
            </div>
            <div className="mt-3 rounded-control bg-primary-100 px-3.5 py-2.5 space-y-0.5">
              {o.items.map((t) => <p key={t} className="text-micro font-medium text-primary-800">{t}</p>)}
            </div>
          </button>
        );
      })}
    </div>
  );
}
