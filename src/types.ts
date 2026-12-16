export type Area = '독해' | '논리' | '문법';
export type Role = 'student' | 'mentor';

export interface Profile {
  id: string;
  role: Role;
  name: string;
  group_code: string;
  region: string;
  school: string;
  track: string;
  department: string;
  prev_region: string;
  prev_type: string;
  prev_school: string;
  prev_dept: string;
  base_level: string;
  math_grade: string;
  target_school: string;
  target_dept: string;
  residence: string;
  premium: boolean;      // 정답지·해설 유료 열람 권한
  created_at: string;
}

// 멘토 학교/학과 인증 정보
export interface MentorSchool {
  region: string;
  school: string;
  track: string;
  department: string;
}

export const EMPTY_MENTOR_SCHOOL: MentorSchool = { region: '', school: '', track: '', department: '' };

export type Subject = 'english' | 'math';

export interface Note {
  id: string;
  user_id: string;
  /** 영어면 Area('독해'|'논리'|'문법'), 수학이면 대단원 이름 */
  area: string;
  /** 'english' | 'math' */
  subject: Subject;
  /** 수학 소단원 (영어는 빈 문자열) */
  topic: string;
  source: string;
  source_page: string;
  problem_text: string;
  image_url: string | null;
  image_urls?: string[];
  fields: Record<string, string>;
  causes: string[];
  one_line: string;
  review_count: number;
  wrong_count: number;
  last_wrong_reason?: string | null;
  pass: boolean;
  corrected_at?: string | null;
  /** 사진/타이핑 문제를 AI가 시험지처럼 재구성한 결과(캐시) */
  exam_sheet?: ExamSheet | null;
  /** 멘토가 직접 그려/올린 필기 해설 이미지 경로들 */
  mentor_solution_urls?: string[] | null;
  /** 내 시험지 채점에서 만든 문제별 오답노트면 그 시험지(my_exams) id */
  exam_id?: string | null;
  created_at: string;
}

/** 한 지문에 딸린 개별 문항 */
export interface ExamQuestion {
  number?: string;                  // 발문 번호(예: '21', '22')
  directions?: string;
  question: string;
  choices?: { label: string; text: string }[];
  hasChoices?: boolean;
}

/** 문제를 시험지처럼 재구성한 구조. 한 지문에 여러 문항이면 questions에 전부. */
export interface ExamSheet {
  passage?: string;
  directions?: string;
  question: string;                 // 첫 문항(하위호환)
  choices?: { label: string; text: string }[];
  hasChoices?: boolean;
  questions?: ExamQuestion[];        // 지문 하나에 여러 문항일 때 전체
  selected?: string[];               // 오답으로 고른 문항(번호 또는 순번)만 시험지에 표시
}

export type FieldType = 'input' | 'ta' | 'select' | 'causes' | 'oneline' | 'vocab';

export interface AreaField {
  k: string;
  label: string;
  type: FieldType;
  ph?: string;
  /** 'select' 타입에서 드롭다운 선택지 (마지막에 '기타' 직접입력이 자동 추가됨) */
  options?: string[];
}

// 오답 근거를 '어떻게 생각해서 틀렸나(사고 오류)' / '무엇을 몰라서 틀렸나(지식·스킬)' 2단으로 구조화.
export interface CauseGroup { label: string; items: string[] }
export interface AreaConfig {
  fields: AreaField[];
  causes: string[];          // 평면 합집합 (하위호환)
  causeGroups: CauseGroup[];  // 사고 오류 / 지식·스킬
}

// 독해 뒤에 공통으로 붙는 항목(오답 원인 체크 · 시험장 정리 · 몰랐던 단어)
const VOCAB_FIELD: AreaField = {
  k: 'vocab',
  label: '몰랐던 단어',
  type: 'vocab',
  ph: 'resilient, 회복력 있는\nambiguous : 모호한\n(한 줄에 한 단어 · 영어와 뜻은 , 또는 : 로 구분)',
};

