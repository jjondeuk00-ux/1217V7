import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import type { Role, MentorSchool } from '@/types';
import { EMPTY_MENTOR_SCHOOL } from '@/types';
import { MentorSchoolFields, isMentorSchoolComplete } from '@/components/MentorSchoolFields';
import { Mail, Lock, User, Ticket, ChevronLeft } from 'lucide-react';
import { LegalViewer, type LegalDoc } from '@/components/LegalScreens';
import { RoleSelect } from '@/components/RoleSelect';
import { AuthBg, LogoMark, GradButton, CheckBox, Divider, GoogleG, admissionCycleYear, friendlyAuthError } from '@/components/AuthUi';

// 로그인/회원가입 — 피그마 WF43(로그인) · WF44(회원가입) · WF57(가입 · 역할 선택).
// 흐름: 회원가입 입력 → 역할 선택(준비생/합격자) → (합격자면) 학교·학과 인증 → 가입.
// 소셜 로그인은 Supabase에 켜져 있는 Google만 노출 (Apple·카카오는 provider 미설정이라 숨김).
// 저장 값은 기존 signUp/signInWithOAuth 메타데이터(role·name·group_code·학교 정보) 그대로.

type Mode = 'login' | 'signup' | 'role' | 'mentor';
type Via = 'email' | 'google';

const SIGNUP_CONFIRM_MSG = '가입 메일을 확인한 뒤 로그인해.';

