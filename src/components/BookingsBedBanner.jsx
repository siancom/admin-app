import React, { useMemo, useState } from 'react';
import {
  Bed,
  Clock,
  User,
  Phone,
  Sparkles,
  ShoppingCart,
  CheckCircle2,
  X,
  Activity,
  FileText,
  RotateCcw,
  Plus,
  Receipt,
  Ticket,
  ChevronRight,
  Scissors,
  Layers,
} from 'lucide-react';
import { db } from '../config/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { getLocalYYYYMMDD, normalizeBranchName, parseNumber } from '../utils/parse';
import { getSafeDateTime } from '../utils/dateUtils';
import BookingCountdown from './BookingCountdown';
import BedBillSplitMergeModal from './BedBillSplitMergeModal';

/**
 * 🛏️ BookingsBedBanner
 * แบนเนอร์แสดงสถานะแต่ละเตียงบนหน้านัดหมาย เพื่อให้ดูคิวว่าง/ไม่ว่างได้ทันที
 * และกดที่แต่ละเตียงเพื่อดูรายละเอียดว่ากำลังทำบริการอะไรอยู่ + จัดการคิว/ดึงเข้า POS ได้เลย
 */
export default function BookingsBedBanner({
  bookings = [],
  orders = [],
  branch,
  onOpenBookingTicket,
  onPullBedToPos,
  onOpenCustomer,
  onAddWalkIn,
}) {
  const [selectedBedKey, setSelectedBedKey] = useState(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [billActionModal, setBillActionModal] = useState({ mode: null, sourceOrder: null });

  const todayIso = getLocalYYYYMMDD();
  const activeBranch = branch && branch !== 'all' ? branch : '';
  const normBranch = normalizeBranchName(activeBranch);

  const { beds, occupiedCount, freeCount, parkedOrdersList, allBedKeys } = useMemo(() => {
    const activeBookings = (bookings || []).filter((b) => {
      if (!b || b.status !== 'กำลังใช้บริการ') return false;
      if (normBranch && normalizeBranchName(b.branch) !== normBranch) return false;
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
          (!normBranch || normalizeBranchName(o.branch) === normBranch) &&
          getLocalYYYYMMDD(o.createdAt) === todayIso
      )
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const bedKeySet = new Set(['1', '2', '3', '4']);
    activeBookings.forEach((b) => {
      const bn = String(b.bedNumber || '').trim();
      if (bn) bedKeySet.add(bn);
    });
    parkedOrders.forEach((o) => {
      const bn = String(o.bedNumber || '').trim();
      if (bn) bedKeySet.add(bn);
    });

    const sortedKeys = Array.from(bedKeySet).sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.localeCompare(b, 'th');
    });

    const list = sortedKeys.map((bedKey) => {
      const booking = activeBookings.find((b) => String(b.bedNumber || '').trim() === bedKey) || null;
      const parkedOrder = parkedOrders.find((o) => String(o.bedNumber || '').trim() === bedKey) || null;
      const allParkedOnBed = parkedOrders.filter((o) => String(o.bedNumber || '').trim() === bedKey);
      return {
        bedKey,
        booking,
        parkedOrder,
        allParkedOnBed,
        isOccupied: Boolean(booking || parkedOrder),
      };
    });

    const occ = list.filter((b) => b.isOccupied).length;
    return {
      beds: list,
      occupiedCount: occ,
      freeCount: list.length - occ,
      parkedOrdersList: parkedOrders,
      allBedKeys: sortedKeys,
    };
  }, [bookings, orders, normBranch, todayIso]);

  const selectedBed = useMemo(
    () => beds.find((b) => b.bedKey === selectedBedKey) || null,
    [beds, selectedBedKey]
  );

  const formatTime = (isoOrStr) => {
    if (!isoOrStr) return '';
    const d = new Date(isoOrStr);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
    }
    return String(isoOrStr);
  };

  const handleFreeBookingBed = async (bookingId) => {
    if (!window.confirm('ยืนยันเคลียร์เตียงและเปลี่ยนสถานะคิวเป็น "เสร็จสิ้น" ใช่หรือไม่?')) return;
    setIsUpdating(true);
    try {
      await updateDoc(doc(db, 'bookings', bookingId), {
        status: 'เสร็จสิ้น',
        สถานะ: 'เสร็จสิ้น',
        serviceEndTime: new Date().toISOString(),
        bedNumber: null,
      });
      setSelectedBedKey(null);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการเคลียร์เตียง');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleClearParkedBed = async (bedObj) => {
    if (!bedObj?.allParkedOnBed?.length) return;
    if (!window.confirm(`ต้องการล้างรายการบิลที่พักไว้บนเตียง ${bedObj.bedKey} เพื่อรีเซตใหม่ใช่หรือไม่?`)) return;
    setIsUpdating(true);
    try {
      await Promise.all(
        bedObj.allParkedOnBed.map((o) =>
          updateDoc(doc(db, 'orders', o.id), {
            status: 'ยกเลิก',
            isCancelled: true,
            cancelledAt: new Date().toISOString(),
            cancelReason: 'ล้างบิลพักบนเตียงเพื่อรีเซตใหม่',
            bedNumber: null,
          })
        )
      );
      setSelectedBedKey(null);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการล้างบิลที่พักไว้');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <>
      {/* 🛏️ Bed Status Banner Strip */}
      <div className="bg-white/90 border border-slate-200/80 rounded-2xl p-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 text-white flex items-center justify-center shadow-2xs">
              <Bed size={13} />
            </span>
            <span className="text-xs font-black text-slate-800">
              สถานะเตียง ({activeBranch || 'ทุกสาขา'})
            </span>
            <span className="text-[10px] font-semibold text-slate-400 hidden sm:inline">
              • แตะแต่ละเตียงเพื่อดูรายละเอียดบริการ
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold">
            <button
              type="button"
              onClick={() => setBillActionModal({ mode: 'merge', sourceOrder: null })}
              disabled={parkedOrdersList.length < 2}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border transition-all cursor-pointer ${
                parkedOrdersList.length >= 2
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600 shadow-xs'
                  : 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
              title={parkedOrdersList.length >= 2 ? 'รวมบิลจากหลายเตียงเป็นบิลเดียว' : 'ต้องมีบิลพักอย่างน้อย 2 เตียงจึงจะรวมบิลได้'}
            >
              <Layers size={11} />
              <span>รวมบิล</span>
            </button>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              ว่าง {freeCount} เตียง
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
              <span className={`w-1.5 h-1.5 rounded-full bg-rose-500 ${occupiedCount > 0 ? 'animate-pulse' : ''}`} />
              กำลังใช้ {occupiedCount} เตียง
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {beds.map((bed) => {
            const { bedKey, booking, parkedOrder, isOccupied } = bed;
            const hasParked = Boolean(parkedOrder);
            const customerName =
              booking?.customerName ||
              parkedOrder?.customerName ||
              booking?.customerPhone ||
              'ลูกค้าทั่วไป';
            const serviceText =
              booking?.courseName ||
              booking?.service ||
              parkedOrder?.courseName ||
              '';
            const parkedPrice = parseNumber(parkedOrder?.price || 0);

            return (
              <button
                key={`booking-bed-${bedKey}`}
                type="button"
                onClick={() => setSelectedBedKey(bedKey)}
                className={`text-left relative overflow-hidden rounded-xl border p-2.5 transition-all active:scale-[0.98] cursor-pointer flex flex-col justify-between group ${
                  booking
                    ? 'bg-gradient-to-br from-purple-50/90 via-white to-rose-50/70 border-purple-300 hover:border-purple-400 hover:shadow-sm'
                    : hasParked
                      ? 'bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/70 border-indigo-300 hover:border-indigo-400 hover:shadow-sm'
                      : 'bg-gradient-to-br from-emerald-50/70 via-white to-teal-50/40 border-emerald-200 hover:border-emerald-300 hover:shadow-xs'
                }`}
              >
                {/* Left status bar */}
                <div
                  className={`absolute top-0 bottom-0 left-0 w-1 ${
                    booking
                      ? 'bg-gradient-to-b from-purple-500 to-rose-500'
                      : hasParked
                        ? 'bg-gradient-to-b from-indigo-500 to-violet-500'
                        : 'bg-emerald-400'
                  }`}
                />

                <div className="pl-1.5">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span
                      className={`text-xs font-black flex items-center gap-1 ${
                        booking ? 'text-purple-900' : hasParked ? 'text-indigo-900' : 'text-emerald-900'
                      }`}
                    >
                      <Bed size={12} /> เตียง {bedKey}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                        booking
                          ? 'bg-purple-100 text-purple-700'
                          : hasParked
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          booking
                            ? 'bg-purple-500 animate-pulse'
                            : hasParked
                              ? 'bg-indigo-500 animate-pulse'
                              : 'bg-emerald-500'
                        }`}
                      />
                      {booking ? 'กำลังทำ' : hasParked ? 'พักบิล' : 'ว่าง'}
                    </span>
                  </div>

                  {isOccupied ? (
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-black text-slate-800 truncate flex items-center gap-1">
                        <User size={10} className="text-slate-400 shrink-0" />
                        <span className="truncate">{customerName}</span>
                      </div>
                      {serviceText && (
                        <div className="text-[10px] font-bold text-indigo-600 truncate">
                          {serviceText}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-1 pt-1 text-[9.5px] font-bold text-slate-400">
                        <span className="inline-flex items-center gap-0.5">
                          <Clock size={9} />
                          {booking?.serviceStartTime
                            ? `เริ่ม ${formatTime(booking.serviceStartTime)}`
                            : booking?.time
                              ? `คิว ${booking.time} น.`
                              : `พัก ${formatTime(parkedOrder?.createdAt)}`}
                        </span>
                        {parkedPrice > 0 && (
                          <span className="text-indigo-700 font-black">฿{parkedPrice.toLocaleString()}</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="py-1.5 flex items-center justify-between text-[10.5px] font-bold text-emerald-700/80">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 size={12} className="text-emerald-500" />
                        พร้อมรับคิว
                      </span>
                      <ChevronRight size={12} className="text-emerald-400 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 🔍 Bed Detail Modal (กดดูรายละเอียดว่าเตียงนี้กำลังทำอะไรอยู่) */}
      {selectedBed && (
        <div
          className="fixed inset-0 z-[125] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setSelectedBedKey(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              className={`px-5 py-4 flex items-center justify-between text-white ${
                selectedBed.booking
                  ? 'bg-gradient-to-r from-purple-600 to-rose-500'
                  : selectedBed.parkedOrder
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-500'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
                  <Bed size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black leading-tight">
                    เตียง {selectedBed.bedKey} • {activeBranch || 'ทุกสาขา'}
                  </h3>
                  <p className="text-xs font-bold text-white/85">
                    {selectedBed.booking
                      ? 'กำลังรับบริการอยู่บนเตียง'
                      : selectedBed.parkedOrder
                        ? 'มีบิลพักไว้รอคิดเงิน'
                        : 'เตียงว่าง พร้อมรับบริการ'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBedKey(null)}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              {selectedBed.isOccupied ? (
                <>
                  {/* Customer Info */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">ลูกค้าที่รับบริการ</span>
                      <div className="text-sm font-black text-slate-800 flex items-center gap-1.5 truncate mt-0.5">
                        <User size={14} className="text-indigo-500 shrink-0" />
                        <span className="truncate">
                          {selectedBed.booking?.customerName ||
                            selectedBed.parkedOrder?.customerName ||
                            'ลูกค้าทั่วไป'}
                        </span>
                      </div>
                      {(selectedBed.booking?.phone ||
                        selectedBed.booking?.customerPhone ||
                        selectedBed.parkedOrder?.customerPhone) && (
                        <div className="text-xs font-mono font-bold text-slate-500 flex items-center gap-1 mt-0.5">
                          <Phone size={11} className="text-slate-400" />
                          <span>
                            {selectedBed.booking?.phone ||
                              selectedBed.booking?.customerPhone ||
                              selectedBed.parkedOrder?.customerPhone}
                          </span>
                        </div>
                      )}
                    </div>
                    {onOpenCustomer && (selectedBed.booking || selectedBed.parkedOrder) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          const target = selectedBed.booking || {
                            customerName: selectedBed.parkedOrder?.customerName,
                            customerPhone: selectedBed.parkedOrder?.customerPhone,
                          };
                          setSelectedBedKey(null);
                          onOpenCustomer(target, e);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black shrink-0 cursor-pointer transition-colors"
                      >
                        ดูข้อมูลลูกค้า
                      </button>
                    )}
                  </div>

                  {/* Active Service Booking Details */}
                  {selectedBed.booking && (
                    <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-purple-900 flex items-center gap-1.5">
                          <Sparkles size={14} className="text-purple-600" />
                          รายการที่กำลังทำ
                        </span>
                        <BookingCountdown booking={selectedBed.booking} />
                      </div>
                      <p className="text-sm font-black text-slate-800">
                        {selectedBed.booking.courseName || selectedBed.booking.service || 'บริการทั่วไป'}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-600">
                        {selectedBed.booking.time && (
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} className="text-purple-500" />
                            เวลานัด {selectedBed.booking.time} น.
                          </span>
                        )}
                        {selectedBed.booking.serviceStartTime && (
                          <span className="inline-flex items-center gap-1 text-purple-700">
                            เริ่มทำ {formatTime(selectedBed.booking.serviceStartTime)}
                          </span>
                        )}
                      </div>
                      {selectedBed.booking.notes && (
                        <div className="pt-1.5 border-t border-purple-200/70 text-xs text-slate-600 flex items-start gap-1.5">
                          <FileText size={13} className="text-purple-400 shrink-0 mt-0.5" />
                          <span className="italic">{selectedBed.booking.notes}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Parked Bill Details */}
                  {selectedBed.parkedOrder && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                          <Activity size={14} className="text-indigo-600" />
                          รายการบิลที่พักไว้
                        </span>
                        <span className="text-xs font-black text-indigo-700 inline-flex items-center gap-1">
                          <Receipt size={12} />
                          ฿{parseNumber(selectedBed.parkedOrder.price || 0).toLocaleString()}
                        </span>
                      </div>
                      {Array.isArray(selectedBed.parkedOrder.cartItems) &&
                        selectedBed.parkedOrder.cartItems.length > 0 && (
                          <div className="space-y-1 text-xs">
                            {selectedBed.parkedOrder.cartItems.map((it, idx) => (
                              <div key={idx} className="flex justify-between gap-2 text-slate-700 font-semibold">
                                <span className="truncate">• {it.name}</span>
                                <span className="font-black text-indigo-700 shrink-0">x{it.qty || 1}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      <div className="text-[11px] font-bold text-indigo-500 flex items-center gap-1 pt-1">
                        <Clock size={11} /> พักบิลเมื่อ {formatTime(selectedBed.parkedOrder.createdAt)}
                      </div>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex flex-col gap-2 pt-1">
                    {selectedBed.parkedOrder && onPullBedToPos && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => {
                          const target = selectedBed;
                          setSelectedBedKey(null);
                          onPullBedToPos({
                            bedNumber: target.bedKey,
                            parkedOrder: target.parkedOrder,
                            booking: target.booking,
                          });
                        }}
                        className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white rounded-xl text-sm font-black shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all"
                      >
                        <ShoppingCart size={16} /> ดึงบิลเข้า POS คิดเงิน
                      </button>
                    )}

                    {selectedBed.booking && onOpenBookingTicket && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => {
                          const targetBooking = selectedBed.booking;
                          setSelectedBedKey(null);
                          onOpenBookingTicket(targetBooking);
                        }}
                        className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-black shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                      >
                        <Ticket size={16} /> เปิดตั๋วคิว / ปรับสถานะ
                      </button>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {selectedBed.parkedOrder &&
                        (selectedBed.parkedOrder.cartItems || []).reduce((s, i) => s + (Number(i.qty) || 1), 0) >= 2 && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => {
                              const ord = selectedBed.parkedOrder;
                              setSelectedBedKey(null);
                              setBillActionModal({ mode: 'split', sourceOrder: ord });
                            }}
                            className="w-full py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Scissors size={14} /> แยกบิล
                          </button>
                        )}
                      {selectedBed.parkedOrder && parkedOrdersList.length >= 2 && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => {
                            setSelectedBedKey(null);
                            setBillActionModal({ mode: 'merge', sourceOrder: null });
                          }}
                          className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Layers size={14} /> รวมบิลกับเตียงอื่น
                        </button>
                      )}
                      {selectedBed.booking && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleFreeBookingBed(selectedBed.booking.id)}
                          className="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <CheckCircle2 size={14} /> เคลียร์เตียง (เสร็จสิ้น)
                        </button>
                      )}
                      {selectedBed.parkedOrder && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleClearParkedBed(selectedBed)}
                          className="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <RotateCcw size={14} /> ล้างบิล / รีเซตใหม่
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center py-4 space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
                    <CheckCircle2 size={30} />
                  </div>
                  <div>
                    <h4 className="text-base font-black text-slate-800">
                      เตียง {selectedBed.bedKey} ว่างพร้อมรับบริการ
                    </h4>
                    <p className="text-xs font-medium text-slate-500 mt-1">
                      ยังไม่มีลูกค้ากำลังรับบริการหรือพักบิลบนเตียงนี้ในขณะนี้
                    </p>
                  </div>
                  {onAddWalkIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBedKey(null);
                        onAddWalkIn();
                      }}
                      className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Plus size={16} /> เพิ่มคิว Walk-in / นัดหมาย
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ✂️🔀 แยกบิล / รวมบิล Modal */}
      <BedBillSplitMergeModal
        mode={billActionModal.mode}
        sourceOrder={billActionModal.sourceOrder}
        parkedOrders={parkedOrdersList}
        allBedKeys={allBedKeys}
        branch={activeBranch || 'เฉวง'}
        onClose={() => setBillActionModal({ mode: null, sourceOrder: null })}
        onPullOrderToPos={(order) => {
          if (onPullBedToPos && order) {
            onPullBedToPos({ bedNumber: order.bedNumber, parkedOrder: order, booking: null });
          }
        }}
      />
    </>
  );
}