export const AREA_CONFIG: Record<Area, AreaConfig> = {
  독해: {
    fields: [
      { k: 'summary', label: '지문 한 줄 요약', type: 'ta', ph: '핵심 문장 / 단락' },
      { k: 'struct', label: '글의 구조', type: 'select', options: ['두괄식', '미괄식', '양괄식'], ph: '구조 직접 입력 (비교대조/문제제기/연구실험/일화 등)' },
      { k: 'causes', label: '오답 근거', type: 'causes' },
      { k: 'a1', label: '오답 사고 분석', type: 'ta', ph: '내가 처음 판단한 흐름 / 잘못 판단한 포인트' },
      { k: 'a2', label: '정답 근거', type: 'ta', ph: '왜 정답인지, 근거 문장' },
      { k: 'a3', label: '사고과정 교정', type: 'ta', ph: '어떻게 생각했어야 했나 / 새로 알게 된 것' },
      { k: 'one_line', label: '시험장까지 가져갈 나만의 정리', type: 'oneline', ph: '이 문제에서 꼭 기억할 것' },
      VOCAB_FIELD,
    ],
    causeGroups: [
      { label: '사고 오류', items: ['주제·요지 착각', '선지 과대해석(비교·최상급 함정)', '선지 축소해석', '일부→전체 비약', '논리 흐름 놓침', '지시어·연결어 오독', '필자 어조·의도 오판'] },
      { label: '지식·스킬', items: ['핵심 단어 모름', '구문 해석 실패', '배경지식 부족', '시간 부족', '찍음'] },
    ],
    causes: ['주제·요지 착각', '선지 과대해석(비교·최상급 함정)', '선지 축소해석', '일부→전체 비약', '논리 흐름 놓침', '지시어·연결어 오독', '필자 어조·의도 오판', '핵심 단어 모름', '구문 해석 실패', '배경지식 부족', '시간 부족', '찍음'],
  },
  논리: {
    fields: [
      { k: 'blank', label: '빈칸의 문장 성분', type: 'input', ph: '주어/목적어/보어/부사구 등' },
      { k: 'point', label: '주목해야 할 포인트 (출제자가 유도하는 사고)', type: 'ta', ph: '' },
      { k: 'a1', label: '1. 오답 원인 분석', type: 'ta', ph: '내가 처음 판단한 흐름 / 잘못 판단한 포인트' },
      { k: 'a2', label: '2. 정답 근거', type: 'ta', ph: '왜 정답인지, 근거' },
      { k: 'a3', label: '3. 보완할 사고 과정 / 새로 알게 된 내용', type: 'ta', ph: '' },
      { k: 'causes', label: '오답 원인', type: 'causes' },
      { k: 'one_line', label: '시험장까지 가져갈 나만의 한 줄 정리', type: 'oneline', ph: '이 문제에서 꼭 기억할 한 줄' },
      VOCAB_FIELD,
    ],
    causeGroups: [
      { label: '사고 오류', items: ['빈칸 논리방향 오판', '연결어 신호 무시', '대비·전환 구조 놓침', '선지에 끌림', '근거 비약'] },
      { label: '지식·스킬', items: ['핵심 단어 모름', '구문 해석 실패', '시간 부족', '찍음'] },
    ],
    causes: ['빈칸 논리방향 오판', '연결어 신호 무시', '대비·전환 구조 놓침', '선지에 끌림', '근거 비약', '핵심 단어 모름', '구문 해석 실패', '시간 부족', '찍음'],
  },
  문법: {
    fields: [
      { k: 'concept', label: '물어보는 문법 개념 (시제/수일치/관계사/분사/가정법/도치/병렬 등)', type: 'input', ph: '' },
      { k: 'a1', label: '1. 문장 분석', type: 'ta', ph: '문장 성분·구조 분석' },
      { k: 'a2', label: '2. 정답 근거', type: 'ta', ph: '왜 정답인지, 근거' },
      { k: 'a3', label: '3. 보완할 사고 과정 / 새로 알게 된 내용', type: 'ta', ph: '' },
      { k: 'causes', label: '오답 원인', type: 'causes' },
      { k: 'one_line', label: '시험장까지 가져갈 나만의 한 줄 정리', type: 'oneline', ph: '이 문제에서 꼭 기억할 한 줄' },
      VOCAB_FIELD,
    ],
    causeGroups: [
      { label: '사고 오류', items: ['문장 구조 오독', '핵심 동사 못 찾음', '수식어에 속음', '해석에만 의존', '감으로 선택'] },
      { label: '지식·스킬', items: ['문법 규칙 암기 부족', '예외 규칙 모름', '시간 부족', '찍음'] },
    ],
    causes: ['문장 구조 오독', '핵심 동사 못 찾음', '수식어에 속음', '해석에만 의존', '감으로 선택', '문법 규칙 암기 부족', '예외 규칙 모름', '시간 부족', '찍음'],
  },
};

