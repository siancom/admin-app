import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X, RotateCcw, Banknote, Smartphone, CreditCard, Wallet,
  AlertTriangle, CheckCircle2, Loader2, User, FileText, Sparkles
} from 'lucide-react';
import { parseNumber } from '../utils/parse';
import { cancelOrderAndRevertAll, REFUND_METHOD_LABELS } from '../utils/orderCancellation';

const REASON_PRESETS = [
  'ลูกค้าขอคืนเงิน / เปลี่ยนใจ',
  'คีย์บิลผิด / ตัดคอร์สผิดพลาด',
  'สินค้าหมด / ไม่สามารถจัดส่งได้',
  'ลูกค้าโอนซ้ำ / ชำระซ้ำซ้อน'
];

export default function CancelRefundModal({
  isOpen,
  order,
  onClose,
  onSuccess,
  products = [],
  globalBranch = 'เฉวง',
  activeStaffName = '',
  employees = [],
  showToast
}) {
  const [mode, setMode] = useState('refund'); // 'refund' | 'cancel_only'
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState('transfer');
  const [refundReason, setRefundReason] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [staffName, setStaffName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const rawStatus = String(order?.status || order?.['สถานะ'] || '').trim();
  const isUnpaidOrder = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอประเมินราคา'].includes(rawStatus);

  const creditUsed = parseNumber(order?.splitPayment?.credit || order?.creditPaidAmount || 0);
  const rawPrice = parseNumber(order?.price ?? order?.totalPrice ?? order?.originalPrice ?? 0);
  const paidMoney = isUnpaidOrder
    ? 0
    : (order?.isCreditPaid && rawPrice === 0 ? 0 : Math.max(0, rawPrice));

  const hasOmiseCharge = Boolean(order?.chargeId);
  const isCardOmise = hasOmiseCharge && (
    String(order?.paymentGateway || order?.paymentMethod || '').includes('card') ||
    String(order?.paymentGateway || order?.paymentMethod || '') === 'omise'
  );

  useEffect(() => {
    if (!isOpen || !order) return;
    setErrorMsg('');
    setStaffName(activeStaffName || order?.paymentStaff || 'พนักงานหน้าร้าน');
    setRefundReason('ลูกค้าขอคืนเงิน / เปลี่ยนใจ');
    setRefundNote('');

    if (!isUnpaidOrder && paidMoney > 0) {
      setMode('refund');
      setRefundAmount(String(paidMoney));
      if (isCardOmise) {
        setRefundMethod('omise_refund');
      } else if (String(order?.paymentMethod || '').includes('เงินสด')) {
        setRefundMethod('cash');
      } else {
        setRefundMethod('transfer');
      }
    } else {
      setMode('cancel_only');
      setRefundAmount('0');
      setRefundMethod('none');
    }
  }, [isOpen, order, activeStaffName, isUnpaidOrder, paidMoney, isCardOmise]);

  if (!isOpen || !order) return null;

  const itemsSummary = order.courseName
    ? String(order.courseName)
    : Array.isArray(order.cartItems) && order.cartItems.length > 0
      ? order.cartItems.map(i => `${i.name || i.itemName || 'สินค้า'} x${i.qty || 1}`).join(', ')
      : String(order.itemName || 'สินค้า / บริการ');

  const isLiffOrder =
    order.source === 'LIFF' ||
    order.channel === 'liff' ||
    order.orderChannel === 'liff' ||
    String(order.orderNo || '').startsWith('LIFF');

  const handleConfirm = async () => {
    setErrorMsg('');
    const numRefund = mode === 'refund' ? parseNumber(refundAmount) : 0;

    if (mode === 'refund' && numRefund <= 0) {
      setErrorMsg('กรุณาระบุจำนวนเงินที่ต้องการคืนให้ลูกค้า (มากกว่า 0 บาท) หรือเลือกโหมดยกเลิกบิล');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await cancelOrderAndRevertAll({
        order,
        products,
        globalBranch: order.branch || globalBranch || 'เฉวง',
        activeStaffName: staffName || activeStaffName || 'พนักงาน',
        refundOptions: {
          isRefund: mode === 'refund' && numRefund > 0,
          refundAmount: numRefund,
          refundMethod: mode === 'refund' ? refundMethod : 'none',
          refundReason: refundReason || 'ยกเลิกบิล / คืนเงินตามคำขอลูกค้า',
          refundNote
        }
      });

      let toastText = result.isRefund
        ? `✅ ยกเลิกบิล #${result.orderNo} และบันทึกคืนเงิน ฿${result.refundAmount.toLocaleString()} (${REFUND_METHOD_LABELS[result.refundMethod] || result.refundMethod}) สำเร็จ!`
        : `✅ ยกเลิกบิล #${result.orderNo} และคืนสต๊อก/สิทธิ์คอร์สเรียบร้อยแล้ว!`;

      if (result.ishipCancelResult?.attempted) {
        if (result.ishipCancelResult.success) {
          toastText += ` • 🚚 ยกเลิกพัสดุ iShip (${result.ishipCancelResult.trackingNo}) อัตโนมัติแล้ว`;
        } else {
          toastText += ` • ⚠️ ยกเลิกพัสดุ iShip (${result.ishipCancelResult.trackingNo}) ไม่สำเร็จ: ${result.ishipCancelResult.message}`;
        }
      }

      if (showToast) showToast(toastText, result.ishipCancelResult?.attempted && !result.ishipCancelResult.success ? 'warning' : 'success');
      if (onSuccess) onSuccess(result);
      onClose();
    } catch (err) {
      const msg = err?.message || String(err);
      setErrorMsg(msg);
      // หาก Omise แจ้งว่าช่องทางนี้ต้องโอนคืนเอง ให้สลับตัวเลือกเป็นโอนเงินคืนบัญชีให้อัตโนมัติเพื่อความสะดวกของพนักงาน
      if (refundMethod === 'omise_refund' && (msg.includes('ธนาคารไม่รองรับ') || msg.includes('โอนเงินคืน'))) {
        setRefundMethod('transfer');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-rose-600 via-red-600 to-purple-700 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
              <RotateCcw size={20} className="text-white" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black leading-tight flex items-center gap-2">
                <span>ยกเลิกบิล / คืนเงินลูกค้า</span>
                <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">พนักงานอนุมัติได้</span>
              </h3>
              <p className="text-xs text-rose-100 mt-0.5">
                บิล #{String(order.orderNo || order.id || '')} • {isLiffOrder ? '📱 แอปลูกค้า (LIFF)' : '🏪 หน้าร้าน (POS)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Order Summary Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-500">ลูกค้า</div>
                <div className="text-sm font-black text-slate-800 truncate">
                  {String(order.customerName || 'ลูกค้าทั่วไป')} {order.customerPhone ? `(${String(order.customerPhone)})` : ''}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] font-bold text-slate-500">ยอดรับชำระจริง</div>
                <div className="text-lg font-black text-emerald-600">
                  ฿{paidMoney.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-700 bg-white px-3 py-2 rounded-xl border border-slate-100 font-medium line-clamp-2">
              📦 {itemsSummary}
            </div>

            {order.trackingNo && (
              <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200 px-3 py-2 rounded-xl">
                🚚 บิลนี้มีเลขพัสดุ <span className="font-mono font-black">{order.trackingNo}</span> — เมื่อยืนยันยกเลิก ระบบจะส่งคำสั่งยกเลิกขนส่ง iShip ให้อัตโนมัติ
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
              <span className="px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-700 font-bold">
                สถานะเดิม: {rawStatus || 'สำเร็จ'}
              </span>
              {order.paymentMethod && typeof order.paymentMethod !== 'object' && (
                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                  ชำระผ่าน: {String(order.paymentMethod)}
                </span>
              )}
              {creditUsed > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 font-bold">
                  ใช้เครดิต: ฿{creditUsed.toLocaleString()} (คืนอัตโนมัติ)
                </span>
              )}
            </div>
          </div>

          {/* Mode Selector */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('refund');
                if (parseNumber(refundAmount) <= 0) {
                  setRefundAmount(String(paidMoney > 0 ? paidMoney : parseNumber(order.totalPrice || order.price || 0)));
                }
                if (refundMethod === 'none') setRefundMethod('transfer');
              }}
              className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                mode === 'refund'
                  ? 'border-purple-600 bg-purple-50/70 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5 font-black text-xs sm:text-sm text-purple-900">
                <Banknote size={16} className="text-purple-600 shrink-0" />
                <span>ยกเลิกบิล + คืนเงิน</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                คืนเงินลูกค้า + คืนสต๊อก/คอร์ส + หักออกจากยอดขาย POS
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('cancel_only')}
              className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                mode === 'cancel_only'
                  ? 'border-rose-600 bg-rose-50/70 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5 font-black text-xs sm:text-sm text-rose-900">
                <RotateCcw size={16} className="text-rose-600 shrink-0" />
                <span>ยกเลิกบิลอย่างเดียว</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                สำหรับบิลยังไม่จ่าย / คีย์ผิด / ตัดคอร์สผิด (คืนสต๊อก+คอร์ส+เครดิตเดิม)
              </p>
            </button>
          </div>

          {/* Refund Options */}
          {mode === 'refund' && (
            <div className="space-y-3.5 bg-purple-50/40 border border-purple-100 rounded-2xl p-3.5">
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  จำนวนเงินที่คืนให้ลูกค้า (บาท)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-black text-purple-600">฿</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl border-2 border-purple-200 bg-white font-black text-base text-purple-900 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1.5">
                  เลือกช่องทางการคืนเงิน
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRefundMethod('transfer')}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      refundMethod === 'transfer'
                        ? 'border-blue-600 bg-blue-50 text-blue-900 font-bold shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone size={17} className="text-blue-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-black">โอนเงินคืนลูกค้า</div>
                      <div className="text-[10px] text-slate-500 truncate">โอนเข้าบัญชีธนาคาร/พร้อมเพย์</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRefundMethod('cash')}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      refundMethod === 'cash'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Banknote size={17} className="text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-black">คืนเงินสดหน้าร้าน</div>
                      <div className="text-[10px] text-slate-500 truncate">จ่ายคืนจากลิ้นชักสาขา</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRefundMethod('credit_wallet')}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      refundMethod === 'credit_wallet'
                        ? 'border-purple-600 bg-purple-100/80 text-purple-900 font-bold shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Wallet size={17} className="text-purple-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-black">คืนเป็นวงเงินเครดิต</div>
                      <div className="text-[10px] text-slate-500 truncate">เติมเข้ากระเป๋าเครดิตลูกค้าทันที</div>
                    </div>
                  </button>

                  {hasOmiseCharge && (
                    <button
                      type="button"
                      onClick={() => setRefundMethod('omise_refund')}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                        refundMethod === 'omise_refund'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900 font-bold shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard size={17} className="text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-black flex items-center gap-1">
                          <span>คืนผ่าน Omise</span>
                          <Sparkles size={11} className="text-indigo-500" />
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">ดึงเงินคืนบัตรเครดิตอัตโนมัติ</div>
                      </div>
                    </button>
                  )}
                </div>
              </div>

              {refundMethod === 'transfer' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    เลขบัญชีลูกค้า / ธนาคาร / เลขอ้างอิงการโอนคืน (ถ้ามี)
                  </label>
                  <input
                    type="text"
                    placeholder="เช่น กสิกร 123-4-56789-0 โอนคืนเรียบร้อย"
                    value={refundNote}
                    onChange={(e) => setRefundNote(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}
            </div>
          )}

          {/* Reason & Staff */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-black text-slate-700 mb-1.5 flex items-center gap-1">
                <FileText size={13} className="text-slate-500" />
                <span>สาเหตุการยกเลิก / ขอคืนเงิน</span>
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRefundReason(preset)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      refundReason === preset
                        ? 'bg-slate-800 text-white border-slate-800'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="ระบุสาเหตุเพิ่มเติม..."
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-rose-400"
              />
            </div>

            <div>
              <label className="block text-xs font-black text-slate-700 mb-1 flex items-center gap-1">
                <User size={13} className="text-slate-500" />
                <span>พนักงานผู้ทำรายการอนุมัติ</span>
              </label>
              {Array.isArray(employees) && employees.length > 0 ? (
                <div className="flex gap-2">
                  <select
                    value={employees.some(e => e.name === staffName) ? staffName : ''}
                    onChange={(e) => {
                      if (e.target.value) setStaffName(e.target.value);
                    }}
                    className="w-1/2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">-- เลือกชื่อพนักงาน --</option>
                    {employees.map((emp) => (
                      <option key={emp.id || emp.name} value={emp.name}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="หรือพิมพ์ชื่อพนักงาน"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              ) : (
                <input
                  type="text"
                  placeholder="ระบุชื่อพนักงานผู้กดคืนเงิน"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500"
                />
              )}
            </div>
          </div>

          {/* Automatic Revert Info */}
          <div className="bg-amber-50 border border-amber-200/80 rounded-2xl p-3 flex items-start gap-2.5 text-[11px] text-amber-900">
            <CheckCircle2 size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>ระบบจะจัดการให้อัตโนมัติทันที:</strong> คืนสต็อกสินค้าเข้าสาขา, ยกเลิกใบคอร์สที่เปิดใหม่จากบิลนี้, คืนจำนวนครั้งคอร์ส/วงเงินเครดิตที่ถูกตัด, หักยอดออกจากสรุปยอดขาย POS ประจำวัน และส่งแจ้งเตือนเข้า LINE ลูกค้าอัตโนมัติ
            </div>
          </div>

          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start gap-2 text-xs font-bold text-rose-700">
              <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-100 flex gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-100 transition-colors cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirm}
            className={`flex-[2] py-3 rounded-xl font-black text-xs sm:text-sm text-white shadow-lg transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
              mode === 'refund'
                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 shadow-purple-500/25'
                : 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 shadow-rose-500/25'
            }`}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>กำลังดำเนินการ...</span>
              </>
            ) : mode === 'refund' ? (
              <>
                <Banknote size={16} />
                <span>ยืนยันยกเลิกบิล & คืนเงิน ฿{parseNumber(refundAmount).toLocaleString()}</span>
              </>
            ) : (
              <>
                <RotateCcw size={16} />
                <span>ยืนยันยกเลิกบิล & คืนสิทธิ์ทั้งหมด</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

