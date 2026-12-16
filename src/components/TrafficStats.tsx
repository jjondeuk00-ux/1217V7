import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Loader2, TrendingUp } from 'lucide-react';

// 유입 추적(멘토 전용): ref별 방문 → 가입 전환율. 비멘토는 렌더 안 함.
interface Row { ref: string; visits: number; signups: number; conversion: number }
const REF_LABEL: Record<string, string> = { ig: '인스타', direct: '직접/기타' };

export function TrafficStats() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile?.role !== 'mentor') { setLoading(false); return; }
    supabase.rpc('traffic_stats').then(({ data }) => {
      if (Array.isArray(data)) setRows(data as Row[]);
      setLoading(false);
    });
  }, [profile?.role]);

  if (profile?.role !== 'mentor') return null;
  if (loading) return <div className="rounded-2xl border border-[#eee7f8] bg-white p-4"><Loader2 size={16} className="animate-spin text-[#a39bb5]" /></div>;

  const tot = (rows || []).reduce((s, r) => ({ v: s.v + r.visits, g: s.g + r.signups }), { v: 0, g: 0 });
  const totConv = tot.v > 0 ? Math.round((tot.g / tot.v) * 1000) / 10 : 0;

  return (
    <div className="rounded-2xl border border-[#eee7f8] bg-white p-4">
      <p className="text-[13px] font-extrabold text-[#30253f] inline-flex items-center gap-1.5 mb-2.5"><TrendingUp size={15} className="text-[#4b2c83]" /> 유입 추적 (멘토 전용)</p>
      <div className="overflow-x-auto rounded-xl border border-[#eee7f8]">
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="bg-[#f1ecfa] text-[#6f6a80]">
              <th className="text-left font-bold px-2.5 py-1.5">유입 경로</th>
              <th className="text-right font-bold px-2.5 py-1.5">방문</th>
              <th className="text-right font-bold px-2.5 py-1.5">가입</th>
              <th className="text-right font-bold px-2.5 py-1.5">전환율</th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map(r => (
              <tr key={r.ref} className="border-t border-[#eee7f8]">
                <td className="px-2.5 py-1.5 font-semibold text-[#30253f]">{REF_LABEL[r.ref] || r.ref}</td>
                <td className="px-2.5 py-1.5 text-right tabular-nums">{r.visits}</td>
                <td className="px-2.5 py-1.5 text-right tabular-nums font-bold text-[#4b2c83]">{r.signups}</td>
                <td className="px-2.5 py-1.5 text-right tabular-nums">{r.conversion}%</td>
              </tr>
            ))}
            {(!rows || rows.length === 0) && <tr><td colSpan={4} className="px-2.5 py-3 text-center text-[#a39bb5]">아직 데이터가 없어</td></tr>}
          </tbody>
          {rows && rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[#eee7f8] bg-[#f1ecfa]">
                <td className="px-2.5 py-1.5 font-extrabold">합계</td>
                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{tot.v}</td>
                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums text-[#4b2c83]">{tot.g}</td>
                <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{totConv}%</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-[11px] text-[#a39bb5] mt-2">인스타 바이오 링크를 <b>(도메인)/?ref=ig</b> 로 걸면 ‘인스타’로 집계돼요. 다른 채널은 ?ref=값 으로.</p>
    </div>
  );
}
