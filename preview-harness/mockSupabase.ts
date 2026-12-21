import { createStore, storage } from './store';
import TRANSFER_SCHOOLS from './transfer_schools.json';
const QS = [
  { statement: 'I have lived in Seoul since 2020.', answer: 'O', explanation: '시제|기간을 나타내는 since 2020이 있어서 현재완료(have lived)가 맞아요.|' },
  { statement: 'Each of the students are going to the museum.', answer: 'X', explanation: '수일치|Each of + 복수명사는 each가 주어라서 단수 동사를 써요.|Each of the students is going to the museum.' },
  { statement: 'This is the house which I was born.', answer: 'X', explanation: '관계사|뒤 문장이 완전해서 관계부사 where(= in which)를 써야 해요.|This is the house where I was born.' },
  { statement: 'She married at such a young age.', answer: 'O', explanation: '어순|such 뒤에는 a + 형용사 + 명사 순서예요.|' },
  { statement: 'Reading novels helps me relax.', answer: 'O', explanation: '수일치|동명사구 주어는 단수로 받아요.|' },
];
const res = (data: any = null) => ({ data, error: null, count: 4 });
const T = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const D = (n: number) => new Date(new Date(T + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);

// (미리보기 예시) 기출 문항 — 실제 문제가 아니라 화면 확인용 예시 문장
const AREA_EWHA = (n: number) => n <= 10 ? '어휘' : n === 11 ? '논리' : n <= 21 ? '논리' : n <= 25 ? '문법' : n <= 40 ? '독해' : '어휘';
const SAMPLE_Q = (n: number, area: string) => area === '어휘' ? `${n}. Choose the word closest in meaning to the underlined word.\nThe committee's decision was largely (A) arbitrary, based on no clear standard.\n① random ② deliberate ③ lawful ④ gentle ⑤ urgent`
  : area === '문법' ? `${n}. Choose the grammatically incorrect one.\nNeither the manager nor the employees was informed of the change until the meeting began.\n① Neither ② was ③ informed ④ until ⑤ began`
  : area === '논리' ? `${n}. Choose the best word for the blank.\nAlthough the theory seemed ______ at first, later experiments confirmed its accuracy.\n① plausible ② dubious ③ obvious ④ trivial ⑤ precise`
  : `${n}. Which of the following best describes the main idea of the passage?\nUrban gardens do more than supply fresh produce; they reshape how neighbors interact and how cities manage heat and rainwater.\n① Urban gardens improve communities ② Cities should ban gardens ③ Rainwater is scarce ④ Produce prices rise ⑤ Heat waves are rare`;
const UL_SAMPLE = 'Choose the synonym of the underlined word.\n1. Depending on each student\'s learning style, pedagogical methods can encourage either engagement or disinterest.\n① elemental\n② invitational\n③ educational\n④ artificial\n⑤ conventional\n[밑줄] pedagogical';
const mkCrops = (school: string, year: number, n: number, area: (i: number) => string) => Array.from({ length: n }, (_, i) => ({ id: `c-${school}-${year}-${i + 1}`, exam_id: `e-${school}-${year}`, school, year, subject: 'english', track: '인문', no: i + 1, area: area(i + 1), image_path: school === '이화여대' && year === 2024 ? 'crops/x/page-2.png' : '', passage_group: null, question_text: school === '이화여대' && year === 2024 && i === 0 ? UL_SAMPLE : SAMPLE_Q(i + 1, area(i + 1)) }));
const MANY_SCHOOLS = ['가천대','가톨릭대','건국대','경기대','경희대','광운대','국민대','단국대','동국대','명지대','서강대','서울시립대','세종대','숙명여대','숭실대','아주대','인하대','한국외대','홍익대'];
const CROPS = [
  ...MANY_SCHOOLS.flatMap((s) => mkCrops(s, 2024, 2, (i) => (i === 1 ? '어휘' : '독해'))),
  ...mkCrops('이화여대', 2024, 40, AREA_EWHA), ...mkCrops('이화여대', 2023, 40, AREA_EWHA),
  ...mkCrops('한양대', 2025, 35, (i) => (i <= 10 ? '어휘' : i <= 18 ? '문법' : i <= 26 ? '논리' : '독해')),
  ...mkCrops('중앙대', 2024, 40, (i) => (i <= 12 ? '어휘' : i <= 20 ? '문법' : i <= 30 ? '논리' : '독해')),
  ...mkCrops('성균관대', 2024, 50, (i) => (i <= 10 ? '어휘' : i <= 20 ? '문법' : i <= 32 ? '논리' : '독해')),
];
const NOWI = Date.now();
const SEED: Record<string, any> = {
  mentor_verifications: [{ mentor_id: 'demo', status: 'approved', reject_reason: null, created_at: '2026-12-01T00:00:00Z' }],
  consult_appointments: [],
  transfer_schools: TRANSFER_SCHOOLS as any[],
  board_posts: [
    { id: 'cp1', board_type: 'community', author_id: 'u5', author_name: '합격한선배', topic: '합격후기', area: '', body: '독학으로 한양대 영문 합격했어요\n인강 하나만 끝까지 듣고, 기출은 10개년 3회독 했어요. 논리는 신호어 표시부터 습관 들이세요.', created_at: new Date(Date.now() - 3 * 3600000).toISOString(), recruit_status: null },
    { id: 'cp2', board_type: 'community', author_id: 'u6', author_name: '편입러', topic: '스터디', area: '', body: '한양대 기출 같이 풀 스터디원 구해요\n매주 토요일 오전 10시, 온라인으로 2024~2025 기출 풀고 오답 공유해요.', created_at: new Date(Date.now() - 20 * 3600000).toISOString(), recruit_status: 'open' },
    { id: 'cp3', board_type: 'community', author_id: 'u7', author_name: '면접준비중', topic: '면접', area: '', body: '한양대 면접에서 전공 질문 많이 나오나요?\n작년 면접 보신 분들 경험 듣고 싶어요.', created_at: new Date(Date.now() - 2 * 86400000).toISOString(), recruit_status: null },
    { id: 'cp4', board_type: 'community', author_id: 'u8', author_name: '독학생', topic: 'Q&A', area: '', body: '한양대 일반편입 영어 시간 배분 어떻게 하셨어요?\n35문항 60분이라 독해가 항상 밀려요.', created_at: new Date(Date.now() - 4 * 86400000).toISOString(), recruit_status: null },
    { id: 'lp1', board_type: 'lounge', author_id: 'm1', author_name: '김OO 멘토', topic: '상담 노하우', area: '', body: '첫 상담 전에 학습 리포트를 꼭 보세요\n멘티가 약한 유형을 미리 알고 들어가면 30분이 훨씬 알차요.', created_at: new Date(Date.now() - 6 * 3600000).toISOString(), recruit_status: null },
    { id: 'lp2', board_type: 'lounge', author_id: 'op', author_name: '꼬집 운영진', topic: '공지사항', area: '', body: '12월 정산 일정 안내\n12월 상담료·자료 판매 정산은 1월 5일에 들어가요.', created_at: new Date(Date.now() - 2 * 86400000).toISOString(), recruit_status: null },
    { id: 'bp1', board_type: 'question', author_id: 'u2', author_name: '편입러', area: '논리', subject: 'english', source: '기출 · 한양대 2025', source_page: '', body: '18번에서 although 뒤 빈칸이 왜 부정 방향인지 모르겠어요. 앞 문장이 긍정인데 왜 dismissed가 들어가나요?', image_url: null, image_urls: [], created_at: new Date(Date.now() - 2 * 3600000).toISOString(), is_notice: false },
    { id: 'bp2', board_type: 'question', author_id: 'u3', author_name: '독학생', area: '문법', subject: 'english', source: '교재 · 해커스 문법', source_page: '112', body: 'by the time 절이 과거일 때 주절에 과거완료를 쓰는 이유가 궁금해요.', image_url: null, image_urls: [], created_at: new Date(Date.now() - 26 * 3600000).toISOString(), is_notice: false },
    { id: 'bp3', board_type: 'question', author_id: 'demo', author_name: '신혜', area: '독해', subject: 'english', source: '기출 · 이화여대 2024', source_page: '', body: '26번 주제 찾기에서 마지막 문장을 주제로 잡으면 안 되는 이유가 있을까요?', image_url: null, image_urls: [], created_at: new Date(Date.now() - 50 * 3600000).toISOString(), is_notice: false },
  ],
  board_comments: [
    { id: 'bc1', post_id: 'bp1', author_id: 'ai', author_name: 'AI 멘토', body: 'although는 앞뒤가 반대 방향이에요. 뒤 문장이 실험으로 정확성이 확인됐다(긍정)라서 빈칸은 처음엔 무시당했다(부정)는 뜻이 맞아요.', created_at: new Date(Date.now() - 1.5 * 3600000).toISOString(), parent_id: null, ai_generated: true },
    { id: 'bc2', post_id: 'bp1', author_id: 'm1', author_name: '김OO 멘토', body: '신호어 although를 먼저 표시하고 방향부터 정하면 시간도 줄어요.', created_at: new Date(Date.now() - 1 * 3600000).toISOString(), parent_id: null, ai_generated: false },
  ],
  board_comment_reactions: [],
  notes: [
    { id: 'n1', user_id: 'demo', subject: 'english', area: '독해', type: '빈칸', source: '기출 · 이화여대 2023', source_page: null, problem_text: 'Calculus is (A) different from the mathematics that you have studied previously. Calculus is less static and more (B).\n\n① slightly — static\n② hardly — fixed\n③ utterly — stationary\n④ partly — rigid\n⑤ fundamentally — dynamic', one_line: '빈칸이 주제라면 가장 큰 개념 고르기', causes: ['단어 뜻 몰라서'], fields: { answer_no: '5', my_answer: '3', a1: 'utterly를 완전히로 알고 stationary와 짝이 맞는다고 봤어요.', a2: 'less static and more (B)이므로 B는 dynamic.', review_log: JSON.stringify({ at: '2026-12-05T03:00:00Z', ok: false, qa: [{ q: '이 글의 핵심 소재는?', a: '미적분과 이전 수학의 차이' }], why: [], pick: '3', ai: { good: '방향은 잘 잡았어요.', careful: '', check: '③ stationary가 static과 같은 뜻인지 확인해 보세요.' } }) }, review_count: 2, wrong_count: 1, pass: false, created_at: '2026-12-15T03:00:00Z', image_urls: [] },
    { id: 'n2', user_id: 'demo', subject: 'english', area: '문법', type: '시제', source: '교재 · 해커스 리딩 1200제', source_page: '84', problem_text: 'By the time the committee reached a decision, the funds ____ already been spent.\n\n① has\n② had\n③ have\n④ having', one_line: 'by the time 절이 과거면 주절은 과거완료', causes: ['개념 몰라서'], fields: { answer_no: '2', my_answer: '1' }, review_count: 3, wrong_count: 0, pass: true, created_at: '2026-12-12T03:00:00Z', image_urls: [] },
    { id: 'n3', user_id: 'demo', subject: 'english', area: '논리', type: '역접', source: '기출 · 한양대 2025', source_page: null, problem_text: 'Although the theory was initially dismissed as ______, later experiments confirmed its accuracy.\n\n① rigorous\n② promising\n③ credible\n④ far-fetched', one_line: 'Although 뒤는 주절과 반대 방향', causes: ['신호어 놓침'], fields: { answer_no: '4', my_answer: '2' }, review_count: 1, wrong_count: 1, pass: false, created_at: '2026-12-10T03:00:00Z', image_urls: [] },
    { id: 'n4', user_id: 'demo', subject: 'english', area: '어휘', type: '동의어', source: '인강 · 김영편입 어휘', source_page: null, problem_text: '밑줄 친 mitigate와 뜻이 가장 가까운 것을 고르세요.\nThe new policy is expected to mitigate the impact of rising costs on small businesses.\n\n① alleviate\n② aggravate\n③ anticipate\n④ overlook', one_line: 'mitigate = alleviate, 완화하다', causes: ['단어 뜻 몰라서'], fields: { answer_no: '1', my_pick: '3', my_answer: '3', a1: 'anticipate랑 헷갈려서 예상하다로 골랐어요' }, review_count: 0, wrong_count: 0, pass: false, created_at: '2026-12-08T03:00:00Z', image_urls: [] },
  ],
  chat_rooms: [{ id: 'room1', name: 'DEMO 스터디그룹', kind: 'group', created_at: '2026-12-01T00:00:00Z' }],
  messages: [
    { id: 'ms1', sender_id: 'm1', recipient_id: 'demo', room_student_id: 'demo', room_id: null, body: '안녕하세요! 상담 전에 요즘 공부 루틴 알려 주실 수 있을까요?', created_at: new Date(NOWI - 3600e3).toISOString() },
    { id: 'ms2', sender_id: 'demo', recipient_id: 'm1', room_student_id: 'demo', room_id: null, body: '네, 하루 독해 2지문이랑 단어 100개 보고 있어요.', created_at: new Date(NOWI - 3000e3).toISOString() },
    { id: 'ms3', sender_id: 's2', recipient_id: null, room_student_id: null, room_id: 'room1', body: '오늘 이화 2023 같이 풀어요?', created_at: new Date(NOWI - 7200e3).toISOString() },
  ],
  chat_reads: [],
  exam_question_crops: CROPS,
  exam_scores: [],
  consult_requests: [{ id: 'r1', title: '남은 두 달 공부 방향이 맞는지 모르겠어요', body: '논리 정답률이 60%대에서 안 올라요.\n\n[방식: 화상]', status: 'open', category: '학습방향·슬럼프', chosen_mentor_id: null, created_at: '' }, { id: 'r2', title: '이화여대 텐블랭크 시간 배분', body: '마지막 10문제에서 시간이 모자라요.\n\n[방식: 채팅]', status: 'matched', category: '학교별 전략', chosen_mentor_id: 'demo', created_at: '' }],
  consult_offers: [{ mentor_id: 'm1' }, { mentor_id: 'm2' }],
  ewha_tenblank: [{"year": 2024, "box": [{"w": "curtained", "ko": "(a.) 커튼을 친; 가려진", "no": 1}, {"w": "unhinged", "ko": "(a.) 정신이 불안정한; 이성을 잃은", "no": 2}, {"w": "an inability to", "ko": "(구) ~할 수 없음", "no": 3}, {"w": "outbreak", "ko": "(n.) 발발; 급증", "no": 4}, {"w": "a gift for", "ko": "(구) ~에 대한 재능", "no": 5}, {"w": "an array of", "ko": "(구) 다수의, 다양한", "no": 6}, {"w": "in defense of", "ko": "(구) ~을 옹호하여", "no": 7}, {"w": "digressions", "ko": "(n.) 여담; 주제에서 벗어난 말", "no": 8}, {"w": "bluster", "ko": "(n.) 호통; 허세", "no": 9}, {"w": "curtailed", "ko": "(a.) 축소된, 제한된 (curtail 줄이다)", "no": 10}, {"w": "a smidgeon of", "ko": "(구) 아주 약간의", "no": 11}, {"w": "dichotomies", "ko": "(n.) 이분법; 양분", "no": 12}, {"w": "outcry", "ko": "(n.) 거센 항의, 반발", "no": 13}, {"w": "euphemistic", "ko": "(a.) 완곡한", "no": 14}, {"w": "bewildered", "ko": "(a.) 당황한, 어리둥절한", "no": 15}, {"w": "bedecked", "ko": "(a.) 장식된", "no": 16}, {"w": "luster", "ko": "(n.) 광택; 명성", "no": 17}, {"w": "eugenic", "ko": "(a.) 우생학의", "no": 18}, {"w": "in lieu of", "ko": "(구) ~ 대신에", "no": 19}, {"w": "unearthed", "ko": "(v.) 발굴했다 (unearth)", "no": 20}], "items": [{"ko": "제로웨이스트 운동이 상당 부분 빛을 잃자, 더 많은 단체가 개인이 플라스틱 사용을 줄이기 쉽게 만드는 정책을 추진하기 시작했다.", "no": 41, "clue": "빈칸 앞 lost much of its와 이어지는 '그래서 정책 쪽으로 방향을 바꿨다'는 흐름이 단서야. lose its luster는 '매력/인기를 잃다'라는 덩어리 표현이야.", "trap": "outcry는 lost의 목적어로 어색하고, '항의를 잃었다'는 문맥상 맞지 않아.", "answer": 17, "sentence": "As the zero-waste movement lost much of its _______, more organizations started pushing for policies that make it easier for individuals to reduce their plastic usage.", "collocation": "lose its luster 빛을 잃다, 매력을 잃다"}, {"ko": "시위 허가가 있는데도 기후 활동가들은 수많은 규칙과 제한 때문에 자신들의 활동이 위축되었다고 말한다.", "no": 42, "clue": "Despite permission(허가에도 불구하고)의 대조 + restrictions가 단서야. 규칙과 제한 때문에 활동이 '제한/축소'됐다는 수동 의미야.", "trap": "unhinged는 사람의 상태를 말해서 '활동(work)'에 쓰기 어색해.", "answer": 10, "sentence": "Despite permission to protest, climate activists say their work has been _______ by a slew of rules and restrictions.", "collocation": "be curtailed by ~에 의해 제한되다"}, {"ko": "플라스틱 빨대는 코에 빨대가 박힌 거북이의 영상이 퍼져 큰 항의를 불러일으킨 뒤 환경운동가들의 표적이 되었다.", "no": 43, "clue": "sparked a(n) ___ 의 목적어 자리 + 단수 명사. 영상이 불러일으킨 것은 대중의 '반발'이라 outcry가 맞아.", "trap": "outbreak도 spark와 쓰일 수 있지만 '질병/전쟁 발발' 뉘앙스라 영상의 반응에는 안 맞아.", "answer": 13, "sentence": "Plastic straws became a target for environmentalists after a viral video of a turtle with one lodged in its nose sparked a(n) _______.", "collocation": "spark an outcry 거센 항의를 불러일으키다"}, {"ko": "지역 당국과 협력해 온 저명한 다국적 고고학 팀이 청동기 시대로 거슬러 올라가는 유물 무더기를 발굴했다.", "no": 44, "clue": "주어가 archaeologists이고 목적어가 a trove of artifacts라서 과거형 타동사가 필요해. '유물을 발굴하다'는 unearth야.", "trap": "curtailed도 과거분사지만 유물과는 의미가 안 통해.", "answer": 20, "sentence": "Working alongside local authorities, the celebrated multinational team of archaeologists _______ a trove of artifacts dating back to the Bronze Age.", "collocation": "unearth a trove of artifacts 유물을 발굴하다"}, {"ko": "학생이 제멋대로 한 행동을 변명하는 것에 어리둥절해진 교무 담당자는 당황한 채 서 있었다.", "no": 45, "clue": "앞의 Perplexed(당혹한)와 같은 감정이 이어져. stood 뒤 보어 자리에 형용사가 와야 하니 bewildered야.", "trap": "unhinged는 '이성을 잃은'이라 차분히 서 있는 상황과 안 맞아.", "answer": 15, "sentence": "Perplexed by the student’s justification of his unruly conduct, the school administrator stood _______.", "collocation": "stand bewildered 어리둥절해 서 있다"}, {"ko": "감정에 관한 가장 강력하고 역사가 오래된 믿음 중 일부는 성별의 이분법과 연관되어 있는데, 어떤 정신 상태는 여성과, 다른 것은 남성과 더 연결 짓는다.", "no": 46, "clue": "뒤의 '어떤 건 여성, 어떤 건 남성에 연결'이라는 부연이 둘로 나누는 구도, 즉 이분법이야. 전치사 of 뒤 복수 명사 자리야.", "trap": "digressions는 '여담'이라 성별을 둘로 가르는 설명과 안 맞아.", "answer": 12, "sentence": "Some of the most powerful and historically ancient beliefs about emotions are connected with _______ of gender, associating some mental states more with women, and others with men.", "collocation": "dichotomies of gender 성별의 이분법"}, {"ko": "생태비평과 환경인문학은 지난 20년간 인문학과 질적 사회과학 전반에 등장한 다양한 새 학제 분야를 이루고 있다.", "no": 47, "clue": "뒤에 복수 명사 new interdisciplinary areas가 바로 오므로 '수량/다양성 표현' an array of가 들어가야 해.", "trap": "a smidgeon of는 '아주 조금'이라 복수 명사 areas와 의미·수 모두 안 맞아.", "answer": 6, "sentence": "Ecocriticism and the environmental humanities form _______ new interdisciplinary areas that have emerged across the humanities and qualitative social sciences over the last two decades.", "collocation": "an array of 다양한 ~, 일련의 ~"}, {"ko": "스타 강사가 아파서 쓰러지자, 학원은 라이브 수업 대신 녹화 영상을 제공했다.", "no": 48, "clue": "recordings와 live sessions를 '대체' 관계로 잇는 표현이 필요해. in lieu of = instead of야.", "trap": "in defense of는 '옹호'라 대체의 뜻이 아니야.", "answer": 19, "sentence": "When the star lecturer fell ill, the academy offered recordings _______ live sessions.", "collocation": "in lieu of ~ 대신에"}, {"ko": "노련한 고객은 대리인의 교묘하게 완곡한 표현을 간파하고 제안을 거절했다.", "no": 49, "clue": "artfully와 language를 꾸미는 형용사이고, 속뜻을 숨기려는 말 = 완곡한(euphemistic)이야. saw through(간파했다)가 근거야.", "trap": "bewildered는 사람의 감정이라 language를 꾸미지 못해.", "answer": 14, "sentence": "The shrewd client saw through the agent’s artfully _______ language and turned down the offer.", "collocation": "euphemistic language 완곡한 표현"}, {"ko": "마술사 지망생은 손재주에 타고난 재능을 보였지만, 무대 위 태도는 아쉬운 점이 많았다.", "no": 50, "clue": "though 이하의 대조(태도는 별로)가 단서야. legerdemain(손기술) 앞에 '재능'이 와야 해서 a gift for가 맞아.", "trap": "an inability to는 대조 구조 자체는 비슷하지만 뒤에 명사만 오면 '손재주를 못한다'는 뜻이 돼 though 이하와 이어지지 않아(또 to 뒤엔 동사원형).", "answer": 5, "sentence": "The would-be magician demonstrated _______ legerdemain, though his on-stage demeanor left much to be desired.", "collocation": "have a gift for ~에 재능이 있다"}]}],
  vocabulary: [{ id: 'v1', user_id: 'demo', en: 'ambiguous', ko: '모호한, 애매한', folder_id: 'f1', learned: false, attempt_count: 0, wrong_count: 0, created_at: new Date(Date.now() - 3 * 86400000).toISOString(), reviewed_at: null, example: 'The instructions were ambiguous.', enriched: false, group_code: null },
    { id: 'v2', user_id: 'demo', en: 'remission', ko: '완화, 경감', folder_id: 'f1', learned: false, attempt_count: 2, wrong_count: 1, created_at: new Date(Date.now() - 2 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v3', user_id: 'demo', en: 'static', ko: '정체된, 변화 없는', folder_id: 'f1', learned: false, attempt_count: 0, wrong_count: 0, created_at: new Date(Date.now() - 1 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v4', user_id: 'demo', en: 'fortuitous', ko: '뜻밖의, 우연한', folder_id: 'f1', learned: true, attempt_count: 3, wrong_count: 0, created_at: new Date(Date.now() - 9 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v5', user_id: 'demo', en: 'resilient', ko: '회복력 있는', folder_id: 'f1a', learned: true, attempt_count: 2, wrong_count: 0, created_at: new Date(Date.now() - 8 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v6', user_id: 'demo', en: 'ubiquitous', ko: '', folder_id: 'f1', learned: false, attempt_count: 0, wrong_count: 0, created_at: new Date(Date.now() - 0 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v7', user_id: 'demo', en: 'candid', ko: '솔직한', folder_id: 'f2', learned: false, attempt_count: 1, wrong_count: 1, created_at: new Date(Date.now() - 4 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'v8', user_id: 'demo', en: 'scrutinize', ko: '면밀히 조사하다', folder_id: null, learned: false, attempt_count: 0, wrong_count: 0, created_at: new Date(Date.now() - 5 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null }, { id: 'x1', user_id: 'demo', en: 'abate', ko: '줄이다', folder_id: 'd1', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 1 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x2', user_id: 'demo', en: 'aberrant', ko: '일탈적인', folder_id: 'd1', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 2 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x3', user_id: 'demo', en: 'abhor', ko: '혐오하다', folder_id: 'd1', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 3 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x4', user_id: 'demo', en: 'abject', ko: '비참한', folder_id: 'd1', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 4 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x5', user_id: 'demo', en: 'abjure', ko: '버리다', folder_id: 'd1', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 5 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x6', user_id: 'demo', en: 'abate2', ko: '줄이다', folder_id: 'd2', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 6 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x7', user_id: 'demo', en: 'aberrant2', ko: '일탈적인', folder_id: 'd2', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 7 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x8', user_id: 'demo', en: 'abhor2', ko: '혐오하다', folder_id: 'd2', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 8 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x9', user_id: 'demo', en: 'abject2', ko: '비참한', folder_id: 'd2', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 9 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x10', user_id: 'demo', en: 'abjure2', ko: '버리다', folder_id: 'd2', learned: true, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 10 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x11', user_id: 'demo', en: 'abate3', ko: '줄이다', folder_id: 'd3', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 11 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x12', user_id: 'demo', en: 'aberrant3', ko: '일탈적인', folder_id: 'd3', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 12 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x13', user_id: 'demo', en: 'abhor3', ko: '혐오하다', folder_id: 'd3', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 13 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x14', user_id: 'demo', en: 'abject3', ko: '비참한', folder_id: 'd3', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 14 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x15', user_id: 'demo', en: 'abjure3', ko: '버리다', folder_id: 'd3', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 15 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x16', user_id: 'demo', en: 'abate4', ko: '줄이다', folder_id: 'd4', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 16 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x17', user_id: 'demo', en: 'aberrant4', ko: '일탈적인', folder_id: 'd4', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 17 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x18', user_id: 'demo', en: 'abhor4', ko: '혐오하다', folder_id: 'd4', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 18 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x19', user_id: 'demo', en: 'abject4', ko: '비참한', folder_id: 'd4', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 19 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null },
    { id: 'x20', user_id: 'demo', en: 'abjure4', ko: '버리다', folder_id: 'd4', learned: false, attempt_count: 1, wrong_count: 0, created_at: new Date(Date.now() - 20 * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null }],
  vocab_folders: [{ id: 'f1', name: '논리 301', user_id: 'demo', parent_id: null, sort_order: 0 }, { id: 'f1a', name: 'Day 1', user_id: 'demo', parent_id: 'f1', sort_order: 0 }, { id: 'f2', name: 'MVP 보카', user_id: 'demo', parent_id: null, sort_order: 1 }, { id: 'd1', name: 'Day 1', user_id: 'demo', parent_id: 'f2', sort_order: 0 }, { id: 'd2', name: 'Day 2', user_id: 'demo', parent_id: 'f2', sort_order: 1 }, { id: 'd3', name: 'Day 3', user_id: 'demo', parent_id: 'f2', sort_order: 2 }, { id: 'd4', name: 'Day 4', user_id: 'demo', parent_id: 'f2', sort_order: 3 }, { id: 'd5', name: 'Day 5', user_id: 'demo', parent_id: 'f2', sort_order: 4 }, { id: 'd6', name: 'Day 6', user_id: 'demo', parent_id: 'f2', sort_order: 5 }, { id: 'd7', name: 'Day 7', user_id: 'demo', parent_id: 'f2', sort_order: 6 }, { id: 'd8', name: 'Day 8', user_id: 'demo', parent_id: 'f2', sort_order: 7 }, { id: 'd9', name: 'Day 9', user_id: 'demo', parent_id: 'f2', sort_order: 8 }, { id: 'd10', name: 'Day 10', user_id: 'demo', parent_id: 'f2', sort_order: 9 }, { id: 'd11', name: 'Day 11', user_id: 'demo', parent_id: 'f2', sort_order: 10 }, { id: 'd12', name: 'Day 12', user_id: 'demo', parent_id: 'f2', sort_order: 11 }, { id: 'f3', name: '오답노트 단어', user_id: 'demo', parent_id: null, sort_order: 2 }],
  vocab_quiz_sessions: [{ id: 'q1', total: 5, words: [{ id: 'v1', en: 'ambiguous', ko: '모호한, 애매한' }, { id: 'v2', en: 'remission', ko: '완화, 경감' }, { id: 'v4', en: 'fortuitous', ko: '뜻밖의, 우연한' }, { id: 'v5', en: 'resilient', ko: '회복력 있는' }, { id: 'v7', en: 'candid', ko: '솔직한' }], results: { v1: false, v2: true, v4: true, v5: true }, created_at: new Date(Date.now() - 2 * 86400000).toISOString() }],
  vocab_hidden_folders: [], vocab_excluded: [], vocab_progress: [], group_memberships: [], word_mnemonics: [],
  // 미리보기 전용: 구문 복습장 예시 문장 (실제 앱은 사용자가 넣은 문장)
  sentences: ([
    ['What matters is not how much you read but how carefully you read it.', '중요한 것은 얼마나 많이 읽느냐가 아니라 얼마나 꼼꼼히 읽느냐이다.'],
    ['Had it not been for her advice, I would have given up long ago.', '그녀의 조언이 없었다면 나는 오래전에 포기했을 것이다.'],
    ['The more you practice, the more natural the structure becomes.', '연습할수록 그 구조는 더 자연스러워진다.'],
    ['It was not until the results came out that he realized his mistake.', '결과가 나오고 나서야 그는 자신의 실수를 깨달았다.'],
    ['Little did they know that the policy would change everything.', '그 정책이 모든 것을 바꿀 줄은 그들은 전혀 몰랐다.'],
    ['Not only did the theory explain the data, but it also predicted new results.', '그 이론은 데이터를 설명했을 뿐 아니라 새로운 결과도 예측했다.'],
    ['Those who fail to learn from history are doomed to repeat it.', '역사에서 배우지 못하는 사람들은 그것을 되풀이하게 된다.'],
    ['So complex was the problem that no one could solve it quickly.', '문제가 너무 복잡해서 아무도 빨리 풀 수 없었다.'],
    ['The book, which was published last year, has already been translated into ten languages.', '작년에 출간된 그 책은 이미 10개 언어로 번역되었다.'],
    ['Whether the plan succeeds depends largely on public support.', '그 계획이 성공할지는 주로 대중의 지지에 달려 있다.'],
  ] as [string, string][]).map(([sentence, translation], i) => ({ id: `s${i + 1}`, user_id: 'demo', sentence, translation, structure: '', grammar: '', vocab: '', analyzed: false, learned: false, exam_id: null, created_at: new Date(Date.now() - (i + 1) * 86400000).toISOString(), reviewed_at: null })),
  user_points: { points: 1500 },
  profiles: [{ id: 'demo', name: '신혜', is_operator: true, group_code: 'DEMO', role: 'student', target_school: '한양대학교 영어영문학과' }, { id: 'm1', name: '김OO', role: 'mentor', group_code: 'DEMO', admit_school: '한양대' }, { id: 's2', name: '박지윤', role: 'student', group_code: 'DEMO' }],
  mentor_payouts: [{ id: 'p1', amount: 7740, gross: 10000, paid_at: '2026-11-30T00:00:00Z', memo: '자료 2건' }],
  market_items: [
    { id: 'i1', seller_id: 'm1', title: '한양대 영어 핵심 어휘 1200', description: '기출 10개년에서 뽑은 빈출 어휘 · 동의어·반의어 · 예문', category: '어휘', school: '한양대', price: 9900, file_path: 'm1/a.pdf', file_name: 'a.pdf', file_size: 2400000, status: 'on_sale', reject_reason: null, sales_count: 128, rating_sum: 152, rating_count: 31, created_at: '2026-11-20T00:00:00Z' },
    { id: 'i2', seller_id: 'm2', title: '이화여대 텐블랭크 오답 정리', description: '3개년 텐블랭크에서 많이 틀리는 보기 정리', category: '오답노트', school: '이화여대', price: 0, file_path: 'm2/b.pdf', file_name: 'b.pdf', file_size: 820000, status: 'on_sale', reject_reason: null, sales_count: 57, rating_sum: 0, rating_count: 0, created_at: '2026-12-02T00:00:00Z' },
    { id: 'i3', seller_id: 'm1', title: '면접 기출 질문 모음 (한양대)', description: '', category: '면접·서류', school: '한양대', price: 4900, file_path: 'm1/c.pdf', file_name: 'c.pdf', file_size: 400000, status: 'review', reject_reason: null, sales_count: 0, rating_sum: 0, rating_count: 0, created_at: '2026-12-04T00:00:00Z' },
  ],
  market_reviews: [{ buyer_id: 'x1', rating: 5, body: '단어만 외웠는데 빈칸 정답률이 올랐어요', created_at: '' }, { buyer_id: 'x2', rating: 4, body: '예문이 실제 기출이라 좋아요', created_at: '' }],
  market_purchases: [{ item_id: 'i2', created_at: '2026-12-03T00:00:00Z', opened_at: null, market_items: { title: '이화여대 텐블랭크 오답 정리', seller_id: 'm2', file_path: 'm2/b.pdf', file_size: 820000 } }],

  assignments: [{ id: 'a', title: '독해 인강 Day 12 · 3강', detail: '김영 독해 올인원', due_date: T, done: false, kind: 'lecture', status: null, progress: null }, { id: 'b', title: '한양대 2024 기출 1세트', detail: '40문항 풀고 채점', due_date: T, done: false, kind: 'exam', status: null, progress: null }, { id: 'c', title: '문법 강의 2강', detail: null, due_date: T, done: true, kind: 'lecture', status: null, progress: null }, { id: 'd', title: '단어 Day 11', detail: null, due_date: D(-1), done: true, kind: 'custom', status: null, progress: null }, { id: 'e', title: '단어 Day 10', detail: null, due_date: D(-2), done: false, kind: 'custom', status: 'partial', progress: null }],
  admissions: [{ exam_date: '2027-01-24' }],
  my_exams: [{ id: 'x1', user_id: 'demo', school: '이화여대', year: '2024', subject: 'english', track: '공통', exam_type: '일반', title: '이화여대 2024 영어', num_q: 50, choices: 5, my_answers: [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 6, 10, 13, 20, 15, 12, 6, 19, 14, 5], answer_key: [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 17, 10, 13, 20, 15, 12, 6, 19, 14, 5], wrong_q: [41], correct: 49, total: 50, score: 49, total_score: 50, answer_file: '[]', created_at: '2026-12-05T03:00:00Z', graded_at: '2026-12-05T03:00:00Z' }],
  exam_type_profiles: [
    { school: '이화여대', subject: 'english', type_ratio: null, type_counts: { 어휘: 10, 어법: 10, 논리: 10, 독해: 20 }, track: null, year: 2024, total_questions: 50, time_minutes: 70, confidence: 'high' },
    { school: '이화여대', subject: 'english', type_ratio: null, type_counts: { 어휘: 10, 어법: 10, 논리: 12, 독해: 18 }, track: null, year: 2023, total_questions: 50, time_minutes: 70, confidence: 'high' },
    { school: '이화여대', subject: 'english', type_ratio: null, type_counts: { 어휘: 10, 어법: 9, 논리: 11, 독해: 20 }, track: null, year: 2022, total_questions: 50, time_minutes: 70, confidence: 'high' },
  ],
  exam_style_profiles: [{ school: '이화여대', subject: 'english', profile: '(미리보기 예시) 어휘는 텐블랭크 보기 상자에서 고르고, 독해는 긴 지문 한 개에 여러 문항이 붙어요.', years: '2022~2024' }],
  exam_bank: [{ id: 'b1', school: '한양대', year: '2025', track: '인문', area: null, answer_key: [3,1,4,2,5,1,3,2,4,4,1,5,2,3,3,1,4,2,5,2,1,3,4,4,2,5,1,3,2,4,1,5,3,2,4] }],
  consult_payments: new URLSearchParams(location.search).get('pay') ? { status: new URLSearchParams(location.search).get('pay'), amount: 10000 } : null,
};
const defaultProfile = SEED.profiles.find((row: any) => row.id === 'demo');
Object.assign(defaultProfile, { study_mode: '인강·독학', admit_school: '한양대', admit_dept: '영어영문학과' });
for (const row of SEED.mentor_payouts) row.mentor_id = 'demo';
for (const row of SEED.vocab_quiz_sessions) row.user_id = 'demo';
for (const row of SEED.exam_bank) Object.assign(row, { subject: 'english', answer_source: 'official', uploader_id: null });
SEED.exam_bank.push({ ...SEED.exam_bank[0], id: 'b2', year: '2024' });
for (const row of SEED.admissions) Object.assign(row, { school: defaultProfile.target_school, confirmed: true, year: 2027 });
for (const row of SEED.market_reviews) row.item_id = 'i1';
for (const row of SEED.board_posts) if (row.board_type === 'community') row.source ??= '한양대';
SEED.consult_payments = SEED.consult_payments ? [{ ...SEED.consult_payments, request_id: 'r2' }] : [];
SEED.consult_offers = SEED.consult_offers.map((row: any) => ({ ...row, request_id: 'r1' }));
// ── 미리보기 전용 (12.21): 운영진 가입한 멘토 · 멘토 상담 내역 · 멤버 학습현황 · 유입·다운로드 ──
{
  const H = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
  const S: any = SEED;
  const add = (t: string, rows: any[]) => { S[t] ||= []; for (const r of rows) if (!r.id || !S[t].some((x: any) => x.id === r.id)) S[t].push(r); };
  add('profiles', [
    { id: 'm2', name: '박OO', role: 'mentor', is_operator: false, consult_open: true, school: '이화여대', department: '영어영문학과', created_at: H(40), mentor_intro: '(미리보기 예시) 텐블랭크·논리 위주로 알려 드려요', mentor_topics: ['학교별 전략', '논리'], mentor_style_tags: ['꼼꼼한 피드백'], mentor_available: '평일 저녁', study_months: 10, base_level: '토익 700' },
    { id: 'm3', name: '이OO', role: 'mentor', is_operator: false, consult_open: false, school: '중앙대', department: '경영학부', created_at: H(2) },
    { id: 'm4', name: '최OO', role: 'mentor', is_operator: false, consult_open: true, school: '', department: '', created_at: H(1) },
    { id: 's3', name: '김민서', role: 'student', group_code: 'DEMO', created_at: H(60) },
  ]);
  const m1 = S.profiles.find((p: any) => p.id === 'm1');
  if (m1) Object.assign(m1, { is_operator: true, consult_open: true, school: '한양대', department: '영어영문학과', created_at: H(150), mentor_intro: '(미리보기 예시) 인강 독학으로 합격했어요. 계획 짜기를 같이 해요', mentor_topics: ['학습 방향', '독해'], mentor_style_tags: ['현실 조언'], mentor_available: '주말 오후', study_months: 12, base_level: '토익 600' });
  S.mentor_verifications = [
    { mentor_id: 'demo', status: 'approved', reject_reason: null, created_at: H(30), school_dept: '홍익대 경영학과', admit_year: 2025, admission_type: '일반편입', prev_school_type: '지방 4년제', doc_path: 'demo/doc.jpg', reviewed_at: H(29) },
    { mentor_id: 'm1', status: 'approved', reject_reason: null, created_at: H(140), school_dept: '한양대 영어영문학과', admit_year: 2025, admission_type: '일반편입', prev_school_type: '수도권 4년제', doc_path: 'm1/doc.jpg', reviewed_at: H(139) },
    { mentor_id: 'm2', status: 'approved', reject_reason: null, created_at: H(38), school_dept: '이화여대 영어영문학과', admit_year: 2026, admission_type: '학사편입', prev_school_type: '전문대', doc_path: 'm2/doc.jpg', reviewed_at: H(37) },
    { mentor_id: 'm3', status: 'pending', reject_reason: null, created_at: H(1), school_dept: '중앙대 경영학부', admit_year: 2026, admission_type: '일반편입', prev_school_type: '학점은행제', doc_path: 'm3/doc.jpg', reviewed_at: null },
  ];
  const r1 = S.consult_requests.find((r: any) => r.id === 'r1'); if (r1 && !r1.created_at) r1.created_at = H(1);
  const r2 = S.consult_requests.find((r: any) => r.id === 'r2'); if (r2) Object.assign(r2, { student_id: r2.student_id || 's2', created_at: r2.created_at || H(3), chosen_at: r2.chosen_at || H(2) });
  add('consult_requests', [
    { id: 'r3', title: '편입 할지말지 고민이에요', body: '전적대 3학년인데 지금 시작해도 늦지 않을까요? 하루 공부 시간을 얼마나 잡아야 할지 모르겠어요.\n\n[방식: 화상]', status: 'done', category: '학습 방향', chosen_mentor_id: 'demo', student_id: 's2', room_id: 'croom1', created_at: H(18), chosen_at: H(17), done_at: H(15) },
    { id: 'r4', title: '한양대 논리 시간 배분', body: '논리 12문제를 20분 안에 못 풀어요.\n\n[방식: 채팅]', status: 'done', category: '학교별 전략', chosen_mentor_id: 'demo', student_id: 's3', room_id: null, created_at: H(30), chosen_at: H(29), done_at: H(27) },
  ]);
  add('chat_rooms', [{ id: 'croom1', kind: 'consult', name: '상담방' }]);
  add('messages', [
    { id: 'cm1', sender_id: 'op', recipient_id: null, room_student_id: null, room_id: 'croom1', body: '상담방이 열렸어요. 편하게 이야기 나눠 주세요.', created_at: H(17) },
    { id: 'cm2', sender_id: 's2', recipient_id: null, room_student_id: null, room_id: 'croom1', body: '안녕하세요! 상담 전에 제 공부 기록 먼저 보셔도 돼요.', created_at: H(16.9) },
    { id: 'cm3', sender_id: 'demo', recipient_id: null, room_student_id: null, room_id: 'croom1', body: '네, 오답노트 보니 논리에서 역접 신호를 자주 놓치시네요. 화요일 저녁 8시 어떠세요?', created_at: H(16.8) },
    { id: 'cm5', sender_id: 's2', recipient_id: null, room_student_id: null, room_id: 'croom1', body: '감사합니다! 말씀하신 대로 하루 4시간부터 시작해 볼게요.', created_at: H(15.1) },
  ]);
  S.chat_members = [...(S.chat_members || []), { room_id: 'croom1', user_id: 'demo' }, { room_id: 'croom1', user_id: 's2' }];
  S.consult_reviews = [...(S.consult_reviews || []), { request_id: 'r3', mentor_id: 'demo', student_id: 's2', rating: 5, comment: '현실적인 계획을 같이 짜 주셔서 마음이 놓였어요.', created_at: H(15) }];
  const sn = (S.notes || []).filter((x: any) => x.user_id === 'demo' && x.one_line).slice(0, 2);
  S.learning_reports = [...(S.learning_reports || []), { id: 'lr1', consult_request_id: 'r2', student_id: 's2', mentor_id: 'demo', generated_at: H(0.2), payload: { summary: '(미리보기 예시) 논리·독해에서 신호어를 놓치는 오답이 많아요.', profile: { name: '박지윤', study_mode: '인강·독학', dday: 34, target: '한양대 영어영문' }, kpi: { latest_score: 69, acc_first: 58, acc_last: 69, acc_n: 3 }, gichul_notes: { by_area: { 논리: 3, 독해: 2, 문법: 1 }, top_causes: [{ cause: '신호어 놓침', count: 3 }, { cause: '단어 뜻 몰라서', count: 2 }] }, recent_notes: sn.map((x: any) => ({ title: x.source || '오답노트', area: x.area, one_line: String(x.one_line).slice(0, 200) })) } }];
  add('notes', (S.notes || []).filter((x: any) => x.user_id === 'demo').slice(0, 6).map((n: any, i: number) => ({ ...n, id: 'sn' + i, user_id: 's2', created_at: H(i * 2 + 1) })));
  add('my_exams', [
    { id: 'sx1', user_id: 's2', school: '한양대', year: '2025', subject: 'english', track: '인문', title: '한양대 2025 영어', correct: 24, total: 35, score: 69, total_score: 69, wrong_q: [3, 7, 12, 15, 18, 21, 22, 26, 29, 31, 34], created_at: H(4), solve_minutes: 58, area_map: null },
    { id: 'sx2', user_id: 's2', school: '이화여대', year: '2024', subject: 'english', track: '공통', title: '이화여대 2024 영어', correct: 31, total: 50, score: 62, total_score: 62, wrong_q: [2, 5, 9, 11, 14, 16, 20, 23, 27, 30, 33, 36, 38, 41, 44, 46, 47, 49, 50], created_at: H(9), solve_minutes: 70, area_map: null },
  ]);
  add('vocabulary', (S.vocabulary || []).filter((v: any) => v.user_id === 'demo').slice(0, 12).map((v: any, i: number) => ({ ...v, id: 'sv' + i, user_id: 's2', learned: i % 3 === 0, wrong_count: i % 4 })));
  add('grammar_points', [{ id: 'g1', user_id: 's2', title: '도치 · 부정어 문두', topic: '도치', unit: '특수구문', learned: true, created_at: H(5) }, { id: 'g2', user_id: 's2', title: '수일치 · each of + 복수명사', topic: '수일치', unit: '주어-동사', learned: false, created_at: H(8) }]);
  for (const it of S.market_items || []) it.download_count ??= it.price === 0 ? 63 : 12;
  // 미리보기: 예전 방식 '📚 기출 단어장' 서재 안 학교 폴더(단어장에서는 맨 위 폴더처럼 보여요) + 이화 텐블랭크 폴더
  S.vocab_folders = [...S.vocab_folders, { id: 'fx', name: '📚 기출 단어장', user_id: 'demo', parent_id: null, sort_order: 9 }, { id: 'fx1', name: '중앙대', user_id: 'demo', parent_id: 'fx', sort_order: 0 }, { id: 'fe', name: '이화 텐블랭크', user_id: 'demo', parent_id: null, sort_order: 3 }];
  S.vocabulary = [...S.vocabulary, ...([['obfuscate', '흐리게 하다', 'fx1'], ['ostensible', '표면상의', 'fx1'], ['pernicious', '해로운', 'fx1'], ['laconic', '말수가 적은', 'fe'], ['venerate', '존경하다', 'fe']] as const).map(([en, ko, folder_id], i) => ({ id: `xv${i}`, user_id: 'demo', en, ko, folder_id, learned: false, attempt_count: 0, wrong_count: 0, created_at: new Date(Date.now() - (30 + i) * 86400000).toISOString(), reviewed_at: null, example: '', enriched: false, group_code: null }))];
  S.market_downloads = [
    { item_id: 'i2', user_id: null, visitor: 'v1', channel: 'guest', ref: 'ig_dm', src: 'instagram', file_name: 'b.pdf', created_at: H(0.05) },
    { item_id: 'i2', user_id: null, visitor: 'v2', channel: 'guest', ref: 'ig', src: 'threads', file_name: 'b.pdf', created_at: H(0.3) },
    { item_id: 'i2', user_id: 's2', visitor: null, channel: 'app', ref: null, src: 'web', file_name: 'b.pdf', created_at: H(1.2) },
    { item_id: 'i1', user_id: 's3', visitor: null, channel: 'app', ref: null, src: 'kakao', file_name: 'a.pdf', created_at: H(3) },
  ];
}
const store = createStore(SEED);
const DATA = store.data;
async function localRpc(n: string, args: any = {}) {
  if (n === 'market_request_transfer' || n === 'market_claim_free') {
    const { data: previous } = await store.query('market_purchases').select('*').match({ buyer_id: 'demo', item_id: args.p_item }).neq('status', 'canceled').maybeSingle();
    if (previous) return res(previous.status === 'active' ? 'owned' : 'pending');
    const status = n === 'market_claim_free' ? 'active' : 'pending';
    const result = await store.query('market_purchases').insert({ item_id: args.p_item, buyer_id: 'demo', status, depositor: args.p_depositor });
    return result.error ? result : res(status === 'active' ? 'ok' : 'pending');
  }
  if (n === 'market_mark_opened') return store.query('market_purchases').update({ opened_at: new Date().toISOString() }).match({ buyer_id: 'demo', item_id: args.p_item });
  if (n === 'consult_request_transfer') {
    const result = await store.query('consult_payments').upsert({ request_id: args.p_req, student_id: 'demo', status: 'pending', depositor: args.p_depositor, amount: 10000 });
    return result.error ? result : res('pending');
  }
  if (n === 'market_confirm_transfer' || n === 'consult_confirm_transfer') {
    const market = n.startsWith('market');
    return store.query(market ? 'market_purchases' : 'consult_payments').update({ status: args.p_ok ? (market ? 'active' : 'paid') : 'canceled', confirmed_at: new Date().toISOString() }).eq('id', market ? args.p_purchase : args.p_id);
  }
  if (n === 'group_members_public') return res(store.rows('profiles'));
  if (n === 'bookmark_counts') return res([]);
  if (n === 'spend_points' || n === 'award_review_points' || n === 'award_mission') {
    const row = store.rows('user_points').find((r) => r.user_id === 'demo');
    const amount = n === 'spend_points' ? -Number(args.p_amount || 0) : Number(args.p_delta || 1);
    const points = Math.max(0, (row?.points ?? 0) + amount);
    await store.query('user_points').upsert({ user_id: 'demo', points }, { onConflict: 'user_id' });
    return res(points);
  }
  if (n === 'vocab_existing_en_keys') {
    const keys = new Set(store.rows('vocabulary').map((row) => String(row.en).trim().toLowerCase()));
    return res((args.p_keys || []).filter((key: string) => keys.has(key)));
  }
  if (n === 'market_item_remove' || n === 'market_item_relist') {
    const response = await store.query('market_items').update({ status: n === 'market_item_remove' ? 'removed' : 'on_sale' }).eq('id', args.p_item);
    return response.error ? response : res('ok');
  }
  if (n === 'market_review') {
    const response = await store.query('market_reviews').upsert({ item_id: args.p_item, buyer_id: 'demo', rating: args.p_rating, body: args.p_body }, { onConflict: 'item_id,buyer_id' });
    return response.error ? response : res('ok');
  }
  if (n === 'market_guest_pending') return res([]);
  if (n === 'market_pending_transfers') return res(store.rows('market_purchases').filter((p) => p.status === 'pending').map((p) => ({ ...p, buyer_name: store.rows('profiles')[0]?.name, item_title: store.rows('market_items').find((it) => it.id === p.item_id)?.title, price: store.rows('market_items').find((it) => it.id === p.item_id)?.price })));
  if (n === 'consult_pending_transfers') return res(store.rows('consult_payments').filter((p) => p.status === 'pending').map((p) => ({ ...p, student_name: store.rows('profiles')[0]?.name, title: store.rows('consult_requests').find((req) => req.id === p.request_id)?.title })));
  const result = await supabase.__rpc(n, args);
  if (n === 'get_mentor_cards' && Array.isArray(args.mentor_ids) && args.mentor_ids.length) result.data = result.data.filter((row: any) => args.mentor_ids.includes(row.mentor_id));
  return result;
}
// 미리보기 전용: 예문퀴즈·'이것도 알자'의 예문 만들기(enrich-vocab) 응답 흉내
const MOCK_EX: Record<string, [string, string]> = {
  abate: ['The storm finally began to {w} after midnight.', '폭풍은 자정이 지나서야 마침내 잦아들기 시작했다.'],
  aberrant: ['His {w} behavior worried his teachers.', '그의 일탈적인 행동은 선생님들을 걱정시켰다.'],
  abject: ['They lived in {w} poverty for years.', '그들은 수년간 비참한 가난 속에 살았다.'],
  abhor: ['Most people {w} violence of any kind.', '대부분의 사람들은 어떤 폭력이든 혐오한다.'],
  abjure: ['He was forced to {w} his former beliefs.', '그는 예전 신념을 버리도록 강요받았다.'],
  remission: ['The patient has been in {w} for two years.', '그 환자는 2년째 증상이 완화된 상태다.'],
  static: ['Wages have remained {w} despite rising prices.', '물가가 올랐는데도 임금은 제자리에 머물러 있다.'],
  fortuitous: ['Their meeting was purely {w}.', '그들의 만남은 순전히 우연이었다.'],
  resilient: ['Children are often more {w} than adults.', '아이들은 어른보다 회복력이 강한 경우가 많다.'],
  ubiquitous: ['Smartphones have become {w} in modern life.', '스마트폰은 현대 생활 어디에나 있게 되었다.'],
  candid: ['She gave a {w} answer about her mistakes.', '그녀는 자신의 실수에 대해 솔직하게 답했다.'],
  scrutinize: ['Experts will {w} the data carefully.', '전문가들이 그 자료를 면밀히 조사할 것이다.'],
};
function mockEnrich(row: any) {
  const base = String(row.en).toLowerCase().replace(/\d+$/, '');
  const t = MOCK_EX[base];
  const example = t ? `${t[0].replace('{w}', row.en)} (${t[1]})` : `This sentence shows how to use ${row.en} in context. (미리보기 예시 · ${row.ko || row.en})`;
  return { example, enriched: true };
}
export const supabase: any = {
  from: store.query,
  __profile: () => store.rows('profiles').find((row) => row.id === 'demo'),
  channel: store.channel,
  removeChannel: (channel: any) => channel?.unsubscribe(),
  rpc: (n: string, args?: any) => { const pr: any = localRpc(n, args); pr.range = (a: number, b: number) => { const q: any = pr.then((r: any) => ({ ...r, data: Array.isArray(r.data) ? r.data.slice(a, b + 1) : r.data })); return q; }; return pr; },
  rpc0x: 0,
  __rpc: (n: string, args?: any) => Promise.resolve(res(n === 'market_request_list' ? [{ id: 'r1', category: '독해', title: '중앙대 독해 지문 구조 정리', body: '중앙대 기출 독해 지문을 문단별로 구조 정리한 자료가 있으면 좋겠어요.', school: '중앙대', status: 'open', created_at: new Date(Date.now() - 5 * 3600000).toISOString(), mine: false, vote_count: 12, my_vote: true, items: [], my_item: false }, { id: 'r2', category: '면접', title: '성균관대 편입 면접 기출 질문', body: null, school: '성균관대', status: 'fulfilled', created_at: new Date(Date.now() - 3 * 86400000).toISOString(), mine: true, vote_count: 7, my_vote: false, items: [{ id: 'i9', title: '성균관대 면접 질문 모음' }], my_item: false }, { id: 'r3', category: '어휘', title: '이화여대 텐블랭크 보기 단어 Day별 정리', body: '연도별로 나눠서 외울 수 있게요.', school: '이화여대', status: 'open', created_at: new Date(Date.now() - 6 * 86400000).toISOString(), mine: false, vote_count: 4, my_vote: false, items: [], my_item: false }] : n === 'exam_vocab_pack' ? [{ word: 'mitigate', pos: 'v', ko: '완화하다', year: 2025, tracks: '인문', is_answer: true, example: 'Measures to mitigate the effects of noise.', collocations: 'mitigate the impact', synonyms: 'alleviate, ease', antonyms: 'aggravate', derivatives: 'mitigation' },{ word: 'ubiquitous', pos: 'a', ko: '어디에나 있는', year: 2025, tracks: '인문', is_answer: false, example: 'Smartphones are ubiquitous today.', collocations: 'ubiquitous presence', synonyms: 'omnipresent, pervasive', antonyms: 'rare, scarce', derivatives: 'ubiquity' },{ word: 'candid', pos: 'a', ko: '솔직한', year: 2025, tracks: '인문', is_answer: true, example: 'She gave a candid answer.', collocations: 'candid opinion', synonyms: 'frank, honest', antonyms: 'evasive', derivatives: 'candor' },{ word: 'scrutinize', pos: 'v', ko: '면밀히 조사하다', year: 2025, tracks: '인문', is_answer: false, example: 'Auditors scrutinize the accounts.', collocations: 'scrutinize closely', synonyms: 'examine, inspect', antonyms: 'overlook', derivatives: 'scrutiny' },{ word: 'resilient', pos: 'a', ko: '회복력 있는', year: 2025, tracks: '인문', is_answer: false, example: 'Children are often resilient.', collocations: 'resilient economy', synonyms: 'tough, hardy', antonyms: 'fragile', derivatives: 'resilience' },{ word: 'fortuitous', pos: 'a', ko: '뜻밖의, 우연한', year: 2025, tracks: '인문', is_answer: false, example: 'A fortuitous meeting changed his life.', collocations: 'fortuitous event', synonyms: 'accidental, chance', antonyms: 'planned', derivatives: 'fortuitously' }] : n === 'vocab_counts' ? (() => { const m = new Map<any, any>(); for (const v of DATA.vocabulary) { const k = v.folder_id ?? null; const c = m.get(k) || { folder_id: k, total: 0, wrong: 0, known: 0, mine_due: 0, mine_no_ko: 0, last_created: '' }; c.total++; if (v.wrong_count > 0) c.wrong++; if (v.learned) c.known++; else c.mine_due++; if (!v.ko) c.mine_no_ko++; if (v.created_at > c.last_created) c.last_created = v.created_at; m.set(k, c); } return [...m.values()]; })() : n === 'vocab_page' ? (() => { const a = args || {}; let rows = DATA.vocabulary.slice(); if (a.p_view === 'folder') rows = rows.filter((v: any) => (a.p_folder_ids || []).includes(v.folder_id)); else if (a.p_view === 'none') rows = rows.filter((v: any) => !v.folder_id); else if (a.p_view === 'wrong') rows = rows.filter((v: any) => v.wrong_count > 0); else if (a.p_exclude_folder_ids) rows = rows.filter((v: any) => !a.p_exclude_folder_ids.includes(v.folder_id)); if (a.p_search) rows = rows.filter((v: any) => (v.en + ' ' + v.ko).includes(a.p_search)); return rows.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 1000)).map((v: any) => ({ ...v, effective_learned: v.learned })); })() : n === 'exam_vocab_catalog' ? [{ school: 'hanyang', school_label: '한양대', year: 2025, track: '인문', n: 124 }, { school: 'hanyang', school_label: '한양대', year: 2024, track: '인문', n: 118 }, { school: 'ewha', school_label: '이화여대', year: 2024, track: '', n: 102 }, { school: 'cau', school_label: '중앙대', year: 2025, track: '', n: 96 }, { school: 'skku', school_label: '성균관대', year: 2025, track: '', n: 88 }] : n === 'market_guest_item' ? (args?.p_item === 'i2' ? [{ id: 'i2', title: '이화여대 텐블랭크 오답 정리', description: '3개년 텐블랭크에서 많이 틀리는 보기를 정리했어요.', price: 0, school: '이화여대', category: '오답노트', files: [{ path: 'm2/b.pdf', name: '이화여대_텐블랭크_오답정리.pdf', size: 1200000 }] }] : null) || [{ id: 'i1', title: '한양대 영어 핵심 어휘 1200', description: '한양대 기출 10개년에서 자주 나온 어휘 1200개를 빈도순으로 정리했어요. 뜻·예문·유의어까지 한 장에 담았어요.', price: 9900, school: '한양대', category: '어휘', files: [{ path: 'm1/a.pdf', name: '한양대_핵심어휘1200.pdf', size: 2400000 }], file_path: null, file_name: null, file_size: null, sales_count: 128 }] : n === 'market_guest_order' ? [{ order_id: 'o1', code: 'K7Q2' }] : n === 'market_guest_order_status' ? [{ status: (globalThis as any).__guestStatus || 'pending', item_title: '한양대 영어 핵심 어휘 1200', price: 9900, depositor: '신혜' }] : n === 'exam_grammar_pack' ? [
    { id: 1, school: 'hanyang', school_label: '한양대', year: 2025, track: '인문', no: 12, format: '밑줄', category: '수일치', point: '(미리보기 예시) 주어가 the number of ~면 단수 동사', evidence: 'The number of applicants (are → is) rising.', answer: 2, answer_source: '꼬집 정답표' },
    { id: 2, school: 'hanyang', school_label: '한양대', year: 2025, track: '인문', no: 14, format: '밑줄', category: '관계사', point: '(미리보기 예시) 관계대명사 뒤에는 불완전한 문장', evidence: 'the book which I bought (it) yesterday', answer: 4, answer_source: '꼬집 정답표' },
    { id: 3, school: 'hanyang', school_label: '한양대', year: 2024, track: '인문', no: 11, format: '밑줄', category: '수일치', point: '(미리보기 예시) neither A nor B는 B에 수일치', evidence: 'Neither the teacher nor the students (was → were)', answer: 3, answer_source: '꼬집 정답표' },
    { id: 4, school: 'hanyang', school_label: '한양대', year: 2024, track: '인문', no: 15, format: '밑줄', category: '분사', point: '(미리보기 예시) 감정동사 분사는 주어가 사람이면 -ed', evidence: 'She was (boring → bored) with the lecture.', answer: 1, answer_source: '꼬집 정답표' },
    { id: 5, school: 'hanyang', school_label: '한양대', year: 2024, track: '인문', no: 17, format: '밑줄', category: '도치', point: '(미리보기 예시) 부정어 문두 도치', evidence: 'Rarely (he does → does he) complain.', answer: 5, answer_source: '꼬집 정답표' },
  ] : n === 'exam_pack_catalog' ? [{ school: 'hanyang', school_label: '한양대', year: 2025, vocab_n: 124, grammar_n: 18 }, { school: 'hanyang', school_label: '한양대', year: 2024, vocab_n: 118, grammar_n: 16 }, { school: 'cau', school_label: '중앙대', year: 2025, vocab_n: 96, grammar_n: 14 }, { school: 'skku', school_label: '성균관대', year: 2025, vocab_n: 88, grammar_n: 12 }] : n === 'grammar_for_me' ? [] : n === 'mentor_payout_due' ? [{ mentor_id: 'm1', mentor_name: '김OO', market_n: 3, market_gross: 14700, consult_n: 2, consult_gross: 20000, since: '2026-11-30T00:00:00Z' }] : n === 'consult_pending_transfers' ? [{ id: 'c1', title: '이화여대 텐블랭크 시간 배분', amount: 10000, depositor: '신혜', student_name: '신혜', mentor_name: '박OO', created_at: '2026-12-06T03:00:00Z' }] : n === 'market_pending_transfers' ? [{ id: 't1', item_title: '한양대 영어 핵심 어휘 1200', price: 9900, depositor: '김신혜', buyer_name: '신혜', created_at: '2026-12-05T03:00:00Z' }] : n === 'market_seller_summary' ? [{ item_id: 'i1', sold: 128, gross: 1267200, month_sold: 18, month_gross: 178200 }] : n === 'get_mentor_cards' ? [{ mentor_id: 'm1', name: '김OO', school: '한양대', department: '영어영문학과', track: '일반편입', base_level: '토익 650', study_months: 10, mentor_intro: '독학으로 논리 60%에서 85%까지 올렸어요.', mentor_topics: ['학습방향·슬럼프', '독해'], consult_count: 12, avg_rating: 4.8, temperature: 40 }, { mentor_id: 'm2', name: '박OO', school: '이화여대', department: '경영학부', track: '일반편입', base_level: null, study_months: 8, mentor_intro: null, mentor_topics: ['학교별 전략'], consult_count: 2, avg_rating: 5, temperature: 36 }] : 33)),
  functions: { invoke: async (name: string, options: any = {}) => {
    const body = options.body ?? {};
    if (name === 'enrich-vocab') {
      const row = store.rows('vocabulary').find((v: any) => v.id === body.vocab_id);
      if (!row) return { data: null, error: { message: '미리보기 단어를 찾지 못했어요.' } };
      const data = mockEnrich(row);
      await store.query('vocabulary').update(data).eq('id', row.id);
      return res({ ok: true, data });
    }
    if (name === 'create-consult-room') {
      const room_id = `preview-consult-${body.consult_request_id}`;
      await store.query('consult_requests').update({ room_id }).eq('id', body.consult_request_id);
      await store.query('chat_rooms').upsert({ id: room_id, kind: 'consult', name: '상담방' });
      return res({ room_id });
    }
    if (name === 'ai-board-answer' && body.post_id && !body.reply_id) {
      const text = '미리보기 예시: 앞뒤 문장의 연결 표현과 핵심 근거를 먼저 확인해 보세요.';
      const { data } = await store.query('board_comments').insert({ post_id: body.post_id, body: text, author_id: 'ai', author_name: 'AI 멘토', ai_generated: true }).select().single();
      return res({ answer: text, comment: data });
    }
    if (name === 'ai-review-grade') return res({ ok: true, correct: true, feedback: '미리보기 예시: 선택한 답의 근거를 확인해 보세요.' });
    if (name === 'reconstruct-problem') {
      const note = store.rows('notes').find((row) => row.id === body.note_id);
      if (!note) return { data: null, error: { message: '미리보기 노트를 찾지 못했어요.' } };
      const question = { number: '1', question: '미리보기 예시: 지문의 핵심을 확인하세요.', choices: [{ label: '①', text: '핵심 주장' }, { label: '②', text: '세부 예시' }], hasChoices: true };
      const sheet = { ...(note.exam_sheet ?? { ...question, passage: note.problem_text || '미리보기 예시', questions: [question] }), selected: body.selected ?? note.exam_sheet?.selected ?? [] };
      await store.query('notes').update({ exam_sheet: sheet }).eq('id', body.note_id);
      return res({ exam_sheet: sheet });
    }
    return new Promise((r) => setTimeout(() => r(name === 'custom-explain' ? { data: { explain: { area_type: '독해 · 주제', my_answer: '3', my_answer_word: 'Rainwater is scarce', correct_answer: '1', correct_word: 'Urban gardens improve communities', correct_gloss: '도시 정원은 공동체를 좋게 만든다', my_thought: '마지막에 나온 rainwater를 주제로 봤어요.', direction_ok: '지문 끝까지 읽고 근거를 찾으려 한 건 좋아요.', where_wrong: '글 끝에 나온 세부 소재(rainwater)를 주제로 잡았어요. 주제는 첫 문장 do more than 뒤에 나와요.', answer_reason: '첫 문장이 도시 정원은 농산물 공급 이상으로 이웃 관계와 도시 환경을 바꾼다고 말해요. 그래서 ①이 글 전체를 묶는 주제예요.', answer_expression: 'do more than A; B 구조면 B가 주제', clues: [{ label: '주제 신호', text: 'do more than supply fresh produce' }, { label: '핵심 동사', text: 'reshape how neighbors interact' }], distractors: [{ label: '③', word: 'Rainwater is scarce', reason: '빗물은 정원이 관리하는 대상일 뿐, 부족하다는 말은 없어요.' }, { label: '②', word: 'Cities should ban gardens', reason: '글의 방향과 반대예요.' }] } }, error: null } : name === 'market-guest' ? { data: { files: [{ name: '한양대_핵심어휘1200.pdf', size: 2400000, url: 'data:text/plain;charset=utf-8,%EB%AF%B8%EB%A6%AC%EB%B3%B4%EA%B8%B0%20%EC%98%88%EC%8B%9C' }] }, error: null } : { data: { questions: QS }, error: null }), 300)); } },
  auth: { getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  storage: { from: storage },
};

// ── 미리보기 전용 (12.21): 멤버 학습현황 · 유입·다운로드 RPC 흉내 ──
{
  const H = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
  const rpcOld = supabase.__rpc;
  supabase.__rpc = (n: string, args?: any) => {
    if (n === 'my_study_groups') return Promise.resolve(res([{ group_code: 'DEMO', member_id: 's2', name: '박지윤', target_school: '한양대학교 영어영문학과', week_notes: 4, last_note_at: H(0.5) }, { group_code: 'DEMO', member_id: 's3', name: '김민서', target_school: '이화여대', week_notes: 1, last_note_at: H(3) }]));
    if (n === 'member_learning_status') return Promise.resolve(res({ vocab_learned: 4, vocab_total: 12, exam_count: 2, grammar_learned: 1, notes: 6, week_notes: 4, reviewed: 3, week_minutes: 245, last_at: H(0.5), recent_exams: [] }));
    if (n === 'market_log_download' || n === 'market_link_visitor') return Promise.resolve(res(n === 'market_link_visitor' ? 0 : 64));
    if (n === 'ops_inflow') {
      const k = (scope: string, item_id: string | null, label: string, visitors: number, cta: number, downloads: number, signups: number) => ({ scope, item_id, label, visitors, cta, downloads, signups });
      const f = args?.p_days === 7 ? 0.4 : 1; const r = (x: number) => Math.round(x * f);
      return Promise.resolve(res([
        k('item', 'i2', '인스타 DM(CTA)', r(48), r(9), r(31), r(4)), k('item', 'i2', '인스타그램', r(22), r(3), r(12), r(1)), k('item', 'i2', '스레드', r(9), r(1), r(5), 0), k('item', 'i2', '바로 들어옴', r(6), 0, r(3), 0),
        k('item', 'i1', '인스타그램', r(14), r(2), r(3), r(1)), k('item', 'i1', '카카오톡', r(4), 0, r(1), 0),
        k('item', null, '인스타그램', r(31), 0, 0, r(2)), k('item', null, '바로 들어옴', r(120), 0, 0, r(6)),
        k('total', null, '인스타 DM(CTA)', r(48), r(9), r(31), r(4)), k('total', null, '인스타그램', r(60), r(5), r(14), r(4)), k('total', null, '스레드', r(9), r(1), r(5), 0), k('total', null, '카카오톡', r(4), 0, r(1), 0), k('total', null, '바로 들어옴', r(124), 0, r(3), r(6)),
      ]));
    }
    return rpcOld(n, args);
  };
}
