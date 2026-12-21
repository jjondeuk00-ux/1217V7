import { useState, useEffect, useCallback, useRef } from 'react';
import { trapDialog } from '@/lib/appViewport';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { X, LogOut, Plus, Check } from 'lucide-react';
import type { MentorSchool } from '@/types';
import { MentorSchoolFields, isMentorSchoolComplete } from '@/components/MentorSchoolFields';
import { REGIONS, DEPARTMENTS, TARGET_LINES } from '@/lib/schools';
import { toast } from '@/lib/toast';

interface GroupRow { id: string; group_code: string }

// 그룹 초대코드는 여러 개 가질 수 있음 (한 멘토가 여러 그룹을 운영하거나, 한 학생이 여러 그룹에 속할 수 있음).
// profiles.group_code = 지금 '활성' 상태인 코드 (대시보드·게시판·단어장 등이 이 코드 기준으로 보임).
function GroupCodesManager() {
  const { profile, session, refreshProfile } = useAuth();
  const [rows, setRows] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [newCode, setNewCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase
      .from('group_memberships')
      .select('id, group_code')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: true });
    setRows((data || []) as GroupRow[]);
    setLoading(false);
  }, [session]);

  useEffect(() => { load(); }, [load]);

  async function addCode() {
    const code = newCode.trim().toUpperCase();
    if (!code || !session) return;
    setBusy(true); setErr('');
    const { error } = await supabase.from('group_memberships').insert({ user_id: session.user.id, group_code: code });
    if (error) {
      setBusy(false);
      setErr(error.code === '23505' ? '이미 등록된 코드예요.' : '추가하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    // 아직 활성 그룹이 없으면(신규 가입 시 건너뛴 경우) 이 코드를 바로 활성으로
    if (!profile?.group_code) {
      await supabase.from('profiles').update({ group_code: code }).eq('id', session.user.id);
      await refreshProfile();
    }
    setNewCode('');
    setBusy(false);
    load();
  }

  async function setActive(code: string) {
    if (!session || code === profile?.group_code) return;
    setBusy(true);
    await supabase.from('profiles').update({ group_code: code }).eq('id', session.user.id);
    await refreshProfile();
    setBusy(false);
  }

  async function leave(row: GroupRow) {
    if (row.group_code === profile?.group_code) {
      toast('지금 쓰고 있는 스터디그룹은 나갈 수 없어요. 다른 스터디그룹을 먼저 고른 뒤 나가 주세요.');
      return;
    }
    if (!confirm(`'${row.group_code}' 스터디그룹에서 나갈까요?`)) return;
    setBusy(true);
    await supabase.from('group_memberships').delete().eq('id', row.id);
    setBusy(false);
    load();
  }

  return (
    <div>
      <label className="block text-micro font-bold text-neutral-600 mb-1.5">내 스터디그룹 코드 (여러 개 가능)</label>
      {loading ? (
        <p className="text-micro text-neutral-500 py-1">불러오는 중...</p>
      ) : rows.length === 0 ? (
        <p className="text-micro text-neutral-500 py-1">아직 등록한 스터디그룹이 없어요. 아래에서 추가해 주세요.</p>
      ) : (
        <div className="space-y-1.5 mb-2">
          {rows.map(r => {
            const active = r.group_code === profile?.group_code;
            return (
              <div key={r.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${active ? 'bg-primary-100 border-primary-200' : 'bg-paper border-line'}`}>
                <span className={`text-caption font-bold tracking-wide flex-1 ${active ? 'text-primary-800' : 'text-neutral-800'}`}>{r.group_code}</span>
                {active ? (
                  <span className="inline-flex items-center gap-1 text-micro font-bold text-primary-800"><Check size={12} /> 활성</span>
                ) : (
                  <>
                    <button type="button" disabled={busy} onClick={() => setActive(r.group_code)} className="text-micro font-bold text-primary-800 hover:text-primary-800 disabled:opacity-50">활성으로</button>
                    <button type="button" disabled={busy} onClick={() => leave(r)} className="text-micro text-danger hover:text-danger disabled:opacity-50">나가기</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="flex gap-1.5">
        <input aria-label="스터디그룹 코드"
          type="text"
          value={newCode}
          onChange={e => setNewCode(e.target.value)}
          onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) { e.preventDefault(); addCode(); } }}
          placeholder="스터디그룹 코드 입력"
          className="flex-1 border border-line rounded-xl px-3 py-2 text-caption outline-none focus:border-primary-600 bg-paper"
        />
        <button
          type="button"
          onClick={addCode}
          disabled={busy || !newCode.trim()}
          className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-primary-600 text-white px-3 text-caption font-bold hover:bg-primary-600 transition-colors disabled:opacity-40"
        >
          <Plus size={14} /> 추가
        </button>
      </div>
      {err && <p className="text-micro text-danger mt-1">{err}</p>}
      <p className="text-micro text-neutral-500 mt-1.5">'활성'인 코드의 스터디그룹이 지금 대시보드·게시판·단어장 등에 보여요.</p>
    </div>
  );
}

const ALL_DEPTS = [...DEPARTMENTS.문과, ...DEPARTMENTS.이과];
const GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const splitList = (s: string) => (s ? s.split(',').map(x => x.trim()).filter(Boolean) : []);

function parseBase(s: string): { type: 'suneung' | 'toeic'; grade: string; score: string } {
  if (s.startsWith('토익')) return { type: 'toeic', grade: '', score: s.match(/\d+/)?.[0] ?? '' };
  if (s.startsWith('수능')) return { type: 'suneung', grade: s.match(/\d/)?.[0] ?? '', score: '' };
  return { type: 'suneung', grade: '', score: '' };
}

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => dialog.current ? trapDialog(dialog.current, () => close.current()) : undefined, []);
  const { session, profile, refreshProfile, signOut } = useAuth();
  const isMentor = profile?.role === 'mentor';

  const [name, setName] = useState(profile?.name || '');

  // 학생 필드
  const [prevRegion, setPrevRegion] = useState(profile?.prev_region || '');
  const [prevType, setPrevType] = useState(profile?.prev_type || '');
  const [prevSchool, setPrevSchool] = useState(profile?.prev_school || '');
  const isHakeun = (profile?.prev_dept || '') === '학은제';
  const [prevKind, setPrevKind] = useState<'대학' | '학은제'>(isHakeun ? '학은제' : '대학');
  const [prevDept, setPrevDept] = useState(isHakeun ? '' : (profile?.prev_dept || ''));
  const initPrevDept = isHakeun ? '' : (profile?.prev_dept || '');
  const [prevDeptEtc, setPrevDeptEtc] = useState(initPrevDept !== '' && !ALL_DEPTS.includes(initPrevDept));
  const [studentTrack, setStudentTrack] = useState(profile?.track || '');
  const initBase = parseBase(profile?.base_level || '');
  const [baseType, setBaseType] = useState<'suneung' | 'toeic'>(initBase.type);
  const [suneungGrade, setSuneungGrade] = useState(initBase.grade);
  const [toeicScore, setToeicScore] = useState(initBase.score);
  const [mathGrade, setMathGrade] = useState(profile?.math_grade || '');
  const [targetLines, setTargetLines] = useState<string[]>(splitList(profile?.target_school || ''));
  const [targetDepts, setTargetDepts] = useState<string[]>(splitList(profile?.target_dept || ''));
  const [customDept, setCustomDept] = useState('');
  const [residence, setResidence] = useState(profile?.residence || '');
  const [weeklyHours, setWeeklyHours] = useState('');
  // 학습형태는 온보딩과 같은 한글 값('인강·독학' / '학원' / '병행')으로 저장해요. 예전 영어 값도 읽어요.
  const SM_TO: Record<string, 'self' | 'academy' | 'both'> = { '인강·독학': 'self', '학원': 'academy', '병행': 'both', self: 'self', academy: 'academy', both: 'both' };
  const SM_LABEL: Record<'self' | 'academy' | 'both', string> = { self: '인강·독학', academy: '학원', both: '병행' };
  const [studyMode, setStudyMode] = useState<'self' | 'academy' | 'both' | ''>(SM_TO[(profile as { study_mode?: string } | null)?.study_mode || ''] || '');

  // 주간 가용시간은 study_plan에 저장됨 — 모달 열 때 불러온다.
  useEffect(() => {
    if (!session) return;
    supabase.from('study_plan').select('weekly_hours').eq('user_id', session.user.id).maybeSingle()
      .then(({ data }) => { if (data?.weekly_hours != null) setWeeklyHours(String(data.weekly_hours)); });
  }, [session]);

  // 멘토 필드
  const [mentor, setMentor] = useState<MentorSchool>({
    region: profile?.region || '',
    school: profile?.school || '',
    track: profile?.track || '',
    department: profile?.department || '',
  });

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  function toggleMax3(list: string[], setList: (v: string[]) => void, v: string) {
    if (list.includes(v)) setList(list.filter(x => x !== v));
    else if (list.length < 3) setList([...list, v]);
  }

  function addCustomDept() {
    const v = customDept.trim();
    if (!v || targetDepts.length >= 3 || targetDepts.includes(v)) { setCustomDept(''); return; }
    setTargetDepts([...targetDepts, v]);
    setCustomDept('');
  }

  async function save() {
    if (!name.trim()) { setMsg('닉네임을 입력해 주세요.'); return; }
    if (isMentor && !isMentorSchoolComplete(mentor)) { setMsg('학교·학과 정보를 모두 선택해 주세요.'); return; }
    if (!session) return;
    setSaving(true); setMsg('');

    const baseLevel = baseType === 'toeic'
      ? (toeicScore ? `토익 ${toeicScore}점` : '')
      : (suneungGrade ? `수능 ${suneungGrade}등급` : '');

    // 학은제면 전적대 세부 정보는 비우고 학은제로 표기
    const prevFields = prevKind === '학은제'
      ? { prev_region: '', prev_type: '', prev_school: '', prev_dept: '학은제' }
      : { prev_region: prevRegion, prev_type: prevType, prev_school: prevSchool.trim(), prev_dept: prevDept.trim() };

    const payload = isMentor
      ? {
          name: name.trim(),
          region: mentor.region, school: mentor.school, track: mentor.track, department: mentor.department,
          base_level: baseLevel,
          prev_dept: prevKind === '학은제' ? '학은제' : prevDept.trim(),
        }
      : {
          name: name.trim(),
          ...prevFields,
          track: studentTrack,
          base_level: baseLevel,
          math_grade: studentTrack === '이과' ? mathGrade : '',
          target_school: targetLines.join(', '),
          target_dept: targetDepts.join(', '),
          residence: residence.trim(),
          study_mode: studyMode ? SM_LABEL[studyMode] : null,
        };
    const { error } = await supabase.from('profiles').update(payload).eq('id', session.user.id);
    // 주간 가용시간은 study_plan에 (역산 엔진이 여기서 읽음)
    if (!error && !isMentor && weeklyHours) {
      await supabase.from('study_plan').upsert({ user_id: session.user.id, weekly_hours: Number(weeklyHours), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    }
    setSaving(false);
    if (error) { setMsg('저장하지 못했어요. 다시 시도해 주세요.'); return; }
    await refreshProfile();
    setMsg('저장했어요.');
  }

  const inputCls = 'w-full border border-line rounded-xl px-3 py-2.5 text-caption text-neutral-800 outline-none focus:border-primary-600 bg-paper';
  const roCls = `${inputCls} bg-primary-100 text-neutral-500`;
  const labelCls = 'block text-micro font-bold text-neutral-600 mb-1.5';

  function segToggle<T extends string>(opts: [T, string][], value: T, onPick: (v: T) => void) {
    return (
      <div className="flex gap-1 p-1 rounded-xl bg-primary-100 w-fit">
        {opts.map(([v, lbl]) => (
          <button
            key={v}
            type="button"
            onClick={() => onPick(v)}
            className={`px-3 py-1 rounded-lg text-micro font-bold transition-colors ${value === v ? 'bg-primary-600/20 text-primary-800' : 'text-neutral-500'}`}
          >
            {lbl}
          </button>
        ))}
      </div>
    );
  }

  function chipList(all: string[], selected: string[], setSelected: (v: string[]) => void) {
    return (
      <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto rounded-xl border border-line p-2 bg-paper">
        {all.map(item => {
          const on = selected.includes(item);
          return (
            <button
              key={item}
              type="button"
              onClick={() => toggleMax3(selected, setSelected, item)}
              className={`text-micro font-semibold px-2.5 py-1.5 rounded-full border transition-colors ${
                on ? 'bg-primary-100 text-primary-800 border-primary-200' : 'bg-paper text-neutral-600 border-line'
              }`}
            >
              {item}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 py-8 overflow-y-auto" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="내 정보" tabIndex={-1} className="w-full max-w-sm bg-paper rounded-2xl shadow-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h2 className="text-body font-bold text-neutral-800">내 정보{isMentor ? ' (멘토)' : ''}</h2>
          <button onClick={onClose} className="text-neutral-500 hover:text-neutral-600" aria-label="닫기"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-3">
          <div>
            <label className={labelCls}>닉네임</label>
            <input aria-label="닉네임" type="text" value={name} onChange={e => setName(e.target.value)} className={inputCls} placeholder="닉네임" />
          </div>
          <div>
            <label className={labelCls}>이메일</label>
            <input aria-label="이메일" type="text" value={session?.user?.email || ''} disabled className={roCls} />
          </div>

          <GroupCodesManager />

          {isMentor ? (
            <>
              <MentorSchoolFields value={mentor} onChange={setMentor} />

              <div>
                <label className={labelCls}>편입 시작할 때 영어 실력</label>
                <p className="text-micro text-neutral-500 -mt-0.5 mb-1.5">비슷한 실력에서 시작한 준비생과 매칭할 때 보여요.</p>
                <div className="mb-2">{segToggle([['suneung', '수능'], ['toeic', '토익']], baseType, setBaseType)}</div>
                {baseType === 'suneung' ? (
                  <select aria-label="영어 실력 기준" value={suneungGrade} onChange={e => setSuneungGrade(e.target.value)} className={inputCls}>
                    <option value="">등급 선택</option>
                    {GRADES.map(g => <option key={g} value={String(g)}>{g}등급</option>)}
                  </select>
                ) : (
                  <div className="flex items-center gap-1">
                    <input aria-label="영어 점수"
                      type="number" inputMode="numeric" min={0} max={990}
                      value={toeicScore}
                      onChange={e => setToeicScore(e.target.value.replace(/\D/g, ''))}
                      placeholder="점수"
                      className={`${inputCls} flex-1`}
                    />
                    <span className="text-caption font-semibold text-neutral-600">점</span>
                  </div>
                )}
              </div>

              <div>
                <label className={labelCls}>전적대 학과</label>
                <div className="mb-2">{segToggle([['대학', '대학'], ['학은제', '학은제']], prevKind, setPrevKind)}</div>
                {prevKind === '대학' && (
                  <>
                    <select aria-label="전적대 학과"
                      value={prevDeptEtc ? '__etc__' : prevDept}
                      onChange={e => {
                        const v = e.target.value;
                        if (v === '__etc__') { setPrevDeptEtc(true); setPrevDept(''); }
                        else { setPrevDeptEtc(false); setPrevDept(v); }
                      }}
                      className={inputCls}
                    >
                      <option value="">학과 선택</option>
                      {ALL_DEPTS.map(d => <option key={d} value={d}>{d}</option>)}
                      <option value="__etc__">기타 (직접 입력)</option>
                    </select>
                    {prevDeptEtc && (
                      <input aria-label="학과 직접 입력"
                        type="text"
                        value={prevDept}
                        onChange={e => setPrevDept(e.target.value)}
                        placeholder="학과 직접 입력"
                        className={`${inputCls} mt-2`}
                      />
                    )}
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className={labelCls}>전적대</label>
                {segToggle([['대학', '대학'], ['학은제', '학은제']], prevKind, setPrevKind)}
              </div>
              {prevKind === '대학' && (
                <>
                  <div>
                    <label className={labelCls}>전적대 지역</label>
                    <select aria-label="전적대 지역" value={prevRegion} onChange={e => setPrevRegion(e.target.value)} className={inputCls}>
                      <option value="">지역 선택</option>
                      {REGIONS.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>전적대 구분</label>
                    {segToggle([['4년제', '4년제'], ['전문대', '전문대']], prevType, setPrevType)}
                  </div>
                  <div>
                    <label className={labelCls}>전적대 학교</label>
                    <input aria-label="전적대 학교" type="text" value={prevSchool} onChange={e => setPrevSchool(e.target.value)} className={inputCls} placeholder="예: OO전문대 / OO대학교" />
                  </div>
                  <div>
                    <label className={labelCls}>전적대 학과</label>
                    <input aria-label="전적대 학과" type="text" value={prevDept} onChange={e => setPrevDept(e.target.value)} className={inputCls} placeholder="예: 컴퓨터정보과 / 경영과" />
                  </div>
                </>
              )}

              <div>
                <label className={labelCls}>계열</label>
                {segToggle([['문과', '문과'], ['이과', '이과']], studentTrack, setStudentTrack)}
              </div>

              <div className="flex gap-2">
                <div className="flex-1 min-w-0">
                  <label className={labelCls}>내 실력 (영어)</label>
                  <div className="mb-2">{segToggle([['suneung', '수능'], ['toeic', '토익']], baseType, setBaseType)}</div>
                  {baseType === 'suneung' ? (
                    <select aria-label="영어 실력" value={suneungGrade} onChange={e => setSuneungGrade(e.target.value)} className={inputCls}>
                      <option value="">등급 선택</option>
                      {GRADES.map(g => <option key={g} value={String(g)}>{g}등급</option>)}
                    </select>
                  ) : (
                    <div className="flex items-center gap-1">
                      <input aria-label="수학 점수"
                        type="number" inputMode="numeric" min={0} max={990}
                        value={toeicScore}
                        onChange={e => setToeicScore(e.target.value.replace(/\D/g, ''))}
                        placeholder="점수"
                        className={`${inputCls} flex-1`}
                      />
                      <span className="text-caption font-semibold text-neutral-600">점</span>
                    </div>
                  )}
                </div>
                {studentTrack === '이과' && (
                  <div className="flex-1 min-w-0 flex flex-col">
                    <label className={labelCls}>내 실력 (수학)</label>
                    <select aria-label="수학 실력" value={mathGrade} onChange={e => setMathGrade(e.target.value)} className={`${inputCls} mt-auto`}>
                      <option value="">등급 선택</option>
                      {GRADES.map(g => <option key={g} value={String(g)}>{g}등급</option>)}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className={labelCls}>목표 대학 라인 <span className="font-normal text-neutral-500">(최대 3개 · {targetLines.length}/3)</span></label>
                {chipList(TARGET_LINES, targetLines, setTargetLines)}
              </div>
              <div>
                <label className={labelCls}>목표 학과 <span className="font-normal text-neutral-500">(최대 3개 · {targetDepts.length}/3)</span></label>
                {chipList(ALL_DEPTS, targetDepts, setTargetDepts)}
                {targetDepts.filter(d => !ALL_DEPTS.includes(d)).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {targetDepts.filter(d => !ALL_DEPTS.includes(d)).map(d => (
                      <span key={d} className="inline-flex items-center gap-1 text-micro font-semibold bg-primary-600 text-white rounded-full pl-2.5 pr-1.5 py-1">
                        {d}
                        <button type="button" onClick={() => setTargetDepts(targetDepts.filter(x => x !== d))} aria-label="제거"><X size={11} /></button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-1.5 mt-2">
                  <input aria-label="학과 직접 입력"
                    type="text"
                    value={customDept}
                    onChange={e => setCustomDept(e.target.value)}
                    onKeyDown={e => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing)) { e.preventDefault(); addCustomDept(); } }}
                    placeholder="목록에 없는 학과 직접 입력"
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={addCustomDept}
                    disabled={!customDept.trim() || targetDepts.length >= 3}
                    className="shrink-0 rounded-xl bg-primary-600 text-white px-3 text-caption font-bold hover:bg-primary-600 transition-colors disabled:opacity-40"
                  >
                    추가
                  </button>
                </div>
              </div>

              <div>
                <label className={labelCls}>거주지</label>
                <input aria-label="거주지" type="text" value={residence} onChange={e => setResidence(e.target.value)} className={inputCls} placeholder="예: 서울 / 경기 부천" />
              </div>

              <div>
                <label className={labelCls}>학습 형태</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([['self', '인강·독학'], ['academy', '학원'], ['both', '병행']] as ['self' | 'academy' | 'both', string][]).map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setStudyMode(v)}
                      className={`py-2 rounded-xl text-caption font-bold border transition-colors ${studyMode === v ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line hover:bg-primary-100'}`}>{l}</button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>주간 공부 가능 <span className="font-normal text-neutral-500">(시간)</span></label>
                <input aria-label="주간 공부 시간" type="number" inputMode="numeric" min={0} max={120} value={weeklyHours} onChange={e => setWeeklyHours(e.target.value.replace(/\D/g, ''))} placeholder="예: 20" className={inputCls} />
              </div>
              <p className="text-micro text-neutral-500 -mt-1">주간 공부 시간을 넣으면 홈에서 '오늘의 미션' 분량이 자동으로 조절돼요.</p>
            </>
          )}

          {msg && <p className={`text-micro ${msg.includes('실패') || msg.includes('닉네임') || msg.includes('선택') ? 'text-danger' : 'text-primary-800'}`}>{msg}</p>}

          <button
            onClick={save}
            disabled={saving}
            className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-600 text-white text-caption font-bold transition-colors disabled:opacity-60"
          >
            {saving ? '저장 중...' : '저장'}
          </button>

          {/* 로그아웃은 저장 버튼과 떨어뜨려 잘못 누르지 않게 */}
          <div className="pt-3 mt-1 border-t border-line flex justify-center">
            <button
              onClick={signOut}
              className="inline-flex items-center gap-1.5 px-3 min-h-touch rounded-xl text-neutral-500 text-caption font-medium hover:bg-primary-50 transition-colors"
            >
              <LogOut size={15} /> 로그아웃
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
