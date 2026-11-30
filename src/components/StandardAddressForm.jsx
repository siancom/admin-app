import React, { useState, useRef, useEffect, useMemo } from 'react';
import { MapPin, Sparkles, CheckCircle2, AlertCircle, Search, Loader2, ClipboardPaste, X } from 'lucide-react';
import {
  searchThaiAddresses,
  smartParseFullAddress,
  formatStandardAddress,
  validateStandardAddress,
  isBangkokProvince,
} from '../utils/thaiAddress';

const THEME_STYLES = {
  teal: {
    ring: 'focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20',
    badge: 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100',
    btn: 'bg-teal-600 hover:bg-teal-700 text-white',
    highlight: 'hover:bg-teal-50 text-teal-700',
    zipText: 'text-teal-600 bg-teal-50 border-teal-200',
  },
  blue: {
    ring: 'focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
    btn: 'bg-blue-600 hover:bg-blue-700 text-white',
    highlight: 'hover:bg-blue-50 text-blue-700',
    zipText: 'text-blue-600 bg-blue-50 border-blue-200',
  },
  purple: {
    ring: 'focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20',
    badge: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100',
    btn: 'bg-purple-600 hover:bg-purple-700 text-white',
    highlight: 'hover:bg-purple-50 text-purple-700',
    zipText: 'text-purple-600 bg-purple-50 border-purple-200',
  },
  orange: {
    ring: 'focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20',
    badge: 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100',
    btn: 'bg-orange-500 hover:bg-orange-600 text-white',
    highlight: 'hover:bg-orange-50 text-orange-700',
    zipText: 'text-orange-600 bg-orange-50 border-orange-200',
  },
};

