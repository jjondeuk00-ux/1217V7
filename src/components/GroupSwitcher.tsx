import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

// 프로필 안 열어도 바로 그룹(초대코드) 전환. 그룹이 1개뿐이면 표시 안 함.
export function GroupSwitcher({ className = '' }: { className?: string }) {
  const { profile, session, refreshProfile } = useAuth();
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase
      .from('group_memberships')
      .select('group_code')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: true });
    setCodes([...new Set((data || []).map(r => r.group_code as string))]);
  }, [session]);

  useEffect(() => { load(); }, [load]);

  if (codes.length <= 1) return null;

  async function switchTo(code: string) {
    if (!session || !code || code === profile?.group_code) return;
    setBusy(true);
    await supabase.from('profiles').update({ group_code: code }).eq('id', session.user.id);
    await refreshProfile();
    setBusy(false);
  }

  return (
    <select
      value={profile?.group_code || ''}
      onChange={e => switchTo(e.target.value)}
      disabled={busy}
      className={`text-xs font-bold border border-[#eee7f8] rounded-lg px-2 py-1.5 bg-white outline-none focus:border-[#8f6bd0] disabled:opacity-50 ${className}`}
      aria-label="스터디그룹 선택"
    >
      {codes.map(c => <option key={c} value={c}>📁 {c}</option>)}
    </select>
  );
}
