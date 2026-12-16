// 학습량 역산 엔진 (MVP · 규칙기반)
// - 등록 자료가 있으면: 남은 분량 ÷ 남은 주차로 '오늘치'를 역산
// - 자료가 없으면(폴백): 목표校 기출 출제비중(type_ratio) × 내 약점 → 영역별 유형 todo
// 출력은 '미션(Mission)' 개념(1111 설계 §6). 레거시 study_plan.blocks(수동 시간표)와 섞지 않는다.
import { supabase } from './supabase';

export interface MaterialItem {
  id: string;
  title: string;
  subject: string;
  units: number; // 남은 분량(추상 단위; 로더에서 char_count→단위 환산)
}

export interface ReversePlanInput {
  today: string; // 'YYYY-MM-DD' (KST 기준)
  examDate: string | null; // profiles.target_exam_date
  weeklyMinutes: number; // 주당 가용(분)
  studyDaysPerWeek: number; // 주당 학습일수
  materials: MaterialItem[]; // 분량 있는 등록 자료
  weakness: Record<string, number>; // 영역→0~1 (1=매우 약함)
  typeRatio: Record<string, number> | null; // 목표校 출제비중
  dueReviewCount: number; // 오늘 복습 due 수
  reviewBufferRatio?: number; // 복습에 떼어둘 비율(기본 0.2)
}

export interface Mission {
  area: string;
  kind: 'review' | 'material' | 'type';
  title: string;
  estMinutes: number;
  reason: string;
  sourceId?: string;
}

export interface ReversePlanOutput {
  mode: 'material' | 'fallback';
  daysLeft: number | null;
  weeksLeft: number | null;
  dailyMinutes: number;
  reviewMinutes: number;
  studyMinutes: number;
  todayMissions: Mission[];
  weeklyAreaTargets: { area: string; weight: number; minutes: number }[];
  notes: string[]; // 표본부족·역산불가 등 사용자 고지용
}

const DEFAULT_AREAS = ['어휘', '어법', '독해', '빈칸', '논리'];
const DAY_MS = 86400000;

