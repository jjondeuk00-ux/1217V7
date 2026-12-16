import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// 게시판 공개 최소 프로필: 학생=닉네임/전적대학교/문이과, 멘토=닉네임/합격학교/학과
export interface PublicMember {
  id: string;
  name: string;
  school: string;
  detail: string; // 학생=문이과, 멘토=학과
}

export function useGroupMembers(): Record<string, PublicMember> {
  const [map, setMap] = useState<Record<string, PublicMember>>({});
  useEffect(() => {
    let cancelled = false;
    supabase.rpc('group_members_public').then(({ data }) => {
      if (cancelled) return;
      const m: Record<string, PublicMember> = {};
      ((data as PublicMember[] | null) || []).forEach(p => { m[p.id] = p; });
      setMap(m);
    });
    return () => { cancelled = true; };
  }, []);
  return map;
}

// 공개 정보를 "학교·(문이과 또는 학과)" 형태의 짧은 라벨로
export function memberBadge(m?: PublicMember): string {
  if (!m) return '';
  return [m.school, m.detail].filter(Boolean).join('·');
}
