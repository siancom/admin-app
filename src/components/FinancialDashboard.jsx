import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart3, Calendar, Printer, Store, DollarSign, Banknote, Smartphone, Clock, FileText,
  Target, Image as ImageIcon, Check, X, Eye, ListChecks, Wallet, CheckCircle, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Trash2, History as HistoryIcon,
  Users, Package, Zap, Wifi, Home, Coffee, MoreHorizontal, Droplets, Camera, Info, Calculator, Download,
  ArrowDownToLine, ArrowUpFromLine, Landmark, CreditCard, PieChart, Coins, Building, Edit2
} from 'lucide-react';
import { parseNumber, getLocalYYYYMMDD, normalizeBranchName, parseThaiDate } from '../utils/parse';
import { computeOwnerCostPrice } from '../utils/priceUtils';
import { getOrderStatus } from '../utils/dateUtils';
import { calculateEmployeeMonthlyPayroll } from '../utils/payrollUtils';
import { getFuzzyKey } from '../utils/fuzzy';
import { db, storage } from '../config/firebase';
import { doc, setDoc, updateDoc, deleteDoc, deleteField, collection, serverTimestamp } from 'firebase/firestore';
import ModalWrapper from './ModalWrapper';
import MonthlyEodPrintModal from './MonthlyEodPrintModal';
import DailyReportPrintModal from './DailyReportPrintModal';

const TREASURY_CATEGORIES = new Set([
  'เงินทุนตั้งต้น',
  'รับเงินกู้ยืม',
  'จ่ายคืนเงินกู้',
  'จ่ายเงินปันผล',
  'ถอนเงินส่วนตัว',
  'บัญชีธนาคาร',
  'ทรัพย์สินอื่นๆ',
  'ทองคำ',
  'เงินสด'
]);

const isTreasuryRecord = (e) => e?.type === 'treasury' || TREASURY_CATEGORIES.has(e?.category);

const toValidDate = (val) => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?.seconds === 'number') {
    const d = new Date(val.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (trimmed.includes('T')) {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) return d;
    }
    const parsed = parseThaiDate(trimmed);
    if (parsed) return parsed;
    const fallback = new Date(trimmed);
    return isNaN(fallback.getTime()) ? null : fallback;
  }
  return null;
};

// Helper to get local date string YYYY-MM-DD
const getLocalDateStr = (dateVal) => {
  if (dateVal === undefined || dateVal === null || dateVal === '') {
    return getLocalYYYYMMDD(new Date());
  }
  const d = toValidDate(dateVal);
  return d ? getLocalYYYYMMDD(d) : '';
};

const extractIsoDate = (val) => {
  if (!val) return '';
  const d = toValidDate(val);
  return d ? getLocalYYYYMMDD(d) : '';
};

// Helper function to extract correct ISO date from EOD records
const getIsoDate = (d) => {
  if (!d) return '';
  if (d.date) {
    const parsed = parseThaiDate(d.date);
    if (parsed) return getLocalYYYYMMDD(parsed);
    const iso = extractIsoDate(d.date);
    if (iso) return iso;
  }
  return extractIsoDate(d.createdAt);
};

const getOrderIsoDate = (o) => {
  if (!o) return '';
  return (
    extractIsoDate(o.createdAt) ||
    extractIsoDate(o.date) ||
    extractIsoDate(o['วันที่']) ||
    ''
  );
};

const UNPAID_ORDER_STATUSES = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ', 'รอประเมินราคา', 'ยกเลิก', 'cancelled'];

const isOrderCompletedForRevenue = (o) => {
  if (!o || o.isCancelled || o.source === 'POS_Parked' || o.mergedIntoPosOrderNo) return false;
  const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
  const isPO = o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า');
  const isStoreUse = o.transactionType === 'store_use' || (o.courseName || '').includes('[เบิกใช้');
  if (isReq || isPO || isStoreUse) return false;
  const rawStatus = String(getFuzzyKey(o, ['status', 'สถานะ']) || '').trim();
  if (rawStatus && UNPAID_ORDER_STATUSES.some(s => rawStatus.toLowerCase().includes(s.toLowerCase()))) return false;
  if (o.source === 'POS') return true;
  if (!rawStatus) return true;
  return getOrderStatus(o) === 'อนุมัติแล้ว';
};

const isShopeeOrder = (o) =>
  o?.source === 'SHOPEE' || String(o?.orderChannel || '').toLowerCase() === 'shopee';

const getOrderPendingCod = (o) => {
  if (!o || isShopeeOrder(o)) return 0;
  const rawPrice = parseNumber(o?.price ?? o?.totalPrice ?? 0);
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
    if (lower.includes('cod') || lower.includes('ค้าง') || lower.includes('ปลายทาง') || o.isCod || o.paymentGateway === 'cod') {
      return rawPrice;
    }
  }
  return 0;
};

const getEffectiveOrderPrice = (o) => {
  if (isShopeeOrder(o) && o?.shopeeNetReceived !== undefined && o?.shopeeNetReceived !== '') {
    return parseNumber(o.shopeeNetReceived);
  }
  const rawPrice = parseNumber(o?.price ?? o?.totalPrice ?? 0);
  const creditPaid = parseNumber(o?.splitPayment?.credit || o?.creditPaidAmount || 0);
  const pendingCod = getOrderPendingCod(o);
  if (creditPaid + pendingCod >= rawPrice && rawPrice > 0) return 0;
  return Math.max(0, rawPrice - creditPaid - pendingCod);
};

export const isExpensePaid = (e) => {
  if (!e) return false;
  const status = String(e.status || e.paymentStatus || '').trim().toLowerCase();
  if (status === 'ยังไม่จ่าย' || status === 'unpaid' || status === 'รอจ่าย' || status === 'ค้างจ่าย' || status === 'pending') {
    return false;
  }
  return true;
};

const matchesBranchFilter = (recordBranch, selectedBranch) => {
  if (!selectedBranch || selectedBranch === 'ทั้งหมด') return true;
  return normalizeBranchName(recordBranch) === normalizeBranchName(selectedBranch);
};

// รายรับที่มาจากใบส่งยอดเท่านั้น (ไม่มีบิล POS): ยอดโอนที่เจ้าของกรอกเอง + ส่วนต่างเงินสด
// (difference = เงินสดที่นับได้จริง − เงินสดที่ระบบคาดจากบิล POS)
// นับเฉพาะใบส่งยอดรูปแบบใหม่ที่มีฟิลด์ manualTransfer เพื่อไม่ให้กระทบข้อมูลเก่า
const getEodExtraSales = (d) => {
    if (!d || d.manualTransfer === undefined) return 0;
    return parseNumber(d.manualTransfer || 0) + parseNumber(d.difference || 0);
};

const FIXED_COST_CATEGORIES = ['เงินเดือนพนักงาน', 'ค่าน้ำ', 'ค่าไฟ', 'ค่าอินเทอร์เน็ต', 'ค่าเช่าที่'];
const EXPENSE_COLORS = {
  'เงินเดือนพนักงาน': '#f43f5e',
  'สั่งซื้อสินค้าจากศูนย์ใหญ่': '#eab308',
  'ค่าน้ำ': '#0ea5e9',
  'ค่าไฟ': '#f59e0b',
  'ค่าอินเทอร์เน็ต': '#8b5cf6',
  'ค่าเช่าที่': '#14b8a6',
  'ค่าอุปกรณ์/เบิกจิปาถะ': '#a8a29e',
  'อื่นๆ': '#94a3b8'
};

const DonutChart = ({ data, size = 160, strokeWidth = 24 }) => {
  const center = size / 2;
  const radius = center - strokeWidth / 2;
  const circumference = 2 * Math.PI * radius;
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (total === 0) return <div className="text-slate-400 text-sm py-8 text-center w-full">ไม่มีข้อมูลค่าใช้จ่าย</div>;

  let currentOffset = 0;
  return (
    <div style={{ width: size, height: size }} className="relative flex items-center justify-center shrink-0">
      <svg width={size} height={size} className="transform -rotate-90">
        {data.map((item, index) => {
          if (item.value === 0) return null;
          const fraction = item.value / total;
          const strokeDasharray = `${fraction * circumference} ${circumference}`;
          const strokeDashoffset = -currentOffset;
          currentOffset += fraction * circumference;
          
          return (
            <circle
              key={index}
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke={item.color}
              strokeWidth={strokeWidth}
              strokeDasharray={strokeDasharray}
              strokeDashoffset={strokeDashoffset}
              className={`transition-all duration-500 ${item.onClick ? 'cursor-pointer hover:opacity-80' : ''}`}
              onClick={item.onClick}
              title={`${item.label}: ฿${item.value.toLocaleString()}`}
            />
          );
        })}
      </svg>
      <div className="absolute flex flex-col items-center justify-center text-center">
        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wide">รวม</span>
        <span className="text-sm font-black text-slate-800">฿{total.toLocaleString()}</span>
      </div>
    </div>
  );
};

