import React, { useMemo } from 'react';
import { Bed, Clock, ShoppingCart, Sparkles, User, ArrowRight, CheckCircle2, Receipt, RotateCcw } from 'lucide-react';
import { db } from '../config/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { getLocalYYYYMMDD, normalizeBranchName, parseNumber } from '../utils/parse';
import { getSafeDateTime } from '../utils/dateUtils';

/**
 * 🛏️ BedQuickPullStrip
 * แถบแสดงสถานะเตียงทรีตเมนต์สวยๆ บนหน้าหลัก เพื่อให้พนักงานมองเห็นลูกค้าที่พักบิล/กำลังรับบริการ
 * และกดดึงลูกค้าพร้อมรายการบิลที่พักไว้เข้าไปคิดเงินที่หน้า POS ได้ทันทีในคลิกเดียว
 */
function BedIllustration({ tone = 'emerald', occupied = false }) {
  const palette = {
    indigo: {
      frame: '#4338ca',
      mattress: '#e0e7ff',
      pillow: '#c7d2fe',
      blanket: '#6366f1',
      accent: '#818cf8',
    },
    rose: {
      frame: '#be123c',
      mattress: '#ffe4e6',
      pillow: '#fecdd3',
      blanket: '#f43f5e',
      accent: '#fb7185',
    },
    emerald: {
      frame: '#047857',
      mattress: '#d1fae5',
      pillow: '#a7f3d0',
      blanket: '#10b981',
      accent: '#34d399',
    },
  }[tone] || {
    frame: '#047857',
    mattress: '#d1fae5',
    pillow: '#a7f3d0',
    blanket: '#10b981',
    accent: '#34d399',
  };

  return (
    <svg viewBox="0 0 88 46" className="w-16 h-9 shrink-0 drop-shadow-2xs" fill="none" aria-hidden="true">
      {/* Headboard */}
      <rect x="6" y="8" width="6" height="30" rx="3" fill={palette.frame} />
      {/* Footboard */}
      <rect x="76" y="18" width="5" height="20" rx="2.5" fill={palette.frame} />
      {/* Mattress base */}
      <rect x="11" y="21" width="66" height="11" rx="4" fill={palette.mattress} stroke={palette.frame} strokeWidth="1.5" />
      {/* Pillow */}
      <rect x="14" y="14" width="16" height="8" rx="4" fill={palette.pillow} stroke={palette.frame} strokeWidth="1.2" />
      {/* Blanket / Comforter */}
      <path
        d={occupied ? 'M30 16 C40 13, 62 14, 75 18 L75 31 L30 31 Z' : 'M36 18 C48 16, 63 17, 75 19 L75 31 L36 31 Z'}
        fill={palette.blanket}
        opacity={occupied ? '0.92' : '0.45'}
      />
      {/* Soft highlight on blanket */}
      <path
        d={occupied ? 'M34 21 C45 19, 60 19.5, 71 22' : 'M40 23 C50 22, 62 22, 71 23.5'}
        stroke={palette.accent}
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.85"
      />
      {/* Bed legs shadow */}
      <rect x="12" y="32" width="64" height="3" rx="1.5" fill={palette.frame} opacity="0.2" />
    </svg>
  );
}

