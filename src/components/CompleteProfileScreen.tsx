import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import type { Role, MentorSchool } from '@/types';
import { EMPTY_MENTOR_SCHOOL } from '@/types';
import { MentorSchoolFields, isMentorSchoolComplete } from '@/components/MentorSchoolFields';
import { RoleSelect } from '@/components/RoleSelect';
import { AuthBg, GradButton, friendlyAuthError } from '@/components/AuthUi';
import { User, Ticket } from 'lucide-react';

// 소셜 로그인 후 역할이 비어 있을 때 — 피그마 WF57 가입 · 역할 선택 화면으로.
// 저장은 기존 completeProfile(name·role·group_code·학교 정보) 그대로.

type PendingOAuth = { role: Role; groupCode: string; name: string; mentor?: MentorSchool | null };

function readPendingOAuth(): PendingOAuth | null {
  try {
    const raw = sessionStorage.getItem('oauth_pending_profile');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingOAuth;
    if (parsed && typeof parsed.role === 'string' && typeof parsed.groupCode === 'string') {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function CompleteProfileScreen() {
  const { profile, completeProfile, signOut } = useAuth();
  const pending = readPendingOAuth();
  const [name, setName] = useState(profile?.name || pending?.name || '');
  const [role, setRole] = useState<Role | null>(pending?.role || null);
  const [groupCode, setGroupCode] = useState(pending?.groupCode || '');
  const [mentor, setMentor] = useState<MentorSchool>(pending?.mentor || EMPTY_MENTOR_SCHOOL);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit() {
    setError('');
    if (!role) { setError('준비생 또는 합격자 중 하나를 골라 주세요.'); return; }
    if (!name.trim()) { setError('닉네임을 입력해 주세요.'); return; }
    if (role === 'mentor' && !isMentorSchoolComplete(mentor)) { setError('합격한 학교·학과 정보를 모두 선택해 주세요.'); return; }
    setBusy(true);
    const { error } = await completeProfile({ name: name.trim(), role, groupCode: groupCode.trim(), mentor: role === 'mentor' ? mentor : undefined });
    if (error) {
      setError(friendlyAuthError(error));
      setBusy(false);
    } else {
      try { sessionStorage.removeItem('oauth_pending_profile'); } catch { /* ignore */ }
    }
  }

  const field = (icon: React.ReactNode, el: React.ReactNode) => (
    <div className="w-full bg-paper rounded-control flex items-center gap-2.5 px-[14px] py-[13px] focus-within:ring-2 focus-within:ring-primary-600/30">
      <span className="text-neutral-500 shrink-0">{icon}</span>
      {el}
    </div>
  );
  const inputCls = 'flex-1 min-w-0 bg-transparent outline-none text-body text-neutral-900 placeholder:text-neutral-500';

  return (
    <AuthBg className="pt-14 pb-8">
      <div className="flex flex-col gap-3">
        <p className="text-screen font-black text-neutral-900">꼬집을 어떻게 쓰실 건가요?</p>
        <p className="text-caption font-medium text-primary-600 -mt-1 mb-1">둘 중 하나를 골라 주세요.</p>

        <RoleSelect value={role} onChange={(r) => { setRole(r); setError(''); }} />

        <p className="text-micro font-bold text-neutral-600 pt-1">닉네임</p>
        {field(<User size={17} />, <input aria-label="닉네임" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. 김편입" maxLength={20} className={inputCls} />)}

        {role === 'mentor' && (
          <div className="rounded-2xl bg-paper p-4"><MentorSchoolFields value={mentor} onChange={setMentor} /></div>
        )}

        <p className="text-micro font-bold text-neutral-600 pt-1">
          {role === 'mentor' ? '스터디그룹 코드 (새로 만들기 · 선택)' : '스터디그룹 코드 (선택)'}
        </p>
        {field(<Ticket size={17} />, <input aria-label={role === 'mentor' ? '멘토 그룹 코드' : '스터디그룹 코드'} type="text" value={groupCode} onChange={(e) => setGroupCode(e.target.value)} placeholder={role === 'mentor' ? '예: KIM2024' : '그룹장에게 받은 코드'} className={inputCls} />)}
        <p className="text-micro text-neutral-600 px-1 -mt-1">나중에 내 정보에서 추가해도 돼요.</p>

        {error && <p className="text-micro text-danger px-1">{error}</p>}

        <GradButton onClick={handleSubmit} disabled={busy}>{busy ? '저장 중…' : '다음'}</GradButton>
        <button type="button" onClick={signOut} className="text-center text-micro font-medium text-neutral-600 py-1">
          다른 계정으로 로그인
        </button>
      </div>
    </AuthBg>
  );
}
