import React, { useState, useEffect, useMemo } from 'react';
import {
  Scale,
  FileText,
  Receipt,
  Calculator,
  Calendar,
  Download,
  Plus,
  Printer,
  Trash2,
  Save,
  Settings,
  Building2,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
  Percent,
  ChevronDown,
  ChevronUp,
  Info,
} from 'lucide-react';
import { onSnapshot, addDoc, deleteDoc, setDoc, doc } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { getCol, getDocRef } from '../config/firebase';
import { parseNumber, parseThaiDate, getLocalYYYYMMDD } from '../utils/parse';
import { getFuzzyKey } from '../utils/fuzzy';

const DEFAULT_TAX_PROFILE = {
  entityType: 'individual', // 'individual' | 'corporate'
  isVatRegistered: false,
  vatMode: 'inclusive', // 'inclusive' | 'exclusive'
  vatRate: 7,
  expenseMethod: 'auto', // 'auto' | 'flat60' | 'actual'
  extraDeductions: 0, // ลดหย่อนเพิ่มเติม (คู่สมรส/บุตร/ประกัน/กองทุน)
  businessName: 'ศูนย์ความงามไอริสเกาะสมุย',
  taxId: '',
  branchName: 'สำนักงานใหญ่ (สาขาเฉวง)',
  address: '1/51 หมู่6 ถ.ทวีราษฎร์ภักดี ต.บ่อผุด อ.เกาะสมุย จ.สุราษฎร์ธานี 84320',
  phone: '081-509-3284',
  invoicePrefix: 'INV',
  receiptPrefix: 'REC',
};

const WHT_PRESETS = [
  { label: 'ค่าเช่าสถานที่ / อสังหาริมทรัพย์ (5%)', rate: 5, category: 'ค่าเช่า' },
  { label: 'ค่าบริการ / จ้างทำของ / ช่าง / เอเจนซี่ (3%)', rate: 3, category: 'ค่าบริการ' },
  { label: 'ค่าโฆษณา / สื่อออนไลน์ (2%)', rate: 2, category: 'ค่าโฆษณา' },
  { label: 'ค่าขนส่ง (1%)', rate: 1, category: 'ค่าขนส่ง' },
  { label: 'ค่าวิชาชีพอิสระ / แพทย์ / ที่ปรึกษา (3%)', rate: 3, category: 'วิชาชีพอิสระ' },
];

// คำนวณภาษีเงินได้แบบแสดงรายละเอียดทีละขั้นบันได
function calculateTaxBreakdown(netProfit, entityType, extraDeductions = 0) {
  const profit = Math.max(0, Number(netProfit || 0));
  if (entityType === 'corporate') {
    const brackets = [
      { range: '0 – 300,000 บาท (ยกเว้น SME)', size: 300000, rate: 0 },
      { range: '300,001 – 3,000,000 บาท', size: 2700000, rate: 0.15 },
      { range: 'ส่วนเกิน 3,000,000 บาทขึ้นไป', size: Infinity, rate: 0.2 },
    ];
    let remain = profit;
    let totalTax = 0;
    const steps = brackets.map((b) => {
      const amt = remain > 0 ? Math.min(remain, b.size) : 0;
      const tax = Math.round(amt * b.rate);
      remain = Math.max(0, remain - amt);
      totalTax += tax;
      return {
        range: b.range,
        rateLabel: `${Math.round(b.rate * 100)}%`,
        amountInBracket: amt,
        taxInBracket: tax,
      };
    });
    return {
      deductionLabel: 'นิติบุคคล SME (ไม่มีหักลดหย่อนส่วนตัว)',
      deductionAmount: 0,
      taxableIncome: profit,
      totalTax,
      steps,
    };
  }

  // บุคคลธรรมดา (ลดหย่อนส่วนตัว 60,000 + ลดหย่อนเพิ่มเติมที่กรอกไว้)
  const extra = Math.max(0, Number(extraDeductions || 0));
  const deductionAmount = 60000 + extra;
  const taxableIncome = Math.max(0, profit - deductionAmount);
  const brackets = [
    { range: '0 – 150,000 บาท (ยกเว้น)', size: 150000, rate: 0 },
    { range: '150,001 – 300,000 บาท', size: 150000, rate: 0.05 },
    { range: '300,001 – 500,000 บาท', size: 200000, rate: 0.1 },
    { range: '500,001 – 750,000 บาท', size: 250000, rate: 0.15 },
    { range: '750,001 – 1,000,000 บาท', size: 250000, rate: 0.2 },
    { range: '1,000,001 – 2,000,000 บาท', size: 1000000, rate: 0.25 },
    { range: '2,000,001 – 5,000,000 บาท', size: 3000000, rate: 0.3 },
    { range: 'มากกว่า 5,000,000 บาท', size: Infinity, rate: 0.35 },
  ];
  let remain = taxableIncome;
  let totalTax = 0;
  const steps = brackets.map((b) => {
    const amt = remain > 0 ? Math.min(remain, b.size) : 0;
    const tax = Math.round(amt * b.rate);
    remain = Math.max(0, remain - amt);
    totalTax += tax;
    return {
      range: b.range,
      rateLabel: `${Math.round(b.rate * 100)}%`,
      amountInBracket: amt,
      taxInBracket: tax,
    };
  });
  return {
    deductionLabel:
      extra > 0
        ? `ลดหย่อนส่วนตัว ฿60,000 + ลดหย่อนเพิ่มเติม ฿${extra.toLocaleString()}`
        : 'ค่าลดหย่อนส่วนตัวบุคคลธรรมดา (พื้นฐาน)',
    deductionAmount,
    taxableIncome,
    totalTax,
    steps,
  };
}

// เปรียบเทียบวิธีคำนวณภาษีบุคคลธรรมดา: เหมา 60% vs ตามจริง + เกณฑ์ขั้นต่ำ 0.5% (มาตรา 48(2))
function calculateIndividualTaxComparison(totalRevenue, actualExpenses, extraDeductions = 0) {
  const rev = Math.max(0, Number(totalRevenue || 0));
  const actExp = Math.max(0, Number(actualExpenses || 0));
  const flatExp = Math.round(rev * 0.6 * 100) / 100;

  const flatNet = Math.max(0, rev - flatExp);
  const actualNet = Math.max(0, rev - actExp);

  const flatBracket = calculateTaxBreakdown(flatNet, 'individual', extraDeductions);
  const actualBracket = calculateTaxBreakdown(actualNet, 'individual', extraDeductions);

  // เกณฑ์ขั้นต่ำ 0.5% ของรายได้พึงประเมิน (ยกเว้นหากคำนวณได้ <= 5,000 บาท)
  const rawMinTax = Math.round(rev * 0.005);
  const effectiveMinTax = rawMinTax > 5000 ? rawMinTax : 0;

  const flatFinalTax = Math.max(flatBracket.totalTax, effectiveMinTax);
  const actualFinalTax = Math.max(actualBracket.totalTax, effectiveMinTax);

  const recommended = flatFinalTax <= actualFinalTax ? 'flat60' : 'actual';
  const savedBaht = Math.abs(flatFinalTax - actualFinalTax);

  return {
    flat60: {
      expense: flatExp,
      netBeforeDeduction: flatNet,
      bracket: flatBracket,
      finalTax: flatFinalTax,
      hitMinTax: effectiveMinTax > flatBracket.totalTax,
    },
    actual: {
      expense: actExp,
      netBeforeDeduction: actualNet,
      bracket: actualBracket,
      finalTax: actualFinalTax,
      hitMinTax: effectiveMinTax > actualBracket.totalTax,
    },
    rawMinTax,
    effectiveMinTax,
    recommended,
    savedBaht,
  };
}

function toIsoDateStr(val) {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = parseThaiDate(trimmed);
    if (parsed) return getLocalYYYYMMDD(parsed);
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return getLocalYYYYMMDD(d);
    return '';
  }
  if (val instanceof Date && !isNaN(val.getTime())) return getLocalYYYYMMDD(val);
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    if (!isNaN(d.getTime())) return getLocalYYYYMMDD(d);
  }
  if (typeof val?.seconds === 'number') {
    return getLocalYYYYMMDD(new Date(val.seconds * 1000));
  }
  return '';
}

function calcVatBreakdown(totalOrBase, isVatRegistered, vatMode = 'inclusive', vatRate = 7) {
  const amt = Math.max(0, Number(totalOrBase || 0));
  if (!isVatRegistered || vatRate <= 0) {
    return { beforeVat: amt, vatAmount: 0, grandTotal: amt };
  }
  if (vatMode === 'exclusive') {
    const vatAmount = Math.round(amt * (vatRate / 100) * 100) / 100;
    return { beforeVat: amt, vatAmount, grandTotal: Math.round((amt + vatAmount) * 100) / 100 };
  }
  const beforeVat = Math.round((amt / (1 + vatRate / 100)) * 100) / 100;
  const vatAmount = Math.round((amt - beforeVat) * 100) / 100;
  return { beforeVat, vatAmount, grandTotal: amt };
}

