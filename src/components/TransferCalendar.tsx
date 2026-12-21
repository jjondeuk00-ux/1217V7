import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ChevronLeft, ChevronRight, ExternalLink, X, Search, Check } from 'lucide-react';
import { LoadingCards } from '@/components/LoadingCards';

// 편입 공식일정 달력 — transfer_schools(Aside 동기화 트래커)의 요강발표·예고 학교를
// 월 캘린더에 원서접수 시작(apply_start)·필기(written_exam_date)로 찍는다.
// 날짜 밑에 학교명이 바로 보이는 아젠다형 셀 + 시간(있으면) 표기. 2027 시즌(2026.11~) 일정만.

interface Row {
  school: string;
  status: string | null;
  apply_period: string | null;
  written_exam: string | null;
  interview: string | null;
  final_result: string | null;
  apply_start: string | null;        // 'YYYY-MM-DD'
  written_exam_date: string | null;  // 'YYYY-MM-DD'
  quota_general_text: string | null;
  guideline_url: string | null;
}

type EvtKind = '접수' | '필기';
interface Evt { school: string; short: string; kind: EvtKind; yego: boolean; time: string | null }

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const CYCLE_START = '2026-11-01'; // 2027 편입 시즌 시작 — 이전(작년) 일정은 제외
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const isYego = (s: string | null) => (s || '').includes('예고');
// 학교명 축약: '건국대학교'→'건국', '숙명여자대학교'→'숙명여', '울산과학기술원'→'울산과학기'(칩은 CSS로 말줄임)
function shortName(s: string): string {
  const t = s
    .replace(/여자대학교$/, '여')
    .replace(/대학교$/, '')
    .replace(/대학$/, '')
    .replace(/학교$/, '')
    .replace(/대$/, '')
    .replace(/캠퍼스$/, '');
  return t || s;
}
// 텍스트에서 첫 시각(HH:MM) 추출
function timeOf(text: string | null): string | null {
  const m = (text || '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

export function TransferCalendar() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [cur, setCur] = useState<{ y: number; m: number }>({ y: 2026, m: 11 }); // 기본 2026-12
  const [selDay, setSelDay] = useState<string | null>(null);
  const [openSchool, setOpenSchool] = useState<Row | null>(null);
  const [showYego, setShowYego] = useState(true);
  // 보고싶은 학교 선택(watch list) — 비어 있으면 전체 표시
  const [picked, setPicked] = useState<Set<string>>(() => {
    try { const v = localStorage.getItem('ggozip_cal_schools'); return v ? new Set(JSON.parse(v)) : new Set(); } catch { return new Set(); }
  });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [schoolQuery, setSchoolQuery] = useState('');
  const togglePick = (school: string) => setPicked(prev => {
    const n = new Set(prev); n.has(school) ? n.delete(school) : n.add(school);
    try { localStorage.setItem('ggozip_cal_schools', JSON.stringify([...n])); } catch { /* ignore */ }
    setSelDay(null);
    return n;
  });
  const clearPicks = () => { setPicked(new Set()); try { localStorage.removeItem('ggozip_cal_schools'); } catch { /* ignore */ } };

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('transfer_schools')
        .select('school, status, apply_period, written_exam, interview, final_result, apply_start, written_exam_date, quota_general_text, guideline_url');
      if (!alive) return;
      setRows((data ?? []) as Row[]);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, []);

  const summary = useMemo(() => {
    const c = { 요강발표: 0, 예고: 0, 미발표: 0, 미실시: 0 };
    for (const r of rows) {
      const s = r.status || '';
      if (s.includes('요강발표')) c.요강발표++;
      else if (s.includes('예고') || s.includes('기본계획')) c.예고++;
      else if (s.includes('미실시')) c.미실시++;
      else c.미발표++;
    }
    return c;
  }, [rows]);

  // 일정이 있는(2027 시즌) 학교 전체 — 선택 목록용
  const allSchools = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.status?.includes('미실시')) continue;
      if ((r.apply_start && r.apply_start >= CYCLE_START) || (r.written_exam_date && r.written_exam_date >= CYCLE_START)) set.add(r.school);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
  }, [rows]);
  const schoolHits = useMemo(() => {
    const q = schoolQuery.trim();
    return q ? allSchools.filter(s => s.includes(q)) : allSchools;
  }, [allSchools, schoolQuery]);

  // 날짜(ISO) → 이벤트. 2027 시즌(>= CYCLE_START)만, 예고 토글·선택학교 반영. 시간 포함.
  const byDay = useMemo(() => {
    const m = new Map<string, Evt[]>();
    const onlyPicked = picked.size > 0;
    const push = (date: string | null, r: Row, kind: EvtKind, time: string | null) => {
      if (!date || date < CYCLE_START) return;
      const e: Evt = { school: r.school, short: shortName(r.school), kind, yego: isYego(r.status), time };
      (m.get(date) || m.set(date, []).get(date)!).push(e);
    };
    for (const r of rows) {
      if (r.status?.includes('미실시')) continue;
      if (isYego(r.status) && !showYego) continue;
      if (onlyPicked && !picked.has(r.school)) continue;
      push(r.apply_start, r, '접수', timeOf(r.apply_period));
      push(r.written_exam_date, r, '필기', timeOf(r.written_exam));
    }
    for (const list of m.values()) list.sort((a, b) => (a.kind === b.kind ? Number(a.yego) - Number(b.yego) : a.kind === '접수' ? -1 : 1));
    return m;
  }, [rows, showYego, picked]);

  const cells = useMemo(() => {
    const first = new Date(cur.y, cur.m, 1).getDay();
    const days = new Date(cur.y, cur.m + 1, 0).getDate();
    const out: (number | null)[] = [];
    for (let i = 0; i < first; i++) out.push(null);
    for (let d = 1; d <= days; d++) out.push(d);
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [cur]);

  const monthList = useMemo(() => {
    const out: { date: string; d: number; evts: Evt[] }[] = [];
    for (const [date, evts] of byDay) {
      const [y, mm, dd] = date.split('-').map(Number);
      if (y === cur.y && mm - 1 === cur.m) out.push({ date, d: dd, evts });
    }
    return out.sort((a, b) => a.d - b.d);
  }, [byDay, cur]);

  const moveMonth = (delta: number) => {
    setSelDay(null);
    setCur(p => { const nm = p.m + delta; return { y: p.y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 }; });
  };
  // 접수=라벤더 보라 / 필기=로즈 (전역 테마가 보라라, 초록 대신 보라·로즈로 또렷이 구분)
  const chipCls = (e: Evt) => (e.kind === '접수'
    ? (e.yego ? 'bg-paper text-primary-700 border border-dashed border-primary-300' : 'bg-primary-100 text-primary-800')
    : (e.yego ? 'bg-paper text-[#7d2450] border border-dashed border-[#e7b3cb]' : 'bg-danger-soft text-[#7d2450]'));

  const detailDays = selDay
    ? [{ date: selDay, d: Number(selDay.split('-')[2]), evts: byDay.get(selDay) || [] }]
    : monthList;

  return (
    <div>
      {/* 헤더 + 요강발표 현황 */}
      <div className="rounded-2xl bg-primary-600 text-white px-4 py-4 mb-3">
        <p className="text-micro font-bold text-primary-100">GGOZIP · 매일 자동 동기화</p>
        <h2 className="text-section font-black mt-0.5 tracking-tight">2027 편입 공식일정</h2>
        <p className="text-micro text-primary-50 mt-0.5">원서접수·필기 일정을 달력에서 한눈에 봐요. 학교를 누르면 자세한 일정이 나와요.</p>
        <div className="flex gap-1.5 mt-3">
          {([['요강발표', summary.요강발표, '#1f6b45'], ['예고', summary.예고, 'rgb(var(--primary-700))'], ['미발표', summary.미발표, 'rgb(var(--neutral-600))']] as [string, number, string][]).map(([l, n, c]) => (
            <div key={l} className="flex-1 rounded-xl bg-paper px-2.5 py-1.5 text-center">
              <div className="text-section font-black tabular-nums" style={{ color: c }}>{n}</div>
              <div className="text-micro text-neutral-600">{l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 월 이동 + 예고 토글 */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <button onClick={() => moveMonth(-1)} aria-label="이전 달" className="p-1.5 rounded-lg hover:bg-neutral-100 text-primary-600"><ChevronLeft size={18} /></button>
          <span className="text-section font-black text-neutral-800 w-[92px] text-center">{cur.y}년 {cur.m + 1}월</span>
          <button onClick={() => moveMonth(1)} aria-label="다음 달" className="p-1.5 rounded-lg hover:bg-neutral-100 text-primary-600"><ChevronRight size={18} /></button>
        </div>
        <label className="flex items-center gap-1 text-micro font-bold text-neutral-500 cursor-pointer select-none shrink-0 whitespace-nowrap">
          <input type="checkbox" checked={showYego} onChange={e => setShowYego(e.target.checked)} className="accent-primary-600" />
          예고 포함 <span className="text-neutral-500">(*)</span>
        </label>
      </div>

      {/* 보고싶은 학교 선택 — 검색 + 체크 */}
      <div className="mb-2">
        <button onClick={() => setPickerOpen(o => !o)}
          className={`w-full flex items-center gap-2 text-caption font-bold px-3 py-2 rounded-xl border transition-colors ${picked.size ? 'bg-primary-100 border-primary-300 text-primary-600' : 'bg-paper border-primary-200 text-neutral-500'}`}>
          <Search size={15} />
          {picked.size ? `보고싶은 학교 ${picked.size}곳 보는 중` : '보고싶은 학교 고르기 (전체 보기)'}
          <ChevronRight size={15} className={`ml-auto transition-transform ${pickerOpen ? 'rotate-90' : ''}`} />
        </button>
        {pickerOpen && (
          <div className="mt-1.5 rounded-xl border border-primary-200 bg-paper p-2.5">
            <div className="flex items-center gap-2 mb-2">
              <div className="flex-1 flex items-center gap-1.5 bg-primary-50 rounded-lg px-2.5 py-1.5">
                <Search size={14} className="text-neutral-500" aria-hidden />
                <input aria-label="학교 검색" value={schoolQuery} onChange={e => setSchoolQuery(e.target.value)} placeholder="학교 검색 (예: 건국)"
                  className="flex-1 bg-transparent text-caption outline-none text-primary-900 placeholder-neutral-500" />
                {schoolQuery && <button onClick={() => setSchoolQuery('')} aria-label="검색어 지우기" className="text-neutral-500"><X size={14} /></button>}
              </div>
              {picked.size > 0 && <button onClick={clearPicks} className="text-micro font-bold text-neutral-500 shrink-0">전체 해제</button>}
            </div>
            <div className="max-h-[220px] overflow-y-auto -mx-0.5">
              {schoolHits.length === 0 ? (
                <p className="text-micro text-neutral-500 text-center py-4">검색 결과가 없어요.</p>
              ) : schoolHits.map(s => {
                const on = picked.has(s);
                return (
                  <button key={s} onClick={() => togglePick(s)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-caption ${on ? 'bg-primary-100 text-primary-800 font-bold' : 'text-neutral-600 hover:bg-primary-50'}`}>
                    <span className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${on ? 'bg-primary-600 text-white' : 'border border-primary-300'}`}>{on && <Check size={12} />}</span>
                    {s}
                  </button>
                );
              })}
            </div>
            <p className="text-micro text-neutral-500 mt-1.5 px-1">아무것도 안 고르면 전체가 보여요. 고른 학교는 저장돼요.</p>
          </div>
        )}
      </div>

      {/* 범례 */}
      <div className="flex gap-3 mb-2 px-1 text-micro font-bold">
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-primary-100 border border-primary-300" /><span className="text-primary-800">원서접수</span></span>
        <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-danger-soft border border-[#f0cdde]" /><span className="text-[#7d2450]">필기</span></span>
        <span className="text-neutral-600">점선 칩 = 예고(*)</span>
      </div>

      {loading ? (
        <LoadingCards />
      ) : (
        <>
          {/* 요일 헤더 */}
          <div className="grid grid-cols-7 text-center text-micro font-bold text-neutral-500 mb-1">
            {WEEK.map((w, i) => <div key={w} className={i === 0 ? 'text-danger' : i === 6 ? 'text-[#3a5fa6]' : ''}>{w}</div>)}
          </div>
          {/* 날짜 밑에 학교명이 바로 뜨는 아젠다형 그리드 */}
          <div className="grid grid-cols-7 gap-1">
            {cells.map((d, i) => {
              if (d === null) return <div key={i} className="min-h-[64px]" />;
              const date = iso(cur.y, cur.m, d);
              const evts = byDay.get(date) || [];
              const sel = selDay === date;
              const dow = i % 7;
              return (
                <button key={i} onClick={() => setSelDay(sel ? null : date)}
                  className={`min-h-[64px] flex flex-col items-stretch rounded-lg p-1 text-left transition-colors ${sel ? 'bg-primary-100 ring-1 ring-primary-300' : evts.length ? 'bg-neutral-50 hover:bg-primary-100' : 'hover:bg-neutral-50'}`}>
                  <span className={`text-micro font-bold leading-none mb-0.5 ${dow === 0 ? 'text-danger' : dow === 6 ? 'text-[#3a5fa6]' : 'text-neutral-600'}`}>{d}</span>
                  <div className="flex flex-col gap-0.5">
                    {evts.slice(0, 2).map((e, k) => (
                      <span key={k} className={`text-micro font-bold leading-tight px-0.5 py-0.5 rounded text-center overflow-hidden ${chipCls(e)}`}>{e.short.slice(0, 2)}</span>
                    ))}
                    {evts.length > 2 && <span className="text-micro font-bold text-primary-700 px-0.5">+{evts.length - 2}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 선택일 상세 또는 이번 달 목록 — 날짜 + 학교·유형·시간 */}
          <div className="mt-4">
            {detailDays.length === 0 ? (
              <p className="text-center text-caption text-neutral-500 py-6">{selDay ? '이 날은 일정이 없어요.' : '이번 달 일정이 아직 없어요.'}</p>
            ) : (
              <div className="space-y-2.5">
                {detailDays.map(({ date, d, evts }) => (
                  <div key={date} className="flex gap-2.5">
                    <div className="shrink-0 w-9 text-center pt-0.5">
                      <div className="text-section font-black text-primary-800 leading-none">{d}</div>
                      <div className="text-micro text-neutral-500">{WEEK[new Date(date).getDay()]}</div>
                    </div>
                    <div className="flex-1 flex flex-wrap gap-1.5">
                      {evts.map((e, k) => {
                        const row = rows.find(r => r.school === e.school);
                        return (
                          <button key={k} onClick={() => row && setOpenSchool(row)}
                            className={`inline-flex items-center gap-1 text-micro font-bold px-2 py-1 rounded-lg ${chipCls(e)}`}>
                            <span>{e.school}{e.yego ? '*' : ''}</span>
                            <span className="font-semibold opacity-80">{e.kind}</span>
                            {e.time && <span className="font-black opacity-90">{e.time}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* 학교 상세 모달 */}
      {openSchool && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setOpenSchool(null)}>
          <div className="bg-paper w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl max-h-[88vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-paper flex items-center justify-between px-4 py-3 border-b border-neutral-100">
              <div>
                <b className="text-section text-primary-900">{openSchool.school}</b>
                <span className={`ml-2 text-micro font-bold px-1.5 py-0.5 rounded ${isYego(openSchool.status) ? 'text-primary-700 bg-neutral-200' : 'text-primary-800 bg-primary-100'}`}>{isYego(openSchool.status) ? '예고' : '요강발표'}</span>
              </div>
              <button onClick={() => setOpenSchool(null)} aria-label="닫기" className="p-1.5 rounded-lg hover:bg-neutral-100 text-primary-600"><X size={18} /></button>
            </div>
            <div className="px-4 py-3 space-y-2.5 text-caption">
              {([['원서접수', openSchool.apply_period], ['필기', openSchool.written_exam], ['면접/실기', openSchool.interview], ['합격발표', openSchool.final_result], ['모집인원(일반)', openSchool.quota_general_text]] as [string, string | null][])
                .filter(([, v]) => v && v.trim())
                .map(([label, v]) => (
                  <div key={label}>
                    <div className="text-micro font-bold text-neutral-500 mb-0.5">{label}</div>
                    <div className="text-neutral-600 leading-relaxed whitespace-pre-wrap">{v}</div>
                  </div>
                ))}
              {openSchool.guideline_url && (
                <a href={openSchool.guideline_url} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1 text-caption font-bold text-primary-600 mt-1">
                  <ExternalLink size={14} /> 공식 모집요강 보기
                </a>
              )}
              <p className="text-micro text-neutral-500 pt-1">출처: 각 대학 입학처. 정확한 일정은 공식 요강을 꼭 확인해 주세요.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