/** 순수 함수: 입력만으로 오늘의 미션을 역산한다(테스트 용이). */
export function computeReversePlan(i: ReversePlanInput): ReversePlanOutput {
  const notes: string[] = [];

  // 1) D-day → 남은 주차
  let daysLeft: number | null = null;
  let weeksLeft: number | null = null;
  if (i.examDate) {
    daysLeft = Math.max(0, Math.round((Date.parse(i.examDate) - Date.parse(i.today)) / DAY_MS));
    weeksLeft = Math.max(1, Math.ceil(daysLeft / 7));
  } else {
    notes.push('시험일 미설정 — 역산 없이 가용시간 기준으로 분배. 온보딩에서 시험일 입력을 권장.');
  }

  // 2) 하루 가용분 + 복습 버퍼
  const dailyMinutes = Math.max(0, Math.round(i.weeklyMinutes / Math.max(1, i.studyDaysPerWeek)));
  const bufferRatio = i.reviewBufferRatio ?? 0.2;
  const reviewMinutes = i.dueReviewCount > 0 ? Math.max(Math.round(dailyMinutes * bufferRatio), 10) : 0;
  const studyMinutes = Math.max(0, dailyMinutes - reviewMinutes);

  const missions: Mission[] = [];
  if (reviewMinutes > 0) {
    missions.push({
      area: '복습',
      kind: 'review',
      title: `복습 ${i.dueReviewCount}개 재풀이`,
      estMinutes: reviewMinutes,
      reason: '오늘 복습 예정(SRS)인 단어·오답을 먼저 비운다 — 재풀이 성공률이 북극성.',
    });
  }

  const weeklyAreaTargets: ReversePlanOutput['weeklyAreaTargets'] = [];
  const usable = i.materials.filter((m) => m.units > 0);
  let mode: 'material' | 'fallback';

  if (usable.length > 0) {
    // ── 자료 기반 역산 ──
    mode = 'material';
    const weeks = weeksLeft ?? 8; // 시험일 없으면 임의 8주 지평
    const weekly = usable.map((m) => ({ m, weeklyUnits: Math.max(1, Math.ceil(m.units / weeks)) }));
    const totalWeekly = weekly.reduce((a, b) => a + b.weeklyUnits, 0) || 1;
    for (const { m, weeklyUnits } of weekly) {
      const dailyUnits = Math.max(1, Math.round(weeklyUnits / Math.max(1, i.studyDaysPerWeek)));
      const mins = Math.max(10, Math.round(studyMinutes * (weeklyUnits / totalWeekly)));
      missions.push({
        area: m.subject || '영어',
        kind: 'material',
        title: `${m.title} 오늘치 (~${dailyUnits}단위)`,
        estMinutes: mins,
        reason: `시험일까지 ${weeks}주 → 남은 분량 ÷ ${weeks}주로 역산한 오늘 몫.`,
        sourceId: m.id,
      });
    }
  } else {
    // ── 폴백: 출제비중 × 약점 ──
    mode = 'fallback';
    notes.push('등록 자료 없음 — 목표校 기출 출제비중 × 네 약점으로 유형별 todo 생성(폴백).');
    const ratio = i.typeRatio;
    if (!ratio) notes.push('목표校 기출 프로파일 없음 — 영역 균등 분배. 프로파일 확보 시 정교해진다.');
    const weaknessKnown = Object.keys(i.weakness).length > 0;
    if (!weaknessKnown) notes.push('약점 데이터 표본 부족 — 자가진단 전까지 균등 가중(잠정).');

    const areas = ratio ? Object.keys(ratio) : DEFAULT_AREAS;
    // 가중치 = 출제비중 × (0.5 + 약점)  — 약할수록·자주 나올수록 많이 배분
    const raw = areas.map((a) => {
      const r = ratio ? ratio[a] ?? 0 : 1 / areas.length;
      const w = 0.5 + (i.weakness[a] ?? 0.5);
      return { area: a, weight: r * w };
    });
    const sum = raw.reduce((s, x) => s + x.weight, 0) || 1;
    for (const x of raw) {
      const minutes = Math.round(studyMinutes * (x.weight / sum));
      weeklyAreaTargets.push({ area: x.area, weight: +(x.weight / sum).toFixed(3), minutes });
      if (minutes >= 5) {
        const rPct = ratio ? Math.round((ratio[x.area] ?? 0) * 100) : null;
        missions.push({
          area: x.area,
          kind: 'type',
          title: `${x.area} 약점 유형 문제 (${minutes}분)`,
          estMinutes: minutes,
          reason: rPct != null ? `목표校 ${x.area} 출제비중 ${rPct}% × 네 약점.` : `${x.area} 기본 배분.`,
        });
      }
    }
  }

  // 3) 과부하 가드: 미션 합이 가용시간 초과하면 비례 축소(미완료≠벌점 원칙)
  const total = missions.reduce((a, b) => a + b.estMinutes, 0);
  if (total > dailyMinutes && total > 0 && dailyMinutes > 0) {
    const k = dailyMinutes / total;
    for (const m of missions) m.estMinutes = Math.max(5, Math.round(m.estMinutes * k));
    notes.push('예상 소요가 가용시간을 넘어 자동 축소함.');
  }

  return { mode, daysLeft, weeksLeft, dailyMinutes, reviewMinutes, studyMinutes, todayMissions: missions, weeklyAreaTargets, notes };
}

// ── 약점 정규화 헬퍼 ──
/** level_diagnoses.areas(값: 0~1 숙련도 또는 'low/mid/high' 레벨)를 약점 0~1로 변환. */
function normalizeWeakness(areas: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(areas || {})) {
    if (typeof v === 'number') {
      const p = v > 1 ? v / 100 : v; // 0~100이면 비율로
      out[k] = Math.min(1, Math.max(0, 1 - p)); // 숙련도↑ = 약점↓
    } else if (typeof v === 'string') {
      const s = v.toLowerCase();
      out[k] = s.includes('low') || s.includes('하') ? 0.8 : s.includes('high') || s.includes('상') ? 0.2 : 0.5;
    }
  }
  return out;
}