export default function FinancialDashboard({ orders = [], dailySales = [], appSettings = {}, branches = [], expenses = [], employees = [], histories = [], serviceLogs = [], advancePayments = [], courses = [], attendance = [], leaves = [], masterCourses = [] }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [filterDate, setFilterDate] = useState(getLocalDateStr());
  const [filterMode, setFilterMode] = useState('day'); // 'day' or 'month'
  const [filterBranch, setFilterBranch] = useState('ทั้งหมด');
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [selectedDayStr, setSelectedDayStr] = useState(getLocalDateStr());

  const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: '', message: '', onConfirm: null });
  const [promptModal, setPromptModal] = useState({ isOpen: false, title: '', defaultValue: '', placeholder: '', onConfirm: null, type: 'text' });

  // Helper to show confirm
  const showConfirm = (title, message, onConfirm) => {
     setConfirmModal({ isOpen: true, title, message, onConfirm });
  };
  
  // Helper to show prompt
  const showPrompt = (title, defaultValue, placeholder, onConfirm, type = 'text') => {
     setPromptModal({ isOpen: true, title, defaultValue, placeholder, onConfirm, type });
  };
  const targetBranches = branches.map(b => b.name || b.id).filter(b => b && b !== 'ทั้งหมด');
  if (targetBranches.length === 0) targetBranches.push('สำนักงานใหญ่');

  const [targetInput, setTargetInput] = useState('');
  const [courseTargetInput, setCourseTargetInput] = useState('');
  const [productTargetInput, setProductTargetInput] = useState('');
  const [targetBranch, setTargetBranch] = useState(() => targetBranches[0] || 'สำนักงานใหญ่');

  useEffect(() => {
    if (targetBranches.length > 0 && !targetBranches.includes(targetBranch)) {
      setTargetBranch(targetBranches[0]);
    }
  }, [targetBranches, targetBranch]);
  const [targetProfit, setTargetProfit] = useState(100000);
  const [showFormula, setShowFormula] = useState(false);
  const [showSimulatorModal, setShowSimulatorModal] = useState(false);
  const [simMode, setSimMode] = useState('profit');
  const [simCourseSales, setSimCourseSales] = useState(150000);
  const [simProductSales, setSimProductSales] = useState(50000);
  const [simCourseCostPct, setSimCourseCostPct] = useState(15);
  const [simProductCostPct, setSimProductCostPct] = useState(40);
  const [simOpex, setSimOpex] = useState(100000);
  const [simMargin, setSimMargin] = useState(70);
  const [simTargetProfit, setSimTargetProfit] = useState(50000);
  const [budgetInput, setBudgetInput] = useState('');
  const [isSavingTarget, setIsSavingTarget] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [selectedPaymentCourse, setSelectedPaymentCourse] = useState(null);
  const [expenseForm, setExpenseForm] = useState({ date: getLocalDateStr(), category: 'เงินเดือนพนักงาน', amount: '', note: '', branch: 'ทั้งหมด', status: 'จ่ายแล้ว', receiptFile: null, receiptPreview: null });
  const [treasuryForm, setTreasuryForm] = useState({ amount: '', category: 'เงินทุนตั้งต้น', date: getLocalDateStr(), note: '', branch: 'สำนักงานใหญ่', bankName: '', bankAccountName: '' });
  const [showTreasuryHistory, setShowTreasuryHistory] = useState(null);
  const [isTreasurySummaryOpen, setIsTreasurySummaryOpen] = useState(false);
  const [editingTreasuryId, setEditingTreasuryId] = useState(null);
  const [editTreasuryForm, setEditTreasuryForm] = useState({});
  const expenseCategories = ['เงินเดือนพนักงาน', 'สั่งซื้อสินค้าจากศูนย์ใหญ่', 'ค่าน้ำ', 'ค่าไฟ', 'ค่าอินเทอร์เน็ต', 'ค่าเช่าที่', 'ค่าอุปกรณ์/เบิกจิปาถะ', 'อื่นๆ'];
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [showMonthlyPrintModal, setShowMonthlyPrintModal] = useState(false);
  const [showDailyPrintModal, setShowDailyPrintModal] = useState(false);
  const [selectedExpenseCategory, setSelectedExpenseCategory] = useState(null); // { branch: string, category: string }
  const [viewingPO, setViewingPO] = useState(null); // the order object to view

  const branchOptions = ['ทั้งหมด', ...branches.map(b => b.name || b.id)];

  const opexExpenses = useMemo(() => expenses.filter(e => !isTreasuryRecord(e) && isExpensePaid(e)), [expenses]);

  const expenseDataByBranch = useMemo(() => {
    const currentMonthPrefix = getLocalYYYYMMDD(new Date()).substring(0, 7);
    const currentMonthExpenses = opexExpenses.filter(e => {
       const iso = extractIsoDate(e.date);
       return Boolean(iso && iso.startsWith(currentMonthPrefix));
    });

    const branchMap = {};
    currentMonthExpenses.forEach(e => {
       const b = e.branch || 'ไม่ระบุ';
       const amt = parseNumber(e.amount);
       if (!branchMap[b]) branchMap[b] = { total: 0, fixedTotal: 0, varTotal: 0, categories: {} };
       branchMap[b].total += amt;
       if (FIXED_COST_CATEGORIES.includes(e.category)) {
          branchMap[b].fixedTotal += amt;
       } else {
          branchMap[b].varTotal += amt;
       }
       if (!branchMap[b].categories[e.category]) branchMap[b].categories[e.category] = 0;
       branchMap[b].categories[e.category] += amt;
    });

    return Object.entries(branchMap).map(([branchName, data]) => {
       const chartData = Object.entries(data.categories).map(([cat, val]) => ({
           label: cat,
           value: val,
           color: EXPENSE_COLORS[cat] || '#cbd5e1',
           onClick: () => setSelectedExpenseCategory({ branch: branchName, category: cat })
       })).sort((a,b) => b.value - a.value);

       return {
           branchName,
           total: data.total,
           fixedTotal: data.fixedTotal,
           varTotal: data.varTotal,
           chartData
       };
    }).sort((a,b) => b.total - a.total);
  }, [opexExpenses]);

  useEffect(() => {
    const cleanBranch = String(targetBranch || '').replace('สาขา', '').trim();
    const altBranch = String(targetBranch || '').startsWith('สาขา') ? cleanBranch : `สาขา${cleanBranch}`;
    const firstClean = String(targetBranches[0] || '').replace('สาขา', '').trim();
    const isFirstBranch = cleanBranch && cleanBranch === firstClean;
    const hasHQBranch = targetBranches.includes('สำนักงานใหญ่');

    const resolveTargetVal = (mapObj) => {
      if (!mapObj) return '';
      if (isFirstBranch && !hasHQBranch && mapObj['สำนักงานใหญ่']) {
        return mapObj['สำนักงานใหญ่'];
      }
      if (mapObj[targetBranch]) return mapObj[targetBranch];
      if (mapObj[altBranch]) return mapObj[altBranch];
      if (mapObj[cleanBranch]) return mapObj[cleanBranch];
      return '';
    };

    setTargetInput(resolveTargetVal(appSettings?.branchTargets));
    setCourseTargetInput(resolveTargetVal(appSettings?.courseTargets));
    setProductTargetInput(resolveTargetVal(appSettings?.productTargets));
    setBudgetInput(resolveTargetVal(appSettings?.branchBudgets));
  }, [appSettings, targetBranch, targetBranches.join(',')]);

  // Helper to parse payment method string back to numbers
  const parsePaymentStr = (str) => {
    let cash = 0, transfer = 0, cod = 0;
    if (!str) return { cash, transfer, cod };
    if (str === 'ฟรี/ส่วนลดเต็มจำนวน') return { cash, transfer, cod };
    const parts = str.split(', ');
    parts.forEach(p => {
      if (p.startsWith('เงินสด:')) cash = parseNumber(p.replace('เงินสด:', ''));
      if (p.startsWith('โอนเงิน:')) transfer = parseNumber(p.replace('โอนเงิน:', ''));
      if (p.startsWith('ค้าง/COD:')) cod = parseNumber(p.replace('ค้าง/COD:', ''));
    });
    return { cash, transfer, cod };
  };

  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      if (!isOrderCompletedForRevenue(o)) return false;
      if (!matchesBranchFilter(o.branch, filterBranch)) return false;
      if (filterDate) {
        const orderIso = getOrderIsoDate(o);
        let isSame = false;
        if (!orderIso) {
          isSame = false;
        } else if (filterMode === 'month') {
          isSame = orderIso.startsWith(filterDate.substring(0, 7));
        } else {
          isSame = orderIso === filterDate;
        }
        if (!isSame) return false;
      }
      return true;
    }).sort((a, b) => {
      const tA = toValidDate(a.createdAt || a.date || a['วันที่'])?.getTime() || 0;
      const tB = toValidDate(b.createdAt || b.date || b['วันที่'])?.getTime() || 0;
      return tB - tA;
    });
  }, [orders, filterDate, filterBranch, filterMode]);

  const stats = useMemo(() => {
    let totalSales = 0, totalExpense = 0, totalOPEX = 0, totalNet = 0, totalCOGS = 0;
    let totalCourseCOGS = 0, totalProductCOGS = 0;
    let totalCash = 0, totalTransfer = 0, totalCod = 0, totalOnline = 0;
    let totalSubmitted = 0, totalUnsubmitted = 0;
    let unsubmittedSalesByDateBranch = {};
    let productSales = {};
    let count = 0;
    
    const submittedEodKeys = new Set();
    dailySales.forEach(d => {
      const isoDate = getIsoDate(d);
      const normBranch = normalizeBranchName(d.branch || 'สำนักงานใหญ่');
      if (isoDate && normBranch) {
        submittedEodKeys.add(`${isoDate}__${normBranch}`);
      }
    });
    
    filteredOrders.forEach(o => {
      const p = getEffectiveOrderPrice(o);
      
      const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
      const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
      const isPO = o.transactionType === 'owner_purchase' || isOldPO;
      
      if (isReq) return;

      if (isPO) {
        totalExpense += p;
      } else {
        // Subtract debt_payment and credit used from totalSales to prevent double counting
        let debtPaymentAmt = 0;
        if (o.cartItems && Array.isArray(o.cartItems)) {
            o.cartItems.forEach(item => {
                if (item.type === 'debt_payment') {
                    debtPaymentAmt += (parseNumber(item.price) * parseNumber(item.qty || 1));
                }
            });
        }
        const creditAmt = parseNumber(o.splitPayment?.credit || 0);
        totalSales += Math.max(0, p - debtPaymentAmt - creditAmt);
        
        let cCogs = 0;
        let pCogs = 0;
        
        if (o.courseCost !== undefined && o.productCost !== undefined) {
           cCogs = parseNumber(o.courseCost);
           pCogs = parseNumber(o.productCost);
        } else if (o.cartItems && Array.isArray(o.cartItems)) {
           o.cartItems.forEach(item => {
               if (item.actionType === 'owner_purchase' || item.actionType === 'branch_requisition' || item.type === 'usage' || item.type === 'debt_payment') return;
               if (item.type === 'course') {
                   cCogs += (parseNumber(item.price) * parseNumber(item.qty)) * 0.15;
               } else if (item.type === 'product' && item.originalItem) {
                   pCogs += computeOwnerCostPrice(item.originalItem) * parseNumber(item.qty);
               }
           });
        } else {
           pCogs = parseNumber(o.totalCost || 0);
        }
        
        totalCourseCOGS += cCogs;
        totalProductCOGS += pCogs;
        totalCOGS += (cCogs + pCogs);
        count++;
        
        const oIsoDate = getOrderIsoDate(o);
        const oBranch = o.branch || 'สำนักงานใหญ่';
        const oNormBranch = normalizeBranchName(oBranch) || 'สำนักงานใหญ่';
        const eodKey = oIsoDate ? `${oIsoDate}__${oNormBranch}` : '';
        if (eodKey && submittedEodKeys.has(eodKey)) {
          totalSubmitted += p;
        } else {
          totalUnsubmitted += p;
          if (eodKey) {
            if (!unsubmittedSalesByDateBranch[eodKey]) {
              unsubmittedSalesByDateBranch[eodKey] = { total: 0, branchLabel: oBranch };
            }
            unsubmittedSalesByDateBranch[eodKey].total += p;
          }
        }
        
        const parsed = parsePaymentStr(o.paymentMethod);
        if (parsed.cash === 0 && parsed.transfer === 0 && parsed.cod === 0 && o.paymentMethod && !o.paymentMethod.includes(':') && p > 0) {
            if (o.paymentMethod === 'เงินสด') totalCash += p;
            else if (o.paymentMethod === 'โอนเงิน' || o.paymentMethod === 'ช้อปปี้') totalTransfer += p; // Count Shopee as transfer visually
            else if (o.paymentMethod === 'บัตรเครดิต' || o.paymentMethod === 'ค้าง/COD') totalCod += p;
        } else {
            totalCash += parsed.cash;
            totalTransfer += parsed.transfer;
            totalCod += parsed.cod;
        }
        
        if ((o.orderChannel && o.orderChannel !== 'instore') || isShopeeOrder(o)) {
            totalOnline += p;
        }
        
        // Aggregate product sales
        if (o.cartItems && Array.isArray(o.cartItems) && o.cartItems.length > 0) {
             o.cartItems.forEach(item => {
                 if (item.type !== 'usage' && item.type !== 'debt_payment' && item.actionType !== 'owner_purchase' && item.actionType !== 'branch_requisition') {
                     const pName = item.name || 'ไม่ระบุชื่อสินค้า';
                     if (!productSales[pName]) productSales[pName] = { qty: 0, revenue: 0 };
                     productSales[pName].qty += Number(item.qty) || 1;
                     productSales[pName].revenue += (parseNumber(item.price) * (Number(item.qty) || 1));
                 }
             });
        } else if (o.courseName) {
             const courses = o.courseName.split(',').map(c => c.trim());
             courses.forEach(cName => {
                 if (cName && !cName.includes('[ซื้อเข้า') && !cName.includes('[เบิกจาก')) {
                     let qty = 1;
                     let name = cName;
                     const match = cName.match(/^(\d+)\s*x\s*(.+)$/);
                     if (match) {
                         qty = parseInt(match[1]);
                         name = match[2];
                     }
                     if (!productSales[name]) productSales[name] = { qty: 0, revenue: 0 };
                     productSales[name].qty += qty;
                     if (courses.length === 1) {
                         productSales[name].revenue += p;
                     }
                 }
             });
        }
      }
    });

    // Add OPEX from operating expenses only (exclude treasury records)
    const filteredExpenses = opexExpenses.filter(e => {
       let isSame = false;
       const eIso = extractIsoDate(e.date);
       if (!filterDate) {
         isSame = true;
       } else if (filterMode === 'month') {
         isSame = Boolean(eIso && eIso.startsWith(filterDate.substring(0, 7)));
       } else {
         isSame = eIso === filterDate;
       }
       const isSameBranch = matchesBranchFilter(e.branch, filterBranch);
       return isSame && isSameBranch;
    });
    
    filteredExpenses.forEach(e => {
       totalOPEX += parseNumber(e.amount);
    });
    
    let totalDeposit = 0;
    const filteredDailySales = dailySales.filter(d => {
       let isSame = false;
       const isoDate = getIsoDate(d);
       if (!filterDate) {
         isSame = true;
       } else if (filterMode === 'month') {
         isSame = Boolean(isoDate && isoDate.startsWith(filterDate.substring(0, 7)));
       } else {
         isSame = isoDate === filterDate;
       }
       const isSameBranch = matchesBranchFilter(d.branch, filterBranch);
       return isSame && isSameBranch;
    });
    let depositDetails = [];
    let confirmedDeposit = 0;
    let totalEodExtraSales = 0;
    filteredDailySales.forEach(d => {
       totalEodExtraSales += getEodExtraSales(d);
       const amount = parseNumber(d.totalDeposit || d.expectedDeposit || 0);
       totalDeposit += amount;
       if (d.status === 'อนุมัติแล้ว' || d.status === 'รับเงินแล้ว' || d.status === 'ยืนยันแล้ว') {
           confirmedDeposit += amount;
       }
       depositDetails.push({
         id: d.id,
         date: d.date,
         branch: d.branch,
         amount: amount,
         status: d.status || 'รอตรวจสอบ',
         isEstimated: false,
         createdAt: d.createdAt
       });
    });
    
    // Add estimated deposit for unsubmitted days
    let unsubmittedDepositEstimate = 0;
    Object.entries(unsubmittedSalesByDateBranch).forEach(([key, entry]) => {
       const [isoDate, normBranch] = key.split('__');
       if (!isoDate) return;
       const dailyTotal = typeof entry === 'number' ? entry : entry.total;
       const branchLabel = (typeof entry === 'object' && entry.branchLabel) ? entry.branchLabel : normBranch;
       const parsedDisplay = parseThaiDate(isoDate);
       const displayDate = parsedDisplay ? parsedDisplay.toLocaleDateString('th-TH') : isoDate;
       const amount = Math.floor(dailyTotal / 100) * 100;
       unsubmittedDepositEstimate += amount;
       depositDetails.push({
         date: displayDate,
         branch: branchLabel,
         amount: amount,
         status: 'ยังไม่ส่ง EOD',
         isEstimated: true,
         createdAt: `${isoDate}T12:00:00+07:00`
       });
    });
    
    totalDeposit += unsubmittedDepositEstimate;
    depositDetails.sort((a, b) => {
      const tA = toValidDate(a.createdAt || a.date)?.getTime() || 0;
      const tB = toValidDate(b.createdAt || b.date)?.getTime() || 0;
      return tB - tA;
    });
    
    // Sort and get top products
    const productList = Object.entries(productSales).map(([name, data]) => ({ name, qty: data.qty, revenue: data.revenue }));
    
    const topProductsByRevenue = [...productList]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);
      
    const topProductsByQty = [...productList]
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10);
    
    const posSales = totalSales;
    // รายรับจริงมาจากยอดบิลขาย POS ไม่นำยอดส่งยอดมาบวกซ้ำซ้อน
    totalNet = totalSales - totalExpense - totalOPEX - totalCOGS;
    return { 
      totalSales, posSales, totalEodExtraSales, totalExpense, totalOPEX, totalNet, totalCOGS, totalCourseCOGS, totalProductCOGS, totalCash, totalTransfer, totalCod, totalOnline, count, 
      totalDeposit, confirmedDeposit, totalSubmitted, totalUnsubmitted, depositDetails, filteredDailySales, topProductsByRevenue, topProductsByQty,
      filteredOrders
    };
  }, [filteredOrders, opexExpenses, dailySales, filterDate, filterBranch, filterMode]);

  const bannerStats = useMemo(() => {
    let todayCost = 0, todayProfit = 0, todaySales = 0, todayCOGS = 0, todayGrossProfit = 0;
    let todayCourseCOGS = 0, todayProductCOGS = 0;
    let monthCost = 0, monthProfit = 0, monthSales = 0, monthCOGS = 0, monthGrossProfit = 0;
    let monthCourseCOGS = 0, monthProductCOGS = 0;
    
    const targetDateObj = (filterDate && parseThaiDate(filterDate)) || new Date();
    const todayIso = filterDate || getLocalYYYYMMDD(targetDateObj);
    const currentMonthStr = todayIso.substring(0, 7);

    orders.forEach(o => {
      if (!isOrderCompletedForRevenue(o)) return;
      if (!matchesBranchFilter(o.branch, filterBranch)) return;

      const orderIso = getOrderIsoDate(o);
      if (!orderIso) return;
      const isToday = orderIso === todayIso;
      const isThisMonth = orderIso.startsWith(currentMonthStr);
      if (!isToday && !isThisMonth) return;

      const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
      const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
      const isPO = o.transactionType === 'owner_purchase' || isOldPO;
      
      if (isReq) return;

      const p = getEffectiveOrderPrice(o);

      if (isPO) {
        if (isToday) todayCost += p;
        if (isThisMonth) monthCost += p;
      } else {
        let debtPaymentAmt = 0;
        if (o.cartItems && Array.isArray(o.cartItems)) {
            o.cartItems.forEach(item => {
                if (item.type === 'debt_payment') debtPaymentAmt += (parseNumber(item.price) * parseNumber(item.qty || 1));
            });
        }
        const creditAmt = parseNumber(o.splitPayment?.credit || 0);
        const actualSales = Math.max(0, p - debtPaymentAmt - creditAmt);
        if (isToday) todaySales += actualSales;
        if (isThisMonth) monthSales += actualSales;
        
        let cCogs = 0, pCogs = 0;
        if (o.courseCost !== undefined && o.productCost !== undefined) {
           cCogs = parseNumber(o.courseCost);
           pCogs = parseNumber(o.productCost);
        } else if (o.cartItems && Array.isArray(o.cartItems)) {
           o.cartItems.forEach(item => {
               if (item.actionType === 'owner_purchase' || item.actionType === 'branch_requisition' || item.type === 'usage' || item.type === 'debt_payment') return;
               if (item.type === 'course') {
                   cCogs += (parseNumber(item.price) * parseNumber(item.qty)) * 0.15;
               } else if (item.type === 'product' && item.originalItem) {
                   pCogs += computeOwnerCostPrice(item.originalItem) * parseNumber(item.qty);
               }
           });
        } else {
           pCogs = parseNumber(o.totalCost || 0);
        }
        
        const cogs = cCogs + pCogs;
        if (isToday) { 
           todayCost += cogs; todayCOGS += cogs; 
           todayCourseCOGS += cCogs; todayProductCOGS += pCogs;
        }
        if (isThisMonth) { 
           monthCost += cogs; monthCOGS += cogs; 
           monthCourseCOGS += cCogs; monthProductCOGS += pCogs;
        }
      }
    });

    opexExpenses.forEach(e => {
       if (!matchesBranchFilter(e.branch, filterBranch)) return;
       const eIso = extractIsoDate(e.date);
       if (!eIso) return;

       const isToday = eIso === todayIso;
       const isThisMonth = eIso.startsWith(currentMonthStr);
       const p = parseNumber(e.amount);

       if (isToday) todayCost += p;
       if (isThisMonth) monthCost += p;
    });

    // รายรับจริงมาจาก orders/POS เท่านั้น ไม่นำ EOD extra มาบวกทับซ้ำซ้อน
    todayProfit = todaySales - todayCost;
    monthProfit = monthSales - monthCost;
    todayGrossProfit = todaySales - todayCOGS;
    monthGrossProfit = monthSales - monthCOGS;

    return { 
       todayCost, todayProfit, monthCost, monthProfit, todaySales, monthSales, todayGrossProfit, monthGrossProfit, todayCOGS, monthCOGS,
       todayCourseCOGS, todayProductCOGS, monthCourseCOGS, monthProductCOGS
    };
  }, [orders, opexExpenses, dailySales, filterBranch, filterDate]);

  const currentMonthSalesData = useMemo(() => {
    const now = (filterDate && parseThaiDate(filterDate)) || new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const currentMonthStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    
    let dailyData = Array.from({ length: daysInMonth }, (_, i) => ({ day: i + 1, sales: 0 }));
    
    orders.forEach(o => {
      if (!isOrderCompletedForRevenue(o)) return;
      if (!matchesBranchFilter(o.branch, filterBranch)) return;
      
      const orderIso = getOrderIsoDate(o);
      if (orderIso && orderIso.startsWith(currentMonthStr)) {
        const dayIdx = parseInt(orderIso.split('-')[2], 10) - 1;
        const isPO = o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า');
        const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
        if (!isPO && !isReq && dailyData[dayIdx]) {
          const p = getEffectiveOrderPrice(o);
          let debtPaymentAmt = 0;
          if (o.cartItems && Array.isArray(o.cartItems)) {
              o.cartItems.forEach(item => {
                  if (item.type === 'debt_payment') debtPaymentAmt += (parseNumber(item.price) * parseNumber(item.qty || 1));
              });
          }
          const creditAmt = parseNumber(o.splitPayment?.credit || 0);
          dailyData[dayIdx].sales += Math.max(0, p - debtPaymentAmt - creditAmt);
        }
      }
    });

    
    const actualMaxSales = Math.max(...dailyData.map(d => d.sales), 0);
    const maxSales = Math.max(actualMaxSales, 1); // Avoid division by zero
    const totalMonthSales = dailyData.reduce((sum, d) => sum + d.sales, 0);
    return { data: dailyData, maxSales, actualMaxSales, totalMonthSales };
  }, [orders, dailySales, filterBranch, filterDate]);

  const handleUpdateTarget = async () => {
    setIsSavingTarget(true);
    try {
      const cleanBranch = String(targetBranch || '').replace('สาขา', '').trim();
      const altBranch = String(targetBranch || '').startsWith('สาขา') ? cleanBranch : `สาขา${cleanBranch}`;
      const hasHQBranch = targetBranches.includes('สำนักงานใหญ่');
      const cleanupHQ = !hasHQBranch ? { 'สำนักงานใหญ่': deleteField() } : {};

      const currentTargets = appSettings?.branchTargets || {};
      const currentCourseTargets = appSettings?.courseTargets || {};
      const currentProductTargets = appSettings?.productTargets || {};
      const currentBudgets = appSettings?.branchBudgets || {};

      await setDoc(doc(db, 'app_settings', 'financial'), { 
        branchTargets: {
          ...currentTargets,
          [targetBranch]: parseNumber(targetInput),
          [altBranch]: parseNumber(targetInput),
          ...cleanupHQ
        },
        courseTargets: {
          ...currentCourseTargets,
          [targetBranch]: parseNumber(courseTargetInput),
          [altBranch]: parseNumber(courseTargetInput),
          ...cleanupHQ
        },
        productTargets: {
          ...currentProductTargets,
          [targetBranch]: parseNumber(productTargetInput),
          [altBranch]: parseNumber(productTargetInput),
          ...cleanupHQ
        },
        branchBudgets: {
          ...currentBudgets,
          [targetBranch]: parseNumber(budgetInput),
          [altBranch]: parseNumber(budgetInput),
          ...cleanupHQ
        }
      }, { merge: true });
      alert('บันทึกเป้าหมายสำเร็จ');
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการบันทึกเป้าหมาย');
    }
    setIsSavingTarget(false);
  };

  const handleExportCSV = () => {
    try {
      let csvContent = '\uFEFF'; // BOM for Excel UTF-8
      
      // 1. Sales Data
      csvContent += '--- รายรับ (Sales) ---\n';
      csvContent += 'วันที่,สาขา,เลขที่บิล/อ้างอิง,ลูกค้า,ยอดขาย (บาท),ช่องทาง\n';
      filteredOrders.forEach(o => {
         if (o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า') || o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก') || o.transactionType === 'store_use' || (o.courseName || '').includes('[เบิกใช้')) return;
         
         const date = (toValidDate(o.createdAt || o.date || o['วันที่']) || new Date()).toLocaleString('th-TH');
         const branch = o.branch || '-';
         const orderNo = o.orderNo || o.referenceNo || '-';
         const customer = (o.customerName || '').replace(/,/g, ' ') || 'ทั่วไป';
         const price = getEffectiveOrderPrice(o);
         const channel = isShopeeOrder(o) ? 'Shopee/Online' : (o.paymentMethod || 'ไม่ระบุ');
         
         csvContent += `${date},${branch},${orderNo},${customer},${price},${channel}\n`;
      });
      csvContent += '\n';
      
      // 2. Expense Data
      csvContent += '--- รายจ่าย (Expenses & PO) ---\n';
      csvContent += 'วันที่,สาขา,หมวดหมู่,รายละเอียด,ยอดรายจ่าย (บาท)\n';
      
      // PO Expenses
      filteredOrders.forEach(o => {
         const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
         if (o.transactionType === 'owner_purchase' || isOldPO) {
             const date = (toValidDate(o.createdAt || o.date || o['วันที่']) || new Date()).toLocaleString('th-TH');
             const branch = o.branch || '-';
             const desc = (o.courseName || 'สั่งซื้อสินค้า').replace(/,/g, ' ');
             const price = parseNumber(o.price);
             csvContent += `${date},${branch},สั่งซื้อเข้าร้าน (PO),${desc},${price}\n`;
         }
      });
      
      // OPEX Expenses (exclude treasury records)
      opexExpenses.forEach(e => {
         if (!filterDate) return;
         const eIso = extractIsoDate(e.date);
         let isMatch = false;
         if (filterMode === 'month') {
            isMatch = Boolean(eIso && eIso.startsWith(filterDate.substring(0, 7)));
         } else {
            isMatch = eIso === filterDate;
         }
         if (!isMatch) return;
         if (!matchesBranchFilter(e.branch || 'ไม่ระบุ', filterBranch)) return;
         
         const date = (toValidDate(e.date) || new Date()).toLocaleDateString('th-TH');
         const branch = e.branch || 'ไม่ระบุ';
         const cat = e.category || 'อื่นๆ';
         const desc = (e.note || '').replace(/,/g, ' ');
         const amt = parseNumber(e.amount);
         csvContent += `${date},${branch},${cat},${desc},${amt}\n`;
      });
      csvContent += '\n';
      
      // 3. Summary
      csvContent += '--- สรุปยอด (Summary) ---\n';
      csvContent += `รายรับทั้งหมด,${stats.totalSales}\n`;
      csvContent += `ต้นทุนขาย (COGS),${stats.totalCOGS}\n`;
      csvContent += `รายจ่ายสั่งของ (PO),${stats.totalExpense}\n`;
      csvContent += `ค่าใช้จ่ายอื่นๆ (OPEX),${stats.totalOPEX}\n`;
      csvContent += `กำไรสุทธิ (Net Profit),${stats.totalNet}\n`;
      
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `บัญชีคลินิก_${filterMode === 'month' ? filterDate.substring(0,7) : filterDate}_${filterBranch}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการสร้างไฟล์ Excel');
    }
  };


  const payrollSummary = useMemo(() => {
     if (expenseForm.category !== 'เงินเดือนพนักงาน') return null;

     const baseDate = (expenseForm.date && parseThaiDate(expenseForm.date)) || expenseForm.date || new Date();
     const monthPrefix = (getLocalYYYYMMDD(baseDate) || getLocalYYYYMMDD()).substring(0, 7);
     
     let totalBase = 0;
     let totalFood = 0;
     let totalDiligence = 0;
     let totalComm = 0;
     let totalService = 0;
     let totalAdv = 0;
     let totalDebt = 0;
     let totalGross = 0;
     let totalNet = 0;

     // Filter employees by branch
     const branchEmployees = employees.filter(emp => {
        if (!expenseForm.branch || expenseForm.branch === 'ทั้งหมด') return true;
        if (normalizeBranchName(expenseForm.branch) === 'สำนักงานใหญ่') {
          return !emp.branch || normalizeBranchName(emp.branch) === 'สำนักงานใหญ่';
        }
        return normalizeBranchName(emp.branch) === normalizeBranchName(expenseForm.branch);
     });

     branchEmployees.forEach(emp => {
        const p = calculateEmployeeMonthlyPayroll(emp, monthPrefix, {
           histories,
           serviceLogs,
           advancePayments,
           attendance,
           leaves,
           masterCourses,
           courses,
           orders,
           appSettings
        });
        totalBase += p.baseSalary;
        totalComm += p.totalCommission;
        totalService += p.totalServiceFees;
        totalFood += p.totalFoodAllowance;
        totalDiligence += p.diligenceAllowance;
        totalAdv += p.totalAdvances;
        totalDebt += (p.totalPendingDebt || 0);
        totalGross += (p.grossEarnings || 0);
        totalNet += p.totalIncome;
     });

     return { 
        monthPrefix, 
        totalBase, 
        totalComm: totalComm + totalService, 
        totalCommissionOnly: totalComm,
        totalService,
        totalFood, 
        totalDiligence,
        totalAdv, 
        totalDebt,
        totalGross,
        totalNet, 
        branchEmployees 
     };
  }, [expenseForm.category, expenseForm.date, expenseForm.branch, employees, histories, serviceLogs, advancePayments, attendance, leaves, masterCourses, courses, orders]);

  const handleAutoSalary = (emp) => {
    if (expenseForm.category !== 'เงินเดือนพนักงาน') {
      alert("กรุณาเลือกหมวดหมู่ 'เงินเดือนพนักงาน' ก่อนดึงข้อมูล");
      return;
    }
    
    const baseDate = (expenseForm.date && parseThaiDate(expenseForm.date)) || expenseForm.date || new Date();
    const monthPrefix = (getLocalYYYYMMDD(baseDate) || getLocalYYYYMMDD()).substring(0, 7);
    
    const p = calculateEmployeeMonthlyPayroll(emp, monthPrefix, {
      histories,
      serviceLogs,
      advancePayments,
      attendance,
      leaves,
      masterCourses,
      courses,
      orders,
      appSettings
    });
    
    const parts = [
      `รายได้รวมทั้งหมดก่อนหัก ฿${(p.grossEarnings || 0).toLocaleString()}`,
      `ฐาน ฿${p.baseSalary.toLocaleString()}`,
      `คอม ฿${Number(p.totalCommission || 0).toLocaleString()}`,
      `ค่ามือ ฿${p.totalServiceFees.toLocaleString()}`,
      `อาหาร ฿${p.totalFoodAllowance.toLocaleString()}`,
      `เบี้ยขยัน ฿${p.diligenceAllowance.toLocaleString()}`
    ];
    if (p.totalAdvances > 0) parts.push(`หักเบิก -฿${p.totalAdvances.toLocaleString()}`);
    if (p.totalPendingDebt > 0) parts.push(`หักค้างชำระ -฿${p.totalPendingDebt.toLocaleString()}`);
    parts.push(`คงเหลือจ่ายจริง ฿${p.totalIncome.toLocaleString()}`);

    const debugLog = parts.join(' | ');
    
    // 🌟 ยอดจ่ายเงินเดือนต้องเป็นยอดรวมทั้งหมด (ก่อนหัก) ตามที่ระบุ
    setExpenseForm({
       ...expenseForm, 
       amount: p.grossEarnings || p.baseSalary, 
       note: `เงินเดือน ${emp.name} ประจำเดือน ${monthPrefix} | ${debugLog}`
    });
  };


  const handleAddExpense = async () => {
    if (!expenseForm.amount || !expenseForm.category || !expenseForm.date) {
      alert("กรุณากรอกข้อมูลให้ครบถ้วน");
      return;
    }
    setIsSavingExpense(true);
    try {
      const { collection, addDoc } = await import('firebase/firestore');
      const { ref, uploadBytes, getDownloadURL } = await import('firebase/storage');
      
      let receiptUrl = null;
      if (expenseForm.receiptFile) {
         try {
             const fileExt = expenseForm.receiptFile.name.split('.').pop() || 'jpg';
             const fileName = `receipts/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
             const storageRef = ref(storage, fileName);
             await uploadBytes(storageRef, expenseForm.receiptFile);
             receiptUrl = await getDownloadURL(storageRef);
         } catch (uploadErr) {
             console.error("Image upload failed:", uploadErr);
             alert("อัพโหลดรูปภาพไม่สำเร็จ จะบันทึกข้อมูลโดยไม่มีรูปภาพ");
         }
      }
      
      await addDoc(collection(db, 'expenses'), {
        date: expenseForm.date,
        branch: expenseForm.branch,
        category: expenseForm.category,
        amount: parseNumber(expenseForm.amount),
        note: expenseForm.note,
        status: expenseForm.status || 'จ่ายแล้ว',
        paymentStatus: (expenseForm.status || 'จ่ายแล้ว') === 'จ่ายแล้ว' ? 'paid' : 'unpaid',
        receiptUrl: receiptUrl,
        createdAt: new Date().toISOString()
      });
      alert('บันทึกรายจ่ายเรียบร้อย');
      setExpenseForm({ date: expenseForm.date, branch: expenseForm.branch, category: expenseForm.category, amount: '', note: '', status: 'จ่ายแล้ว', receiptFile: null, receiptPreview: null });
    } catch (e) {
      console.error(e);
      alert('เกิดข้อผิดพลาดในการบันทึกรายจ่าย');
    }
    setIsSavingExpense(false);
  };
  
  const handleDeleteExpense = async (id) => {
    if (!window.confirm("ต้องการลบรายจ่ายนี้ใช่หรือไม่?")) return;
    try {
      const { deleteDoc, doc } = await import('firebase/firestore');
      await deleteDoc(doc(db, 'expenses', id));
    } catch (e) {
      console.error(e);
      alert('เกิดข้อผิดพลาดในการลบ');
    }
  };
  
  const handleVerify = async (id, newStatus) => {
    try {
      await updateDoc(doc(db, 'daily_sales', id), { status: newStatus });
      alert('บันทึกสถานะเรียบร้อยแล้ว');
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาด');
    }
  };

  const handleDeleteEod = async (id) => {
    if (!window.confirm("คุณต้องการลบใบส่งยอดนี้ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้")) return;
    try {
      await deleteDoc(doc(db, 'daily_sales', id));
      alert('ลบใบส่งยอดเรียบร้อยแล้ว');
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการลบใบส่งยอด');
    }
  };

  const handleEditDailySalesFloat = async (record) => {
    const currentFloat = String(record.floatCash ?? 0).replace(/,/g, '');
    const val = window.prompt(`แก้ไขเงินทอนตั้งต้น (ประจำวันที่ ${record.date}):`, currentFloat);
    if (val === null) return;
    const cleanVal = val.replace(/,/g, '').trim();
    const numVal = parseFloat(cleanVal);
    if (isNaN(numVal) || numVal < 0) {
      triggerToast('กรุณาระบุจำนวนเงินเป็นตัวเลขที่ถูกต้อง', '', 'error');
      return;
    }

    try {
      const cashSales = parseNumber(record.cashSales || 0);
      const transferSales = parseNumber(record.transferSales || 0);
      const creditSales = parseNumber(record.creditSales || 0);
      const codSales = parseNumber(record.codSales || 0);
      const nonCashSales = transferSales + creditSales + codSales;

      const newExpectedCash = cashSales + numVal;
      const newExpectedTotalSys = newExpectedCash + nonCashSales;
      const newBaseFloat = Math.floor(numVal / 100) * 100;
      const newExpDeposit = Math.floor(newExpectedTotalSys / 100) * 100 - newBaseFloat;
      const newExpNextDayFloat = newExpectedTotalSys - newExpDeposit;
      const newExpRemit = newExpectedCash - newExpNextDayFloat;

      const actualRemitted = (record.remitAmount !== undefined && !isNaN(Number(record.remitAmount)))
        ? Number(record.remitAmount)
        : (record.actualCash !== undefined ? Math.max(0, Number(record.actualCash) - (record.nextDayFloat || 0)) : newExpRemit);

      const newDiff = actualRemitted - newExpRemit;
      const newActualTotalCash = actualRemitted + newExpNextDayFloat;
      const newTotalSysBalance = newActualTotalCash + nonCashSales;
      const newTotalDeposit = Math.floor(newTotalSysBalance / 100) * 100 - newBaseFloat;
      const newNextDayFloat = newTotalSysBalance - newTotalDeposit;

      await updateDoc(doc(db, 'daily_sales', record.id), {
        floatCash: numVal,
        expectedCash: newExpectedCash,
        actualCash: newActualTotalCash,
        remitAmount: actualRemitted,
        difference: newDiff,
        totalDeposit: newTotalDeposit,
        nextDayFloat: newNextDayFloat,
        updatedAt: new Date().toISOString()
      });

      triggerToast(`แก้ไขเงินทอนวันที่ ${record.date} เป็น ฿${numVal.toLocaleString()} เรียบร้อยแล้ว`, '', 'success');
    } catch (e) {
      console.error(e);
      triggerToast('เกิดข้อผิดพลาดในการแก้ไขเงินทอน: ' + e.message, '', 'error');
    }
  };

  const breakEvenAnalysis = useMemo(() => {
    const cleanTarget = normalizeBranchName(targetBranch);
    const isTargetBranch = (bName) => {
      if (targetBranch === 'ทั้งหมด') return bName !== 'none';
      const cleanB = normalizeBranchName(bName);
      return bName === targetBranch || Boolean(cleanTarget && cleanB === cleanTarget);
    };

    const branchData = expenseDataByBranch.find(b => isTargetBranch(b.branchName)) 
      ? expenseDataByBranch.filter(b => isTargetBranch(b.branchName)).reduce((acc, curr) => ({
          fixedTotal: acc.fixedTotal + curr.fixedTotal,
          varTotal: acc.varTotal + curr.varTotal
      }), { fixedTotal: 0, varTotal: 0 }) 
      : { fixedTotal: 0, varTotal: 0 };
      
    const fixedCosts = branchData.fixedTotal;
    const varCosts = branchData.varTotal;
    const totalOpex = fixedCosts + varCosts;
    
    const currentMonthPrefix = getLocalYYYYMMDD(new Date()).substring(0, 7);
    
    let totalSales = 0;
    let totalCogs = 0;
    let courseSalesTotal = 0;
    let productSalesTotal = 0;
    
    orders.forEach(o => {
      if (!isOrderCompletedForRevenue(o)) return;
      if (targetBranch !== 'ทั้งหมด' && !isTargetBranch(o.branch)) return;
      
      const orderIso = getOrderIsoDate(o);
      if (!orderIso || !orderIso.startsWith(currentMonthPrefix)) return;
      
      const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
      const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
      const isPO = o.transactionType === 'owner_purchase' || isOldPO;
      if (isReq || isPO) return;
      
      const p = getEffectiveOrderPrice(o);
      
      let debtPaymentAmt = 0;
      let cSales = 0, pSales = 0;
      
      if (o.cartItems && Array.isArray(o.cartItems)) {
          o.cartItems.forEach(item => {
              if (item.type === 'debt_payment') debtPaymentAmt += (parseNumber(item.price) * parseNumber(item.qty || 1));
              else if (item.type === 'course') cSales += (parseNumber(item.price) * parseNumber(item.qty || 1));
              else if (item.type === 'product') pSales += (parseNumber(item.price) * parseNumber(item.qty || 1));
          });
      }
      
      const creditAmt = parseNumber(o.splitPayment?.credit || 0);
      const actualSales = Math.max(0, p - debtPaymentAmt - creditAmt);
      totalSales += actualSales;
      
      if (cSales === 0 && pSales === 0 && actualSales > 0) {
          cSales = actualSales;
      }
      const totalCP = cSales + pSales;
      if (totalCP > 0) {
          courseSalesTotal += (cSales / totalCP) * actualSales;
          productSalesTotal += (pSales / totalCP) * actualSales;
      }
      
      let cCogs = 0, pCogs = 0;
      if (o.courseCost !== undefined && o.productCost !== undefined) {
         cCogs = parseNumber(o.courseCost);
         pCogs = parseNumber(o.productCost);
      } else if (o.cartItems && Array.isArray(o.cartItems)) {
         o.cartItems.forEach(item => {
             if (item.actionType === 'owner_purchase' || item.actionType === 'branch_requisition' || item.type === 'usage' || item.type === 'debt_payment') return;
             if (item.type === 'course') {
                 cCogs += (parseNumber(item.price) * parseNumber(item.qty)) * 0.15;
             } else if (item.type === 'product' && item.originalItem) {
                 pCogs += computeOwnerCostPrice(item.originalItem) * parseNumber(item.qty);
             }
         });
      } else {
         pCogs = parseNumber(o.totalCost || 0);
      }
      totalCogs += (cCogs + pCogs);
    });
    
    const grossMargin = totalSales > 0 ? ((totalSales - totalCogs) / totalSales) : 0.85; 
    const breakEvenSales = grossMargin > 0 ? (totalOpex / grossMargin) : totalOpex;
    const courseRatio = totalSales > 0 ? (courseSalesTotal / totalSales) : 0.7;
    const productRatio = totalSales > 0 ? (productSalesTotal / totalSales) : 0.3;
    
    return {
      totalOpex,
      grossMarginPercent: (grossMargin * 100).toFixed(1),
      breakEvenSales,
      totalSales,
      courseRatio,
      productRatio
    };
  }, [expenseDataByBranch, targetBranch, orders]);

  return (
    <div className="h-full flex flex-col bg-slate-50 relative">
      
      {/* Custom Confirm Modal */}
      {confirmModal.isOpen && (
         <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95">
               <h3 className="text-xl font-black text-gray-800 mb-2">{confirmModal.title}</h3>
               {confirmModal.message && <p className="text-gray-500 mb-6 whitespace-pre-wrap text-sm leading-relaxed">{confirmModal.message}</p>}
               <div className="flex gap-3">
                  <button onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })} className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl transition-colors">ยกเลิก</button>
                  <button onClick={() => { setConfirmModal({ ...confirmModal, isOpen: false }); if(confirmModal.onConfirm) confirmModal.onConfirm(); }} className="flex-1 py-3 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl transition-colors">ยืนยัน</button>
               </div>
            </div>
         </div>
      )}

      {/* Custom Prompt Modal */}
      {promptModal.isOpen && (
         <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99999] flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95">
               <h3 className="text-xl font-black text-gray-800 mb-4">{promptModal.title}</h3>
               <input 
                  type={promptModal.type === 'number' ? 'text' : promptModal.type} 
                  inputMode={promptModal.type === 'number' ? 'decimal' : 'text'}
                  autoFocus
                  defaultValue={promptModal.defaultValue} 
                  placeholder={promptModal.placeholder}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 font-bold text-gray-800 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 mb-6"
                  id="custom-prompt-input"
                  onKeyDown={e => {
                     if (e.key === 'Enter') {
                        setPromptModal({ ...promptModal, isOpen: false });
                        if(promptModal.onConfirm) promptModal.onConfirm(e.target.value);
                     }
                  }}
               />
               <div className="flex gap-3">
                  <button onClick={() => setPromptModal({ ...promptModal, isOpen: false })} className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl transition-colors">ยกเลิก</button>
                  <button onClick={() => { 
                     const val = document.getElementById('custom-prompt-input').value;
                     setPromptModal({ ...promptModal, isOpen: false }); 
                     if(promptModal.onConfirm) promptModal.onConfirm(val); 
                  }} className="flex-1 py-3 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl transition-colors">บันทึก</button>
               </div>
            </div>
         </div>
      )}

      {/* Header */}
      <div className={`bg-white px-6 py-5 border-b border-slate-200 flex-col md:flex-row gap-4 justify-between items-start md:items-center print:hidden ${(activeTab === 'expenses' || activeTab === 'treasury') ? 'hidden md:flex' : 'flex'}`}>
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <BarChart3 className="text-indigo-600" /> บัญชีการเงิน
          </h1>
          <p className="text-sm text-slate-500 mt-1">สรุปยอดขายและช่องทางการรับเงิน</p>
        </div>
        
        <div className="flex gap-2">
          <button 
            onClick={() => setActiveTab('overview')} 
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${activeTab === 'overview' ? 'bg-indigo-100 text-indigo-700 shadow-inner' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <BarChart3 size={16} /> ภาพรวม
          </button>
          <button 
            onClick={() => setActiveTab('verifications')} 
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${activeTab === 'verifications' ? 'bg-indigo-100 text-indigo-700 shadow-inner' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <ListChecks size={16} /> ตรวจรับยอด
            {dailySales.filter(d => d.status === 'รอตรวจสอบ').length > 0 && (
              <span className="bg-red-500 text-white text-[10px] px-1.5 rounded-full">{dailySales.filter(d => d.status === 'รอตรวจสอบ').length}</span>
            )}
          </button>
          <button 
            onClick={() => setActiveTab('expenses')} 
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${activeTab === 'expenses' ? 'bg-indigo-100 text-indigo-700 shadow-inner' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <DollarSign size={16} /> บันทึกรายจ่าย
          </button>
          <button 
            onClick={() => setActiveTab('pending_payments')} 
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${activeTab === 'pending_payments' ? 'bg-indigo-100 text-indigo-700 shadow-inner' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <Clock size={16} /> จัดการยอดค้างชำระ
          </button>
          <button 
            onClick={() => setActiveTab('treasury')} 
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 ${activeTab === 'treasury' ? 'bg-indigo-100 text-indigo-700 shadow-inner' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <Landmark size={16} /> ทุนและปันผล
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 print:hidden">
        
        {activeTab === 'overview' && (
          <div className="space-y-6">
            
            {/* Monthly Target Setup */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-4 items-end justify-between">
              <div>
                <h3 className="font-bold text-slate-800 flex items-center gap-2 mb-1"><Target size={18} className="text-pink-500" /> เป้ายอดขายรายเดือน</h3>
                <p className="text-sm text-slate-500">ตั้งเป้าหมายยอดขายเพื่อแสดงในระบบ POS (แยกตามสาขา)</p>
              </div>
              <div className="flex flex-wrap gap-2 w-full md:w-auto items-end">
                <select 
                  value={targetBranch}
                  onChange={(e) => setTargetBranch(e.target.value)}
                  className="bg-slate-50 border border-slate-200 px-4 py-2 rounded-xl text-base font-bold outline-none focus:border-indigo-500 flex-1 md:flex-none md:w-40 h-10"
                >
                  {targetBranches.map(b => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <div className="flex flex-col gap-1 w-full md:w-32">
                   <label className="text-[10px] text-slate-500 font-bold ml-1">เป้ารวม</label>
                   <input 
                     type="number" 
                     value={targetInput} 
                     onChange={(e) => setTargetInput(e.target.value)} 
                     placeholder="เป้ารวม"
                     className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-sm font-bold outline-none focus:border-indigo-500 w-full h-10"
                   />
                </div>
                <div className="flex flex-col gap-1 w-full md:w-32">
                   <label className="text-[10px] text-slate-500 font-bold ml-1">เป้าคอร์ส</label>
                   <input 
                     type="number" 
                     value={courseTargetInput} 
                     onChange={(e) => setCourseTargetInput(e.target.value)} 
                     placeholder="เป้าคอร์ส"
                     className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-sm font-bold outline-none focus:border-indigo-500 w-full h-10"
                   />
                </div>
                <div className="flex flex-col gap-1 w-full md:w-32">
                   <label className="text-[10px] text-slate-500 font-bold ml-1">เป้าสินค้า</label>
                   <input 
                     type="number" 
                     value={productTargetInput} 
                     onChange={(e) => setProductTargetInput(e.target.value)} 
                     placeholder="เป้าสินค้า"
                     className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-sm font-bold outline-none focus:border-indigo-500 w-full h-10"
                   />
                </div>
                <div className="flex flex-col gap-1 w-full md:w-32">
                   <label className="text-[10px] text-slate-500 font-bold ml-1">งบรายจ่าย (OPEX)</label>
                   <input 
                     type="number" 
                     value={budgetInput} 
                     onChange={(e) => setBudgetInput(e.target.value)} 
                     placeholder="งบ OPEX"
                     className="bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-sm font-bold outline-none focus:border-indigo-500 w-full h-10"
                   />
                </div>
                <button 
                  onClick={handleUpdateTarget}
                  disabled={isSavingTarget}
                  className="bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold shadow-sm hover:bg-indigo-700 transition-colors w-full md:w-auto h-10 flex items-center justify-center"
                >
                  {isSavingTarget ? 'กำลังบันทึก...' : 'บันทึกเป้า'}
                </button>
              </div>
            </div>

            {/* Break-Even & Profit Analysis */}
            <div className="bg-gradient-to-br from-indigo-50 to-white p-6 rounded-2xl border border-indigo-100 shadow-sm">
               <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <h4 className="font-bold text-indigo-900 flex items-center gap-2"><Target size={18} className="text-indigo-500" /> วิเคราะห์จุดคุ้มทุนและเป้ากำไร (Break-Even & Target Profit)</h4>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setShowSimulatorModal(true)}
                      className="text-xs text-indigo-600 hover:text-indigo-800 flex items-center justify-center gap-1 font-bold bg-indigo-50 px-3 py-1.5 rounded-full border border-indigo-100 transition-colors w-full sm:w-auto"
                    >
                      <Calculator size={14} /> ทดลองคำนวณยอด
                    </button>
                    <button 
                      onClick={() => setShowFormula(!showFormula)}
                      className="text-xs text-indigo-600 hover:text-indigo-800 flex items-center justify-center gap-1 font-bold bg-indigo-50 px-3 py-1.5 rounded-full border border-indigo-100 transition-colors w-full sm:w-auto"
                    >
                      <Info size={14} /> {showFormula ? 'ซ่อนที่มาการคำนวณ' : 'ดูที่มาการคำนวณ'}
                    </button>
                  </div>
               </div>
               
               <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                 <div className="bg-white p-4 rounded-xl border border-slate-100 flex flex-col justify-center">
                    <p className="text-[10px] font-bold text-slate-500 mb-1">รายจ่ายของสาขา (OPEX)</p>
                    <p className="text-lg font-black text-rose-500">฿{breakEvenAnalysis.totalOpex.toLocaleString()}</p>
                 </div>
                 <div className="bg-white p-4 rounded-xl border border-slate-100 flex flex-col justify-center">
                    <p className="text-[10px] font-bold text-slate-500 mb-1">อัตรากำไรขั้นต้น (Gross Margin)</p>
                    <p className="text-lg font-black text-indigo-600">{breakEvenAnalysis.grossMarginPercent}%</p>
                 </div>
                 <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-100 flex flex-col justify-center">
                    <p className="text-[10px] font-bold text-emerald-600 mb-1">ยอดขายขั้นต่ำที่ต้องทำ (คุ้มทุน)</p>
                    <p className="text-xl font-black text-emerald-600">฿{breakEvenAnalysis.breakEvenSales.toLocaleString(undefined, {maximumFractionDigits:0})}</p>
                 </div>
                 <div className="bg-white p-4 rounded-xl border border-indigo-200 flex flex-col justify-center shadow-sm relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-2 opacity-10 pointer-events-none"><Target size={40} className="text-indigo-600 transform translate-x-2 -translate-y-2" /></div>
                    <p className="text-[10px] font-bold text-indigo-500 mb-2">เป้าหมายกำไรสุทธิ (บาท)</p>
                    <div className="flex items-center gap-1">
                      <span className="text-sm font-bold text-slate-400">฿</span>
                      <input 
                        type="number" 
                        value={targetProfit} 
                        onChange={(e) => setTargetProfit(e.target.value)}
                        className="bg-slate-50 w-full text-lg font-black text-indigo-700 outline-none border-b-2 border-indigo-100 focus:border-indigo-500 transition-colors py-1"
                      />
                    </div>
                 </div>
               </div>
               
               {/* Target Profit Result */}
               {(() => {
                 const margin = parseFloat(breakEvenAnalysis.grossMarginPercent) / 100;
                 const requiredSales = margin > 0 ? (breakEvenAnalysis.totalOpex + Number(targetProfit || 0)) / margin : 0;
                 const cTarget = requiredSales * breakEvenAnalysis.courseRatio;
                 const pTarget = requiredSales * breakEvenAnalysis.productRatio;
                 return (
                   <>
                     <div className="bg-indigo-600 text-white p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4">
                       <p className="text-sm font-medium">ยอดขายที่ต้องทำให้ได้ เพื่อให้เหลือกำไร <span className="font-bold text-amber-300">฿{Number(targetProfit || 0).toLocaleString()}</span></p>
                       <p className="text-2xl font-black text-white bg-white/20 px-4 py-2 rounded-lg">฿{requiredSales.toLocaleString(undefined, {maximumFractionDigits:0})}</p>
                     </div>
                     
                     <div className="grid grid-cols-2 gap-4 mt-4">
                        <div className="bg-indigo-50 border border-indigo-100 p-3 rounded-xl flex flex-col items-center text-center">
                           <span className="text-[10px] font-bold text-indigo-500 mb-1">แนะนำตั้งเป้าคอร์ส ({(breakEvenAnalysis.courseRatio * 100).toFixed(0)}%)</span>
                           <span className="text-lg font-black text-indigo-700">฿{cTarget.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                        </div>
                        <div className="bg-indigo-50 border border-indigo-100 p-3 rounded-xl flex flex-col items-center text-center">
                           <span className="text-[10px] font-bold text-indigo-500 mb-1">แนะนำตั้งเป้าสินค้า ({(breakEvenAnalysis.productRatio * 100).toFixed(0)}%)</span>
                           <span className="text-lg font-black text-indigo-700">฿{pTarget.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                        </div>
                     </div>
                     
                     {showFormula && (
                       <div className="mt-4 p-4 bg-white/80 backdrop-blur border border-indigo-100 rounded-xl text-xs text-slate-600 leading-relaxed space-y-2 shadow-inner">
                          <p className="font-bold text-indigo-800 mb-1 text-sm flex items-center gap-1"><Info size={14}/> ที่มาของสูตรและการคำนวณ:</p>
                          <p><strong>1. อัตรากำไรขั้นต้น ({breakEvenAnalysis.grossMarginPercent}%):</strong> คำนวณจาก <code>(ยอดขาย - ต้นทุนสินค้า/คอร์ส) / ยอดขาย</code> ของเดือนนี้ (ยอดขายทุกๆ 100 บาท จะเหลือกำไรหลังหักต้นทุนสินค้า {breakEvenAnalysis.grossMarginPercent} บาท)</p>
                          <p><strong>2. จุดคุ้มทุน (฿{breakEvenAnalysis.breakEvenSales.toLocaleString(undefined, {maximumFractionDigits:0})}):</strong> คือยอดขายที่หักต้นทุนสินค้าแล้ว <u className="font-bold text-emerald-600">เพียงพอจ่ายรายจ่าย OPEX พอดี</u> (ไม่ขาดทุน ไม่กำไร) คำนวณจาก <code>รายจ่าย OPEX (฿{breakEvenAnalysis.totalOpex.toLocaleString()}) ÷ อัตรากำไรขั้นต้น ({breakEvenAnalysis.grossMarginPercent}%)</code></p>
                          <p><strong>3. เป้ากำไรสุทธิ:</strong> หากต้องการกำไรสุทธิ ฿{Number(targetProfit || 0).toLocaleString()} ต้องเอากำไรเป้าหมายไปบวกกับรายจ่าย OPEX คำนวณจาก <code>(รายจ่าย OPEX + เป้าหมายกำไร) ÷ อัตรากำไรขั้นต้น</code> <br/> = <code>(฿{breakEvenAnalysis.totalOpex.toLocaleString()} + ฿{Number(targetProfit || 0).toLocaleString()}) ÷ {(breakEvenAnalysis.grossMarginPercent / 100).toFixed(4)}</code> = <strong className="text-indigo-600 text-sm">฿{requiredSales.toLocaleString(undefined, {maximumFractionDigits:0})}</strong></p>
                          <p><strong>4. สัดส่วนยอดขาย:</strong> คำนวณจากสัดส่วนยอดขายจริงเดือนนี้ พบว่ามาจากคอร์ส {(breakEvenAnalysis.courseRatio * 100).toFixed(0)}% และสินค้า {(breakEvenAnalysis.productRatio * 100).toFixed(0)}% ระบบจึงแนะนำเป้าขายแยกตามสัดส่วนนี้ครับ</p>
                       </div>
                     )}
                   </>
                 );
               })()}
            </div>

            {/* Monthly Graph */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
                <h3 className="font-bold text-slate-800 flex items-center gap-2"><BarChart3 size={18} className="text-indigo-500" /> กราฟยอดขายประจำเดือนนี้</h3>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <span className="text-slate-500">รวมเดือนนี้: <span className="text-indigo-600 font-black">฿{currentMonthSalesData.totalMonthSales.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
                  {currentMonthSalesData.actualMaxSales > 0 && (
                    <span className="text-slate-400">สูงสุด/วัน: <span className="text-emerald-600 font-black">฿{currentMonthSalesData.actualMaxSales.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
                  )}
                </div>
              </div>
              <div className="h-48 flex items-end gap-1 sm:gap-2 pt-6">
                {currentMonthSalesData.data.map((d, i) => {
                  const barHeightPx = d.sales > 0
                    ? Math.max(Math.round((d.sales / currentMonthSalesData.maxSales) * 140), 10)
                    : 4;
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center justify-end group relative">
                      {/* Tooltip */}
                      <div className="absolute -top-9 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-800 text-white text-[10px] px-2 py-1 rounded pointer-events-none whitespace-nowrap z-10 shadow-md">
                        วันที่ {d.day}: ฿{d.sales.toLocaleString()}
                      </div>
                      {/* Compact amount label above non-zero bars on desktop */}
                      {d.sales > 0 && (
                        <span className="hidden md:block text-[9px] font-bold text-indigo-600 mb-1 leading-none">
                          {d.sales >= 1000 ? `${(d.sales / 1000).toFixed(d.sales >= 10000 ? 0 : 1)}k` : d.sales.toLocaleString()}
                        </span>
                      )}
                      {/* Bar */}
                      <div 
                        className={`w-full rounded-t-md transition-all duration-500 ${d.sales > 0 ? 'bg-indigo-500 group-hover:bg-indigo-400 shadow-xs' : 'bg-slate-100'}`} 
                        style={{ height: `${barHeightPx}px` }}
                      ></div>
                      {/* Label */}
                      <span className={`text-[9px] sm:text-xs mt-2 font-mono ${d.sales > 0 ? 'text-indigo-600 font-bold' : 'text-slate-400'}`}>{d.day}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
                <button 
                  onClick={() => setFilterMode('day')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${filterMode === 'day' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >รายวัน</button>
                <button 
                  onClick={() => setFilterMode('month')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${filterMode === 'month' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >รายเดือน</button>
              </div>
              <div className="flex items-center gap-2 bg-slate-100 px-3 py-2 rounded-xl border border-slate-200">
                <Calendar size={18} className="text-slate-500" />
                <input 
                  type={filterMode === 'month' ? 'month' : 'date'} 
                  value={filterMode === 'month' ? filterDate.substring(0, 7) : filterDate} 
                  onChange={(e) => {
                    if (filterMode === 'month') {
                      setFilterDate(e.target.value + '-01');
                    } else {
                      setFilterDate(e.target.value);
                    }
                  }} 
                  className="bg-transparent border-none outline-none text-sm font-medium text-slate-700" 
                />
              </div>
              <div className="flex items-center gap-2 bg-slate-100 px-3 py-2 rounded-xl border border-slate-200">
                <Store size={18} className="text-slate-500" />
                <select value={filterBranch} onChange={(e) => setFilterBranch(e.target.value)} className="bg-transparent border-none outline-none text-sm font-medium text-slate-700">
                  {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button onClick={handleExportCSV} className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors shadow-sm">
                  <Download size={18} /> ส่งออกบัญชี (Excel)
                </button>
                <button onClick={() => setShowDailyPrintModal(true)} className="flex items-center gap-2 bg-slate-800 hover:bg-slate-900 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors shadow-sm">
                  <Printer size={18} /> พรีวิวรายงาน
                </button>
              </div>
            </div>
            
            <DailyReportPrintModal
              isOpen={showDailyPrintModal}
              onClose={() => setShowDailyPrintModal(false)}
              dateStr={filterDate}
              filterMode={filterMode}
              filterBranch={filterBranch}
              branchOptions={branchOptions}
              stats={stats}
              bannerStats={bannerStats}
              expenses={opexExpenses}
            />

            {/* Banner: Daily & Monthly Cost/Profit */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
               <div className="bg-gradient-to-r from-indigo-500 to-indigo-600 rounded-2xl p-4 text-white shadow-sm flex items-center justify-between">
                  <div className="w-full">
                     <div className="text-indigo-100 font-bold text-sm mb-2">รายวัน (Daily)</div>
                     <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                        <div>
                           <div className="text-[10px] sm:text-xs text-indigo-200">กำไรสุทธิ</div>
                           <div className="text-lg sm:text-xl font-black">฿{bannerStats.todayProfit.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-indigo-200">กำไรเบื้องต้น</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">฿{bannerStats.todayGrossProfit.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-indigo-200">ยอดขาย</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">฿{bannerStats.todaySales.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-indigo-200">ต้นทุนขาย(COGS)</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">
                              ฿{bannerStats.todayCOGS.toLocaleString()}
                           </div>
                           {(bannerStats.todayProductCOGS > 0 || bannerStats.todayCourseCOGS > 0) && (
                              <div className="text-[8px] sm:text-[10px] text-indigo-200 mt-0.5">
                                 สินค้า ฿{bannerStats.todayProductCOGS.toLocaleString()} <br/> คอร์ส ฿{bannerStats.todayCourseCOGS.toLocaleString()}
                              </div>
                           )}
                        </div>
                     </div>
                  </div>
               </div>
               
               <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-2xl p-4 text-white shadow-sm flex items-center justify-between">
                  <div className="w-full">
                     <div className="text-emerald-100 font-bold text-sm mb-2">รายเดือน (Monthly)</div>
                     <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                        <div>
                           <div className="text-[10px] sm:text-xs text-emerald-200">กำไรสุทธิ</div>
                           <div className="text-lg sm:text-xl font-black">฿{bannerStats.monthProfit.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-emerald-200">กำไรเบื้องต้น</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">฿{bannerStats.monthGrossProfit.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-emerald-200">ยอดขาย</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">฿{bannerStats.monthSales.toLocaleString()}</div>
                        </div>
                        <div>
                           <div className="text-[10px] sm:text-xs text-emerald-200">ต้นทุนขาย(COGS)</div>
                           <div className="text-base sm:text-lg font-bold opacity-90">
                              ฿{bannerStats.monthCOGS.toLocaleString()}
                           </div>
                           {(bannerStats.monthProductCOGS > 0 || bannerStats.monthCourseCOGS > 0) && (
                              <div className="text-[8px] sm:text-[10px] text-emerald-200 mt-0.5">
                                 สินค้า ฿{bannerStats.monthProductCOGS.toLocaleString()} <br/> คอร์ส ฿{bannerStats.monthCourseCOGS.toLocaleString()}
                              </div>
                           )}
                        </div>
                     </div>
                  </div>
               </div>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-emerald-50 p-5 rounded-2xl border border-emerald-100 shadow-sm col-span-1">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center"><DollarSign size={20} /></div>
                  <div className="text-emerald-700 font-bold">รายรับ (Sales)</div>
                </div>
                <div className="text-3xl font-black text-emerald-800 mt-2">฿{stats.totalSales.toLocaleString()}</div>
                <div className="flex justify-between items-center mt-2">
                   <div className="text-xs text-emerald-600 font-medium flex flex-col">
                      <span className="font-bold">จาก {stats.count} บิล (POS)</span>
                      <span className="text-[10px] text-slate-500 font-normal">ยอดขายจริงหน้าร้าน</span>
                   </div>
                   <div className="flex flex-col gap-1 items-end">
                      <span className="bg-emerald-200/50 text-emerald-700 text-[9px] px-1.5 py-0.5 rounded-md font-semibold" title="ยอดขายที่ส่งรายงานปิดยอดแล้ว">ส่งแล้ว {stats.totalSubmitted.toLocaleString()}</span>
                      {stats.totalUnsubmitted > 0 && <span className="bg-rose-100/80 text-rose-700 text-[9px] px-1.5 py-0.5 rounded-md font-semibold" title="ยอดขายที่ยังไม่ได้ส่งรายงานปิดยอด">ยังไม่ส่ง {stats.totalUnsubmitted.toLocaleString()}</span>}
                   </div>
                </div>
              </div>

              <div className="bg-blue-50 p-5 rounded-2xl border border-blue-100 shadow-sm col-span-1">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center"><Wallet size={20} /></div>
                    <div className="text-blue-700 font-bold">ยอดนำฝาก (Deposit)</div>
                  </div>
                  <button onClick={() => setShowDepositModal(true)} className="p-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors" title="ดูตารางสรุปยอดฝาก">
                    <ListChecks size={16} />
                  </button>
                </div>
                <div className="text-3xl font-black text-blue-800 mt-2">฿{stats.totalDeposit.toLocaleString()}</div>
                <div className="flex justify-between items-center mt-2">
                   <div className="text-xs text-blue-600 font-medium" title="ไม่รวมยอดค้างชำระ (COD/Shopee) และการใช้เครดิตเก่า">เฉพาะยอดเงินสดและโอนเข้าบัญชี</div>
                   <div className="flex flex-col gap-1 items-end">
                      <span className="bg-blue-200/50 text-blue-700 text-[9px] px-1.5 py-0.5 rounded-md" title="ยอดที่ยืนยันแล้ว">ยืนยันแล้ว ฿{stats.confirmedDeposit.toLocaleString()}</span>
                   </div>
                </div>
              </div>
              <div className="bg-fuchsia-50 p-5 rounded-2xl border border-fuchsia-100 shadow-sm col-span-1">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-full bg-fuchsia-100 text-fuchsia-600 flex items-center justify-center"><Clock size={20} /></div>
                  <div className="text-fuchsia-700 font-bold">ยอดค้างชำระ (Pending)</div>
                </div>
                <div className="text-3xl font-black text-fuchsia-800 mt-2">฿{stats.totalCod.toLocaleString()}</div>
                <div className="flex justify-between items-center mt-2">
                   <div className="flex gap-2 items-center w-full">
                      <span className="bg-fuchsia-200/50 text-fuchsia-700 text-[9px] px-2 py-0.5 rounded-md flex-1 text-center" title="ยอดค้างชำระจาก COD">COD ฿{(stats.totalCod - stats.totalOnline).toLocaleString()}</span>
                      <span className="bg-orange-200/50 text-orange-700 text-[9px] px-2 py-0.5 rounded-md flex-1 text-center" title="ยอดค้างชำระจาก Shopee/Online">Shopee ฿{stats.totalOnline.toLocaleString()}</span>
                   </div>
                </div>
              </div>
              
              <div className="bg-rose-50 p-5 rounded-2xl border border-rose-100 shadow-sm col-span-1">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center"><Banknote size={20} /></div>
                  <div className="text-rose-700 font-bold">รายจ่ายสั่งของ (PO)</div>
                </div>
                <div className="text-3xl font-black text-rose-800 mt-2">฿{stats.totalExpense.toLocaleString()}</div>
                <div className="text-xs text-rose-600 mt-2 font-medium">เฉพาะยอดสั่งเข้าสต๊อก</div>
              </div>

              <div className="bg-orange-50 p-5 rounded-2xl border border-orange-100 shadow-sm col-span-1">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-10 h-10 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center"><Banknote size={20} /></div>
                  <div className="text-orange-700 font-bold">ค่าใช้จ่ายอื่นๆ (OPEX)</div>
                </div>
                <div className="text-3xl font-black text-orange-800 mt-2">฿{stats.totalOPEX.toLocaleString()}</div>
                {filterBranch !== 'ทั้งหมด' && appSettings?.branchBudgets?.[filterBranch] > 0 ? (
                    <div className="mt-2">
                       <div className="flex justify-between text-[10px] font-bold text-orange-700 mb-1">
                          <span>งบ: ฿{appSettings.branchBudgets[filterBranch].toLocaleString()}</span>
                          <span className={stats.totalOPEX > appSettings.branchBudgets[filterBranch] ? 'text-rose-600' : ''}>
                            เหลือ: ฿{(appSettings.branchBudgets[filterBranch] - stats.totalOPEX).toLocaleString()}
                          </span>
                       </div>
                       <div className="w-full bg-orange-200 rounded-full h-1.5">
                          <div className={`h-1.5 rounded-full ${stats.totalOPEX > appSettings.branchBudgets[filterBranch] ? 'bg-rose-500' : 'bg-orange-500'}`} style={{width: `${Math.min(100, (stats.totalOPEX / appSettings.branchBudgets[filterBranch]) * 100)}%`}}></div>
                       </div>
                    </div>
                ) : (
                    <div className="text-xs text-orange-600 mt-2 font-medium">ค่าน้ำ ไฟ เน็ต เงินเดือน ฯลฯ</div>
                )}
              </div>

              <div className={`p-5 rounded-2xl border shadow-sm col-span-1 ${stats.totalNet >= 0 ? 'bg-indigo-50 border-indigo-200' : 'bg-red-50 border-red-200'}`}>
                <div className="flex items-center gap-3 mb-2">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${stats.totalNet >= 0 ? 'bg-indigo-100 text-indigo-600' : 'bg-red-100 text-red-600'}`}><Target size={20} /></div>
                  <div className={`font-bold ${stats.totalNet >= 0 ? 'text-indigo-700' : 'text-red-700'}`}>กำไรสุทธิ (Net Profit)</div>
                </div>
                <div className={`text-4xl font-black mt-2 ${stats.totalNet >= 0 ? 'text-indigo-800' : 'text-red-800'}`}>
                  {stats.totalNet >= 0 ? '' : '-'}฿{Math.abs(stats.totalNet).toLocaleString()}
                </div>
                <div className="text-xs mt-2 font-medium opacity-75 flex flex-col">
                  <span>รายรับสุทธิ หักลบด้วย ต้นทุนขาย, รายจ่าย(PO) และค่าใช้จ่ายอื่นๆ</span>
                  {stats.totalCOGS > 0 && 
                     <span className="text-blue-600 mt-1">
                        ต้นทุนขาย(COGS): ฿{stats.totalCOGS.toLocaleString()} 
                        <span className="text-xs text-blue-500 ml-1">
                           (สินค้า ฿{stats.totalProductCOGS.toLocaleString()} / คอร์ส ฿{stats.totalCourseCOGS.toLocaleString()})
                        </span>
                     </span>
                  }
                </div>
              </div>
            </div>

            {/* Top Products */}
            {(stats.topProductsByRevenue && stats.topProductsByRevenue.length > 0) && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-6 mt-6">
                <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/50 flex justify-between items-center">
                  <h2 className="font-bold text-slate-800 flex items-center gap-2">
                    <Target size={18} className="text-amber-500" /> สินค้า/บริการขายดี (Top Products)
                  </h2>
                </div>
                
                <div className="p-5">
                  <div className="mb-6">
                    <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-indigo-500"></span> จัดอันดับตามยอดขาย (Revenue)
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {stats.topProductsByRevenue.map((p, idx) => (
                        <div key={idx} className="flex items-center gap-4 bg-slate-50 rounded-xl p-3 border border-slate-100 hover:shadow-md transition-shadow">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-sm shrink-0 ${
                            idx === 0 ? 'bg-amber-100 text-amber-600 shadow-sm' : 
                            idx === 1 ? 'bg-slate-200 text-slate-600 shadow-sm' : 
                            idx === 2 ? 'bg-orange-100 text-orange-600 shadow-sm' : 'bg-white text-slate-400 border border-slate-200'
                          }`}>
                            {idx + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-slate-700 text-sm truncate" title={p.name}>{p.name}</div>
                            <div className="text-xs text-slate-500">ขายได้ {p.qty} รายการ</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-black text-indigo-600">฿{p.revenue.toLocaleString()}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  
                  <div>
                    <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span> จัดอันดับตามจำนวนชิ้น (Quantity)
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {stats.topProductsByQty.map((p, idx) => (
                        <div key={idx} className="flex items-center gap-4 bg-slate-50 rounded-xl p-3 border border-slate-100 hover:shadow-md transition-shadow">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-sm shrink-0 ${
                            idx === 0 ? 'bg-emerald-100 text-emerald-600 shadow-sm' : 
                            idx === 1 ? 'bg-slate-200 text-slate-600 shadow-sm' : 
                            idx === 2 ? 'bg-teal-100 text-teal-600 shadow-sm' : 'bg-white text-slate-400 border border-slate-200'
                          }`}>
                            {idx + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-slate-700 text-sm truncate" title={p.name}>{p.name}</div>
                            <div className="text-xs text-slate-500">ยอดเงิน ฿{p.revenue.toLocaleString()}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-black text-emerald-600">{p.qty} <span className="text-[10px] text-emerald-500">ชิ้น</span></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Data Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/50 flex justify-between items-center">
                <h2 className="font-bold text-slate-800 flex items-center gap-2"><FileText size={18} className="text-slate-400" /> รายการเดินบัญชี</h2>
              </div>
              <div className="overflow-x-auto">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredOrders.length === 0 ? (
                    <div className="col-span-full py-12 text-center text-slate-400">ไม่พบข้อมูลยอดขายในเงื่อนไขที่เลือก</div>
                  ) : (
                    filteredOrders.map(o => {
                      const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
                      const isPO = o.transactionType === 'owner_purchase' || isOldPO;
                      const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
                      
                      let badge = <span className="bg-emerald-100 text-emerald-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-emerald-200">รายรับ</span>;
                      if (isPO) badge = <span className="bg-rose-100 text-rose-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-rose-200">รายจ่าย (PO)</span>;
                      else if (isReq) badge = <span className="bg-amber-100 text-amber-700 px-2 py-1 rounded-lg text-[10px] font-bold border border-amber-200">เบิกสต๊อก</span>;
                      
                      let profitContent = '-';
                      let costContent = '-';
                      const rev = getEffectiveOrderPrice(o);

                      if (!isPO && !isReq && o.totalCost !== undefined) {
                         const cost = parseNumber(o.totalCost);
                         costContent = `฿${cost.toLocaleString()}`;
                         profitContent = `฿${(rev - cost).toLocaleString()}`;
                      }
                      
                      const orderTimeDate = toValidDate(o.createdAt);
                      return (
                        <div key={o.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow p-5 flex flex-col justify-between group">
                           <div className="flex justify-between items-start mb-3">
                              <div>
                                 <div className="font-black text-indigo-700 mb-1 flex items-center gap-2">
                                   {o.orderNo}
                                 </div>
                                 <div className="text-[11px] text-slate-400 font-medium bg-slate-50 inline-block px-2 py-0.5 rounded-md">
                                   เวลา: {orderTimeDate ? orderTimeDate.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-'}
                                 </div>
                              </div>
                              {badge}
                           </div>
                           
                           <div className="mb-4">
                             <div className="font-bold text-slate-800 text-sm flex items-center gap-1.5 mb-1.5">
                                <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-[10px]">👤</div>
                                {o.customerName || 'ลูกค้าทั่วไป'}
                             </div>
                             <div className="text-xs text-slate-500 leading-relaxed line-clamp-2 bg-slate-50/50 p-2 rounded-xl" title={o.courseName}>
                                {o.courseName || '-'}
                             </div>
                           </div>

                           <div className="grid grid-cols-3 gap-2 py-3 border-t border-b border-slate-100 mb-3 bg-slate-50/50 -mx-5 px-5">
                              <div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">ยอดรวม</div>
                                <div className={`text-sm font-black ${isPO ? 'text-rose-600' : isReq ? 'text-amber-600' : 'text-slate-800'}`}>
                                  {isPO ? '-' : ''}฿{rev.toLocaleString()}
                                </div>
                                {isShopeeOrder(o) && o.shopeeNetReceived !== undefined && (
                                  <div className="text-[9px] text-emerald-600 font-bold leading-none mt-1">รับจริง (Net)</div>
                                )}
                              </div>
                              <div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">ทุนรวม</div>
                                <div className="text-sm font-bold text-rose-500">{costContent}</div>
                              </div>
                              <div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">กำไร/บิล</div>
                                <div className="text-sm font-black text-emerald-600">{profitContent}</div>
                              </div>
                           </div>

                           <div className="flex justify-between items-center text-xs mt-auto">
                             <span className="text-slate-400 font-medium flex items-center gap-1">
                               <div className="w-1.5 h-1.5 rounded-full bg-slate-300"></div> ช่องทางชำระ
                             </span>
                             <span className="font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                               {o.paymentMethod || '-'}
                             </span>
                           </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'verifications' && (() => {
          const year = calendarMonth.getFullYear();
          const month = calendarMonth.getMonth();
          const firstDay = new Date(year, month, 1).getDay();
          const daysInMonth = new Date(year, month + 1, 0).getDate();
          
          const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;
          const monthlyDailySales = dailySales.filter(d => {
              if (!matchesBranchFilter(d.branch, filterBranch)) return false;
              const iso = getIsoDate(d);
              return Boolean(iso && iso.startsWith(monthStr));
          });
          const monthlyOrders = orders.filter(o => {
              if (!matchesBranchFilter(o.branch, filterBranch)) return false;
              if (!isOrderCompletedForRevenue(o)) return false;
              const orderIso = getOrderIsoDate(o);
              if (!orderIso) return false;
              return orderIso.startsWith(monthStr);
          });
          
          // 📊 Compute Monthly Summary KPIs 📊
          const monthlyPosTotal = monthlyOrders.reduce((sum, o) => {
             const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
             const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
             const isPO = o.transactionType === 'owner_purchase' || isOldPO;
             if (isReq || isPO) return sum;
             return sum + getEffectiveOrderPrice(o);
          }, 0);

          let monthlyEodTotal = 0;
          let monthlyDepositTotal = 0;
          let monthlyCashDeposit = 0;
          let monthlyTransferSales = 0;
          let unverifiedCount = 0;
          const eodDaysSet = new Set();

          monthlyDailySales.forEach(ds => {
             const dIso = getIsoDate(ds);
             if (dIso) eodDaysSet.add(dIso);
             
             const tSales = parseNumber(ds.totalSales);
             const manualTransfer = parseNumber(ds.manualTransfer || 0);
             const diff = parseNumber(ds.difference || 0);
             const baseSales = tSales > 0 ? tSales : (parseNumber(ds.cashSales) + parseNumber(ds.transferSales) + manualTransfer);
             const dayEod = Math.max(0, baseSales + diff);
             monthlyEodTotal += dayEod;
             
             monthlyDepositTotal += parseNumber(ds.totalDeposit || ds.expectedDeposit || 0);
             monthlyCashDeposit += parseNumber(ds.remitAmount || ds.actualCash || 0);
             monthlyTransferSales += parseNumber(ds.transferSales || 0);
             
             if (ds.status === 'รอตรวจสอบ' || !ds.status) {
                unverifiedCount++;
             }
          });

          const monthlyEodDaysCount = eodDaysSet.size;
          const monthlyDiff = monthlyPosTotal - monthlyEodTotal;
          
          const calendarDays = Array(firstDay).fill(null);
          for (let i = 1; i <= daysInMonth; i++) {
            const d = new Date(year, month, i);
            const dateStr = getLocalYYYYMMDD(d);
            
            const eodsForDay = monthlyDailySales.filter(e => getIsoDate(e) === dateStr);
            
            const ordersForDay = monthlyOrders.filter(o => getOrderIsoDate(o) === dateStr);
            const dayTotalSales = ordersForDay.reduce((sum, o) => {
               const p = getEffectiveOrderPrice(o);
               const isOldPO = (o.courseName || '').includes('[ซื้อเข้า');
               const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
               const isPO = o.transactionType === 'owner_purchase' || isOldPO;
               
               if (isReq || isPO) return sum;
               return sum + p;
            }, 0);
            
            calendarDays.push({ date: d, dateStr, eods: eodsForDay, totalSales: dayTotalSales });
          }
          
          const monthNamesThai = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
          const dayNames = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
          
          // Use filteredDailySales for the selected day cards
          const selectedDayCards = stats.filteredDailySales;
          
          return (
            <div className="relative overflow-hidden bg-slate-950/85 rounded-3xl border border-indigo-900/40 p-4 sm:p-7 backdrop-blur-md shadow-2xl text-white space-y-6">
              {/* Decorative Ambient Glows */}
              <div className="absolute -top-24 -right-24 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-purple-600/10 rounded-full blur-3xl pointer-events-none" />

              {/* 🌟 Header & Controls 🌟 */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-indigo-900/40 relative z-10">
                <div className="flex items-center gap-3">
                  <span className="p-2.5 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/25 shrink-0">
                    <ListChecks size={24} />
                  </span>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                        ตรวจรับและกระทบยอดประจำวัน
                      </h2>
                      <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1 shadow-xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        อัปเดตสด Real-time
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">
                      ภาพรวมการตรวจสอบและกระทบยอดเงินนำฝาก ประจำสาขา <span className="text-purple-300 font-bold">{filterBranch}</span> • ประจำเดือน {monthNamesThai[month]} {year + 543}
                    </p>
                  </div>
                </div>

                {/* Controls: Branch Pills, Month Selector & Print Button */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Branch Selector Pills */}
                  <div className="flex items-center gap-1 bg-slate-900/80 p-1 rounded-2xl border border-slate-800">
                    {branchOptions.map(b => {
                      const isActive = filterBranch === b;
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setFilterBranch(b)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isActive
                              ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-indigo-500/25'
                              : 'text-slate-400 hover:text-white hover:bg-slate-800'
                          }`}
                        >
                          {b}
                        </button>
                      );
                    })}
                  </div>

                  {/* Month Navigator */}
                  <div className="flex items-center gap-2 bg-slate-900/80 px-3 py-1.5 rounded-2xl border border-slate-800 shadow-sm">
                    <button 
                      onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}
                      className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-400 hover:text-white cursor-pointer"
                      title="เดือนก่อนหน้า"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <span className="font-black text-slate-200 text-xs sm:text-sm min-w-[110px] text-center">
                      {monthNamesThai[month]} {year + 543}
                    </span>
                    <button 
                      onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}
                      className="p-1 hover:bg-slate-800 rounded-lg transition-colors text-slate-400 hover:text-white cursor-pointer"
                      title="เดือนถัดไป"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>

                  {/* Print Button */}
                  <button 
                    onClick={() => setShowMonthlyPrintModal(true)}
                    className="flex items-center gap-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white px-4 py-2 rounded-2xl text-xs font-bold transition-all shadow-md shadow-purple-900/30 active:scale-95 cursor-pointer"
                  >
                    <Printer size={15} /> พรีวิว/พิมพ์ยอด A4
                  </button>
                </div>
              </div>

              {/* 📊 4 KPI Summary Cards (สไตล์ตามรูป 2) 📊 */}
              <div className="relative z-10 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {/* Card 1: ยอดบิลขาย POS */}
                <div className="bg-slate-900/70 hover:bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-cyan-500/30 backdrop-blur-md transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-xs shadow-cyan-400/50" />
                        ยอดบิลขาย POS
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30">
                        POS MTD
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                      ฿{monthlyPosTotal.toLocaleString()}
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-800">
                    <span>{monthlyOrders.length} บิลขายในเดือนนี้</span>
                    <span className="text-cyan-300 font-bold">บิลหน้าร้าน + Shopee</span>
                  </div>
                </div>

                {/* Card 2: ยอดส่งยอดประจำเดือน (EOD) */}
                <div className="bg-slate-900/70 hover:bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-purple-500/30 backdrop-blur-md transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-purple-400 shadow-xs shadow-purple-400/50" />
                        ยอดส่งยอดประจำเดือน
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30">
                        EOD
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-purple-200 tracking-tight">
                      ฿{monthlyEodTotal.toLocaleString()}
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-800">
                    <span>ส่งแล้ว {monthlyEodDaysCount} วัน (จาก {daysInMonth} วัน)</span>
                    <span className="text-purple-300 font-bold">{Math.round((monthlyEodDaysCount / (daysInMonth || 1)) * 100)}%</span>
                  </div>
                </div>

                {/* Card 3: ยอดเงินนำฝากจริง (Deposit) */}
                <div className="bg-slate-900/70 hover:bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-emerald-500/30 backdrop-blur-md transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-xs shadow-emerald-400/50" />
                        ยอดเงินนำฝากจริง
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                        Deposit
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black text-emerald-300 tracking-tight">
                      ฿{monthlyDepositTotal.toLocaleString()}
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-800">
                    <span>สด ฿{monthlyCashDeposit.toLocaleString()} • โอน ฿{monthlyTransferSales.toLocaleString()}</span>
                  </div>
                </div>

                {/* Card 4: ส่วนต่าง & ผลการกระทบยอด */}
                <div className="bg-slate-900/70 hover:bg-slate-900/90 p-4 sm:p-5 rounded-2xl border border-indigo-500/30 backdrop-blur-md transition-all flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${Math.abs(monthlyDiff) === 0 ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                        ส่วนต่างกระทบยอด
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold border ${
                        unverifiedCount > 0 
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' 
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {unverifiedCount > 0 ? `รอตรวจ ${unverifiedCount} รายการ` : 'ตรวจครบแล้ว'}
                      </span>
                    </div>
                    <div className={`text-2xl sm:text-3xl font-black tracking-tight ${
                      Math.abs(monthlyDiff) === 0 ? 'text-emerald-300' : monthlyDiff > 0 ? 'text-amber-300' : 'text-rose-400'
                    }`}>
                      ฿{Math.abs(monthlyDiff).toLocaleString()}
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-800">
                    <span>
                      {Math.abs(monthlyDiff) === 0 ? '✓ ยอดตรงกันสมบูรณ์' : monthlyDiff > 0 ? 'POS มากกว่าส่งยอด' : 'ส่งยอดมากกว่า POS'}
                    </span>
                    <span className="text-slate-400 font-medium">เฉลี่ย ฿{Math.round(monthlyPosTotal / (monthlyEodDaysCount || 1)).toLocaleString()}/วัน</span>
                  </div>
                </div>
              </div>

              {/* Monthly EOD Print Modal */}
              <MonthlyEodPrintModal 
                isOpen={showMonthlyPrintModal} 
                onClose={() => setShowMonthlyPrintModal(false)}
                month={month}
                year={year}
                eods={monthlyDailySales}
                filterBranch={filterBranch}
                branchOptions={branchOptions}
                orders={monthlyOrders}
                expenses={opexExpenses}
              />

              {/* 📅 Cyber/Dark Calendar Grid (สไตล์ตามรูป 2) 📅 */}
              <div className="bg-slate-900/60 rounded-3xl border border-slate-800 overflow-hidden relative z-10 shadow-xl">
                {/* Days of Week Header */}
                <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/80">
                  {dayNames.map(d => (
                    <div key={d} className="py-3 text-center text-xs font-bold text-slate-400 tracking-wider">
                      {d}
                    </div>
                  ))}
                </div>

                {/* Calendar Days */}
                <div className="grid grid-cols-7 divide-slate-800">
                  {calendarDays.map((cDay, idx) => {
                    if (!cDay) {
                      return <div key={`empty-${idx}`} className="min-h-[105px] border-b border-r border-slate-900/60 bg-slate-950/30"></div>;
                    }
                    
                    const isSelected = cDay.dateStr === filterDate;
                    const isToday = cDay.dateStr === getLocalDateStr();
                    
                    return (
                      <div 
                        key={cDay.dateStr}
                        onClick={() => {
                          setFilterDate(cDay.dateStr);
                          setFilterMode('day');
                          setSelectedDayStr(cDay.dateStr);
                        }}
                        className={`min-h-[105px] p-2 sm:p-2.5 pb-7 border-b border-r border-slate-800/80 cursor-pointer transition-all relative overflow-hidden flex flex-col group ${
                          isSelected 
                            ? 'bg-indigo-950/60 ring-2 ring-indigo-400 ring-inset shadow-lg shadow-indigo-500/20' 
                            : 'bg-slate-900/40 hover:bg-slate-800/80'
                        }`}
                      >
                        {/* Date Number & POS Sales */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1.5">
                          <div className={`text-xs sm:text-sm font-bold w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-full shrink-0 transition-transform group-hover:scale-105 ${
                            isToday 
                              ? 'bg-gradient-to-r from-purple-500 to-indigo-600 text-white font-black shadow-md shadow-indigo-500/40' 
                              : isSelected 
                              ? 'bg-cyan-500 text-slate-950 font-black shadow-xs' 
                              : 'text-slate-300 group-hover:text-white'
                          }`}>
                            {cDay.date.getDate()}
                          </div>
                          {cDay.totalSales > 0 && (
                            <div 
                              className="text-[9px] sm:text-[10px] font-black text-cyan-300 bg-cyan-950/80 border border-cyan-500/30 px-1.5 py-0.5 rounded-lg w-fit text-left sm:text-right truncate shadow-xs" 
                              title={`ยอดขาย POS ฿${cDay.totalSales.toLocaleString()}`}
                            >
                              ฿{cDay.totalSales.toLocaleString()}
                            </div>
                          )}
                        </div>
                        
                        {/* EOD Branch Dots & Status */}
                        <div className="space-y-1 mt-0.5 flex-1">
                          {cDay.eods.length > 0 ? (
                            cDay.eods.slice(0, 2).map((eod, i) => (
                              <div key={i} className="flex items-center gap-1.5 text-[10px] w-full pr-1">
                                <div className={`w-2 h-2 rounded-full shrink-0 shadow-xs ${
                                  eod.status === 'ยืนยันแล้ว' ? 'bg-emerald-400 shadow-emerald-400/50' : 
                                  eod.status === 'ปฏิเสธ' ? 'bg-rose-500 shadow-rose-500/50' : 
                                  'bg-amber-400 shadow-amber-400/50'
                                }`} />
                                <span className="truncate text-slate-400 group-hover:text-slate-200 flex-1 font-medium">
                                  {eod.branch === 'สำนักงานใหญ่' ? 'สนญ.' : eod.branch}
                                </span>
                              </div>
                            ))
                          ) : (
                            <div className="text-[10px] text-slate-600 italic px-1">-</div>
                          )}
                          {cDay.eods.length > 2 && (
                            <div className="text-[9px] text-purple-300 font-bold pl-3.5">+{cDay.eods.length - 2} สาขา</div>
                          )}
                        </div>
                        
                        {/* Deposit bottom badge */}
                        {(() => {
                           const dayTotalDeposit = cDay.eods.reduce((sum, eod) => sum + (eod.totalDeposit || eod.remitAmount || 0), 0);
                           if (dayTotalDeposit > 0) {
                             return (
                               <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-[10px] font-black text-center py-0.5 shadow-sm tracking-wide">
                                 ฝาก ฿{dayTotalDeposit.toLocaleString()}
                               </div>
                             );
                           }
                           return null;
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>
              
              {/* 📋 Selected Day Cards Header (สไตล์ตามรูป 2 Info Bar) 📋 */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/90 p-4 rounded-2xl border border-slate-800 relative z-10">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                  <span className="text-xs font-bold text-slate-400">รายการส่งยอดวันที่เลือก:</span>
                  <span className="text-xs sm:text-sm font-black text-white px-3 py-1 rounded-xl bg-indigo-950/80 border border-indigo-700/60 shadow-xs">
                    {(toValidDate(filterDate) || new Date()).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}
                    {filterDate === getLocalDateStr() && ' 🔥 (วันนี้)'}
                  </span>
                </div>
                <div className="text-xs text-slate-400 font-medium flex items-center gap-2">
                  <span>พบ <strong className="text-white">{selectedDayCards.length}</strong> ใบส่งยอด</span>
                </div>
              </div>
              
              {/* Selected Day Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 relative z-10">
                {[...selectedDayCards]
                  .sort((a,b) => (toValidDate(b.createdAt || b.date)?.getTime() || 0) - (toValidDate(a.createdAt || a.date)?.getTime() || 0))
                  .map(d => (
                  <div key={d.id} className="bg-slate-900/90 rounded-3xl border border-slate-800 shadow-xl overflow-hidden flex flex-col hover:border-slate-700 transition-all">
                    {/* Status Banner */}
                    <div className={`px-4 py-2 text-xs font-bold text-center text-white ${
                      d.status === 'ยืนยันแล้ว' ? 'bg-emerald-600' : d.status === 'ปฏิเสธ' ? 'bg-rose-600' : 'bg-amber-600'
                    }`}>
                      สถานะ: {d.status}
                    </div>
                    
                    <div className="p-5 flex-1 space-y-4">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="text-lg font-black text-white">{d.branch}</div>
                          <div className="text-xs text-slate-400 font-mono mt-0.5">
                            {(toValidDate(d.createdAt) || toValidDate(d.date)) ? (toValidDate(d.createdAt) || toValidDate(d.date)).toLocaleString('th-TH') : (d.date || '-')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-[11px] font-medium text-slate-300 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700">
                            นับสดได้: <span className="font-bold text-emerald-300">฿{d.actualCash?.toLocaleString()}</span>
                          </div>
                          <button 
                            onClick={() => handleDeleteEod(d.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                            title="ลบใบส่งยอด"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                      
                      {/* สรุปยอดเตรียมนำฝาก */}
                      <div className="bg-gradient-to-r from-purple-700 to-indigo-700 rounded-2xl p-4 text-white shadow-lg">
                        <h3 className="font-bold text-xs text-purple-200 mb-2 flex items-center gap-1.5">
                          <CheckCircle size={15} /> สรุปยอดเตรียมนำฝาก
                        </h3>
                        <div className="space-y-1.5 text-xs">
                          <div className="flex justify-between items-center">
                            <span className="text-purple-200">เงินสด:</span>
                            <span className="font-bold">฿{d.remitAmount?.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-purple-200">เงินโอน:</span>
                            <span className="font-bold">฿{d.transferSales?.toLocaleString()}</span>
                          </div>
                          {(d.creditSales > 0 || d.codSales > 0) && (
                            <div className="flex justify-between items-center">
                              <span className="text-purple-200">ยอดค้าง (เครดิต/COD):</span>
                              <span className="font-bold text-amber-300">฿{((d.creditSales || 0) + (d.codSales || 0)).toLocaleString()}</span>
                            </div>
                          )}
                          <div className="pt-2 mt-1 border-t border-purple-400/40 flex justify-between items-center">
                            <span className="font-bold text-sm">ยอดนำฝากรวม:</span>
                            <span className="font-black text-lg text-emerald-300">
                              ฿{parseNumber(d.totalDeposit || d.expectedDeposit || 0).toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>
                      
                      {/* รายละเอียดลิ้นชักเงินสด */}
                      <div className="bg-slate-800/60 rounded-2xl p-3.5 space-y-2 text-xs border border-slate-700/60">
                        <div className="flex justify-between text-slate-300">
                          <span className="text-slate-400">เงินสดในระบบ:</span>
                          <span className="font-bold text-white">฿{d.cashSales?.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-300">
                          <span className="text-slate-400">เงินทอนตั้งต้น:</span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-white">฿{d.floatCash?.toLocaleString()}</span>
                            <button 
                              type="button"
                              onClick={() => handleEditDailySalesFloat(d)}
                              className="p-1 text-slate-400 hover:text-indigo-400 hover:bg-slate-700 rounded transition-colors cursor-pointer"
                              title="แก้ไขเงินทอนตั้งต้นย้อนหลัง"
                            >
                              <Edit2 size={13} />
                            </button>
                          </div>
                        </div>
                        <div className="border-t border-slate-700 pt-2 flex justify-between font-bold">
                          <span className="text-slate-300">ควรมีในลิ้นชัก:</span>
                          <span className="text-cyan-300">฿{d.expectedCash?.toLocaleString()}</span>
                        </div>
                        <div className={`flex justify-between font-bold ${d.difference > 0 ? 'text-emerald-400' : d.difference < 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                          <span>ผลต่าง (เกิน/ขาด):</span>
                          <span>{d.difference > 0 ? '+' : ''}{d.difference?.toLocaleString()}</span>
                        </div>
                        
                        {(d.nextDayFloat !== undefined) && (
                          <div className="border-t border-slate-700 pt-2 mt-2 -mx-3.5 px-3.5 pb-1 rounded-b-xl bg-slate-800/40">
                             <div className="flex justify-between text-xs">
                               <span className="text-indigo-300 font-bold">ยอดเงินทอนยกไปพรุ่งนี้:</span>
                               <span className="font-black text-white">฿{d.nextDayFloat?.toLocaleString()}</span>
                             </div>
                          </div>
                        )}
                      </div>
  
                      <div className="flex flex-col gap-1 text-xs text-slate-400">
                        <div className="flex justify-between">
                          <span className="font-bold text-slate-300">โอน: ฿{d.transferSales?.toLocaleString()}</span>
                          <span className="font-bold text-slate-300">ออนไลน์/Shopee: ฿{(d.onlineSales || 0).toLocaleString()}</span>
                        </div>
                        
                        {d.transferDetails && d.transferDetails.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-800">
                            <div className="text-[10px] font-bold text-slate-400 mb-1.5">รายการโอนย่อย:</div>
                            <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                              {d.transferDetails.map((t, idx) => (
                                <div key={idx} className="flex flex-col text-[11px] bg-slate-800 border border-slate-700 p-2 rounded-xl">
                                  <div className="flex justify-between font-bold text-white mb-0.5">
                                    <span className="truncate mr-2 text-slate-300">{t.time} - {t.customer}</span>
                                    <span className="shrink-0 text-emerald-400">฿{t.amount?.toLocaleString()}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 leading-tight">{t.items || 'สินค้า/บริการ'}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {((d.creditSales || 0) + (d.codSales || 0) + (d.onlineSales || 0)) > 0 && (
                        <div className="bg-rose-950/30 px-3.5 py-3 rounded-2xl flex flex-col border border-rose-900/50">
                          <div className="flex justify-between items-center text-rose-300 mb-1.5">
                            <span className="font-bold text-xs">ยอดค้างชำระรวม:</span>
                            <span className="font-black text-base text-rose-200">
                              ฿{((d.creditSales || 0) + (d.codSales || 0) + (d.onlineSales || 0)).toLocaleString()}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-rose-300/80 space-y-1 border-t border-rose-900/50 pt-2">
                            {(d.creditSales > 0) && (
                              <div className="flex justify-between items-center">
                                <span>• เครดิต:</span>
                                <span>฿{d.creditSales.toLocaleString()}</span>
                              </div>
                            )}
                            {(d.codSales > 0) && (
                              <div className="flex justify-between items-center">
                                <span>• COD:</span>
                                <span>฿{d.codSales.toLocaleString()}</span>
                              </div>
                            )}
                            {(d.onlineSales > 0) && (
                              <div className="flex justify-between items-center">
                                <span>• ช้อปปี้/ออนไลน์:</span>
                                <span>฿{d.onlineSales.toLocaleString()}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
  
                      {d.imageBase64 ? (
                        <button 
                          onClick={() => setPreviewImage(d.imageBase64)}
                          className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl flex items-center justify-center gap-2 text-xs font-bold transition-colors border border-slate-700 cursor-pointer"
                        >
                          <ImageIcon size={15} /> ดูรูปสลิป / สรุปยอด
                        </button>
                      ) : (
                        <div className="w-full py-2 bg-slate-800/40 text-slate-500 rounded-xl flex items-center justify-center gap-2 text-xs border border-dashed border-slate-800">
                          <ImageIcon size={15} /> ไม่มีรูปแนบ
                        </div>
                      )}
                    </div>
                    
                    {d.status === 'รอตรวจสอบ' && (
                      <div className="flex border-t border-slate-800 bg-slate-900/50">
                        <button onClick={() => handleVerify(d.id, 'ปฏิเสธ')} className="flex-1 py-3 text-rose-400 font-bold text-xs hover:bg-rose-950/40 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                          <X size={15}/> ปฏิเสธ
                        </button>
                        <div className="w-px bg-slate-800"></div>
                        <button onClick={() => handleVerify(d.id, 'ยืนยันแล้ว')} className="flex-1 py-3 text-emerald-400 font-bold text-xs hover:bg-emerald-950/40 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
                          <Check size={15}/> ยืนยันยอด
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                
                {selectedDayCards.length === 0 && (
                  <div className="col-span-full py-16 text-center text-slate-500 bg-slate-900/40 rounded-3xl border border-slate-800 border-dashed">
                    <ListChecks size={40} className="mx-auto mb-3 opacity-30 text-indigo-400" />
                    <p className="font-bold text-sm">ไม่มีรายการส่งยอดในวันนี้</p>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
        {activeTab === 'expenses' && (
          <>
          <style>{`
            @media (max-width: 1023px) {
              #mobile-bottom-nav { display: none !important; }
              main { padding-bottom: 0 !important; }
            }
          `}</style>
          <div className="-mx-6 -mt-6 md:mx-0 md:mt-0 flex flex-col min-h-[calc(100vh-140px)] md:min-h-0 bg-white md:bg-transparent">
            <h2 className="hidden md:flex text-xl font-bold text-slate-800 items-center gap-2 mb-4">
              <DollarSign className="text-orange-500" /> บันทึกค่าใช้จ่าย (OPEX)
            </h2>
            
            {/* Form */}
            <div className="max-w-md w-full mx-auto bg-white md:rounded-[32px] md:border border-slate-200 md:shadow-xl overflow-hidden relative">
              {/* Header Gradient */}
              <div className="bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-8 pb-10 text-center relative overflow-hidden">
                <button 
                  onClick={() => setActiveTab('overview')}
                  className="md:hidden absolute top-4 left-4 p-2 bg-white/20 hover:bg-white/30 rounded-full text-white backdrop-blur-sm transition-all z-20"
                >
                  <ChevronLeft size={24} />
                </button>
                <div className="absolute top-0 right-0 p-4 opacity-30 pointer-events-none"><DollarSign size={100} className="text-white transform translate-x-4 -translate-y-4 rotate-12" /></div>
                <h3 className="text-white/80 font-bold mb-2">ระบุยอดเงิน (บาท)</h3>
                <div className="flex items-center justify-center text-white">
                  <span className="text-3xl font-bold mr-2 opacity-80">฿</span>
                  <input 
                    type="number" 
                    value={expenseForm.amount} 
                    onChange={e => setExpenseForm({...expenseForm, amount: e.target.value})} 
                    placeholder="0" 
                    className="bg-transparent border-none outline-none text-6xl font-black text-center w-full max-w-[250px] placeholder:text-white/30 text-white z-10" 
                  />
                </div>
              </div>

              {/* Form Body */}
              <div className="p-6 md:p-8 bg-white rounded-t-[32px] -mt-6 relative z-10 space-y-6">
                 
                 {/* Category Grid */}
                 <div>
                    <label className="block text-sm font-bold text-slate-700 mb-3">เลือกหมวดหมู่</label>
                    <div className="grid grid-cols-4 gap-3">
                       {expenseCategories.map(c => {
                          let icon = <MoreHorizontal size={24}/>;
                          let color = 'text-slate-600 bg-slate-100';
                          if (c.includes('เงินเดือน')) { icon = <Users size={24}/>; color = 'text-indigo-600 bg-indigo-100'; }
                          else if (c.includes('สั่งซื้อสินค้า')) { icon = <Package size={24}/>; color = 'text-emerald-600 bg-emerald-100'; }
                          else if (c.includes('ค่าน้ำ')) { icon = <Droplets size={24}/>; color = 'text-blue-600 bg-blue-100'; }
                          else if (c.includes('ค่าไฟ')) { icon = <Zap size={24}/>; color = 'text-amber-600 bg-amber-100'; }
                          else if (c.includes('อินเทอร์เน็ต')) { icon = <Wifi size={24}/>; color = 'text-sky-600 bg-sky-100'; }
                          else if (c.includes('ค่าเช่า')) { icon = <Home size={24}/>; color = 'text-rose-600 bg-rose-100'; }
                          else if (c.includes('จิปาถะ')) { icon = <Coffee size={24}/>; color = 'text-purple-600 bg-purple-100'; }
                          
                          const isSelected = expenseForm.category === c;
                          return (
                            <button 
                               key={c}
                               onClick={() => setExpenseForm({...expenseForm, category: c})}
                               className={`flex flex-col items-center justify-start p-2 rounded-2xl border-2 transition-all ${isSelected ? 'border-indigo-500 bg-indigo-50 shadow-md scale-105' : 'border-transparent bg-slate-50 hover:bg-slate-100'}`}
                               title={c}
                            >
                               <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-2 shrink-0 ${isSelected ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/40' : color}`}>{icon}</div>
                               <span className={`text-[9px] font-bold text-center leading-tight ${isSelected ? 'text-indigo-700' : 'text-slate-500'}`}>{c}</span>
                            </button>
                          );
                       })}
                    </div>
                 </div>

                 {/* Date & Branch */}
                 <div className="flex gap-4">
                    <div className="flex-1 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <label className="block text-xs font-bold text-slate-400 mb-1">วันที่ทำรายการ</label>
                      <input type="date" value={expenseForm.date} onChange={e => setExpenseForm({...expenseForm, date: e.target.value})} className="w-full bg-transparent border-none outline-none font-bold text-slate-700" />
                    </div>
                    <div className="flex-1 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <label className="block text-xs font-bold text-slate-400 mb-1">สาขา</label>
                      <select value={expenseForm.branch} onChange={e => setExpenseForm({...expenseForm, branch: e.target.value})} className="w-full bg-transparent border-none outline-none font-bold text-slate-700 appearance-none cursor-pointer">
                        {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                 </div>

                 {/* Payment Status Selector */}
                 <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 flex items-center justify-between">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-0.5">สถานะการจ่ายเงิน</label>
                      <p className="text-[11px] text-slate-400">รายการ "จ่ายแล้ว" จะนำไปคำนวณใน OPEX ทันที</p>
                    </div>
                    <div className="flex bg-slate-200/70 p-1 rounded-xl gap-1">
                       <button
                          type="button"
                          onClick={() => setExpenseForm({ ...expenseForm, status: 'จ่ายแล้ว' })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                             expenseForm.status === 'จ่ายแล้ว' ? 'bg-emerald-500 text-white shadow-sm' : 'text-slate-600 hover:text-slate-800'
                          }`}
                       >
                          ✓ จ่ายแล้ว
                       </button>
                       <button
                          type="button"
                          onClick={() => setExpenseForm({ ...expenseForm, status: 'ยังไม่จ่าย' })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                             expenseForm.status === 'ยังไม่จ่าย' ? 'bg-amber-500 text-white shadow-sm' : 'text-slate-600 hover:text-slate-800'
                          }`}
                       >
                          ⏳ ยังไม่จ่าย
                       </button>
                    </div>
                 </div>
                 
                 {expenseForm.category === 'เงินเดือนพนักงาน' && payrollSummary && (
                   <div className="space-y-4">
                     <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                       <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100">
                          <h4 className="font-bold text-slate-800 flex items-center gap-2"><DollarSign className="text-emerald-500" /> สรุปรายได้พนักงาน</h4>
                          <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-lg flex items-center gap-1"><Calendar size={12}/> {(toValidDate(expenseForm.date) || new Date()).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
                       </div>
                       
                       <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
                         <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                           <span className="text-[10px] font-bold text-slate-500 mb-1">รวมเงินเดือนพื้นฐาน</span>
                           <span className="text-sm font-black text-slate-700">฿{payrollSummary.totalBase.toLocaleString()}</span>
                         </div>
                         <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                           <span className="text-[10px] font-bold text-slate-500 mb-1">รวมค่าอาหาร</span>
                           <span className="text-sm font-black text-orange-600">฿{payrollSummary.totalFood.toLocaleString()}</span>
                         </div>
                         <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                           <span className="text-[10px] font-bold text-slate-500 mb-1">รวมเบี้ยขยัน</span>
                           <span className="text-sm font-black text-teal-600">฿{payrollSummary.totalDiligence.toLocaleString()}</span>
                         </div>
                         <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                           <span className="text-[10px] font-bold text-slate-500 mb-1">รวมค่าคอม+ค่ามือ</span>
                           <span className="text-sm font-black text-indigo-600">฿{payrollSummary.totalComm.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                         </div>
                         <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                           <span className="text-[10px] font-bold text-slate-500 mb-1">รวมเบิกเงินล่วงหน้า</span>
                           <span className="text-sm font-black text-rose-600">฿{payrollSummary.totalAdv.toLocaleString()}</span>
                         </div>
                         {payrollSummary.totalDebt > 0 && (
                           <div className="bg-rose-50/70 border border-rose-200 p-3 rounded-xl flex flex-col items-center justify-center text-center">
                             <span className="text-[10px] font-bold text-rose-600 mb-1">รวมหักค้างชำระ</span>
                             <span className="text-sm font-black text-rose-700">-฿{payrollSummary.totalDebt.toLocaleString()}</span>
                           </div>
                         )}
                         <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-300 p-3 rounded-xl flex flex-col items-center justify-center text-center col-span-2 lg:col-span-1 shadow-sm">
                           <span className="text-[10px] font-extrabold text-emerald-800 mb-0.5">ยอดจ่ายเงินเดือนรวม (ก่อนหัก)</span>
                           <span className="text-xl font-black text-emerald-700">฿{(payrollSummary.totalGross || 0).toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                           <span className="text-[9px] font-bold text-slate-500 mt-0.5">คงเหลือจ่ายสุทธิ: ฿{payrollSummary.totalNet.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                         </div>
                       </div>
                     </div>
                     
                     <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-100">
                       <label className="block text-xs font-bold text-indigo-600 mb-3 flex items-center gap-1"><Users size={14}/> ดึงเงินเดือนอัตโนมัติรายบุคคล (สาขา: {expenseForm.branch || 'ทั้งหมด'})</label>
                       <div className="flex flex-wrap gap-2">
                           {payrollSummary.branchEmployees.map(emp => {
                               const p = calculateEmployeeMonthlyPayroll(emp, payrollSummary.monthPrefix, {
                                  histories,
                                  serviceLogs,
                                  advancePayments,
                                  attendance,
                                  leaves,
                                  masterCourses,
                                  courses,
                                  orders,
                                  appSettings
                               });
                               return (
                               <button 
                                  key={emp.id}
                                  type="button"
                                  onClick={() => handleAutoSalary(emp)}
                                  className="text-xs bg-white text-indigo-700 px-3.5 py-2 rounded-xl shadow-sm font-bold border border-indigo-200 hover:bg-indigo-600 hover:text-white transition-all active:scale-95 flex items-center gap-2"
                                  title={`คลิกเพื่อดึงยอดเงินเดือนของ ${emp.name} ประจำเดือน ${payrollSummary.monthPrefix}`}
                               >
                                   <span>{emp.name}</span>
                                   <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-mono font-bold">รวม ฿{(p.grossEarnings || 0).toLocaleString()}</span>
                                   <span className="text-[9px] px-1 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono font-medium">(สุทธิ ฿{p.totalIncome.toLocaleString()})</span>
                               </button>
                               );
                           })}
                           {payrollSummary.branchEmployees.length === 0 && (
                               <span className="text-xs text-indigo-400">ไม่มีพนักงานในสาขานี้</span>
                           )}
                       </div>
                     </div>
                   </div>
                 )}

                 <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                   <label className="block text-xs font-bold text-slate-400 mb-2">หมายเหตุเพิ่มเติม</label>
                   <input type="text" value={expenseForm.note} onChange={e => setExpenseForm({...expenseForm, note: e.target.value})} placeholder="ระบุรายละเอียดเพิ่มเติม..." className="w-full bg-transparent border-none outline-none font-medium text-slate-700 placeholder:text-slate-400" />
                 </div>

                 <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 flex items-center justify-between">
                    <div>
                      <label className="block text-sm font-bold text-slate-700 mb-1">แนบรูปใบเสร็จ</label>
                      <p className="text-xs text-slate-400">รูปภาพสลิปโอนเงิน หรือใบเสร็จรับเงิน</p>
                    </div>
                    <div className="relative">
                      <input 
                         type="file" 
                         accept="image/*" 
                         capture="environment"
                         className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                         onChange={(e) => {
                            const file = e.target.files[0];
                            if (file) {
                               const reader = new FileReader();
                               reader.onloadend = () => {
                                  setExpenseForm({...expenseForm, receiptFile: file, receiptPreview: reader.result});
                               };
                               reader.readAsDataURL(file);
                            } else {
                               setExpenseForm({...expenseForm, receiptFile: null, receiptPreview: null});
                            }
                         }}
                      />
                      {expenseForm.receiptPreview ? (
                         <div className="w-14 h-14 rounded-xl border-2 border-indigo-500 overflow-hidden relative">
                           <img src={expenseForm.receiptPreview} alt="Preview" className="w-full h-full object-cover" />
                           <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity"><Camera size={20} className="text-white"/></div>
                         </div>
                      ) : (
                         <div className="w-14 h-14 rounded-xl border-2 border-dashed border-slate-300 flex items-center justify-center text-slate-400 bg-white hover:bg-slate-100 transition-colors">
                           <Camera size={24} />
                         </div>
                      )}
                    </div>
                 </div>

                 <button onClick={handleAddExpense} disabled={isSavingExpense} className="w-full bg-gradient-to-r from-indigo-600 to-purple-600 text-white py-4 rounded-2xl font-black text-lg shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 hover:-translate-y-0.5 transition-all active:scale-[0.98]">
                   {isSavingExpense ? 'กำลังบันทึกข้อมูล...' : 'บันทึกรายจ่าย'}
                 </button>
              </div>
            </div>

            {/* Expense Charts by Branch */}
            {expenseDataByBranch.length > 0 && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm max-w-6xl mt-6">
                <h3 className="font-bold text-slate-800 mb-6 flex items-center gap-2">
                  <BarChart3 size={18} className="text-indigo-500" /> สรุปสัดส่วนค่าใช้จ่ายเดือนนี้ แยกตามสาขา
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {expenseDataByBranch.map((branch) => (
                    <div key={branch.branchName} className="bg-slate-50 border border-slate-100 rounded-xl p-5 shadow-sm flex flex-col items-center">
                      <h4 className="font-bold text-slate-700 mb-4">{branch.branchName}</h4>
                      <DonutChart data={branch.chartData} />
                      
                      <div className="w-full mt-6 space-y-4">
                        {/* Fixed Cost */}
                        <div>
                           <div className="flex justify-between items-center mb-2">
                             <span className="text-sm font-bold text-slate-700">Fixed Cost</span>
                             <span className="text-sm font-black text-rose-600">฿{branch.fixedTotal.toLocaleString()}</span>
                           </div>
                           <div className="space-y-1">
                             {branch.chartData.filter(d => FIXED_COST_CATEGORIES.includes(d.label)).map(d => (
                               <div key={d.label} onClick={d.onClick} className="flex justify-between items-center text-xs cursor-pointer hover:bg-slate-100 p-1.5 rounded transition-colors -mx-1.5">
                                 <span className="flex items-center gap-1 text-slate-500">
                                   <div className="w-2 h-2 rounded-full" style={{ backgroundColor: d.color }}></div>
                                   {d.label}
                                 </span>
                                 <span className="text-slate-600 font-medium">฿{d.value.toLocaleString()}</span>
                               </div>
                             ))}
                           </div>
                        </div>

                        {/* Variable Cost */}
                        <div className="border-t border-slate-200 pt-3">
                           <div className="flex justify-between items-center mb-2">
                             <span className="text-sm font-bold text-slate-700">Variable / Other</span>
                             <span className="text-sm font-black text-orange-600">฿{branch.varTotal.toLocaleString()}</span>
                           </div>
                           <div className="space-y-1">
                             {branch.chartData.filter(d => !FIXED_COST_CATEGORIES.includes(d.label)).map(d => (
                               <div key={d.label} onClick={d.onClick} className="flex justify-between items-center text-xs cursor-pointer hover:bg-slate-100 p-1.5 rounded transition-colors -mx-1.5">
                                 <span className="flex items-center gap-1 text-slate-500">
                                   <div className="w-2 h-2 rounded-full" style={{ backgroundColor: d.color }}></div>
                                   {d.label}
                                 </span>
                                 <span className="text-slate-600 font-medium">฿{d.value.toLocaleString()}</span>
                               </div>
                             ))}
                           </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* List */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mt-6">
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <h2 className="font-bold text-slate-800 flex items-center gap-2"><ListChecks size={18} className="text-slate-400" /> ประวัติค่าใช้จ่ายเดือนนี้</h2>
                {(() => {
                  const currentMonthPrefix = getLocalYYYYMMDD(new Date()).substring(0, 7);
                  const monthList = expenses
                    .filter(e => !isTreasuryRecord(e))
                    .filter(e => {
                      const iso = extractIsoDate(e.date);
                      return Boolean(iso && iso.startsWith(currentMonthPrefix));
                    });
                  const paidTotal = monthList.filter(isExpensePaid).reduce((s, e) => s + parseNumber(e.amount), 0);
                  const unpaidTotal = monthList.filter(e => !isExpensePaid(e)).reduce((s, e) => s + parseNumber(e.amount), 0);
                  return (
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-xl">
                        ✓ จ่ายแล้ว (คิดในระบบ): ฿{paidTotal.toLocaleString()}
                      </span>
                      {unpaidTotal > 0 && (
                        <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-xl">
                          ⏳ ยังไม่จ่าย: ฿{unpaidTotal.toLocaleString()}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-500 font-medium border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3">วันที่</th>
                      <th className="px-6 py-3">สาขา</th>
                      <th className="px-6 py-3">หมวดหมู่</th>
                      <th className="px-6 py-3">รายละเอียด</th>
                      <th className="px-6 py-3 text-center">สถานะการจ่าย</th>
                      <th className="px-6 py-3 text-right">จำนวนเงิน</th>
                      <th className="px-6 py-3 text-center">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const currentMonthPrefix = getLocalYYYYMMDD(new Date()).substring(0, 7);
                      const monthOpexList = expenses
                        .filter(e => !isTreasuryRecord(e))
                        .filter(e => {
                          const iso = extractIsoDate(e.date);
                          return Boolean(iso && iso.startsWith(currentMonthPrefix));
                        })
                        .sort((a, b) => (toValidDate(b.date)?.getTime() || 0) - (toValidDate(a.date)?.getTime() || 0));
                      if (monthOpexList.length === 0) {
                        return <tr><td colSpan={7} className="text-center py-6 text-slate-400">ยังไม่มีประวัติค่าใช้จ่าย</td></tr>;
                      }
                      return monthOpexList.map(e => (
                        <tr key={e.id} className="hover:bg-slate-50">
                          <td className="px-6 py-3">{(toValidDate(e.date) ? toValidDate(e.date).toLocaleDateString('th-TH') : (e.date || '-'))}</td>
                          <td className="px-6 py-3">{e.branch}</td>
                          <td className="px-6 py-3"><span className="bg-slate-100 text-slate-600 px-2 py-1 rounded-lg text-xs font-bold">{e.category}</span></td>
                          <td className="px-6 py-4 max-w-[200px] truncate text-slate-500">
                            {e.note || e.title || '-'}
                            {e.vendor && <span className="text-xs text-slate-400 ml-1">({e.vendor})</span>}
                            {e.employeeName && <span className="block text-[10px] text-slate-400">ผู้บันทึก: {e.employeeName}</span>}
                            {e.receiptUrl && (
                              <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 font-bold ml-2 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100 transition-colors">
                                <ImageIcon size={12} /> ดูรูปใบเสร็จ
                              </a>
                            )}
                          </td>
                          <td className="px-6 py-3 text-center">
                            <button
                              type="button"
                              onClick={async () => {
                                const isPaid = isExpensePaid(e);
                                const nextStatus = isPaid ? 'ยังไม่จ่าย' : 'จ่ายแล้ว';
                                try {
                                  const { updateDoc, doc } = await import('firebase/firestore');
                                  await updateDoc(doc(db, 'expenses', e.id), {
                                    status: nextStatus,
                                    paymentStatus: nextStatus === 'จ่ายแล้ว' ? 'paid' : 'unpaid',
                                    updatedAt: new Date().toISOString(),
                                    ...(nextStatus === 'จ่ายแล้ว' ? { paidAt: new Date().toISOString() } : {})
                                  });
                                } catch (err) {
                                  alert('อัปเดตสถานะไม่สำเร็จ: ' + err.message);
                                }
                              }}
                              className={`px-3 py-1 rounded-xl text-xs font-black inline-flex items-center gap-1.5 transition-all active:scale-95 shadow-xs cursor-pointer ${
                                isExpensePaid(e)
                                  ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border border-emerald-300/60'
                                  : 'bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-300/60'
                              }`}
                              title="คลิกเพื่อสลับสถานะ จ่ายแล้ว / ยังไม่จ่าย"
                            >
                              {isExpensePaid(e) ? <Check size={12} className="text-emerald-600" /> : <Clock size={12} className="text-amber-600" />}
                              <span>{isExpensePaid(e) ? 'จ่ายแล้ว' : 'ยังไม่จ่าย'}</span>
                            </button>
                          </td>
                          <td className="px-6 py-3 text-right font-bold text-orange-600">฿{parseNumber(e.amount).toLocaleString()}</td>
                          <td className="px-6 py-3 text-center">
                             <button onClick={() => handleDeleteExpense(e.id)} className="text-red-500 hover:text-red-700 hover:bg-red-50 p-1.5 rounded-lg transition-colors"><X size={16}/></button>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          </>
        )}

        {/* PENDING PAYMENTS TAB */}
        {activeTab === 'pending_payments' && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden animate-in fade-in">
             <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                   <h2 className="text-xl font-black text-slate-800 flex items-center gap-2"><Clock className="text-orange-500" /> จัดการยอดค้างชำระ (Accounts Receivable)</h2>
                   <p className="text-sm text-slate-500 mt-1">รายการคอร์สและสินค้าที่ลูกค้ายังชำระเงินไม่ครบ</p>
                </div>
                <div className="flex items-center gap-2 bg-slate-100 px-3 py-2 rounded-xl border border-slate-200">
                  <Store size={18} className="text-slate-500" />
                  <select value={filterBranch} onChange={(e) => setFilterBranch(e.target.value)} className="bg-transparent border-none outline-none text-sm font-medium text-slate-700">
                    {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
             </div>
             
             {/* Summary Banner for Pending Payments */}
             {(() => {
                const pendingCourses = courses.filter(c => {
                    const pending = parseNumber(c['ยอดค้างชำระ'] || c.pending || 0);
                    return pending > 0 && matchesBranchFilter(c['สาขาที่ซื้อ'] || c.branch, filterBranch);
                });
                const totalPending = pendingCourses.reduce((sum, c) => sum + parseNumber(c['ยอดค้างชำระ'] || c.pending || 0), 0);
                const totalPrice = pendingCourses.reduce((sum, c) => sum + parseNumber(c['ราคา'] || c.price || 0), 0);
                const totalPaid = pendingCourses.reduce((sum, c) => {
                    const price = parseNumber(c['ราคา'] || c.price || 0);
                    const pending = parseNumber(c['ยอดค้างชำระ'] || c.pending || 0);
                    const paid = parseNumber(c['ยอดชำระแล้วทั้งหมด'] || c.paid || (price - pending));
                    return sum + paid;
                }, 0);

                return (
                  <div className="bg-orange-50 border-b border-orange-100 p-6 flex flex-col md:flex-row items-center justify-center gap-6 md:gap-12">
                     <div className="text-center">
                        <div className="text-sm font-bold text-slate-500 mb-1">รวมราคาเต็มทั้งหมด (สาขา: {filterBranch})</div>
                        <div className="text-2xl font-black text-slate-700">฿{totalPrice.toLocaleString()}</div>
                     </div>
                     <div className="hidden md:block w-px h-12 bg-orange-200"></div>
                     <div className="text-center">
                        <div className="text-sm font-bold text-emerald-600 mb-1">จ่ายมาแล้วทั้งหมด</div>
                        <div className="text-2xl font-black text-emerald-600">฿{totalPaid.toLocaleString()}</div>
                     </div>
                     <div className="hidden md:block w-px h-12 bg-orange-200"></div>
                     <div className="text-center scale-110">
                        <div className="text-sm font-bold text-rose-600 mb-1">ยอดค้างชำระทั้งหมด</div>
                        <div className="text-3xl font-black text-rose-600">฿{totalPending.toLocaleString()}</div>
                     </div>
                  </div>
                );
             })()}

             <div className="overflow-x-auto">
               <table className="w-full text-left text-sm">
                 <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                   <tr>
                     <th className="px-6 py-4">วันที่ซื้อ</th>
                     <th className="px-6 py-4">ชื่อลูกค้า</th>
                     <th className="px-6 py-4">เบอร์โทร</th>
                     <th className="px-6 py-4">รายการคอร์ส/สินค้า</th>
                     <th className="px-6 py-4">สาขา</th>
                     <th className="px-6 py-4 text-right">ราคาเต็ม</th>
                     <th className="px-6 py-4 text-right">จ่ายแล้ว</th>
                     <th className="px-6 py-4 text-right">ยอดค้างชำระ</th>
                     <th className="px-6 py-4 text-center">จัดการ</th>
                   </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-100">
                   {courses.filter(c => {
                       const pending = parseNumber(c['ยอดค้างชำระ'] || c.pending || 0);
                       return pending > 0 && matchesBranchFilter(c['สาขาที่ซื้อ'] || c.branch, filterBranch);
                   }).sort((a,b) => {
                       const tA = toValidDate(a['วันที่ซื้อ'] || a.createdAt)?.getTime() || 0;
                       const tB = toValidDate(b['วันที่ซื้อ'] || b.createdAt)?.getTime() || 0;
                       return tB - tA;
                   }).map(c => {
                       const pending = parseNumber(c['ยอดค้างชำระ'] || c.pending || 0);
                       const price = parseNumber(c['ราคา'] || c.price || 0);
                       const paid = parseNumber(c['ยอดชำระแล้วทั้งหมด'] || c.paid || (price - pending));
                       const cName = c['ผู้ซื้อคอส'] || c.customerName || 'ลูกค้าทั่วไป';
                       const phone = c['เบอร์โทร'] || c.customerPhone || '-';
                       const courseName = c['ชื่อคอส'] || c.courseName || '-';
                       const branch = c['สาขาที่ซื้อ'] || c.branch || '-';
                       const rawDateVal = c['วันที่ซื้อ'] || c.createdAt;
                       const dateStr = typeof rawDateVal === 'string' ? rawDateVal : (toValidDate(rawDateVal) ? toValidDate(rawDateVal).toLocaleDateString('th-TH') : '-');
                       
                       return (
                         <tr key={c.id} className="hover:bg-orange-50/30 transition-colors">
                           <td className="px-6 py-4 font-medium text-slate-500">{dateStr}</td>
                           <td className="px-6 py-4 font-bold text-slate-800">{cName}</td>
                           <td className="px-6 py-4 text-slate-600">{phone}</td>
                           <td className="px-6 py-4 text-slate-800 font-medium">{courseName}</td>
                           <td className="px-6 py-4 text-slate-500">{branch}</td>
                           <td className="px-6 py-4 text-right font-medium">฿{price.toLocaleString()}</td>
                           <td className="px-6 py-4 text-right text-emerald-600 font-medium">฿{paid.toLocaleString()}</td>
                           <td className="px-6 py-4 text-right font-black text-rose-600">฿{pending.toLocaleString()}</td>
                           <td className="px-6 py-4 text-center">
                              <div className="flex items-center justify-center gap-2">
                                <a 
                                  href={`tel:${phone.replace(/[^0-9]/g, '')}`}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 rounded-lg text-xs font-bold transition-colors"
                                >
                                  <Smartphone size={14} /> โทร
                                </a>
                                <button 
                                  onClick={() => setSelectedPaymentCourse(c)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:text-blue-800 rounded-lg text-xs font-bold transition-colors"
                                >
                                  <HistoryIcon size={14} /> ประวัติชำระ
                                </button>
                              </div>
                            </td>
                         </tr>
                       );
                   })}
                   {courses.filter(c => parseNumber(c['ยอดค้างชำระ'] || c.pending || 0) > 0 && matchesBranchFilter(c['สาขาที่ซื้อ'] || c.branch, filterBranch)).length === 0 && (
                     <tr>
                       <td colSpan="9" className="px-6 py-12 text-center text-slate-400 font-bold">
                         ไม่มีรายการยอดค้างชำระในสาขานี้ 🎉
                       </td>
                     </tr>
                   )}
                 </tbody>
               </table>
             </div>
          </div>
        )}

      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm print:hidden">
          <div className="relative max-w-3xl w-full">
            <button onClick={() => setPreviewImage(null)} className="absolute -top-12 right-0 text-white hover:text-red-400 p-2"><X size={32}/></button>
            <img src={previewImage} alt="Preview" className="w-full max-h-[85vh] object-contain rounded-lg shadow-2xl" />
          </div>
        </div>
      )}

      {/* Payment History Modal */}
      {selectedPaymentCourse && (
        <ModalWrapper isOpen={true} onClose={() => setSelectedPaymentCourse(null)} title="ประวัติการชำระเงิน" icon={HistoryIcon}>
           {(() => {
              const c = selectedPaymentCourse;
              const courseRefNo = c['เลขที่ใบคอส'] || c.courseNo || '';
              // Filter from histories where อ้างอิง matches and it's a payment
              const relatedHistories = histories.filter(h => h['อ้างอิง'] === courseRefNo && (h['ประเภท'] === 'ชำระยอดค้าง' || h['ประเภท'] === 'ซื้อคอร์ส')).sort((a,b) => {
                  const dateA = extractIsoDate(a['วันที่']) || '';
                  const timeA = a['เวลา'] || '';
                  const dateB = extractIsoDate(b['วันที่']) || '';
                  const timeB = b['เวลา'] || '';
                  return `${dateA} ${timeA}`.localeCompare(`${dateB} ${timeB}`);
              });
              const totalPaid = parseNumber(c['ยอดชำระแล้วทั้งหมด'] || 0);

              return (
                 <div className="space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                       <h3 className="font-bold text-slate-800 mb-1">{c['ชื่อคอส']} (ใบคอร์ส: {courseRefNo})</h3>
                       <div className="flex justify-between text-sm">
                          <span className="text-slate-500">ยอดชำระแล้วทั้งหมด:</span>
                          <span className="font-black text-emerald-600">฿{totalPaid.toLocaleString()}</span>
                       </div>
                    </div>
                    {relatedHistories.length > 0 ? (
                       <div className="border border-slate-200 rounded-xl overflow-hidden">
                         <table className="w-full text-sm text-left">
                           <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                              <tr>
                                <th className="px-4 py-2 font-bold">วันที่ / เวลา</th>
                                <th className="px-4 py-2 font-bold">สาขา</th>
                                <th className="px-4 py-2 font-bold">รายการ</th>
                                <th className="px-4 py-2 font-bold text-right">ยอดชำระ</th>
                              </tr>
                           </thead>
                           <tbody className="divide-y divide-slate-100">
                              {relatedHistories.map((h, idx) => (
                                 <tr key={idx} className="hover:bg-slate-50 transition-colors">
                                    <td className="px-4 py-3">{h['วันที่']} {h['เวลา'] || ''}</td>
                                    <td className="px-4 py-3">{h['สาขา'] || 'สำนักงานใหญ่'}</td>
                                    <td className="px-4 py-3 text-slate-600">{h['ประเภท']} {h['สินค้า'] ? `(${h['สินค้า']})` : ''}</td>
                                    <td className="px-4 py-3 text-right font-bold text-emerald-600">฿{parseNumber(h['ยอดเงิน']).toLocaleString()}</td>
                                 </tr>
                              ))}
                           </tbody>
                         </table>
                       </div>
                    ) : (
                       <div className="py-8 text-center text-slate-400 bg-slate-50 rounded-xl">ไม่พบประวัติการชำระในระบบ (ข้อมูลอาจมาจากระบบเก่า)</div>
                    )}
                 </div>
              );
           })()}
        </ModalWrapper>
      )}

      {/* Printable Report Layout (A4 format) */}
      <div className="hidden print:block w-[210mm] min-h-[297mm] mx-auto bg-white text-black p-[20mm]">
        <div className="text-center mb-8 border-b-2 border-slate-800 pb-6">
          <h1 className="text-3xl font-bold mb-2">รายงานสรุปยอดขาย</h1>
          <p className="text-lg">IRIS NATURES</p>
          <div className="flex justify-center gap-6 mt-4 text-sm text-slate-700">
            <div><strong>วันที่:</strong> {(toValidDate(filterDate) || new Date()).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
            <div><strong>สาขา:</strong> {filterBranch}</div>
            <div><strong>พิมพ์เมื่อ:</strong> {new Date().toLocaleString('th-TH')}</div>
            <div><strong>รูปแบบ:</strong> {filterMode === 'month' ? 'สรุปรายเดือน' : 'สรุปรายวัน'}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 mb-8">
          <div className="border border-slate-300 p-4 rounded-lg">
            <h3 className="font-bold text-lg mb-4 border-b border-slate-200 pb-2">สรุปผลกำไร-ขาดทุน (P&L)</h3>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span>รายรับรวม (Sales)</span>
                <span className="font-bold text-lg text-emerald-600">฿{stats.totalSales.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2 mb-2">
                <span>ต้นทุนขาย (COGS)</span>
                <span className="font-bold text-lg text-blue-600">- ฿{stats.totalCOGS.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2 mb-2">
                <span>รายจ่าย (PO)</span>
                <span className="font-bold text-lg text-rose-600">- ฿{stats.totalExpense.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2 mb-2">
                <span>ค่าใช้จ่ายดำเนินงาน (OPEX)</span>
                <span className="font-bold text-lg text-orange-600">- ฿{stats.totalOPEX.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-bold">กำไรสุทธิ (Net Profit)</span>
                <span className={`font-bold text-xl ${stats.totalNet >= 0 ? 'text-indigo-600' : 'text-red-600'}`}>
                  {stats.totalNet >= 0 ? '' : '-'}฿{Math.abs(stats.totalNet).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
          
          <div className="border border-slate-300 p-4 rounded-lg">
            <h3 className="font-bold text-lg mb-4 border-b border-slate-200 pb-2">ยอดขายสุทธิ แยกตามช่องทางชำระเงิน</h3>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span>เงินสด</span>
                <span>฿{stats.totalCash.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>โอนเงิน</span>
                <span>฿{stats.totalTransfer.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>ค้าง/COD</span>
                <span>฿{stats.totalCod.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>

        <h3 className="font-bold text-lg mb-4">รายการบัญชี</h3>
        <table className="w-full text-sm text-left border-collapse border border-slate-300">
          <thead className="bg-slate-100 border-b border-slate-300">
            <tr>
              <th className="border border-slate-300 px-3 py-2">เวลา</th>
              <th className="border border-slate-300 px-3 py-2">เลขที่บิล</th>
              <th className="border border-slate-300 px-3 py-2">ลูกค้า</th>
              <th className="border border-slate-300 px-3 py-2">ช่องทางชำระ</th>
              <th className="border border-slate-300 px-3 py-2 text-right">ยอดรวม</th>
              <th className="border border-slate-300 px-3 py-2 text-right">กำไร</th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="border border-slate-300 px-3 py-4 text-center">ไม่มีข้อมูล</td>
              </tr>
            ) : (
              filteredOrders.map(o => {
                const effectivePrice = (o.source === 'SHOPEE' || String(o.orderChannel || '').toLowerCase() === 'shopee') && o.shopeeNetReceived !== undefined
                  ? parseNumber(o.shopeeNetReceived)
                  : parseNumber(o.price);
                const printOrderDate = toValidDate(o.createdAt);
                return (
                  <tr key={o.id}>
                    <td className="border border-slate-300 px-3 py-2">{printOrderDate ? printOrderDate.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-'}</td>
                    <td className="border border-slate-300 px-3 py-2">{o.orderNo}</td>
                    <td className="border border-slate-300 px-3 py-2">{o.customerName || 'ลูกค้าทั่วไป'}</td>
                    <td className="border border-slate-300 px-3 py-2 text-xs">{o.paymentMethod || '-'}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right">
                      {o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า') ? '-' : ''}฿{effectivePrice.toLocaleString()}
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-right font-bold">
                      {o.totalCost !== undefined && o.transactionType !== 'owner_purchase' && o.transactionType !== 'branch_requisition' && !(o.courseName || '').includes('[ซื้อเข้า') && !(o.courseName || '').includes('[เบิกจาก') 
                         ? `฿${(effectivePrice - parseNumber(o.totalCost)).toLocaleString()}` 
                         : '-'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        <div className="mt-16 flex justify-end">
          <div className="text-center">
            <div className="w-48 border-b border-slate-400 mb-2"></div>
            <div className="text-sm">ผู้จัดทำรายงาน / ผู้ตรวจสอบ</div>
          </div>
        </div>
      </div>

      {activeTab === 'treasury' && (
          <>
          <style>{`
            @media (max-width: 1023px) {
              #mobile-bottom-nav { display: none !important; }
              main { padding-bottom: 0 !important; }
            }
          `}</style>
          <div className="-mx-6 -mt-6 md:mx-0 md:mt-0 flex flex-col min-h-[calc(100vh-140px)] md:min-h-0 bg-white md:bg-transparent">
            <h2 className="hidden md:flex text-xl font-bold text-slate-800 items-center gap-2 mb-4">
              <Landmark className="text-emerald-600" /> บริหารเงินทุน และ ปันผล
            </h2>
            
            <div className="max-w-md w-full mx-auto bg-white md:rounded-[32px] md:border border-slate-200 md:shadow-xl overflow-hidden relative">
              {/* Header Gradient */}
              <div className="bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-500 p-8 pb-10 text-center relative overflow-hidden">
                <button 
                  onClick={() => setActiveTab('overview')}
                  className="md:hidden absolute top-4 left-4 p-2 bg-white/20 hover:bg-white/30 rounded-full text-white backdrop-blur-sm transition-all z-20"
                >
                  <ChevronLeft size={24} />
                </button>
                <div className="absolute top-0 right-0 p-4 opacity-30 pointer-events-none"><Landmark size={100} className="text-white transform translate-x-4 -translate-y-4 rotate-12" /></div>
                <h3 className="text-white/80 font-bold mb-2">ระบุยอดเงิน (บาท)</h3>
                <div className="flex items-center justify-center text-white">
                  <span className="text-3xl font-bold mr-2 opacity-80">฿</span>
                  <input 
                    type="number" 
                    value={treasuryForm.amount} 
                    onChange={e => setTreasuryForm({...treasuryForm, amount: e.target.value})} 
                    placeholder="0" 
                    className="bg-transparent border-none outline-none text-6xl font-black text-center w-full max-w-[250px] placeholder:text-white/30 text-white z-10" 
                  />
                </div>
              </div>

              {/* Form Body */}
              <div className="p-6 md:p-8 bg-white rounded-t-[32px] -mt-6 relative z-10 space-y-6 pb-32">
                 
                 {/* Summary Section */}
                 <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                    <button 
                       onClick={() => setIsTreasurySummaryOpen(!isTreasurySummaryOpen)}
                       className="w-full font-bold text-slate-700 flex items-center justify-between p-4 hover:bg-slate-100 transition-colors"
                    >
                       <div className="flex items-center gap-2">
                          <Landmark size={18} className="text-emerald-500"/> สรุปสถานะทางการเงิน (ทั้งหมด)
                       </div>
                       {isTreasurySummaryOpen ? <ChevronUp size={20} className="text-slate-400" /> : <ChevronDown size={20} className="text-slate-400" />}
                    </button>
                    
                    {isTreasurySummaryOpen && (
                       <div className="p-4 pt-0 space-y-4 border-t border-slate-200 mt-2">
                       {(() => {
                          let totalCapital = 0, totalLoans = 0, repayLoans = 0, totalDividends = 0, totalWithdrawals = 0, totalBanks = 0, totalAssets = 0, totalGold = 0, totalCash = 0;
                          let bankAccounts = {};
                          expenses.forEach(e => {
                          if (isTreasuryRecord(e)) {
                             const amt = parseNumber(e.amount);
                             if (e.category === 'เงินทุนตั้งต้น') totalCapital += amt;
                             else if (e.category === 'รับเงินกู้ยืม') totalLoans += amt;
                             else if (e.category === 'จ่ายคืนเงินกู้') repayLoans += amt;
                             else if (e.category === 'จ่ายเงินปันผล') totalDividends += amt;
                             else if (e.category === 'ถอนเงินส่วนตัว') totalWithdrawals += amt;
                             else if (e.category === 'บัญชีธนาคาร') {
                                totalBanks += amt;
                                const accName = e.bankAccountName || '';
                                const bankName = e.bankName || '';
                                const bankKey = JSON.stringify([accName, bankName]);
                                if (!bankAccounts[bankKey]) {
                                   bankAccounts[bankKey] = {
                                      accName,
                                      bankName,
                                      label: `${accName || 'ไม่ระบุชื่อบัญชี'} - ${bankName || 'ไม่ระบุธนาคาร'}`,
                                      amount: 0
                                   };
                                }
                                bankAccounts[bankKey].amount += amt;
                             }
                             else if (e.category === 'ทรัพย์สินอื่นๆ') totalAssets += amt;
                             else if (e.category === 'ทองคำ') totalGold += amt;
                             else if (e.category === 'เงินสด') totalCash += amt;
                          }
                       });
                       
                       return (
                          <>
                             <div className="flex justify-between items-center text-sm">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-emerald-700 transition-colors" onClick={() => setShowTreasuryHistory('เงินทุนตั้งต้น')}>
                                   เงินทุนตั้งต้น <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-emerald-600">฿{totalCapital.toLocaleString()}</span>
                             </div>
                             <div className="flex flex-col gap-1 border-t border-slate-200 pt-2 pb-1">
                                <div className="flex justify-between items-center text-sm">
                                   <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-cyan-700 transition-colors" onClick={() => setShowTreasuryHistory('บัญชีธนาคาร')}>
                                      ยอดเงินฝากธนาคาร <Eye size={14} className="opacity-50" />
                                   </span>
                                   <span className="font-bold text-cyan-600">฿{totalBanks.toLocaleString()}</span>
                                </div>
                                {Object.entries(bankAccounts).map(([key, acct]) => (
                                   <div key={key} className="flex justify-between items-center text-xs pl-4 text-slate-500 group">
                                      <span className="flex items-center gap-2">
                                         • {acct.label}
                                         <button 
                                            onClick={async () => {
                                               const actualOldAcc = acct.accName;
                                               const actualOldBank = acct.bankName;
                                               
                                               showPrompt(`แก้ไขชื่อบัญชี`, actualOldAcc, 'ระบุชื่อบัญชีใหม่...', (newAcc) => {
                                                   if (newAcc === null || newAcc === undefined) return;
                                                   setTimeout(() => {
                                                      showPrompt(`แก้ไขชื่อธนาคาร`, actualOldBank, 'ระบุชื่อธนาคารใหม่...', (newBank) => {
                                                         if (newBank === null || newBank === undefined) return;
                                                         setTimeout(() => {
                                                            showConfirm('ยืนยันการแก้ไข', `เปลี่ยนทุกรายการที่อยู่ในหมวดนี้\nจาก: ${acct.label}\nเป็น: ${newAcc || 'ไม่ระบุชื่อบัญชี'} - ${newBank || 'ไม่ระบุธนาคาร'} ใช่หรือไม่?`, async () => {
                                                  try {
                                                     const batch = expenses.filter(e => e.category === 'บัญชีธนาคาร' && (e.bankAccountName || '') === actualOldAcc && (e.bankName || '') === actualOldBank);
                                                     let promises = [];
                                                     for (let exp of batch) {
                                                        promises.push(updateDoc(doc(db, 'expenses', exp.id), { bankAccountName: newAcc, bankName: newBank }));
                                                     }
                                                     await Promise.all(promises);
                                                     alert('อัปเดตเรียบร้อยแล้ว!');
                                                               } catch (err) {
                                                                  alert('เกิดข้อผิดพลาด: ' + err.message);
                                                               }
                                                            });
                                                         }, 300);
                                                      }, 'text');
                                                   }, 300);
                                                }, 'text');
                                             }}
                                            className="opacity-0 group-hover:opacity-100 transition-opacity text-indigo-500 hover:text-indigo-700 bg-indigo-50 p-1 rounded"
                                            title="แก้ไขชื่อบัญชีทั้งหมดในหมวดนี้"
                                         >
                                            <Edit2 size={10} />
                                         </button>
                                      </span>
                                      <span className="font-semibold">฿{acct.amount.toLocaleString()}</span>
                                   </div>
                                ))}
                             </div>
                             <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-2">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-green-700 transition-colors" onClick={() => setShowTreasuryHistory('เงินสด')}>
                                   ยอดเงินสด <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-green-600">฿{totalCash.toLocaleString()}</span>
                             </div>
                             <div className="flex justify-between items-center text-sm">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-yellow-700 transition-colors" onClick={() => setShowTreasuryHistory('ทองคำ')}>
                                   มูลค่าทองคำ <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-yellow-600">฿{totalGold.toLocaleString()}</span>
                             </div>
                             <div className="flex justify-between items-center text-sm">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-orange-700 transition-colors" onClick={() => setShowTreasuryHistory('ทรัพย์สินอื่นๆ')}>
                                   มูลค่าทรัพย์สินอื่นๆ <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-orange-600">฿{totalAssets.toLocaleString()}</span>
                             </div>
                             <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-2">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-amber-700 transition-colors" onClick={() => setShowTreasuryHistory('รับเงินกู้ยืม')}>
                                   หนี้สิน (กู้มา - คืนแล้ว) <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-amber-600">฿{(totalLoans - repayLoans).toLocaleString()}</span>
                             </div>
                             <div className="flex justify-between items-center text-sm border-t border-slate-200 pt-2">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-blue-700 transition-colors" onClick={() => setShowTreasuryHistory('จ่ายเงินปันผล')}>
                                   จ่ายปันผลสะสม <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-blue-600">฿{totalDividends.toLocaleString()}</span>
                             </div>
                             <div className="flex justify-between items-center text-sm">
                                <span className="text-slate-600 font-medium flex items-center gap-1 cursor-pointer hover:text-purple-700 transition-colors" onClick={() => setShowTreasuryHistory('ถอนเงินส่วนตัว')}>
                                   ถอนใช้ส่วนตัว <Eye size={14} className="opacity-50" />
                                </span>
                                <span className="font-bold text-purple-600">฿{totalWithdrawals.toLocaleString()}</span>
                             </div>
                          </>
                       );
                    })()}
                       </div>
                    )}
                 </div>

                 {/* Category Grid */}
                 <div>
                    <label className="block text-sm font-bold text-slate-700 mb-3">เลือกหมวดหมู่รายการ</label>
                    <div className="grid grid-cols-3 gap-3">
                       {['เงินทุนตั้งต้น', 'รับเงินกู้ยืม', 'จ่ายคืนเงินกู้', 'จ่ายเงินปันผล', 'ถอนเงินส่วนตัว', 'บัญชีธนาคาร', 'เงินสด', 'ทองคำ', 'ทรัพย์สินอื่นๆ'].map(c => {
                          let icon = <MoreHorizontal size={16}/>;
                          let color = 'text-slate-600 bg-slate-100';
                          if (c.includes('ทุนตั้งต้น')) { icon = <Landmark size={16}/>; color = 'text-emerald-600 bg-emerald-100'; }
                          else if (c.includes('รับเงินกู้ยืม')) { icon = <ArrowDownToLine size={16}/>; color = 'text-amber-600 bg-amber-100'; }
                          else if (c.includes('จ่ายคืนเงินกู้')) { icon = <ArrowUpFromLine size={16}/>; color = 'text-rose-600 bg-rose-100'; }
                          else if (c.includes('ปันผล')) { icon = <PieChart size={16}/>; color = 'text-blue-600 bg-blue-100'; }
                          else if (c.includes('ถอนเงิน')) { icon = <CreditCard size={16}/>; color = 'text-purple-600 bg-purple-100'; }
                          else if (c.includes('บัญชีธนาคาร')) { icon = <Building size={16}/>; color = 'text-cyan-600 bg-cyan-100'; }
                          else if (c.includes('เงินสด')) { icon = <Banknote size={16}/>; color = 'text-green-600 bg-green-100'; }
                          else if (c.includes('ทองคำ')) { icon = <Coins size={16}/>; color = 'text-yellow-600 bg-yellow-100'; }
                          else if (c.includes('ทรัพย์สิน')) { icon = <Store size={16}/>; color = 'text-orange-600 bg-orange-100'; }
                          
                          const isSelected = treasuryForm.category === c;
                          return (
                            <button 
                               key={c}
                               onClick={() => setTreasuryForm({...treasuryForm, category: c})}
                               className={`flex flex-col items-center justify-start p-2 rounded-2xl border-2 transition-all ${isSelected ? 'border-teal-500 bg-teal-50 shadow-md scale-105' : 'border-transparent bg-slate-50 hover:bg-slate-100'}`}
                               title={c}
                            >
                               <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-1 shrink-0 ${isSelected ? 'bg-teal-500 text-white shadow-lg shadow-teal-500/40' : color}`}>{icon}</div>
                               <span className={`text-[9px] font-bold text-center leading-tight ${isSelected ? 'text-teal-700' : 'text-slate-500'}`}>{c}</span>
                            </button>
                          );
                       })}
                    </div>
                 </div>

                 {/* Filters Row */}
                 <div className="grid grid-cols-2 gap-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                       <label className="block text-[10px] font-bold text-slate-400 mb-1">วันที่ทำรายการ</label>
                       <input 
                         type="date" 
                         value={treasuryForm.date} 
                         onChange={e => setTreasuryForm({...treasuryForm, date: e.target.value})}
                         className="w-full bg-transparent border-none outline-none font-bold text-slate-700 text-sm"
                       />
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                       <label className="block text-[10px] font-bold text-slate-400 mb-1">สาขา</label>
                       <select 
                         value={treasuryForm.branch} 
                         onChange={e => setTreasuryForm({...treasuryForm, branch: e.target.value})}
                         className="w-full bg-transparent border-none outline-none font-bold text-slate-700 text-sm"
                       >
                         {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
                       </select>
                    </div>
                 </div>

                 {treasuryForm.category === 'บัญชีธนาคาร' && (
                    <div className="grid grid-cols-2 gap-4">
                       <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">ชื่อบัญชี</label>
                          <input 
                            type="text" 
                            value={treasuryForm.bankAccountName || ''} 
                            onChange={e => setTreasuryForm({...treasuryForm, bankAccountName: e.target.value})}
                            placeholder="เช่น บจก. ไอริส"
                            className="w-full bg-transparent border-none outline-none font-bold text-slate-700 text-sm"
                          />
                       </div>
                       <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <label className="block text-[10px] font-bold text-slate-400 mb-1">ธนาคาร</label>
                          <input 
                            type="text" 
                            value={treasuryForm.bankName || ''} 
                            onChange={e => setTreasuryForm({...treasuryForm, bankName: e.target.value})}
                            placeholder="เช่น กสิกรไทย"
                            className="w-full bg-transparent border-none outline-none font-bold text-slate-700 text-sm"
                          />
                       </div>
                    </div>
                 )}

                 <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">รายละเอียดเพิ่มเติม</label>
                    <input 
                      type="text" 
                      value={treasuryForm.note} 
                      onChange={e => setTreasuryForm({...treasuryForm, note: e.target.value})}
                      placeholder="หมายเหตุเพิ่มเติม..."
                      className="w-full bg-transparent border-none outline-none font-medium text-slate-700 text-sm"
                    />
                 </div>

                 <div className="fixed md:sticky bottom-0 left-0 right-0 p-4 md:p-0 md:bottom-6 z-50 md:mt-8 bg-white md:bg-transparent border-t md:border-none border-slate-100 shadow-[0_-10px_40px_rgba(0,0,0,0.05)] md:shadow-none">
                   <button 
                     onClick={async () => {
                       const amt = parseNumber(treasuryForm.amount);
                       if (amt <= 0) return alert('กรุณาระบุจำนวนเงิน');
                       if (!window.confirm(`ยืนยันการบันทึกรายการ: ${treasuryForm.category} จำนวน ฿${amt.toLocaleString()} ?`)) return;
                       
                       try {
                          const newRef = doc(collection(db, 'expenses'));
                          await setDoc(newRef, {
                             date: treasuryForm.date,
                             category: treasuryForm.category,
                             amount: amt,
                             note: treasuryForm.note,
                             branch: treasuryForm.branch,
                             bankAccountName: treasuryForm.bankAccountName || '',
                             bankName: treasuryForm.bankName || '',
                             type: 'treasury',
                             createdAt: serverTimestamp()
                          });
                          alert('บันทึกรายการสำเร็จ!');
                          setTreasuryForm({...treasuryForm, amount: '', note: ''});
                       } catch (err) {
                          console.error(err);
                          alert('เกิดข้อผิดพลาด: ' + err.message);
                       }
                     }}
                     className="w-full bg-teal-600 hover:bg-teal-700 text-white font-bold text-lg py-4 rounded-2xl shadow-[0_10px_40px_rgba(13,148,136,0.4)] transition-colors"
                   >
                     บันทึกรายการ
                   </button>
                 </div>
                 
                 

              </div>
            </div>
          </div>
          </>
      )}

      {/* Treasury History Modal */}
      {showTreasuryHistory && (
         <ModalWrapper isOpen={true} onClose={() => setShowTreasuryHistory(null)} title={`ประวัติรายการ: ${showTreasuryHistory}`} icon={HistoryIcon}>
            <div className="max-h-[60vh] overflow-y-auto -mx-4 px-4 space-y-3 pb-4">
               {expenses
                  .filter(e => {
                     if (showTreasuryHistory === 'รับเงินกู้ยืม') return e.category === 'รับเงินกู้ยืม' || e.category === 'จ่ายคืนเงินกู้';
                     return e.category === showTreasuryHistory;
                  })
                  .sort((a,b) => (toValidDate(b.createdAt || b.date)?.getTime() || 0) - (toValidDate(a.createdAt || a.date)?.getTime() || 0))
                  .map((e, idx) => (
                     <div key={idx} className="bg-slate-50 border border-slate-200 p-4 rounded-2xl flex flex-col gap-2 relative">
                        <div className="flex justify-between items-start">
                           <div>
                              <div className="font-bold text-slate-800">{e.category}</div>
                              {e.category === 'บัญชีธนาคาร' && (
                                 editingTreasuryId === e.id ? (
                                    <div className="mt-2 flex flex-col gap-2">
                                        <input type="text" value={editTreasuryForm.bankAccountName || ''} onChange={ev => setEditTreasuryForm({...editTreasuryForm, bankAccountName: ev.target.value})} placeholder="ชื่อบัญชี" className="border border-slate-300 rounded px-2 py-1 text-xs" />
                                        <input type="text" value={editTreasuryForm.bankName || ''} onChange={ev => setEditTreasuryForm({...editTreasuryForm, bankName: ev.target.value})} placeholder="ธนาคาร" className="border border-slate-300 rounded px-2 py-1 text-xs" />
                                        <div className="flex gap-2">
                                            <button onClick={async () => {
                                                try {
                                                    await updateDoc(doc(db, 'expenses', e.id), { bankAccountName: editTreasuryForm.bankAccountName || '', bankName: editTreasuryForm.bankName || '' });
                                                    setEditingTreasuryId(null);
                                                } catch(err) { alert('Save failed: ' + err.message); }
                                            }} className="bg-emerald-500 text-white px-3 py-1 rounded text-xs font-bold">บันทึก</button>
                                            <button onClick={() => setEditingTreasuryId(null)} className="bg-slate-200 text-slate-600 px-3 py-1 rounded text-xs font-bold">ยกเลิก</button>
                                        </div>
                                    </div>
                                 ) : (
                                    <div className="text-xs font-semibold text-cyan-600 mt-0.5 flex items-center gap-2">
                                       {e.bankAccountName || 'ไม่ระบุชื่อบัญชี'} {e.bankName ? `(${e.bankName})` : '(ไม่ระบุธนาคาร)'}
                                       <button onClick={() => { setEditingTreasuryId(e.id); setEditTreasuryForm({ bankAccountName: e.bankAccountName, bankName: e.bankName }); }} className="text-slate-400 hover:text-indigo-600 bg-white p-1 rounded border border-slate-200" title="แก้ไขชื่อบัญชี"><Edit2 size={12} /></button>
                                    </div>
                                 )
                              )}
                              <div className="text-xs text-slate-500 mt-0.5">{e.date} • {e.branch}</div>
                           </div>
                           <div className={`font-black text-lg flex items-center gap-2 justify-end ${e.category.includes('จ่าย') || e.category.includes('ถอน') ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {e.category.includes('จ่าย') || e.category.includes('ถอน') ? '-' : '+'}฿{parseNumber(e.amount).toLocaleString()}
                              <button 
                                onClick={async () => {
                                  showPrompt('แก้ไขยอดเงิน', parseNumber(e.amount), 'ระบุยอดเงินใหม่...', (newAmtStr) => {
                                      if (newAmtStr === null || newAmtStr === undefined) return;
                                      const newAmt = parseNumber(newAmtStr);
                                      if (newAmt <= 0) { alert('กรุณาระบุยอดเงินให้ถูกต้อง'); return; }
                                      setTimeout(() => {
                                         showConfirm('ยืนยันการแก้ไข', `ยืนยันการแก้ไขยอดเงินเป็น ฿${newAmt.toLocaleString()} ใช่หรือไม่?`, async () => {
                                            try {
                                               await updateDoc(doc(db, 'expenses', e.id), { amount: newAmt });
                                            } catch (err) { alert('เกิดข้อผิดพลาด: ' + err.message); }
                                         });
                                      }, 300);
                                   }, 'number');
                                }}
                                className="text-slate-300 hover:text-indigo-500 bg-white p-1.5 rounded-lg border border-slate-200 transition-colors shadow-sm"
                                title="แก้ไขยอดเงิน"
                              >
                                <Edit2 size={12} />
                              </button>
                           </div>
                        </div>
                        {e.note && (
                           <div className="text-sm bg-white p-2 rounded-lg border border-slate-100 text-slate-600 mt-1">
                              {e.note}
                           </div>
                        )}
                        <button 
                           onClick={() => {
                              showConfirm('ลบรายการ', 'คุณต้องการลบรายการนี้ใช่หรือไม่? ยอดจะถูกดึงกลับทันที', async () => {
                                 try {
                                    await deleteDoc(doc(db, 'expenses', e.id));
                                 } catch(err) {
                                    console.error(err);
                                    alert('ไม่สามารถลบรายการได้');
                                 }
                              });
                           }}
                           className="absolute top-4 right-4 bg-white hover:bg-red-50 text-slate-400 hover:text-red-500 w-8 h-8 rounded-full flex items-center justify-center border border-slate-200 transition-colors opacity-0 md:opacity-100 group-hover:opacity-100"
                           title="ลบรายการ"
                        >
                           <Trash2 size={14} />
                        </button>
                     </div>
                  ))}
               {expenses.filter(e => {
                  if (showTreasuryHistory === 'รับเงินกู้ยืม') return e.category === 'รับเงินกู้ยืม' || e.category === 'จ่ายคืนเงินกู้';
                  return e.category === showTreasuryHistory;
               }).length === 0 && (
                  <div className="text-center py-10 text-slate-400">
                     <HistoryIcon size={40} className="mx-auto mb-3 opacity-20" />
                     ไม่มีประวัติรายการ
                  </div>
               )}
            </div>
         </ModalWrapper>
      )}

      <ModalWrapper isOpen={showDepositModal} onClose={() => setShowDepositModal(false)} title="สรุปยอดนำฝาก (EOD)" icon={Wallet} noMaxHeight={true}>
        <div className="max-h-[70vh] overflow-y-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-slate-50 sticky top-0 shadow-sm z-10">
              <tr>
                <th className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">วันที่ (ส่งยอด)</th>
                <th className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">สาขา</th>
                <th className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap text-right">ยอดนำฝาก</th>
                <th className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap text-center">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stats.depositDetails && stats.depositDetails.length > 0 ? (
                stats.depositDetails.map((d, i) => (
                  <tr key={i} className={`transition-colors ${d.isEstimated ? 'bg-amber-50/30' : 'hover:bg-slate-50/50'}`}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {d.date}
                        {d.isEstimated && <span className="bg-amber-200 text-amber-800 text-[9px] px-1.5 py-0.5 rounded" title="ประเมินจากยอดขาย (ยังไม่ส่ง EOD)">ประเมิน</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{d.branch}</td>
                    <td className="px-4 py-3 text-right font-black text-blue-700 whitespace-nowrap">
                      ฿{d.amount.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <div className="flex flex-col items-center justify-center gap-1">
                          <span className={`px-2 py-1 rounded-md text-[10px] font-bold ${
                            d.status === 'อนุมัติแล้ว' || d.status === 'รับเงินแล้ว' || d.status === 'ยืนยันแล้ว'
                              ? 'bg-emerald-100 text-emerald-700' 
                              : d.isEstimated ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {d.status}
                          </span>
                          {!d.isEstimated && (
                              <button 
                                onClick={() => {
                                  setShowDepositModal(false);
                                  const dateStr = getIsoDate(d) || getLocalDateStr(d.createdAt);
                                  if (dateStr) setFilterDate(dateStr);
                                  setActiveTab('verifications');
                                }} 
                                className="text-[10px] text-indigo-600 underline hover:text-indigo-800"
                              >
                                ตรวจรับ
                              </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4" className="text-center py-8 text-slate-400">ไม่มีข้อมูลยอดนำฝากในช่วงเวลานี้</td>
                </tr>
              )}
            </tbody>
            {stats.depositDetails && stats.depositDetails.length > 0 && (
              <tfoot className="bg-slate-50 font-bold sticky bottom-0 shadow-[0_-1px_2px_rgba(0,0,0,0.05)]">
                <tr>
                  <td colSpan="2" className="px-4 py-3 text-right">รวมทั้งหมด</td>
                  <td className="px-4 py-3 text-right text-blue-800 text-lg">฿{stats.totalDeposit.toLocaleString()}</td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </ModalWrapper>

      <ModalWrapper 
        isOpen={!!selectedExpenseCategory} 
        onClose={() => setSelectedExpenseCategory(null)} 
        title={`รายละเอียด: ${selectedExpenseCategory?.category}`} 
        icon={ListChecks} 
        noMaxHeight={true}
      >
        <div className="max-h-[70vh] overflow-y-auto">
          <div className="mb-4 flex items-center justify-between text-sm">
            <span className="font-bold text-slate-700">สาขา: <span className="text-indigo-600">{selectedExpenseCategory?.branch}</span></span>
          </div>
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-slate-50 sticky top-0 shadow-sm z-10">
              <tr>
                <th className="px-4 py-3 font-semibold text-slate-700">วันที่</th>
                <th className="px-4 py-3 font-semibold text-slate-700">รายละเอียด</th>
                <th className="px-4 py-3 font-semibold text-slate-700 text-right">จำนวนเงิน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(() => {
                const currentMonthPrefix = getLocalYYYYMMDD(new Date()).substring(0, 7);
                const catExpenses = opexExpenses.filter(e => {
                  if (!selectedExpenseCategory) return false;
                  const iso = extractIsoDate(e.date);
                  const isCurrentMonth = Boolean(iso && iso.startsWith(currentMonthPrefix));
                  return isCurrentMonth && (e.branch || 'ไม่ระบุ') === selectedExpenseCategory.branch && e.category === selectedExpenseCategory.category;
                }).sort((a,b) => (toValidDate(b.date)?.getTime() || 0) - (toValidDate(a.date)?.getTime() || 0));

                if (catExpenses.length === 0) {
                  return (
                    <tr>
                      <td colSpan="3" className="text-center py-8 text-slate-400">ไม่มีข้อมูล</td>
                    </tr>
                  );
                }

                return catExpenses.map(e => {
                  let poOrder = null;
                  let extractedOrderNo = null;
                  const isAuto = e.note && e.note.includes('[อัตโนมัติ]');
                  
                  // รองรับรูปแบบ (เลขอ้างอิง: POxxx) และ เลี่ยงเคสที่ไม่เจอใน orders
                  if (e.note && e.note.includes('เลขอ้างอิง:')) {
                    const match = e.note.match(/เลขอ้างอิง:\s*([^)]+)/);
                    if (match && match[1]) {
                      extractedOrderNo = match[1].trim();
                      poOrder = orders.find(o => o.orderNo === extractedOrderNo);
                    }
                  } else if (isAuto) {
                    // Fallback for legacy test data that doesn't have orderNo in the note
                    const eIso = extractIsoDate(e.date);
                    poOrder = orders.find(o => 
                      (o.transactionType === 'branch_requisition' || o.transactionType === 'owner_purchase' || (o.note || '').includes('[อัตโนมัติ]')) &&
                      parseNumber(o.price) === parseNumber(e.amount) && 
                      eIso && getOrderIsoDate(o) === eIso
                    );
                    if (poOrder) {
                      extractedOrderNo = poOrder.orderNo;
                    }
                  }
                  
                  return (
                    <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">{toValidDate(e.date) ? toValidDate(e.date).toLocaleDateString('th-TH') : (e.date || '-')}</td>
                      <td className="px-4 py-3 max-w-[200px] truncate" title={e.note}>
                        {e.note || '-'}
                        {e.receiptUrl && (
                          <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[10px] text-indigo-600 hover:text-indigo-700 font-bold ml-2 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 transition-colors">
                            <ImageIcon size={10} /> รูป
                          </a>
                        )}
                        {(extractedOrderNo || isAuto) && (
                          <button 
                            onClick={() => setViewingPO(poOrder || { orderNo: extractedOrderNo || 'ไม่ระบุ', notFound: true, createdAt: e.date, customerName: e.branch, cart: [] })} 
                            className="inline-flex items-center gap-1 text-[10px] text-teal-600 hover:text-teal-700 font-bold ml-2 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-100 transition-colors"
                          >
                            <ListChecks size={10} /> ดูใบเบิก
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-black text-slate-700">฿{parseNumber(e.amount).toLocaleString()}</td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </ModalWrapper>

      <ModalWrapper 
        isOpen={!!viewingPO} 
        onClose={() => setViewingPO(null)} 
        title={`รายละเอียดใบสั่งซื้อ/เบิก: ${viewingPO?.orderNo}`} 
        icon={FileText} 
        noMaxHeight={true}
      >
        <div className="max-h-[70vh] overflow-y-auto">
          {viewingPO && (
            <div className="text-sm">
              <div className="mb-4 grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                <div>
                  <p className="text-xs text-slate-500 font-bold mb-1">วันที่ทำรายการ</p>
                  <p className="font-medium text-slate-800">{new Date(viewingPO.createdAt).toLocaleString('th-TH')}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 font-bold mb-1">สาขาที่ขอเบิก</p>
                  <p className="font-medium text-slate-800">{viewingPO.customerName || viewingPO.branch || '-'}</p>
                </div>
              </div>

              <h4 className="font-bold text-slate-700 mb-2">รายการสินค้า</h4>
              {viewingPO.notFound ? (
                <div className="bg-orange-50 text-orange-600 p-4 rounded-xl text-center font-bold">
                  ไม่สามารถโหลดรายละเอียดของใบเบิกนี้ได้ (อาจถูกลบไปแล้วหรือไม่อยู่ในระบบปัจจุบัน)
                </div>
              ) : (
                <table className="w-full text-left border-collapse mb-4">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="px-3 py-2 font-semibold text-slate-600">รายการ</th>
                      <th className="px-3 py-2 font-semibold text-slate-600 text-center">จำนวน</th>
                      <th className="px-3 py-2 font-semibold text-slate-600 text-right">รวม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 border-b border-slate-100">
                    {(viewingPO.cart || []).map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-800">{item.name}</p>
                          {item.price > 0 && <p className="text-[10px] text-slate-500">@{item.price.toLocaleString()}</p>}
                        </td>
                        <td className="px-3 py-2 text-center text-slate-600">{item.qty}</td>
                        <td className="px-3 py-2 text-right font-medium text-slate-800">฿{(item.price * item.qty).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan="2" className="px-3 py-3 text-right font-bold text-slate-600">มูลค่ารวม (ต้นทุน)</td>
                      <td className="px-3 py-3 text-right font-black text-rose-600">฿{(viewingPO.price || 0).toLocaleString()}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          )}
        </div>
      </ModalWrapper>
      <ModalWrapper 
        isOpen={showSimulatorModal} 
        onClose={() => setShowSimulatorModal(false)} 
        title="ทดลองคำนวณยอดเป้าหมาย (Simulator)" 
        icon={Calculator}
      >
        <div className="p-2 space-y-4">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button 
               onClick={() => setSimMode('profit')} 
               className={`flex-1 text-xs font-bold py-2 rounded-lg transition-colors ${simMode === 'profit' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
               ตั้งยอดขาย ➔ หากำไร
            </button>
            <button 
               onClick={() => setSimMode('target')} 
               className={`flex-1 text-xs font-bold py-2 rounded-lg transition-colors ${simMode === 'target' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
               ตั้งกำไร ➔ หายอดขาย
            </button>
          </div>
          
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
            <label className="block text-xs font-bold text-slate-700 mb-1">รายจ่ายต่อเดือน (OPEX) บาท</label>
            <input type="number" value={simOpex} onChange={(e) => setSimOpex(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-base font-bold" />
          </div>
          
          {simMode === 'profit' ? (
             <div className="space-y-4">
               <div className="grid grid-cols-2 gap-3">
                 <div>
                    <label className="block text-xs font-bold text-indigo-600 mb-1">ยอดขายคอร์สจำลอง</label>
                    <input type="number" value={simCourseSales} onChange={(e) => setSimCourseSales(e.target.value)} className="w-full border border-indigo-200 bg-indigo-50 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-sm font-bold text-indigo-700" />
                 </div>
                 <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">ต้นทุนคอร์ส (%)</label>
                    <input type="number" value={simCourseCostPct} onChange={(e) => setSimCourseCostPct(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-sm font-bold" />
                 </div>
                 
                 <div>
                    <label className="block text-xs font-bold text-teal-600 mb-1">ยอดขายสินค้าจำลอง</label>
                    <input type="number" value={simProductSales} onChange={(e) => setSimProductSales(e.target.value)} className="w-full border border-teal-200 bg-teal-50 rounded-xl px-3 py-2 outline-none focus:border-teal-500 text-sm font-bold text-teal-700" />
                 </div>
                 <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">ต้นทุนสินค้า (%)</label>
                    <input type="number" value={simProductCostPct} onChange={(e) => setSimProductCostPct(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-sm font-bold" />
                 </div>
               </div>
               
               {(() => {
                  const cs = parseFloat(simCourseSales || 0);
                  const ps = parseFloat(simProductSales || 0);
                  const cc = cs * (parseFloat(simCourseCostPct || 0) / 100);
                  const pc = ps * (parseFloat(simProductCostPct || 0) / 100);
                  const o = parseFloat(simOpex || 0);
                  const totalSales = cs + ps;
                  const totalCogs = cc + pc;
                  const grossProfit = totalSales - totalCogs;
                  const netProfit = grossProfit - o;
                  
                  return (
                    <div className="mt-4 p-4 bg-gradient-to-br from-indigo-50 to-white border border-indigo-100 rounded-xl space-y-3 shadow-sm">
                       <div className="flex justify-between items-center text-sm">
                         <span className="text-slate-600 font-medium">ยอดขายรวม</span>
                         <span className="font-bold">฿{totalSales.toLocaleString()}</span>
                       </div>
                       <div className="flex justify-between items-center text-sm">
                         <span className="text-slate-600 font-medium">ต้นทุนรวม (COGS)</span>
                         <span className="font-bold text-rose-500">- ฿{totalCogs.toLocaleString()}</span>
                       </div>
                       <div className="flex justify-between items-center text-sm">
                         <span className="text-slate-600 font-medium">กำไรขั้นต้น (Gross Profit)</span>
                         <span className="font-bold text-indigo-600">฿{grossProfit.toLocaleString()} ({(totalSales > 0 ? (grossProfit/totalSales)*100 : 0).toFixed(1)}%)</span>
                       </div>
                       <div className="border-t border-indigo-100 pt-3 flex justify-between items-center">
                         <span className="font-bold text-indigo-900">กำไรสุทธิคาดการณ์</span>
                         <span className={`text-2xl font-black ${netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                           {netProfit >= 0 ? '' : '-'}฿{Math.abs(netProfit).toLocaleString(undefined, {maximumFractionDigits:0})}
                         </span>
                       </div>
                    </div>
                  );
               })()}
             </div>
          ) : (
             <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">อัตรากำไรขั้นต้น (Gross Margin) เฉลี่ย %</label>
                  <input type="number" value={simMargin} onChange={(e) => setSimMargin(e.target.value)} className="w-full border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-lg font-bold" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-indigo-600 mb-1">เป้าหมายกำไรสุทธิ (บาท)</label>
                  <input type="number" value={simTargetProfit} onChange={(e) => setSimTargetProfit(e.target.value)} className="w-full border-2 border-indigo-200 rounded-xl px-3 py-2 outline-none focus:border-indigo-500 text-lg font-black text-indigo-700 bg-indigo-50" />
                </div>
                
                {(() => {
                   const m = parseFloat(simMargin) / 100;
                   const o = parseFloat(simOpex || 0);
                   const t = parseFloat(simTargetProfit || 0);
                   const breakEven = m > 0 ? o / m : 0;
                   const reqSales = m > 0 ? (o + t) / m : 0;
                   return (
                      <div className="mt-4 space-y-3">
                         <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-xl flex justify-between items-center">
                           <span className="text-sm font-bold text-emerald-600">ยอดขายเพื่อคุ้มทุน</span>
                           <span className="text-xl font-black text-emerald-700">฿{breakEven.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                         </div>
                         <div className="bg-indigo-600 text-white p-4 rounded-xl flex justify-between items-center">
                           <span className="text-sm font-medium">ยอดขายเพื่อให้ได้เป้า</span>
                           <span className="text-2xl font-black">฿{reqSales.toLocaleString(undefined, {maximumFractionDigits:0})}</span>
                         </div>
                      </div>
                   );
                })()}
             </div>
          )}
        </div>
      </ModalWrapper>
    </div>
  );
}
