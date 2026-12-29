import React, { useState, useMemo } from 'react';
import { 
  TrendingUp, 
  Calendar, 
  Store, 
  ArrowUpRight, 
  Sparkles, 
  CreditCard, 
  Banknote, 
  ChevronRight, 
  Info,
  DollarSign,
  BarChart3,
  Award,
  FileText,
  CheckCircle,
  Clock,
  X,
  Printer,
  Download,
  Eye,
  PieChart,
  ShoppingBag,
  ArrowDownRight,
  Layers,
  Receipt,
  Image as ImageIcon
} from 'lucide-react';
import DailySalesPreviewModal from './DailySalesPreviewModal';
import DailyOrdersModal from './DailyOrdersModal';
import MonthlyEodPrintModal from './MonthlyEodPrintModal';
import { isExpensePaid } from './FinancialDashboard';
import { 
  parseNumber, 
  getLocalYYYYMMDD, 
  normalizeBranchName, 
  parseThaiDate 
} from '../utils/parse';
import { getFuzzyKey } from '../utils/fuzzy';
import { calculateTieredCommission, DEFAULT_TIERED_COURSE_COMMISSION } from '../utils/payrollUtils';

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const THAI_MONTH_MAP = {
  'ม.ค.': 1, 'มกราคม': 1,
  'ก.พ.': 2, 'กุมภาพันธ์': 2,
  'มี.ค.': 3, 'มีนาคม': 3,
  'เม.ย.': 4, 'เมษายน': 4,
  'พ.ค.': 5, 'พฤษภาคม': 5,
  'มิ.ย.': 6, 'มิถุนายน': 6,
  'ก.ค.': 7, 'กรกฎาคม': 7,
  'ส.ค.': 8, 'สิงหาคม': 8,
  'ก.ย.': 9, 'กันยายน': 9,
  'ต.ค.': 10, 'ตุลาคม': 10,
  'พ.ย.': 11, 'พฤศจิกายน': 11,
  'ธ.ค.': 12, 'ธันวาคม': 12,
};

// Helper to convert any date representation to YYYY-MM-DD
export const extractIsoDate = (val) => {
  if (!val) return '';
  if (val instanceof Date) return isNaN(val.getTime()) ? '' : getLocalYYYYMMDD(val);
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return isNaN(d.getTime()) ? '' : getLocalYYYYMMDD(d);
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return isNaN(d.getTime()) ? '' : getLocalYYYYMMDD(d);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    // 1. Thai textual month like "26 พ.ย. 2569" or "26 พฤศจิกายน 2569"
    const thaiMatch = trimmed.match(/^(\d{1,2})\s+([^\s\d]+)\s+(\d{2,4})/);
    if (thaiMatch) {
      const d = parseInt(thaiMatch[1], 10);
      const mStr = thaiMatch[2].replace(/\.$/, '');
      let y = parseInt(thaiMatch[3], 10);
      const m = THAI_MONTH_MAP[mStr] || THAI_MONTH_MAP[mStr + '.'];
      if (m) {
        if (y < 100) y = y >= 55 ? (y + 2500 - 543) : (y + 2000);
        else if (y > 2400) y -= 543;
        const dt = new Date(y, m - 1, d);
        if (!isNaN(dt.getTime())) return getLocalYYYYMMDD(dt);
      }
    }
    // 2. ISO / Datetime strings with 'T'
    if (trimmed.includes('T')) {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) return getLocalYYYYMMDD(d);
    }
    // 3. parseThaiDate (handles DD/MM/YYYY, YYYY-MM-DD, Thai Buddhist year)
    const parsed = parseThaiDate(trimmed);
    if (parsed) return getLocalYYYYMMDD(parsed);
    // 4. Standard Date fallback
    const fallback = new Date(trimmed);
    return isNaN(fallback.getTime()) ? '' : getLocalYYYYMMDD(fallback);
  }
  return '';
};

const UNPAID_ORDER_STATUSES = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ', 'รอประเมินราคา', 'ยกเลิก', 'cancelled'];

export const isShopeeOrder = (o) => {
  if (!o) return false;
  const channel = String(o.orderChannel || o.channel || '').toLowerCase();
  const source = String(o.source || '').toUpperCase();
  const payment = String(o.paymentMethod || o.method || '').toLowerCase();
  return (
    channel === 'shopee' ||
    channel.includes('shopee') ||
    channel.includes('ช้อปปี้') ||
    channel.includes('ช็อปปี้') ||
    source === 'SHOPEE' ||
    Boolean(o.shopeeNetReceived !== undefined && o.shopeeNetReceived !== '') ||
    payment.includes('shopee') ||
    payment.includes('ช้อปปี้') ||
    payment.includes('ช็อปปี้')
  );
};

// Check if order counts toward customer sales revenue (real POS & approved/paid sales)
export const isOrderCompletedForRevenue = (o) => {
  if (!o || o.isCancelled || o.source === 'POS_Parked' || o.mergedIntoPosOrderNo) return false;
  // Exclude internal stock transfers & owner acquisitions & internal clinic use
  const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
  const isPO = o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า');
  const isStoreUse = o.transactionType === 'store_use' || (o.courseName || '').includes('[เบิกใช้');
  if (isReq || isPO || isStoreUse) return false;
  
  const rawStatus = String(getFuzzyKey(o, ['status', 'สถานะ']) || '').trim();
  if (rawStatus && UNPAID_ORDER_STATUSES.some(s => rawStatus.toLowerCase().includes(s.toLowerCase()))) {
    return false;
  }

  // Non-cancelled Shopee orders always count towards revenue
  if (isShopeeOrder(o)) {
    if (rawStatus && (rawStatus.includes('ยกเลิก') || rawStatus.includes('cancel') || rawStatus.includes('คืนเงิน') || rawStatus.includes('refund'))) {
      return false;
    }
    return true;
  }

  // POS orders (source === 'POS') are real completed point-of-sale transactions
  if (o.source === 'POS') return true;

  // General / web / customer app orders: completed, approved, paid, or shipped
  if (!rawStatus) return true;
  return (
    rawStatus === 'สำเร็จ' ||
    rawStatus === 'อนุมัติแล้ว' ||
    rawStatus === 'ชำระเงินแล้ว' ||
    rawStatus === 'กำลังจัดส่ง' ||
    rawStatus === 'จัดส่งแล้ว' ||
    rawStatus === 'เสร็จสิ้น' ||
    rawStatus === 'เรียบร้อย' ||
    rawStatus.includes('อนุมัติ') ||
    rawStatus.includes('สำเร็จ') ||
    rawStatus.includes('ชำระ')
  );
};

export const getOrderPendingCodAmount = (o) => {
  if (!o || isShopeeOrder(o)) return 0;
  const rawPrice = parseNumber(o?.price ?? o?.total ?? o?.totalPrice ?? o?.netPrice ?? 0);
  const splitCod = parseNumber(o?.splitPayment?.cod ?? o?.pendingAmount ?? o?.unpaidAmount ?? 0);
  if (splitCod > 0) return splitCod;
  const methodStr = String(o?.paymentMethod || o?.method || o?.paymentType || '').trim();
  if (methodStr.includes(':')) {
    let parsedCod = 0;
    methodStr.split(',').forEach((part) => {
      const t = part.trim();
      if (t.includes('COD') || t.includes('ค้าง')) {
        parsedCod += parseNumber(t.replace(/[^0-9.]/g, ''));
      }
    });
    if (parsedCod > 0) return parsedCod;
  } else {
    const lower = methodStr.toLowerCase();
    if (
      lower === 'cod' ||
      lower.includes('ค้าง') ||
      lower.includes('ปลายทาง') ||
      lower.includes('cod') ||
      o.isCod ||
      o.paymentGateway === 'cod'
    ) {
      return rawPrice;
    }
  }
  return 0;
};

const COURSE_ORDER_KEYWORDS = [
  'คอร์ส', 'คอส', 'โปรแกรม', 'รักษาสิว', 'รักษาฝ้า', 'ทำหน้า', 'นวดหน้า',
  'กดสิว', 'จี้ไฝ', 'ipl', 'rf', 'เมโส', 'ทรีทเม้นต์', 'ทรีตเมนต์',
  'เลเซอร์', 'ดูดสิว', 'ริดพิกเม้น', 'ลดฝ้า', 'ครั้ง)', 'set.'
];

export const isCourseOrder = (o) => {
  if (!o) return false;
  if (isShopeeOrder(o)) return false;
  if (Array.isArray(o.cartItems) && o.cartItems.length > 0) {
    let courseAmt = 0;
    let productAmt = 0;
    o.cartItems.forEach((it) => {
      const line = parseNumber(it.price) * parseNumber(it.qty || 1);
      if (it.type === 'course') courseAmt += line;
      else if (it.type !== 'usage' && it.type !== 'debt_payment') productAmt += line;
    });
    if (courseAmt > 0 && courseAmt >= productAmt) return true;
    if (productAmt > 0) return false;
  }
  if (o.type === 'course' || o.orderType === 'course') return true;
  if (o.type === 'product' || o.orderType === 'product') return false;
  const label = String(o.courseName || o.itemName || '').toLowerCase();
  return COURSE_ORDER_KEYWORDS.some((kw) => label.includes(kw));
};

export const isOrderSplitInstallment = (o) => {
  if (!o) return false;
  const pendingCod = getOrderPendingCodAmount(o);
  if (pendingCod <= 0) return false;
  // 🌟 กฎชัดเจน: ค้างค่าคอร์สรักษา = การแบ่งจ่าย (ไม่รวมยอดขาย) | ค้างค่าสินค้า/ครีม = รวมยอดขาย
  const methodStr = String(o?.paymentMethod || o?.method || o?.paymentType || '').trim();
  if (o.isInstallment || methodStr.includes('แบ่งจ่าย') || methodStr.includes('ผ่อน')) return true;
  return isCourseOrder(o);
};

// ยอดค้างในใบส่งยอด EOD ที่ให้นับรวมในยอดขาย/นำฝาก = เฉพาะค้างค่าสินค้า/ครีม/COD (ไม่รวมค้างคอร์สรักษาแบ่งจ่าย)
export const getEodIncludedCodSales = (eod, orderById = null) => {
  if (!eod) return 0;
  const rawCod = parseNumber(eod.codSales || 0);
  if (rawCod <= 0) return 0;
  const rawPendingList = Array.isArray(eod.pendingDetails) ? eod.pendingDetails : [];
  const nonShopeePending = rawPendingList.filter((p) => {
    const ch = String(p?.channel || p?.paymentMethod || '').toLowerCase();
    return !ch.includes('shopee');
  });
  if (nonShopeePending.length > 0) {
    return nonShopeePending.reduce((sum, p) => {
      const amt = parseNumber(p?.amount || 0);
      if (amt <= 0) return sum;
      const liveOrder = p?.id && orderById ? orderById.get(String(p.id)) : null;
      if (liveOrder) {
        return isOrderSplitInstallment(liveOrder) ? sum : sum + amt;
      }
      const ch = String(p?.channel || p?.paymentMethod || '');
      if (ch.includes('แบ่งจ่าย') || ch.includes('ผ่อน')) return sum;
      const itemLabel = String(p?.items || '').toLowerCase();
      if (COURSE_ORDER_KEYWORDS.some((kw) => itemLabel.includes(kw))) return sum;
      return sum + amt;
    }, 0);
  }
  return rawCod;
};

export const computeEodBaseSales = (eod, sumPaidChannels, includedCod) => {
  const rawCod = parseNumber(eod?.codSales || 0);
  const excludedCourseCod = Math.max(0, rawCod - includedCod);
  const rawTotal = parseNumber(eod?.totalSales);
  let tSales = rawTotal > 0 ? rawTotal : (sumPaidChannels + includedCod);
  if (rawTotal > 0) {
    if (includedCod > 0 && Math.abs(rawTotal - sumPaidChannels) <= 2) {
      tSales = sumPaidChannels + includedCod;
    } else if (excludedCourseCod > 0 && Math.abs(rawTotal - (sumPaidChannels + rawCod)) <= 2) {
      tSales = sumPaidChannels + includedCod;
    }
  }
  return tSales;
};

export const getEffectiveOrderPrice = (o) => {
  if (isShopeeOrder(o) && o?.shopeeNetReceived !== undefined && o?.shopeeNetReceived !== '') {
    return parseNumber(o.shopeeNetReceived);
  }
  const rawPrice = parseNumber(o?.price ?? o?.total ?? o?.totalPrice ?? o?.netPrice ?? 0);
  const creditPaid = parseNumber(o?.splitPayment?.credit || o?.creditPaidAmount || 0);
  // 🌟 ค้างค่าสินค้า/ครีม รวมยอดขาย | ค้างค่าคอร์สรักษา (แบ่งจ่าย) และเบิกเครดิต ไม่รวมยอดขาย
  const excludedPending = isOrderSplitInstallment(o) ? getOrderPendingCodAmount(o) : 0;
  if (creditPaid + excludedPending >= rawPrice && rawPrice > 0) return 0;
  return Math.max(0, rawPrice - creditPaid - excludedPending);
};

// มูลค่าครีม/สินค้าที่ลูกค้าเบิกด้วยเครดิตคอร์สในวันนั้น (โยกจากฝั่งคอร์ส → ฝั่งสินค้า/ครีม โดยไม่เพิ่มยอดขายรวม)
export const getOrderCreditCreamShiftAmount = (o) => {
  if (!o || isShopeeOrder(o)) return 0;
  const creditPaid = parseNumber(o?.splitPayment?.credit || o?.creditPaidAmount || 0);
  if (creditPaid <= 0) return 0;
  if (Array.isArray(o.cartItems) && o.cartItems.length > 0) {
    let rawCourse = 0;
    let rawProduct = 0;
    o.cartItems.forEach((it) => {
      const line = parseNumber(it.price) * parseNumber(it.qty || 1);
      if (it.type === 'course' || it.type === 'service') rawCourse += line;
      else rawProduct += line;
    });
    const totalRaw = rawCourse + rawProduct;
    if (totalRaw <= 0) return 0;
    return creditPaid * (rawProduct / totalRaw);
  }
  return isCourseOrder(o) ? 0 : creditPaid;
};

// คำนวณมูลค่าครีมในเซตคอร์สจาก histories (เบิกเครดิต / บันทึกครีมในเซตจาก AppSheet) เพื่อโยกจากฝั่งคอร์ส → ฝั่งสินค้า/ครีม
export const computeHistoryCreamShiftByIso = (histories = [], orders = [], selectedBranch = 'ทั้งหมด', monthPrefix = '') => {
  const shiftByIso = {};
  if (!Array.isArray(histories) || histories.length === 0) return shiftByIso;

  const normSelected = selectedBranch && selectedBranch !== 'ทั้งหมด' ? normalizeBranchName(selectedBranch) : '';
  const hasCoursePackageByIso = {};
  const posProductAmountsByIso = {};
  const creditOrderNos = new Set();

  (orders || []).forEach((o) => {
    if (!isOrderCompletedForRevenue(o) || isShopeeOrder(o)) return;
    if (normSelected) {
      const ob = normalizeBranchName(o.branch || 'เฉวง');
      if (ob && ob !== normSelected) return;
    }
    const iso = extractIsoDate(o.orderDateIso || o.date || o.createdAt);
    if (!iso || (monthPrefix && !iso.startsWith(monthPrefix))) return;

    if (getOrderCreditCreamShiftAmount(o) > 0 && o.orderNo) {
      creditOrderNos.add(String(o.orderNo));
    }

    const rawPrice = parseNumber(o.price ?? o.total ?? o.totalPrice ?? o.netPrice ?? 0);
    if (isCourseOrder(o) && rawPrice >= 3000) {
      hasCoursePackageByIso[iso] = true;
    } else if (!isCourseOrder(o) && rawPrice > 0) {
      if (!posProductAmountsByIso[iso]) posProductAmountsByIso[iso] = new Set();
      posProductAmountsByIso[iso].add(Math.round(rawPrice));
    }
  });

  histories.forEach((h) => {
    if (!h || h.isCancelled || h.isRefunded) return;
    const st = String(h['สถานะ'] || h.status || '').trim();
    if (st === 'ยกเลิก' || st === 'คืนเงินแล้ว') return;
    if (normSelected) {
      const hb = normalizeBranchName(h['สาขา'] || h.branch || 'เฉวง');
      if (hb && hb !== normSelected) return;
    }
    const iso = extractIsoDate(h['วันที่'] || h.col_1 || h.createdAt);
    if (!iso || (monthPrefix && !iso.startsWith(monthPrefix))) return;

    const orderNo = String(h['หมายเลขคำสั่งซื้อ'] || h.orderNo || '').trim();
    if (orderNo && creditOrderNos.has(orderNo)) return;

    const type = String(h['ประเภท'] || h.col_4 || '').trim();
    if (type === 'เบิกสินค้า' || type === 'เบิกใช้เครดิต') {
      const amt = parseNumber(h['ยอดเบิก'] || h['ยอดสินค้า'] || h['ยอดเงิน'] || h.col_19 || 0);
      if (amt > 0) shiftByIso[iso] = (shiftByIso[iso] || 0) + amt;
      return;
    }

    const isSheetRecord = Boolean(h.syncedFromSheet || h.sheetAutoSyncedAt || orderNo.startsWith('Order'));
    if (isSheetRecord && type.includes('ซื้อสินค้า')) {
      const prodAmt = parseNumber(h['ยอดสินค้า'] || h.col_31 || h['ยอดเงิน'] || h.col_19 || 0);
      if (
        prodAmt >= 1500 &&
        hasCoursePackageByIso[iso] &&
        !(posProductAmountsByIso[iso] && posProductAmountsByIso[iso].has(Math.round(prodAmt)))
      ) {
        shiftByIso[iso] = (shiftByIso[iso] || 0) + prodAmt;
      }
    }
  });

  return shiftByIso;
};

