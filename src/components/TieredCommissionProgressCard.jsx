import React from 'react';
import { Award, TrendingUp, Sparkles } from 'lucide-react';

export default function TieredCommissionProgressCard({ courseTierInfo, onOpenIncome }) {
  if (!courseTierInfo || !courseTierInfo.enabled) return null;

  const {
    sales = 0,
    totalCommission = 0,
    currentTierIndex = 0,
    currentTier,
    nextTier,
    amountToNextTier = 0,
    progressPercent = 0,
    mode = 'progressive',
    breakdown = [],
  } = courseTierInfo;

  const isMaxTier = !nextTier;

  return (
    <div
      onClick={onOpenIncome}
      className={`rounded-3xl border bg-gradient-to-br from-indigo-50 via-white to-amber-50/70 border-indigo-200/80 p-4 md:p-5 shadow-xs transition-all ${
        onOpenIncome ? 'cursor-pointer hover:shadow-md' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Award size={18} />
          </div>
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-sm font-black text-slate-800">ค่าคอมคอร์สขั้นบันไดเดือนนี้</h4>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                ขั้นที่ {currentTierIndex + 1} · {currentTier?.rate || 0}%
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-medium">
              {mode === 'retroactive' ? 'แบบเหมารวมทั้งก้อน' : 'แบบขั้นบันไดสะสม (เฉพาะยอดคอร์ส)'}
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] font-bold text-slate-400">ค่าคอมคอร์สสะสม</div>
          <div className="text-lg font-black text-indigo-700 leading-tight">
            ฿{totalCommission.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-xs font-bold mb-1.5">
          <span className="text-slate-600">
            ยอดขายคอร์ส: <strong className="text-slate-900">฿{sales.toLocaleString()}</strong>
          </span>
          {isMaxTier ? (
            <span className="text-amber-600 font-black flex items-center gap-1">
              <Sparkles size={13} /> ทะลุขั้นสูงสุดแล้ว ({currentTier?.rate}%)!
            </span>
          ) : (
            <span className="text-indigo-600 font-black flex items-center gap-1">
              <TrendingUp size={13} /> อีก ฿{amountToNextTier.toLocaleString()} อัปเป็น {nextTier.rate}%
            </span>
          )}
        </div>

        <div className="w-full h-3 bg-slate-200/80 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isMaxTier
                ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500'
                : 'bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500'
            }`}
            style={{ width: `${Math.max(4, progressPercent)}%` }}
          />
        </div>
      </div>

      {/* Tier Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {breakdown.map((b, idx) => {
          const isReached = sales >= b.min && (sales > 0 || idx === 0);
          const isCurrent = b.isActive;
          const rangeLabel = b.max !== null
            ? `${(b.min / 1000).toFixed(0)}k–${(b.max / 1000).toFixed(0)}k`
            : `${(b.min / 1000).toFixed(0)}k+`;
          return (
            <div
              key={idx}
              className={`rounded-xl px-2.5 py-1.5 border text-center transition-all ${
                isCurrent
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : isReached
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white/80 text-slate-400 border-slate-200'
              }`}
            >
              <div className="text-[10px] font-bold opacity-90">{rangeLabel}</div>
              <div className="text-xs font-black">{b.rate}%</div>
              {b.commission > 0 && (
                <div className={`text-[9.5px] font-bold ${isCurrent ? 'text-indigo-100' : 'text-emerald-600'}`}>
                  +฿{b.commission.toLocaleString()}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

