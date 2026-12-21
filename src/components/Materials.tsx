import { useState } from 'react';
import { AdmissionsView } from '@/components/AdmissionsView';
import { ExamCalendar } from '@/components/ExamCalendar';

// 일정정리해요: 모집요강 / 시험일정(캘린더) 하위 탭
export function Materials() {
  const [tab, setTab] = useState<'admissions' | 'calendar'>('admissions');
  return (
    <div>
      <div className="flex gap-2 mt-4">
        {([['admissions', '🎓 모집요강'], ['calendar', '📅 캘린더']] as ['admissions' | 'calendar', string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex-1 text-caption font-bold py-2.5 rounded-xl border transition-colors ${
              tab === id ? 'bg-primary-600 text-white border-primary-600' : 'bg-paper text-neutral-600 border-line'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'admissions' ? <AdmissionsView /> : <ExamCalendar />}
    </div>
  );
}
