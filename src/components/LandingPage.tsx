import { useEffect } from 'react';
import { PencilLine, CalendarCheck, GraduationCap, CalendarDays } from 'lucide-react';
import { trackVisit } from '@/lib/track';
import { AuthBg, LogoMark, GradButton } from '@/components/AuthUi';

// 로그인 전 입구 — 피그마 WF39 온보딩 환영.
// 시작하기 → onStart(회원가입), "이미 계정이 있어요? 로그인" → onLogin.
const FEATURES: { icon: typeof PencilLine; t: string }[] = [
  { icon: PencilLine, t: '오답 분석 · 기출 분석 · 맞춤 해설' },
  { icon: CalendarDays, t: '나만의 학습리포트 제공' },
  { icon: GraduationCap, t: '합격자 멘토 상담 · 자료 마켓 · 커뮤니티' },
  { icon: CalendarCheck, t: '매일 받는 학습 미션' },
];

export function LandingPage({ onStart, onLogin }: { onStart: () => void; onLogin: () => void }) {
  useEffect(() => { trackVisit(); }, []);

  return (
    <AuthBg className="justify-between pt-[clamp(40px,9dvh,90px)] pb-6">
      {/* 로고 · 타이틀 · 설명 */}
      <div className="flex flex-col items-center w-full">
        <LogoMark size={78} />
        <h1 className="mt-5 text-hero font-black text-neutral-900 tracking-tight leading-none">꼬집</h1>
        <p className="mt-3 text-section font-medium text-primary-600">편입 준비생을 위한 맞춤 학습 관리</p>
        <p className="mt-5 text-caption text-neutral-600 text-center leading-[1.6]">모르는 부분은 AI가 짚어 주고<br />혼자 끙끙대던 고민은 합격한 선배가 들어 줘요</p>
      </div>

      {/* 기능 카드 4개 */}
      <ul className="kk-stagger flex flex-col gap-2.5 w-full my-6" aria-label="꼬집에서 할 수 있는 일">
        {FEATURES.map((f) => {
          const Icon = f.icon;
          return (
            <li key={f.t} className="flex items-center gap-3.5 rounded-2xl bg-paper/80 border border-paper px-4 py-3 shadow-card">
              <span aria-hidden="true" className="inline-flex items-center justify-center size-[38px] rounded-control bg-primary-100 text-primary-600 shrink-0"><Icon size={18} strokeWidth={2} /></span>
              <span className="text-body font-bold text-neutral-900 [text-wrap:balance]">{f.t}</span>
            </li>
          );
        })}
      </ul>

      {/* CTA */}
      <div className="flex flex-col items-center gap-1 w-full">
        <GradButton onClick={onStart} className="py-[17px] text-section">시작하기</GradButton>
        <button type="button" onClick={onLogin} className="flex min-h-touch items-center gap-1.5 rounded-control px-3 text-caption">
          <span className="text-neutral-600">이미 계정이 있어요?</span>
          <span className="font-bold text-primary-600">로그인</span>
        </button>
      </div>
    </AuthBg>
  );
}
