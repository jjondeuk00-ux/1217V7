// 실제 지도(타일)가 아니라, 서울 느낌의 '대략적인 맵 그림' 위에 권역별로 학교를 배치한 디자인용 뷰.
// 한강을 기준으로 강북(위)·강남(아래)로 나눠, 방향감만 살린 스타일라이즈드 맵.

const NORTH = [
  { key: 'seobu', name: '서부·서북', schools: ['연세대', '이화여대', '홍익대', '서강대', '숙명여대', '명지대'] },
  { key: 'dosim', name: '도심·성북', schools: ['고려대', '경희대', '한국외대', '서울시립대', '성균관대', '동국대', '한성대', '성신여대', '서경대', '상명대'] },
  { key: 'dongbuk', name: '동북(노원·도봉)', schools: ['광운대', '서울과기대', '서울여대', '삼육대', '국민대', '덕성여대', '동덕여대'] },
];
const SOUTH = [
  { key: 'gangnam', name: '한강 이남·성동', schools: ['중앙대', '숭실대', '건국대', '세종대', '한양대'] },
  { key: 'oegwak', name: '외곽(부천 등)', schools: ['가톨릭대'] },
];

export const MAP_SCHOOLS = [...NORTH, ...SOUTH].flatMap(r => r.schools);

function Zone({ name, schools, onSelect }: { name: string; schools: string[]; onSelect: (s: string) => void }) {
  if (schools.length === 0) return null;
  return (
    <div className="rounded-xl bg-paper/70 border border-paper/80 backdrop-blur-sm p-2">
      <p className="text-micro font-bold text-neutral-600 mb-1.5">{name}</p>
      <div className="flex flex-wrap gap-1">
        {schools.map(s => (
          <button
            key={s}
            onClick={() => onSelect(s)}
            className="text-micro font-bold text-white bg-primary-600 hover:bg-primary-600 active:scale-95 transition-all rounded-full px-2 py-1 shadow-sm"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AdmissionsMap({ schools, onSelect }: { schools: string[]; onSelect: (s: string) => void }) {
  const has = (s: string) => schools.includes(s);
  const filt = (list: string[]) => list.filter(has);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-primary-200" style={{ background: 'linear-gradient(155deg,#8b859b 0%,#8b859b 55%,#e9f1f4 100%)' }}>
      {/* 한강 느낌의 대각선 밴드 */}
      <div className="pointer-events-none absolute left-[-15%] right-[-15%] top-[46%] h-9 -rotate-6 bg-primary-200 opacity-80" />
      <div className="pointer-events-none absolute right-3 top-[47%] text-micro font-bold text-[#5b86ad] -rotate-6">한강</div>

      <div className="relative p-3">
        <p className="text-micro font-bold text-neutral-500 mb-1.5">⬆ 강북</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {NORTH.map(r => <Zone key={r.key} name={r.name} schools={filt(r.schools)} onSelect={onSelect} />)}
        </div>

        <div className="h-9" />

        <p className="text-micro font-bold text-neutral-500 mb-1.5">⬇ 강남 · 성동</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SOUTH.map(r => <Zone key={r.key} name={r.name} schools={filt(r.schools)} onSelect={onSelect} />)}
        </div>
      </div>
    </div>
  );
}