/** error_events 영역 분포 → 약점 0~1(최다 오답 영역=1). */
function weaknessFromErrors(areaList: string[]): Record<string, number> {
  const count: Record<string, number> = {};
  for (const a of areaList) if (a) count[a] = (count[a] || 0) + 1;
  const max = Math.max(1, ...Object.values(count));
  const out: Record<string, number> = {};
  for (const [k, c] of Object.entries(count)) out[k] = +(c / max).toFixed(2);
  return out;
}

/** 로더: 유저의 실제 데이터를 모아 computeReversePlan 호출. (영어 전용) */
export async function buildPlanForUser(userId: string): Promise<ReversePlanOutput> {
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); // KST

  const { data: prof } = await supabase
    .from('profiles')
    .select('target_exam_date, target_school, track')
    .eq('id', userId)
    .maybeSingle();

  const { data: sp } = await supabase
    .from('study_plan')
    .select('weekly_hours, day_minutes, review_day')
    .eq('user_id', userId)
    .maybeSingle();
  const dayMin = (sp?.day_minutes ?? {}) as Record<string, number>;
  const daysWith = Object.values(dayMin).filter((v) => (v as number) > 0).length;
  const weeklyMinutes =
    (sp?.weekly_hours ? sp.weekly_hours * 60 : Object.values(dayMin).reduce((a, b) => a + (Number(b) || 0), 0)) || 0;
  const studyDaysPerWeek = daysWith || 6;

  // 등록 자료 = user_courses(인강·교재·단어장). 남은 분량(total - done)을 역산 단위로 사용. (영어 전용: 수학 제외)
  const { data: mats } = await supabase
    .from('user_courses')
    .select('id, title, subject_area, total_lectures, done_lectures')
    .eq('user_id', userId);
  const materials: MaterialItem[] = ((mats as any[]) || [])
    .filter((m) => (m.subject_area || '') !== '수학')
    .map((m) => ({ id: m.id, title: m.title, subject: 'english', units: Math.max(0, (m.total_lectures || 0) - (m.done_lectures || 0)) }))
    .filter((m) => m.units > 0);

  let typeRatio: Record<string, number> | null = null;
  if (prof?.target_school) {
    const { data: tp } = await supabase
      .from('exam_type_profiles')
      .select('type_ratio, track, year')
      .eq('subject', 'english')
      .eq('school', prof.target_school)
      .order('year', { ascending: false });
    const list = (tp as any[]) || [];
    const match = list.find((p) => !prof?.track || p.track === prof.track) || list[0];
    typeRatio = (match?.type_ratio as Record<string, number>) ?? null;
  }

  let weakness: Record<string, number> = {};
  const { data: diag } = await supabase
    .from('level_diagnoses')
    .select('areas, created_at')
    .eq('user_id', userId)
    .eq('subject', 'english')
    .order('created_at', { ascending: false })
    .limit(1);
  const areas = (diag as any[])?.[0]?.areas;
  if (areas) weakness = normalizeWeakness(areas as Record<string, unknown>);
  else {
    const { data: ev } = await supabase.from('error_events').select('area').eq('user_id', userId).eq('subject', 'english');
    weakness = weaknessFromErrors(((ev as any[]) || []).map((e) => e.area));
  }

  const { count: dueCount } = await supabase
    .from('redo_queue')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('resolved', false)
    .lte('due_at', new Date().toISOString());

  return computeReversePlan({
    today,
    examDate: prof?.target_exam_date ?? null,
    weeklyMinutes,
    studyDaysPerWeek,
    materials,
    weakness,
    typeRatio,
    dueReviewCount: dueCount || 0,
  });
}
