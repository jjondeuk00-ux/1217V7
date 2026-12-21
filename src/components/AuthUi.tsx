import type { ReactNode } from 'react';
import { Check, Grape } from 'lucide-react';

// 첫 진입·로그인·회원가입·온보딩이 같이 쓰는 화면 조각 (피그마 v2 WF39~44, WF57).

// 이번 편입 시즌(연도). 시험이 1~2월이라 3월부터는 다음 해 시즌으로 본다.
export function admissionCycleYear(from?: string | null): number {
  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime())) return d.getFullYear();
  }
  const now = new Date();
  return now.getMonth() >= 2 ? now.getFullYear() + 1 : now.getFullYear();
}

// 연보라 배경 + 은은한 글로우 (피그마 프레임 배경)
export function AuthBg({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    // 높이는 dvh 기준 — 모바일 브라우저 주소창 때문에 아래 버튼이 잘리지 않게.
    <div className="relative min-h-dvh overflow-hidden bg-primary-50">
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 right-0 h-[320px] w-[360px] rounded-full bg-[#d6c6f3]/50 blur-[60px]" />
      <div aria-hidden="true" className="pointer-events-none absolute top-[560px] -left-28 h-[280px] w-[300px] rounded-full bg-[#e3d6f7]/50 blur-[60px]" />
      <main
        className={`relative min-h-dvh flex flex-col max-w-[420px] mx-auto px-6 ${className}`}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}
      >{children}</main>
    </div>
  );
}

export function LogoMark({ size = 62 }: { size?: number }) {
  return (
    <span
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
      className="inline-flex items-center justify-center bg-primary-600 text-white shrink-0"
      aria-hidden="true"
    >
      <Grape size={Math.round(size * 0.46)} strokeWidth={2.2} />
    </span>
  );
}

export function GradButton({ children, onClick, disabled, type = 'button', className = '' }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit'; className?: string;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} aria-busy={disabled || undefined}
      className={`w-full min-h-action py-[15px] rounded-2xl bg-primary-600 text-white text-section font-bold hover:bg-primary-700 active:bg-primary-700 disabled:bg-primary-300 ${className}`}>
      {children}
    </button>
  );
}

export function CheckBox({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`inline-flex items-center justify-center size-[22px] rounded-[7px] shrink-0 transition-colors ${on ? 'bg-primary-600 text-white' : 'border-[1.5px] border-primary-300 bg-paper'}`}>
      {on && <Check size={12} strokeWidth={3} className="kk-check" />}
    </span>
  );
}

export function Divider({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 w-full py-0.5">
      <span aria-hidden="true" className="h-px flex-1 bg-primary-200" />
      <span className="text-micro text-neutral-600">{text}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-primary-200" />
    </div>
  );
}

// Google 로고(G) — 공식 4색
export function GoogleG({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#34A853" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

// Supabase 에러 문구를 앱 말투(해요체)로
export function friendlyAuthError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return '이메일 또는 비밀번호가 맞지 않아요.';
  if (m.includes('email not confirmed')) return '메일 인증이 아직 안 됐어요. 가입 메일의 링크를 먼저 눌러 주세요.';
  if (m.includes('already registered') || m.includes('already been registered')) return '이미 가입된 이메일이에요. 로그인해 주세요.';
  if (m.includes('password should be')) return '비밀번호가 너무 짧아요. 8자 이상으로 입력해 주세요.';
  if (m.includes('rate limit') || m.includes('too many')) return '잠시 후 다시 시도해 주세요.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return '이메일 주소를 다시 확인해 주세요.';
  if (msg === '회원가입에 실패했어.') return '회원가입에 실패했어요. 잠시 후 다시 시도해 주세요.';
  if (msg === '로그인이 필요해.') return '로그인이 필요해요.';
  return msg;
}