// ── 편입수학 ──────────────────────────────────────────────
export interface MathUnit {
  unit: string;
  topics: string[];
}

// 대단원 → 소단원 (편입수학 표준 커리큘럼 기준으로 세분화)
export const MATH_UNITS: MathUnit[] = [
  { unit: '미적분학', topics: ['극한·연속', '미분법', '미분 응용', '적분법', '정적분 응용', '무한급수', '이상적분'] },
  { unit: '다변수 미적분', topics: ['편도함수·전미분', '다변수 극값', '중적분', '선적분·면적분', '벡터해석(그린·발산·스토크스)'] },
  { unit: '선형대수', topics: ['행렬·연립방정식', '행렬식', '벡터공간', '선형변환', '고유값·대각화', '내적공간·직교화'] },
  { unit: '공학수학', topics: ['1계 미분방정식', '2계 선형 미분방정식', '연립 미분방정식', '라플라스 변환', '급수해', '푸리에 급수'] },
  { unit: '기타', topics: ['확률·통계', '복소해석', '기타/복합유형'] },
];

export const MATH_UNIT_NAMES: string[] = MATH_UNITS.map(u => u.unit);

export const MATH_CAUSE_GROUPS: CauseGroup[] = [
  { label: '사고 오류', items: ['풀이 접근법 오판', '문제 조건 오독', '조건·정의역 놓침', '함정에 걸림', '검산 없이 감으로'] },
  { label: '지식·스킬', items: ['개념 이해 부족', '공식 암기 안 됨', '계산 실수', '시간 부족', '찍음'] },
];
export const MATH_CAUSES = MATH_CAUSE_GROUPS.flatMap(g => g.items);

// '사고 오류' 그룹에 속하는 원인들의 전 영역 합집합 (사고 교정 KPI 신호원).
//  각 causeGroups의 첫 그룹(index 0)이 '사고 오류' 그룹이다.
export const THINK_CAUSES: string[] = [...new Set([
  ...Object.values(AREA_CONFIG).flatMap(c => c.causeGroups[0]?.items ?? []),
  ...MATH_CAUSE_GROUPS[0].items,
])];

// 수학은 대단원과 무관하게 동일한 오답노트 폼(사진 + 풀이/정답/교정 + 원인 + 한 줄)
export const MATH_CONFIG: AreaConfig = {
  fields: [
    { k: 'causes', label: '오답 원인', type: 'causes' },
    { k: 'a1', label: '내 풀이 · 틀린 지점', type: 'ta', ph: '내가 어떻게 풀었는지 / 어디서 막히거나 틀렸는지' },
    { k: 'a2', label: '정답 풀이 · 핵심 아이디어', type: 'ta', ph: '올바른 풀이 흐름 / 핵심 공식·정리' },
    { k: 'a3', label: '풀이 교정 · 새로 알게 된 것', type: 'ta', ph: '어떻게 접근했어야 했나 / 다음엔 이렇게' },
    { k: 'formula', label: '외울 공식 (AI가 자동 정리 · 공식암기장에 저장)', type: 'ta', ph: '저장하면 AI가 이 문제에 필요한 공식을 채워줘요. 직접 적어도 돼요.' },
    { k: 'one_line', label: '시험장까지 가져갈 한 줄 정리', type: 'oneline', ph: '이 문제에서 꼭 기억할 것' },
  ],
  causes: MATH_CAUSES,
  causeGroups: MATH_CAUSE_GROUPS,
};

export interface Formula {
  id: string;
  user_id?: string;
  note_id: string | null;
  formula: string;
  description: string;
  unit: string;
  /** 소단원(하위개념). 없으면 빈 문자열 */
  topic?: string;
  learned: boolean;
  created_at: string;
}

/** 노트의 과목에 맞는 폼/원인 설정을 반환 (영어면 영역별, 수학이면 공통) */
export function getNoteConfig(note: { subject?: Subject; area: string }): AreaConfig {
  if (note.subject === 'math') return MATH_CONFIG;
  return AREA_CONFIG[note.area as Area] ?? MATH_CONFIG;
}

export type FilterType = 'all' | Area | 'todo' | 'pass' | 'english' | 'math';
