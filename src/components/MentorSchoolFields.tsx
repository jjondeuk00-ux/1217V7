import type { MentorSchool } from '@/types';
import { REGIONS, TRACKS, DEPARTMENTS, type Track } from '@/lib/schools';

// 멘토 학교/학과 인증 드롭다운 (지역 → 학교 → 계열 → 학과 순 종속 선택)
export function MentorSchoolFields({ value, onChange }: {
  value: MentorSchool;
  onChange: (v: MentorSchool) => void;
}) {
  const schools = REGIONS.find(r => r.name === value.region)?.schools ?? [];
  const depts = value.track === '문과' || value.track === '이과' ? DEPARTMENTS[value.track as Track] : [];

  const selCls = 'w-full border border-neutral-300 rounded-control px-3 py-2.5 text-caption text-neutral-900 outline-none focus:border-primary-600 bg-paper disabled:bg-primary-50 disabled:text-neutral-500';
  const labelCls = 'block text-micro font-bold text-neutral-600 mb-1.5';

  return (
    <div className="space-y-3 rounded-control bg-primary-50 p-3">
      <p className="text-micro font-bold text-primary-800">학교·학과 인증 (멘토 필수)</p>

      <div>
        <label className={labelCls}>지역</label>
        <select aria-label="지역"
          className={selCls}
          value={value.region}
          onChange={e => onChange({ ...value, region: e.target.value, school: '' })}
        >
          <option value="">지역 선택</option>
          {REGIONS.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
      </div>

      <div>
        <label className={labelCls}>학교 <span className="font-normal text-neutral-600">(편입 시행 학교)</span></label>
        <select aria-label="학교"
          className={selCls}
          value={value.school}
          disabled={!value.region}
          onChange={e => onChange({ ...value, school: e.target.value })}
        >
          <option value="">{value.region ? '학교 선택' : '지역을 먼저 선택'}</option>
          {schools.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <div>
        <label className={labelCls}>계열</label>
        <select aria-label="계열"
          className={selCls}
          value={value.track}
          onChange={e => onChange({ ...value, track: e.target.value, department: '' })}
        >
          <option value="">문과 / 이과 선택</option>
          {TRACKS.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      <div>
        <label className={labelCls}>학과</label>
        <select aria-label="학과"
          className={selCls}
          value={value.department}
          disabled={!value.track}
          onChange={e => onChange({ ...value, department: e.target.value })}
        >
          <option value="">{value.track ? '학과 선택' : '계열을 먼저 선택'}</option>
          {depts.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
    </div>
  );
}

// 멘토 인증 4개 필드가 모두 채워졌는지
export function isMentorSchoolComplete(v: MentorSchool): boolean {
  return !!(v.region && v.school && v.track && v.department);
}