// คำนวณยอดขายคอร์ส vs สินค้า/ครีม สะสมรายเดือนตามใบส่งยอด EOD ของสาขา (แหล่งข้อมูลเดียวทั้งระบบ)
export const computeBranchMonthlyEodCourseProductTotals = ({
  dailySales = [],
  orders = [],
  histories = [],
  selectedBranch = 'ทั้งหมด',
  monthPrefix = '',
  todayIso = '',
} = {}) => {
  const effectiveTodayIso = todayIso || getLocalYYYYMMDD(new Date());
  const effectiveMonthPrefix = monthPrefix || effectiveTodayIso.slice(0, 7);

  const ordersByIdMap = new Map();
  (orders || []).forEach((o) => {
    if (o?.id) ordersByIdMap.set(String(o.id), o);
  });

  const monthlyEods = (dailySales || []).filter((ds) => {
    if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
      const dsBranch = normalizeBranchName(ds.branch || 'เฉวง');
      const sBranch = normalizeBranchName(selectedBranch);
      if (dsBranch !== sBranch) return false;
    }
    const dateIso = extractIsoDate(ds.date) || extractIsoDate(ds.createdAt);
    return Boolean(dateIso && dateIso.startsWith(effectiveMonthPrefix));
  });

  const orderSplitByIso = {};
  (orders || []).forEach((o) => {
    if (!isOrderCompletedForRevenue(o) || isShopeeOrder(o)) return;
    if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
      const oBranch = normalizeBranchName(o.branch || 'เฉวง');
      const sBranch = normalizeBranchName(selectedBranch);
      if (oBranch !== sBranch) return;
    }
    const iso = extractIsoDate(o.orderDateIso || o.date || o.createdAt);
    if (!iso || !iso.startsWith(effectiveMonthPrefix)) return;

    if (!orderSplitByIso[iso]) orderSplitByIso[iso] = { course: 0, product: 0, creditCreamShift: 0 };

    const creditShift = getOrderCreditCreamShiftAmount(o);
    if (creditShift > 0) orderSplitByIso[iso].creditCreamShift += creditShift;

    const eff = getEffectiveOrderPrice(o);
    if (eff <= 0) return;

    if (Array.isArray(o.cartItems) && o.cartItems.length > 0) {
      let rawCourse = 0;
      let rawProduct = 0;
      o.cartItems.forEach((it) => {
        const line = parseNumber(it.price) * parseNumber(it.qty || 1);
        if (it.type === 'course' || it.type === 'service') rawCourse += line;
        else if (it.type === 'usage' || it.type === 'debt_payment') {
          const nameLower = String(it.name || it.courseName || '').toLowerCase();
          if (COURSE_ORDER_KEYWORDS.some((kw) => nameLower.includes(kw))) rawCourse += line;
          else rawProduct += line;
        } else {
          rawProduct += line;
        }
      });
      const totalRaw = rawCourse + rawProduct;
      if (totalRaw > 0) {
        const prodAmt = eff * (rawProduct / totalRaw);
        orderSplitByIso[iso].product += prodAmt;
        orderSplitByIso[iso].course += Math.max(0, eff - prodAmt);
      } else {
        orderSplitByIso[iso].product += eff;
      }
    } else if (isCourseOrder(o)) {
      orderSplitByIso[iso].course += eff;
    } else {
      orderSplitByIso[iso].product += eff;
    }
  });

  const histShiftByIso = computeHistoryCreamShiftByIso(histories, orders, selectedBranch, effectiveMonthPrefix);
  const cappedByIso = {};
  let sumCourse = 0;
  let sumProduct = 0;

  monthlyEods.forEach((eod) => {
    const dateIso = extractIsoDate(eod.date) || extractIsoDate(eod.createdAt);
    if (!dateIso || dateIso > effectiveTodayIso) return;
    const cashSales = parseNumber(eod.cashSales || eod.totalCash || 0);
    const transferSales = parseNumber(eod.transferSales || eod.totalTransfer || 0);
    const onlineSales = parseNumber(eod.onlineSales || 0);
    const creditSales = parseNumber(eod.creditSales || 0);
    const includedCod = getEodIncludedCodSales(eod, ordersByIdMap);
    const manualTransfer = parseNumber(eod.manualTransfer || 0);
    const diff = parseNumber(eod.difference || 0);
    const sumPaidChannels = cashSales + transferSales + onlineSales + creditSales;
    const tSales = computeEodBaseSales(eod, sumPaidChannels, includedCod);
    const baseSales = tSales > 0 ? tSales : (sumPaidChannels + manualTransfer);
    const dayTotal = Math.max(0, baseSales + diff);

    const hasOrd = Boolean(orderSplitByIso[dateIso] && (orderSplitByIso[dateIso].course > 0 || orderSplitByIso[dateIso].product > 0));
    let dayCourse = Math.round(Math.max(0, hasOrd ? orderSplitByIso[dateIso].course : parseNumber(eod.courseSales || 0)));
    let dayProduct = Math.round(Math.max(0, hasOrd ? orderSplitByIso[dateIso].product : parseNumber(eod.productSales || 0)));

    if (dayCourse + dayProduct > dayTotal) {
      if (dayTotal <= 0) {
        dayCourse = 0;
        dayProduct = 0;
      } else {
        const ratio = dayTotal / (dayCourse + dayProduct);
        dayProduct = Math.floor(dayProduct * ratio);
        dayCourse = Math.max(0, Math.floor(dayTotal - dayProduct));
      }
    }

    const eodManualCreamShift = parseNumber(eod.courseCreamShift || 0);
    const rawCreditShift = Math.round((orderSplitByIso[dateIso]?.creditCreamShift || 0) + (histShiftByIso[dateIso] || 0) + eodManualCreamShift);
    const actualShift = Math.min(rawCreditShift, dayCourse);
    if (actualShift > 0) {
      dayCourse -= actualShift;
      dayProduct += actualShift;
    }

    cappedByIso[dateIso] = { course: dayCourse, product: dayProduct };
    sumCourse += dayCourse;
    sumProduct += dayProduct;
  });

  return {
    dailyCourseProductMap: cappedByIso,
    mtdCourseTotal: sumCourse,
    mtdProductTotal: sumProduct,
  };
};

export const parsePaymentBreakdown = (o) => {
  let cash = 0;
  let transfer = 0;
  let cod = 0;
  let shopee = 0;
  let other = 0;
  const price = getEffectiveOrderPrice(o);
  const pendingCod = getOrderPendingCodAmount(o);
  const isShopee = isShopeeOrder(o);
  if (isShopee) {
    shopee = price;
  }
  const methodStr = String(o?.paymentMethod || o?.method || o?.paymentType || '').trim();

  if (methodStr.includes(':')) {
    // Composite split payment format "เงินสด: 500, โอนเงิน: 1000"
    const parts = methodStr.split(',');
    parts.forEach(p => {
      const trimmed = p.trim();
      if (trimmed.startsWith('เงินสด:')) {
        cash += parseNumber(trimmed.replace('เงินสด:', ''));
      } else if (trimmed.startsWith('โอนเงิน:')) {
        transfer += parseNumber(trimmed.replace('โอนเงิน:', ''));
      } else if (trimmed.includes('COD') || trimmed.includes('ค้าง')) {
        cod += parseNumber(trimmed.replace(/[^0-9.]/g, ''));
      } else if (trimmed.includes('เครดิต')) {
        // ยอดเครดิตไม่รวมในกระแสเงินสด/ยอดขาย
      } else {
        other += parseNumber(trimmed.replace(/[^0-9.]/g, ''));
      }
    });
    if (cod === 0 && pendingCod > 0) cod = pendingCod;
  } else {
    const lower = methodStr.toLowerCase();
    if (isShopee) {
      shopee = price;
    } else if (lower === 'cash' || lower.includes('เงินสด')) {
      cash = price;
    } else if (lower === 'transfer' || lower.includes('โอน') || lower.includes('promptpay') || lower.includes('qr')) {
      transfer = price;
    } else if (lower.includes('cod') || lower.includes('ค้าง') || lower.includes('ปลายทาง') || o?.isCod || o?.paymentGateway === 'cod') {
      cod = pendingCod;
    } else {
      // Default clinic checkout without explicit label is Bank/QR transfer
      transfer = price;
    }
  }

  return { cash, transfer, cod, shopee, other };
};

const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