function fmtMoney(n) {
  return Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function AccountingTaxCenter({
  orders = [],
  histories = [],
  expenses = [],
  employees = [],
  products = [],
  customers = [],
  triggerToast,
}) {
  const todayStr = getLocalYYYYMMDD(new Date());
  const currentMonthStr = todayStr.slice(0, 7);

  const [subTab, setSubTab] = useState('pnl'); // pnl | invoices | vat | wht | settings
  const [periodMode, setPeriodMode] = useState('month'); // 'month' | 'year'
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [selectedYear, setSelectedYear] = useState(todayStr.slice(0, 4));
  const [showAuditTrail, setShowAuditTrail] = useState(false);
  const [auditTab, setAuditTab] = useState('orders'); // orders | histories | expenses
  const [selectedIndMethod, setSelectedIndMethod] = useState('auto'); // auto | flat60 | actual

  // Firestore synced states
  const [taxProfile, setTaxProfile] = useState(DEFAULT_TAX_PROFILE);
  const [taxInvoices, setTaxInvoices] = useState([]);
  const [inputVatRecords, setInputVatRecords] = useState([]);
  const [whtRecords, setWhtRecords] = useState([]);

  // Forms
  const [invoiceForm, setInvoiceForm] = useState({
    date: todayStr,
    docType: 'auto', // 'auto' | 'tax_invoice' | 'receipt'
    customerName: '',
    customerTaxId: '',
    customerBranch: 'สำนักงานใหญ่',
    customerAddress: '',
    itemDesc: '',
    amount: '',
    orderRef: '',
    note: '',
  });

  const [inputVatForm, setInputVatForm] = useState({
    date: todayStr,
    invoiceNo: '',
    vendorName: '',
    vendorTaxId: '',
    description: '',
    beforeVat: '',
    vatAmount: '',
  });

  const [whtForm, setWhtForm] = useState({
    date: todayStr,
    payeeName: '',
    payeeTaxId: '',
    payeeAddress: '',
    payeeType: 'individual', // 'individual' (ภ.ง.ด.3) | 'corporate' (ภ.ง.ด.53)
    presetIdx: 0,
    incomeDesc: 'ค่าเช่าสถานที่ / อสังหาริมทรัพย์',
    whtRate: 5,
    grossAmount: '',
  });

  useEffect(() => {
    const unsubProfile = onSnapshot(
      getDocRef('config', 'tax_profile'),
      (snap) => {
        if (snap.exists()) setTaxProfile((prev) => ({ ...prev, ...(snap.data() || {}) }));
      },
      () => {}
    );
    const unsubInv = onSnapshot(
      getCol('tax_invoices'),
      (snap) => {
        setTaxInvoices(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')))
        );
      },
      () => {}
    );
    const unsubInVat = onSnapshot(
      getCol('input_vat_records'),
      (snap) => {
        setInputVatRecords(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        );
      },
      () => {}
    );
    const unsubWht = onSnapshot(
      getCol('wht_records'),
      (snap) => {
        setWhtRecords(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
        );
      },
      () => {}
    );

    return () => {
      unsubProfile();
      unsubInv();
      unsubInVat();
      unsubWht();
    };
  }, []);

  const matchesPeriod = (isoDate) => {
    if (!isoDate) return false;
    return periodMode === 'year' ? isoDate.startsWith(selectedYear) : isoDate.startsWith(selectedMonth);
  };

  // 📊 Live P&L & Revenue Aggregation (with full audit trail)
  const pnlStats = useMemo(() => {
    let productRevenue = 0;
    let courseRevenue = 0;
    let orderRevenueTotal = 0;
    let historyRevenueTotal = 0;
    let estimatedCogs = 0;
    let annualTotalRevenue = 0;
    const periodPaidOrders = [];
    const periodHistories = [];
    const periodExpenses = [];

    (orders || []).forEach((o) => {
      const st = String(o.status || '').toLowerCase();
      if (st.includes('cancel') || st.includes('ยกเลิก')) return;
      const d = toIsoDateStr(o.createdAt || o.orderDate || o.date);
      const total = parseNumber(o.totalAmount || o.netTotal || o.total || 0);
      if (total <= 0) return;

      if (d && d.startsWith(selectedYear)) {
        annualTotalRevenue += total;
      }

      if (matchesPeriod(d)) {
        orderRevenueTotal += total;
        const items = Array.isArray(o.items) ? o.items : [];
        const hasCourse = items.some((it) => it.type === 'course' || it.isCourse || String(it.name || '').includes('คอร์ส'));
        if (hasCourse) courseRevenue += total;
        else productRevenue += total;

        items.forEach((it) => {
          const qty = Number(it.qty || it.quantity || 1);
          const itemCost = Number(it.cost || it.costPrice || 0);
          if (itemCost > 0) estimatedCogs += itemCost * qty;
        });

        periodPaidOrders.push({
          id: o.id,
          orderNo: o.orderNo || `#${String(o.id || '').slice(-6).toUpperCase()}`,
          date: d,
          customerName: o.customerName || o.shippingName || 'ลูกค้าทั่วไป',
          category: hasCourse ? 'คอร์ส' : 'สินค้า',
          total,
        });
      }
    });

    // ดึงรายได้หน้าร้าน (histories ที่ไม่ใช่การเบิก/จ่าย)
    (histories || []).forEach((h, idx) => {
      const d = toIsoDateStr(getFuzzyKey(h, ['วันที่', 'date', 'col_3', 'col_1']));
      const type = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '');
      if (type.includes('เบิก') || type.includes('จ่าย') || type.includes('ถอน') || type.includes('หัก')) return;
      const amt = parseNumber(getFuzzyKey(h, ['ยอดเงิน', 'ยอดสินค้า', 'ยอดจัดซื้อ', 'ยอด', 'col_19']) || 0);
      if (amt <= 0) return;
      if (d && d.startsWith(selectedYear)) annualTotalRevenue += amt;
      if (matchesPeriod(d)) {
        historyRevenueTotal += amt;
        const desc = String(getFuzzyKey(h, ['รายการ', 'สินค้า', 'ชื่อคอส', 'col_18']) || type || 'บริการหน้าร้าน');
        const customerName = String(getFuzzyKey(h, ['ชื่อลูกค้า', 'ชื่อ', 'customerName']) || '-');
        const isCourse = desc.includes('คอร์ส') || type.includes('คอร์ส');
        if (isCourse) courseRevenue += amt;
        else productRevenue += amt;
        periodHistories.push({
          id: h.id || `hist-${idx}`,
          date: d,
          customerName,
          desc,
          category: isCourse ? 'คอร์ส' : 'สินค้า/หน้าร้าน',
          total: amt,
        });
      }
    });

    // ค่าใช้จ่ายดำเนินงาน (expenses ไม่รวม Treasury)
    const opexByCat = {};
    const opexCountByCat = {};
    let totalOpex = 0;
    (expenses || []).forEach((e, idx) => {
      if (e.type === 'treasury') return;
      const d = toIsoDateStr(e.date || e.createdAt);
      if (!matchesPeriod(d)) return;
      const amt = parseNumber(e.amount || e.total || 0);
      if (amt <= 0) return;
      const cat = String(e.category || 'ค่าใช้จ่ายทั่วไป');
      opexByCat[cat] = (opexByCat[cat] || 0) + amt;
      opexCountByCat[cat] = (opexCountByCat[cat] || 0) + 1;
      totalOpex += amt;
      periodExpenses.push({
        id: e.id || `exp-${idx}`,
        date: d,
        category: cat,
        desc: String(e.note || e.description || e.title || cat),
        total: amt,
      });
    });

    const totalRevenue = productRevenue + courseRevenue;
    const grossProfit = totalRevenue - estimatedCogs;
    const netProfit = grossProfit - totalOpex;
    const extraDed = Number(taxProfile.extraDeductions || 0);
    const individualCompare = calculateIndividualTaxComparison(
      totalRevenue,
      estimatedCogs + totalOpex,
      extraDed
    );

    const activeMethod =
      selectedIndMethod === 'auto' ? individualCompare.recommended : selectedIndMethod;
    const taxBreakdown =
      taxProfile.entityType === 'corporate'
        ? calculateTaxBreakdown(netProfit, 'corporate', 0)
        : activeMethod === 'flat60'
        ? individualCompare.flat60.bracket
        : individualCompare.actual.bracket;
    const estTax =
      taxProfile.entityType === 'corporate'
        ? taxBreakdown.totalTax
        : activeMethod === 'flat60'
        ? individualCompare.flat60.finalTax
        : individualCompare.actual.finalTax;

    return {
      productRevenue,
      courseRevenue,
      orderRevenueTotal,
      historyRevenueTotal,
      totalRevenue,
      estimatedCogs,
      grossProfit,
      totalOpex,
      opexByCat,
      opexCountByCat,
      netProfit,
      estTax,
      taxBreakdown,
      individualCompare,
      activeIndMethod: activeMethod,
      annualTotalRevenue,
      periodPaidOrders,
      periodHistories,
      periodExpenses,
    };
  }, [orders, histories, expenses, selectedMonth, selectedYear, periodMode, taxProfile.entityType, taxProfile.extraDeductions, selectedIndMethod]);

  // 📈 VAT (ภ.พ.30) Summary for Selected Period
  const vatSummary = useMemo(() => {
    const periodInvoices = taxInvoices.filter((inv) => matchesPeriod(inv.date));
    const periodInputVats = inputVatRecords.filter((rec) => matchesPeriod(rec.date));

    // Output VAT จากใบกำกับภาษีที่ออก + ยอดขายรวม (กรณีจด VAT)
    const outputVatFromInvoices = periodInvoices.reduce((s, inv) => s + Number(inv.vatAmount || 0), 0);
    const estimatedOutputVatFromTotalSales = taxProfile.isVatRegistered
      ? calcVatBreakdown(pnlStats.totalRevenue, true, taxProfile.vatMode, taxProfile.vatRate).vatAmount
      : 0;
    const effectiveOutputVat = Math.max(outputVatFromInvoices, estimatedOutputVatFromTotalSales);
    const totalInputVat = periodInputVats.reduce((s, rec) => s + Number(rec.vatAmount || 0), 0);
    const netVatPayable = Math.round((effectiveOutputVat - totalInputVat) * 100) / 100;

    return {
      periodInvoices,
      periodInputVats,
      outputVatFromInvoices,
      estimatedOutputVatFromTotalSales,
      effectiveOutputVat,
      totalInputVat,
      netVatPayable,
    };
  }, [taxInvoices, inputVatRecords, pnlStats.totalRevenue, taxProfile, selectedMonth, selectedYear, periodMode]);

  // 📑 WHT (ภ.ง.ด.3 / 53) Summary for Selected Period
  const whtSummary = useMemo(() => {
    const periodWht = whtRecords.filter((w) => matchesPeriod(w.date));
    const pnd3Total = periodWht
      .filter((w) => w.payeeType === 'individual')
      .reduce((s, w) => s + Number(w.whtAmount || 0), 0);
    const pnd53Total = periodWht
      .filter((w) => w.payeeType === 'corporate')
      .reduce((s, w) => s + Number(w.whtAmount || 0), 0);
    return { periodWht, pnd3Total, pnd53Total, totalWht: pnd3Total + pnd53Total };
  }, [whtRecords, selectedMonth, selectedYear, periodMode]);

  // Save Tax Profile
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await setDoc(
        getDocRef('config', 'tax_profile'),
        { ...taxProfile, updatedAt: new Date().toISOString() },
        { merge: true }
      );
      triggerToast?.('บันทึกข้อมูลกิจการและตั้งค่าภาษีเรียบร้อย ✅', 'success');
    } catch (err) {
      triggerToast?.('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  // Issue Tax Invoice / Receipt
  const handleCreateInvoice = async (e) => {
    e.preventDefault();
    if (!invoiceForm.customerName.trim() || !invoiceForm.itemDesc.trim() || Number(invoiceForm.amount) <= 0) {
      triggerToast?.('กรุณากรอกชื่อลูกค้า รายการ และจำนวนเงินให้ครบถ้วน', 'error');
      return;
    }
    const isTaxInv =
      invoiceForm.docType === 'tax_invoice' ||
      (invoiceForm.docType === 'auto' && taxProfile.isVatRegistered);
    const prefix = isTaxInv ? taxProfile.invoicePrefix || 'INV' : taxProfile.receiptPrefix || 'REC';
    const ym = (invoiceForm.date || todayStr).slice(0, 7).replace('-', '');
    const running = String(taxInvoices.filter((i) => String(i.docNo || '').startsWith(`${prefix}-${ym}`)).length + 1).padStart(4, '0');
    const docNo = `${prefix}-${ym}-${running}`;
    const breakdown = calcVatBreakdown(Number(invoiceForm.amount), isTaxInv, taxProfile.vatMode, taxProfile.vatRate);

    try {
      await addDoc(getCol('tax_invoices'), {
        docNo,
        docType: isTaxInv ? 'tax_invoice' : 'receipt',
        date: invoiceForm.date || todayStr,
        customerName: invoiceForm.customerName.trim(),
        customerTaxId: invoiceForm.customerTaxId.trim(),
        customerBranch: invoiceForm.customerBranch.trim() || 'สำนักงานใหญ่',
        customerAddress: invoiceForm.customerAddress.trim(),
        itemDesc: invoiceForm.itemDesc.trim(),
        orderRef: invoiceForm.orderRef.trim(),
        note: invoiceForm.note.trim(),
        beforeVat: breakdown.beforeVat,
        vatRate: isTaxInv ? Number(taxProfile.vatRate || 7) : 0,
        vatAmount: breakdown.vatAmount,
        grandTotal: breakdown.grandTotal,
        createdAt: new Date().toISOString(),
      });
      triggerToast?.(`ออกเอกสารเลขที่ ${docNo} เรียบร้อย ✅`, 'success');
      setInvoiceForm({
        date: todayStr,
        docType: 'auto',
        customerName: '',
        customerTaxId: '',
        customerBranch: 'สำนักงานใหญ่',
        customerAddress: '',
        itemDesc: '',
        amount: '',
        orderRef: '',
        note: '',
      });
    } catch (err) {
      triggerToast?.('ออกเอกสารไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  // Print A4 Official Tax Invoice / Receipt
  const handlePrintInvoice = (inv) => {
    const titleTh = inv.docType === 'tax_invoice' ? 'ใบกำกับภาษี / ใบเสร็จรับเงิน' : 'ใบเสร็จรับเงิน';
    const titleEn = inv.docType === 'tax_invoice' ? 'TAX INVOICE / RECEIPT' : 'RECEIPT';
    const win = window.open('', '_blank', 'width=850,height=1000');
    if (!win) return triggerToast?.('กรุณาอนุญาต Pop-up เพื่อพิมพ์เอกสาร', 'error');
    win.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>${inv.docNo}</title>
      <style>
        body{font-family:'Sarabun','Prompt',sans-serif;padding:36px;color:#0f172a;max-width:780px;margin:auto;}
        .hdr{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:16px;margin-bottom:20px;}
        .title{text-align:right;}
        .title h1{margin:0;font-size:20px;color:#1e3a8a;}
        .box{border:1px solid #cbd5e1;border-radius:8px;padding:12px 16px;margin-bottom:18px;font-size:13px;line-height:1.6;}
        table{width:100%;border-collapse:collapse;margin-bottom:18px;font-size:13px;}
        th,td{border:1px solid #cbd5e1;padding:10px;}
        th{background:#f1f5f9;text-align:left;}
        .num{text-align:right;}
        .totals{width:300px;margin-left:auto;font-size:13px;}
        .totals td{border:none;padding:5px 8px;}
        .grand{font-size:16px;font-weight:bold;border-top:2px solid #0f172a !important;border-bottom:3px double #0f172a !important;}
        .sigs{display:flex;justify-content:space-between;margin-top:60px;text-align:center;font-size:12px;}
        .sig-line{border-top:1px solid #64748b;width:210px;padding-top:6px;}
        @media print{.no-print{display:none;}}
      </style></head><body>
      <div class="no-print" style="text-align:right;margin-bottom:12px;">
        <button onclick="window.print()" style="padding:8px 18px;background:#1e40af;color:#fff;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">🖨️ พิมพ์ / บันทึก PDF</button>
      </div>
      <div class="hdr">
        <div>
          <strong style="font-size:18px;">${taxProfile.businessName}</strong><br/>
          <span style="font-size:12px;">${taxProfile.address}</span><br/>
          <span style="font-size:12px;">โทร: ${taxProfile.phone} | สาขา: ${taxProfile.branchName}</span><br/>
          <span style="font-size:12px;">เลขประจำตัวผู้เสียภาษี: <strong>${taxProfile.taxId || '-'}</strong></span>
        </div>
        <div class="title">
          <h1>${titleTh}</h1>
          <div style="font-size:11px;color:#475569;letter-spacing:1px;">${titleEn}</div>
          <div style="margin-top:8px;font-size:13px;">เลขที่: <strong>${inv.docNo}</strong></div>
          <div style="font-size:13px;">วันที่: <strong>${inv.date}</strong></div>
        </div>
      </div>
      <div class="box">
        <strong>ลูกค้า (Customer):</strong> ${inv.customerName}<br/>
        <strong>ที่อยู่:</strong> ${inv.customerAddress || '-'}<br/>
        <strong>เลขประจำตัวผู้เสียภาษี:</strong> ${inv.customerTaxId || '-'} &nbsp;|&nbsp; <strong>สาขา:</strong> ${inv.customerBranch || 'สำนักงานใหญ่'}
      </div>
      <table>
        <thead><tr><th style="width:50px;">ลำดับ</th><th>รายการ (Description)</th><th class="num" style="width:140px;">จำนวนเงิน (บาท)</th></tr></thead>
        <tbody><tr><td style="text-align:center;">1</td><td>${inv.itemDesc}${inv.orderRef ? ` (อ้างอิง ${inv.orderRef})` : ''}</td><td class="num">${fmtMoney(inv.beforeVat)}</td></tr></tbody>
      </table>
      <table class="totals">
        <tr><td>มูลค่าสินค้า/บริการก่อนภาษี</td><td class="num">${fmtMoney(inv.beforeVat)}</td></tr>
        ${inv.vatRate > 0 ? `<tr><td>ภาษีมูลค่าเพิ่ม (${inv.vatRate}%)</td><td class="num">${fmtMoney(inv.vatAmount)}</td></tr>` : ''}
        <tr class="grand"><td>ยอดรวมสุทธิ (บาท)</td><td class="num">${fmtMoney(inv.grandTotal)}</td></tr>
      </table>
      ${inv.note ? `<div style="font-size:12px;color:#475569;margin-top:12px;">หมายเหตุ: ${inv.note}</div>` : ''}
      <div class="sigs">
        <div class="sig-line">ผู้รับเงิน / ผู้มีอำนาจลงนาม<br/>วันที่ ........../........../..........</div>
        <div class="sig-line">ผู้รับสินค้า / ผู้จ่ายเงิน<br/>วันที่ ........../........../..........</div>
      </div>
      </body></html>`);
    win.document.close();
  };

  // Add Input VAT Record
  const handleAddInputVat = async (e) => {
    e.preventDefault();
    if (!inputVatForm.vendorName.trim() || !inputVatForm.invoiceNo.trim() || Number(inputVatForm.beforeVat) <= 0) {
      triggerToast?.('กรุณากรอกเลขที่ใบกำกับ ชื่อผู้ขาย และยอดก่อน VAT', 'error');
      return;
    }
    const base = Number(inputVatForm.beforeVat);
    const vat = inputVatForm.vatAmount !== '' ? Number(inputVatForm.vatAmount) : Math.round(base * 0.07 * 100) / 100;
    try {
      await addDoc(getCol('input_vat_records'), {
        date: inputVatForm.date || todayStr,
        invoiceNo: inputVatForm.invoiceNo.trim(),
        vendorName: inputVatForm.vendorName.trim(),
        vendorTaxId: inputVatForm.vendorTaxId.trim(),
        description: inputVatForm.description.trim(),
        beforeVat: base,
        vatAmount: vat,
        totalAmount: Math.round((base + vat) * 100) / 100,
        createdAt: new Date().toISOString(),
      });
      triggerToast?.('บันทึกใบกำกับภาษีซื้อเรียบร้อย ✅', 'success');
      setInputVatForm({ date: todayStr, invoiceNo: '', vendorName: '', vendorTaxId: '', description: '', beforeVat: '', vatAmount: '' });
    } catch (err) {
      triggerToast?.('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  // Add WHT Record (50 ทวิ)
  const handleAddWht = async (e) => {
    e.preventDefault();
    if (!whtForm.payeeName.trim() || Number(whtForm.grossAmount) <= 0) {
      triggerToast?.('กรุณากรอกชื่อผู้รับเงินและยอดเงินที่จ่าย', 'error');
      return;
    }
    const gross = Number(whtForm.grossAmount);
    const rate = Number(whtForm.whtRate || 3);
    const whtAmount = Math.round(gross * (rate / 100) * 100) / 100;
    const ym = (whtForm.date || todayStr).slice(0, 7).replace('-', '');
    const certNo = `WHT-${ym}-${String(whtRecords.length + 1).padStart(4, '0')}`;
    try {
      await addDoc(getCol('wht_records'), {
        certNo,
        date: whtForm.date || todayStr,
        payeeName: whtForm.payeeName.trim(),
        payeeTaxId: whtForm.payeeTaxId.trim(),
        payeeAddress: whtForm.payeeAddress.trim(),
        payeeType: whtForm.payeeType,
        formType: whtForm.payeeType === 'corporate' ? 'ภ.ง.ด.53' : 'ภ.ง.ด.3',
        incomeDesc: whtForm.incomeDesc.trim(),
        whtRate: rate,
        grossAmount: gross,
        whtAmount,
        netPaid: Math.round((gross - whtAmount) * 100) / 100,
        createdAt: new Date().toISOString(),
      });
      triggerToast?.(`บันทึกหัก ณ ที่จ่าย (${certNo}) เรียบร้อย ✅`, 'success');
      setWhtForm({
        ...whtForm,
        payeeName: '',
        payeeTaxId: '',
        payeeAddress: '',
        grossAmount: '',
      });
    } catch (err) {
      triggerToast?.('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  // Print 50 ทวิ A4
  const handlePrint50Tawi = (w) => {
    const win = window.open('', '_blank', 'width=850,height=950');
    if (!win) return triggerToast?.('กรุณาอนุญาต Pop-up เพื่อพิมพ์ 50 ทวิ', 'error');
    win.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"/><title>50 ทวิ - ${w.certNo}</title>
      <style>
        body{font-family:'Sarabun','Prompt',sans-serif;padding:34px;color:#0f172a;max-width:780px;margin:auto;font-size:13px;}
        h1{text-align:center;font-size:18px;margin:0 0 4px;}
        .sub{text-align:center;font-size:12px;color:#475569;margin-bottom:18px;}
        .box{border:1px solid #334155;border-radius:6px;padding:12px 14px;margin-bottom:14px;line-height:1.65;}
        table{width:100%;border-collapse:collapse;margin-bottom:18px;}
        th,td{border:1px solid #334155;padding:9px;}
        th{background:#f1f5f9;}
        .num{text-align:right;}
        @media print{.no-print{display:none;}}
      </style></head><body>
      <div class="no-print" style="text-align:right;margin-bottom:10px;">
        <button onclick="window.print()" style="padding:8px 18px;background:#0f766e;color:#fff;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">🖨️ พิมพ์หนังสือรับรอง 50 ทวิ</button>
      </div>
      <h1>หนังสือรับรองการหักภาษี ณ ที่จ่าย (มาตรา 50 ทวิ)</h1>
      <div class="sub">เลขที่เอกสาร: <strong>${w.certNo}</strong> | แบบยื่น: <strong>${w.formType}</strong></div>
      <div class="box">
        <strong>ผู้มีหน้าที่หักภาษี ณ ที่จ่าย (ผู้จ่ายเงิน):</strong> ${taxProfile.businessName}<br/>
        <strong>เลขประจำตัวผู้เสียภาษี:</strong> ${taxProfile.taxId || '-'}<br/>
        <strong>ที่อยู่:</strong> ${taxProfile.address}
      </div>
      <div class="box">
        <strong>ผู้ถูกหักภาษี ณ ที่จ่าย (ผู้รับเงิน):</strong> ${w.payeeName}<br/>
        <strong>เลขประจำตัวผู้เสียภาษี:</strong> ${w.payeeTaxId || '-'}<br/>
        <strong>ที่อยู่:</strong> ${w.payeeAddress || '-'}
      </div>
      <table>
        <thead><tr><th>ประเภทเงินได้พึงประเมินที่จ่าย</th><th style="width:110px;">วัน/เดือน/ปี ที่จ่าย</th><th class="num" style="width:120px;">จำนวนเงินที่จ่าย</th><th class="num" style="width:80px;">อัตรา (%)</th><th class="num" style="width:120px;">ภาษีที่หักนำส่ง</th></tr></thead>
        <tbody>
          <tr>
            <td>${w.incomeDesc}</td>
            <td style="text-align:center;">${w.date}</td>
            <td class="num">${fmtMoney(w.grossAmount)}</td>
            <td class="num">${w.whtRate}%</td>
            <td class="num"><strong>${fmtMoney(w.whtAmount)}</strong></td>
          </tr>
        </tbody>
      </table>
      <div style="text-align:right;margin-top:50px;">
        ลงชื่อ ....................................................... ผู้จ่ายเงิน<br/>
        (${taxProfile.businessName})<br/>
        วันที่ออกหนังสือรับรอง: ${w.date}
      </div>
      </body></html>`);
    win.document.close();
  };

  // 📥 Export Complete Accountant Excel Package (.xlsx)
  const handleExportAccountantExcel = () => {
    try {
      const wb = XLSX.utils.book_new();
      const label = periodMode === 'year' ? `ปี_${selectedYear}` : selectedMonth;

      // Sheet 1: P&L
      const pnlRows = [
        ['งบกำไรขาดทุนเบื้องต้น (Profit & Loss Statement)', taxProfile.businessName],
        ['รอบบัญชี', periodMode === 'year' ? `ปี ${selectedYear}` : `เดือน ${selectedMonth}`],
        ['ประเภทกิจการ', taxProfile.entityType === 'corporate' ? 'นิติบุคคล (SME)' : 'บุคคลธรรมดา'],
        ['สถานะ VAT 7%', taxProfile.isVatRegistered ? 'จดทะเบียน VAT 7%' : 'ยังไม่จดทะเบียน VAT'],
        [],
        ['รายการ', 'จำนวนเงิน (บาท)'],
        ['รายได้จากการขายสินค้า', pnlStats.productRevenue],
        ['รายได้จากคอร์ส/บริการ', pnlStats.courseRevenue],
        ['รวมรายได้ทั้งหมด', pnlStats.totalRevenue],
        ['หัก ต้นทุนขาย (COGS)', -pnlStats.estimatedCogs],
        ['กำไรขั้นต้น (Gross Profit)', pnlStats.grossProfit],
        ...Object.entries(pnlStats.opexByCat).map(([cat, amt]) => [`หัก ค่าใช้จ่าย: ${cat}`, -amt]),
        ['รวมค่าใช้จ่ายดำเนินงาน (OPEX)', -pnlStats.totalOpex],
        ['กำไรสุทธิก่อนภาษี (Net Profit)', pnlStats.netProfit],
        ['ประมาณการภาษีเงินได้', pnlStats.estTax],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pnlRows), 'งบกำไรขาดทุน_PL');

      // Sheet 2: Tax Invoices / Sales
      const invRows = vatSummary.periodInvoices.map((i) => ({
        วันที่: i.date,
        เลขที่เอกสาร: i.docNo,
        ประเภท: i.docType === 'tax_invoice' ? 'ใบกำกับภาษี' : 'ใบเสร็จรับเงิน',
        ชื่อลูกค้า: i.customerName,
        เลขผู้เสียภาษีลูกค้า: i.customerTaxId || '-',
        รายการ: i.itemDesc,
        มูลค่าก่อนVAT: i.beforeVat,
        VAT7: i.vatAmount,
        ยอดรวมสุทธิ: i.grandTotal,
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(invRows.length ? invRows : [{ หมายเหตุ: 'ยังไม่มีใบกำกับภาษีในรอบนี้' }]),
        'รายงานภาษีขาย'
      );

      // Sheet 3: Input VAT
      const inVatRows = vatSummary.periodInputVats.map((v) => ({
        วันที่: v.date,
        เลขที่ใบกำกับภาษีซื้อ: v.invoiceNo,
        ชื่อผู้ขาย: v.vendorName,
        เลขผู้เสียภาษีผู้ขาย: v.vendorTaxId || '-',
        รายละเอียด: v.description || '-',
        มูลค่าก่อนVAT: v.beforeVat,
        ภาษีซื้อ7: v.vatAmount,
        ยอดรวม: v.totalAmount,
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(inVatRows.length ? inVatRows : [{ หมายเหตุ: 'ยังไม่มีภาษีซื้อในรอบนี้' }]),
        'รายงานภาษีซื้อ'
      );

      // Sheet 4: WHT
      const whtRows = whtSummary.periodWht.map((w) => ({
        วันที่จ่าย: w.date,
        เลขที่50ทวิ: w.certNo,
        แบบยื่น: w.formType,
        ผู้รับเงิน: w.payeeName,
        เลขผู้เสียภาษี: w.payeeTaxId || '-',
        ประเภทเงินได้: w.incomeDesc,
        ยอดจ่าย: w.grossAmount,
        อัตราหัก: `${w.whtRate}%`,
        ภาษีหักนำส่ง: w.whtAmount,
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(whtRows.length ? whtRows : [{ หมายเหตุ: 'ยังไม่มีรายการหัก ณ ที่จ่ายในรอบนี้' }]),
        'หัก_ณ_ที่จ่าย_WHT'
      );

      XLSX.writeFile(wb, `IRIS_Accounting_Tax_${label}.xlsx`);
      triggerToast?.('ส่งออกไฟล์ Excel ชุดส่งสำนักงานบัญชีเรียบร้อย 📥', 'success');
    } catch (err) {
      triggerToast?.('ส่งออก Excel ไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  const vatThresholdPct = Math.min(100, Math.round((pnlStats.annualTotalRevenue / 1800000) * 100));

  return (
    <div className="p-4 sm:p-6 min-h-screen bg-slate-50">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header + Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-3xl shadow-sm border border-slate-200">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2">
                <Scale className="text-indigo-600" /> ศูนย์จัดการบัญชี &amp; ภาษี (กรมสรรพากร)
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
                {taxProfile.entityType === 'corporate' ? '🏢 นิติบุคคล (SME)' : '👤 บุคคลธรรมดา'}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                  taxProfile.isVatRegistered
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {taxProfile.isVatRegistered ? '✅ จด VAT 7%' : '⚪ ยังไม่จด VAT'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              งบกำไรขาดทุน (P&amp;L) • ใบกำกับภาษี/ใบเสร็จ A4 • ภ.พ.30 • 50 ทวิ (ภ.ง.ด.3/53) • Export Excel ส่งสำนักงานบัญชี
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPeriodMode('month')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${periodMode === 'month' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'}`}
              >
                รายเดือน
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('year')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${periodMode === 'year' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'}`}
              >
                ทั้งปี
              </button>
            </div>
            {periodMode === 'month' ? (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              />
            ) : (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                {[2024, 2025, 2026, 2027].map((y) => (
                  <option key={y} value={String(y)}>
                    ปี {y} (พ.ศ. {y + 543})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleExportAccountantExcel}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={15} /> Export Excel ส่งบัญชี
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-2xl shadow-sm border border-slate-200">
          {[
            { id: 'pnl', label: 'งบกำไรขาดทุน (P&L) & ปฏิทินภาษี', icon: Calculator },
            { id: 'invoices', label: `ใบกำกับภาษี / ใบเสร็จ (${vatSummary.periodInvoices.length})`, icon: Receipt },
            { id: 'vat', label: 'ภาษีซื้อ–ขาย (ภ.พ.30)', icon: Percent },
            { id: 'wht', label: `หัก ณ ที่จ่าย / 50 ทวิ (${whtSummary.periodWht.length})`, icon: FileText },
            { id: 'settings', label: 'ตั้งค่ากิจการ & ภาษี', icon: Settings },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  subTab === t.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ================= TAB 1: P&L + TAX CALENDAR ================= */}
        {subTab === 'pnl' && (
          <div className="space-y-6">
            {/* 1.8M VAT Threshold Alert (if not VAT registered) */}
            {!taxProfile.isVatRegistered && (
              <div className={`rounded-2xl p-4 border ${vatThresholdPct >= 80 ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs sm:text-sm font-black text-slate-800 flex items-center gap-2">
                    <AlertTriangle size={16} className={vatThresholdPct >= 80 ? 'text-amber-600' : 'text-indigo-500'} />
                    <span>ตัวช่วยติดตามเกณฑ์รายได้จด VAT 1.8 ล้านบาท/ปี (ปี {selectedYear})</span>
                  </div>
                  <span className="text-xs font-black text-indigo-700">
                    ฿{fmtMoney(pnlStats.annualTotalRevenue)} / ฿1,800,000 ({vatThresholdPct}%)
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      vatThresholdPct >= 90 ? 'bg-red-500' : vatThresholdPct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${vatThresholdPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  ตามกฎหมายกรมสรรพากร หากรายได้รวมต่อปีเกิน 1,800,000 บาท ต้องยื่นจดทะเบียนภาษีมูลค่าเพิ่ม (VAT 7%) ภายใน 30 วัน
                </p>
              </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
                  <span>รายได้รวม ({periodMode === 'year' ? selectedYear : selectedMonth})</span>
                  <TrendingUp size={16} className="text-emerald-500" />
                </div>
                <div className="text-2xl font-black text-emerald-700 mt-1">฿{fmtMoney(pnlStats.totalRevenue)}</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  สินค้า ฿{fmtMoney(pnlStats.productRevenue)} • คอร์ส ฿{fmtMoney(pnlStats.courseRevenue)}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
                  <span>ค่าใช้จ่าย &amp; ต้นทุนรวม</span>
                  <TrendingDown size={16} className="text-rose-500" />
                </div>
                <div className="text-2xl font-black text-rose-600 mt-1">
                  ฿{fmtMoney(pnlStats.estimatedCogs + pnlStats.totalOpex)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  ต้นทุน ฿{fmtMoney(pnlStats.estimatedCogs)} • OPEX ฿{fmtMoney(pnlStats.totalOpex)}
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <div className="text-xs font-bold text-slate-500">กำไรสุทธิก่อนภาษี (Net Profit)</div>
                <div className={`text-2xl font-black mt-1 ${pnlStats.netProfit >= 0 ? 'text-indigo-700' : 'text-red-600'}`}>
                  ฿{fmtMoney(pnlStats.netProfit)}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  อัตรากำไรสุทธิ: {pnlStats.totalRevenue > 0 ? Math.round((pnlStats.netProfit / pnlStats.totalRevenue) * 100) : 0}%
                </div>
              </div>

              <div className="bg-gradient-to-br from-indigo-600 to-purple-700 p-5 rounded-2xl text-white shadow-md">
                <div className="text-xs font-bold text-indigo-100">ประมาณการภาษีเงินได้</div>
                <div className="text-2xl font-black mt-1">฿{fmtMoney(pnlStats.estTax)}</div>
                <div className="text-[11px] text-indigo-100/90 mt-1">
                  {taxProfile.entityType === 'corporate' ? 'เกณฑ์นิติบุคคล SME (0% / 15% / 20%)' : 'เกณฑ์บุคคลธรรมดา (ขั้นบันได 0–35%)'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* P&L Table */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <h3 className="font-black text-base text-slate-800">งบกำไรขาดทุนมาตรฐาน (Profit &amp; Loss)</h3>
                <div className="divide-y divide-slate-100 text-sm">
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600">รายได้จากการขายสินค้า</span>
                    <span className="font-bold text-slate-800">฿{fmtMoney(pnlStats.productRevenue)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between">
                    <span className="text-slate-600">รายได้จากคอร์สและบริการคลินิก</span>
                    <span className="font-bold text-slate-800">฿{fmtMoney(pnlStats.courseRevenue)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between bg-emerald-50/60 px-3 rounded-xl font-black text-emerald-800">
                    <span>รวมรายได้ทั้งหมด</span>
                    <span>฿{fmtMoney(pnlStats.totalRevenue)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between text-rose-600">
                    <span>หัก ต้นทุนสินค้าที่บันทึกไว้ (COGS)</span>
                    <span className="font-bold">- ฿{fmtMoney(pnlStats.estimatedCogs)}</span>
                  </div>
                  {Object.entries(pnlStats.opexByCat).map(([cat, amt]) => (
                    <div key={cat} className="py-2 flex justify-between text-xs text-slate-600 pl-3">
                      <span>• ค่าใช้จ่าย: {cat}</span>
                      <span className="font-semibold text-rose-600">- ฿{fmtMoney(amt)}</span>
                    </div>
                  ))}
                  <div className="py-3 flex justify-between bg-indigo-50 px-3 rounded-xl font-black text-indigo-900 text-base">
                    <span>กำไรสุทธิก่อนภาษี (Net Profit)</span>
                    <span>฿{fmtMoney(pnlStats.netProfit)}</span>
                  </div>
                </div>
              </div>

              {/* Tax Calendar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                  <Calendar size={17} className="text-indigo-600" /> ปฏิทินยื่นภาษีสรรพากร
                </h3>
                <div className="space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="font-black text-amber-900">ทุกวันที่ 7 (ออนไลน์ได้ถึง 15) ของเดือนถัดไป</div>
                    <div className="text-amber-800 mt-0.5">ยื่น <strong>ภ.ง.ด.1 / ภ.ง.ด.3 / ภ.ง.ด.53</strong> (ภาษีหัก ณ ที่จ่าย)</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <div className="font-black text-emerald-900">ทุกวันที่ 15 (ออนไลน์ได้ถึง 23) ของเดือนถัดไป</div>
                    <div className="text-emerald-800 mt-0.5">ยื่น <strong>ภ.พ.30</strong> (ภาษีมูลค่าเพิ่ม 7% กรณีจด VAT) + ประกันสังคม</div>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                    <div className="font-black text-indigo-900">
                      {taxProfile.entityType === 'corporate' ? 'สิงหาคม (ภ.ง.ด.51) & พฤษภาคม (ภ.ง.ด.50)' : 'กันยายน (ภ.ง.ด.94) & มีนาคม (ภ.ง.ด.90)'}
                    </div>
                    <div className="text-indigo-800 mt-0.5">
                      ยื่นภาษีเงินได้ครึ่งปีและประจำปี ({taxProfile.entityType === 'corporate' ? 'นิติบุคคล' : 'บุคคลธรรมดา'})
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ⚖️ เปรียบเทียบวิธีคำนวณภาษีบุคคลธรรมดา: เหมา 60% vs ตามจริง + เกณฑ์ขั้นต่ำ 0.5% */}
            {taxProfile.entityType === 'individual' && (
              <div className="bg-gradient-to-br from-indigo-50/80 via-white to-emerald-50/60 border border-indigo-200 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                      <Scale size={18} className="text-indigo-600" />
                      <span>เปรียบเทียบวิธีคำนวณภาษีบุคคลธรรมดา (มาตรา 40(8))</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      เปรียบเทียบระหว่าง <strong>หักค่าใช้จ่ายเหมา 60%</strong> กับ <strong>หักตามจริง</strong> พร้อมตรวจเกณฑ์ภาษีขั้นต่ำ <strong>0.5% ของรายได้รวม</strong> อัตโนมัติ
                    </p>
                  </div>
                  <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-indigo-200">
                    <label className="text-[11px] font-bold text-slate-600 whitespace-nowrap">ค่าลดหย่อนเพิ่มเติม (฿):</label>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={taxProfile.extraDeductions || 0}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value || 0));
                        setTaxProfile((prev) => ({ ...prev, extraDeductions: val }));
                      }}
                      onBlur={() =>
                        setDoc(
                          getDocRef('config', 'tax_profile'),
                          { extraDeductions: Number(taxProfile.extraDeductions || 0) },
                          { merge: true }
                        ).catch(() => {})
                      }
                      className="w-28 px-2.5 py-1 bg-indigo-50/60 border border-indigo-200 rounded-lg text-xs font-black text-indigo-800 text-right"
                      title="เช่น คู่สมรส 60,000 + บุตร + ประกันชีวิต/สุขภาพ + กองทุน"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Option 1: Flat 60% */}
                  <div
                    onClick={() => setSelectedIndMethod('flat60')}
                    className={`p-4 rounded-2xl border-2 cursor-pointer transition-all bg-white ${
                      pnlStats.activeIndMethod === 'flat60'
                        ? 'border-indigo-500 shadow-md'
                        : 'border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-slate-800">แบบที่ 1: หักเหมา 60%</span>
                      {pnlStats.individualCompare.recommended === 'flat60' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black">
                          ⭐ ประหยัดกว่า
                        </span>
                      )}
                    </div>
                    <div className="text-2xl font-black text-indigo-700">
                      ฿{fmtMoney(pnlStats.individualCompare.flat60.finalTax)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                      <div>• หักค่าใช้จ่ายเหมา 60%: <strong>-฿{fmtMoney(pnlStats.individualCompare.flat60.expense)}</strong></div>
                      <div>• คงเหลือ (40%): <strong>฿{fmtMoney(pnlStats.individualCompare.flat60.netBeforeDeduction)}</strong></div>
                      <div>• ภาษีขั้นบันได: ฿{fmtMoney(pnlStats.individualCompare.flat60.bracket.totalTax)}</div>
                      {pnlStats.individualCompare.flat60.hitMinTax && (
                        <div className="text-amber-700 font-bold">⚠️ ใช้เกณฑ์ขั้นต่ำ 0.5% แทน</div>
                      )}
                    </div>
                  </div>

                  {/* Option 2: Actual */}
                  <div
                    onClick={() => setSelectedIndMethod('actual')}
                    className={`p-4 rounded-2xl border-2 cursor-pointer transition-all bg-white ${
                      pnlStats.activeIndMethod === 'actual'
                        ? 'border-indigo-500 shadow-md'
                        : 'border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-slate-800">แบบที่ 2: หักตามจริง</span>
                      {pnlStats.individualCompare.recommended === 'actual' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black">
                          ⭐ ประหยัดกว่า
                        </span>
                      )}
                    </div>
                    <div className="text-2xl font-black text-teal-700">
                      ฿{fmtMoney(pnlStats.individualCompare.actual.finalTax)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                      <div>• หักต้นทุน+OPEX จริง: <strong>-฿{fmtMoney(pnlStats.individualCompare.actual.expense)}</strong></div>
                      <div>• กำไรสุทธิ: <strong>฿{fmtMoney(pnlStats.individualCompare.actual.netBeforeDeduction)}</strong></div>
                      <div>• ภาษีขั้นบันได: ฿{fmtMoney(pnlStats.individualCompare.actual.bracket.totalTax)}</div>
                      {pnlStats.individualCompare.actual.hitMinTax && (
                        <div className="text-amber-700 font-bold">⚠️ ใช้เกณฑ์ขั้นต่ำ 0.5% แทน</div>
                      )}
                    </div>
                  </div>

                  {/* Rule 3: 0.5% Minimum Tax */}
                  <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/70 flex flex-col justify-between">
                    <div>
                      <div className="text-xs font-black text-amber-900 mb-1">เกณฑ์ขั้นต่ำ 0.5% (มาตรา 48(2))</div>
                      <div className="text-xl font-black text-amber-800">
                        {pnlStats.individualCompare.effectiveMinTax > 0
                          ? `฿${fmtMoney(pnlStats.individualCompare.effectiveMinTax)}`
                          : '฿0.00 (ได้รับยกเว้น)'}
                      </div>
                      <p className="text-[11px] text-amber-800/90 mt-1.5 leading-relaxed">
                        สูตร: รายได้รวม × 0.5% = <strong>฿{fmtMoney(pnlStats.individualCompare.rawMinTax)}</strong><br />
                        {pnlStats.individualCompare.rawMinTax <= 5000
                          ? '✅ ไม่เกิน 5,000 บาท จึงได้รับยกเว้นเกณฑ์ขั้นต่ำนี้'
                          : '⚠️ เกิน 5,000 บาท ต้องเทียบกับขั้นบันไดแล้วจ่ายยอดที่สูงกว่า'}
                      </p>
                    </div>
                    {pnlStats.individualCompare.savedBaht > 0 && (
                      <div className="mt-2 pt-2 border-t border-amber-200 text-[11px] font-black text-emerald-700">
                        💡 เลือกแบบ{pnlStats.individualCompare.recommended === 'flat60' ? 'เหมา 60%' : 'หักตามจริง'} ประหยัดกว่า ฿{fmtMoney(pnlStats.individualCompare.savedBaht)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 🧮 Step-by-step Income Tax Breakdown + Audit Trail */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Step-by-step Tax Bracket Table */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                  <Calculator size={17} className="text-indigo-600" />
                  <span>
                    ที่มาการคำนวณภาษีเงินได้ (ทีละขั้นบันได
                    {taxProfile.entityType === 'individual'
                      ? pnlStats.activeIndMethod === 'flat60'
                        ? ' • โหมดเหมา 60%'
                        : ' • โหมดหักตามจริง'
                      : ' • นิติบุคคล SME'}
                    )
                  </span>
                </h3>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      {taxProfile.entityType === 'individual' && pnlStats.activeIndMethod === 'flat60'
                        ? '1) เงินได้หลังหักค่าใช้จ่ายเหมา 60% (40% ของรายได้รวม)'
                        : '1) กำไรสุทธิก่อนภาษี (รายได้รวม − ต้นทุน − ค่าใช้จ่าย)'}
                    </span>
                    <span className="font-mono font-bold text-slate-800">
                      ฿{fmtMoney(
                        taxProfile.entityType === 'individual' && pnlStats.activeIndMethod === 'flat60'
                          ? pnlStats.individualCompare.flat60.netBeforeDeduction
                          : Math.max(0, pnlStats.netProfit)
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">2) หัก {pnlStats.taxBreakdown.deductionLabel}</span>
                    <span className="font-mono font-bold text-emerald-700">- ฿{fmtMoney(pnlStats.taxBreakdown.deductionAmount)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 font-black text-indigo-800">
                    <span>3) เงินได้สุทธิที่ใช้คำนวณภาษี (ฐานภาษี)</span>
                    <span className="font-mono">฿{fmtMoney(pnlStats.taxBreakdown.taxableIncome)}</span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-2">ช่วงเงินได้สุทธิ</th>
                        <th className="py-2 px-2 text-center">อัตรา</th>
                        <th className="py-2 px-2 text-right">ยอดในขั้นนี้</th>
                        <th className="py-2 px-2 text-right">ภาษีที่คิดได้</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pnlStats.taxBreakdown.steps.map((s, idx) => (
                        <tr key={idx} className={s.amountInBracket > 0 ? 'bg-indigo-50/40 font-semibold' : 'text-slate-400'}>
                          <td className="py-1.5 px-2">{s.range}</td>
                          <td className="py-1.5 px-2 text-center font-mono">{s.rateLabel}</td>
                          <td className="py-1.5 px-2 text-right font-mono">฿{fmtMoney(s.amountInBracket)}</td>
                          <td className="py-1.5 px-2 text-right font-mono font-bold text-indigo-700">฿{fmtMoney(s.taxInBracket)}</td>
                        </tr>
                      ))}
                      <tr className="bg-indigo-100/70 font-black text-indigo-900">
                        <td colSpan={3} className="py-2 px-2">รวมประมาณการภาษีเงินได้ทั้งสิ้น</td>
                        <td className="py-2 px-2 text-right font-mono">฿{fmtMoney(pnlStats.taxBreakdown.totalTax)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] text-slate-400">
                  *เป็นการคำนวณประมาณการเบื้องต้นตามขั้นบันไดกรมสรรพากร (ยังไม่รวมค่าลดหย่อนเพิ่มเติมอื่นๆ เช่น ประกันชีวิต/กองทุน/บุตร)
                </p>
              </div>

              {/* Revenue & Expense Sources (Audit Trail) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                    <Info size={17} className="text-emerald-600" /> ที่มาของตัวเลขทั้งหมด (Audit Trail)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAuditTrail(!showAuditTrail)}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <span>{showAuditTrail ? 'ซ่อนรายการต้นทาง' : 'ดูรายการต้นทางทั้งหมด'}</span>
                    {showAuditTrail ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex justify-between items-center">
                    <div>
                      <div className="font-black text-emerald-900">1. ออเดอร์ออนไลน์ / ระบบสั่งซื้อ (`orders`)</div>
                      <div className="text-[11px] text-emerald-700">ไม่นับรวมบิลที่ยกเลิก • พบ {pnlStats.periodPaidOrders.length} บิล</div>
                    </div>
                    <div className="font-mono font-black text-emerald-800">฿{fmtMoney(pnlStats.orderRevenueTotal)}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex justify-between items-center">
                    <div>
                      <div className="font-black text-teal-900">2. รายได้หน้าร้าน / คอร์ส (`histories`)</div>
                      <div className="text-[11px] text-teal-700">ไม่นับรวมรายการเบิก/จ่าย/หัก • พบ {pnlStats.periodHistories.length} รายการ</div>
                    </div>
                    <div className="font-mono font-black text-teal-800">฿{fmtMoney(pnlStats.historyRevenueTotal)}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex justify-between items-center">
                    <div>
                      <div className="font-black text-rose-900">3. ค่าใช้จ่ายดำเนินงาน (`expenses`)</div>
                      <div className="text-[11px] text-rose-700">ไม่นับรวมเงินกองกลาง/Treasury • พบ {pnlStats.periodExpenses.length} รายการ</div>
                    </div>
                    <div className="font-mono font-black text-rose-700">- ฿{fmtMoney(pnlStats.totalOpex)}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center">
                    <div>
                      <div className="font-black text-slate-800">4. ต้นทุนสินค้า (`COGS` จากต้นทุนต่อชิ้นในออเดอร์)</div>
                      <div className="text-[11px] text-slate-500">คำนวณจาก `cost × qty` ของสินค้าที่มีการระบุต้นทุนไว้</div>
                    </div>
                    <div className="font-mono font-black text-slate-700">- ฿{fmtMoney(pnlStats.estimatedCogs)}</div>
                  </div>
                </div>

                {showAuditTrail && (
                  <div className="pt-2 border-t border-slate-100 space-y-2 animate-in fade-in">
                    <div className="flex gap-1.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setAuditTab('orders')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${auditTab === 'orders' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                      >
                        ออเดอร์ ({pnlStats.periodPaidOrders.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuditTab('histories')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${auditTab === 'histories' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                      >
                        หน้าร้าน/คอร์ส ({pnlStats.periodHistories.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuditTab('expenses')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${auditTab === 'expenses' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                      >
                        ค่าใช้จ่าย ({pnlStats.periodExpenses.length})
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 sticky top-0 text-slate-500">
                          <tr>
                            <th className="py-1.5 px-2">วันที่</th>
                            <th className="py-1.5 px-2">รายการ / ลูกค้า</th>
                            <th className="py-1.5 px-2 text-right">จำนวนเงิน</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {auditTab === 'orders' &&
                            (pnlStats.periodPaidOrders.length > 0 ? (
                              pnlStats.periodPaidOrders.slice(0, 50).map((o) => (
                                <tr key={o.id}>
                                  <td className="py-1.5 px-2 font-mono text-slate-500">{o.date}</td>
                                  <td className="py-1.5 px-2">
                                    <span className="font-bold text-slate-800">{o.orderNo}</span> • {o.customerName}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700">+฿{fmtMoney(o.total)}</td>
                                </tr>
                              ))
                            ) : (
                              <tr><td colSpan={3} className="py-4 text-center text-slate-400">ไม่มีออเดอร์ในรอบนี้</td></tr>
                            ))}

                          {auditTab === 'histories' &&
                            (pnlStats.periodHistories.length > 0 ? (
                              pnlStats.periodHistories.slice(0, 50).map((h) => (
                                <tr key={h.id}>
                                  <td className="py-1.5 px-2 font-mono text-slate-500">{h.date}</td>
                                  <td className="py-1.5 px-2 truncate max-w-[200px]">
                                    <span className="font-bold text-slate-800">{h.desc}</span> ({h.customerName})
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold text-teal-700">+฿{fmtMoney(h.total)}</td>
                                </tr>
                              ))
                            ) : (
                              <tr><td colSpan={3} className="py-4 text-center text-slate-400">ไม่มีรายการหน้าร้านในรอบนี้</td></tr>
                            ))}

                          {auditTab === 'expenses' &&
                            (pnlStats.periodExpenses.length > 0 ? (
                              pnlStats.periodExpenses.slice(0, 50).map((e) => (
                                <tr key={e.id}>
                                  <td className="py-1.5 px-2 font-mono text-slate-500">{e.date}</td>
                                  <td className="py-1.5 px-2 truncate max-w-[200px]">
                                    <span className="font-bold text-slate-800">{e.category}</span> • {e.desc}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold text-rose-600">-฿{fmtMoney(e.total)}</td>
                                </tr>
                              ))
                            ) : (
                              <tr><td colSpan={3} className="py-4 text-center text-slate-400">ไม่มีรายการค่าใช้จ่ายในรอบนี้</td></tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: TAX INVOICES & RECEIPTS ================= */}
        {subTab === 'invoices' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={handleCreateInvoice} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-black text-base text-slate-800 flex items-center gap-2">
                <Plus size={17} className="text-indigo-600" /> ออกใบกำกับภาษี / ใบเสร็จ A4
              </h3>

              {pnlStats.periodPaidOrders.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-indigo-600 mb-1">ดึงข้อมูลจากออเดอร์ล่าสุด (ไม่บังคับ)</label>
                  <select
                    onChange={(e) => {
                      const o = pnlStats.periodPaidOrders.find((x) => x.id === e.target.value);
                      if (!o) return;
                      setInvoiceForm((prev) => ({
                        ...prev,
                        date: o.date || todayStr,
                        customerName: o.customerName,
                        orderRef: o.orderNo,
                        itemDesc: `ค่าสินค้าและบริการตามคำสั่งซื้อ ${o.orderNo}`,
                        amount: String(o.total),
                      }));
                    }}
                    className="w-full px-3 py-2 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold"
                  >
                    <option value="">-- เลือกออเดอร์เพื่อเติมข้อมูลอัตโนมัติ --</option>
                    {pnlStats.periodPaidOrders.slice(0, 20).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.date} | {o.orderNo} | {o.customerName} (฿{o.total.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">วันที่เอกสาร</label>
                  <input
                    type="date"
                    required
                    value={invoiceForm.date}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, date: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ประเภทเอกสาร</label>
                  <select
                    value={invoiceForm.docType}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, docType: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    <option value="auto">อัตโนมัติตามสถานะ VAT</option>
                    <option value="tax_invoice">ใบกำกับภาษี/ใบเสร็จ (VAT 7%)</option>
                    <option value="receipt">ใบเสร็จรับเงิน (ไม่มี VAT)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">ชื่อลูกค้า / บริษัท *</label>
                <input
                  required
                  type="text"
                  value={invoiceForm.customerName}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, customerName: e.target.value })}
                  placeholder="ชื่อ-นามสกุล หรือ ชื่อบริษัท"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tax ID ลูกค้า (13 หลัก)</label>
                  <input
                    type="text"
                    maxLength={13}
                    value={invoiceForm.customerTaxId}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, customerTaxId: e.target.value })}
                    placeholder="01055XXXXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">สาขา</label>
                  <input
                    type="text"
                    value={invoiceForm.customerBranch}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, customerBranch: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">ที่อยู่ลูกค้า</label>
                <input
                  type="text"
                  value={invoiceForm.customerAddress}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, customerAddress: e.target.value })}
                  placeholder="ที่อยู่สำหรับออกใบกำกับภาษี"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">รายการสินค้า / คอร์ส *</label>
                <input
                  required
                  type="text"
                  value={invoiceForm.itemDesc}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, itemDesc: e.target.value })}
                  placeholder="เช่น คอร์สทรีทเม้นต์บำรุงผิวหน้า + เซรั่ม IRIS"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">จำนวนเงิน (บาท) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  value={invoiceForm.amount}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, amount: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-indigo-700"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-sm cursor-pointer"
              >
                + บันทึกและออกเอกสาร
              </button>
            </form>

            {/* Invoice List */}
            <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-black text-base text-slate-800">รายการเอกสารที่ออกแล้ว ({vatSummary.periodInvoices.length})</h3>
              {vatSummary.periodInvoices.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">ยังไม่มีใบกำกับภาษี/ใบเสร็จในรอบนี้</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-2">เลขที่ / วันที่</th>
                        <th className="py-2 px-2">ลูกค้า</th>
                        <th className="py-2 px-2 text-right">ก่อน VAT</th>
                        <th className="py-2 px-2 text-right">VAT 7%</th>
                        <th className="py-2 px-2 text-right">รวมสุทธิ</th>
                        <th className="py-2 px-2 text-right">พิมพ์</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {vatSummary.periodInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-2">
                            <div className="font-mono font-bold text-indigo-700">{inv.docNo}</div>
                            <div className="text-[10px] text-slate-400">{inv.date}</div>
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="font-bold text-slate-800">{inv.customerName}</div>
                            <div className="text-[10px] text-slate-500 truncate max-w-[180px]">{inv.itemDesc}</div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono">{fmtMoney(inv.beforeVat)}</td>
                          <td className="py-2.5 px-2 text-right font-mono text-emerald-700">{fmtMoney(inv.vatAmount)}</td>
                          <td className="py-2.5 px-2 text-right font-mono font-black">{fmtMoney(inv.grandTotal)}</td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap space-x-1">
                            <button
                              type="button"
                              onClick={() => handlePrintInvoice(inv)}
                              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={12} /> A4
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteDoc(getDocRef('tax_invoices', inv.id))}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 3: VAT 7% (ภ.พ.30) ================= */}
        {subTab === 'vat' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="text-xs font-bold text-slate-500">ภาษีขาย (Output VAT 7%)</div>
                <div className="text-2xl font-black text-indigo-700 mt-1">฿{fmtMoney(vatSummary.effectiveOutputVat)}</div>
                <div className="text-[11px] text-slate-400 mt-1">จากใบกำกับภาษีที่ออก / ยอดขายรวมรอบนี้</div>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="text-xs font-bold text-slate-500">ภาษีซื้อ (Input VAT 7%)</div>
                <div className="text-2xl font-black text-emerald-700 mt-1">฿{fmtMoney(vatSummary.totalInputVat)}</div>
                <div className="text-[11px] text-slate-400 mt-1">จากใบกำกับภาษีซื้อ {vatSummary.periodInputVats.length} ฉบับ</div>
              </div>
              <div className={`p-5 rounded-2xl border ${vatSummary.netVatPayable > 0 ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-300'}`}>
                <div className="text-xs font-bold text-slate-700">สรุปยอด ภ.พ.30 ประจำรอบ</div>
                <div className={`text-2xl font-black mt-1 ${vatSummary.netVatPayable > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
                  ฿{fmtMoney(Math.abs(vatSummary.netVatPayable))}
                </div>
                <div className="text-[11px] font-bold mt-1">
                  {vatSummary.netVatPayable > 0 ? '⚠️ ยอดภาษีมูลค่าเพิ่มที่ต้องชำระเพิ่ม' : '✅ มีเครดิตภาษียกไปใช้เดือนถัดไป'}
                </div>
              </div>
            </div>

            {/* 📐 สูตรและที่มาการคำนวณ ภ.พ.30 */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs space-y-1.5">
              <div className="font-black text-slate-800 flex items-center gap-1.5">
                <Info size={14} className="text-indigo-600" /> ที่มาการคำนวณ ภ.พ.30 รอบนี้
              </div>
              <div className="text-slate-600">
                • <strong>สูตรคิดภาษีขาย ({taxProfile.vatMode === 'exclusive' ? 'แยก VAT: ยอดขาย × 7%' : 'รวม VAT แล้ว: ยอดขาย × 7 ÷ 107'}):</strong>{' '}
                จากใบกำกับภาษีที่ออกจริง ({vatSummary.periodInvoices.length} ใบ) = <strong className="text-slate-800">฿{fmtMoney(vatSummary.outputVatFromInvoices)}</strong>
                {taxProfile.isVatRegistered && (
                  <>
                    {' '}| ประมาณการจากยอดขายรวมรอบนี้ (฿{fmtMoney(pnlStats.totalRevenue)}) = <strong className="text-indigo-700">฿{fmtMoney(vatSummary.estimatedOutputVatFromTotalSales)}</strong> (ใช้ค่าที่สูงกว่าเพื่อไม่ให้ยื่นขาด)
                  </>
                )}
              </div>
              <div className="text-slate-600">
                • <strong>หัก ภาษีซื้อรวม ({vatSummary.periodInputVats.length} ใบ):</strong>{' '}
                <strong className="text-emerald-700">- ฿{fmtMoney(vatSummary.totalInputVat)}</strong>
                {' '}→ <strong>สุทธิ ภ.พ.30 = ฿{fmtMoney(vatSummary.effectiveOutputVat)} − ฿{fmtMoney(vatSummary.totalInputVat)} = ฿{fmtMoney(vatSummary.netVatPayable)}</strong>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form onSubmit={handleAddInputVat} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <h3 className="font-black text-base text-slate-800">+ บันทึกใบกำกับภาษีซื้อ (Input VAT)</h3>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">วันที่ใบกำกับ</label>
                    <input type="date" required value={inputVatForm.date} onChange={(e) => setInputVatForm({ ...inputVatForm, date: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">เลขที่ใบกำกับ *</label>
                    <input type="text" required value={inputVatForm.invoiceNo} onChange={(e) => setInputVatForm({ ...inputVatForm, invoiceNo: e.target.value })} placeholder="IV-2026-..." className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono" />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ชื่อผู้ขาย / ซัพพลายเออร์ *</label>
                  <input type="text" required value={inputVatForm.vendorName} onChange={(e) => setInputVatForm({ ...inputVatForm, vendorName: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Tax ID ผู้ขาย (13 หลัก)</label>
                  <input type="text" maxLength={13} value={inputVatForm.vendorTaxId} onChange={(e) => setInputVatForm({ ...inputVatForm, vendorTaxId: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">รายละเอียดสินค้า/ค่าใช้จ่าย</label>
                  <input type="text" value={inputVatForm.description} onChange={(e) => setInputVatForm({ ...inputVatForm, description: e.target.value })} placeholder="เช่น สั่งซื้อบรรจุภัณฑ์ / เวชภัณฑ์" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">ยอดก่อน VAT (฿) *</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={inputVatForm.beforeVat}
                      onChange={(e) => {
                        const base = e.target.value;
                        const vat = base ? String(Math.round(Number(base) * 0.07 * 100) / 100) : '';
                        setInputVatForm({ ...inputVatForm, beforeVat: base, vatAmount: vat });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-emerald-700 mb-1">ภาษีซื้อ 7% (฿)</label>
                    <input type="number" step="0.01" value={inputVatForm.vatAmount} onChange={(e) => setInputVatForm({ ...inputVatForm, vatAmount: e.target.value })} className="w-full px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-black text-emerald-700" />
                  </div>
                </div>
                <button type="submit" className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black cursor-pointer">
                  + บันทึกภาษีซื้อ
                </button>
              </form>

              <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <h3 className="font-black text-base text-slate-800">รายงานภาษีซื้อรอบนี้ ({vatSummary.periodInputVats.length} รายการ)</h3>
                {vatSummary.periodInputVats.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-10">ยังไม่มีรายการภาษีซื้อ</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 px-2">วันที่ / เลขที่</th>
                          <th className="py-2 px-2">ผู้ขาย</th>
                          <th className="py-2 px-2 text-right">ก่อน VAT</th>
                          <th className="py-2 px-2 text-right">VAT 7%</th>
                          <th className="py-2 px-2 text-right">ลบ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {vatSummary.periodInputVats.map((v) => (
                          <tr key={v.id} className="hover:bg-slate-50">
                            <td className="py-2 px-2">
                              <div className="font-mono font-bold text-slate-800">{v.invoiceNo}</div>
                              <div className="text-[10px] text-slate-400">{v.date}</div>
                            </td>
                            <td className="py-2 px-2">
                              <div className="font-bold">{v.vendorName}</div>
                              <div className="text-[10px] text-slate-400">{v.description}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono">{fmtMoney(v.beforeVat)}</td>
                            <td className="py-2 px-2 text-right font-mono font-black text-emerald-700">{fmtMoney(v.vatAmount)}</td>
                            <td className="py-2 px-2 text-right">
                              <button type="button" onClick={() => deleteDoc(getDocRef('input_vat_records', v.id))} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 4: WHT (ภ.ง.ด.3 / 53 + 50 ทวิ) ================= */}
        {subTab === 'wht' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="text-xs font-bold text-slate-500">รวมหัก ณ ที่จ่าย ภ.ง.ด.3 (บุคคลธรรมดา)</div>
                <div className="text-2xl font-black text-indigo-700 mt-1">฿{fmtMoney(whtSummary.pnd3Total)}</div>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="text-xs font-bold text-slate-500">รวมหัก ณ ที่จ่าย ภ.ง.ด.53 (นิติบุคคล)</div>
                <div className="text-2xl font-black text-purple-700 mt-1">฿{fmtMoney(whtSummary.pnd53Total)}</div>
              </div>
              <div className="bg-amber-50 p-5 rounded-2xl border border-amber-300">
                <div className="text-xs font-bold text-amber-800">ยอดรวมต้องนำส่งกรมสรรพากร</div>
                <div className="text-2xl font-black text-amber-900 mt-1">฿{fmtMoney(whtSummary.totalWht)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form onSubmit={handleAddWht} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <h3 className="font-black text-base text-slate-800">+ บันทึกหัก ณ ที่จ่าย &amp; ออก 50 ทวิ</h3>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">วันที่จ่ายเงิน</label>
                    <input type="date" required value={whtForm.date} onChange={(e) => setWhtForm({ ...whtForm, date: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">ประเภทผู้รับเงิน</label>
                    <select value={whtForm.payeeType} onChange={(e) => setWhtForm({ ...whtForm, payeeType: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold">
                      <option value="individual">บุคคลธรรมดา (ภ.ง.ด.3)</option>
                      <option value="corporate">นิติบุคคล (ภ.ง.ด.53)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ชื่อผู้รับเงิน *</label>
                  <input type="text" required value={whtForm.payeeName} onChange={(e) => setWhtForm({ ...whtForm, payeeName: e.target.value })} placeholder="ชื่อผู้ให้เช่า / ช่าง / บริษัท" className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">เลขผู้เสียภาษีผู้รับเงิน (13 หลัก)</label>
                  <input type="text" maxLength={13} value={whtForm.payeeTaxId} onChange={(e) => setWhtForm({ ...whtForm, payeeTaxId: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ประเภทเงินได้ &amp; อัตราหัก</label>
                  <select
                    value={whtForm.presetIdx}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      const p = WHT_PRESETS[idx];
                      setWhtForm({ ...whtForm, presetIdx: idx, incomeDesc: p.label, whtRate: p.rate });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    {WHT_PRESETS.map((p, idx) => (
                      <option key={idx} value={idx}>{p.label}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">ยอดเงินที่จ่าย (฿) *</label>
                    <input type="number" step="0.01" required value={whtForm.grossAmount} onChange={(e) => setWhtForm({ ...whtForm, grossAmount: e.target.value })} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-amber-700 mb-1">ภาษีหัก ({whtForm.whtRate}%)</label>
                    <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-xs font-black text-amber-800">
                      ฿{fmtMoney(Number(whtForm.grossAmount || 0) * (Number(whtForm.whtRate || 0) / 100))}
                    </div>
                  </div>
                </div>
                <button type="submit" className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer">
                  + บันทึกหัก ณ ที่จ่าย
                </button>
              </form>

              <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
                <h3 className="font-black text-base text-slate-800">รายการหัก ณ ที่จ่ายรอบนี้ ({whtSummary.periodWht.length})</h3>
                {whtSummary.periodWht.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-10">ยังไม่มีรายการหัก ณ ที่จ่ายในรอบนี้</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 px-2">เลขที่ / แบบ</th>
                          <th className="py-2 px-2">ผู้รับเงิน</th>
                          <th className="py-2 px-2 text-right">ยอดจ่าย</th>
                          <th className="py-2 px-2 text-right">หัก ณ ที่จ่าย</th>
                          <th className="py-2 px-2 text-right">50 ทวิ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {whtSummary.periodWht.map((w) => (
                          <tr key={w.id} className="hover:bg-slate-50">
                            <td className="py-2 px-2">
                              <div className="font-mono font-bold text-slate-800">{w.certNo}</div>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">{w.formType}</span>
                            </td>
                            <td className="py-2 px-2">
                              <div className="font-bold">{w.payeeName}</div>
                              <div className="text-[10px] text-slate-400">{w.incomeDesc}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono">{fmtMoney(w.grossAmount)}</td>
                            <td className="py-2 px-2 text-right font-mono font-black text-amber-700">
                              {fmtMoney(w.whtAmount)} ({w.whtRate}%)
                            </td>
                            <td className="py-2 px-2 text-right whitespace-nowrap space-x-1">
                              <button
                                type="button"
                                onClick={() => handlePrint50Tawi(w)}
                                className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer size={12} /> 50 ทวิ
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteDoc(getDocRef('wht_records', w.id))}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer"
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 5: TAX PROFILE SETTINGS ================= */}
        {subTab === 'settings' && (
          <form onSubmit={handleSaveProfile} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs max-w-3xl space-y-5">
            <h3 className="font-black text-lg text-slate-800 flex items-center gap-2">
              <Building2 size={18} className="text-indigo-600" /> ตั้งค่าข้อมูลกิจการและสถานะทางภาษี
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ประเภทกิจการ</label>
                <select
                  value={taxProfile.entityType}
                  onChange={(e) => setTaxProfile({ ...taxProfile, entityType: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                >
                  <option value="individual">บุคคลธรรมดา (ภ.ง.ด.90 / ภ.ง.ด.94)</option>
                  <option value="corporate">นิติบุคคล บริษัท/หจก. SME (ภ.ง.ด.50 / ภ.ง.ด.51)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">สถานะภาษีมูลค่าเพิ่ม (VAT 7%)</label>
                <select
                  value={taxProfile.isVatRegistered ? 'yes' : 'no'}
                  onChange={(e) => setTaxProfile({ ...taxProfile, isVatRegistered: e.target.value === 'yes' })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                >
                  <option value="no">ยังไม่จดทะเบียน VAT (ออกใบเสร็จรับเงิน)</option>
                  <option value="yes">จดทะเบียน VAT 7% แล้ว (ออกใบกำกับภาษีเต็มรูป)</option>
                </select>
              </div>
            </div>

            {taxProfile.isVatRegistered && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-emerald-50/60 p-4 rounded-2xl border border-emerald-200">
                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">วิธีคำนวณ VAT จากราคาขาย</label>
                  <select
                    value={taxProfile.vatMode}
                    onChange={(e) => setTaxProfile({ ...taxProfile, vatMode: e.target.value })}
                    className="w-full px-3.5 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-bold"
                  >
                    <option value="inclusive">ราคาขายรวม VAT 7% แล้ว (VAT Inclusive — แนะนำ)</option>
                    <option value="exclusive">ราคาขายยังไม่รวม VAT (บวกเพิ่ม 7%)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">อัตรา VAT (%)</label>
                  <input
                    type="number"
                    value={taxProfile.vatRate}
                    onChange={(e) => setTaxProfile({ ...taxProfile, vatRate: Number(e.target.value) })}
                    className="w-full px-3.5 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อกิจการ / บริษัท (แสดงบนหัวเอกสาร)</label>
                <input
                  type="text"
                  value={taxProfile.businessName}
                  onChange={(e) => setTaxProfile({ ...taxProfile, businessName: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">เลขประจำตัวผู้เสียภาษี 13 หลัก</label>
                <input
                  type="text"
                  maxLength={13}
                  value={taxProfile.taxId}
                  onChange={(e) => setTaxProfile({ ...taxProfile, taxId: e.target.value })}
                  placeholder="01055XXXXXXXX"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ชื่อสาขา</label>
                <input
                  type="text"
                  value={taxProfile.branchName}
                  onChange={(e) => setTaxProfile({ ...taxProfile, branchName: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  value={taxProfile.phone}
                  onChange={(e) => setTaxProfile({ ...taxProfile, phone: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">ที่อยู่จดทะเบียนกิจการ</label>
              <textarea
                rows={2}
                value={taxProfile.address}
                onChange={(e) => setTaxProfile({ ...taxProfile, address: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-black shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Save size={16} /> บันทึกตั้งค่ากิจการ &amp; ภาษี
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

