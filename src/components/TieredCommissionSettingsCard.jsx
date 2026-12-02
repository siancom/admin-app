import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Loader2, Plus, RotateCcw, Trash2, Calculator } from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  DEFAULT_TIERED_COURSE_COMMISSION,
  calculateTieredCommission,
} from '../utils/payrollUtils';

export default function TieredCommissionSettingsCard({ appSettings, showToast }) {
  const savedCfg = appSettings?.tieredCourseCommission;

  const [enabled, setEnabled] = useState(savedCfg?.enabled !== false);
  const [mode, setMode] = useState(savedCfg?.mode || DEFAULT_TIERED_COURSE_COMMISSION.mode);
  const [tiers, setTiers] = useState(
    Array.isArray(savedCfg?.tiers) && savedCfg.tiers.length > 0
      ? savedCfg.tiers
      : DEFAULT_TIERED_COURSE_COMMISSION.tiers
  );
  const [simSales, setSimSales] = useState('120000');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (savedCfg) {
      setEnabled(savedCfg.enabled !== false);
      setMode(savedCfg.mode || 'progressive');
      if (Array.isArray(savedCfg.tiers) && savedCfg.tiers.length > 0) {
        setTiers(savedCfg.tiers);
      }
    }
  }, [savedCfg]);

  const simResult = useMemo(
    () => calculateTieredCommission(Number(simSales) || 0, { enabled, mode, tiers }),
    [simSales, enabled, mode, tiers]
  );

  const handleTierChange = (idx, field, value) => {
    setTiers((prev) =>
      prev.map((t, i) => {
        if (i !== idx) return t;
        if (field === 'max' && value === '') return { ...t, max: null };
        return { ...t, [field]: Number(value) || 0 };
      })
    );
  };

  const handleAddTier = () => {
    const last = tiers[tiers.length - 1];
    const nextMin = last ? (last.max !== null ? last.max : last.min + 50000) : 0;
    const updated = tiers.map((t, i) =>
      i === tiers.length - 1 && t.max === null ? { ...t, max: nextMin } : t
    );
    setTiers([...updated, { min: nextMin, max: null, rate: (last?.rate || 5) + 2 }]);
  };

  const handleRemoveTier = (idx) => {
    if (tiers.length <= 1) return;
    const next = tiers.filter((_, i) => i !== idx);
    next[next.length - 1] = { ...next[next.length - 1], max: null };
    setTiers(next);
  };

  const handleResetDefault = () => {
    setEnabled(true);
    setMode(DEFAULT_TIERED_COURSE_COMMISSION.mode);
    setTiers(DEFAULT_TIERED_COURSE_COMMISSION.tiers);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const cleanedTiers = tiers
        .map((t) => ({
          min: Math.max(0, Number(t.min) || 0),
          max: t.max === null || t.max === '' ? null : Math.max(0, Number(t.max) || 0),
          rate: Math.max(0, Number(t.rate) || 0),
        }))
        .sort((a, b) => a.min - b.min);

      await setDoc(
        doc(db, 'app_settings', 'financial'),
        {
          tieredCourseCommission: {
            enabled,
            mode,
            tiers: cleanedTiers,
            updatedAt: new Date().toISOString(),
          },
        },
        { merge: true }
      );
      if (showToast) showToast('บันทึกตั้งค่าค่าคอมคอร์สขั้นบันไดเรียบร้อยแล้ว', 'success');
    } catch (err) {
      if (showToast) showToast('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-indigo-200/80">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-xl font-black text-gray-800 flex items-center">
            <Award className="mr-3 text-indigo-500" /> ค่าคอมมิชชันคอร์สแบบขั้นบันได
          </h3>
          <p className="text-sm text-gray-500 mt-0.5">
            ใช้คำนวณเฉพาะ <strong>ยอดขายคอร์ส</strong> (ส่วนสินค้าใช้เรต % ปกติรายบุคคล) พร้อมแสดงแถบความคืบหน้าบนหน้าหลักพนักงาน
          </p>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer bg-indigo-50 border border-indigo-200 px-3.5 py-2 rounded-xl">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 accent-indigo-600"
          />
          <span className="text-xs font-black text-indigo-700">
            {enabled ? 'เปิดใช้งานขั้นบันได' : 'ปิด (ใช้เรตคงที่เดิม)'}
          </span>
        </label>
      </div>

      {/* Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        <button
          type="button"
          onClick={() => setMode('progressive')}
          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
            mode === 'progressive'
              ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-200'
              : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <div className="text-xs font-black text-indigo-700">ขั้นบันไดสะสม (Progressive — แนะนำ)</div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            คิด % สูงขึ้นเฉพาะยอดส่วนที่เกินแต่ละขั้น คุมต้นทุนร้านปลอดภัยที่สุด
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode('retroactive')}
          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
            mode === 'retroactive'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
              : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <div className="text-xs font-black text-amber-700">เหมารวมทุกบาท (Retroactive)</div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            เมื่อยอดทะลุขั้นใหม่ ปรับคูณ % ใหม่ให้กับยอดขายคอร์สทั้งเดือนทันที
          </div>
        </button>
      </div>

      {/* Tiers Editor */}
      <div className="space-y-2 mb-5">
        <div className="grid grid-cols-12 gap-2 text-[11px] font-bold text-gray-500 px-2">
          <div className="col-span-2">ขั้นที่</div>
          <div className="col-span-3">ยอดเริ่มต้น (฿)</div>
          <div className="col-span-3">ยอดสิ้นสุด (฿)</div>
          <div className="col-span-3">ค่าคอม (%)</div>
          <div className="col-span-1 text-center">ลบ</div>
        </div>
        {tiers.map((t, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-gray-50 p-2 rounded-xl border border-gray-200">
            <div className="col-span-2 text-xs font-black text-indigo-700 px-2">ขั้นที่ {idx + 1}</div>
            <div className="col-span-3">
              <input
                type="number"
                value={t.min}
                onChange={(e) => handleTierChange(idx, 'min', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>
            <div className="col-span-3">
              <input
                type="number"
                value={t.max === null ? '' : t.max}
                onChange={(e) => handleTierChange(idx, 'max', e.target.value)}
                placeholder="ไม่จำกัด"
                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>
            <div className="col-span-3 flex items-center gap-1">
              <input
                type="number"
                step="0.5"
                value={t.rate}
                onChange={(e) => handleTierChange(idx, 'rate', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-black text-indigo-700 outline-none focus:ring-2 focus:ring-indigo-400"
              />
              <span className="text-xs font-bold text-gray-500">%</span>
            </div>
            <div className="col-span-1 flex justify-center">
              <button
                type="button"
                disabled={tiers.length <= 1}
                onClick={() => handleRemoveTier(idx)}
                className="p-1.5 text-gray-400 hover:text-red-500 disabled:opacity-30 cursor-pointer"
                title="ลบขั้นนี้"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={handleAddTier}
            className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus size={14} /> เพิ่มขั้นบันได
          </button>
          <button
            type="button"
            onClick={handleResetDefault}
            className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw size={13} /> ค่าเริ่มต้น (3/5/7/10%)
          </button>
        </div>
      </div>

      {/* Live Simulator */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
            <Calculator size={14} className="text-indigo-500" /> ทดลองคำนวณค่าคอมคอร์ส
          </span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-bold">ยอดขายคอร์ส (฿):</span>
            <input
              type="number"
              value={simSales}
              onChange={(e) => setSimSales(e.target.value)}
              className="w-28 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-black text-slate-800 outline-none"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {simResult.breakdown
              .filter((b) => b.taxableAmount > 0)
              .map((b, i) => (
                <span key={i} className="bg-white border border-slate-200 px-2 py-1 rounded-lg font-bold text-slate-600">
                  ฿{b.taxableAmount.toLocaleString()} × {b.rate}% = <strong className="text-indigo-600">฿{b.commission.toLocaleString()}</strong>
                </span>
              ))}
          </div>
          <div className="text-sm font-black text-indigo-700">
            รวมค่าคอม: ฿{simResult.totalCommission.toLocaleString()} ({simResult.effectiveRate}%)
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={isSaving}
          onClick={handleSave}
          className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-black text-sm shadow-md active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {isSaving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
          บันทึกตั้งค่าค่าคอมขั้นบันได
        </button>
      </div>
    </div>
  );
}