export default function StandardAddressForm({
  value = {},
  onChange,
  showRecipient = true,
  showSmartPaste = true,
  showPreview = true,
  required = false,
  compact = false,
  onSearchByPhone = null,
  isSearchingPhone = false,
  accentColor = 'teal',
}) {
  const theme = THEME_STYLES[accentColor] || THEME_STYLES.teal;

  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState('');

  const [activeField, setActiveField] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const areaContainerRef = useRef(null);

  const safeVal = {
    name: value?.name ?? '',
    phone: value?.phone ?? '',
    addressNo: value?.addressNo ?? '',
    subDistrict: value?.subDistrict ?? '',
    district: value?.district ?? '',
    province: value?.province ?? '',
    zipcode: value?.zipcode ?? '',
  };

  const emitChange = (patch) => {
    if (typeof onChange === 'function') {
      onChange({ ...safeVal, ...patch });
    }
  };

  // ปิดรายการแนะนำเมื่อคลิกข้างนอก (รองรับทั้ง Mouse และ Touch บนมือถือ LINE LIFF)
  useEffect(() => {
    const handleOutside = (e) => {
      if (areaContainerRef.current && !areaContainerRef.current.contains(e.target)) {
        setActiveField(null);
        setSuggestions([]);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const handleAreaInput = (field, text) => {
    const cleaned = field === 'zipcode' ? text.replace(/\D/g, '').slice(0, 5) : text;
    emitChange({ [field]: cleaned });
    setActiveField(field);
    if (cleaned.trim().length >= 1) {
      const results = searchThaiAddresses(cleaned, field === 'zipcode' ? 'zipcode' : 'all', 25);
      setSuggestions(results);
      setHighlightIdx(results.length > 0 ? 0 : -1);
    } else {
      setSuggestions([]);
      setHighlightIdx(-1);
    }
  };

  const handleAreaFocus = (field) => {
    setActiveField(field);
    const cur = safeVal[field] || '';
    if (cur.trim().length >= 1) {
      const results = searchThaiAddresses(cur, field === 'zipcode' ? 'zipcode' : 'all', 25);
      setSuggestions(results);
      setHighlightIdx(results.length > 0 ? 0 : -1);
    }
  };

  const selectSuggestion = (item) => {
    emitChange({
      subDistrict: item.subDistrict,
      district: item.district,
      province: item.province,
      zipcode: item.zipcode,
    });
    setSuggestions([]);
    setActiveField(null);
    setHighlightIdx(-1);
  };

  const handleAreaKeyDown = (e) => {
    if (!suggestions.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter' && highlightIdx >= 0 && suggestions[highlightIdx]) {
      e.preventDefault();
      selectSuggestion(suggestions[highlightIdx]);
    } else if (e.key === 'Escape') {
      setSuggestions([]);
      setActiveField(null);
    }
  };

  const applySmartPaste = (rawText) => {
    const txt = String(rawText || '').trim();
    if (!txt) return;
    const parsed = smartParseFullAddress(txt, { extractRecipient: showRecipient });
    const nextPatch = {};
    if (showRecipient && parsed.name) nextPatch.name = parsed.name;
    if (showRecipient && parsed.phone) nextPatch.phone = parsed.phone;
    if (parsed.addressNo) nextPatch.addressNo = parsed.addressNo;
    if (parsed.subDistrict) nextPatch.subDistrict = parsed.subDistrict;
    if (parsed.district) nextPatch.district = parsed.district;
    if (parsed.province) nextPatch.province = parsed.province;
    if (parsed.zipcode) nextPatch.zipcode = parsed.zipcode;

    emitChange(nextPatch);
    setPasteText('');
    setIsPasteOpen(false);
    setPasteFeedback('แยกข้อมูลที่อยู่อัตโนมัติเรียบร้อยแล้ว');
    setTimeout(() => setPasteFeedback(''), 3000);
  };

  const handleClipboardPaste = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          applySmartPaste(clip);
          return;
        }
      }
      setIsPasteOpen(true);
    } catch {
      setIsPasteOpen(true);
    }
  };

  const validation = useMemo(
    () => validateStandardAddress(safeVal, { requireRecipient: showRecipient }),
    [safeVal.name, safeVal.phone, safeVal.addressNo, safeVal.subDistrict, safeVal.district, safeVal.province, safeVal.zipcode, showRecipient]
  );

  const previewText = useMemo(
    () => formatStandardAddress(safeVal, { includeRecipient: showRecipient }),
    [safeVal.name, safeVal.phone, safeVal.addressNo, safeVal.subDistrict, safeVal.district, safeVal.province, safeVal.zipcode, showRecipient]
  );

  const inputPad = compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm';
  const labelCls = 'block text-[11px] font-bold text-slate-600 mb-1';
  const inputCls = `w-full bg-white border border-slate-200 rounded-xl font-bold text-slate-800 placeholder:font-normal placeholder:text-slate-400 outline-none transition-all ${inputPad} ${theme.ring}`;

  const isBkk = isBangkokProvince(safeVal.province);

  return (
    <div className="space-y-3">
      {/* แถบเครื่องมือวางข้อความที่อยู่อัตโนมัติ (Smart Paste) */}
      {showSmartPaste && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPasteOpen((v) => !v)}
                className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${theme.badge}`}
              >
                <Sparkles size={13} />
                <span>วางข้อความที่อยู่ด่วน (แยกช่องอัตโนมัติ)</span>
              </button>
              <button
                type="button"
                onClick={handleClipboardPaste}
                title="วางจากคลิปบอร์ดทันที"
                className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 flex items-center gap-1 transition-all cursor-pointer active:scale-95"
              >
                <ClipboardPaste size={13} />
                <span className="hidden sm:inline">วางจากคลิปบอร์ด</span>
              </button>
            </div>
            {pasteFeedback && (
              <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1 animate-in fade-in">
                <CheckCircle2 size={13} /> {pasteFeedback}
              </span>
            )}
          </div>

          {isPasteOpen && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 animate-in fade-in">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-700">
                  วางชื่อ เบอร์โทร และที่อยู่รวมกัน (เช่น คัดลอกจากแชท LINE หรือ Shopee)
                </span>
                <button
                  type="button"
                  onClick={() => setIsPasteOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-0.5"
                >
                  <X size={14} />
                </button>
              </div>
              <textarea
                rows={2}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="เช่น คุณสมหญิง ใจดี 089-123-4567 99/8 ม.4 ซอยวัดบ่อผุด ต.บ่อผุด อ.เกาะสมุย สุราษฎร์ธานี 84320"
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 outline-none focus:border-teal-500 resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasteText('');
                    setIsPasteOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-200/60"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => applySmartPaste(pasteText)}
                  disabled={!pasteText.trim()}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs disabled:opacity-40 transition-all flex items-center gap-1 ${theme.btn}`}
                >
                  <Sparkles size={12} /> แยกช่องอัตโนมัติ
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ส่วนที่ 1: ชื่อ-นามสกุลผู้รับ และเบอร์โทรศัพท์ */}
      {showRecipient && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className={labelCls}>
              ชื่อ-นามสกุลผู้รับ {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              value={safeVal.name}
              onChange={(e) => emitChange({ name: e.target.value })}
              placeholder="ระบุชื่อ-นามสกุลผู้รับพัสดุ"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>
              เบอร์โทรศัพท์ผู้รับ {required && <span className="text-rose-500">*</span>}
            </label>
            <div className="flex gap-1.5">
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={safeVal.phone}
                onChange={(e) => emitChange({ phone: e.target.value.replace(/[^0-9]/g, '').slice(0, 10) })}
                placeholder="08XXXXXXXX (10 หลัก)"
                className={`${inputCls} font-mono tracking-wide`}
              />
              {typeof onSearchByPhone === 'function' && (
                <button
                  type="button"
                  onClick={onSearchByPhone}
                  disabled={isSearchingPhone}
                  title="ดึงที่อยู่ลูกค้าจากเบอร์โทรศัพท์"
                  className="px-3 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-200 rounded-xl font-bold flex items-center justify-center transition-colors shrink-0 disabled:opacity-50"
                >
                  {isSearchingPhone ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ส่วนที่ 2: บ้านเลขที่ / หมู่ / หมู่บ้าน / อาคาร / ซอย / ถนน */}
      <div>
        <label className={labelCls}>
          บ้านเลขที่ / หมู่ / หมู่บ้าน / อาคาร / ซอย / ถนน {required && <span className="text-rose-500">*</span>}
        </label>
        <textarea
          rows={2}
          value={safeVal.addressNo}
          onChange={(e) => emitChange({ addressNo: e.target.value })}
          placeholder="เช่น 123/45 หมู่ 2 หมู่บ้าน... ซอย... ถนน..."
          className={`${inputCls} resize-none leading-relaxed`}
        />
      </div>

      {/* ส่วนที่ 3: ตำบล/แขวง • อำเภอ/เขต • จังหวัด • รหัสไปรษณีย์ (พร้อมระบบเดาที่อยู่อัตโนมัติทั่วไทย) */}
      <div ref={areaContainerRef} className="relative">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className={labelCls}>
              {isBkk ? 'แขวง' : 'ตำบล / แขวง'} {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              value={safeVal.subDistrict}
              onChange={(e) => handleAreaInput('subDistrict', e.target.value)}
              onFocus={() => handleAreaFocus('subDistrict')}
              onKeyDown={handleAreaKeyDown}
              placeholder="พิมพ์เพื่อค้นหา เช่น บ่อผุด"
              autoComplete="off"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>
              {isBkk ? 'เขต' : 'อำเภอ / เขต'} {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              value={safeVal.district}
              onChange={(e) => handleAreaInput('district', e.target.value)}
              onFocus={() => handleAreaFocus('district')}
              onKeyDown={handleAreaKeyDown}
              placeholder="เช่น เกาะสมุย"
              autoComplete="off"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>
              จังหวัด {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              value={safeVal.province}
              onChange={(e) => handleAreaInput('province', e.target.value)}
              onFocus={() => handleAreaFocus('province')}
              onKeyDown={handleAreaKeyDown}
              placeholder="เช่น สุราษฎร์ธานี"
              autoComplete="off"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>
              รหัสไปรษณีย์ {required && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              value={safeVal.zipcode}
              onChange={(e) => handleAreaInput('zipcode', e.target.value)}
              onFocus={() => handleAreaFocus('zipcode')}
              onKeyDown={handleAreaKeyDown}
              placeholder="เช่น 84320"
              autoComplete="off"
              className={`${inputCls} font-mono tracking-widest`}
            />
          </div>
        </div>

        {/* รายการตัวเลือกที่อยู่อัตโนมัติ (Autocomplete Dropdown) */}
        {activeField && suggestions.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1.5 z-[300] bg-white border border-slate-200 rounded-2xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-slate-100">
            <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 sticky top-0 border-b border-slate-100 flex justify-between items-center">
              <span>แตะเลือกเพื่อเติม ตำบล • อำเภอ • จังหวัด • รหัสไปรษณีย์ อัตโนมัติ</span>
              <button
                type="button"
                onClick={() => {
                  setSuggestions([]);
                  setActiveField(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                ปิด
              </button>
            </div>
            {suggestions.map((item, idx) => {
              const bkk = isBangkokProvince(item.province);
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={`${item.zipcode}-${item.subDistrict}-${item.district}-${idx}`}
                  type="button"
                  onClick={() => selectSuggestion(item)}
                  className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isHighlighted ? 'bg-teal-50/80 text-teal-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="font-bold leading-snug">
                    {bkk ? `แขวง${item.subDistrict}` : `ต.${item.subDistrict}`}{' '}
                    <span className="text-slate-400 font-normal">•</span>{' '}
                    {bkk ? `เขต${item.district}` : `อ.${item.district}`}{' '}
                    <span className="text-slate-400 font-normal">•</span>{' '}
                    {bkk ? 'กรุงเทพมหานคร' : `จ.${item.province}`}
                  </span>
                  <span className={`font-mono font-black text-[11px] px-2 py-0.5 rounded-md border shrink-0 ${theme.zipText}`}>
                    {item.zipcode}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ส่วนที่ 4: แสดงตัวอย่างที่อยู่มาตรฐานและสถานะความพร้อมจัดส่ง */}
      {showPreview && (safeVal.addressNo || safeVal.subDistrict || safeVal.district || safeVal.province || safeVal.zipcode) && (
        <div
          className={`rounded-xl p-2.5 border text-[11px] transition-colors ${
            validation.isValid
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-amber-50/70 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-1.5 font-black mb-1">
            {validation.isValid ? (
              <>
                <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                <span className="text-emerald-700">ข้อมูลที่อยู่ครบถ้วนตามมาตรฐานขนส่ง</span>
              </>
            ) : (
              <>
                <AlertCircle size={13} className="text-amber-600 shrink-0" />
                <span className="text-amber-700">ยังขาดข้อมูล: {validation.missingFields.join(', ')}</span>
              </>
            )}
          </div>
          {previewText && (
            <div className="text-slate-600 font-medium whitespace-pre-line leading-relaxed pl-5">
              <MapPin size={11} className="inline mr-1 text-slate-400 -mt-0.5" />
              {previewText}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

