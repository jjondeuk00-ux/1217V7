import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Trash2, Volume2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchWordImage, cleanWordKey } from '@/lib/wordImage';
import { fetchVocabExtra } from '@/lib/vocabExtra';
import { nextReviewLabel } from '@/lib/vocabDue';
import { speakEn } from '@/lib/reviewStats';
import type { VocabRow } from '@/components/VocabTab';

// 단어 목록 한 줄: 단어 · 뜻 · (오늘 / D-n / 외움) · 발음. 누르면 줄 아래로 자세히가 펼쳐져요.
// 선택 모드에서는 앞에 동그라미가 생기고, 누르면 선택/해제돼요.
export function WordRow({ row, shared, canMark, selectMode, selected, enriching, enrichErr, onToggleSelect, onSetKnown, onRemove }: {
  row: VocabRow;
  shared?: boolean;          // 멘토(남의) 단어 → 삭제 불가
  canMark?: boolean;         // 외움/모름 변경 가능
  selectMode?: boolean;
  selected?: boolean;
  enriching: boolean;
  enrichErr?: string;
  onToggleSelect: () => void;
  onSetKnown: (learned: boolean) => void;
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const expanded = open && !selectMode;
  const [detail, setDetail] = useState<{ collocations?: string; synonyms?: string; derivatives?: string } | null>(null);
  useEffect(() => {
    if (!expanded || !row.enriched || detail || row.collocations !== undefined) return;
    supabase.from('vocabulary').select('collocations, synonyms, derivatives').eq('id', row.id).maybeSingle()
      .then(({ data }) => { if (data) setDetail(data as { collocations?: string; synonyms?: string; derivatives?: string }); });
  }, [expanded, row.enriched, row.id, detail, row.collocations]);
  const [extra, setExtra] = useState<{ ipa?: string | null; etymology?: string | null }>({});
  const extraTried = useRef(false);
  useEffect(() => {
    if (!expanded || extraTried.current) return;
    extraTried.current = true;
    (async () => {
      let ipa = row.ipa ?? null; let ety = row.etymology ?? null;
      if (row.ipa === undefined && row.etymology === undefined) {
        const { data } = await supabase.from('vocabulary').select('ipa, etymology').eq('id', row.id).maybeSingle();
        const d = data as { ipa?: string | null; etymology?: string | null } | null;
        ipa = d?.ipa ?? null; ety = d?.etymology ?? null;
        if (ipa || ety) setExtra({ ipa, etymology: ety });
      }
      if (!ipa || !ety) {
        const x = await fetchVocabExtra(row.id);
        if (x) setExtra({ ipa: ipa || x.ipa, etymology: ety || x.etymology });
      }
    })();
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps
  const ipaText = extra.ipa ?? row.ipa ?? null;
  const etyText = extra.etymology ?? row.etymology ?? null;
  const info = detail ?? row;
  const due = nextReviewLabel(row);

  const speak = () => speakEn(row.en);

  const [mne, setMne] = useState<string | null>(row.mnemonic ?? null);
  const [mneLoading, setMneLoading] = useState(false);
  const [mneErr, setMneErr] = useState('');
  const mneTried = useRef(false);
  useEffect(() => {
    if (!expanded || mne || mneTried.current) return;
    mneTried.current = true;
    setMneLoading(true); setMneErr('');
    const key = cleanWordKey(row.en) || row.en.toLowerCase().trim();
    supabase.from('word_mnemonics').select('mnemonic').eq('word_key', key).maybeSingle().then(({ data }) => {
      setMneLoading(false);
      if (data?.mnemonic) setMne(data.mnemonic);
      else setMneErr('이 단어의 암기 꿀팁은 준비 중이에요.');
    }, () => { setMneLoading(false); setMneErr('암기 꿀팁을 불러오지 못했어요.'); });
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgErr, setImgErr] = useState('');
  const imgTried = useRef(false);
  useEffect(() => {
    if (!expanded || imgTried.current) return;
    imgTried.current = true;
    setImgLoading(true); setImgErr('');
    fetchWordImage(row.en, row.ko, row.example).then(
      (u) => { if (u) setImgUrl(u); else setImgErr('그림을 준비하고 있어요'); setImgLoading(false); },
      () => { setImgErr('그림을 불러오지 못했어요'); setImgLoading(false); },
    );
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  const secTitle = 'text-[12px] font-bold text-[#734db8] mb-1';
  const metaEl = row.learned
    ? <span className="text-[12px] font-bold text-[#3d8f61]">외움</span>
    : due === '오늘'
      ? <span className="text-[12px] font-bold text-[#734db8]">오늘</span>
      : <span className="text-[12px] text-[#a39bb5]">{due}</span>;

  return (
    <div className={selected ? 'bg-[#faf7ff]' : ''}>
      <div role="button" tabIndex={0}
        onClick={() => (selectMode ? onToggleSelect() : setOpen(o => !o))}
        onKeyDown={e => { if (e.key === 'Enter') (selectMode ? onToggleSelect() : setOpen(o => !o)); }}
        className="flex items-center gap-3 px-[18px] py-3.5 min-h-[56px] cursor-pointer">
        {selectMode && (
          <span className={`shrink-0 w-[22px] h-[22px] rounded-full flex items-center justify-center ${selected ? 'bg-[#734db8]' : 'border-[1.5px] border-[#d8cfe9]'}`}>
            {selected && <Check size={14} strokeWidth={3} className="text-white" />}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-[16px] font-bold text-[#1a1721] truncate">{row.en}</p>
          <p className={`text-[13px] truncate mt-0.5 ${row.ko ? 'text-[#6f6a80]' : 'text-[#b8b1c8]'}`}>{row.ko || '뜻 없음'}</p>
        </div>
        <span className="shrink-0">{metaEl}</span>
        <button onClick={e => { e.stopPropagation(); speak(); }} aria-label="발음 듣기" className="shrink-0 -mr-2 w-9 h-9 flex items-center justify-center text-[#c3b8db]"><Volume2 size={17} /></button>
      </div>

      {expanded && (
        <div className="px-[18px] pb-5 space-y-4">
          <div className="pt-1">
            {ipaText && <p className="text-[13px] text-[#8b859b]">{ipaText}</p>}
          </div>
          <div className="flex justify-center">
            {imgLoading ? (
              <div className="w-40 h-40 rounded-[18px] bg-[#f6f3fb] flex items-center justify-center"><Loader2 size={20} className="animate-spin text-[#a58ad6]" /></div>
            ) : imgUrl ? (
              <img src={imgUrl} alt={row.en} loading="lazy" className="w-40 h-40 object-contain rounded-[18px] bg-[#f6f3fb] p-1" />
            ) : (
              <div className="w-40 h-40 rounded-[18px] bg-[#f6f3fb] flex items-center justify-center text-[12px] text-[#8b859b] text-center px-3">{imgErr}</div>
            )}
          </div>

          {row.example && (
            <div>
              <p className={secTitle}>예문</p>
              <p className="text-[14px] text-[#1a1721] leading-relaxed whitespace-pre-wrap break-words">{row.example}</p>
            </div>
          )}

          <div>
            <p className={secTitle}>확장 정보</p>
            {enriching ? (
              <p className="inline-flex items-center gap-1 text-[#8b859b] text-[13px]"><Loader2 size={12} className="animate-spin" /> 정보를 만드는 중이에요</p>
            ) : row.enriched ? (
              (info.collocations || info.synonyms || info.derivatives || etyText) ? (
                <div className="space-y-1.5 text-[14px]">
                  <InfoRow label="동의어" value={info.synonyms} />
                  <InfoRow label="콜로케이션" value={info.collocations} />
                  <InfoRow label="파생어" value={info.derivatives} />
                  <InfoRow label="어원" value={etyText ?? undefined} />
                </div>
              ) : detail === null && row.collocations === undefined ? (
                <p className="inline-flex items-center gap-1 text-[#8b859b] text-[13px]"><Loader2 size={12} className="animate-spin" /> 불러오는 중…</p>
              ) : (
                <p className="text-[#8b859b] text-[13px]">저장된 확장 정보가 비어 있어요.</p>
              )
            ) : enrichErr ? (
              <p className="text-[#d65454] text-[13px]">{enrichErr}</p>
            ) : (
              <p className="text-[#8b859b] text-[13px]">아직 만들지 않았어요. 선택 모드에서 '이것도 알자'로 만들 수 있어요.</p>
            )}
          </div>

          <div>
            <p className={secTitle}>암기 꿀팁</p>
            {mneLoading ? (
              <p className="inline-flex items-center gap-1 text-[#8b859b] text-[13px]"><Loader2 size={12} className="animate-spin" /> 불러오는 중…</p>
            ) : mne ? (
              <p className="text-[14px] text-[#1a1721] leading-relaxed whitespace-pre-wrap">{mne}</p>
            ) : (
              <p className="text-[13px] text-[#8b859b]">{mneErr}</p>
            )}
          </div>

          <div className="flex items-center gap-3">
            {canMark && (
              <div className="inline-flex rounded-[12px] bg-[#ebe4f8] p-1">
                <button onClick={() => onSetKnown(true)} className={`min-h-[36px] px-4 text-[13px] font-bold rounded-[9px] ${row.learned ? 'bg-white text-[#4b2c83] shadow-sm' : 'text-[#6f6a80]'}`}>외움</button>
                <button onClick={() => onSetKnown(false)} className={`min-h-[36px] px-4 text-[13px] font-bold rounded-[9px] ${!row.learned ? 'bg-white text-[#4b2c83] shadow-sm' : 'text-[#6f6a80]'}`}>모름</button>
              </div>
            )}
            {row.attempt_count > 0 && <span className="text-[12px] text-[#a39bb5]">틀림 {row.wrong_count}/{row.attempt_count}</span>}
            {shared
              ? <span className="ml-auto text-[12px] text-[#a39bb5]">멘토 단어장</span>
              : <button onClick={() => onRemove(row.id)} className="ml-auto inline-flex items-center gap-1 min-h-[36px] px-2 text-[13px] font-bold text-[#d65454]"><Trash2 size={15} /> 삭제</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div>
      <span className="text-[12px] font-bold text-[#8b859b] mr-1.5">{label}</span>
      <span className="text-[#1a1721] whitespace-pre-wrap leading-relaxed">{value}</span>
    </div>
  );
}
