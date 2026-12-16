import { supabase } from '@/lib/supabase';

// 학습 세션(기능별 학습시작~완료) 기록. 그날 무엇을 얼마나 공부했는지 study_logs에 남긴다.
export async function logStudy(activity: string, seconds: number, detail = '') {
  if (seconds < 5) return; // 5초 미만은 무의미 — 저장 안 함
  try {
    await supabase.from('study_logs').insert({ activity, seconds: Math.round(seconds), detail });
    // 홈 타이머와 별개로, 플래너가 오늘 합계를 바로 반영할 수 있게 이벤트 발행
    window.dispatchEvent(new CustomEvent('studylog'));
  } catch { /* 무시 */ }
}
