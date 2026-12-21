import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile, Role, MentorSchool } from '@/types';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileMissing: boolean;
  needsCompletion: boolean;
  signUp: (params: { email: string; password: string; name: string; role: Role; groupCode: string; mentor?: MentorSchool }) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithOAuth: (provider: 'google' | 'apple', role: Role, groupCode: string, name?: string, mentor?: MentorSchool) => Promise<{ error: string | null }>;
  completeProfile: (params: { name: string; role: Role; groupCode: string; mentor?: MentorSchool }) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileMissing, setProfileMissing] = useState(false);
  const [needsCompletion, setNeedsCompletion] = useState(false);

  const loadProfile = useCallback(async (uid: string) => {
    setProfileMissing(false);
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();
      if (error) {
        lastError = error;
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      if (data) {
        const p = data as Profile;
        // 그룹 코드는 이제 필수가 아님 — 가입 후 '내 정보'에서 언제든 추가/전환 가능.
        if (!p.role) {
          setProfile(p);
          setNeedsCompletion(true);
          setProfileMissing(false);
          return;
        }
        setProfile(p);
        setNeedsCompletion(false);
        setProfileMissing(false);
        return;
      }
      // No profile row yet — trigger may not have fired. Retry a few times
      // before giving up and sending the user to the completion screen,
      // which can create the profile via upsert.
      await new Promise(r => setTimeout(r, 400));
    }
    setProfile(null);
    setNeedsCompletion(true);
    setProfileMissing(false);
    void lastError;
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user?.id) await loadProfile(session.user.id);
  }, [session, loadProfile]);

  useEffect(() => {
    let cancelled = false;
    let unsub: { subscription: { unsubscribe: () => void } } | null = null;
    let settled = false;

    const finish = () => {
      if (!cancelled && !settled) {
        settled = true;
        setLoading(false);
      }
    };

    // Asynchronously read any persisted session from storage.
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      if (data.session?.user) {
        loadProfile(data.session.user.id).finally(finish);
        return;
      }
      // No session in storage. If this is an OAuth redirect, the code
      // exchange may still be in flight — wait for onAuthStateChange.
      // Otherwise, this is a normal visit and we can finish immediately.
      const hasOAuthParams =
        window.location.hash.includes('access_token') ||
        window.location.hash.includes('error') ||
        window.location.search.includes('code=');
      if (hasOAuthParams) {
        setTimeout(finish, 4000);
      } else {
        // Give onAuthStateChange's INITIAL_SESSION a tick to arrive first.
        // It fires synchronously right after getSession resolves; if it
        // doesn't show up (no persisted session), fall back to finish().
        setTimeout(finish, 50);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (cancelled) return;
      // Clean up OAuth hash/query params from the URL after a successful
      // redirect so they don't linger and cause issues on refresh.
      if (event === 'SIGNED_IN' && (window.location.hash || window.location.search.includes('code='))) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      setSession(newSession);
      if (newSession?.user) {
        (async () => {
          await loadProfile(newSession.user.id);
          finish();
        })();
      } else {
        setProfile(null);
        finish();
      }
    });
    unsub = authListener;

    return () => {
      cancelled = true;
      unsub?.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signUp = useCallback(async (params: { email: string; password: string; name: string; role: Role; groupCode: string; mentor?: MentorSchool }) => {
    const { data, error } = await supabase.auth.signUp({
      email: params.email,
      password: params.password,
      options: {
        data: {
          role: params.role,
          name: params.name,
          group_code: params.groupCode.trim().toUpperCase(),
          region: params.mentor?.region ?? '',
          school: params.mentor?.school ?? '',
          track: params.mentor?.track ?? '',
          department: params.mentor?.department ?? '',
        },
      },
    });
    if (error) return { error: error.message };
    if (!data.user) return { error: '회원가입에 실패했어요. 잠시 후 다시 시도해 주세요.' };
    // If a session was returned, email confirmation is off and we're logged in
    // already — onAuthStateChange will transition to the app automatically.
    // If no session, the user must confirm their email first.
    if (!data.session) {
      return { error: '가입 메일을 확인한 뒤 로그인해 주세요.' };
    }
    return { error: null };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  const signInWithOAuth = useCallback(async (provider: 'google' | 'apple', role: Role, groupCode: string, name?: string, mentor?: MentorSchool) => {
    try {
      sessionStorage.setItem(
        'oauth_pending_profile',
        JSON.stringify({ role, groupCode, name: name || '', mentor: mentor ?? null }),
      );
    } catch {
      // ignore storage errors
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin,
        // 구글은 매번 계정 선택 화면을 띄워서 다른 계정으로도 로그인할 수 있게
        ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
      },
    });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  const completeProfile = useCallback(async ({ name, role, groupCode, mentor }: { name: string; role: Role; groupCode: string; mentor?: MentorSchool }) => {
    if (!session) return { error: '로그인이 필요해요.' };
    const { error } = await supabase
      .from('profiles')
      .upsert({
        id: session.user.id,
        name,
        role,
        group_code: groupCode.trim().toUpperCase(),
        region: mentor?.region ?? '',
        school: mentor?.school ?? '',
        track: mentor?.track ?? '',
        department: mentor?.department ?? '',
      })
      .eq('id', session.user.id)
      .select()
      .maybeSingle();
    if (error) return { error: error.message };
    await loadProfile(session.user.id);
    return { error: null };
  }, [session, loadProfile]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setProfileMissing(false);
    setNeedsCompletion(false);
  }, []);

  return (
    <AuthContext.Provider value={{ session, profile, loading, profileMissing, needsCompletion, signUp, signIn, signInWithOAuth, completeProfile, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
