import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Trash2, Volume2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchWordImage, cleanWordKey } from '@/lib/wordImage';
import { fetchVocabExtra } from '@/lib/vocabExtra';
import { nextReviewLabel } from '@/lib/vocabDue';
import { speakEn } from '@/lib/reviewStats';
import type { VocabRow } from '@/components/VocabTab';

// 단어 목록 한 줄: 단어 · 뜻 · (오늘 / D-n / 외움) · 발음. 누르면 줄 아래로 자세히가 펼쳐져요.
// 앞의 체크박스로 단어를 골라요(체크한 단어로 시험 · 옮기기 · 삭제). 체크박스는 줄 펼치기와 따로 동작해요.
export function WordRow({ row, shared, canMark, selectable, selected, enriching, enrichErr, onToggleSelect, onSetKnown, onRemove }: {
  row: VocabRow;
  shared?: boolean;          // 멘토(남의) 단어 → 삭제 불가
  canMark?: boolean;         // 외움/모름 변경 가능
  selectable?: boolean;      // 체크박스 보이기 (멘토가 학생 단어를 볼 때는 숨김)
  selected?: boolean;
  enriching: boolean;
  enrichErr?: string;
  onToggleSelect: () => void;
  onSetKnown: (learned: boolean) => void;
  onRemove: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const expanded = open;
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

  const secTitle = 'text-micro font-bold text-primary-600 mb-1';
  const metaEl = row.learned
    ? <span className="inline-flex items-center rounded-pill bg-success-soft px-2 py-0.5 text-micro font-bold text-success">외움</span>
    : due === '오늘'
      ? <span className="inline-flex items-center rounded-pill bg-primary-100 px-2 py-0.5 text-micro font-bold text-primary-700">오늘 복습</span>
      : <span className="text-micro text-neutral-500">{due}</span>;

  return (
    <div className={selected ? 'bg-primary-50' : ''}>
      {/* 줄 안에 버튼을 겹치지 않게: 체크 · 단어(펼치기) · 발음 버튼을 나란히 둬요 */}
      <div className={`flex items-center gap-3 min-h-[56px] ${selectable ? 'pl-2 pr-[18px]' : 'px-4'}`}>
        {selectable && (
          <button type="button" role="checkbox" aria-checked={!!selected} aria-label={`${row.en} 체크`}
            onClick={onToggleSelect}
            className="shrink-0 -my-2 -mr-1 w-11 h-11 flex items-center justify-center">
            <span className={`w-[22px] h-[22px] rounded-lg flex items-center justify-center transition-colors ${selected ? 'bg-primary-600' : 'bg-paper border-[1.5px] border-primary-300'}`}>
              {selected && <Check size={15} strokeWidth={3} className="text-white" />}
            </span>
          </button>
        )}
        <button type="button" aria-expanded={!!expanded} onClick={() => setOpen(o => !o)}
          className="flex-1 min-w-0 flex items-center gap-3 py-3.5 text-left">
          <span className="block flex-1 min-w-0">
            <span className="block text-section font-bold text-neutral-900 truncate">{row.en}</span>
            <span className={`block text-caption truncate mt-0.5 ${row.ko ? 'text-neutral-600' : 'text-neutral-500 italic'}`}>{row.ko || '뜻 없음'}</span>
          </span>
          <span className="shrink-0">{metaEl}</span>
        </button>
        <button type="button" onClick={speak} aria-label="발음 듣기" className="shrink-0 -mr-2 w-10 h-10 rounded-full flex items-center justify-center text-neutral-500 hover:bg-primary-100 hover:text-primary-600 active:bg-primary-100 transition-colors"><Volume2 size={18} /></button>
      </div>

      {expanded && (
        <div className="px-4 pb-5 space-y-4">
          <div className="pt-1">
            {ipaText && <p className="text-caption text-neutral-500">{ipaText}</p>}
          </div>
          <div className="flex justify-center">
            {imgLoading ? (
              <div className="w-40 h-40 rounded-card bg-neutral-100 flex items-center justify-center"><Loader2 size={20} className="animate-spin text-primary-700" /></div>
            ) : imgUrl ? (
              <img src={imgUrl} alt={row.en} loading="lazy" className="w-40 h-40 object-contain rounded-card bg-neutral-100 p-1" />
            ) : (
              <div className="w-40 h-40 rounded-card bg-neutral-100 flex items-center justify-center text-micro text-neutral-500 text-center px-3">{imgErr}</div>
            )}
          </div>

          {row.example && (
            <div>
              <p className={secTitle}>예문</p>
              <p className="text-body text-neutral-900 leading-relaxed whitespace-pre-wrap break-words">{row.example}</p>
            </div>
          )}

          <div>
            <p className={secTitle}>확장 정보</p>
            {enriching ? (
              <p className="inline-flex items-center gap-1 text-neutral-500 text-caption"><Loader2 size={12} className="animate-spin" /> 정보를 만드는 중이에요</p>
            ) : row.enriched ? (
              (info.collocations || info.synonyms || info.derivatives || etyText) ? (
                <div className="space-y-1.5 text-body">
                  <InfoRow label="동의어" value={info.synonyms} />
                  <InfoRow label="콜로케이션" value={info.collocations} />
                  <InfoRow label="파생어" value={info.derivatives} />
                  <InfoRow label="어원" value={etyText ?? undefined} />
                </div>
              ) : detail === null && row.collocations === undefined ? (
                <p className="inline-flex items-center gap-1 text-neutral-500 text-caption"><Loader2 size={12} className="animate-spin" /> 불러오는 중…</p>
              ) : (
                <p className="text-neutral-500 text-caption">저장된 확장 정보가 비어 있어요.</p>
              )
            ) : enrichErr ? (
              <p className="text-danger text-caption">{enrichErr}</p>
            ) : (
              <p className="text-neutral-500 text-caption">아직 만들지 않았어요. 단어를 체크하고 아래 '이것도 알자'로 만들 수 있어요.</p>
            )}
          </div>

          <div>
            <p className={secTitle}>암기 꿀팁</p>
            {mneLoading ? (
              <p className="inline-flex items-center gap-1 text-neutral-500 text-caption"><Loader2 size={12} className="animate-spin" /> 불러오는 중…</p>
            ) : mne ? (
              <p className="text-body text-neutral-900 leading-relaxed whitespace-pre-wrap">{mne}</p>
            ) : (
              <p className="text-caption text-neutral-500">{mneErr}</p>
            )}
          </div>

          <div className="flex items-center gap-3">
            {canMark && (
              <div className="inline-flex rounded-control bg-primary-200 p-1">
                <button onClick={() => onSetKnown(true)} className={`min-h-[36px] px-4 text-caption font-bold rounded-lg ${row.learned ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-600'}`}>외움</button>
                <button onClick={() => onSetKnown(false)} className={`min-h-[36px] px-4 text-caption font-bold rounded-lg ${!row.learned ? 'bg-paper text-primary-800 shadow-sm' : 'text-neutral-600'}`}>모름</button>
              </div>
            )}
            {row.attempt_count > 0 && <span className="text-micro text-neutral-500">틀림 {row.wrong_count}/{row.attempt_count}</span>}
            {shared
              ? <span className="ml-auto text-micro text-neutral-500">멘토 단어장</span>
              : <button onClick={() => onRemove(row.id)} className="ml-auto inline-flex items-center gap-1 min-h-[36px] px-2 text-caption font-bold text-danger"><Trash2 size={15} /> 삭제</button>}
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
      <span className="text-micro font-bold text-neutral-500 mr-1.5">{label}</span>
      <span className="text-neutral-900 whitespace-pre-wrap leading-relaxed">{value}</span>
    </div>
  );
}