export function AuthScreen({ initial = 'login' }: { initial?: 'login' | 'signup' }) {
  const { signIn, signUp, signInWithOAuth } = useAuth();
  const [mode, setMode] = useState<Mode>(initial);
  const [via, setVia] = useState<Via>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role | null>(null);
  const [groupCode, setGroupCode] = useState('');
  const [mentor, setMentor] = useState<MentorSchool>(EMPTY_MENTOR_SCHOOL);
  const [age14, setAge14] = useState(false);
  const [agree, setAgree] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [legal, setLegal] = useState<LegalDoc | null>(null);

  const go = (m: Mode) => { setMode(m); setError(''); setNotice(''); };
  const cycle = admissionCycleYear();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    const { error } = await signIn(email.trim(), password);
    if (error) setError(friendlyAuthError(error));
    setBusy(false);
  }

  // 회원가입 입력 확인 → 역할 선택으로
  function checkSignupBasics(needPassword: boolean): boolean {
    if (needPassword) {
      if (!email.trim()) { setError('이메일을 입력해 주세요.'); return false; }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('비밀번호는 영문과 숫자를 섞어 8자 이상으로 입력해 주세요.'); return false;
      }
      if (!name.trim()) { setError('닉네임을 입력해 주세요.'); return false; }
    }
    if (!age14) { setError('만 14세 이상만 가입할 수 있어요.'); return false; }
    if (!agree) { setError('이용약관 · 개인정보 처리방침에 동의해 주세요.'); return false; }
    return true;
  }

  function handleSignupNext(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setNotice('');
    if (!checkSignupBasics(true)) return;
    setVia('email');
    go('role');
  }

  function handleGoogleSignup() {
    setError(''); setNotice('');
    if (!checkSignupBasics(false)) return;
    setVia('google');
    go('role');
  }

  async function handleGoogleLogin() {
    setError(''); setNotice('');
    setOauthBusy(true);
    const { error } = await signInWithOAuth('google', 'student', '');
    if (error) { setError(friendlyAuthError(error)); setOauthBusy(false); }
  }

  // 최종 가입 (역할 확정 후)
  async function finishSignup(r: Role) {
    setError(''); setNotice('');
    if (r === 'mentor' && !isMentorSchoolComplete(mentor)) { setError('합격한 학교·학과 정보를 모두 선택해 주세요.'); return; }
    if (via === 'google') {
      setOauthBusy(true);
      const { error } = await signInWithOAuth('google', r, groupCode.trim(), name.trim() || undefined, r === 'mentor' ? mentor : undefined);
      if (error) { setError(friendlyAuthError(error)); setOauthBusy(false); }
      return;
    }
    setBusy(true);
    const { error } = await signUp({
      email: email.trim(), password, name: name.trim(), role: r,
      groupCode: groupCode.trim(), mentor: r === 'mentor' ? mentor : undefined,
    });
    setBusy(false);
    if (error === SIGNUP_CONFIRM_MSG) {
      // 메일 인증이 켜져 있음 → 로그인 화면에서 안내
      setPassword('');
      setMode('login');
      setError('');
      setNotice(`${email.trim()}로 가입 확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.`);
      return;
    }
    if (error) setError(friendlyAuthError(error));
  }

  function handleRoleNext() {
    if (!role) { setError('준비생 또는 합격자 중 하나를 골라 주세요.'); return; }
    if (role === 'mentor') { go('mentor'); return; }
    void finishSignup('student');
  }

  async function handleReset() {
    if (!email.trim()) { setError('비밀번호를 찾을 이메일을 먼저 입력해 주세요.'); return; }
    setError(''); setNotice('');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    if (error) setError(friendlyAuthError(error.message));
    else setNotice('비밀번호 재설정 메일을 보냈어요. 메일함을 확인해 주세요.');
  }

  // 흰 입력 카드 + 아이콘
  const field = (icon: React.ReactNode, el: React.ReactNode) => (
    <div className="w-full bg-paper rounded-control flex items-center gap-2.5 px-[14px] py-[13px] focus-within:ring-2 focus-within:ring-primary-600/30">
      <span className="text-neutral-500 shrink-0">{icon}</span>
      {el}
    </div>
  );
  const inputCls = 'flex-1 min-w-0 bg-transparent outline-none text-body text-neutral-900 placeholder:text-neutral-500';
  const slabel = (t: string) => <p className="text-caption font-bold text-neutral-600 pt-1">{t}</p>;
  const messages = (
    <>
      {error && <p className="text-micro text-danger px-1 leading-relaxed">{error}</p>}
      {notice && <p className="text-micro text-success px-1 leading-relaxed">{notice}</p>}
    </>
  );
  const BackTitle = ({ title, onBack }: { title: string; onBack: () => void }) => (
    <button type="button" onClick={onBack} className="flex items-center gap-2 text-neutral-900 text-left">
      <ChevronLeft size={22} strokeWidth={2.2} className="shrink-0" />
      <span className="text-screen font-bold">{title}</span>
    </button>
  );

  return (
    <AuthBg className="pt-14 pb-8">
      {mode === 'login' && (
        // ── 로그인(WF43)
        <form onSubmit={handleLogin} className="flex flex-col gap-3 pt-10">
          <div className="flex flex-col items-center gap-3 mb-3">
            <LogoMark size={62} />
            <p className="text-screen font-bold text-neutral-900 mt-1">오늘도 합격에 한 걸음 더</p>
            <p className="text-caption text-neutral-500">{cycle} 편입 합격생이 되는 그날까지</p>
          </div>
          <button type="button" onClick={handleGoogleLogin} disabled={oauthBusy}
            className="w-full py-[13px] rounded-control bg-paper flex items-center justify-center gap-2.5 disabled:opacity-60 active:scale-[0.99] transition-transform">
            <GoogleG />
            <span className="text-body font-bold text-neutral-900">{oauthBusy ? '연결 중…' : 'Google로 계속하기'}</span>
          </button>
          <Divider text="또는 이메일로" />
          {field(<Mail size={17} />, <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="이메일" required className={inputCls} />)}
          {field(<Lock size={17} />, <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호" required minLength={6} className={inputCls} />)}
          {messages}
          <GradButton type="submit" disabled={busy}>{busy ? '확인 중…' : '로그인'}</GradButton>
          <button type="button" onClick={handleReset} className="text-center text-caption text-neutral-600 py-1">비밀번호를 잊었나요?</button>
          <button type="button" onClick={() => go('signup')} className="flex items-center justify-center gap-1.5 text-caption">
            <span className="text-neutral-600">아직 계정이 없나요?</span>
            <span className="font-bold text-primary-600">회원가입</span>
          </button>
        </form>
      )}

      {mode === 'signup' && (
        // ── 회원가입(WF44)
        <form onSubmit={handleSignupNext} className="flex flex-col gap-2.5">
          <BackTitle title="회원가입" onBack={() => go('login')} />
          <p className="text-caption text-neutral-500 mb-1">이메일로 꼬집 계정 만들기</p>

          {slabel('이메일')}
          {field(<Mail size={17} />, <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" className={inputCls} />)}
          {slabel('비밀번호')}
          {field(<Lock size={17} />, <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8자 이상, 영문+숫자" className={inputCls} />)}
          {slabel('닉네임')}
          {field(<User size={17} />, <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. 김편입" maxLength={20} className={inputCls} />)}

          {/* 동의 */}
          <div className="w-full bg-paper rounded-card px-4 py-4 flex flex-col gap-3 mt-1">
            <button type="button" onClick={() => setAge14((v) => !v)} className="flex items-center gap-2.5 text-left">
              <CheckBox on={age14} />
              <span className="flex-1 text-caption font-medium text-neutral-900">만 14세 이상이에요 <span className="text-neutral-600">(필수)</span></span>
            </button>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setAgree((v) => !v)} className="flex flex-1 items-center gap-2.5 text-left">
                <CheckBox on={agree} />
                <span className="flex-1 text-caption font-medium text-neutral-900">이용약관 · 개인정보 처리방침 <span className="text-neutral-600">(필수)</span></span>
              </button>
              <button type="button" onClick={() => setLegal('terms')} className="text-micro font-bold text-primary-600 shrink-0">보기</button>
            </div>
            <button type="button" onClick={() => setMarketing((v) => !v)} className="flex items-center gap-2.5 text-left">
              <CheckBox on={marketing} />
              <span className="flex-1 text-caption font-medium text-neutral-900">마케팅 정보 수신 <span className="text-neutral-600">(선택)</span></span>
            </button>
          </div>

          {messages}
          <GradButton type="submit" className="mt-1">가입하기</GradButton>
          <Divider text="또는 소셜 계정으로" />
          <button type="button" onClick={handleGoogleSignup} disabled={oauthBusy}
            className="w-full py-[13px] rounded-control bg-paper flex items-center justify-center gap-2.5 disabled:opacity-60">
            <GoogleG />
            <span className="text-body font-bold text-neutral-900">Google로 계속하기</span>
          </button>
          <button type="button" onClick={() => go('login')} className="flex items-center justify-center gap-1.5 text-caption pt-1">
            <span className="text-neutral-600">이미 계정이 있어요?</span>
            <span className="font-bold text-primary-600">로그인</span>
          </button>
        </form>
      )}

      {mode === 'role' && (
        // ── 가입 · 역할 선택(WF57)
        <div className="flex flex-col gap-3">
          <BackTitle title="꼬집을 어떻게 쓰실 건가요?" onBack={() => go('signup')} />
          <p className="text-caption text-neutral-500 -mt-1 mb-1">둘 중 하나를 골라 주세요.</p>
          <RoleSelect value={role} onChange={(r) => { setRole(r); setError(''); }} />
          <div className="px-1 text-micro text-neutral-500 leading-relaxed">
            나중에 프로필에서 바꿀 수 있어요. 준비생으로 쓰다가 합격하면 인증을 거쳐 멘토로 전환할 수 있어요.
          </div>
          {messages}
          <GradButton onClick={handleRoleNext} disabled={busy || oauthBusy}>
            {busy || oauthBusy ? '가입 중…' : role === 'mentor' ? '다음' : '가입 완료'}
          </GradButton>
        </div>
      )}

      {mode === 'mentor' && (
        // ── 합격자(멘토) 학교·학과 인증 — 기존 MentorSchoolFields 그대로
        <div className="flex flex-col gap-3">
          <BackTitle title="합격 정보 입력" onBack={() => go('role')} />
          <p className="text-caption text-neutral-500 -mt-1 mb-1">합격한 학교와 학과를 알려 주세요. 멘토 프로필에 쓰여요.</p>
          <div className="rounded-card bg-paper p-4"><MentorSchoolFields value={mentor} onChange={setMentor} /></div>
          {slabel('스터디그룹 코드 (선택)')}
          {field(<Ticket size={17} />, <input type="text" value={groupCode} onChange={(e) => setGroupCode(e.target.value)} placeholder="새로 만들 코드, 예: KIM2024" className={inputCls} />)}
          <p className="text-micro text-neutral-500 px-1 -mt-1">나중에 내 정보에서 추가해도 돼요.</p>
          {messages}
          <GradButton onClick={() => void finishSignup('mentor')} disabled={busy || oauthBusy}>
            {busy || oauthBusy ? '가입 중…' : '가입 완료'}
          </GradButton>
        </div>
      )}

      {legal && <LegalViewer doc={legal} onClose={() => setLegal(null)} />}
    </AuthBg>
  );
}
