import { createContext, useContext, useState, type ReactNode } from 'react';
import { supabase } from './mockSupabase';
import { readLocal } from './store';

export const MODE_KEY = 'kkojip-preview:mode';
type Mode = 'student' | 'mentor' | 'guest' | 'onboarding';
export const initialMode = (): Mode => readLocal<Mode>(MODE_KEY, 'student');
const session = { user: { id: 'demo', email: 'preview@example.invalid', app_metadata: { provider: 'email' } }, access_token: 'local-preview' };
const Auth = createContext<any>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(initialMode);
  const [profile, setProfile] = useState<any>(null);
  const [base] = useState(() => supabase.__profile());
  const current = profile ?? base;
  const change = (next: Mode) => {
    localStorage.setItem(MODE_KEY, JSON.stringify(next));
    setMode(next);
  };
  const refreshProfile = async () => {
    const { data } = await supabase.from('profiles').select('*').eq('id', 'demo').single();
    setProfile(data);
  };
  const signup = async ({ name, role, groupCode, mentor }: any) => {
    await supabase.from('profiles').update({ name: name || current.name, group_code: groupCode || 'DEMO', ...mentor }).eq('id', 'demo');
    await refreshProfile();
    change(role === 'mentor' ? 'mentor' : 'onboarding');
    return { error: null };
  };
  return <Auth.Provider value={{
    session: mode === 'guest' ? null : session,
    profile: mode === 'guest' ? null : { ...current, role: mode === 'mentor' ? 'mentor' : 'student', ...(mode === 'onboarding' && !localStorage.getItem('kkojib_onb_done') ? { study_mode: null } : {}) },
    loading: false, profileMissing: false, needsCompletion: false,
    signOut: async () => change('guest'),
    signIn: async () => { change('student'); return { error: null }; },
    signUp: signup, completeProfile: signup,
    signInWithOAuth: async (_provider: string, role: string, groupCode: string, name?: string, mentor?: any) => signup({ role, groupCode, name, mentor }),
    resetPassword: async () => ({ error: null }),
    refreshProfile,
  }}>{children}</Auth.Provider>;
}

export function useAuth() { return useContext(Auth); }
