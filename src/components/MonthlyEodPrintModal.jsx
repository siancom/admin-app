import React, { useRef, useState, useEffect, useMemo } from 'react';
import { X, Printer, Store, Download } from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { toPng } from 'html-to-image';
import { isShopeeOrder, getEffectiveOrderPrice, getEodIncludedCodSales, computeEodBaseSales, getOrderCreditCreamShiftAmount, computeHistoryCreamShiftByIso } from './DailySalesBannerChart';

export default function MonthlyEodPrintModal({ isOpen, onClose, month, year, eods, filterBranch, branchOptions = [], orders = [], histories = [], expenses = [] }) {
  const printRef = useRef();
  const [localBranch, setLocalBranch] = useState(filterBranch || 'ทั้งหมด');
  const [isDownloading, setIsDownloading] = useState(false);

  const parseNumber = (val) => {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    return Number(val.toString().replace(/,/g, '')) || 0;
  };

  const normalizeBranchName = (b) => {
    if (!b) return '';
    return String(b).replace(/^สาขา/g, '').replace(/\s+/g, '').trim().toLowerCase();
  };

  const getIsoDateStr = (dateInput) => {
    if (!dateInput) return '';
    if (typeof dateInput.toDate === 'function') {
        const d = dateInput.toDate();
        const tzOffset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
    }
    if (typeof dateInput === 'string' && dateInput.includes('/')) {
        const parts = dateInput.split('/');
        if (parts.length === 3) {
            let [day, m, y] = parts;
            day = day.padStart(2, '0');
            m = m.padStart(2, '0');
            y = String(parseInt(y, 10) > 2500 ? parseInt(y, 10) - 543 : parseInt(y, 10));
            return `${y}-${m}-${day}`;
        }
    }
    try {
        const d = new Date(dateInput);
        if (!isNaN(d.getTime())) {
            const tzOffset = d.getTimezoneOffset() * 60000;
            return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
        }
    } catch(e) {}
    if (typeof dateInput === 'string' && dateInput.includes('T')) return dateInput.split('T')[0];
    return String(dateInput);
  };

  const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;
  const normLocalBranch = localBranch && localBranch !== 'ทั้งหมด' ? normalizeBranchName(localBranch) : '';

  const dailyBreakdown = useMemo(() => {
     if (!orders) return {};
     const breakdown = {};
     const UNPAID_STATUSES = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ', 'รอประเมินราคา', 'ยกเลิก', 'คืนเงินแล้ว', 'ยกเลิก/คืนเงิน'];
     const COURSE_KEYWORDS = ['คอร์ส', 'คอส', 'ทำหน้า', 'นวดหน้า', 'กดสิว', 'จี้ไฝ', 'ipl', 'rf', 'เมโส', 'ทรีทเม้นต์', 'ทรีตเมนต์', 'มาร์ค', 'มาส์ก', 'สครับ', 'ขัดผิว', 'ผลักวิตามิน', 'เลเซอร์', 'ดูดสิว', 'ฝ้า', 'กระ'];
     const isCourseText = (txt) => {
       const lower = String(txt || '').toLowerCase();
       return COURSE_KEYWORDS.some((kw) => lower.includes(kw));
     };

     orders.forEach(o => {
        const isOldPO = (o.courseName || '').includes('[ซื้อเข้า') || (o.courseName || '').includes('[เบิกจาก') || (o.courseName || '').includes('[เบิกใช้');
        const st = String(o.status || '').trim();
        if (
          o.isCancelled ||
          o.isRefunded ||
          o.transactionType === 'owner_purchase' ||
          o.transactionType === 'branch_requisition' ||
          o.transactionType === 'store_use' ||
          o.isStoreUse ||
          o.source === 'POS_Parked' ||
          o.mergedIntoPosOrderNo ||
          isOldPO ||
          UNPAID_STATUSES.includes(st)
        ) return;

        if (normLocalBranch) {
          const ob = normalizeBranchName(o.branch || 'เฉวง');
          if (ob && ob !== normLocalBranch) return;
        }
        
        const oDate = getIsoDateStr(o.orderDateIso || o.date || o.createdAt || o.วันที่);
        if (!oDate || !oDate.startsWith(monthStr)) return;
        
        if (!breakdown[oDate]) {
           breakdown[oDate] = { course: 0, cream: 0, manual: 0, cogs: 0, creditCreamShift: 0 };
        }

        // เก็บมูลค่าครีมที่เบิกจากเครดิตคอร์ส เพื่อโยกจากฝั่งคอร์ส → ฝั่งครีม (ไม่เพิ่มยอดขายรวม)
        const creditShift = getOrderCreditCreamShiftAmount(o);
        if (creditShift > 0) {
          breakdown[oDate].creditCreamShift += creditShift;
        }
        
        // 🌟 ใช้สูตรเดียวกับกราฟยอดขายรายวัน (รวมยอดค้าง/COD ปกติ ยกเว้นเฉพาะยอดค้างแบ่งจ่ายและเบิกเครดิต)
        const orderTotal = getEffectiveOrderPrice(o);
        if (orderTotal <= 0) return;

        const isShopee = isShopeeOrder(o);
        
        if (o.cartItems && Array.isArray(o.cartItems) && o.cartItems.length > 0) {
            let rawPSum = 0;
            let rawMSum = 0;
            let rawCSum = 0;
            let totalRaw = 0;
            let itemCogs = 0;
            
            o.cartItems.forEach(item => {
                const qty = parseNumber(item.qty || 1);
                const lineTotal = parseNumber(item.price) * qty;
                totalRaw += lineTotal;
                const unitCost = parseNumber(item.costPrice ?? item.cost ?? item.unitCost ?? 0);
                if (unitCost > 0) itemCogs += unitCost * qty;
                
                if (item.type === 'service') {
                    rawMSum += lineTotal;
                } else if (item.type === 'course') {
                    rawCSum += lineTotal;
                } else if (item.type === 'debt_payment' || item.type === 'usage') {
                    if (isCourseText(item.name || item.courseName)) rawCSum += lineTotal;
                    else rawPSum += lineTotal;
                } else {
                    rawPSum += lineTotal;
                }
            });
            
            let actualCream = 0;
            let actualManual = 0;
            let actualCourse = 0;
            
            if (totalRaw > 0) {
                actualCream = orderTotal * (rawPSum / totalRaw);
                actualManual = orderTotal * (rawMSum / totalRaw);
                actualCourse = Math.max(0, orderTotal - actualCream - actualManual);
            } else if (rawCSum > 0 && rawPSum === 0 && rawMSum === 0) {
                actualCourse = orderTotal;
            } else if (rawMSum > 0 && rawPSum === 0) {
                actualManual = orderTotal;
            } else {
                actualCream = orderTotal;
            }
            
            breakdown[oDate].cream += actualCream;
            breakdown[oDate].course += actualCourse;
            breakdown[oDate].manual += actualManual;
            if (o.totalCost !== undefined && parseNumber(o.totalCost) > 0) {
              breakdown[oDate].cogs += parseNumber(o.totalCost);
            } else if (itemCogs > 0) {
              breakdown[oDate].cogs += itemCogs;
            }
        } else {
            // บิลที่ไม่มี cartItems: Shopee หรือสินค้า/ครีมให้นับเป็นยอดครีม (ไม่ใช่เหมาเป็นยอดคอร์สทั้งหมด)
            const isProductOrder =
              isShopee ||
              o.type === 'product' ||
              o.orderType === 'product' ||
              (o.itemName && !isCourseText(o.itemName)) ||
              (o.courseName && !isCourseText(o.courseName));
            if (isProductOrder) {
              breakdown[oDate].cream += orderTotal;
            } else {
              breakdown[oDate].course += orderTotal;
            }
            if (o.totalCost !== undefined && parseNumber(o.totalCost) > 0) {
              breakdown[oDate].cogs += parseNumber(o.totalCost);
            }
        }
     });
     // โยกมูลค่าครีมที่เบิกจากเครดิตคอร์ส / เซตครีมในประวัติ (AppSheet) ออกจากยอดคอร์ส → ไปรวมฝั่งครีม (ยอดรวมวันนั้นคงเดิมเป๊ะ)
     const histShiftByIso = computeHistoryCreamShiftByIso(histories, orders, localBranch, monthStr);
     Object.keys(breakdown).forEach((d) => {
       const totalShift = (breakdown[d].creditCreamShift || 0) + (histShiftByIso[d] || 0);
       const shift = Math.min(totalShift, breakdown[d].course || 0);
       if (shift > 0) {
         breakdown[d].course -= shift;
         breakdown[d].cream += shift;
       }
     });
     return breakdown;
  }, [orders, histories, monthStr, normLocalBranch, localBranch]);

  const ordersByIdMap = useMemo(() => {
    const map = new Map();
    (orders || []).forEach((o) => {
      if (o?.id) map.set(String(o.id), o);
    });
    return map;
  }, [orders]);

  // Reset localBranch when filterBranch changes or modal opens
  useEffect(() => {
    if (isOpen) {
      setLocalBranch(filterBranch || 'ทั้งหมด');
    }
  }, [isOpen, filterBranch]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `รายงานยอดประจำเดือน_${month+1}_${year}_${localBranch}`,
  });

  const handleDownloadImage = async () => {
    if (printRef.current) {
      try {
        setIsDownloading(true);
        // Wait a bit to ensure rendering is complete
        await new Promise(r => setTimeout(r, 100));
        const dataUrl = await toPng(printRef.current, { 
          cacheBust: true,
          backgroundColor: '#ffffff',
          style: {
            margin: '0',
            padding: '20px',
            transform: 'none',
            boxShadow: 'none'
          }
        });
        const link = document.createElement('a');
        link.download = `รายงานยอดประจำเดือน_${month+1}_${year}_${localBranch}.png`;
        link.href = dataUrl;
        link.click();
      } catch (err) {
        console.error('Failed to download image', err);
        alert('เกิดข้อผิดพลาดในการบันทึกรูปภาพ กรุณาลองใหม่อีกครั้ง');
      } finally {
        setIsDownloading(false);
      }
    }
  };

  if (!isOpen) return null;

  // กรอง EOD เฉพาะเดือนที่เลือก + สาขาที่เลือก (normalize ชื่อสาขา)
  const filteredEods = (eods || []).filter(e => {
    const iso = getIsoDateStr(e.date || e.createdAt);
    if (!iso || !iso.startsWith(monthStr)) return false;
    if (normLocalBranch) {
      const eb = normalizeBranchName(e.branch || 'เฉวง');
      if (eb && eb !== normLocalBranch) return false;
    }
    return true;
  });

  const monthNamesThai = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];

  // รายจ่ายจริงประจำเดือน (กรองเฉพาะเดือน + สาขาที่เลือก และตัดรายการยังไม่จ่าย/เงินทุนตั้งต้น)
  const allPaidMonthlyExpenses = (expenses || []).filter(e => {
      const status = String(e?.status || e?.paymentStatus || '').trim().toLowerCase();
      if (status === 'ยังไม่จ่าย' || status === 'unpaid' || status === 'รอจ่าย' || status === 'ค้างจ่าย' || status === 'pending' || status === 'ยกเลิก') return false;
      if (e?.type === 'treasury' || e?.category === 'เงินทุนตั้งต้น' || e?.category === 'รับเงินกู้ยืม' || e?.category === 'เงินสด' || e?.category === 'ทองคำ') return false;
      if (normLocalBranch) {
        const eb = normalizeBranchName(e.branch || '');
        if (eb && eb !== normLocalBranch) return false;
      }
      const eDate = getIsoDateStr(e.date || e.createdAt);
      return eDate.startsWith(monthStr);
  });

  const isStockPurchaseExpense = (e) => {
    const cat = String(e?.category || '').trim();
    return cat === 'สั่งซื้อสินค้าจากศูนย์ใหญ่' || cat.includes('สั่งซื้อสินค้า') || cat.includes('ซื้อสินค้าเข้าคลัง');
  };

  const sumStockPurchaseExp = allPaidMonthlyExpenses
    .filter(isStockPurchaseExpense)
    .reduce((sum, e) => sum + parseNumber(e.amount), 0);

  const sumOpex = allPaidMonthlyExpenses
    .filter(e => !isStockPurchaseExpense(e))
    .reduce((sum, e) => sum + parseNumber(e.amount), 0);

  const computeRowMetrics = (eod) => {
    const iso = getIsoDateStr(eod.date || eod.createdAt);
    const hasBd = iso in dailyBreakdown;
    const bd = dailyBreakdown[iso] || { course: 0, cream: 0, manual: 0, cogs: 0 };

    const cashSales = parseNumber(eod.cashSales || eod.totalCash || 0);
    const transferSales = parseNumber(eod.transferSales || eod.totalTransfer || 0);
    const onlineSales = parseNumber(eod.onlineSales || 0);
    const creditSales = parseNumber(eod.creditSales || 0);
    const includedCod = getEodIncludedCodSales(eod, ordersByIdMap);
    const diff = parseNumber(eod.difference || 0);
    const sumPaid = cashSales + transferSales + onlineSales + creditSales;
    const eodBaseTotal = computeEodBaseSales(eod, sumPaid, includedCod);
    const eodSales = Math.max(0, eodBaseTotal + diff);

    const bdCourseRaw = hasBd ? bd.course : parseNumber(eod.courseSales || 0);
    const bdCreamRaw = hasBd ? bd.cream : parseNumber(eod.productSales || 0);
    const eodManualCreamShift = hasBd ? Math.min(parseNumber(eod.courseCreamShift || 0), bdCourseRaw) : 0;
    const bdCourse = Math.max(0, bdCourseRaw - eodManualCreamShift);
    const bdCream = bdCreamRaw + eodManualCreamShift;
    const bdManual = hasBd ? bd.manual : parseNumber(eod.manualSales || 0);
    const bdTotal = bdCourse + bdCream + bdManual;
    const finalTotalSales = hasBd && bdTotal > 0 ? bdTotal : eodSales;
    const finalCream = bdCream;
    const finalManual = bdManual;
    const finalCourse = hasBd && bdTotal > 0 ? bdCourse : Math.max(0, finalTotalSales - finalCream - finalManual);

    // 📅 วันที่ 7 ธ.ค. 2569 (2026-12-07) เป็นวันสุดท้ายของระบบส่งยอดแบบเดิม (ปัดเศษเงินทอน)
    // ตั้งแต่วันที่ 8 ธ.ค. 2569 เป็นต้นไปใช้ระบบใหม่ (เงินทอนคงที่ นำฝากสดเต็มจำนวน + โอน/ออนไลน์)
    const isLegacyCutoffDay = iso && iso <= '2026-12-07';
    const hasStoredRemit = eod.remitAmount !== undefined && eod.remitAmount !== null && eod.remitAmount !== '';
    const storedDeposit = parseNumber(eod.totalDeposit || eod.expectedDeposit || 0);
    const nonCashPaid = transferSales + onlineSales + creditSales;
    const expectedFullCashRemit = Math.max(0, cashSales + diff);
    const finalDeposit = isLegacyCutoffDay
      ? (storedDeposit > 0
          ? storedDeposit
          : hasStoredRemit
            ? (Math.max(0, parseNumber(eod.remitAmount)) + nonCashPaid + includedCod)
            : (expectedFullCashRemit + nonCashPaid + includedCod))
      : (expectedFullCashRemit + nonCashPaid + includedCod);

    const pendingAmt = includedCod;

    return {
      iso,
      finalTotalSales,
      finalCourse,
      finalCream,
      finalManual,
      finalDeposit,
      pendingAmt,
      cogs: hasBd ? bd.cogs : 0,
    };
  };

  const sortedRows = [...filteredEods]
    .sort((a, b) => getIsoDateStr(a.date || a.createdAt).localeCompare(getIsoDateStr(b.date || b.createdAt)))
    .map(eod => ({ eod, ...computeRowMetrics(eod) }));

  const sumTotalSales = sortedRows.reduce((s, r) => s + r.finalTotalSales, 0);
  const sumCourse = sortedRows.reduce((s, r) => s + r.finalCourse, 0);
  const sumCream = sortedRows.reduce((s, r) => s + r.finalCream, 0);
  const sumManual = sortedRows.reduce((s, r) => s + r.finalManual, 0);
  const sumDeposit = sortedRows.reduce((s, r) => s + r.finalDeposit, 0);
  const sumPending = sortedRows.reduce((s, r) => s + r.pendingAmt, 0);
  const rawOrderCogs = sortedRows.reduce((s, r) => s + r.cogs, 0);

  // หากออเดอร์ไม่ได้บันทึกต้นทุนรายชิ้น (COGS = 0) ให้ใช้ยอดสั่งซื้อสินค้าเข้าคลังจริงของเดือนนี้แทนเพื่อไม่ให้กำไรสูงเกินจริง
  const useStockPurchaseAsCogs = rawOrderCogs <= 0 && sumStockPurchaseExp > 0;
  const effectiveCogs = useStockPurchaseAsCogs ? sumStockPurchaseExp : rawOrderCogs;
  const netProfit = sumTotalSales - effectiveCogs - sumOpex;

  return (
    <div className={`fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex justify-center p-4 sm:p-6 text-slate-900 ${isDownloading ? 'items-start overflow-auto z-[240]' : 'items-center z-[240]'}`}>
      <div className={`bg-white text-slate-900 rounded-3xl shadow-2xl w-full flex flex-col overflow-hidden transition-all ${isDownloading ? 'max-h-none min-w-max w-fit' : 'max-h-[92vh] max-w-5xl'}`}>
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between bg-slate-50 gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <Printer size={20} />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900">พรีวิวรายงานยอดประจำเดือน</h2>
              <div className="text-sm font-semibold text-slate-600">{monthNamesThai[month]} {year + 543}</div>
            </div>
          </div>
          <div className="flex items-center gap-3 ml-auto">
            <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-300">
              <Store size={16} className="text-slate-600" />
              <select value={localBranch} onChange={(e) => setLocalBranch(e.target.value)} className="bg-transparent border-none outline-none text-sm font-bold text-slate-800">
                {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <button onClick={handleDownloadImage} disabled={isDownloading} className={`px-4 py-2 text-white text-sm font-bold rounded-xl transition-colors flex items-center gap-2 ${isDownloading ? 'bg-slate-400 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
              <Download size={16} /> {isDownloading ? 'กำลังสร้างรูป...' : 'บันทึกรูป'}
            </button>
            <button onClick={handlePrint} disabled={isDownloading} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-xl transition-colors flex items-center gap-2">
              <Printer size={16} /> พิมพ์ตาราง
            </button>
            <button onClick={onClose} className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-xl transition-colors">
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Content Preview */}
        <div className={`flex-1 bg-slate-200/70 p-4 sm:p-8 ${isDownloading ? 'overflow-visible' : 'overflow-y-auto overflow-x-auto'}`}>
          <div ref={printRef} className={`bg-white text-slate-900 p-8 mx-auto shadow-sm print:shadow-none print:p-0 ${isDownloading ? 'w-max min-w-max' : 'max-w-4xl'}`}>
            <div className="text-center mb-6">
              <h1 className="text-2xl font-black text-slate-950 mb-1.5">ตารางสรุปยอดขายและนำฝากประจำเดือน</h1>
              <h2 className="text-base font-bold text-slate-700">เดือน {monthNamesThai[month]} {year + 543} {localBranch !== 'ทั้งหมด' && `(สาขา: ${localBranch})`}</h2>
            </div>

            <table className="w-full text-sm border-collapse border border-slate-400 text-slate-900">
              <thead>
                <tr className="bg-slate-200 text-slate-950">
                  <th className="border border-slate-400 p-2.5 text-center font-extrabold">วันที่</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">รวมยอดขาย</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">ยอดคอร์ส</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">ยอดครีม</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">ยอดมือ</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">ยอดรับจริง (นำฝาก)</th>
                  <th className="border border-slate-400 p-2.5 text-right font-extrabold">ค้างชำระ/COD</th>
                  <th className="border border-slate-400 p-2.5 text-center font-extrabold">สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map(({ eod, finalTotalSales, finalCourse, finalCream, finalManual, finalDeposit, pendingAmt }, idx) => (
                  <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                    <td className="border border-slate-300 p-2.5 text-center font-semibold text-slate-900 whitespace-nowrap">{eod.date}</td>
                    <td className="border border-slate-300 p-2.5 text-right font-extrabold text-emerald-800">
                      {Math.round(finalTotalSales).toLocaleString()}
                    </td>
                    <td className="border border-slate-300 p-2.5 text-right text-rose-800 font-semibold">{Math.round(finalCourse).toLocaleString()}</td>
                    <td className="border border-slate-300 p-2.5 text-right text-indigo-800 font-semibold">{Math.round(finalCream).toLocaleString()}</td>
                    <td className="border border-slate-300 p-2.5 text-right text-amber-800 font-semibold">{Math.round(finalManual).toLocaleString()}</td>
                    <td className="border border-slate-300 p-2.5 text-right font-bold text-slate-900">{Math.round(finalDeposit).toLocaleString()}</td>
                    <td className="border border-slate-300 p-2.5 text-right font-semibold text-slate-700">
                      {Math.round(pendingAmt).toLocaleString()}
                    </td>
                    <td className="border border-slate-300 p-2.5 text-center text-xs font-bold text-slate-800 whitespace-nowrap">
                      {eod.status || 'รอตรวจสอบ'}
                    </td>
                  </tr>
                ))}
                {sortedRows.length === 0 && (
                  <tr>
                    <td colSpan="8" className="border border-slate-300 p-6 text-center text-slate-600 font-semibold">ไม่มีข้อมูลการส่งยอดในเดือนนี้</td>
                  </tr>
                )}
              </tbody>
              {sortedRows.length > 0 && (
                <tbody>
                  <tr className="bg-slate-200/80 font-black text-slate-950 border-t-2 border-slate-500">
                    <td className="border border-slate-400 p-2.5 text-right text-slate-950">รวมทั้งสิ้น ({sortedRows.length} วัน)</td>
                    <td className="border border-slate-400 p-2.5 text-right text-emerald-900">
                      {Math.round(sumTotalSales).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-rose-900">
                      {Math.round(sumCourse).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-indigo-900">
                      {Math.round(sumCream).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-amber-900">
                      {Math.round(sumManual).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-slate-950">
                      {Math.round(sumDeposit).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-slate-800">
                      {Math.round(sumPending).toLocaleString()}
                    </td>
                    <td className="border border-slate-400 p-2.5"></td>
                  </tr>
                  
                  {/* COGS / Stock Purchase Row */}
                  <tr className="bg-amber-50 text-amber-950 font-bold border-t-2 border-slate-400">
                    <td className="border border-slate-400 p-2.5 text-right">
                      {useStockPurchaseAsCogs ? 'หัก ต้นทุนสั่งซื้อสินค้า/ครีม' : 'หัก ต้นทุนสินค้าที่ขายได้ (COGS)'}
                    </td>
                    <td className="border border-slate-400 p-2.5 text-right text-amber-900 font-black">
                      - {Math.round(effectiveCogs).toLocaleString()}
                    </td>
                    <td colSpan="6" className="border border-slate-400 p-2.5 text-xs font-semibold text-amber-900">
                      {useStockPurchaseAsCogs
                        ? '(รวมบิลสั่งซื้อสินค้า/ครีมเข้าคลังที่ชำระแล้วในเดือนนี้ เนื่องจากออเดอร์ไม่ได้ระบุต้นทุนรายชิ้น)'
                        : '(คำนวณจาก ต้นทุนสินค้า x จำนวนที่ขายออกไปจริงในเดือนนี้)'}
                    </td>
                  </tr>
                  
                  {/* Expense Row */}
                  <tr className="bg-rose-50 text-rose-950 font-bold">
                    <td className="border border-slate-400 p-2.5 text-right">หัก ค่าใช้จ่ายดำเนินงาน (OPEX)</td>
                    <td className="border border-slate-400 p-2.5 text-right text-rose-900 font-black">
                      - {Math.round(sumOpex).toLocaleString()}
                    </td>
                    <td colSpan="6" className="border border-slate-400 p-2.5 text-xs font-semibold text-rose-900">
                      (ค่าใช้จ่ายดำเนินงานที่ชำระแล้วในเดือนนี้ ไม่รวมบิลสั่งซื้อสินค้าจากศูนย์ใหญ่)
                    </td>
                  </tr>
                  
                  {/* Net Profit Row */}
                  <tr className={`font-black text-lg ${netProfit >= 0 ? 'bg-emerald-100 text-emerald-950' : 'bg-rose-100 text-rose-950'}`}>
                    <td className="border border-slate-400 p-3 text-right">กำไรสุทธิเบื้องต้น</td>
                    <td className="border border-slate-400 p-3 text-right">
                      {Math.round(netProfit).toLocaleString()}
                    </td>
                    <td colSpan="6" className="border border-slate-400 p-3 text-xs font-bold">
                      (ยอดขายรวมเดือนนี้ {Math.round(sumTotalSales).toLocaleString()} − ต้นทุน/สินค้า {Math.round(effectiveCogs).toLocaleString()} − ค่าใช้จ่าย {Math.round(sumOpex).toLocaleString()})
                    </td>
                  </tr>
                </tbody>
              )}
            </table>
            
            <div className="mt-6 text-xs font-semibold text-slate-600 text-right">
              พิมพ์เมื่อ: {new Date().toLocaleString('th-TH')}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