export default function DailySalesBannerChart({
  dailySales = [],
  orders = [],
  histories = [],
  expenses = [],
  branches = [],
  globalBranch = '',
  appSettings = null,
  onNavigateToTab = () => {}
}) {
  const [selectedBranch, setSelectedBranch] = useState(() => globalBranch || 'ทั้งหมด');
  const [dayRange, setDayRange] = useState(14); // 7, 14, 30
  const [hoveredDay, setHoveredDay] = useState(null);
  const [previewModalDate, setPreviewModalDate] = useState(null);
  const [viewOrdersModalDate, setViewOrdersModalDate] = useState(null);
  const [showEodReportModal, setShowEodReportModal] = useState(false);
  const [showPendingCodModal, setShowPendingCodModal] = useState(false);
  const [showTieredCommModal, setShowTieredCommModal] = useState(false);
  const [showGrossProfitModal, setShowGrossProfitModal] = useState(false);
  const [showMonthlyEodPrint, setShowMonthlyEodPrint] = useState(false);
  const [previewReceiptImage, setPreviewReceiptImage] = useState(null);
  const [gpReportTab, setGpReportTab] = useState('summary'); // 'summary' | 'daily' | 'expenses'
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all');

  // Sync if globalBranch changes
  React.useEffect(() => {
    if (globalBranch && selectedBranch !== 'ทั้งหมด' && selectedBranch !== globalBranch) {
      setSelectedBranch(globalBranch);
    }
  }, [globalBranch]);

  const todayIso = useMemo(() => getLocalYYYYMMDD(new Date()), []);

  const ordersByIdMap = useMemo(() => {
    const map = new Map();
    (orders || []).forEach((o) => {
      if (o?.id) map.set(String(o.id), o);
    });
    return map;
  }, [orders]);

  // Compute daily sales map for past 30 days
  const { 
    chartData, 
    todayStats, 
    yesterdayStats, 
    mtdTotal, 
    mtdPosTotal,
    mtdPosOrdersCount,
    mtdPosDaysCount,
    mtdInStorePosTotal = 0,
    mtdInStorePosOrdersCount = 0,
    mtdShopeeTotal = 0,
    mtdShopeeOrdersCount = 0,
    shopeeDateIso = '',
    mtdEodTotal,
    mtdEodDaysCount,
    mtdDepositTotal,
    mtdEodBreakdown = {
      cashSales: 0,
      cashRemitted: 0,
      cashDiff: 0,
      cashRetainedInFloat: 0,
      transfer: 0,
      online: 0,
      credit: 0,
      cod: 0,
      firstFloatCash: 0,
      latestFloatCash: 0,
      latestEndingFloat: 0,
      floatChange: 0,
      legacyFloatDaysCount: 0,
    },
    mtdDaysCount, 
    peakDay 
  } = useMemo(() => {
    const currentMonthPrefix = todayIso.substring(0, 7);

    // Filter orders by branch & validity
    const validOrders = orders.filter(o => {
      if (!isOrderCompletedForRevenue(o)) return false;
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const orderBranch = normalizeBranchName(o.branch || 'เฉวง');
        const targetBranch = normalizeBranchName(selectedBranch);
        if (orderBranch !== targetBranch) return false;
      }
      return true;
    });

    // Group orders by ISO date
    const ordersByDate = {};
    validOrders.forEach(o => {
      const dateIso = o.orderDateIso || extractIsoDate(o.createdAt || o.date || o['วันที่']);
      if (!dateIso) return;
      if (!ordersByDate[dateIso]) {
        ordersByDate[dateIso] = {
          total: 0,
          inStoreTotal: 0,
          shopeeTotal: 0,
          cash: 0,
          transfer: 0,
          cod: 0,
          shopee: 0,
          other: 0,
          orderCount: 0,
          inStoreOrderCount: 0,
          shopeeOrderCount: 0,
          orders: []
        };
      }
      const isShopee = isShopeeOrder(o);
      const price = getEffectiveOrderPrice(o);
      const breakdown = parsePaymentBreakdown(o);
      ordersByDate[dateIso].total += price;
      if (isShopee) {
        ordersByDate[dateIso].shopeeTotal += price;
        ordersByDate[dateIso].shopeeOrderCount += 1;
        ordersByDate[dateIso].shopee += price;
      } else {
        ordersByDate[dateIso].inStoreTotal += price;
        ordersByDate[dateIso].inStoreOrderCount += 1;
      }
      ordersByDate[dateIso].cash += breakdown.cash;
      ordersByDate[dateIso].transfer += breakdown.transfer;
      ordersByDate[dateIso].cod += breakdown.cod;
      ordersByDate[dateIso].other += breakdown.other;
      if (price > 0 || o.source === 'POS' || isShopee) {
        ordersByDate[dateIso].orderCount += 1;
      }
      ordersByDate[dateIso].orders.push(o);
    });

    // Check EOD submissions for extra adjustments
    const eodByDate = {};
    dailySales.forEach(ds => {
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const dsBranch = normalizeBranchName(ds.branch || 'เฉวง');
        const sBranch = normalizeBranchName(selectedBranch);
        if (dsBranch !== sBranch) return;
      }
      const dateIso = extractIsoDate(ds.date) || extractIsoDate(ds.createdAt);
      if (!dateIso) return;

      const manualTransfer = parseNumber(ds.manualTransfer || 0);
      const diff = parseNumber(ds.difference || 0);
      const extra = manualTransfer + diff;
      const includedCod = getEodIncludedCodSales(ds, ordersByIdMap);
      const sumPaidChannels = parseNumber(ds.cashSales) + parseNumber(ds.transferSales) + parseNumber(ds.onlineSales || 0);
      const tSales = computeEodBaseSales(ds, sumPaidChannels, includedCod);
      const baseSales = tSales > 0 ? tSales : (sumPaidChannels + manualTransfer);
      const dayEod = Math.max(0, baseSales + diff);
      
      eodByDate[dateIso] = {
        isSubmitted: true,
        status: ds.status || 'ปิดยอดแล้ว',
        totalSales: dayEod,
        rawTotalSales: tSales,
        totalDeposit: parseNumber(ds.totalDeposit || 0),
        cashSales: parseNumber(ds.cashSales),
        transferSales: parseNumber(ds.transferSales),
        difference: diff,
        extraSales: extra
      };
    });

    // Generate dates for current range
    const dateSet = new Set();
    for (let i = dayRange - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      dateSet.add(getLocalYYYYMMDD(d));
    }
    // ดึงวันที่ในเดือนปัจจุบันที่มีออเดอร์/Shopee อัพเดตเข้ามาแล้ว (เช่น วันสิ้นเดือน 30 พ.ย.) เข้ามาแสดงบนชาร์ต
    Object.keys(ordersByDate).forEach(dStr => {
      if (dStr.startsWith(currentMonthPrefix) && (ordersByDate[dStr].total > 0 || ordersByDate[dStr].shopeeTotal > 0)) {
        dateSet.add(dStr);
      }
    });
    const dates = Array.from(dateSet).sort();

    // Build chart array
    let maxVal = 0;
    let peak = { date: '', total: 0 };
    const chartItems = dates.map(dateStr => {
      const [year, month, day] = dateStr.split('-').map(Number);
      const dObj = new Date(year, month - 1, day);
      const dayName = THAI_DAYS_SHORT[dObj.getDay()];
      const monthName = THAI_MONTHS_SHORT[dObj.getMonth()];
      const thaiYearShort = (year + 543) % 100;

      const ordData = ordersByDate[dateStr] || { 
        total: 0, inStoreTotal: 0, shopeeTotal: 0, cash: 0, transfer: 0, cod: 0, shopee: 0, other: 0, orderCount: 0, inStoreOrderCount: 0, shopeeOrderCount: 0 
      };
      const eodData = eodByDate[dateStr];

      // รายรับจริงมาจากยอดบิลขาย POS โดยตรง ไม่นำยอดส่งยอดมาบวกซ้ำซ้อน
      let dayTotal = ordData.total > 0 ? ordData.total : (eodData ? eodData.totalSales : 0);

      if (dayTotal > maxVal) maxVal = dayTotal;
      if (dayTotal > peak.total) {
        peak = { date: `${day} ${monthName} ${year + 543}`, total: dayTotal, dateStr };
      }

      return {
        dateStr,
        dayNum: day,
        dayName,
        monthName,
        thaiYearShort,
        fullLabel: `${dayName} ${day} ${monthName} ${year + 543}`,
        total: dayTotal,
        posTotal: ordData.total,
        inStoreTotal: ordData.inStoreTotal,
        shopeeTotal: ordData.shopeeTotal,
        eodTotal: eodData ? eodData.totalSales : 0,
        cash: ordData.cash || (eodData ? eodData.cashSales : 0),
        transfer: ordData.transfer || (eodData ? eodData.transferSales : 0),
        shopee: ordData.shopee || 0,
        orderCount: ordData.orderCount,
        inStoreOrderCount: ordData.inStoreOrderCount,
        shopeeOrderCount: ordData.shopeeOrderCount,
        orders: ordData.orders || [],
        isToday: dateStr === todayIso,
        isSubmitted: Boolean(eodData)
      };
    });

    // Stats for Today & Yesterday
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayIso = getLocalYYYYMMDD(yesterdayDate);

    const todayItem = chartItems.find(i => i.dateStr === todayIso) || {
      total: 0, posTotal: 0, inStoreTotal: 0, shopeeTotal: 0, eodTotal: 0, cash: 0, transfer: 0, shopee: 0, orderCount: 0, inStoreOrderCount: 0, shopeeOrderCount: 0
    };
    const yesterdayItem = chartItems.find(i => i.dateStr === yesterdayIso) || {
      total: 0, posTotal: 0, inStoreTotal: 0, shopeeTotal: 0, eodTotal: 0, cash: 0, transfer: 0, shopee: 0, orderCount: 0, inStoreOrderCount: 0, shopeeOrderCount: 0
    };

    // Month-to-date calculation (all days from 1st of current month up to today + Shopee monthly uploads)
    // 1. ยอดสะสมจริงจาก POS (บิลขายหน้าร้าน + Shopee)
    let mtdPosSum = 0;
    let mtdPosOrdersCount = 0;
    let mtdPosDaysCount = 0;
    let mtdShopeeSum = 0;
    let mtdShopeeOrdersCount = 0;
    let mtdInStorePosSum = 0;
    let mtdInStorePosOrdersCount = 0;
    let latestShopeeDate = '';

    Object.entries(ordersByDate).forEach(([dStr, val]) => {
      if (dStr.startsWith(currentMonthPrefix)) {
        // ยอด Shopee: ดึงยอดมาแสดงทันทีเมื่อมีการอัพยอดแล้วในเดือนนี้ แม้จะลงบันทึกเป็นวันสิ้นเดือน
        if (val.shopeeTotal > 0 || val.shopeeOrderCount > 0) {
          mtdShopeeSum += (val.shopeeTotal || 0);
          mtdShopeeOrdersCount += (val.shopeeOrderCount || 0);
          if (!latestShopeeDate || dStr > latestShopeeDate) {
            latestShopeeDate = dStr;
          }
        }

        // ยอดขาย POS หน้าร้าน: นับเฉพาะวันที่ผ่านมาจนถึงวันนี้
        if (dStr <= todayIso) {
          mtdInStorePosSum += (val.inStoreTotal || 0);
          mtdInStorePosOrdersCount += (val.inStoreOrderCount || 0);
          if (val.inStoreTotal > 0) mtdPosDaysCount++;
        }
      }
    });

    // ยอดรวม POS ประจำเดือน = หน้าร้านสะสม + Shopee
    mtdPosSum = mtdInStorePosSum + mtdShopeeSum;
    mtdPosOrdersCount = mtdInStorePosOrdersCount + mtdShopeeOrdersCount;

    // 2. ยอดสะสมจากการส่งยอด (รองรับทั้งช่วงรอยต่อระบบเดิมปัดเศษ และระบบใหม่ที่คงเงินทอนตั้งต้นเท่าเดิมทุกวัน)
    let mtdEodSum = 0;
    let mtdEodDaysCount = 0;
    let mtdDepositSum = 0;
    let mtdEodCashSales = 0;
    let mtdEodCashRemitted = 0;
    let mtdEodCashDiff = 0;
    let mtdEodCashRetainedInFloat = 0;
    let mtdEodTransfer = 0;
    let mtdEodOnline = 0;
    let mtdEodCredit = 0;
    let mtdEodCod = 0;
    let firstFloatCash = 0;
    let firstFloatDate = '';
    let latestFloatCash = 0;
    let latestEndingFloat = 0;
    let latestFloatDate = '';
    let legacyFloatDaysCount = 0;

    dailySales.forEach(ds => {
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const dsBranch = normalizeBranchName(ds.branch || 'เฉวง');
        const sBranch = normalizeBranchName(selectedBranch);
        if (dsBranch !== sBranch) return;
      }
      const dateIso = extractIsoDate(ds.date) || extractIsoDate(ds.createdAt);
      if (dateIso && dateIso.startsWith(currentMonthPrefix) && dateIso <= todayIso) {
        const cashSales = parseNumber(ds.cashSales || ds.totalCash || 0);
        const transferSales = parseNumber(ds.transferSales || ds.totalTransfer || 0);
        const onlineSales = parseNumber(ds.onlineSales || 0);
        const creditSales = parseNumber(ds.creditSales || 0);
        const includedCod = getEodIncludedCodSales(ds, ordersByIdMap);
        const manualTransfer = parseNumber(ds.manualTransfer || 0);
        const diff = parseNumber(ds.difference || 0);
        const floatCash = parseNumber(ds.floatCash || 0);
        const hasNextFloat = ds.nextDayFloat !== undefined && ds.nextDayFloat !== null && ds.nextDayFloat !== '';
        const nextDayFloat = hasNextFloat ? parseNumber(ds.nextDayFloat) : floatCash;

        const sumPaidChannels = cashSales + transferSales + onlineSales + creditSales;
        const tSales = computeEodBaseSales(ds, sumPaidChannels, includedCod);
        const baseSales = tSales > 0 ? tSales : (sumPaidChannels + manualTransfer);
        const dayEod = Math.max(0, baseSales + diff);

        // 📅 วันที่ 7 ธ.ค. 2569 (2026-12-07) เป็นวันสุดท้ายของระบบส่งยอดแบบเดิม (ปัดเศษเงินทอน)
        // ตั้งแต่วันที่ 8 ธ.ค. 2569 เป็นต้นไปใช้ระบบใหม่ (เงินทอนคงที่ ส่งเงินสดเต็มจำนวน)
        const isLegacyCutoffDay = dateIso && dateIso <= '2026-12-07';
        const expectedFullCashRemit = Math.max(0, cashSales + diff);
        const hasStoredRemit = ds.remitAmount !== undefined && ds.remitAmount !== null && ds.remitAmount !== '';
        const storedDeposit = parseNumber(ds.totalDeposit || ds.expectedDeposit || 0);
        const nonCashPaid = transferSales + onlineSales + creditSales;

        let dayCashRemitted = expectedFullCashRemit;
        let dayDeposit = expectedFullCashRemit + nonCashPaid + includedCod;
        if (isLegacyCutoffDay) {
          if (storedDeposit > 0) {
            dayDeposit = storedDeposit;
            dayCashRemitted = Math.max(0, storedDeposit - nonCashPaid);
          } else if (hasStoredRemit) {
            dayCashRemitted = Math.max(0, parseNumber(ds.remitAmount));
            dayDeposit = dayCashRemitted + nonCashPaid + includedCod;
          }
        }

        const dayRetainedInFloat = expectedFullCashRemit - dayCashRemitted;
        if (isLegacyCutoffDay || Math.abs(dayRetainedInFloat) >= 1) {
          legacyFloatDaysCount += 1;
        }

        mtdEodSum += dayEod;
        mtdDepositSum += dayDeposit;
        mtdEodCashSales += cashSales;
        mtdEodCashRemitted += dayCashRemitted;
        mtdEodCashDiff += diff;
        mtdEodCashRetainedInFloat += dayRetainedInFloat;
        mtdEodTransfer += transferSales;
        mtdEodOnline += onlineSales;
        mtdEodCredit += creditSales;
        mtdEodCod += includedCod;

        if (floatCash > 0 && (!firstFloatDate || dateIso < firstFloatDate)) {
          firstFloatDate = dateIso;
          firstFloatCash = floatCash;
        }
        if ((floatCash > 0 || nextDayFloat > 0) && (!latestFloatDate || dateIso >= latestFloatDate)) {
          latestFloatDate = dateIso;
          latestFloatCash = floatCash;
          latestEndingFloat = nextDayFloat > 0 ? nextDayFloat : floatCash;
        }
        if (dayEod > 0 || dayDeposit > 0) mtdEodDaysCount++;
      }
    });

    const floatChange = (firstFloatCash > 0 && latestEndingFloat > 0) ? (latestEndingFloat - firstFloatCash) : 0;

    // 3. ยอดรวมผสมสำหรับภาพรวม (Combined MTD)
    let mtdCombinedSum = 0;
    let mtdCombinedCount = 0;
    Object.entries(ordersByDate).forEach(([dStr, val]) => {
      if (dStr.startsWith(currentMonthPrefix)) {
        if (dStr <= todayIso) {
          mtdCombinedSum += val.total;
          if (val.total > 0) mtdCombinedCount++;
        } else if (val.shopeeTotal > 0) {
          // รวมยอด Shopee ที่ลงไว้ ณ วันสิ้นเดือนเข้ายอดสะสมเดือนนี้ด้วย
          mtdCombinedSum += val.shopeeTotal;
        }
      }
    });
    Object.entries(eodByDate).forEach(([dStr, eod]) => {
      if (dStr.startsWith(currentMonthPrefix) && dStr <= todayIso) {
        if (!ordersByDate[dStr] && eod.totalSales > 0) {
          mtdCombinedSum += eod.totalSales;
          mtdCombinedCount++;
        }
      }
    });

    return {
      chartData: chartItems,
      maxVal: maxVal > 0 ? maxVal : 10000,
      todayStats: todayItem,
      yesterdayStats: yesterdayItem,
      mtdTotal: mtdCombinedSum,
      mtdPosTotal: mtdPosSum,
      mtdPosOrdersCount,
      mtdPosDaysCount,
      mtdInStorePosTotal: mtdInStorePosSum,
      mtdInStorePosOrdersCount,
      mtdShopeeTotal: mtdShopeeSum,
      mtdShopeeOrdersCount,
      shopeeDateIso: latestShopeeDate || '',
      mtdEodTotal: mtdEodSum,
      mtdEodDaysCount,
      mtdDepositTotal: mtdDepositSum,
      mtdEodBreakdown: {
        cashSales: mtdEodCashSales,
        cashRemitted: mtdEodCashRemitted,
        cashDiff: mtdEodCashDiff,
        cashRetainedInFloat: mtdEodCashRetainedInFloat,
        transfer: mtdEodTransfer,
        online: mtdEodOnline,
        credit: mtdEodCredit,
        cod: mtdEodCod,
        firstFloatCash,
        latestFloatCash,
        latestEndingFloat,
        floatChange,
        legacyFloatDaysCount,
      },
      mtdDaysCount: mtdCombinedCount > 0 ? mtdCombinedCount : 1,
      peakDay: peak
    };
  }, [orders, dailySales, selectedBranch, dayRange, todayIso]);

  // --- EOD Submissions & Store Expenses Computations ---
  const currentMonthDate = new Date();
  const currentMonthPrefix = todayIso.substring(0, 7);
  const currentMonthNameThai = THAI_MONTHS_FULL[currentMonthDate.getMonth()] || '';
  const currentYearThai = currentMonthDate.getFullYear() + 543;

  // รายการส่งยอดประจำเดือน (EODs)
  const monthlyEods = useMemo(() => {
    return (dailySales || []).filter(ds => {
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const dsBranch = normalizeBranchName(ds.branch || 'เฉวง');
        const sBranch = normalizeBranchName(selectedBranch);
        if (dsBranch !== sBranch) return false;
      }
      const dateIso = extractIsoDate(ds.date) || extractIsoDate(ds.createdAt);
      return Boolean(dateIso && dateIso.startsWith(currentMonthPrefix));
    }).sort((a, b) => {
      const da = extractIsoDate(a.date) || extractIsoDate(a.createdAt) || '';
      const db = extractIsoDate(b.date) || extractIsoDate(b.createdAt) || '';
      return db.localeCompare(da);
    });
  }, [dailySales, selectedBranch, currentMonthPrefix]);

  // 💆‍♀️🧴 แยกยอดขายคอร์ส vs สินค้า/ครีม รายวัน (การันตี ยอดคอร์ส + ยอดสินค้า <= ยอดขายของแต่ละวันเสมอ)
  const { dailyCourseProductMap, mtdCourseTotal, mtdProductTotal } = useMemo(() => {
    const orderSplitByIso = {};
    (orders || []).forEach((o) => {
      if (!isOrderCompletedForRevenue(o) || isShopeeOrder(o)) return;
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const oBranch = normalizeBranchName(o.branch || 'เฉวง');
        const sBranch = normalizeBranchName(selectedBranch);
        if (oBranch !== sBranch) return;
      }
      const iso = extractIsoDate(o.orderDateIso || o.date || o.createdAt);
      if (!iso || !iso.startsWith(currentMonthPrefix)) return;

      if (!orderSplitByIso[iso]) orderSplitByIso[iso] = { course: 0, product: 0, creditCreamShift: 0 };

      // เก็บมูลค่าครีมที่เบิกจากเครดิตคอร์ส เพื่อโยกจากฝั่งคอร์ส → ฝั่งสินค้า/ครีม (ไม่เพิ่มยอดขายรวม)
      const creditShift = getOrderCreditCreamShiftAmount(o);
      if (creditShift > 0) {
        orderSplitByIso[iso].creditCreamShift += creditShift;
      }

      const eff = getEffectiveOrderPrice(o);
      if (eff <= 0) return;

      if (Array.isArray(o.cartItems) && o.cartItems.length > 0) {
        let rawCourse = 0;
        let rawProduct = 0;
        o.cartItems.forEach((it) => {
          const line = parseNumber(it.price) * parseNumber(it.qty || 1);
          if (it.type === 'course' || it.type === 'service') {
            rawCourse += line;
          } else if (it.type === 'usage' || it.type === 'debt_payment') {
            const nameLower = String(it.name || it.courseName || '').toLowerCase();
            if (COURSE_ORDER_KEYWORDS.some((kw) => nameLower.includes(kw))) rawCourse += line;
            else rawProduct += line;
          } else {
            rawProduct += line;
          }
        });
        const totalRaw = rawCourse + rawProduct;
        if (totalRaw > 0) {
          const prodAmt = eff * (rawProduct / totalRaw);
          orderSplitByIso[iso].product += prodAmt;
          orderSplitByIso[iso].course += Math.max(0, eff - prodAmt);
        } else {
          orderSplitByIso[iso].product += eff;
        }
      } else if (isCourseOrder(o)) {
        orderSplitByIso[iso].course += eff;
      } else {
        orderSplitByIso[iso].product += eff;
      }
    });

    const histShiftByIso = computeHistoryCreamShiftByIso(histories, orders, selectedBranch, currentMonthPrefix);
    const cappedByIso = {};
    let sumCourse = 0;
    let sumProduct = 0;

    monthlyEods.forEach((eod) => {
      const dateIso = extractIsoDate(eod.date) || extractIsoDate(eod.createdAt);
      if (!dateIso || dateIso > todayIso) return;
      const cashSales = parseNumber(eod.cashSales || eod.totalCash || 0);
      const transferSales = parseNumber(eod.transferSales || eod.totalTransfer || 0);
      const onlineSales = parseNumber(eod.onlineSales || 0);
      const creditSales = parseNumber(eod.creditSales || 0);
      const includedCod = getEodIncludedCodSales(eod, ordersByIdMap);
      const manualTransfer = parseNumber(eod.manualTransfer || 0);
      const diff = parseNumber(eod.difference || 0);
      const sumPaidChannels = cashSales + transferSales + onlineSales + creditSales;
      const tSales = computeEodBaseSales(eod, sumPaidChannels, includedCod);
      const baseSales = tSales > 0 ? tSales : (sumPaidChannels + manualTransfer);
      const dayTotal = Math.max(0, baseSales + diff);

      const hasOrd = Boolean(orderSplitByIso[dateIso] && (orderSplitByIso[dateIso].course > 0 || orderSplitByIso[dateIso].product > 0));
      let dayCourse = Math.round(Math.max(0, hasOrd ? orderSplitByIso[dateIso].course : parseNumber(eod.courseSales || 0)));
      let dayProduct = Math.round(Math.max(0, hasOrd ? orderSplitByIso[dateIso].product : parseNumber(eod.productSales || 0)));

      // ล็อกไม่ให้ ยอดคอร์ส + ยอดสินค้า เกินยอดขายของวันนั้น (dayTotal) เด็ดขาด
      if (dayCourse + dayProduct > dayTotal) {
        if (dayTotal <= 0) {
          dayCourse = 0;
          dayProduct = 0;
        } else {
          const ratio = dayTotal / (dayCourse + dayProduct);
          dayProduct = Math.floor(dayProduct * ratio);
          dayCourse = Math.max(0, Math.floor(dayTotal - dayProduct));
        }
      }

      // โยกมูลค่าครีมที่เบิกจากเครดิตคอร์ส / เซตครีมในประวัติ (AppSheet) / ค่าที่บันทึกรายวัน ออกจากยอดคอร์ส → ไปเพิ่มยอดสินค้า/ครีม (ผลรวมคงเดิมเป๊ะ)
      const eodManualCreamShift = parseNumber(eod.courseCreamShift || 0);
      const rawCreditShift = Math.round((orderSplitByIso[dateIso]?.creditCreamShift || 0) + (histShiftByIso[dateIso] || 0) + eodManualCreamShift);
      const actualShift = Math.min(rawCreditShift, dayCourse);
      if (actualShift > 0) {
        dayCourse -= actualShift;
        dayProduct += actualShift;
      }

      cappedByIso[dateIso] = { course: dayCourse, product: dayProduct };
      sumCourse += dayCourse;
      sumProduct += dayProduct;
    });

    return {
      dailyCourseProductMap: cappedByIso,
      mtdCourseTotal: sumCourse,
      mtdProductTotal: sumProduct,
    };
  }, [orders, histories, monthlyEods, selectedBranch, currentMonthPrefix, todayIso, ordersByIdMap]);

  // 📦 รายการค้างชำระ / COD ประจำเดือน (สำหรับกดดูรายละเอียดจากการ์ด ค้างชำระ / COD)
  const monthlyPendingCodItems = useMemo(() => {
    const orderById = new Map();
    const ordersByIso = {};
    (orders || []).forEach(o => {
      if (o?.id) orderById.set(String(o.id), o);
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const oBranch = normalizeBranchName(o.branch || 'เฉวง');
        const sBranch = normalizeBranchName(selectedBranch);
        if (oBranch !== sBranch) return;
      }
      const dIso = extractIsoDate(o.date) || extractIsoDate(o.createdAt);
      if (dIso && dIso.startsWith(currentMonthPrefix)) {
        if (!ordersByIso[dIso]) ordersByIso[dIso] = [];
        ordersByIso[dIso].push(o);
      }
    });

    const items = [];
    const seenKeys = new Set();

    monthlyEods.forEach(eod => {
      const dateIso = extractIsoDate(eod.date) || extractIsoDate(eod.createdAt) || '';
      if (!dateIso || dateIso > todayIso) return;
      const eodCodSales = parseNumber(eod.codSales || 0);
      const rawPendingList = Array.isArray(eod.pendingDetails) ? eod.pendingDetails : [];
      const nonShopeePending = rawPendingList.filter(p => {
        const ch = String(p?.channel || p?.paymentMethod || '').toLowerCase();
        return !ch.includes('shopee');
      });

      let addedForDay = 0;

      if (nonShopeePending.length > 0) {
        nonShopeePending.forEach((p, idx) => {
          const amt = parseNumber(p?.amount || 0);
          if (amt <= 0) return;
          const liveOrder = p?.id ? orderById.get(String(p.id)) : null;
          const isCourseInstallment = liveOrder
            ? isOrderSplitInstallment(liveOrder)
            : (String(p?.channel || p?.paymentMethod || '').includes('แบ่งจ่าย') ||
               String(p?.channel || p?.paymentMethod || '').includes('ผ่อน') ||
               COURSE_ORDER_KEYWORDS.some((kw) => String(p?.items || '').toLowerCase().includes(kw)));
          const key = p?.id ? `id:${p.id}` : `eod:${dateIso}:${idx}:${amt}:${p?.customer || ''}`;
          if (seenKeys.has(key)) return;
          seenKeys.add(key);
          addedForDay += amt;
          items.push({
            key,
            dateIso,
            dateLabel: eod.date || dateIso,
            time: p?.time || '-',
            customer: p?.customer || liveOrder?.customerName || liveOrder?.deliveryName || 'ลูกค้าทั่วไป',
            items: p?.items || liveOrder?.courseName || liveOrder?.itemName || '-',
            channel: p?.channel || liveOrder?.paymentMethod || 'ค้างชำระ / COD',
            amount: amt,
            isCourseInstallment,
            liveStatus: liveOrder?.status || '',
            trackingNo: liveOrder?.trackingNo || '',
            orderNo: liveOrder?.orderNo || '',
          });
        });
      }

      // Fallback: ถ้าใบส่งยอดเก่ามี codSales > 0 แต่ไม่ได้เก็บ pendingDetails ไว้ ให้ดึงจากบิลของวันนั้น
      if (addedForDay === 0 && eodCodSales > 0) {
        const dayOrders = (ordersByIso[dateIso] || []).filter(o => {
          if (o.isCancelled || o.isRefunded) return false;
          if (isShopeeOrder(o)) return false;
          const pCod = getOrderPendingCodAmount(o);
          const bCod = parsePaymentBreakdown(o).cod;
          return pCod > 0 || bCod > 0;
        });

        dayOrders.forEach((o, idx) => {
          const amt = getOrderPendingCodAmount(o) || parsePaymentBreakdown(o).cod || 0;
          if (amt <= 0) return;
          const key = o?.id ? `id:${o.id}` : `ord:${dateIso}:${idx}:${amt}`;
          if (seenKeys.has(key)) return;
          seenKeys.add(key);
          addedForDay += amt;
          const itemNames = Array.isArray(o.cartItems) && o.cartItems.length > 0
            ? o.cartItems.map(it => `${it.name || 'สินค้า'} x${it.qty || 1}`).join(', ')
            : (o.courseName || o.itemName || '-');
          items.push({
            key,
            dateIso,
            dateLabel: eod.date || dateIso,
            time: o.time || (o.createdAt && String(o.createdAt).includes('T') ? String(o.createdAt).split('T')[1]?.slice(0, 5) : '-'),
            customer: o.customerName || o.deliveryName || o.customerPhone || 'ลูกค้าทั่วไป',
            items: itemNames,
            channel: o.paymentMethod || 'ค้างชำระ / COD',
            amount: amt,
            isCourseInstallment: isOrderSplitInstallment(o),
            liveStatus: o.status || '',
            trackingNo: o.trackingNo || '',
            orderNo: o.orderNo || '',
          });
        });

        // ถ้าในวันนั้นยังหายอดรายบิลไม่เจอ ให้แสดงเป็นรายการสรุปประจำวันพร้อมปุ่มเปิดดูใบ A4
        if (addedForDay === 0) {
          items.push({
            key: `summary:${dateIso}:${eodCodSales}`,
            dateIso,
            dateLabel: eod.date || dateIso,
            time: '-',
            customer: `สรุปยอดค้างชำระ/COD ประจำวันที่ ${eod.date || dateIso}`,
            items: 'แตะ "ดูใบ A4" หรือ "ดูบิลวันนั้น" เพื่อตรวจสอบรายการบิล',
            channel: 'ใบส่งยอด EOD',
            amount: eodCodSales,
            liveStatus: eod.status || 'ส่งยอดแล้ว',
            trackingNo: '',
            orderNo: '',
          });
        }
      }
    });

    return items.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
  }, [monthlyEods, orders, selectedBranch, currentMonthPrefix, todayIso]);

  // ค่าใช้จ่ายในร้านทั้งหมดประจำเดือน (เฉพาะรายการที่จ่ายแล้ว)
  const monthlyExpenses = useMemo(() => {
    return (expenses || []).filter(e => {
      if (!isExpensePaid(e)) return false;
      if (e?.type === 'treasury' || e?.category === 'เงินทุนตั้งต้น' || e?.category === 'รับเงินกู้ยืม' || e?.category === 'เงินสด' || e?.category === 'ทองคำ') return false;
      if (selectedBranch && selectedBranch !== 'ทั้งหมด') {
        const eb = normalizeBranchName(e.branch || '');
        const sb = normalizeBranchName(selectedBranch);
        if (eb && sb && eb !== sb) return false;
      }
      const dateIso = extractIsoDate(e.date) || extractIsoDate(e.createdAt);
      return Boolean(dateIso && dateIso.startsWith(currentMonthPrefix));
    }).sort((a, b) => {
      const da = extractIsoDate(a.date) || extractIsoDate(a.createdAt) || '';
      const db = extractIsoDate(b.date) || extractIsoDate(b.createdAt) || '';
      return db.localeCompare(da);
    });
  }, [expenses, selectedBranch, currentMonthPrefix]);

  const mtdExpensesTotal = useMemo(() => {
    return monthlyExpenses.reduce((sum, e) => sum + parseNumber(e.amount), 0);
  }, [monthlyExpenses]);

  // สรุปค่าใช้จ่ายแยกตามหมวดหมู่
  const expensesByCategory = useMemo(() => {
    const map = {};
    monthlyExpenses.forEach(e => {
      const cat = e.category || 'ค่าอุปกรณ์/เบิกจิปาถะ';
      map[cat] = (map[cat] || 0) + parseNumber(e.amount);
    });
    return Object.entries(map).map(([category, amount]) => ({
      category,
      amount,
      percent: mtdExpensesTotal > 0 ? Math.round((amount / mtdExpensesTotal) * 100) : 0
    })).sort((a, b) => b.amount - a.amount);
  }, [monthlyExpenses, mtdExpensesTotal]);

  // ยอดขายรวมทั้งสิ้น & กำไรขาดทุนขั้นต้น (Gross Profit)
  const totalSalesRevenue = useMemo(() => {
    return mtdPosTotal > 0 ? mtdPosTotal : mtdEodTotal;
  }, [mtdPosTotal, mtdEodTotal]);

  const grossProfit = useMemo(() => {
    return totalSalesRevenue - mtdExpensesTotal;
  }, [totalSalesRevenue, mtdExpensesTotal]);

  const grossMarginPercent = useMemo(() => {
    return totalSalesRevenue > 0 ? Math.round((grossProfit / totalSalesRevenue) * 100) : 0;
  }, [grossProfit, totalSalesRevenue]);

  // ตารางเปรียบเทียบผลประกอบการรายวัน (Daily P&L)
  const dailyPnLList = useMemo(() => {
    const expByDay = {};
    monthlyExpenses.forEach(e => {
      const d = extractIsoDate(e.date) || extractIsoDate(e.createdAt);
      if (d) expByDay[d] = (expByDay[d] || 0) + parseNumber(e.amount);
    });

    const daysSet = new Set();
    chartData.forEach(d => {
      if (d.dateStr && d.dateStr.startsWith(currentMonthPrefix)) {
        daysSet.add(d.dateStr);
      }
    });
    Object.keys(expByDay).forEach(d => daysSet.add(d));

    return Array.from(daysSet).sort((a, b) => b.localeCompare(a)).map(dStr => {
      const chartItem = chartData.find(c => c.dateStr === dStr);
      const sales = chartItem?.total || 0;
      const posSales = chartItem?.posTotal ?? sales;
      const shopeeSales = chartItem?.shopeeTotal || 0;
      const exp = expByDay[dStr] || 0;
      const profit = sales - exp;
      return {
        dateStr: dStr,
        fullLabel: chartItem?.fullLabel || dStr,
        sales,
        posSales,
        shopeeSales,
        expense: exp,
        profit
      };
    });
  }, [chartData, monthlyExpenses, currentMonthPrefix]);

  // Comparison with yesterday
  const diffFromYesterday = todayStats.total - yesterdayStats.total;
  const pctFromYesterday = yesterdayStats.total > 0 
    ? Math.round((diffFromYesterday / yesterdayStats.total) * 100) 
    : (todayStats.total > 0 ? 100 : 0);
  const mtdDiff = mtdPosTotal - mtdEodTotal;
  const inStoreDiff = (mtdShopeeTotal > 0 ? mtdInStorePosTotal : mtdPosTotal) - mtdEodTotal;

  // Average per day in current timeframe
  const totalInPeriod = chartData.reduce((s, i) => s + i.total, 0);
  const avgPerDayInPeriod = chartData.length > 0 ? Math.round(totalInPeriod / chartData.length) : 0;
  const maxChartVal = useMemo(() => {
    const rawMax = Math.max(...chartData.map(d => d.total), 1000);
    // Round up nicely to nearest 5,000 or 10,000 for chart headroom
    const step = rawMax > 50000 ? 10000 : 5000;
    return Math.ceil((rawMax * 1.15) / step) * step;
  }, [chartData]);

  // SVG Chart Dimensions
  const svgWidth = 800;
  const svgHeight = 200;
  const chartPaddingTop = 24;
  const chartPaddingBottom = 32;
  const chartPaddingLeft = 12;
  const chartPaddingRight = 12;
  const usableWidth = svgWidth - chartPaddingLeft - chartPaddingRight;
  const usableHeight = svgHeight - chartPaddingTop - chartPaddingBottom;

  const barCount = chartData.length;
  const barSpacing = usableWidth / barCount;
  const barWidth = Math.max(8, Math.min(32, barSpacing * 0.65));

  // Current active tooltip item
  const activeDay = hoveredDay || chartData.find(d => d.isToday) || chartData[chartData.length - 1];

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white shadow-2xl border border-indigo-500/20 p-4 sm:p-7 mb-8 transition-all">
      {/* Background ambient lighting */}
      <div className="absolute -top-32 -right-32 w-96 h-96 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-500/5 via-transparent to-transparent pointer-events-none" />

      {/* 🌟 Header & Controls Bar 🌟 */}
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-indigo-800/40">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-inner">
              <TrendingUp size={18} className="text-emerald-400" />
            </span>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2">
              สรุปยอดขายประจำวัน
            </h2>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold backdrop-blur-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>อัปเดตสด Real-time</span>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            ภาพรวมการเติบโตยอดขาย ประจำสาขา {selectedBranch} • ดูสถิติย้อนหลังและเปรียบเทียบยอดขาย
          </p>
        </div>

        {/* Filter controls */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          {/* Branch Pill Selector */}
          <div className="flex items-center bg-slate-800/80 p-1 rounded-2xl border border-indigo-900/60 backdrop-blur-md">
            <button
              onClick={() => setSelectedBranch('ทั้งหมด')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                selectedBranch === 'ทั้งหมด'
                  ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              ทุกสาขา
            </button>
            {branches.map(b => {
              const bName = b.name || b.id;
              if (!bName) return null;
              return (
                <button
                  key={bName}
                  onClick={() => setSelectedBranch(bName)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    selectedBranch === bName
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {bName}
                </button>
              );
            })}
          </div>

          {/* Timeframe Selector */}
          <div className="flex items-center bg-slate-800/80 p-1 rounded-2xl border border-indigo-900/60 backdrop-blur-md">
            {[7, 14, 30].map(days => (
              <button
                key={days}
                onClick={() => setDayRange(days)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  dayRange === days
                    ? 'bg-white text-slate-900 shadow-md font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {days} วัน
              </button>
            ))}
          </div>

          {/* Quick link to Financials */}
          <button
            onClick={() => onNavigateToTab('financials')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 border border-indigo-400/30 text-xs font-bold transition-all active:scale-95 shadow-sm ml-auto sm:ml-0"
            title="ดูรายงานบัญชีการเงินเต็มรูปแบบ"
          >
            <span>รายงานการเงิน</span>
            <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      {/* 📊 Key Metrics KPI Cards Row 📊 */}
      <div className="relative z-10 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4 my-6">
        {/* KPI 1: ยอดขายวันนี้ */}
        <div 
          onClick={() => setViewOrdersModalDate(todayIso)}
          className="bg-slate-800/50 hover:bg-slate-800/80 p-4 sm:p-5 rounded-2xl border border-indigo-500/20 hover:border-emerald-500/40 backdrop-blur-md transition-all cursor-pointer group shadow-lg active:scale-[0.99] relative overflow-hidden"
          title="คลิกเพื่อเปิดดูบิลคำสั่งซื้อวันนี้ทั้งหมด"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-xl group-hover:bg-emerald-500/20 transition-all pointer-events-none" />
          <div className="flex items-center justify-between mb-1.5 relative z-10">
            <span className="text-xs font-bold text-slate-400 flex items-center gap-1 group-hover:text-emerald-300 transition-colors">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              ยอดขายวันนี้
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/20 group-hover:bg-emerald-500/30 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1 transition-all">
              <span>{todayStats.orderCount} บิล</span>
              <ArrowUpRight size={11} className="opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 -translate-y-0.5 transition-transform" />
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white tracking-tight group-hover:text-emerald-100 transition-colors">
            ฿{todayStats.total.toLocaleString()}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] sm:text-xs">
            <div className="flex items-center gap-1.5">
              {diffFromYesterday >= 0 ? (
                <span className="text-emerald-400 font-bold flex items-center">
                  ↑ +฿{diffFromYesterday.toLocaleString()} {pctFromYesterday > 0 && `(+${pctFromYesterday}%)`}
                </span>
              ) : (
                <span className="text-rose-400 font-bold flex items-center">
                  ↓ -฿{Math.abs(diffFromYesterday).toLocaleString()} ({pctFromYesterday}%)
                </span>
              )}
              <span className="text-slate-500">vs เมื่อวาน</span>
            </div>
            <span className="text-[10px] font-bold text-emerald-400 group-hover:text-emerald-300 flex items-center gap-0.5 underline decoration-emerald-500/40">
              กดดูบิล ↗
            </span>
          </div>
        </div>

        {/* KPI 2: ช่องทางการชำระวันนี้ */}
        <div 
          onClick={() => setViewOrdersModalDate(todayIso)}
          className="bg-slate-800/50 hover:bg-slate-800/80 p-4 sm:p-5 rounded-2xl border border-indigo-500/20 hover:border-cyan-500/40 backdrop-blur-md transition-all cursor-pointer group active:scale-[0.99]"
          title="คลิกเพื่อดูรายการบิลวันนี้แยกตามช่องทางชำระ"
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-slate-400">ช่องทางชำระวันนี้</span>
            <span className="text-[10px] text-indigo-300 font-bold">
              โอน / เงินสด{todayStats.shopee > 0 ? ' / Shopee' : ''}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-lg sm:text-xl font-black text-cyan-300">
              ฿{todayStats.transfer.toLocaleString()}
            </span>
            <span className="text-xs text-slate-400">โอนเงิน</span>
          </div>
          {/* Mini progress bar */}
          <div className="w-full bg-slate-700/60 rounded-full h-1.5 my-2 overflow-hidden flex">
            {todayStats.total > 0 ? (
              <>
                <div 
                  className="bg-cyan-400 h-full rounded-l-full" 
                  style={{ width: `${Math.round((todayStats.transfer / todayStats.total) * 100)}%` }} 
                />
                <div 
                  className="bg-emerald-400 h-full" 
                  style={{ width: `${Math.round((todayStats.cash / todayStats.total) * 100)}%` }} 
                />
                {todayStats.shopee > 0 && (
                  <div 
                    className="bg-orange-500 h-full rounded-r-full" 
                    style={{ width: `${Math.round((todayStats.shopee / todayStats.total) * 100)}%` }} 
                  />
                )}
              </>
            ) : (
              <div className="w-full bg-slate-700" />
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 flex-wrap gap-1">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              โอน {todayStats.total > 0 ? Math.round((todayStats.transfer / todayStats.total) * 100) : 0}%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              สด ฿{todayStats.cash.toLocaleString()}
            </span>
            {todayStats.shopee > 0 && (
              <span className="flex items-center gap-1 text-orange-400 font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                Shopee ฿{todayStats.shopee.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {/* KPI 3: ยอดสะสมเดือนนี้ (MTD) - ยอดจาก POS คู่กับ ยอด Shopee และ ยอดส่งยอด */}
        <div className="bg-slate-800/50 hover:bg-slate-800/70 p-3.5 sm:p-5 rounded-2xl border border-indigo-500/20 backdrop-blur-md transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Store size={14} className="text-purple-400" />
                ยอดสะสมเดือนนี้ (MTD)
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30">
                {new Date().toLocaleDateString('th-TH', { month: 'short' })}
              </span>
            </div>

            {/* ยอดขายรวมทั้งสิ้น และ แถบแจกแจง หน้าร้าน + Shopee */}
            <div className="space-y-1.5 sm:space-y-2">
              <div className="bg-slate-900/80 p-2.5 sm:p-3 rounded-xl border border-indigo-500/30">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-indigo-400 shadow-xs shadow-indigo-400/50" />
                    <span className="text-[11px] sm:text-xs font-bold text-indigo-300">
                      ยอดขายรวมทั้งสิ้น (MTD)
                    </span>
                  </div>
                  <div className="text-right flex items-baseline gap-1">
                    <span className="text-base sm:text-lg font-black text-white tracking-tight">
                      ฿{mtdPosTotal.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      ({mtdPosOrdersCount} บิล)
                    </span>
                  </div>
                </div>

                {/* แยกแจกแจง หน้าร้าน (POS) + Shopee ให้ชัดเจนว่ารวมกันเป็น ฿81,431 */}
                <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-slate-800/60 p-1.5 rounded-lg border border-cyan-500/20">
                    <span className="text-slate-400 block text-[10px]">หน้าร้าน (เงินสด/โอน)</span>
                    <span className="font-bold text-cyan-300 text-xs sm:text-sm">฿{mtdInStorePosTotal.toLocaleString()}</span>
                    <span className="text-[9px] text-slate-400 block mt-0.5">{mtdInStorePosOrdersCount} บิล</span>
                  </div>
                  <div 
                    onClick={() => {
                      if (mtdShopeeTotal > 0 && shopeeDateIso) {
                        setPreviewModalDate(shopeeDateIso);
                      }
                    }}
                    className={`bg-slate-800/60 p-1.5 rounded-lg border border-orange-500/20 ${mtdShopeeTotal > 0 && shopeeDateIso ? "cursor-pointer hover:bg-orange-950/40" : ""}`}
                    title={mtdShopeeTotal > 0 && shopeeDateIso ? "คลิกเพื่อดูรายการบิล Shopee" : ""}
                  >
                    <span className="text-slate-400 block text-[10px]">Shopee (ออนไลน์)</span>
                    <span className="font-bold text-orange-400 text-xs sm:text-sm">฿{mtdShopeeTotal.toLocaleString()}</span>
                    <span className="text-[9px] text-slate-400 block mt-0.5">{mtdShopeeOrdersCount} บิล</span>
                  </div>
                </div>
              </div>

              {/* ยอดส่งยอด (EOD) - คลิกเพื่อดูรายงานยอดส่ง */}
              <div 
                onClick={() => setShowEodReportModal(true)}
                className="flex items-center justify-between bg-slate-900/70 px-2.5 py-1.5 sm:py-2 rounded-xl border border-purple-500/30 cursor-pointer hover:bg-purple-950/50 hover:border-purple-400/70 transition-all group"
                title="คลิกเพื่อดูรายงานสรุปยอดส่งประจำเดือนนี้"
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-purple-400 shadow-xs shadow-purple-400/50 group-hover:scale-125 transition-transform" />
                  <span className="text-[11px] sm:text-xs font-bold text-purple-300 group-hover:text-purple-200 flex items-center gap-1">
                    ยอดส่งยอดสะสม
                    <span className="text-[9px] font-normal text-purple-400/80 underline group-hover:text-purple-300">(แตะดูรายงาน)</span>
                  </span>
                </div>
                <div className="text-right flex items-baseline gap-1">
                  <span className="text-base sm:text-lg font-black text-purple-200 tracking-tight group-hover:text-white">
                    ฿{mtdEodTotal.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    ({mtdEodDaysCount} วัน)
                  </span>
                  <ChevronRight size={13} className="text-purple-400 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            </div>
          </div>

          {/* ส่วนท้าย: เปรียบเทียบส่วนต่าง และเฉลี่ยต่อวัน */}
          <div className="mt-2.5 pt-2 border-t border-slate-700/60 flex items-center justify-between text-[11px] text-slate-400 flex-wrap gap-1">
            <span className="flex items-center gap-1">
              {Math.abs(inStoreDiff) === 0 ? (
                <span className="text-emerald-400 font-bold">✓ หน้าร้านตรงกับส่งยอด</span>
              ) : Math.abs(inStoreDiff) < 100 ? (
                <span className="text-emerald-400 font-bold">✓ ยอดตรงกัน (ต่าง ฿{Math.abs(inStoreDiff).toLocaleString()})</span>
              ) : (
                <span className={`font-semibold ${inStoreDiff > 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                  ต่างกัน: ฿{Math.abs(inStoreDiff).toLocaleString()}
                </span>
              )}
            </span>
            <span className="text-slate-300 font-medium">
              เฉลี่ย: <strong className="text-white">฿{Math.round((mtdPosTotal || mtdEodTotal) / (mtdDaysCount || 1)).toLocaleString()}</strong>/วัน
            </span>
          </div>
        </div>

        {/* KPI 4: รายงานกำไรขาดทุนขั้นต้น (Gross Profit MTD) */}
        <div 
          onClick={() => setShowGrossProfitModal(true)}
          className="bg-slate-800/50 hover:bg-slate-800/80 p-3.5 sm:p-5 rounded-2xl border border-indigo-500/20 hover:border-emerald-500/50 backdrop-blur-md transition-all cursor-pointer group flex flex-col justify-between"
          title="คลิกเพื่อดูรายงานกำไรขาดทุนขั้นต้นประจำเดือน"
        >
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <TrendingUp size={14} className={grossProfit >= 0 ? "text-emerald-400" : "text-rose-400"} />
                กำไรขาดทุนขั้นต้น
              </span>
              <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold border flex items-center gap-1 ${
                grossProfit >= 0 
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
              }`}>
                <span>{grossProfit >= 0 ? 'กำไร' : 'ขาดทุน'}</span>
                <ChevronRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
              </span>
            </div>

            <div className={`text-2xl sm:text-3xl font-black tracking-tight ${
              grossProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}>
              {grossProfit >= 0 ? '+' : ''}฿{grossProfit.toLocaleString()}
            </div>

            {/* Mini Sales vs Expenses comparison */}
            <div className="mt-2 space-y-1 text-[11px] sm:text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400">ยอดขายรวม:</span>
                <span className="font-bold text-white">฿{totalSalesRevenue.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400">ค่าใช้จ่ายร้าน:</span>
                <span className="font-bold text-rose-300">-฿{mtdExpensesTotal.toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-slate-700/60 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              อัตรากำไร: <strong className={grossProfit >= 0 ? "text-emerald-400" : "text-rose-400"}>{grossMarginPercent}%</strong>
            </span>
            <span className="text-[10px] text-emerald-300/90 underline font-medium flex items-center gap-0.5">
              แตะดูรายงาน <ChevronRight size={10} />
            </span>
          </div>
        </div>

        {/* KPI 5: วันที่ขายดีที่สุดในรอบช่วงเวลา */}
        <div className="bg-slate-800/50 hover:bg-slate-800/70 p-4 sm:p-5 rounded-2xl border border-indigo-500/20 backdrop-blur-md transition-all">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-slate-400 flex items-center gap-1">
              <Award size={13} className="text-amber-400" />
              ยอดสูงสุดในรอบ {dayRange} วัน
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
              Peak
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-300 tracking-tight">
            ฿{peakDay.total.toLocaleString()}
          </div>
          <div className="mt-2 text-[11px] sm:text-xs text-slate-400 truncate">
            {peakDay.date || 'ไม่มีข้อมูล'}
          </div>
        </div>
      </div>

      {/* 📈 Interactive High-Tech SVG Chart 📈 */}
      <div className="relative z-10 bg-slate-950/70 rounded-2xl border border-indigo-800/30 p-4 sm:p-6 backdrop-blur-md">
        {/* Chart Header Info / Tooltip Active Display */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-4 pb-3 border-b border-indigo-900/40">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-400" />
            <span className="text-xs font-bold text-slate-400">
              รายละเอียดวันที่เลือก:
            </span>
            {activeDay && (
              <span className="text-xs sm:text-sm font-black text-white px-2 py-0.5 rounded-lg bg-indigo-900/70 border border-indigo-700/50">
                {activeDay.fullLabel} {activeDay.isToday && '🔥 (วันนี้)'}
              </span>
            )}
          </div>

          {activeDay && (
            <div className="flex items-center gap-2 sm:gap-3 text-xs font-bold flex-wrap">
              <span className="text-emerald-400">
                ยอดขาย: ฿{activeDay.total.toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => setViewOrdersModalDate(activeDay.dateStr)}
                className="text-cyan-300 hover:text-white bg-cyan-950/60 hover:bg-cyan-900/80 px-2.5 py-0.5 rounded-lg border border-cyan-500/30 hover:border-cyan-400 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-xs"
                title="คลิกเพื่อดูรายการบิลทั้งหมดของวันนี้"
              >
                <Receipt size={12} className="text-cyan-400" />
                <span>POS: ฿{(activeDay.posTotal ?? activeDay.total).toLocaleString()} ({activeDay.orderCount} บิล) ↗</span>
              </button>
              {activeDay.shopeeTotal > 0 && (
                <span className="text-orange-300 bg-orange-950/50 px-2 py-0.5 rounded-lg border border-orange-500/30 text-[11px]">
                  Shopee: ฿{activeDay.shopeeTotal.toLocaleString()} ({activeDay.shopeeOrderCount} บิล)
                </span>
              )}
              {activeDay.isSubmitted ? (
                <span className="text-purple-300 bg-purple-950/50 px-2 py-0.5 rounded-lg border border-purple-500/30 text-[11px]">
                  ส่งยอด: ฿{(activeDay.eodTotal || 0).toLocaleString()} ✓
                </span>
              ) : (
                <span className="text-amber-300/80 text-[11px] font-normal">
                  (ยังไม่ได้ส่งยอด)
                </span>
              )}
              <span className="text-cyan-400">
                โอน: ฿{activeDay.transfer.toLocaleString()}
              </span>
              <span className="text-emerald-300">
                สด: ฿{activeDay.cash.toLocaleString()}
              </span>
              <button
                onClick={() => setPreviewModalDate(activeDay.dateStr)}
                className="flex items-center gap-1.5 px-3 py-1 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-white font-bold rounded-xl text-xs shadow-md shadow-emerald-950/40 active:scale-95 transition-all cursor-pointer border border-emerald-400/40 ml-1"
                title="คลิกดูหน้าพรีวิวสรุปยอด (A4) ประจำวันนี้"
              >
                <FileText size={13} />
                <span>พรีวิวยอด A4</span>
              </button>
            </div>
          )}
        </div>

        {/* SVG Viewport */}
        <div className="w-full relative overflow-hidden">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-44 sm:h-56 overflow-visible"
            preserveAspectRatio="none"
          >
            <defs>
              {/* Normal Bar Gradient */}
              <linearGradient id="barGradNormal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#818cf8" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.4" />
              </linearGradient>

              {/* Peak Bar Gradient */}
              <linearGradient id="barGradPeak" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="1" />
                <stop offset="100%" stopColor="#d97706" stopOpacity="0.5" />
              </linearGradient>

              {/* Today Bar Gradient */}
              <linearGradient id="barGradToday" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="1" />
                <stop offset="100%" stopColor="#059669" stopOpacity="0.6" />
              </linearGradient>

              {/* Hover Glow Filter */}
              <filter id="barGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>

            {/* Background Grid Lines */}
            {[0.25, 0.5, 0.75, 1.0].map((ratio, idx) => {
              const yPos = chartPaddingTop + usableHeight * (1 - ratio);
              const gridVal = Math.round(maxChartVal * ratio);
              return (
                <g key={idx}>
                  <line
                    x1={chartPaddingLeft}
                    y1={yPos}
                    x2={svgWidth - chartPaddingRight}
                    y2={yPos}
                    stroke="#312e81"
                    strokeWidth="1"
                    strokeDasharray="4 6"
                    opacity="0.45"
                  />
                  <text
                    x={svgWidth - chartPaddingRight - 4}
                    y={yPos - 4}
                    fill="#6366f1"
                    fontSize="9"
                    fontWeight="bold"
                    textAnchor="end"
                    opacity="0.75"
                  >
                    ฿{gridVal >= 1000 ? `${Math.round(gridVal / 1000)}k` : gridVal}
                  </text>
                </g>
              );
            })}

            {/* Average Reference Line */}
            {avgPerDayInPeriod > 0 && (
              (() => {
                const avgRatio = Math.min(1, avgPerDayInPeriod / maxChartVal);
                const avgY = chartPaddingTop + usableHeight * (1 - avgRatio);
                return (
                  <g>
                    <line
                      x1={chartPaddingLeft}
                      y1={avgY}
                      x2={svgWidth - chartPaddingRight}
                      y2={avgY}
                      stroke="#fbbf24"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      opacity="0.75"
                    />
                    <text
                      x={chartPaddingLeft + 6}
                      y={avgY - 4}
                      fill="#fbbf24"
                      fontSize="9"
                      fontWeight="bold"
                      opacity="0.9"
                    >
                      --- ค่าเฉลี่ย ฿{avgPerDayInPeriod.toLocaleString()}/วัน
                    </text>
                  </g>
                );
              })()
            )}

            {/* Bars & Labels */}
            {chartData.map((d, idx) => {
              const xCenter = chartPaddingLeft + (idx + 0.5) * barSpacing;
              const xPos = xCenter - barWidth / 2;
              const barRatio = maxChartVal > 0 ? Math.min(1, d.total / maxChartVal) : 0;
              const computedHeight = usableHeight * barRatio;
              const barHeight = Math.max(d.total > 0 ? 6 : 2, computedHeight);
              const yPos = chartPaddingTop + (usableHeight - barHeight);

              const isPeak = d.total === peakDay.total && d.total > 0;
              const isToday = d.isToday;
              const isHovered = hoveredDay?.dateStr === d.dateStr;

              let fillGrad = 'url(#barGradNormal)';
              if (isToday) fillGrad = 'url(#barGradToday)';
              else if (isPeak) fillGrad = 'url(#barGradPeak)';

              return (
                <g 
                  key={d.dateStr} 
                  className="cursor-pointer group"
                  onMouseEnter={() => setHoveredDay(d)}
                  onMouseLeave={() => setHoveredDay(null)}
                  onClick={() => {
                    setHoveredDay(d);
                    if (d.orderCount > 0) {
                      setViewOrdersModalDate(d.dateStr);
                    } else {
                      setPreviewModalDate(d.dateStr);
                    }
                  }}
                >
                  {/* Invisible wide hitbox for easy mouse/touch targeting */}
                  <rect
                    x={xCenter - barSpacing / 2}
                    y={chartPaddingTop}
                    width={barSpacing}
                    height={usableHeight + chartPaddingBottom}
                    fill="transparent"
                  />

                  {/* Highlight column background on hover */}
                  {isHovered && (
                    <rect
                      x={xCenter - barSpacing / 2 + 2}
                      y={chartPaddingTop}
                      width={barSpacing - 4}
                      height={usableHeight}
                      fill="#6366f1"
                      fillOpacity="0.1"
                      rx="6"
                    />
                  )}

                  {/* The Main Bar */}
                  <rect
                    x={xPos}
                    y={yPos}
                    width={barWidth}
                    height={barHeight}
                    rx={Math.min(6, barWidth / 2)}
                    fill={fillGrad}
                    stroke={isToday ? '#6ee7b7' : isPeak ? '#fde68a' : isHovered ? '#ffffff' : 'none'}
                    strokeWidth={isToday ? 2 : isHovered ? 1.5 : 0}
                    filter={isToday || isHovered ? 'url(#barGlow)' : undefined}
                    className="transition-all duration-200"
                  />

                  {/* Star or crown for peak day */}
                  {isPeak && d.total > 0 && (
                    <circle
                      cx={xCenter}
                      cy={yPos - 6}
                      r="3"
                      fill="#f59e0b"
                      className="animate-pulse"
                    />
                  )}

                  {/* Pulsing indicator on top of Today's bar */}
                  {isToday && (
                    <g>
                      <circle
                        cx={xCenter}
                        cy={yPos - 6}
                        r="3.5"
                        fill="#34d399"
                        className="animate-ping"
                      />
                      <circle
                        cx={xCenter}
                        cy={yPos - 6}
                        r="3"
                        fill="#34d399"
                      />
                    </g>
                  )}

                  {/* X-axis Label: Date Number & Day Name */}
                  <text
                    x={xCenter}
                    y={svgHeight - chartPaddingBottom + 16}
                    textAnchor="middle"
                    fontSize={barCount > 20 ? '8' : '10'}
                    fontWeight={isToday ? '900' : '600'}
                    fill={isToday ? '#34d399' : isHovered ? '#ffffff' : '#94a3b8'}
                  >
                    {d.dayNum}
                  </text>
                  
                  {barCount <= 14 && (
                    <text
                      x={xCenter}
                      y={svgHeight - chartPaddingBottom + 27}
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight={isToday ? 'bold' : 'normal'}
                      fill={isToday ? '#6ee7b7' : '#64748b'}
                    >
                      {d.dayName}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Bottom Legend */}
        <div className="flex items-center justify-between text-xs text-slate-400 mt-4 pt-3 border-t border-indigo-900/40 flex-wrap gap-2">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-indigo-500" />
              <span>ยอดขายปกติ</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-400" />
              <span className="text-emerald-300 font-bold">วันนี้ (Live)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-400" />
              <span className="text-amber-300 font-bold">ยอดสูงสุด</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400" />
              <span>เส้นเฉลี่ย</span>
            </span>
          </div>

          <div className="text-[11px] text-teal-300 font-semibold flex items-center gap-1">
            <span>แตะหรือคลิกที่แท่งกราฟเพื่อดูพรีวิวใบสรุปยอด (A4)</span>
          </div>
        </div>
      </div>

      {/* 🧾 รายการบิลคำสั่งซื้อประจำวัน (Daily Orders & Bills Modal) 🧾 */}
      <DailyOrdersModal
        isOpen={Boolean(viewOrdersModalDate)}
        onClose={() => setViewOrdersModalDate(null)}
        dateIso={viewOrdersModalDate || ''}
        orders={orders}
        branch={selectedBranch === 'ทั้งหมด' ? (globalBranch || 'เฉวง') : selectedBranch}
        onOpenA4Preview={(d) => setPreviewModalDate(d)}
        onViewSlip={(url) => setPreviewReceiptImage(url)}
      />

      {/* 📄 Daily Sales A4 Preview Modal 📄 */}
      <DailySalesPreviewModal
        isOpen={Boolean(previewModalDate)}
        onClose={() => setPreviewModalDate(null)}
        dateIso={previewModalDate || ''}
        orders={orders}
        histories={histories}
        dailySales={dailySales}
        branch={selectedBranch === 'ทั้งหมด' ? (globalBranch || 'เฉวง') : selectedBranch}
      />

      {/* 📋 Official Monthly EOD Print Modal (A4) 📋 */}
      <MonthlyEodPrintModal
        isOpen={showMonthlyEodPrint}
        onClose={() => setShowMonthlyEodPrint(false)}
        month={currentMonthDate.getMonth()}
        year={currentMonthDate.getFullYear()}
        eods={dailySales}
        filterBranch={selectedBranch}
        branchOptions={['ทั้งหมด', ...branches.map(b => b.name || b.id)]}
        orders={orders}
        histories={histories}
        expenses={expenses}
      />

      {/* 📊 รายงานยอดส่งประจำเดือน (Monthly EOD Submissions Report Modal) 📊 */}
      {showEodReportModal && (
        <div className="fixed inset-0 z-[200] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200" onClick={() => setShowEodReportModal(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-white" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="p-4 sm:p-6 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 gap-3">
              <div className="flex items-center gap-3">
                <span className="p-2.5 rounded-2xl bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  <Store size={22} />
                </span>
                <div>
                  <h3 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                    รายงานสรุปยอดส่งประจำเดือน (EOD)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    เดือน {currentMonthNameThai} {currentYearThai} • สาขา: <span className="text-purple-300 font-bold">{selectedBranch}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMonthlyEodPrint(true)}
                  className="px-3.5 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-purple-900/40 active:scale-95 transition-all cursor-pointer"
                  title="พิมพ์เอกสารสรุปยอดส่งประจำเดือนแบบทางการ (A4)"
                >
                  <Printer size={15} />
                  <span className="hidden sm:inline">พิมพ์รายงานทางการ (A4)</span>
                  <span className="sm:hidden">พิมพ์ A4</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEodReportModal(false)}
                  className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 custom-scrollbar">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-slate-800/70 p-3.5 rounded-2xl border border-purple-500/20">
                  <span className="text-[11px] font-bold text-purple-300 block mb-1">ยอดส่งยอดสะสม</span>
                  <span className="text-xl sm:text-2xl font-black text-white">฿{mtdEodTotal.toLocaleString()}</span>
                  <span className="text-[10px] text-slate-400 block mt-1">ส่งแล้ว {mtdEodDaysCount} วัน</span>
                </div>
                <div className="bg-slate-800/70 p-3.5 rounded-2xl border border-emerald-500/20">
                  <span className="text-[11px] font-bold text-emerald-300 block mb-1">ยอดนำฝากจริง (Deposit)</span>
                  <span className="text-xl sm:text-2xl font-black text-emerald-300">฿{mtdDepositTotal.toLocaleString()}</span>
                  <span className="text-[10px] text-slate-400 block mt-1">
                    ส่งสดเต็ม + โอน/ออนไลน์{mtdEodBreakdown.latestFloatCash > 0 ? ` • เงินทอนคงเดิม ฿${mtdEodBreakdown.latestFloatCash.toLocaleString()}` : ' • เงินทอนคงเดิม'}
                  </span>
                </div>
                <div className="bg-slate-800/70 p-3.5 rounded-2xl border border-cyan-500/20">
                  <span className="text-[11px] font-bold text-cyan-300 block mb-1">ยอดบิลขาย POS หน้าร้าน</span>
                  <span className="text-xl sm:text-2xl font-black text-cyan-300">฿{mtdInStorePosTotal.toLocaleString()}</span>
                  <span className="text-[10px] text-slate-400 block mt-1">{mtdInStorePosOrdersCount} บิล (หัก Shopee ฿{mtdShopeeTotal.toLocaleString()} แล้ว)</span>
                </div>
                <div className="bg-slate-800/70 p-3.5 rounded-2xl border border-slate-700">
                  <span className="text-[11px] font-bold text-slate-400 block mb-1">ส่วนต่าง (POS vs ส่งยอด)</span>
                  <span className={`text-xl sm:text-2xl font-black ${Math.abs(inStoreDiff) === 0 ? 'text-emerald-400' : inStoreDiff > 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                    ฿{Math.abs(inStoreDiff).toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-1">
                    {Math.abs(inStoreDiff) === 0 ? '✓ ยอดตรงกันสมบูรณ์' : inStoreDiff > 0 ? 'POS มากกว่าส่งยอด' : 'ส่งยอดมากกว่า POS'}
                  </span>
                </div>
              </div>

              {/* แยกยอดขายคอร์ส vs สินค้า/ครีม (รวมกันไม่เกินยอดขายของแต่ละวัน) */}
              <div className="bg-slate-800/50 rounded-2xl border border-slate-700/80 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200">
                    💆‍♀️🧴 ยอดขายแยกตามหมวด (คอร์ส vs สินค้า/ครีม)
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-200 border border-rose-500/30">
                    รวม ฿{(mtdCourseTotal + mtdProductTotal).toLocaleString()} (ไม่เกินยอดขายสะสม ฿{mtdEodTotal.toLocaleString()})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-rose-500/25 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold text-rose-300 block">💆‍♀️ ยอดขายคอร์ส / บริการ</span>
                      <span className="text-lg sm:text-xl font-black text-rose-200 block mt-0.5">
                        ฿{mtdCourseTotal.toLocaleString()}
                      </span>
                    </div>
                    <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-200 border border-rose-500/30">
                      {(mtdCourseTotal + mtdProductTotal) > 0 ? Math.round((mtdCourseTotal / (mtdCourseTotal + mtdProductTotal)) * 100) : 0}%
                    </span>
                  </div>
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-sky-500/25 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold text-sky-300 block">🧴 ยอดขายสินค้า / ครีม</span>
                      <span className="text-lg sm:text-xl font-black text-sky-200 block mt-0.5">
                        ฿{mtdProductTotal.toLocaleString()}
                      </span>
                    </div>
                    <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-200 border border-sky-500/30">
                      {(mtdCourseTotal + mtdProductTotal) > 0 ? Math.round((mtdProductTotal / (mtdCourseTotal + mtdProductTotal)) * 100) : 0}%
                    </span>
                  </div>
                </div>

                {/* 🏆 ประมาณการค่าคอมมิชชันประจำเดือน (คอร์สแบบขั้นบันไดสะสม + สินค้า 2%) */}
                {(() => {
                  const tierCfg = appSettings?.tieredCourseCommission || DEFAULT_TIERED_COURSE_COMMISSION;
                  const tiered = calculateTieredCommission(mtdCourseTotal, tierCfg);
                  const productComm = Math.ceil(mtdProductTotal * 0.02);
                  const totalComm = tiered.totalCommission + productComm;
                  const activeSteps = (tiered.breakdown || []).filter((b) => b.taxableAmount > 0);
                  return (
                    <div className="mt-1 rounded-xl bg-gradient-to-r from-amber-950/45 via-slate-900/90 to-emerald-950/40 border border-amber-400/30 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-amber-200 flex items-center gap-1.5">
                          <Award size={14} className="text-amber-300" />
                          ประมาณการค่าคอมประจำเดือน (คอร์สขั้นบันไดสะสม + สินค้า 2%)
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                            ขั้นปัจจุบัน: ขั้นที่ {tiered.currentTierIndex + 1} ({tiered.currentTier?.rate || 3}%)
                            {tiered.nextTier ? ` • อีก ฿${tiered.amountToNextTier.toLocaleString()} ถึงขั้น ${tiered.nextTier.rate}%` : ' (ขั้นสูงสุด!)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowTieredCommModal(true)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[10px] font-black flex items-center gap-1 shadow-sm transition-all cursor-pointer active:scale-95"
                          >
                            📊 ดูรายละเอียดขั้นบันได <ChevronRight size={11} />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="bg-slate-950/65 rounded-xl p-2.5 border border-rose-500/25">
                          <span className="text-[10px] font-bold text-rose-300 block">💆‍♀️ ค่าคอมคอร์ส (ขั้นบันได)</span>
                          <span className="text-base sm:text-lg font-black text-rose-200 block mt-0.5">
                            ฿{tiered.totalCommission.toLocaleString()}
                          </span>
                          <div className="text-[9.5px] text-slate-400 mt-0.5 space-y-0.5">
                            {activeSteps.length > 0 ? activeSteps.map((st) => (
                              <div key={st.index}>
                                ช่วง {st.min.toLocaleString()}–{st.max ? st.max.toLocaleString() : 'ขึ้นไป'} ({st.rate}%): ฿{st.commission.toLocaleString()}
                              </div>
                            )) : <div>ยังไม่มีมูลค่าคอร์ส</div>}
                          </div>
                        </div>

                        <div className="bg-slate-950/65 rounded-xl p-2.5 border border-sky-500/25">
                          <span className="text-[10px] font-bold text-sky-300 block">🧴 ค่าคอมสินค้า / ครีม (2%)</span>
                          <span className="text-base sm:text-lg font-black text-sky-200 block mt-0.5">
                            ฿{productComm.toLocaleString()}
                          </span>
                          <span className="text-[9.5px] text-slate-400 block mt-0.5">
                            จากยอดสินค้า ฿{mtdProductTotal.toLocaleString()} × 2%
                          </span>
                        </div>

                        <div className="bg-emerald-950/50 rounded-xl p-2.5 border border-emerald-400/40">
                          <span className="text-[10px] font-bold text-emerald-300 block">🏆 รวมค่าคอมทั้งสาขา</span>
                          <span className="text-lg sm:text-xl font-black text-emerald-300 block mt-0.5">
                            ฿{totalComm.toLocaleString()}
                          </span>
                          <span className="text-[9.5px] text-emerald-200/80 block mt-0.5">
                            แบ่ง 2 คน ≈ ฿{Math.ceil(totalComm / 2).toLocaleString()}/คน *(ไม่รวมค่ามือ DF)*
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* แยกยอดที่ส่งตามประเภทการชำระเงิน (มาตรฐานใหม่: เงินทอนคงเหลือเท่าเดิมทุกวัน) */}
              <div className="bg-slate-800/50 rounded-2xl border border-slate-700/80 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200">
                    💳 ยอดส่งแยกตามประเภทการชำระเงิน
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    มาตรฐานใหม่: ส่งเงินสดเต็มจำนวน • เงินทอนคงเหลือเท่าเดิมทุกวัน
                    {mtdEodBreakdown.latestFloatCash > 0 ? ` (฿${mtdEodBreakdown.latestFloatCash.toLocaleString()})` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-emerald-500/25">
                    <span className="text-[10px] font-bold text-emerald-300 block">💵 เงินสดที่ส่งจริง</span>
                    <span className="text-base sm:text-lg font-black text-white block mt-0.5">
                      ฿{mtdEodBreakdown.cashRemitted.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      ขายสด ฿{mtdEodBreakdown.cashSales.toLocaleString()}
                      {mtdEodBreakdown.cashDiff !== 0 ? ` (${mtdEodBreakdown.cashDiff > 0 ? '+' : ''}฿${mtdEodBreakdown.cashDiff.toLocaleString()})` : ''}
                    </span>
                  </div>
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-cyan-500/25">
                    <span className="text-[10px] font-bold text-cyan-300 block">🏦 โอนเงินเข้าบัญชี</span>
                    <span className="text-base sm:text-lg font-black text-cyan-200 block mt-0.5">
                      ฿{mtdEodBreakdown.transfer.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">เข้าบัญชีร้านโดยตรง</span>
                  </div>
                  <div className="bg-slate-900/70 p-3 rounded-xl border border-violet-500/25">
                    <span className="text-[10px] font-bold text-violet-300 block">🌐 ออนไลน์ / บัตร</span>
                    <span className="text-base sm:text-lg font-black text-violet-200 block mt-0.5">
                      ฿{(mtdEodBreakdown.online + mtdEodBreakdown.credit).toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      ออนไลน์ ฿{mtdEodBreakdown.online.toLocaleString()} • บัตร ฿{mtdEodBreakdown.credit.toLocaleString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPendingCodModal(true)}
                    className="text-left bg-slate-900/70 hover:bg-amber-950/40 p-3 rounded-xl border border-amber-500/25 hover:border-amber-400/70 transition-all cursor-pointer group active:scale-[0.99]"
                    title="คลิกเพื่อดูรายการบิลค้างชำระ / COD ทั้งหมดในเดือนนี้"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-amber-300">📦 ค้างชำระ / COD</span>
                      <span className="text-[9px] font-bold text-amber-400/90 group-hover:text-amber-200 flex items-center gap-0.5">
                        ดูรายการ <ChevronRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                    <span className="text-base sm:text-lg font-black text-amber-200 group-hover:text-white block mt-0.5">
                      ฿{mtdEodBreakdown.cod.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      ไม่รวมในยอดนำฝาก ({monthlyPendingCodItems.length} รายการ)
                    </span>
                  </button>
                </div>

                {/* 🔄 แถบกระทบยอดเงินทอน (ช่วงรอยต่อระบบเดิมปัดเศษ → ระบบใหม่คงเงินทอนเท่าเดิม) */}
                {(mtdEodBreakdown.legacyFloatDaysCount > 0 ||
                  Math.abs(mtdEodBreakdown.cashRetainedInFloat) >= 1 ||
                  Math.abs(mtdEodBreakdown.floatChange) >= 1) && (
                  <div className="mt-2 rounded-xl bg-indigo-950/60 border border-indigo-400/30 p-3 space-y-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-indigo-200">
                        🔄 กระทบยอดเงินทอนช่วงรอยต่อ (ระบบเดิมปัดเศษ {mtdEodBreakdown.legacyFloatDaysCount} วัน → ระบบใหม่คงเงินทอนเดิม)
                      </span>
                      {mtdEodBreakdown.firstFloatCash > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900/80 text-indigo-200 border border-indigo-500/30">
                          เงินทอนต้นเดือน ฿{mtdEodBreakdown.firstFloatCash.toLocaleString()} → ล่าสุด ฿{(mtdEodBreakdown.latestEndingFloat || mtdEodBreakdown.latestFloatCash).toLocaleString()}
                          {mtdEodBreakdown.floatChange !== 0
                            ? ` (${mtdEodBreakdown.floatChange > 0 ? '+' : ''}฿${mtdEodBreakdown.floatChange.toLocaleString()})`
                            : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
                      <span>
                        ยอดนำฝากจริง <strong className="text-emerald-300">฿{mtdDepositTotal.toLocaleString()}</strong>
                      </span>
                      <span>
                        {mtdEodBreakdown.cashRetainedInFloat >= 0 ? '+' : '−'} เศษเงินสดค้าง/ปรับในลิ้นชัก{' '}
                        <strong className="text-amber-300">
                          ฿{Math.abs(mtdEodBreakdown.cashRetainedInFloat).toLocaleString()}
                        </strong>
                      </span>
                      <span>
                        = ยอดส่งยอดรวม{' '}
                        <strong className="text-white">
                          ฿{(mtdDepositTotal + mtdEodBreakdown.cashRetainedInFloat).toLocaleString()}
                        </strong>
                      </span>
                    </div>
                    {Math.abs(mtdEodBreakdown.cashRetainedInFloat) >= 1 && (
                      <p className="text-[10px] text-indigo-200/85 leading-relaxed">
                        💡 {mtdEodBreakdown.cashRetainedInFloat > 0
                          ? `มีเศษเงินขายสดจากช่วงปัดเศษเดิมค้างอยู่ในลิ้นชักเงินทอน ฿${mtdEodBreakdown.cashRetainedInFloat.toLocaleString()} แนะนำหยิบส่วนเกินออกส่งยอดเพื่อให้ลิ้นชักกลับมาเท่าฐานมาตรฐาน จากนั้นเงินทอนจะนิ่งเท่าเดิมทุกวัน 100% ค่ะ`
                          : `มีการนำเงินทอนไปรวมส่งยอดเกินไว้ ฿${Math.abs(mtdEodBreakdown.cashRetainedInFloat).toLocaleString()} แนะนำเติมเงินทอนคืนให้เท่าฐานมาตรฐาน จากนั้นเงินทอนจะนิ่งเท่าเดิมทุกวัน 100% ค่ะ`}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Submissions Table */}
              <div className="bg-slate-800/40 rounded-2xl border border-slate-800 overflow-hidden">
                <div className="p-3.5 bg-slate-800/80 border-b border-slate-700 flex items-center justify-between">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-200 flex items-center gap-2">
                    <Calendar size={15} className="text-purple-400" />
                    ประวัติการส่งยอดรายวัน ({monthlyEods.length} รายการ)
                  </h4>
                  <span className="text-[11px] text-slate-400 font-medium">แตะ "ดูใบ A4" เพื่อดูเอกสารรายวัน</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-900/90 text-slate-400 border-b border-slate-700/80">
                        <th className="py-3 px-3.5 font-bold">วันที่</th>
                        <th className="py-3 px-3 font-bold text-right">ยอดส่งรวม</th>
                        <th className="py-3 px-3 font-bold text-right text-rose-300">คอร์ส</th>
                        <th className="py-3 px-3 font-bold text-right text-sky-300">สินค้า/ครีม</th>
                        <th className="py-3 px-3 font-bold text-right">โอนเงิน</th>
                        <th className="py-3 px-3 font-bold text-right">เงินสดส่งจริง</th>
                        <th className="py-3 px-3 font-bold text-right">ออนไลน์/บัตร</th>
                        <th className="py-3 px-3 font-bold text-right">เงินทอนยกไป</th>
                        <th className="py-3 px-3 font-bold text-right">นำฝากรวม</th>
                        <th className="py-3 px-3 font-bold">ผู้ส่งยอด</th>
                        <th className="py-3 px-3 font-bold text-center">สถานะ</th>
                        <th className="py-3 px-3.5 font-bold text-center">เอกสาร A4</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {monthlyEods.length === 0 ? (
                        <tr>
                          <td colSpan="12" className="py-8 text-center text-slate-500 font-bold">
                            ไม่มีรายการส่งยอดในเดือนนี้
                          </td>
                        </tr>
                      ) : (
                        monthlyEods.map((eod, idx) => {
                          const dateIso = extractIsoDate(eod.date) || extractIsoDate(eod.createdAt);
                          const cashSales = parseNumber(eod.cashSales || eod.totalCash || 0);
                          const transferSales = parseNumber(eod.transferSales || eod.totalTransfer || 0);
                          const onlineSales = parseNumber(eod.onlineSales || 0);
                          const creditSales = parseNumber(eod.creditSales || 0);
                          const includedCod = getEodIncludedCodSales(eod, ordersByIdMap);
                          const manualTransfer = parseNumber(eod.manualTransfer || 0);
                          const diff = parseNumber(eod.difference || 0);
                          const floatCash = parseNumber(eod.floatCash || 0);
                          const hasNextFloat = eod.nextDayFloat !== undefined && eod.nextDayFloat !== null && eod.nextDayFloat !== '';
                          const nextDayFloat = hasNextFloat ? parseNumber(eod.nextDayFloat) : floatCash;
                          const sumPaidChannels = cashSales + transferSales + onlineSales + creditSales;
                          const tSales = computeEodBaseSales(eod, sumPaidChannels, includedCod);
                          const baseSales = tSales > 0 ? tSales : (sumPaidChannels + manualTransfer);
                          const dayTotal = Math.max(0, baseSales + diff);
                          const eodIso = extractIsoDate(eod.date || eod.createdAt);
                          const isLegacyCutoffDay = eodIso && eodIso <= '2026-12-07';
                          const expectedFullCashRemit = Math.max(0, cashSales + diff);
                          const hasStoredRemit = eod.remitAmount !== undefined && eod.remitAmount !== null && eod.remitAmount !== '';
                          const storedDeposit = parseNumber(eod.totalDeposit || eod.expectedDeposit || 0);
                          const nonCashPaid = transferSales + onlineSales + creditSales;
                          const dayDeposit = isLegacyCutoffDay
                            ? (storedDeposit > 0
                                ? storedDeposit
                                : hasStoredRemit
                                  ? (Math.max(0, parseNumber(eod.remitAmount)) + nonCashPaid + includedCod)
                                  : (expectedFullCashRemit + nonCashPaid + includedCod))
                            : (expectedFullCashRemit + nonCashPaid + includedCod);
                          const cashRemitted = isLegacyCutoffDay
                            ? (storedDeposit > 0
                                ? Math.max(0, storedDeposit - nonCashPaid)
                                : hasStoredRemit
                                  ? Math.max(0, parseNumber(eod.remitAmount))
                                  : expectedFullCashRemit)
                            : expectedFullCashRemit;
                          const isLegacyFloatDay = isLegacyCutoffDay;
                          const daySplit = dailyCourseProductMap[dateIso] || { course: 0, product: 0 };

                          return (
                            <tr key={idx} className="hover:bg-slate-800/60 transition-colors">
                              <td className="py-3 px-3.5 font-bold text-slate-200 whitespace-nowrap">
                                {eod.date || dateIso}
                              </td>
                              <td className="py-3 px-3 text-right font-black text-purple-300">
                                ฿{dayTotal.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-rose-300 font-medium">
                                ฿{daySplit.course.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-sky-300 font-medium">
                                ฿{daySplit.product.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-cyan-300 font-medium">
                                ฿{transferSales.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-emerald-300 font-medium">
                                ฿{cashRemitted.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-violet-300 font-medium">
                                ฿{(onlineSales + creditSales).toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-right text-indigo-300 font-medium whitespace-nowrap">
                                <span>฿{(nextDayFloat || floatCash).toLocaleString()}</span>
                                {isLegacyFloatDay && floatCash > 0 && (
                                  <span className="block text-[9px] text-amber-300/90">
                                    แบบเดิม (ต้น ฿{floatCash.toLocaleString()})
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right text-emerald-400 font-bold">
                                ฿{dayDeposit.toLocaleString()}
                              </td>
                              <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                                {eod.submittedByName || eod.staffName || eod.employeeName || eod.updatedBy || 'ไม่ระบุ'}
                              </td>
                              <td className="py-3 px-3 text-center whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  eod.status === 'อนุมัติแล้ว' || eod.status === 'เรียบร้อย'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                }`}>
                                  {eod.status || 'ส่งยอดแล้ว'}
                                </span>
                              </td>
                              <td className="py-3 px-3.5 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewModalDate(dateIso);
                                  }}
                                  className="px-2.5 py-1 bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 hover:text-white rounded-lg border border-teal-500/30 font-bold text-[10px] transition-all cursor-pointer inline-flex items-center gap-1 active:scale-95"
                                >
                                  <FileText size={11} /> ดูใบ A4
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                รวมส่งยอดทั้งหมด <strong className="text-white">฿{mtdEodTotal.toLocaleString()}</strong> ({mtdEodDaysCount} วัน)
              </span>
              <button
                type="button"
                onClick={() => setShowEodReportModal(false)}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📦 รายการค้างชำระ / COD ประจำเดือน (Pending / COD Details Modal) 📦 */}
      {showPendingCodModal && (() => {
        const creamCodItems = monthlyPendingCodItems.filter(it => !it.isCourseInstallment);
        const coursePendingItems = monthlyPendingCodItems.filter(it => it.isCourseInstallment);
        const creamCodSum = creamCodItems.reduce((s, it) => s + parseNumber(it.amount), 0);
        const coursePendingSum = coursePendingItems.reduce((s, it) => s + parseNumber(it.amount), 0);
        const allPendingSum = creamCodSum + coursePendingSum;

        const renderPendingCard = (item) => {
          const statusStr = String(item.liveStatus || '').trim();
          const isPaidStatus = statusStr === 'ชำระเงินแล้ว' || statusStr === 'สำเร็จ' || statusStr === 'สำเร็จ (ชำระแล้ว)' || statusStr === 'อนุมัติแล้ว' || statusStr === 'จัดส่งแล้ว';
          return (
            <div
              key={item.key}
              className={`rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors border ${
                item.isCourseInstallment
                  ? 'bg-slate-800/40 hover:bg-slate-800/70 border-slate-700/60'
                  : 'bg-amber-950/25 hover:bg-amber-950/40 border-amber-500/30'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-black text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-lg">
                    {item.dateLabel}{item.time && item.time !== '-' ? ` • ${item.time}` : ''}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-white truncate">
                    {item.customer}
                  </span>
                  {item.orderNo && (
                    <span className="text-[10px] font-mono text-slate-400">#{item.orderNo}</span>
                  )}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed break-words">
                  {item.items}
                </p>
                <div className="flex items-center gap-2 flex-wrap text-[10px]">
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold border ${
                      item.isCourseInstallment
                        ? 'bg-slate-900/80 text-slate-400 border-slate-700'
                        : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                    }`}
                  >
                    {item.isCourseInstallment ? 'ค้างคอร์สแบ่งจ่าย (ไม่รวมยอดขาย)' : 'ค้างค่าครีม/COD (รวมยอดขาย)'}
                  </span>
                  {statusStr && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold border ${
                        isPaidStatus
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      สถานะล่าสุด: {statusStr}
                    </span>
                  )}
                  {item.trackingNo && (
                    <span className="text-cyan-300 font-mono">พัสดุ: {item.trackingNo}</span>
                  )}
                </div>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-700/60">
                <span className={`text-base sm:text-lg font-black ${item.isCourseInstallment ? 'text-slate-300' : 'text-amber-300'}`}>
                  ฿{item.amount.toLocaleString()}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingCodModal(false);
                      setViewOrdersModalDate(item.dateIso);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 text-[10px] font-bold cursor-pointer"
                  >
                    ดูบิลวันนั้น
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPendingCodModal(false);
                      setPreviewModalDate(item.dateIso);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 text-teal-200 border border-teal-500/30 text-[10px] font-bold cursor-pointer"
                  >
                    ดูใบ A4
                  </button>
                </div>
              </div>
            </div>
          );
        };

        return (
        <div
          className="fixed inset-0 z-[220] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
          onClick={() => setShowPendingCodModal(false)}
        >
          <div
            className="bg-slate-900 border border-amber-500/30 rounded-3xl max-w-3xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-white"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900/95">
              <div>
                <h3 className="text-base sm:text-lg font-black text-amber-200 flex items-center gap-2">
                  📦 รายการค้างชำระ / COD ประจำเดือน
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  เดือน {currentMonthNameThai} {currentYearThai} • สาขา: <span className="text-amber-300 font-bold">{selectedBranch}</span> • ค้างค่าครีม/COD <strong className="text-amber-300">฿{creamCodSum.toLocaleString()}</strong> ({creamCodItems.length} บิล) • ค้างคอร์สแบ่งจ่าย <strong className="text-slate-200">฿{coursePendingSum.toLocaleString()}</strong> ({coursePendingItems.length} บิล)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPendingCodModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
              {monthlyPendingCodItems.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm font-bold">
                  ไม่มีรายการค้างชำระ / COD ในเดือนนี้ 🎉
                </div>
              ) : (
                <>
                  {creamCodItems.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-black text-amber-300 px-1">
                        <span>🧴 ค้างค่าครีม / สินค้า / COD (รวมในยอดขายแล้ว • {creamCodItems.length} บิล)</span>
                        <span>฿{creamCodSum.toLocaleString()}</span>
                      </div>
                      {creamCodItems.map(renderPendingCard)}
                    </div>
                  )}
                  {coursePendingItems.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-black text-slate-400 px-1 pt-1">
                        <span>💆‍♀️ ค้างคอร์สรักษาแบ่งจ่าย (ไม่รวมยอดขาย • {coursePendingItems.length} บิล)</span>
                        <span>฿{coursePendingSum.toLocaleString()}</span>
                      </div>
                      {coursePendingItems.map(renderPendingCard)}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-900/95 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                <span>ค้างค่าครีม/COD (รวมยอดขาย): <strong className="text-amber-300">฿{creamCodSum.toLocaleString()}</strong></span>
                <span>ค้างคอร์สแบ่งจ่าย: <strong className="text-slate-200">฿{coursePendingSum.toLocaleString()}</strong></span>
                <span>ค้างรวมทั้งหมด: <strong className="text-white">฿{allPendingSum.toLocaleString()}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => setShowPendingCodModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* 🏆 Modal สรุปผลคำนวณค่าคอมมิชชันคอร์สแบบขั้นบันได (เข้าใจง่ายสำหรับพนักงาน) */}
      {showTieredCommModal && (() => {
        const tierCfg = appSettings?.tieredCourseCommission || DEFAULT_TIERED_COURSE_COMMISSION;
        const tiered = calculateTieredCommission(mtdCourseTotal, tierCfg);
        const retroTiered = calculateTieredCommission(mtdCourseTotal, { ...tierCfg, mode: 'retroactive' });
        const exactProgressive = (tiered.breakdown || []).reduce((s, b) => s + (b.taxableAmount * (b.rate / 100)), 0);
        const exactRetro = mtdCourseTotal * ((tiered.currentTier?.rate || 0) / 100);
        const savedVsRetro = Math.max(0, exactRetro - exactProgressive);
        const savedPct = exactRetro > 0 ? ((savedVsRetro / exactRetro) * 100).toFixed(1) : '0.0';
        const productComm = Math.ceil(mtdProductTotal * 0.02);
        const maxTierGoal = (tiered.tiers || []).reduce((mx, t) => Math.max(mx, t.max || t.min || 0), 100000);
        const barPct = maxTierGoal > 0 ? Math.min(100, Number(((mtdCourseTotal / maxTierGoal) * 100).toFixed(1))) : 0;

        return (
          <div
            className="fixed inset-0 z-[230] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
            onClick={() => setShowTieredCommModal(false)}
          >
            <div
              className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-slate-800 border border-indigo-100"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-3 bg-gradient-to-b from-indigo-50/70 to-white">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center border border-indigo-200 shrink-0">
                      <Award size={20} />
                    </div>
                    <h3 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                      สรุปผลคำนวณค่าคอมมิชชันคอร์สแบบขั้นบันได
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium">
                    คำนวณจากยอดขายคอร์สสะสม: <strong className="text-slate-800">{mtdCourseTotal.toLocaleString()} บาท</strong> (เดือน {currentMonthNameThai} {currentYearThai} • สาขา {selectedBranch})
                  </p>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold">
                    <CheckCircle size={13} className="text-indigo-600" />
                    เปิดใช้งานขั้นบันได ({tiered.mode === 'retroactive' ? 'Retroactive — เหมารวมทุกบาท' : 'Progressive — ขั้นบันไดสะสม'})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTieredCommModal(false)}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
                {/* 3 KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-2xl p-4 bg-slate-50 border border-slate-200/80">
                    <span className="text-xs font-bold text-slate-500 block">ยอดขายคอร์สสะสม</span>
                    <span className="text-2xl font-black text-slate-900 block mt-1">
                      {mtdCourseTotal.toLocaleString()} บาท
                    </span>
                    <span className="text-[11px] text-slate-400 block mt-1">
                      จากยอดขายจริง (หักครีมในเซตแล้ว)
                    </span>
                  </div>

                  <div className="rounded-2xl p-4 bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-md shadow-indigo-200">
                    <span className="text-xs font-bold text-indigo-100 block">รวมค่าคอมมิชชันที่ได้</span>
                    <span className="text-2xl font-black block mt-1">
                      {exactProgressive.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท
                    </span>
                    <span className="text-[11px] text-indigo-100/90 block mt-1">
                      ปัดเศษประมาณ {tiered.totalCommission.toLocaleString()} บาท
                    </span>
                  </div>

                  <div className="rounded-2xl p-4 bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md shadow-violet-200">
                    <span className="text-xs font-bold text-violet-100 block">อัตราเฉลี่ยรวม</span>
                    <span className="text-2xl font-black block mt-1">
                      {tiered.effectiveRate.toFixed(2)}%
                    </span>
                    <span className="text-[11px] text-violet-100/90 block mt-1">
                      ของยอดขายคอร์สทั้งหมด
                    </span>
                  </div>
                </div>

                {/* Mode Banner */}
                <div className="rounded-2xl p-3.5 bg-indigo-50/80 border border-indigo-200/80">
                  <p className="text-xs sm:text-sm font-black text-indigo-700">
                    {tiered.mode === 'retroactive' ? 'แบบเหมารวมทุกบาท (Retroactive)' : 'ขั้นบันไดสะสม (Progressive — แนะนำ)'}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {tiered.mode === 'retroactive'
                      ? 'เมื่อยอดสะสมถึงขั้นไหน คิดเรต % ของขั้นนั้นเหมารวมกับยอดขายคอร์สทั้งหมด'
                      : 'คิด % สูงขึ้นเฉพาะยอดส่วนที่เกินแต่ละขั้น คุมต้นทุนร้านปลอดภัยที่สุด และยุติธรรมกับทุกช่วงยอด'}
                  </p>
                </div>

                {/* Target Progress Bar */}
                <div className="rounded-2xl p-4 bg-slate-50 border border-slate-200/80 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-black text-slate-800">
                      แถบความคืบหน้าเป้าหมายพนักงาน (ความคืบหน้าปัจจุบัน: ขั้นที่ {tiered.currentTierIndex + 1})
                    </span>
                    <span className="font-bold text-indigo-600">
                      {barPct}% <span className="text-slate-500 font-medium">({mtdCourseTotal.toLocaleString()} บ. / {maxTierGoal.toLocaleString()} บ.)</span>
                    </span>
                  </div>
                  <div className="relative h-3.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 transition-all duration-500"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-bold">
                    {(tiered.tiers || []).map((t, i) => (
                      <span key={i} className={i === tiered.currentTierIndex ? 'text-indigo-700 font-black' : ''}>
                        {t.min >= 1000 ? `${Math.round(t.min / 1000)}k` : t.min} (ขั้น {i + 1}: {t.rate}%)
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-slate-600 font-medium">
                    {tiered.nextTier
                      ? <>ขาดอีก <strong className="text-indigo-700">{tiered.amountToNextTier.toLocaleString()} บาท</strong> เพื่อเข้าสู่ขั้นที่ {tiered.currentTierIndex + 2} (เรต {tiered.nextTier.rate}%)</>
                      : <span className="text-emerald-700 font-bold">🎉 ทะลุเกณฑ์ขั้นสูงสุดแล้ว (เรต {tiered.currentTier?.rate}%)!</span>}
                  </p>
                </div>

                {/* Detailed Tier Table */}
                <div className="rounded-2xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <th className="py-3 px-3.5 text-left font-bold">ขั้นที่</th>
                        <th className="py-3 px-3 text-left font-bold">ช่วงยอดขาย (฿)</th>
                        <th className="py-3 px-3 text-center font-bold">เรต (%)</th>
                        <th className="py-3 px-3 text-right font-bold">ยอดคำนวณในขั้น (฿)</th>
                        <th className="py-3 px-3.5 text-right font-bold">ค่าคอมมิชชัน (฿)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(tiered.breakdown || []).map((row) => {
                        const exactRowComm = row.taxableAmount * (row.rate / 100);
                        const isNotReached = row.taxableAmount <= 0;
                        return (
                          <tr key={row.index} className={row.isActive ? 'bg-indigo-50/50' : ''}>
                            <td className="py-3 px-3.5 font-bold text-slate-800 whitespace-nowrap">
                              ขั้นที่ {row.index + 1}
                              {row.isActive && (
                                <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 font-black">ปัจจุบัน</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                              {row.max !== null ? `${row.min.toLocaleString()} – ${row.max.toLocaleString()}` : `${row.min.toLocaleString()} ขึ้นไป`}
                            </td>
                            <td className="py-3 px-3 text-center font-bold text-indigo-700">
                              {row.rate.toFixed(1)}%
                            </td>
                            <td className="py-3 px-3 text-right text-slate-700 whitespace-nowrap">
                              {isNotReached ? (
                                <span className="text-slate-400">0 ยังไม่ถึงเกณฑ์</span>
                              ) : row.isActive ? (
                                <span><strong>{row.taxableAmount.toLocaleString()}</strong> <span className="text-slate-400 text-xs">จาก {mtdCourseTotal.toLocaleString()}</span></span>
                              ) : (
                                <span className="font-semibold">{row.taxableAmount.toLocaleString()}</span>
                              )}
                            </td>
                            <td className={`py-3 px-3.5 text-right font-bold whitespace-nowrap ${isNotReached ? 'text-slate-400' : 'text-slate-900'}`}>
                              {exactRowComm.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-slate-50 font-black text-slate-900 border-t-2 border-slate-200">
                        <td className="py-3 px-3.5">รวมทั้งหมด</td>
                        <td className="py-3 px-3 text-slate-700">ยอดขายคอร์ส: {mtdCourseTotal.toLocaleString()} บ.</td>
                        <td className="py-3 px-3 text-center">–</td>
                        <td className="py-3 px-3 text-right">{mtdCourseTotal.toLocaleString()} บ.</td>
                        <td className="py-3 px-3.5 text-right text-indigo-700">
                          {exactProgressive.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Comparison & Notes Box */}
                <div className="rounded-2xl p-4 bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs text-slate-600">
                  <p className="font-black text-slate-800 flex items-center gap-1.5 mb-1">
                    💡 ข้อมูลเปรียบเทียบ &amp; ข้อสังเกต:
                  </p>
                  <p>• คำนวณแบบขั้นบันไดสะสม (Progressive): คิดเฉพาะยอดส่วนเกินแต่ละช่วง ได้ค่าคอมคอร์สรวม <strong className="text-slate-900">{exactProgressive.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท</strong> (ปัดเศษ {tiered.totalCommission.toLocaleString()} บาท)</p>
                  <p>• เปรียบเทียบแบบเหมารวมทุกบาท (Retroactive @ {(tiered.currentTier?.rate || 0).toFixed(1)}%): <strong className="text-slate-900">{exactRetro.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท</strong></p>
                  {savedVsRetro > 0 && (
                    <p>• แบบสะสมช่วยคุมต้นทุนร้าน ประหยัดกว่าแบบเหมา <strong className="text-emerald-700">-{savedVsRetro.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท (-{savedPct}%)</strong></p>
                  )}
                  <p>• ส่วนสินค้า (ครีม): ยอดสะสม <strong className="text-sky-700">{mtdProductTotal.toLocaleString()} บาท</strong> × 2% = <strong className="text-sky-700">{productComm.toLocaleString()} บาท</strong> (รวมค่าคอมทั้งสาขา = <strong className="text-emerald-700">{(tiered.totalCommission + productComm).toLocaleString()} บาท</strong> • แบ่ง 2 คน ≈ {Math.ceil((tiered.totalCommission + productComm) / 2).toLocaleString()} บ./คน ไม่รวมค่ามือ DF)</p>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  ระบบคำนวณค่าคอมมิชชัน • ประมวลผลจากยอดขายจริงเดือน {currentMonthNameThai} {currentYearThai}
                </span>
                <button
                  type="button"
                  onClick={() => setShowTieredCommModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 💎 รายงานกำไร-ขาดทุนขั้นต้น (Gross Profit & Loss Report Modal) 💎 */}
      {showGrossProfitModal && (
        <div className="fixed inset-0 z-[200] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200" onClick={() => setShowGrossProfitModal(false)}>
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-white" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="p-4 sm:p-6 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 gap-3">
              <div className="flex items-center gap-3">
                <span className={`p-2.5 rounded-2xl border ${grossProfit >= 0 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border-rose-500/30'}`}>
                  <TrendingUp size={22} />
                </span>
                <div>
                  <h3 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                    รายงานกำไร-ขาดทุนขั้นต้น (Gross Profit & Loss)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    คำนวณจากยอดขายทั้งหมด หักค่าใช้จ่ายในร้านทั้งหมด • เดือน {currentMonthNameThai} {currentYearThai} ({selectedBranch})
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-900/40 active:scale-95 transition-all cursor-pointer"
                  title="พิมพ์รายงานสรุปกำไรขาดทุน"
                >
                  <Printer size={15} />
                  <span className="hidden sm:inline">พิมพ์รายงาน</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrossProfitModal(false)}
                  className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar">
              {/* 3 Main Hero KPI Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                {/* 1. Total Revenue */}
                <div className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 p-4 sm:p-5 rounded-2xl border border-cyan-500/30 shadow-md">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                      <Store size={15} /> ยอดขายรวมทั้งสิ้น
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 font-bold border border-cyan-500/30">
                      รายรับ
                    </span>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    ฿{totalSalesRevenue.toLocaleString()}
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-700/60 space-y-1 text-[11px] text-slate-300 font-medium">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">POS หน้าร้าน (หัก Shopee แล้ว):</span>
                      <span className="font-bold text-white">฿{mtdInStorePosTotal.toLocaleString()} ({mtdInStorePosOrdersCount} บิล)</span>
                    </div>
                    {mtdShopeeTotal > 0 && (
                      <div className="flex justify-between items-center text-orange-400">
                        <span className="text-orange-400/80">ยอดขาย Shopee:</span>
                        <span className="font-bold">฿{mtdShopeeTotal.toLocaleString()} ({mtdShopeeOrdersCount} บิล)</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. Total Store Expenses */}
                <div className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 p-4 sm:p-5 rounded-2xl border border-rose-500/30 shadow-md">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                      <ShoppingBag size={15} /> ค่าใช้จ่ายในร้านทั้งหมด
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 font-bold border border-rose-500/30">
                      รายจ่าย
                    </span>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-rose-300 tracking-tight">
                    -฿{mtdExpensesTotal.toLocaleString()}
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-700/60 space-y-1 text-[11px] text-slate-300 font-medium">
                    <div className="flex justify-between">
                      <span className="text-slate-400">รายการที่จ่ายแล้ว:</span>
                      <span>{monthlyExpenses.length} รายการ</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">หักเข้าต้นทุนร้าน:</span>
                      <span className="text-rose-400 font-bold">100% เรียลไทม์</span>
                    </div>
                  </div>
                </div>

                {/* 3. Gross Profit / Loss */}
                <div className={`bg-gradient-to-br p-4 sm:p-5 rounded-2xl border shadow-md ${
                  grossProfit >= 0 
                    ? 'from-emerald-950/60 to-slate-900 border-emerald-500/40 text-emerald-200' 
                    : 'from-rose-950/60 to-slate-900 border-rose-500/40 text-rose-200'
                }`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <TrendingUp size={15} /> กำไร/ขาดทุนขั้นต้นสุทธิ
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                      grossProfit >= 0 
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' 
                        : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    }`}>
                      {grossProfit >= 0 ? 'กำไรสุทธิ' : 'ขาดทุนสุทธิ'}
                    </span>
                  </div>
                  <div className={`text-2xl sm:text-3xl font-black tracking-tight ${
                    grossProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                  }`}>
                    {grossProfit >= 0 ? '+' : ''}฿{grossProfit.toLocaleString()}
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-700/60 space-y-1 text-[11px] font-medium">
                    <div className="flex justify-between">
                      <span className="opacity-75">อัตรากำไร (Gross Margin):</span>
                      <span className="font-extrabold text-white">{grossMarginPercent}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="opacity-75">สถานะผลประกอบการ:</span>
                      <span className="font-bold">{grossProfit >= 0 ? '✓ ดำเนินการมีกำไร' : '⚠️ ค่าใช้จ่ายเกินรายรับ'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Navigation Tabs inside modal */}
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                <button
                  type="button"
                  onClick={() => setGpReportTab('summary')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    gpReportTab === 'summary'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <PieChart size={14} /> สรุปสัดส่วนค่าใช้จ่าย ({expensesByCategory.length} หมวด)
                </button>
                <button
                  type="button"
                  onClick={() => setGpReportTab('daily')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    gpReportTab === 'daily'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <Calendar size={14} /> เปรียบเทียบรายวัน ({dailyPnLList.length} วัน)
                </button>
                <button
                  type="button"
                  onClick={() => setGpReportTab('expenses')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    gpReportTab === 'expenses'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <ShoppingBag size={14} /> รายการค่าใช้จ่ายทั้งหมด ({monthlyExpenses.length} รายการ)
                </button>
              </div>

              {/* Tab 1: หมวดหมู่ค่าใช้จ่าย */}
              {gpReportTab === 'summary' && (
                <div className="space-y-4">
                  <div className="bg-slate-800/40 p-4 sm:p-5 rounded-2xl border border-slate-800">
                    <h4 className="text-xs sm:text-sm font-bold text-slate-200 mb-4 flex items-center gap-2">
                      <PieChart size={15} className="text-emerald-400" />
                      สัดส่วนค่าใช้จ่ายในร้านแยกตามหมวดหมู่ (ยอดรวม: ฿{mtdExpensesTotal.toLocaleString()})
                    </h4>

                    {expensesByCategory.length === 0 ? (
                      <div className="py-8 text-center text-slate-500 font-bold text-xs">
                        ยังไม่มีรายการค่าใช้จ่ายในเดือนนี้
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {expensesByCategory.map((cat, idx) => (
                          <div key={idx} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-200 flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                {cat.category}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="font-black text-white">฿{cat.amount.toLocaleString()}</span>
                                <span className="text-[10px] text-slate-400 font-bold px-1.5 py-0.5 rounded-md bg-slate-800">
                                  {cat.percent}%
                                </span>
                              </div>
                            </div>
                            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500"
                                style={{ width: `${cat.percent}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/60 text-xs text-slate-300 leading-relaxed">
                    💡 <strong>หมายเหตุสูตรคำนวณ:</strong> กำไรขาดทุนขั้นต้น = ยอดขายรวมทั้งสิ้น (POS + Shopee) หักลบด้วยค่าใช้จ่ายทั้งหมดในร้านที่ชำระแล้ว โดยรายการค้างจ่ายที่ยังไม่กด "จ่ายแล้ว" จะยังไม่ถูกนำมาหักจนกว่าจะจ่ายจริง
                  </div>
                </div>
              )}

              {/* Tab 2: เปรียบเทียบผลประกอบการรายวัน */}
              {gpReportTab === 'daily' && (
                <div className="bg-slate-800/40 rounded-2xl border border-slate-800 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-900/90 text-slate-400 border-b border-slate-700/80">
                          <th className="py-3 px-3.5 font-bold">วันที่</th>
                          <th className="py-3 px-3 font-bold text-right">ยอดขายประจำวัน</th>
                          <th className="py-3 px-3 font-bold text-right">ค่าใช้จ่ายร้าน</th>
                          <th className="py-3 px-3.5 font-bold text-right">กำไร/ขาดทุนประจำวัน</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {dailyPnLList.length === 0 ? (
                          <tr>
                            <td colSpan="4" className="py-8 text-center text-slate-500 font-bold">
                              ไม่มีข้อมูลรายวันในเดือนนี้
                            </td>
                          </tr>
                        ) : (
                          dailyPnLList.map((day, idx) => (
                            <tr key={idx} className="hover:bg-slate-800/60 transition-colors">
                              <td className="py-2.5 px-3.5 font-bold text-slate-200">
                                {day.fullLabel}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-cyan-300">
                                ฿{day.sales.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-medium text-rose-300">
                                {day.expense > 0 ? `-฿${day.expense.toLocaleString()}` : '฿0'}
                              </td>
                              <td className={`py-2.5 px-3.5 text-right font-black ${
                                day.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}>
                                {day.profit >= 0 ? '+' : ''}฿{day.profit.toLocaleString()}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tab 3: รายการค่าใช้จ่ายทั้งหมด */}
              {gpReportTab === 'expenses' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs text-slate-400 font-bold">กรองตามหมวดหมู่:</span>
                    <select
                      value={expenseCategoryFilter}
                      onChange={e => setExpenseCategoryFilter(e.target.value)}
                      className="bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-200 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="all">ทั้งหมด ({monthlyExpenses.length})</option>
                      {expensesByCategory.map((c, i) => (
                        <option key={i} value={c.category}>{c.category}</option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-slate-800/40 rounded-2xl border border-slate-800 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-900/90 text-slate-400 border-b border-slate-700/80">
                            <th className="py-3 px-3.5 font-bold">วันที่</th>
                            <th className="py-3 px-3 font-bold">รายการ / ชื่อสินค้า</th>
                            <th className="py-3 px-3 font-bold">หมวดหมู่</th>
                            <th className="py-3 px-3 font-bold">ผู้บันทึก / ร้านค้า</th>
                            <th className="py-3 px-3 font-bold text-right">จำนวนเงิน</th>
                            <th className="py-3 px-3 font-bold text-center">สถานะ</th>
                            <th className="py-3 px-3.5 font-bold text-center">ใบเสร็จ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {monthlyExpenses
                            .filter(e => expenseCategoryFilter === 'all' || e.category === expenseCategoryFilter)
                            .map((exp, idx) => (
                              <tr key={idx} className="hover:bg-slate-800/60 transition-colors">
                                <td className="py-2.5 px-3.5 text-slate-300 font-medium whitespace-nowrap">
                                  {exp.date || extractIsoDate(exp.createdAt)}
                                </td>
                                <td className="py-2.5 px-3 font-bold text-white">
                                  {exp.title || exp.itemName || exp.note || 'ไม่ระบุชื่อ'}
                                </td>
                                <td className="py-2.5 px-3 text-slate-300">
                                  <span className="px-2 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300">
                                    {exp.category}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-slate-400">
                                  {exp.employeeName || exp.vendor || exp.branch || '-'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-black text-rose-300">
                                  ฿{parseNumber(exp.amount).toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    จ่ายแล้ว
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 text-center">
                                  {exp.receiptUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewReceiptImage(exp.receiptUrl)}
                                      className="px-2 py-1 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 rounded-lg border border-indigo-500/30 font-bold text-[10px] transition-all cursor-pointer inline-flex items-center gap-1 active:scale-95"
                                    >
                                      <ImageIcon size={11} /> ดูสลิป
                                    </button>
                                  ) : (
                                    <span className="text-slate-600">-</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                กำไรขั้นต้นสุทธิ: <strong className={grossProfit >= 0 ? "text-emerald-400" : "text-rose-400"}>
                  {grossProfit >= 0 ? '+' : ''}฿{grossProfit.toLocaleString()}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setShowGrossProfitModal(false)}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🖼️ Receipt Slip Zoom Modal 🖼️ */}
      {previewReceiptImage && (
        <div className="fixed inset-0 z-[250] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => setPreviewReceiptImage(null)}>
          <div className="relative max-w-2xl max-h-[90vh] bg-slate-900 rounded-3xl overflow-hidden shadow-2xl p-2 border border-slate-700" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setPreviewReceiptImage(null)}
              className="absolute top-4 right-4 z-10 w-9 h-9 bg-slate-900/80 hover:bg-slate-950 text-white rounded-full flex items-center justify-center transition-colors border border-slate-700 cursor-pointer"
            >
              <X size={18} />
            </button>
            <img src={previewReceiptImage} alt="Receipt preview" className="max-w-full max-h-[85vh] object-contain rounded-2xl mx-auto" />
          </div>
        </div>
      )}
    </div>
  );
}