export default function BedQuickPullStrip({
  bookings = [],
  orders = [],
  globalBranch,
  onPullBedToPos,
}) {
  const todayIso = getLocalYYYYMMDD();
  const normGlobalBranch = normalizeBranchName(globalBranch);

  const { beds, occupiedCount, parkedCount, freeCount } = useMemo(() => {
    const activeBookings = (bookings || []).filter((b) => {
      if (!b || b.status !== 'กำลังใช้บริการ') return false;
      if (normGlobalBranch && normalizeBranchName(b.branch) !== normGlobalBranch) return false;
      const safeDt = getSafeDateTime(b);
      if (safeDt) return safeDt.startsWith(todayIso);
      if (typeof b.date === 'string' && b.date.trim()) {
        return getLocalYYYYMMDD(b.date) === todayIso;
      }
      return false;
    });

    const parkedOrders = (orders || [])
      .filter(
        (o) =>
          o &&
          o.status === 'รอชำระเงิน' &&
          o.source === 'POS_Parked' &&
          (!normGlobalBranch || normalizeBranchName(o.branch) === normGlobalBranch) &&
          getLocalYYYYMMDD(o.createdAt) === todayIso
      )
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    // Default 4 beds + any extra bed numbers found in active bookings/parked orders
    const bedKeySet = new Set(['1', '2', '3', '4']);
    activeBookings.forEach((b) => {
      const bn = String(b.bedNumber || '').trim();
      if (bn) bedKeySet.add(bn);
    });
    parkedOrders.forEach((o) => {
      const bn = String(o.bedNumber || '').trim();
      if (bn) bedKeySet.add(bn);
    });

    const sortedBedKeys = Array.from(bedKeySet).sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.localeCompare(b, 'th');
    });

    const bedList = sortedBedKeys.map((bedKey) => {
      const occupyingBooking = activeBookings.find((b) => String(b.bedNumber || '').trim() === bedKey) || null;
      const occupyingParkedOrder = parkedOrders.find((o) => String(o.bedNumber || '').trim() === bedKey) || null;
      const isOccupied = Boolean(occupyingBooking || occupyingParkedOrder);
      return {
        bedKey,
        occupyingBooking,
        occupyingParkedOrder,
        isOccupied,
      };
    });

    const occ = bedList.filter((b) => b.isOccupied).length;
    const prk = bedList.filter((b) => Boolean(b.occupyingParkedOrder)).length;

    return {
      beds: bedList,
      occupiedCount: occ,
      parkedCount: prk,
      freeCount: bedList.length - occ,
    };
  }, [bookings, orders, normGlobalBranch, todayIso]);

  const formatTime = (isoOrStr) => {
    if (!isoOrStr) return '';
    const d = new Date(isoOrStr);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
    }
    return String(isoOrStr);
  };

  const handleClearParkedBed = async (e, bedKey) => {
    e.stopPropagation();
    const targetOrders = (orders || []).filter(
      (o) =>
        o &&
        o.status === 'รอชำระเงิน' &&
        o.source === 'POS_Parked' &&
        String(o.bedNumber || '').trim() === String(bedKey) &&
        (!normGlobalBranch || normalizeBranchName(o.branch) === normGlobalBranch) &&
        getLocalYYYYMMDD(o.createdAt) === todayIso
    );
    if (targetOrders.length === 0) return;
    if (!window.confirm(`ต้องการล้างรายการบิลที่พักไว้บนเตียง ${bedKey} เพื่อรีเซตใหม่ใช่หรือไม่?`)) return;
    try {
      await Promise.all(
        targetOrders.map((o) =>
          updateDoc(doc(db, 'orders', o.id), {
            status: 'ยกเลิก',
            isCancelled: true,
            cancelledAt: new Date().toISOString(),
            cancelReason: 'ล้างบิลพักบนเตียงเพื่อรีเซตใหม่',
            bedNumber: null,
          })
        )
      );
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการล้างบิลที่พักไว้');
    }
  };

  return (
    <div className="mb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-black text-slate-800 flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-xs">
            <Bed size={14} />
          </span>
          <span>สถานะเตียงทรีตเมนต์ ({globalBranch || 'ทั้งหมด'})</span>
        </h2>

        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          {parkedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
              พักบิล {parkedCount} เตียง
            </span>
          )}
          {occupiedCount - parkedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              กำลังบริการ {occupiedCount - parkedCount}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            ว่าง {freeCount}
          </span>
        </div>
      </div>

      {/* Bed Cards Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {beds.map(({ bedKey, occupyingBooking, occupyingParkedOrder, isOccupied }) => {
          const hasParked = Boolean(occupyingParkedOrder);
          const customerName =
            occupyingParkedOrder?.customerName ||
            occupyingBooking?.customerName ||
            occupyingBooking?.customerPhone ||
            'ลูกค้าทั่วไป';
          const parkedPrice = parseNumber(occupyingParkedOrder?.price || 0);
          const parkedItemCount = Array.isArray(occupyingParkedOrder?.cartItems)
            ? occupyingParkedOrder.cartItems.reduce((sum, it) => sum + (Number(it.qty) || 1), 0)
            : 0;
          const serviceSummary =
            occupyingParkedOrder?.courseName ||
            occupyingBooking?.service ||
            occupyingBooking?.courseName ||
            '';

          const tone = hasParked ? 'indigo' : isOccupied ? 'rose' : 'emerald';

          return (
            <div
              key={`home-bed-${bedKey}`}
              onClick={() =>
                onPullBedToPos &&
                onPullBedToPos({
                  bedNumber: bedKey,
                  parkedOrder: occupyingParkedOrder,
                  booking: occupyingBooking,
                })
              }
              className={`group relative overflow-hidden rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between p-3.5 active:scale-[0.98] ${
                hasParked
                  ? 'bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/90 border-indigo-300 shadow-sm hover:shadow-md hover:border-indigo-400'
                  : isOccupied
                    ? 'bg-gradient-to-br from-rose-50/85 via-white to-amber-50/70 border-rose-200 shadow-sm hover:shadow-md hover:border-rose-300'
                    : 'bg-gradient-to-br from-emerald-50/60 via-white to-teal-50/40 border-emerald-200/80 hover:border-emerald-300 hover:shadow-sm'
              }`}
            >
              {/* Top Accent Bar */}
              <div
                className={`absolute top-0 left-0 right-0 h-1 ${
                  hasParked
                    ? 'bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500'
                    : isOccupied
                      ? 'bg-gradient-to-r from-rose-400 to-amber-400'
                      : 'bg-gradient-to-r from-emerald-400 to-teal-400 opacity-70'
                }`}
              />

              {/* Top Row: Bed Title + Status Badge */}
              <div className="flex items-start justify-between gap-2 mb-2 pt-0.5">
                <div>
                  <div
                    className={`text-sm font-black tracking-tight flex items-center gap-1.5 ${
                      hasParked ? 'text-indigo-900' : isOccupied ? 'text-rose-900' : 'text-emerald-900'
                    }`}
                  >
                    <span>เตียง {bedKey}</span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      hasParked
                        ? 'bg-indigo-100 text-indigo-700'
                        : isOccupied
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100/90 text-emerald-700'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        hasParked
                          ? 'bg-indigo-500 animate-pulse'
                          : isOccupied
                            ? 'bg-rose-500 animate-pulse'
                            : 'bg-emerald-500'
                      }`}
                    />
                    {hasParked ? 'พักบิลรอคิดเงิน' : isOccupied ? 'กำลังรับบริการ' : 'เตียงว่าง'}
                  </span>
                </div>

                <BedIllustration tone={tone} occupied={isOccupied} />
              </div>

              {/* Middle Content */}
              {isOccupied ? (
                <div className="space-y-1.5 my-1">
                  <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                    <User
                      size={13}
                      className={hasParked ? 'text-indigo-500 shrink-0' : 'text-rose-500 shrink-0'}
                    />
                    <span className="truncate">{customerName}</span>
                  </div>

                  {serviceSummary && (
                    <p className="text-[11px] font-semibold text-slate-500 line-clamp-1 leading-snug">
                      {serviceSummary}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold pt-0.5">
                    <span className="inline-flex items-center gap-1 text-slate-400">
                      <Clock size={11} />
                      {hasParked
                        ? `พัก ${formatTime(occupyingParkedOrder.createdAt)}`
                        : occupyingBooking?.time
                          ? `คิว ${occupyingBooking.time} น.`
                          : 'กำลังทำ'}
                    </span>

                    {hasParked && parkedPrice > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-100/90 text-indigo-800 font-black">
                        <Receipt size={10} />
                        ฿{parkedPrice.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="my-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700/75">
                  <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                  <span>พร้อมรับบริการ</span>
                </div>
              )}

              {/* Bottom CTA Button */}
              <div className="mt-2.5 pt-2 border-t border-slate-100/80">
                {hasParked ? (
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1 py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 group-hover:from-indigo-700 group-hover:to-violet-700 text-white text-[11px] font-black flex items-center justify-center gap-1.5 shadow-xs transition-all">
                      <ShoppingCart size={12} />
                      <span>ดึงเข้า POS{parkedItemCount > 0 ? ` (${parkedItemCount})` : ''}</span>
                      <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleClearParkedBed(e, bedKey)}
                      className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors shrink-0 cursor-pointer"
                      title="ล้างรายการที่พักไว้เพื่อรีเซตใหม่"
                    >
                      <RotateCcw size={13} />
                    </button>
                  </div>
                ) : isOccupied ? (
                  <div className="w-full py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 group-hover:from-rose-600 group-hover:to-amber-600 text-white text-[11px] font-black flex items-center justify-center gap-1.5 shadow-xs transition-all">
                    <Sparkles size={12} />
                    <span>เปิดบิล POS</span>
                    <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                  </div>
                ) : (
                  <div className="w-full py-1.5 px-2.5 rounded-xl bg-white/80 group-hover:bg-emerald-600 text-emerald-700 group-hover:text-white border border-emerald-200/80 group-hover:border-emerald-600 text-[11px] font-bold flex items-center justify-center gap-1 transition-all">
                    <span>เปิดหน้า POS</span>
                    <ArrowRight size={11} className="group-hover:translate-x-0.5 transition-transform" />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

