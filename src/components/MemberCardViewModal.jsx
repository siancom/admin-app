import React, { useState, useMemo } from 'react';
import { 
  X, Printer, CreditCard, Layers, RotateCw, CheckCircle, 
  Award, Sparkles, Phone, ArrowLeft, Calendar, FileText, ShoppingBag, ShieldCheck
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { getFuzzyKey } from '../utils/fuzzy';
import { parseNumber } from '../utils/parse';
import {
  isRealProductRequisition,
  isUnpaidOrExcludedStatus,
  isCourseOrServiceHistory,
  getProductAccumulationAmount
} from '../utils/courseUtils';

export default function MemberCardViewModal({
  isOpen,
  customer,
  products = [],
  shopName = 'IrisCare Clinic',
  globalBranch = 'สาขาเฉวง',
  onClose,
  onOpenPrint
}) {
  // 'back' (default - as requested: ตารางสะสมยอดสินค้า), 'front', 'both'
  const [activeSide, setActiveSide] = useState('back');
  const [isFlipped, setIsFlipped] = useState(true); // true = back, false = front

  // --- DATA EXTRACTION ---
  const custName = customer?.computedName || 'ลูกค้าทั่วไป';
  const custNickname = customer?.computedNickname || customer?.nickname || '';
  const custPhone = customer?.computedPhone || '-';
  const memberStatus = customer?.computedMemberStatus || 'ทั่วไป';
  const isVip = memberStatus.includes('VIP') || memberStatus.includes('บัตรทอง') || memberStatus.includes('สมาชิกพิเศษ') || Boolean(customer?.isApproved);
  const oldAmount = Number(customer?.oldAmount || 0);

  // Helper function to parse Thai/standard dates for sorting newest first
  const parseDateForSort = (dateStr) => {
    if (!dateStr || dateStr === 'ยอดยกมา' || dateStr === '-') return 0;
    try {
      const parts = String(dateStr).trim().split(/[/.-]/);
      if (parts.length === 3) {
        const d = parseInt(parts[0], 10) || 1;
        const m = parseInt(parts[1], 10) || 1;
        let y = parseInt(parts[2], 10) || 2024;
        if (y > 2500) y -= 543;
        return new Date(y, m - 1, d).getTime();
      }
    } catch (e) {}
    return 0;
  };

  // Extract base items from customer history
  const displayItems = useMemo(() => {
    if (!customer) return [];
    const items = [];

    // 1. Old balance brought forward (if any)
    if (oldAmount > 0) {
      items.push({
        id: 'old_amount_row',
        date: 'ยอดยกมา',
        name: 'ยอดสะสมสินค้าเดิมยกมา',
        amount: oldAmount,
        recorder: 'ระบบ',
        type: 'old_balance',
        isProduct: true
      });
    }

    const activeHistories = (customer.myHistories || []).filter(h => {
      if (!h) return false;
      if (h.isCancelled || h.isRefunded || h.isRefund || h.isCreditRefund || Boolean(h.transactionType)) return false;
      const st = String(getFuzzyKey(h, ["สถานะ", "col_7", "col_8", "col_9", "col_22"]) || '').trim();
      if (isUnpaidOrExcludedStatus(st)) return false;
      const hType = String(getFuzzyKey(h, ["ประเภท", "col_4"]) || '').trim();
      if (hType.includes('คืนเงิน') || hType === 'รับเครดิต' || hType === 'รับโอนเครดิต' || hType === 'หักเครดิต' || hType.includes('เติมเครดิต') || hType.includes('จ่ายเงินคืน')) return false;
      const hItem = String(getFuzzyKey(h, ["สินค้า", "รายการ", "col_18", "col_23"]) || '').trim();
      if (hItem.includes('คืนเงิน') || hItem.includes('เติมเครดิต')) return false;
      return true;
    });

    activeHistories.forEach((h, idx) => {
      const type = String(getFuzzyKey(h, ["ประเภท", "col_4"]) || '').trim();
      const rawProduct = String(getFuzzyKey(h, ["สินค้า", "col_18", "รายการสินค้า", "รายการเบิก"]) || '').trim();
      const rawService = String(getFuzzyKey(h, ["รายการที่ทำ", "บริการ", "col_23", "รายการ"]) || '').trim();
      const rawAction = String(getFuzzyKey(h, ["รายการ", "col_23", "สินค้า", "col_18"]) || '').trim();
      const amt = parseNumber(getFuzzyKey(h, ["ยอดสินค้า", "ยอดจัดซื้อ", "ยอดเงิน", "ยอดเบิก", "ยอด", "col_19"]));
      const dateStr = String(getFuzzyKey(h, ["วันที่", "col_1"]) || '-');
      
      let staff = String(
        h.staffName || 
        h.seller || 
        h.cashier || 
        h.employeeName || 
        getFuzzyKey(h, ["พนักงานให้บริการ", "ผู้บันทึก", "พนักงาน", "ผู้ให้บริการ"]) || 
        ''
      ).trim();
      if (!staff || staff.includes('.png') || staff.includes('.jpg') || staff.includes('.jpeg') || staff.includes('/') || staff.includes('http') || staff.length > 25) {
        staff = 'IRIS';
      }

      const validProd = isRealProductRequisition(rawProduct) ? rawProduct : '';
      const displayName = validProd || rawService || rawAction || (amt > 0 ? 'สินค้า' : 'รายการ');
      const isDeductionOrSpent = type.includes('จ่ายเงินคืน') || h.isRefund === true;
      const isLegacy = !h.courseId;

      if (isCourseOrServiceHistory(h, type, displayName)) return;
      const prodAmt = getProductAccumulationAmount(h, amt);

      const isProduct = prodAmt > 0 && !isDeductionOrSpent && (
        isLegacy ||
        type.includes('สินค้า') ||
        type.includes('จัดซื้อ') ||
        validProd.length > 0 ||
        (products && products.some(p => {
          const pName = String(getFuzzyKey(p, ["ชื่อสินค้า", "col_2", "name"]) || '').trim();
          return pName && (displayName.includes(pName) || pName.includes(displayName));
        }))
      );

      if (isProduct || type === 'old_balance') {
        items.push({
          id: h.id || `h_${idx}`,
          date: dateStr,
          name: displayName,
          amount: prodAmt,
          recorder: staff || 'IRIS',
          type: isProduct ? 'product' : 'other',
          isProduct: isProduct,
          timestamp: parseDateForSort(dateStr)
        });
      }
    });

    const oldBalanceItems = items.filter(i => i.type === 'old_balance');
    const normalItems = items.filter(i => i.type !== 'old_balance').sort((a, b) => b.timestamp - a.timestamp);

    return [...oldBalanceItems, ...normalItems];
  }, [customer, products, oldAmount]);

  // Calculate total
  const calculatedTotal = useMemo(() => {
    return displayItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [displayItems]);

  const activeTotal = Math.max(Number(customer?.productAccumulatedAmount || 0), calculatedTotal);
  const tableItems = useMemo(() => {
    const gap = activeTotal - calculatedTotal;
    if (gap > 0) {
      return [
        ...displayItems,
        {
          id: 'course_product_set_row',
          date: 'ชุดคอร์ส',
          name: 'ชุดผลิตภัณฑ์ในคอร์สรักษา / เครดิตเบิกใช้',
          amount: gap,
          recorder: 'IRIS',
          type: 'product',
          isProduct: true,
        },
      ];
    }
    return displayItems;
  }, [displayItems, activeTotal, calculatedTotal]);
  const vipTarget = 5000;
  const progressPercent = Math.min(100, Math.round((activeTotal / vipTarget) * 100));
  const remainingToVip = Math.max(0, vipTarget - activeTotal);

  if (!isOpen || !customer) return null;

  // Toggle flip between front and back
  const handleToggleFlip = () => {
    setIsFlipped(prev => !prev);
    setActiveSide(prev => prev === 'front' ? 'back' : 'front');
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
      
      {/* Modal Container */}
      <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden border border-slate-200 flex flex-col my-auto max-h-[95vh]">
        
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-md shadow-teal-200 shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-black text-slate-800 truncate">
                  บัตรสะสมยอด: {custName}
                </h3>
                {custNickname && (
                  <span className="text-[11px] font-bold text-teal-700 bg-teal-100/70 px-2 py-0.5 rounded-full border border-teal-200">
                    ({custNickname})
                  </span>
                )}
                <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${isVip ? 'bg-amber-400 text-amber-950 shadow-2xs' : 'bg-slate-200 text-slate-700'}`}>
                  {isVip ? '⭐ VIP Member' : 'สมาชิกทั่วไป'}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium flex items-center gap-1.5 mt-0.5">
                <Phone size={12} className="text-slate-400" />
                <span className="font-mono">{custPhone}</span>
                <span className="text-slate-300">•</span>
                <span>ยอดสะสมสินค้า ฿{activeTotal.toLocaleString()}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenPrint && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPrint(customer);
                }}
                className="px-3.5 py-2 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-bold text-xs rounded-xl shadow-sm shadow-teal-200 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                title="พิมพ์บัตรสะสมยอด / ออกเอกสาร A4 หรือสลิป"
              >
                <Printer size={15} />
                <span className="hidden sm:inline">พิมพ์บัตร / ส่งออก</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              title="ปิดหน้าต่าง"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* View Switcher Tabs */}
        <div className="bg-slate-100/80 px-5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-200 shrink-0">
          <div className="flex items-center bg-white p-1 rounded-xl shadow-2xs border border-slate-200 text-xs font-bold gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveSide('back');
                setIsFlipped(true);
              }}
              className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                activeSide === 'back' 
                  ? 'bg-teal-600 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <CheckCircle size={14} />
              <span>📋 หลังบัตร (ตารางสะสมยอด)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveSide('front');
                setIsFlipped(false);
              }}
              className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                activeSide === 'front' 
                  ? 'bg-teal-600 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <CreditCard size={14} />
              <span>💳 หน้าบัตรสมาชิก</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSide('both')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer hidden md:flex ${
                activeSide === 'both' 
                  ? 'bg-teal-600 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Layers size={14} />
              <span>📑 แสดงทั้ง 2 ด้าน</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleFlip}
            className="text-xs font-bold text-teal-700 bg-white hover:bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-xl shadow-2xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
            title="คลิกเพื่อพลิกดูอีกด้าน"
          >
            <RotateCw size={13} className="text-teal-600" />
            <span>{isFlipped ? 'พลิกดูหน้าบัตร' : 'พลิกดูหลังบัตร'}</span>
          </button>
        </div>

        {/* Modal Body / Card Display Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-900/10 flex flex-col items-center justify-center min-h-[380px]">
          
          {/* Card Presentation Container */}
          <div className="w-full flex flex-col items-center gap-5">
            
            {/* BOTH SIDES VIEW (Desktop option) */}
            {activeSide === 'both' ? (
              <div className="flex flex-col lg:flex-row gap-5 items-center justify-center w-full">
                {/* Front Card */}
                <div className="w-full max-w-[420px]">
                  <p className="text-xs font-bold text-slate-500 mb-1.5 text-center flex items-center justify-center gap-1">
                    <CreditCard size={13} /> ด้านหน้าบัตร (Front Card)
                  </p>
                  <FrontCardView 
                    customer={customer}
                    custName={custName}
                    custNickname={custNickname}
                    custPhone={custPhone}
                    memberStatus={memberStatus}
                    shopName={shopName}
                    globalBranch={globalBranch}
                    activeTotal={activeTotal}
                  />
                </div>

                {/* Back Card */}
                <div className="w-full max-w-[460px]">
                  <p className="text-xs font-bold text-teal-700 mb-1.5 text-center flex items-center justify-center gap-1">
                    <CheckCircle size={13} /> ด้านหลังบัตร (ตารางสะสมยอดซื้อสินค้า)
                  </p>
                  <BackCardView 
                    displayItems={tableItems}
                    activeTotal={activeTotal}
                    vipTarget={vipTarget}
                  />
                </div>
              </div>
            ) : (
              /* SINGLE SIDE CARD VIEW (Responsive with click to flip) */
              <div className="w-full max-w-[540px] flex flex-col items-center">
                
                {/* Notice click to flip */}
                <p className="text-[11px] text-slate-400 font-bold mb-2 flex items-center gap-1 select-none">
                  <RotateCw size={12} className="text-teal-600" /> แตะที่ตัวบัตรเพื่อพลิกหน้า-หลังได้ทันที
                </p>

                {/* The Interactive Card */}
                <div 
                  onClick={handleToggleFlip}
                  className="w-full cursor-pointer transition-all duration-300 hover:scale-[1.01] active:scale-[0.99]"
                  title="คลิกเพื่อพลิกหน้า-หลัง"
                >
                  {isFlipped ? (
                    <BackCardView 
                      displayItems={tableItems}
                      activeTotal={activeTotal}
                      vipTarget={vipTarget}
                    />
                  ) : (
                    <FrontCardView 
                      customer={customer}
                      custName={custName}
                      custNickname={custNickname}
                      custPhone={custPhone}
                      memberStatus={memberStatus}
                      shopName={shopName}
                      globalBranch={globalBranch}
                      activeTotal={activeTotal}
                    />
                  )}
                </div>
              </div>
            )}

            {/* VIP Progress & Terms Indicator Box */}
            <div className="w-full max-w-[540px] bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-2.5">
              <div className="flex justify-between items-center text-xs">
                <span className="font-bold text-slate-700 flex items-center gap-1.5">
                  <Award size={15} className="text-amber-500" />
                  <span>ความคืบหน้าสะสมยอดซื้อสินค้า</span>
                </span>
                <span className="font-black text-teal-700">
                  ฿{activeTotal.toLocaleString()} / ฿{vipTarget.toLocaleString()} ({progressPercent}%)
                </span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200">
                <div 
                  className="h-full bg-gradient-to-r from-teal-500 via-emerald-500 to-amber-400 rounded-full transition-all duration-500 shadow-xs"
                  style={{ width: `${progressPercent}%` }}
                ></div>
              </div>

              <div className="flex justify-between items-center text-[11px] text-slate-500 font-medium pt-1">
                <span>
                  {remainingToVip > 0 ? (
                    <span className="text-amber-700 font-bold">
                      ขาดอีก ฿{remainingToVip.toLocaleString()} ครบ ฿5,000 อัปเกรด VIP สิทธิประโยชน์ส่วนลดสูงสุด 25%
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-bold flex items-center gap-1">
                      <Sparkles size={13} className="text-amber-500" /> ผ่านเกณฑ์สมาชิก VIP เรียบร้อยแล้ว (ส่วนลดสูงสุด 25% ตลอดชีพ)
                    </span>
                  )}
                </span>
                <span className="font-bold text-slate-400 shrink-0">
                  {tableItems.length} รายการ
                </span>
              </div>
            </div>

          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 font-medium">
            ข้อมูลอ้างอิงจากประวัติการซื้อสินค้าของลูกค้าในระบบ
          </p>

          <div className="flex items-center gap-2">
            {onOpenPrint && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPrint(customer);
                }}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-2xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} className="text-slate-500" />
                <span>เปิดเมนูพิมพ์บัตร</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl shadow-sm active:scale-95 transition-all cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>

      </div>

    </div>
  );
}

// ==========================================
// 📋 BACK CARD VIEW (ตารางสะสมยอดซื้อสินค้า)
// Matches user uploaded image media_1795931729536_f7d50377.png exactly!
// ==========================================
function BackCardView({ displayItems = [], activeTotal = 0, vipTarget = 5000 }) {
  // Empty handwriting rows to simulate real card
  const blankRowsNeeded = Math.max(1, 5 - Math.min(displayItems.length, 4));

  return (
    <div className="w-full bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-200 p-4 sm:p-5 flex flex-col justify-between select-none">
      
      {/* Top Header */}
      <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-2">
        <span className="text-xs sm:text-sm font-black uppercase text-teal-800 tracking-wide flex items-center gap-1.5">
          <CheckCircle size={17} className="text-teal-600" />
          <span>ตารางสะสมยอดซื้อสินค้า</span>
        </span>
        <span className="text-[11px] sm:text-xs font-bold text-slate-500">
          เป้าหมาย ฿{vipTarget.toLocaleString()} รับสิทธิ์ VIP
        </span>
      </div>

      {/* Table of Purchases */}
      <div className="my-1 overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-[11px] sm:text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-700 font-black border-b border-slate-200">
              <th className="py-2 px-2 text-left w-[22%]">วันที่</th>
              <th className="py-2 px-2 text-left w-[46%]">รายการสินค้า</th>
              <th className="py-2 px-2 text-right w-[18%]">ยอดเงิน</th>
              <th className="py-2 px-2 text-center w-[14%]">ผู้ตรวจ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium">
            {displayItems.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-slate-400 font-medium text-xs italic">
                  ยังไม่มีประวัติการซื้อสินค้า
                </td>
              </tr>
            ) : (
              displayItems.map((it, i) => (
                <tr key={it.id || i} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2 px-2 font-mono text-slate-800 whitespace-nowrap">{it.date}</td>
                  <td className="py-2 px-2 text-slate-900 font-bold truncate" title={it.name}>
                    {it.name}
                  </td>
                  <td className="py-2 px-2 text-right font-black text-teal-800 whitespace-nowrap">
                    ฿{Number(it.amount || 0).toLocaleString()}
                  </td>
                  <td className="py-2 px-2 text-center text-slate-400 font-mono text-[10px]">
                    {it.recorder || 'IRIS'}
                  </td>
                </tr>
              ))
            )}

            {/* Empty handwriting dotted rows */}
            {Array.from({ length: blankRowsNeeded }).map((_, bIdx) => (
              <tr key={`blank_${bIdx}`} className="text-slate-300 border-b border-dashed border-slate-200 h-8">
                <td className="py-1.5 px-2 font-mono text-[10px]">.../.../...</td>
                <td className="py-1.5 px-2 text-[10px]">................................................</td>
                <td className="py-1.5 px-2 text-right text-[10px]">฿........</td>
                <td className="py-1.5 px-2 text-center text-[10px]">...</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Card Footer: Terms & Total */}
      <div className="pt-3 border-t border-slate-100 mt-2 flex justify-between items-center text-[10px] sm:text-xs text-slate-500 leading-snug">
        <p className="truncate max-w-[70%] text-slate-600 font-medium">
          สะสมยอดซื้อสินค้าครบ 5,000 บาท รับสิทธิ์อัปเกรดสมาชิก VIP ส่วนลดสูงสุด 25% ตลอดชีพ
        </p>
        <p className="font-black text-slate-900 shrink-0 text-xs sm:text-sm">
          รวม: ฿{activeTotal.toLocaleString()}
        </p>
      </div>

    </div>
  );
}

// ==========================================
// 💳 FRONT CARD VIEW (หน้าบัตรสมาชิกมรกต)
// Elegant Emerald VIP Member Card with Gold Chip and QR
// ==========================================
function FrontCardView({
  customer,
  custName,
  custNickname,
  custPhone,
  memberStatus,
  shopName,
  globalBranch,
  activeTotal = 0
}) {
  return (
    <div className="w-full aspect-[85.6/54] rounded-3xl shadow-xl overflow-hidden relative flex flex-col justify-between p-5 bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-950 text-white border border-teal-500/40 select-none">
      
      {/* Glow effects */}
      <div className="absolute top-0 right-0 w-48 h-48 bg-teal-500/15 rounded-full blur-2xl pointer-events-none"></div>
      <div className="absolute -bottom-10 -left-10 w-36 h-36 bg-emerald-400/15 rounded-full blur-xl pointer-events-none"></div>

      {/* Header: Shop Name & VIP Badge */}
      <div className="relative z-10 flex justify-between items-start">
        <div>
          <span className="text-[9px] font-black uppercase tracking-widest text-teal-300/80 block">
            MEMBER ACCUMULATION CARD
          </span>
          <h3 className="text-sm sm:text-base font-black tracking-wide text-white drop-shadow-sm leading-tight">
            {shopName}
          </h3>
        </div>
        <div className="flex items-center gap-1 bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 px-2.5 py-0.5 rounded-full shadow-xs">
          <Award size={12} className="fill-current text-slate-950" />
          <span className="text-[9px] font-black uppercase tracking-wider">{memberStatus}</span>
        </div>
      </div>

      {/* Middle: Gold Metallic Smart Chip & Customer Name */}
      <div className="relative z-10 my-auto flex items-center justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold text-teal-200/70 uppercase">ชื่อสมาชิก</p>
          <h4 className="text-base sm:text-lg font-black text-white tracking-wide truncate max-w-[260px] drop-shadow-sm">
            {custName} {custNickname ? `(${custNickname})` : ''}
          </h4>
          <p className="font-mono text-xs font-bold text-teal-300 tracking-wider mt-0.5">{custPhone}</p>
        </div>

        {/* Simulated Metallic Gold Chip */}
        <div className="w-12 h-9 rounded-lg bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 border border-yellow-200/70 shadow-sm flex items-center justify-center shrink-0">
          <div className="w-8 h-6 border border-amber-800/40 rounded-xs flex flex-col justify-around py-0.5">
            <div className="w-full h-px bg-amber-800/30"></div>
            <div className="w-full h-px bg-amber-800/30"></div>
          </div>
        </div>
      </div>

      {/* Footer: Accumulated Amount + QR Code */}
      <div className="relative z-10 pt-2 border-t border-teal-500/30 flex items-end justify-between gap-2">
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[9px] font-bold text-teal-200/80 uppercase">
              ยอดสะสมสินค้า:
            </span>
            <span className="text-sm sm:text-base font-black text-amber-300 tracking-tight">
              ฿{activeTotal.toLocaleString()}
            </span>
          </div>
          <p className="text-[9px] font-medium text-teal-200/60 truncate mt-0.5">
            {globalBranch} • สิทธิ์สะสม IRIS
          </p>
        </div>

        <div className="bg-white p-1.5 rounded-lg shadow-sm shrink-0">
          <QRCodeSVG value={custPhone} size={36} level="M" />
        </div>
      </div>

    </div>
  );
}

