// 일정 (피그마 WF 20) — 편입 공식 일정(transfer_schools)에서 다가오는 원서접수·필기 D-day
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Star } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { BackHead } from './Curriculum';
import { daysBetween, normSchool, todayIso } from './planShared';
import { LoadingCards } from '@/components/LoadingCards';

interface Row { school: string; status: string | null; apply_period: string | null; apply_start: string | null; written_exam_date: string | null }
const WATCH_KEY = 'ggozip_cal_schools'; // 편입달력(TransferCalendar)의 '보고싶은 학교'와 같이 씀
const dot = (iso: string) => iso.replace(/-/g, '.');
// 마감일 컬럼이 따로 없어서 apply_period 글('~' 뒤 날짜)에서 읽어요. 못 읽으면 null(시작일 기준으로 보여 줘요).
function applyEnd(r: { apply_start: string | null; apply_period: string | null }): string | null {
  if (!r.apply_start || !r.apply_period || !r.apply_period.includes('~')) return null;
  const tail = r.apply_period.split('~').slice(1).join('~');
  const m = tail.match(/(?:(\d{4})\s*[.\-년/]\s*)?(\d{1,2})\s*[.\-월/]\s*(\d{1,2})/);
  if (!m) return null;
  const sy = Number(r.apply_start.slice(0, 4)); const sm = Number(r.apply_start.slice(5, 7));
  const mo = Number(m[2]); const da = Number(m[3]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  const y = m[1] ? Number(m[1]) : (mo < sm ? sy + 1 : sy);
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
  return iso >= r.apply_start ? iso : null;
}
const short = (s: string) => s.replace(/여자대학교$/, '여대').replace(/대학교$/, '대');

export function ScheduleView({ targetSchool, onBack, onOpenCalendar }: { targetSchool?: string; onBack: () => void; onOpenCalendar: () => void }) {
  const today = todayIso();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [watch, setWatch] = useState<Set<string>>(() => { try { const v = localStorage.getItem(WATCH_KEY); return v ? new Set(JSON.parse(v)) : new Set(); } catch { return new Set(); } });
  const [onlyWatch, setOnlyWatch] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.from('transfer_schools').select('school, status, apply_period, apply_start, written_exam_date').then(({ data, error }) => {
      if (alive) setRows(error ? [] : ((data || []) as Row[]));
    });
    return () => { alive = false; };
  }, []);
  const toggle = (s: string) => setWatch((prev) => {
    const n = new Set(prev); if (n.has(s)) n.delete(s); else n.add(s);
    try { localStorage.setItem(WATCH_KEY, JSON.stringify([...n])); } catch { /* ignore */ }
    return n;
  });

  const exams = useMemo(() => (rows || [])
    .filter((r) => r.written_exam_date && r.written_exam_date >= today)
    .filter((r) => !onlyWatch || watch.has(r.school))
    .sort((a, b) => ((a.written_exam_date as string) < (b.written_exam_date as string) ? -1 : 1)), [rows, today, onlyWatch, watch]);

  // 맨 위 카드: 목표 학교 원서접수 → 없으면 관심 학교 중 가장 가까운 원서접수. 마감일을 읽을 수 있으면 마감 기준, 없으면 시작일 기준
  const hero = useMemo(() => {
    const withEnd = (rows || []).filter((r) => r.apply_start).map((r) => ({ ...r, end: applyEnd(r) }));
    const key = (r: { apply_start: string | null; end: string | null }) => (r.end || (r.apply_start as string));
    const upcoming = withEnd.filter((r) => key(r) >= today).sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const t = targetSchool ? upcoming.find((r) => normSchool(r.school) === normSchool(targetSchool)) : undefined;
    return t || upcoming.find((r) => watch.has(r.school)) || null;
  }, [rows, today, targetSchool, watch]);

  const ddColor = () => '#734db8';
  return (
    <div>
      <BackHead title="일정" sub="놓치면 안 되는 일정만 모아 뒀어요" onBack={onBack} />
      {rows === null ? (
        <LoadingCards />
      ) : (
        <>
          {hero && (() => {
            const base = hero.end || (hero.apply_start as string);
            const dd = daysBetween(today, base);
            return (
              <div className="rounded-card px-5 py-4 text-white bg-primary-600 mb-5">
                <p className="flex items-center gap-3"><span className="text-section font-bold">{short(hero.school)} 원서접수{hero.end ? '' : ' 시작'}</span><span className="text-screen font-bold">{dd === 0 ? 'D-day' : `D-${dd}`}</span></p>
                <p className="text-caption text-primary-100 mt-1">{hero.end ? `${dot(hero.end)} 마감 · 가장 먼저 챙겨야 할 일정` : `${dot(hero.apply_start as string)} 시작${hero.apply_period ? ` · ${hero.apply_period}` : ''}`}</p>
              </div>
            );
          })()}
          <div className="flex items-center mb-2.5 px-0.5">
            <p className="text-body font-bold text-neutral-800">다가오는 시험 <span className="text-neutral-500">{exams.length}</span></p>
            <button onClick={() => setOnlyWatch((v) => !v)} className={`ml-auto text-caption font-bold text-primary-600`}>{onlyWatch ? '관심 학교만 보는 중' : `관심 학교만 보기${watch.size ? ` (${watch.size})` : ''}`}</button>
          </div>
          {exams.length === 0 ? (
            <div className="rounded-card bg-paper"><EmptyState title={onlyWatch ? '관심 학교 시험 일정이 아직 없어요' : '확정된 시험 일정이 아직 없어요'} desc="학교별 모집요강이 나오면 바로 채워져요." /></div>
          ) : (
            <div className="rounded-card bg-paper overflow-hidden">
              {exams.slice(0, 30).map((r, i) => {
                const d = daysBetween(today, r.written_exam_date as string);
                const on = watch.has(r.school);
                return (
                  <div key={r.school} className={`flex items-center gap-4 px-4 py-3.5 ${i > 0 ? 'border-t border-line' : ''}`}>
                    <span className="w-14 text-center text-section font-bold tabular-nums" style={{ color: ddColor() }}>{d === 0 ? 'D-day' : `D-${d}`}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-body font-bold text-neutral-900 truncate">{short(r.school)} 편입 필기{(r.status || '').includes('예고') ? ' (예고)' : ''}</span>
                      <span className="block text-micro text-neutral-600">{dot(r.written_exam_date as string)} 시험</span>
                    </span>
                    <button onClick={() => toggle(r.school)} aria-label={on ? '관심 학교에서 빼기' : '관심 학교로 표시'} className="p-1">
                      <Star size={22} strokeWidth={1.6} className={on ? 'text-primary-600 fill-primary-600' : 'text-neutral-500'} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <button onClick={onOpenCalendar} className="w-full mt-4 text-caption font-bold text-primary-600">편입 공식 달력 전체 보기</button>
        </>
      )}
    </div>
  );
}
