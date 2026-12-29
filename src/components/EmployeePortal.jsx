import React, { useState, useMemo, useEffect } from 'react';
import { Clock, Calendar, CheckCircle, UserCheck, UserMinus, X, User, LogOut, Send, Check, XCircle, History, DollarSign, Wallet, ShoppingCart, Lock, Trash2, FileText, ShieldAlert, Gift, Percent, Edit3, RotateCcw, ArrowRight, Receipt, Printer, ExternalLink, ChevronRight, AlertCircle, Eye, Users, TrendingUp, Package, Sparkles, BarChart3, PieChart, ShoppingBag, Layers, Award, Coins, ArrowUpRight, Camera, Image as ImageIcon } from 'lucide-react';
import { db, getCol, storage } from '../config/firebase';
import { addDoc, updateDoc, doc, deleteDoc, onSnapshot, deleteField } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import PayslipModal from './PayslipModal';
import { parseNumber, getLocalYYYYMMDD, normalizeBranchName, parseThaiDate } from '../utils/parse';
import { getOrderStatus, isInPayrollMonth } from '../utils/dateUtils';
import { calculateEmployeeMonthlyPayroll, calculateServiceLogFee, calculateEmployeeCommissionDetails, calculateTieredCommission, DEFAULT_TIERED_COURSE_COMMISSION } from '../utils/payrollUtils';
import { computeBranchMonthlyEodCourseProductTotals } from './DailySalesBannerChart';
import { isExpensePaid } from './FinancialDashboard';
import EmploymentContractModal from './EmploymentContractModal';
import ClockOutSummaryModal from './ClockOutSummaryModal';
import DailyInspirationCard from './DailyInspirationCard';
import TieredCommissionProgressCard from './TieredCommissionProgressCard';

export default function EmployeePortal({
  employee,
  attendance = [],
  leaves = [],
  advancePayments = [],
  requisitions = [],
  histories = [],
  branches = [],
  dailySales = [],
  serviceLogs = [],
  orders = [],
  bookings = [],
  masterCourses = [],
  courses = [],
  expenses = [],
  appSettings = {},
  onClose,
  onClockIn,
  onClockOut,
  onGoToPOS,
  onChangePin,
  isAdmin,
  onDeleteServiceLog
}) {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [scheduleSubTab, setScheduleSubTab] = useState('schedule');
  const [requestsSubTab, setRequestsSubTab] = useState('leave');
  const [incomeSubTab, setIncomeSubTab] = useState('summary'); // 'summary' | 'service' | 'product' | 'course'
  const [scheduleMonth, setScheduleMonth] = useState(getLocalYYYYMMDD().substring(0, 7));
  const [payrollMonth, setPayrollMonth] = useState(getLocalYYYYMMDD().substring(0, 7));
  const [calendarSelection, setCalendarSelection] = useState([]);
  const [showPayslip, setShowPayslip] = useState(false);
  const [showClockOutSummary, setShowClockOutSummary] = useState(false);
  const [selectedPosReceipt, setSelectedPosReceipt] = useState(null);
  const [leaveForm, setLeaveForm] = useState({ leaveType: 'ลาป่วย', startDate: '', endDate: '', reason: '', dates: [], replacementDate: '' });
  const [advanceForm, setAdvanceForm] = useState({ amount: '', reason: '' });
  const [suppliesForm, setSuppliesForm] = useState({ itemName: '', quantity: '', reason: '' });
  const [purchaseForm, setPurchaseForm] = useState({
    date: getLocalYYYYMMDD(),
    itemName: '',
    amount: '',
    category: 'ค่าอุปกรณ์/เบิกจิปาถะ',
    vendor: '',
    note: '',
    status: 'จ่ายแล้ว',
    receiptFile: null,
    receiptPreview: null
  });
  const [isSubmittingPurchase, setIsSubmittingPurchase] = useState(false);
  const [previewReceiptImage, setPreviewReceiptImage] = useState(null);
  const [localExpenses, setLocalExpenses] = useState(expenses || []);

  useEffect(() => {
    if (expenses && expenses.length > 0) {
      setLocalExpenses(expenses);
    }
  }, [expenses]);

  useEffect(() => {
    try {
      const unsub = onSnapshot(getCol('expenses'), (snap) => {
        setLocalExpenses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }, (err) => console.error("Error listening to expenses in EmployeePortal:", err));
      return () => unsub();
    } catch (err) {
      console.error("Failed to subscribe to expenses:", err);
    }
  }, []);
  const [serviceForm, setServiceForm] = useState({ date: getLocalYYYYMMDD(), type: 'ค่ามือ', amount: '', note: '' });
  const [benefitForm, setBenefitForm] = useState({ show: false, type: '', amount: '', note: '' });
  const [isSubmittingBenefit, setIsSubmittingBenefit] = useState(false);
  const [isSubmittingService, setIsSubmittingService] = useState(false);
  const [isSubmittingLeave, setIsSubmittingLeave] = useState(false);
  const [isSubmittingAdvance, setIsSubmittingAdvance] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [showContract, setShowContract] = useState(false);
  const [isOwnerPayrollUnlocked, setIsOwnerPayrollUnlocked] = useState(false);
  const [isEditingPayroll, setIsEditingPayroll] = useState(false);
  const [isSavingPayroll, setIsSavingPayroll] = useState(false);
  const [localOverrides, setLocalOverrides] = useState(employee.payrollOverrides || {});
  const [payrollEditForm, setPayrollEditForm] = useState({
    baseSalary: '',
    totalCommission: '',
    totalServiceFees: '',
    totalFoodAllowance: '',
    diligenceAllowance: '',
    totalAdvances: '',
    totalPendingDebt: ''
  });

  useEffect(() => {
    setLocalOverrides(employee.payrollOverrides || {});
  }, [employee.id, employee.payrollOverrides]);

  const usedAnnualLeave = useMemo(() => {
    // Check approved annual leaves in the current year
    const currentYear = new Date().getFullYear().toString();
    return leaves.filter(l => 
       l.employeeId === employee.id && 
       l.leaveType === 'ลาพักร้อน' && 
       l.status === 'อนุมัติ' && 
       (l.startDate || '').startsWith(currentYear)
    ).length;
  }, [leaves, employee]);

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setIsUploadingImage(true);
    try {
        const reader = new FileReader();
        reader.onload = async (event) => {
            const img = new Image();
            img.onload = async () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 300;
                const MAX_HEIGHT = 300;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                } else {
                    if (height > MAX_HEIGHT) {
                        width *= MAX_HEIGHT / height;
                        height = MAX_HEIGHT;
                    }
                }
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
                await updateDoc(doc(db, 'employees', employee.id), { profileImage: dataUrl });
                setIsUploadingImage(false);
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    } catch (err) {
        alert('เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ: ' + err.message);
        setIsUploadingImage(false);
    }
  };
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Change PIN form
  const [pinForm, setPinForm] = useState({ oldPin: '', newPin: '', confirmPin: '' });
  const [pinFormMessage, setPinFormMessage] = useState({ type: '', text: '' });
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);

  const handleChangePin = async (e) => {
    e.preventDefault();
    setPinFormMessage({ type: '', text: '' });
    const { oldPin, newPin, confirmPin } = pinForm;
    const currentPin = String(employee.pin || '1234');

    if (oldPin !== currentPin) {
      setPinFormMessage({ type: 'error', text: 'PIN เดิมไม่ถูกต้อง' });
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setPinFormMessage({ type: 'error', text: 'PIN ใหม่ต้องเป็นตัวเลข 4 หลัก' });
      return;
    }
    if (newPin !== confirmPin) {
      setPinFormMessage({ type: 'error', text: 'PIN ใหม่และยืนยัน PIN ไม่ตรงกัน' });
      return;
    }
    if (newPin === oldPin) {
      setPinFormMessage({ type: 'error', text: 'PIN ใหม่ต้องไม่ซ้ำกับ PIN เดิม' });
      return;
    }

    setIsSubmittingPin(true);
    try {
      if (typeof onChangePin === 'function') {
        const res = await onChangePin(newPin);
        if (res && res.ok === false) throw new Error(res.error || 'บันทึกไม่สำเร็จ');
      } else {
        await updateDoc(doc(db, 'employees', employee.id), { pin: String(newPin) });
      }
      setPinFormMessage({ type: 'success', text: 'เปลี่ยน PIN สำเร็จ' });
      setPinForm({ oldPin: '', newPin: '', confirmPin: '' });
    } catch (err) {
      setPinFormMessage({ type: 'error', text: 'เกิดข้อผิดพลาด: ' + err.message });
    }
    setIsSubmittingPin(false);
  };

  // Computed data
  const myLeaves = useMemo(() => leaves.filter(l => l.employeeId === employee.id).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)), [leaves, employee.id]);
  const myAttendance = useMemo(() => attendance.filter(a => a.employeeId === employee.id).sort((a,b) => new Date(b.date) - new Date(a.date)), [attendance, employee.id]);
  const myAdvances = useMemo(() => advancePayments.filter(a => a.employeeId === employee.id).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)), [advancePayments, employee.id]);
  const myRequisitions = useMemo(() => requisitions.filter(r => r.employeeId === employee.id).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)), [requisitions, employee.id]);
  const myPurchases = useMemo(() => {
    return (localExpenses || [])
      .filter(e => {
        const isMyRecord = e.employeeId === employee.id || (e.source === 'store_purchase' && e.employeeName === employee.name);
        const isMyBranch = !e.employeeId && e.branch && normalizeBranchName(e.branch) === normalizeBranchName(employee.branch);
        return isMyRecord || (e.source === 'store_purchase' && isMyBranch);
      })
      .sort((a, b) => new Date(b.createdAt || b.date) - new Date(a.createdAt || a.date));
  }, [localExpenses, employee.id, employee.name, employee.branch]);

  const commissionDetails = useMemo(() => {
    const base = calculateEmployeeCommissionDetails(employee, payrollMonth, {
      histories,
      orders,
      masterCourses,
      tieredCourseCommission: appSettings?.tieredCourseCommission || null
    });
    // 🌟 ยึดทั้งยอดขายคอร์ส และยอดขายสินค้า/ครีม สะสมจากใบส่งยอด (EOD) ของสาขาให้ตรงกัน 100% ทุกหน้าจอ
    if (Array.isArray(dailySales) && dailySales.length > 0) {
      const eodBranch = employee?.branch || 'เฉวง';
      const { mtdCourseTotal, mtdProductTotal } = computeBranchMonthlyEodCourseProductTotals({
        dailySales,
        orders,
        histories,
        selectedBranch: eodBranch,
        monthPrefix: payrollMonth,
      });
      if (mtdCourseTotal > 0 || mtdProductTotal > 0) {
        const tierCfg = appSettings?.tieredCourseCommission || DEFAULT_TIERED_COURSE_COMMISSION;
        const rateCourse = parseFloat(employee?.commissionRate) || 3;
        const rateProduct = parseFloat(employee?.productCommissionRate) || 2;
        const useTiered = tierCfg && tierCfg.enabled !== false;
        const eodTierInfo = useTiered ? calculateTieredCommission(mtdCourseTotal, tierCfg) : null;
        const eodCourseComm = useTiered
          ? (eodTierInfo?.totalCommission || 0)
          : Math.ceil(mtdCourseTotal * (rateCourse / 100));
        const eodProductComm = Math.ceil(mtdProductTotal * (rateProduct / 100));
        return {
          ...base,
          totalCourseSales: mtdCourseTotal,
          totalCourseCommission: eodCourseComm,
          totalProductSales: mtdProductTotal,
          totalProductCommission: eodProductComm,
          courseTierInfo: eodTierInfo || base.courseTierInfo,
        };
      }
    }
    return base;
  }, [employee, payrollMonth, histories, orders, dailySales, masterCourses, appSettings]);

  const payrollEmployee = useMemo(() => {
     const basePayroll = calculateEmployeeMonthlyPayroll(employee, payrollMonth, {
        histories,
        serviceLogs,
        advancePayments,
        attendance,
        leaves,
        localOverrides,
        masterCourses,
        courses,
        orders,
        appSettings
     });
     const overrideKey = `${employee.id}_${payrollMonth}`;
     const monthOverride = localOverrides?.[overrideKey] || employee.payrollOverrides?.[payrollMonth] || {};
     const hasCommOverride = monthOverride.totalCommission !== undefined && monthOverride.totalCommission !== null && monthOverride.totalCommission !== '';
     const eodAutoComm = (commissionDetails?.totalCourseCommission || 0) + (commissionDetails?.totalProductCommission || 0);
     if (!hasCommOverride && eodAutoComm > 0) {
       const diff = eodAutoComm - (basePayroll.totalCommission || 0);
       return {
         ...basePayroll,
         autoCommission: eodAutoComm,
         totalCommission: eodAutoComm,
         productCommission: commissionDetails.totalProductCommission,
         courseCommission: commissionDetails.totalCourseCommission,
         totalProductSales: commissionDetails.totalProductSales,
         totalCourseSales: commissionDetails.totalCourseSales,
         grossEarnings: (basePayroll.grossEarnings || 0) + diff,
         totalIncome: (basePayroll.totalIncome || 0) + diff,
       };
     }
     return basePayroll;
  }, [histories, serviceLogs, advancePayments, attendance, leaves, employee, payrollMonth, localOverrides, masterCourses, courses, orders, appSettings, commissionDetails]);

  const myFilteredServiceLogs = useMemo(() => {
    return (serviceLogs || [])
      .filter(s => s.employeeId === employee.id && isInPayrollMonth(s, payrollMonth))
      .sort((a,b) => new Date(b.date) - new Date(a.date));
  }, [serviceLogs, employee.id, payrollMonth]);

  const totalFilteredServiceFees = useMemo(() => {
    return myFilteredServiceLogs.reduce((sum, s) => {
      const isCancelled = s.isCancelled || s.status === 'ยกเลิก' || s.status === 'cancelled';
      return sum + (isCancelled ? 0 : Math.ceil(calculateServiceLogFee(s)));
    }, 0);
  }, [myFilteredServiceLogs]);

  const handleStartEditPayroll = () => {
    if (!isAdmin && !isOwnerPayrollUnlocked) {
      const pass = window.prompt('กรอกรหัสผ่านเจ้าของร้านเพื่อปรับแก้ตัวเลขเงินเดือน:');
      if (pass === null) return;
      const masterPass = String(appSettings?.masterPasscode || '999999');
      if (String(pass).trim() !== masterPass) {
        alert('รหัสผ่านเจ้าของร้านไม่ถูกต้อง');
        return;
      }
      setIsOwnerPayrollUnlocked(true);
    }
    setPayrollEditForm({
      baseSalary: String(payrollEmployee.baseSalary ?? 0),
      totalCommission: String(payrollEmployee.totalCommission ?? 0),
      totalServiceFees: String(payrollEmployee.totalServiceFees ?? 0),
      totalFoodAllowance: String(payrollEmployee.totalFoodAllowance ?? 0),
      diligenceAllowance: String(payrollEmployee.diligenceAllowance ?? 0),
      totalAdvances: String(payrollEmployee.totalAdvances ?? 0),
      totalPendingDebt: String(payrollEmployee.totalPendingDebt ?? 0)
    });
    setIsEditingPayroll(true);
  };

  const handleSavePayrollOverride = async () => {
    setIsSavingPayroll(true);
    try {
      const newMonthOverride = {
        baseSalary: parseNumber(payrollEditForm.baseSalary),
        totalCommission: parseNumber(payrollEditForm.totalCommission),
        totalServiceFees: parseNumber(payrollEditForm.totalServiceFees),
        totalFoodAllowance: parseNumber(payrollEditForm.totalFoodAllowance),
        diligenceAllowance: parseNumber(payrollEditForm.diligenceAllowance),
        totalAdvances: parseNumber(payrollEditForm.totalAdvances),
        totalPendingDebt: parseNumber(payrollEditForm.totalPendingDebt),
        updatedAt: new Date().toISOString()
      };
      const updatedOverrides = {
        ...(employee.payrollOverrides || {}),
        ...localOverrides,
        [payrollMonth]: newMonthOverride
      };
      await updateDoc(doc(db, 'employees', employee.id), {
        payrollOverrides: updatedOverrides
      });
      setLocalOverrides(updatedOverrides);
      setIsEditingPayroll(false);
    } catch (err) {
      alert('บันทึกตัวเลขเงินเดือนไม่สำเร็จ: ' + err.message);
    }
    setIsSavingPayroll(false);
  };

  const handleResetPayrollOverride = async () => {
    if (!isAdmin && !isOwnerPayrollUnlocked) {
      const pass = window.prompt('กรอกรหัสผ่านเจ้าของร้านเพื่อรีเซ็ตตัวเลขเงินเดือน:');
      if (pass === null) return;
      const masterPass = String(appSettings?.masterPasscode || '999999');
      if (String(pass).trim() !== masterPass) {
        alert('รหัสผ่านเจ้าของร้านไม่ถูกต้อง');
        return;
      }
      setIsOwnerPayrollUnlocked(true);
    }

    if (!window.confirm('ต้องการรีเซ็ตตัวเลขเงินเดือนเดือนนี้กลับไปใช้ยอดที่ระบบคำนวณอัตโนมัติแบบเรียลไทม์ใช่หรือไม่?\n(ระบบจะคำนวณจากวันทำงาน ยอดขาย และค่าบริการจริง)')) return;
    setIsSavingPayroll(true);
    try {
      const updatedOverrides = {
        ...(employee.payrollOverrides || {}),
        ...localOverrides
      };
      delete updatedOverrides[payrollMonth];
      await updateDoc(doc(db, 'employees', employee.id), {
        payrollOverrides: updatedOverrides,
        [`payrollOverrides.${payrollMonth}`]: deleteField()
      });
      setLocalOverrides(updatedOverrides);
      if (employee.payrollOverrides) {
        delete employee.payrollOverrides[payrollMonth];
      }
      setIsEditingPayroll(false);
      alert('รีเซ็ตตัวเลขเงินเดือนกลับเป็นค่าตามระบบเรียลไทม์เรียบร้อยแล้ว');
    } catch (err) {
      alert('รีเซ็ตไม่สำเร็จ: ' + err.message);
    }
    setIsSavingPayroll(false);
  };
  
  // Calculate Branch Target Progress
  const branchTargetStats = useMemo(() => {
     const now = new Date();
     const currentMonth = now.getMonth();
     const currentYear = now.getFullYear();
     const currentMonthStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
     
     // Handle branch name mismatch (e.g. "เฉวง" vs "สาขาเฉวง")
     const empBranch = employee.branch || '';
     const cleanBranch = empBranch.replace('สาขา', '').trim();
     const altBranch = empBranch.startsWith('สาขา') ? cleanBranch : 'สาขา' + cleanBranch;
     const validBranches = branches.map(b => b.name || b.id).filter(b => b && b !== 'ทั้งหมด');
     const firstClean = String(validBranches[0] || '').replace('สาขา', '').trim();
     const isFirstBranch = cleanBranch && (!firstClean || cleanBranch === firstClean);
     const hasHQBranch = validBranches.includes('สำนักงานใหญ่');

     const resolveTarget = (mapObj) => {
       if (!mapObj) return 0;
       if (isFirstBranch && !hasHQBranch && parseNumber(mapObj['สำนักงานใหญ่']) > 0) {
         return parseNumber(mapObj['สำนักงานใหญ่']);
       }
       return parseNumber(mapObj[empBranch] || mapObj[altBranch] || mapObj[cleanBranch] || 0);
     };
     
     let branchSales = 0;
     let courseSales = 0;
     let productSales = 0;
     let hasOrderSales = false;

     const UNPAID_ORDER_STATUSES = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ', 'รอประเมินราคา', 'ยกเลิก', 'cancelled', 'canceled'];

     orders.forEach(o => {
       if (!o.createdAt) return;
       const oStatus = String(o.status || '').trim();
       if (UNPAID_ORDER_STATUSES.includes(oStatus) || (o.status && getOrderStatus(o) === 'ยกเลิก')) return;
       const d = new Date(o.createdAt);
       const isSameMonth = d.getMonth() === currentMonth && d.getFullYear() === currentYear;
       const oClean = String(o.branch || '').replace('สาขา', '').trim();
       const isSameBranch = o.branch === empBranch || o.branch === altBranch || (cleanBranch && oClean === cleanBranch);
       if (isSameMonth && isSameBranch) {
         const isPO = o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า');
         const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
         const isStore = o.transactionType === 'store_use' || o.isStoreUse || (o.courseName || '').includes('[เบิกใช้');
         if (!isPO && !isReq && !isStore && o.source !== 'POS_Parked' && !o.mergedIntoPosOrderNo) {
           let p = parseNumber(o.price);
           if (o.orderChannel === 'shopee' && o.shopeeNetReceived !== undefined) {
             p = parseNumber(o.shopeeNetReceived);
           }
           let debtPaymentAmt = 0;
           let cSales = 0, pSales = 0;
           if (o.cartItems && Array.isArray(o.cartItems)) {
             o.cartItems.forEach(item => {
               if (item.type === 'debt_payment') debtPaymentAmt += (parseNumber(item.price) * parseNumber(item.qty || 1));
               else if (item.type === 'course') cSales += (parseNumber(item.price) * parseNumber(item.qty || 1));
               else if (item.type === 'product') pSales += (parseNumber(item.price) * parseNumber(item.qty || 1));
             });
           }
           const actualSales = Math.max(0, p - debtPaymentAmt);
           branchSales += actualSales;
           hasOrderSales = true;
           if (cSales === 0 && pSales === 0 && actualSales > 0) cSales = actualSales;
           const totalCP = cSales + pSales;
           if (totalCP > 0) {
             courseSales += (cSales / totalCP) * actualSales;
             productSales += (pSales / totalCP) * actualSales;
           }
         }
       }
     });

     // เฉพาะกรณีที่ไม่มีข้อมูล orders ของสาขานี้เลย (เช่น ข้อมูลเดือนเก่าก่อนมีระบบ POS) จึงใช้ข้อมูลจาก dailySales แทน เพื่อไม่ให้เกิดการนับยอดซ้ำซ้อน
     if (!hasOrderSales) {
       dailySales.forEach(d => {
         if (!d || d.manualTransfer === undefined) return;
         const dClean = String(d.branch || '').replace('สาขา', '').trim();
         const isSameBranch = d.branch === empBranch || d.branch === altBranch || (cleanBranch && dClean === cleanBranch);
         if (!isSameBranch) return;
         let iso = '';
         if (d.date && d.date.includes('/')) {
           const parts = d.date.split('/');
           if (parts.length === 3) {
             let [day, month, year] = parts;
             year = String(parseInt(year) > 2500 ? parseInt(year) - 543 : year);
             iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
           }
         } else if (d.createdAt) {
           const dt = new Date(d.createdAt);
           if (!isNaN(dt.getTime())) {
             iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
           }
         }
         if (iso.startsWith(currentMonthStr)) {
           branchSales += parseNumber(d.manualTransfer || 0) + parseNumber(d.difference || 0);
         }
       });
     }
     
     const target = resolveTarget(appSettings?.branchTargets);
     const courseTarget = resolveTarget(appSettings?.courseTargets);
     const productTarget = resolveTarget(appSettings?.productTargets);
     
     const percent = target > 0 ? Math.min(100, (branchSales / target) * 100) : 0;

     const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
     const todayDate = now.getDate();
     const remainingDays = Math.max(1, daysInMonth - todayDate + 1);
     const remainingAmount = Math.max(0, target - branchSales);
     const dailyNeeded = remainingAmount > 0 ? Math.ceil(remainingAmount / remainingDays) : 0;
     const baseDailyTarget = target > 0 ? Math.ceil(target / daysInMonth) : 0;
     const currentDailyAvg = todayDate > 0 ? Math.round(branchSales / todayDate) : 0;
     
     return {
       branchSales,
       target,
       percent,
       courseSales,
       courseTarget,
       productSales,
       productTarget,
       daysInMonth,
       remainingDays,
       remainingAmount,
       dailyNeeded,
       baseDailyTarget,
       currentDailyAvg
     };
  }, [orders, dailySales, appSettings, employee.branch, branches]);

  const handleSubmitService = async (e) => {
    e.preventDefault();
    if (!serviceForm.amount || !serviceForm.date) {
       alert("กรุณากรอกข้อมูลให้ครบถ้วน");
       return;
    }
    setIsSubmittingService(true);
    try {
       await addDoc(getCol('service_logs'), {
          ...serviceForm,
          amount: parseNumber(serviceForm.amount),
          employeeId: employee.id,
          employeeName: employee.name,
          branch: employee.branch,
          createdAt: new Date().toISOString()
       });
       alert("บันทึกค่ามือเรียบร้อยแล้ว");
       setServiceForm({ ...serviceForm, amount: '', note: '' });
    } catch(err) {
       console.error(err);
       alert("เกิดข้อผิดพลาด");
    }
    setIsSubmittingService(false);
  };
  
  const today = getLocalYYYYMMDD();
  const todayAtt = myAttendance.find(a => a.date === today);
  const isActiveShift = todayAtt && !todayAtt.clockOut;

  const todayStr = new Date().toLocaleDateString('th-TH');
  const targetBranchNorm = normalizeBranchName(todayAtt?.branch || employee.branch);
  const hasSubmittedEOD = dailySales?.some(d =>
     normalizeBranchName(d.branch) === targetBranchNorm &&
     (d.date === today || d.date === todayStr || getLocalYYYYMMDD(parseThaiDate(d.date)) === today)
  );
  
  const hasClockedOutToday = todayAtt && todayAtt.clockOut;
  const neverClockedInToday = !todayAtt;
  
  const canAccessPOS = isAdmin || 
                       isActiveShift || 
                       (hasClockedOutToday && !hasSubmittedEOD);
  const isPosLocked = !canAccessPOS;

  // Force active tab to dashboard if not active shift (unless admin), except for requests_group
  useEffect(() => {
     if (!isAdmin && !isActiveShift && activeTab !== 'dashboard' && activeTab !== 'requests_group') {
        setActiveTab('dashboard');
     }
  }, [isAdmin, isActiveShift, activeTab]);
  const handleSaveBenefitRequest = async (e) => {
    e.preventDefault();
    setIsSubmittingBenefit(true);
    try {
        const reqTitle = benefitForm.type === 'product_limit' ? 'เบิกวงเงินผลิตภัณฑ์' : 'เบิกค่าชุดยูนิฟอร์ม';
        const data = {
           employeeId: employee.id,
           employeeName: employee.name,
           benefitType: benefitForm.type,
           itemName: reqTitle,
           quantity: Number(benefitForm.amount),
           amount: Number(benefitForm.amount),
           reason: benefitForm.note,
           status: 'รออนุมัติ',
           createdAt: new Date().toISOString(),
           updatedAt: new Date().toISOString()
        };
        // Store in employee_requisitions so it shows up in "Requests Summary" easily,
        // and HR can approve it in "Requests/Supplies" view.
        await addDoc(getCol('employee_requisitions'), data);
        alert('ส่งคำขอใช้สิทธิ์สำเร็จ กรุณารอผู้อนุมัติ');
        setBenefitForm({ show: false, type: '', amount: '', note: '' });
    } catch (err) {
        alert('เกิดข้อผิดพลาด: ' + err.message);
    }
    setIsSubmittingBenefit(false);
  };

  const handleSaveLeave = async (e) => {
    e.preventDefault();
    if (!leaveForm.dates || leaveForm.dates.length === 0) {
        alert('กรุณาเลือกวันที่ต้องการลาบนปฏิทินก่อนครับ');
        return;
    }
    setIsSubmittingLeave(true);
    try {
        const batchPromises = leaveForm.dates.map(dateStr => {
            const finalReason = leaveForm.leaveType === 'สลับวันหยุด' 
                ? `ขอสลับวันหยุด โดยจะมาทำงานชดเชยในวันที่ ${new Date(leaveForm.replacementDate).toLocaleDateString('th-TH')} (เหตุผล: ${leaveForm.reason})`
                : leaveForm.reason;
                
            const data = {
               employeeId: employee.id,
               employeeName: employee.name,
               leaveType: leaveForm.leaveType,
               startDate: dateStr,
               endDate: dateStr,
               reason: finalReason,
               replacementDate: leaveForm.leaveType === 'สลับวันหยุด' ? leaveForm.replacementDate : null,
               status: 'รออนุมัติ',
               createdAt: new Date().toISOString(),
               updatedAt: new Date().toISOString()
            };
            return addDoc(getCol('employee_leaves'), data);
        });
        
        await Promise.all(batchPromises);
        
        alert('ส่งคำขอลาสำเร็จ กรุณารอผู้จัดการอนุมัติ');
        setLeaveForm({ leaveType: 'ลาป่วย', startDate: '', endDate: '', reason: '', dates: [], replacementDate: '' });
        setCalendarSelection([]);
        setActiveTab('dashboard');
    } catch(err) {
        alert('เกิดข้อผิดพลาด: ' + err.message);
    }
    setIsSubmittingLeave(false);
  };

  const internalDeleteServiceLog = async (logId) => {
    if (onDeleteServiceLog) {
       onDeleteServiceLog(logId);
       return;
    }
    try {
      await deleteDoc(doc(db, 'service_logs', logId));
      alert('ลบข้อมูลเรียบร้อยแล้ว');
    } catch (err) {
      alert('เกิดข้อผิดพลาด: ' + err.message);
    }
  };

  const handleSaveAdvance = async (e) => {
    e.preventDefault();
    if (isNaN(advanceForm.amount) || advanceForm.amount <= 0) {
        alert('กรุณาระบุจำนวนเงินที่ถูกต้อง');
        return;
    }
    setIsSubmittingAdvance(true);
    try {
        const data = {
           employeeId: employee.id,
           employeeName: employee.name,
           amount: Number(advanceForm.amount),
           reason: advanceForm.reason,
           status: 'รออนุมัติ',
           createdAt: new Date().toISOString(),
           updatedAt: new Date().toISOString()
        };
        await addDoc(getCol('advance_payments'), data);
        alert('ส่งคำขอเบิกเงินสำเร็จ กรุณารอผู้จัดการอนุมัติ');
        setAdvanceForm({ amount: '', reason: '' });
    } catch(err) {
        alert('เกิดข้อผิดพลาด: ' + err.message);
    }
    setIsSubmittingAdvance(false);
  };
  const [isSubmittingSupplies, setIsSubmittingSupplies] = useState(false);
  
  const handleSaveSupplies = async (e) => {
    e.preventDefault();
    if (!suppliesForm.itemName || !suppliesForm.quantity) {
        alert('กรุณาระบุชื่อของใช้และจำนวน');
        return;
    }
    setIsSubmittingSupplies(true);
    try {
        const data = {
           employeeId: employee.id,
           employeeName: employee.name,
           itemName: suppliesForm.itemName,
           quantity: suppliesForm.quantity,
           reason: suppliesForm.reason,
           status: 'รออนุมัติ',
           createdAt: new Date().toISOString(),
           updatedAt: new Date().toISOString()
        };
        await addDoc(getCol('employee_requisitions'), data);
        alert('ส่งคำขอเบิกของใช้สำเร็จ กรุณารอผู้จัดการอนุมัติ');
        setSuppliesForm({ itemName: '', quantity: '', reason: '' });
    } catch(err) {
        alert('เกิดข้อผิดพลาด: ' + err.message);
    }
    setIsSubmittingSupplies(false);
  };

  const handleSavePurchase = async (e) => {
    e.preventDefault();
    if (!purchaseForm.itemName || !purchaseForm.amount) {
      alert('กรุณาระบุชื่อรายการและจำนวนเงิน');
      return;
    }
    const numAmount = parseNumber(purchaseForm.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      alert('กรุณาระบุจำนวนเงินที่ถูกต้อง');
      return;
    }

    setIsSubmittingPurchase(true);
    try {
      let receiptUrl = null;
      if (purchaseForm.receiptFile) {
        try {
          const fileExt = purchaseForm.receiptFile.name.split('.').pop() || 'jpg';
          const fileName = `receipts/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
          const storageRef = ref(storage, fileName);
          await uploadBytes(storageRef, purchaseForm.receiptFile);
          receiptUrl = await getDownloadURL(storageRef);
        } catch (uploadErr) {
          console.error("Image upload failed:", uploadErr);
          alert("อัปโหลดรูปภาพไม่สำเร็จ จะบันทึกข้อมูลโดยไม่มีรูปภาพ");
        }
      }

      const isPaid = purchaseForm.status === 'จ่ายแล้ว';
      const purchaseDoc = {
        title: purchaseForm.itemName.trim(),
        itemName: purchaseForm.itemName.trim(),
        amount: numAmount,
        category: purchaseForm.category || 'ค่าอุปกรณ์/เบิกจิปาถะ',
        date: purchaseForm.date || getLocalYYYYMMDD(),
        branch: employee.branch || 'สำนักงานใหญ่',
        employeeId: employee.id,
        employeeName: employee.name,
        vendor: purchaseForm.vendor?.trim() || '',
        note: purchaseForm.note?.trim() || '',
        status: purchaseForm.status || 'จ่ายแล้ว',
        paymentStatus: isPaid ? 'paid' : 'unpaid',
        source: 'store_purchase',
        receiptUrl: receiptUrl,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await addDoc(getCol('expenses'), purchaseDoc);
      alert(isPaid
        ? 'บันทึกซื้อของสำเร็จ! ยอดนี้ถูกนำไปคิดในค่าใช้จ่ายร้านเรียบร้อย'
        : 'บันทึกซื้อของสำเร็จ! (สถานะ: ยังไม่จ่าย จะยังไม่คิดเข้าค่าใช้จ่ายร้านจนกว่าจะกด "จ่ายแล้ว")'
      );

      setPurchaseForm({
        date: getLocalYYYYMMDD(),
        itemName: '',
        amount: '',
        category: 'ค่าอุปกรณ์/เบิกจิปาถะ',
        vendor: '',
        note: '',
        status: 'จ่ายแล้ว',
        receiptFile: null,
        receiptPreview: null
      });
    } catch (err) {
      console.error("Save purchase failed:", err);
      alert('เกิดข้อผิดพลาดในการบันทึก: ' + err.message);
    }
    setIsSubmittingPurchase(false);
  };

  const handleTogglePurchaseStatus = async (item) => {
    try {
      const isPaid = isExpensePaid(item);
      const nextStatus = isPaid ? 'ยังไม่จ่าย' : 'จ่ายแล้ว';
      const nextPaymentStatus = isPaid ? 'unpaid' : 'paid';

      await updateDoc(doc(db, 'expenses', item.id), {
        status: nextStatus,
        paymentStatus: nextPaymentStatus,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      console.error("Toggle status failed:", err);
      alert('ไม่สามารถอัปเดตสถานะได้: ' + err.message);
    }
  };

  const handleDeletePurchase = async (id) => {
    if (!window.confirm('คุณต้องการลบรายการซื้อของนี้ใช่หรือไม่?')) return;
    try {
      await deleteDoc(doc(db, 'expenses', id));
    } catch (err) {
      console.error("Delete purchase failed:", err);
      alert('ลบไม่สำเร็จ: ' + err.message);
    }
  };


  return (
    <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[200] flex flex-col animate-in fade-in duration-300">
      {/* Header */}
      <div className="bg-white px-4 md:px-6 py-4 border-b border-slate-200 flex items-center shadow-sm">
        {/* Left: Employee Info */}
        <div className="flex items-center gap-3 md:gap-4">
          <label className="relative w-10 h-10 md:w-12 md:h-12 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center cursor-pointer hover:bg-indigo-200 overflow-hidden shadow-sm transition-colors shrink-0">
            {employee.profileImage ? (
                <img src={employee.profileImage} alt="Profile" className="w-full h-full object-cover" />
            ) : (
                <User size={24} />
            )}
            {isUploadingImage && (
                <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                </div>
            )}
            <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={isUploadingImage} />
          </label>
          <div>
            <h2 className="text-lg md:text-xl font-black text-slate-800 leading-tight">{employee.name}</h2>
            <p className="text-xs md:text-sm font-bold text-slate-500">สาขาประจำ: {employee.branch}</p>
          </div>
        </div>
        {/* Center: POS Button - same style as POS page */}
        <div className="flex-1 flex justify-center">
          <button
            onClick={() => {
              if (isPosLocked) return; // เหตุผลแสดงบนปุ่ม/ในหน้าแดชบอร์ดแล้ว
              onClose();
              if (onGoToPOS) onGoToPOS();
            }}
            className={`flex items-center gap-2 px-4 py-2 font-semibold rounded-xl transition-all duration-200 ${isPosLocked ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none' : 'bg-emerald-500 hover:bg-emerald-400 text-white shadow-lg shadow-emerald-900/30 hover:shadow-emerald-900/40 active:scale-[0.98]'}`}
            title={isPosLocked ? (neverClockedInToday ? "ต้องกดเข้างานก่อนจึงจะใช้งาน POS ได้" : "ส่งยอดประจำวันเรียบร้อยแล้ว") : "ไปยังหน้า POS"}
          >
            {isPosLocked ? <ShieldAlert size={20} /> : <ShoppingCart size={20} />}
            <span>POS {isPosLocked && '(ล็อค)'}</span>
          </button>
        </div>
        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          <button onClick={() => setShowContract(true)} className="p-2 md:py-2 md:px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 font-bold rounded-xl flex items-center gap-2 transition-colors" title="ดูหนังสือสัญญา">
            <FileText size={18} /> <span className="hidden md:inline text-sm">สัญญา</span>
          </button>
          <button onClick={() => { localStorage.removeItem('selectedBranch'); localStorage.removeItem('userRole'); localStorage.removeItem('admin_session_exp'); localStorage.removeItem('personalEmployeeId'); window.location.reload(); }} className="p-2 md:py-2 md:px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-2 transition-colors">
            <LogOut size={18} /> <span className="hidden md:inline text-sm">ออกจากระบบ</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-auto p-4 md:p-8 flex flex-col md:flex-row gap-6 max-w-7xl mx-auto w-full">
         
         {/* Navigation Tabs (Desktop sidebar) */}
         <div className="hidden md:flex flex-col w-64 gap-2 shrink-0">
            {[
               { id: 'dashboard', icon: Clock, label: 'ลงเวลา' },
               { id: 'requests_group', icon: Send, label: 'คำร้อง (ลา/เบิก)' },
               ...((isActiveShift || isAdmin) ? [
                  { id: 'service', icon: Wallet, label: 'ดูรายได้' },
                  { id: 'schedule_group', icon: Calendar, label: 'ตาราง & ประวัติ' },
                  { id: 'settings', icon: Lock, label: 'ตั้งค่า' }
               ] : [])
            ].map(tab => (
              <button 
                key={tab.id}
                onClick={() => setActiveTab(tab.id)} 
                className={`p-4 rounded-2xl font-bold flex items-center gap-2 transition-colors ${activeTab === tab.id ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'}`}
              >
                 <tab.icon size={18} /> {tab.label}
              </button>
            ))}
         </div>

         {/* Content Area */}
         <div className="flex-1 min-w-0 flex flex-col gap-6 pb-32 md:pb-0">
            
            {/* Dashboard / Clock In-Out — 🌟 พื้นที่ทำงานวันนี้: สถานะกะ + ปุ่มหลักปุ่มเดียวตามสถานะ */}
            {activeTab === 'dashboard' && (
               <div className="flex flex-col gap-6">
                  <DailyInspirationCard employee={employee} />
                  <TieredCommissionProgressCard
                     courseTierInfo={commissionDetails?.courseTierInfo}
                     onOpenIncome={() => setActiveTab('income')}
                  />
                  <div className="bg-white p-4 md:p-6 rounded-3xl border border-slate-200 shadow-sm">
                     {/* Hero สถานะกะ */}
                     <div className={`rounded-2xl p-4 mb-4 border ${neverClockedInToday ? 'bg-slate-50 border-slate-200' : todayAtt?.clockOut ? (hasSubmittedEOD ? 'bg-blue-50 border-blue-100' : 'bg-amber-50 border-amber-100') : 'bg-emerald-50 border-emerald-200'}`}>
                        <div className="flex items-center justify-between gap-3">
                           <div className="min-w-0">
                              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">สถานะกะวันนี้ · {(todayAtt?.branch || employee.branch)}</p>
                              {neverClockedInToday ? (
                                 <h3 className="text-lg md:text-xl font-black text-slate-700">ยังไม่ได้เข้างาน</h3>
                              ) : todayAtt?.clockOut ? (
                                 <>
                                    <h3 className="text-lg md:text-xl font-black text-slate-700">ออกงานแล้ว {new Date(todayAtt.clockOut).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.</h3>
                                    <p className="text-[11px] font-bold text-slate-500 mt-0.5">{hasSubmittedEOD ? '✅ ส่งยอดประจำวันเรียบร้อย — วันนี้เสร็จแล้วครับ' : '🟡 ยังไม่ได้ส่งยอดประจำวัน (EOD)'}</p>
                                 </>
                              ) : (
                                 <>
                                    <h3 className="text-lg md:text-xl font-black text-emerald-700 flex items-center gap-2">
                                       <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse"></span> กำลังทำงาน
                                    </h3>
                                    <p className="text-[11px] font-bold text-emerald-600 mt-0.5">
                                       เข้างาน {new Date(todayAtt.clockIn).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                                       {(() => {
                                          const diffMs = currentTime.getTime() - new Date(todayAtt.clockIn).getTime();
                                          const hours = Math.floor(diffMs / (1000 * 60 * 60));
                                          const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
                                          return ` · แล้วเลยมา ${hours} ชม. ${mins} น.`;
                                       })()}
                                    </p>
                                 </>
                              )}
                           </div>
                        </div>
                     </div>

                     {/* ปุ่มหลักปุ่มเดียวตามสถานะ */}
                     {neverClockedInToday ? (
                        <div>
                           {(() => {
                              const activeBranchCount = branches.filter(b => !b.isMaintenance).length || branches.length;
                              const gpsBranchCount = branches.filter(b => !b.isMaintenance && b.lat && b.lng).length;
                              const skipGps = activeBranchCount <= 1 || gpsBranchCount <= 1;
                              return (
                                 <>
                                    <button onClick={() => onClockIn(employee)} className="w-full py-4 md:py-5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-base md:text-lg shadow-lg shadow-indigo-600/30 transition-transform active:scale-95 flex items-center justify-center gap-3">
                                       <UserCheck size={24} /> {skipGps ? 'เข้างาน (บันทึกเวลา)' : 'เข้างาน (บันทึกเวลา + GPS)'}
                                    </button>
                                    {!skipGps && (
                                       <p className="text-[10px] text-center text-slate-400 font-bold mt-2">ต้องอยู่ใกล้สาขา (GPS ระยะ 100 เมตร) จึงจะบันทึกได้</p>
                                    )}
                                 </>
                              );
                           })()}
                        </div>
                     ) : isPosLocked ? (
                        <div className="w-full py-4 bg-slate-100 text-slate-500 rounded-2xl font-black text-sm flex items-center justify-center gap-2">
                           <Lock size={18} /> POS ปิดใช้งาน — {hasSubmittedEOD ? 'ส่งยอดวันนี้เรียบร้อยแล้ว' : 'ต้องกดเข้างานก่อน'}
                        </div>
                     ) : (
                        <div className="flex flex-col gap-2.5">
                           {todayAtt?.clockOut && (
                              <button 
                                 onClick={async () => {
                                    try {
                                       if (!todayAtt?.id) return;
                                       await updateDoc(doc(db, 'employee_attendance', todayAtt.id), {
                                          clockOut: null,
                                          resumedAt: new Date().toISOString()
                                       });
                                       alert('บันทึกเวลาเข้างานต่อเรียบร้อยแล้ว ⏱️ สามารถทำงานต่อได้ทันที');
                                    } catch (err) {
                                       alert('เกิดข้อผิดพลาด: ' + err.message);
                                    }
                                 }} 
                                 className="w-full py-3.5 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 text-white rounded-2xl font-black text-sm shadow-md transition-transform active:scale-95 flex items-center justify-center gap-2"
                              >
                                 <Clock size={18} /> ลงเวลาต่อ / เข้างานต่อ (ชั่วโมงทำงานยังไม่ครบ)
                              </button>
                           )}
                           <button
                              onClick={() => { onClose(); if (onGoToPOS) onGoToPOS(); }}
                              className="w-full py-4 md:py-5 bg-emerald-500 hover:bg-emerald-400 text-white rounded-2xl font-black text-base md:text-lg shadow-lg shadow-emerald-900/30 transition-transform active:scale-95 flex items-center justify-center gap-3"
                           >
                              <ShoppingCart size={24} /> เปิด POS ขายสินค้า
                           </button>
                           {isActiveShift ? (
                              <button 
                                 type="button"
                                 onClick={() => setShowClockOutSummary(true)} 
                                 className="group w-full p-3.5 sm:p-4 bg-gradient-to-r from-rose-500 via-rose-600 to-red-600 hover:from-rose-600 hover:to-red-700 text-white rounded-2xl font-black shadow-lg shadow-rose-500/25 border-2 border-rose-400/40 transition-all active:scale-[0.98] flex items-center justify-between gap-3 cursor-pointer"
                              >
                                 <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-white/20 backdrop-blur-md border border-white/30 text-white flex items-center justify-center shadow-inner shrink-0 group-hover:scale-105 transition-transform">
                                       <LogOut size={22} className="rotate-180 drop-shadow-xs" />
                                    </div>
                                    <div className="text-left min-w-0">
                                       <div className="text-base sm:text-lg font-black text-white leading-tight flex items-center gap-1.5 flex-wrap">
                                          <span>เลิกงาน / บันทึกเวลาออกงาน</span>
                                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/25 text-white tracking-wide border border-white/20">
                                             จบกะวันนี้
                                          </span>
                                       </div>
                                       <p className="text-[11px] font-medium text-rose-100/90 mt-0.5 truncate">
                                          แตะเพื่อสรุปยอดขาย ค่าคอม ค่ามือ และลงเวลาเลิกงาน
                                       </p>
                                    </div>
                                 </div>
                                 <div className="shrink-0 flex items-center gap-1 bg-white text-rose-700 font-black text-xs px-3 py-2 rounded-xl shadow-md group-hover:bg-rose-50 group-hover:translate-x-0.5 transition-all">
                                    <span>กดเลิกงาน</span>
                                    <ArrowRight size={14} />
                                 </div>
                              </button>
                           ) : !hasSubmittedEOD && (
                              <p className="text-[10px] text-center text-amber-600 font-bold">💡 ยังเปิด POS ได้เพื่อส่งยอดประจำวัน (EOD) — ส่งแล้วจึงปิดก่อนออกงานได้</p>
                           )}
                        </div>
                     )}
                  </div>

                  {/* Motivation Cards */}

                  <div className="grid grid-cols-2 gap-4">
                     <div className="bg-gradient-to-br from-indigo-50 to-purple-50 p-4 rounded-2xl border border-indigo-100 shadow-sm relative overflow-hidden group">
                        <div className="absolute -right-4 -bottom-4 text-indigo-200 opacity-50 group-hover:scale-110 transition-transform duration-500"><CheckCircle size={80}/></div>
                        <div className="relative z-10">
                           <div className="text-indigo-800 font-bold mb-1 text-xs md:text-sm flex items-center gap-2">ยอดบริการ (ครั้ง)</div>
                           <div className="text-xl md:text-2xl font-black text-indigo-900">{payrollEmployee.serviceCount + payrollEmployee.serviceLogCount}</div>
                        </div>
                     </div>
                     
                     <div className="bg-gradient-to-br from-emerald-50 to-teal-50 p-4 rounded-2xl border border-emerald-200 shadow-sm relative overflow-hidden group">
                        <div className="absolute -right-4 -bottom-4 text-emerald-200 opacity-50 group-hover:scale-110 transition-transform duration-500"><DollarSign size={80}/></div>
                        <div className="relative z-10">
                           <div className="text-emerald-800 font-extrabold mb-1 text-xs md:text-sm flex items-center gap-2">
                              <Sparkles size={16} className="text-emerald-600" />
                              <span>รายได้รวมทั้งหมด (ก่อนหัก)</span>
                           </div>
                           <div className="text-2xl md:text-3xl font-black text-emerald-900">
                              ฿{(payrollEmployee.grossEarnings || 0).toLocaleString()}
                           </div>
                           <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                              {(payrollEmployee.totalAdvances > 0 || payrollEmployee.totalPendingDebt > 0) && (
                                 <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-100">
                                    หักเบิก/ค้าง: -฿{((payrollEmployee.totalAdvances || 0) + (payrollEmployee.totalPendingDebt || 0)).toLocaleString()}
                                 </span>
                              )}
                              <span className="text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100">
                                 คงเหลือจ่ายสุทธิ: ฿{(payrollEmployee.netSalary || 0).toLocaleString()}
                              </span>
                           </div>
                        </div>
                     </div>
                  </div>
                  
                  {/* Commission Rates Summary */}
                  <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-4 md:p-5 rounded-2xl border border-blue-100 shadow-sm relative overflow-hidden group mb-4">
                     <div className="absolute -right-4 -bottom-4 text-blue-200 opacity-40 group-hover:scale-110 transition-transform duration-500"><Percent size={80}/></div>
                     <div className="relative z-10">
                        <div className="text-sm font-bold text-blue-800 mb-3 flex items-center gap-2"><DollarSign size={16}/> สรุปเรทค่าคอมมิชชันและค่ามือ (My Rates)</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs md:text-sm">
                           <div className="bg-white/60 p-3 rounded-xl border border-blue-100 flex justify-between items-center">
                              <span className="font-bold text-slate-700">💆‍♀️ ค่าคอมมิชชันหัตถการ/คอร์ส</span>
                              <span className="font-black text-indigo-600">
                                {commissionDetails?.courseTierInfo?.enabled
                                  ? `ขั้นบันได (${commissionDetails.courseTierInfo.currentTier?.rate || 0}%)`
                                  : `${employee.commissionRate || 0}%`}
                              </span>
                           </div>
                           <div className="bg-white/60 p-3 rounded-xl border border-blue-100 flex justify-between items-center">
                              <span className="font-bold text-slate-700">🧴 ค่าคอมมิชชันสินค้า</span>
                              <span className="font-black text-pink-600">{employee.productCommissionRate || 0}%</span>
                           </div>
                           <div className="bg-white/60 p-3 rounded-xl border border-blue-100 flex flex-col md:col-span-2 gap-2">
                              <span className="font-bold text-slate-700 mb-1">🖐️ เรทค่ามือ (Service Fees)</span>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 text-[11px] md:text-xs">
                                 <div className="flex justify-between border-b border-blue-50 pb-1"><span>กดสิว</span><span className="font-black text-emerald-600">10 บ./เคส</span></div>
                                 <div className="flex justify-between border-b border-blue-50 pb-1"><span>ทรีทเม้นท์/นวดหน้า</span><span className="font-black text-emerald-600">50 บ./เคส</span></div>
                                 <div className="flex justify-between border-b border-blue-50 pb-1"><span>สปาขัดตัว</span><span className="font-black text-emerald-600">100 บ./เคส</span></div>
                                 <div className="flex justify-between border-b border-blue-50 pb-1"><span>IPL / จี้ไฝ/กระ/ติ่งเนื้อ</span><span className="font-black text-emerald-600">10-20% ตามยอดบิล</span></div>
                              </div>
                           </div>
                        </div>
                     </div>
                  </div>

                  {/* Benefits Summary */}
                  <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-4 md:p-5 rounded-2xl border border-amber-100 shadow-sm relative overflow-hidden group mb-4">
                     <div className="absolute -right-4 -bottom-4 text-amber-200 opacity-40 group-hover:scale-110 transition-transform duration-500"><Gift size={80}/></div>
                     <div className="relative z-10">
                        <div className="text-sm font-bold text-amber-800 mb-3 flex items-center gap-2"><Gift size={16}/> สวัสดิการของฉัน (My Benefits)</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs md:text-sm">
                           <div className="bg-white/60 p-3 rounded-xl border border-amber-100 flex justify-between items-center">
                              <span className="font-bold text-slate-700">🍚 ค่าอาหาร</span>
                              <span className="font-black text-amber-700">{employee.foodAllowanceRate !== undefined ? employee.foodAllowanceRate : 50} บ./วัน</span>
                           </div>
                           <div className="bg-white/60 p-3 rounded-xl border border-amber-100 flex justify-between items-center">
                              <span className="font-bold text-slate-700">💪 เบี้ยขยัน</span>
                              <span className="font-black text-amber-700">{employee.diligenceAllowance !== undefined ? employee.diligenceAllowance : 500} บ./เดือน</span>
                           </div>
                           {employee.employmentStatus === 'regular' && (
                             <>
                               <div className="bg-white/90 p-3 rounded-xl border border-amber-200 flex flex-col gap-2 md:col-span-2 shadow-sm">
                                  <div className="flex justify-between items-center">
                                     <span className="font-bold text-slate-700 flex items-center gap-1">🛍️ วงเงินผลิตภัณฑ์ (ต่อปี)</span>
                                     <span className="text-[10px] md:text-xs font-bold text-slate-500">ใช้ไป {(Number(employee.usedVipProductLimit) || 0).toLocaleString()} / {(employee.vipProductLimit !== undefined ? Number(employee.vipProductLimit) : 2000).toLocaleString()} บ.</span>
                                  </div>
                                  <div className="w-full bg-slate-100 rounded-full h-2.5 mb-1 overflow-hidden shadow-inner">
                                     <div className="bg-gradient-to-r from-amber-400 to-orange-500 h-2.5 rounded-full" style={{ width: `${Math.min(100, ((Number(employee.usedVipProductLimit) || 0) / (employee.vipProductLimit !== undefined ? Number(employee.vipProductLimit) : 2000)) * 100)}%` }}></div>
                                  </div>
                                  <div className="flex justify-between items-center mt-1">
                                    <button onClick={() => setBenefitForm({ show: true, type: 'product_limit', amount: '', note: '' })} className="bg-amber-100 hover:bg-amber-200 text-amber-700 px-3 py-1 rounded-lg text-[10px] md:text-xs font-bold transition-colors">🎁 ขอใช้สิทธิ์</button>
                                    <div className="text-[10px] md:text-xs font-black text-amber-700 text-right">เหลือ: {Math.max(0, (employee.vipProductLimit !== undefined ? Number(employee.vipProductLimit) : 2000) - (Number(employee.usedVipProductLimit) || 0)).toLocaleString()} บ.</div>
                                  </div>
                               </div>

                               <div className="bg-white/90 p-3 rounded-xl border border-amber-200 flex flex-col gap-2 md:col-span-2 shadow-sm">
                                  <div className="flex justify-between items-center">
                                     <span className="font-bold text-slate-700 flex items-center gap-1">👕 ค่าชุดยูนิฟอร์ม (ต่อปี)</span>
                                     <span className="text-[10px] md:text-xs font-bold text-slate-500">ใช้ไป {(Number(employee.usedVipUniformAllowance) || 0).toLocaleString()} / {(employee.vipUniformAllowance !== undefined ? Number(employee.vipUniformAllowance) : 1500).toLocaleString()} บ.</span>
                                  </div>
                                  <div className="w-full bg-slate-100 rounded-full h-2.5 mb-1 overflow-hidden shadow-inner">
                                     <div className="bg-gradient-to-r from-blue-400 to-indigo-500 h-2.5 rounded-full" style={{ width: `${Math.min(100, ((Number(employee.usedVipUniformAllowance) || 0) / (employee.vipUniformAllowance !== undefined ? Number(employee.vipUniformAllowance) : 1500)) * 100)}%` }}></div>
                                  </div>
                                  <div className="flex justify-between items-center mt-1">
                                    <button onClick={() => setBenefitForm({ show: true, type: 'uniform_allowance', amount: '', note: '' })} className="bg-indigo-100 hover:bg-indigo-200 text-indigo-700 px-3 py-1 rounded-lg text-[10px] md:text-xs font-bold transition-colors">🎁 ขอใช้สิทธิ์</button>
                                    <div className="text-[10px] md:text-xs font-black text-indigo-700 text-right">เหลือ: {Math.max(0, (employee.vipUniformAllowance !== undefined ? Number(employee.vipUniformAllowance) : 1500) - (Number(employee.usedVipUniformAllowance) || 0)).toLocaleString()} บ.</div>
                                  </div>
                               </div>

                               <div className="bg-white/90 p-3 rounded-xl border border-amber-200 flex flex-col gap-2 md:col-span-2 shadow-sm">
                                  <div className="flex justify-between items-center">
                                     <span className="font-bold text-slate-700 flex items-center gap-1">🏖️ วันหยุดพักร้อน (ต่อปี)</span>
                                     <span className="text-[10px] md:text-xs font-bold text-slate-500">ใช้ไป {usedAnnualLeave} / {employee.vipAnnualLeaveDays !== undefined ? Number(employee.vipAnnualLeaveDays) : 10} วัน</span>
                                  </div>
                                  <div className="w-full bg-slate-100 rounded-full h-2.5 mb-1 overflow-hidden shadow-inner">
                                     <div className="bg-gradient-to-r from-emerald-400 to-teal-500 h-2.5 rounded-full" style={{ width: `${Math.min(100, (usedAnnualLeave / (employee.vipAnnualLeaveDays !== undefined ? Number(employee.vipAnnualLeaveDays) : 10)) * 100)}%` }}></div>
                                  </div>
                                  <div className="text-[10px] md:text-xs font-black text-teal-700 text-right">เหลือ: {Math.max(0, (employee.vipAnnualLeaveDays !== undefined ? Number(employee.vipAnnualLeaveDays) : 10) - usedAnnualLeave)} วัน</div>
                               </div>

                               <div className="bg-white/60 p-3 rounded-xl border border-amber-100 flex justify-between items-center">
                                  <span className="font-bold text-slate-700">🎂 โบนัสวันเกิด</span>
                                  <span className="font-black text-amber-700">{(employee.vipBirthdayBonus !== undefined ? Number(employee.vipBirthdayBonus) : 1000).toLocaleString()} บ./ปี</span>
                               </div>
                               <div className="bg-white/60 p-3 rounded-xl border border-amber-100 flex justify-between items-center md:col-span-2">
                                  <span className="font-bold text-slate-700">🏷️ ส่วนลดซื้อสินค้าพนักงาน</span>
                                  <span className="font-black text-amber-700">{employee.vipProductDiscountRate !== undefined ? employee.vipProductDiscountRate : 30}%</span>
                               </div>
                             </>
                           )}
                        </div>
                     </div>
                  </div>

                  {/* Salary Breakdown */}
                  <div className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200 shadow-sm relative">
                     <div className="flex items-center justify-between mb-3 pr-10 sm:pr-12 flex-wrap gap-2">
                        <div className="text-sm font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                           <DollarSign size={16} className="text-emerald-500"/> รายละเอียดการคำนวณเงินเดือน
                           {payrollEmployee.hasOverride && !isEditingPayroll && (
                              <button
                                 type="button"
                                 onClick={handleResetPayrollOverride}
                                 disabled={isSavingPayroll}
                                 className="text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 hover:border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1 transition-all active:scale-95 cursor-pointer shadow-2xs"
                                 title="คลิกเพื่อรีเซ็ตตัวเลขเงินเดือนกลับเป็นค่าตามระบบ"
                              >
                                 <span>ปรับแก้โดยเจ้าของร้าน</span>
                                 <RotateCcw size={10} className={`text-amber-600 ${isSavingPayroll ? 'animate-spin' : ''}`} />
                              </button>
                           )}
                        </div>
                        {!isEditingPayroll && (
                           <div className="flex items-center gap-2 flex-wrap">
                              {payrollEmployee.hasOverride && (
                                 <button
                                    type="button"
                                    onClick={handleResetPayrollOverride}
                                    disabled={isSavingPayroll}
                                    className="flex items-center gap-1.5 text-xs font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-lg transition-all shadow-xs active:scale-95 cursor-pointer"
                                    title="รีเซ็ตตัวเลขเงินเดือนกลับไปใช้ยอดที่ระบบคำนวณอัตโนมัติ"
                                 >
                                    <RotateCcw size={13} className={isSavingPayroll ? 'animate-spin' : ''} />
                                    <span>{isSavingPayroll ? 'กำลังรีเซ็ต...' : 'รีเซ็ตตามระบบ'}</span>
                                 </button>
                              )}
                              <button
                                 onClick={handleStartEditPayroll}
                                 className="flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                                 title="แก้ไขตัวเลขเงินเดือน (เจ้าของร้าน)"
                              >
                                 <Edit3 size={13} /> แก้ไขตัวเลข
                              </button>
                           </div>
                        )}
                     </div>
                     <button onClick={() => setShowContract(true)} className="absolute top-4 right-4 text-slate-400 hover:text-indigo-600 transition-colors p-1" title="ดูหนังสือสัญญา">
                        <FileText size={18} />
                     </button>
                     {isEditingPayroll ? (
                        <div className="space-y-2.5 text-xs md:text-sm">
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>ฐานเงินเดือน</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-slate-400 font-bold">฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.baseSalary}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, baseSalary: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-slate-800 bg-slate-50 border border-slate-300 focus:border-indigo-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>ค่าคอมมิชชัน (จากยอดขาย)</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-emerald-600 font-bold">+ ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.totalCommission}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, totalCommission: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-emerald-700 bg-emerald-50/50 border border-emerald-300 focus:border-emerald-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>ค่ามือ / ค่าจี้ไฝ</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-emerald-600 font-bold">+ ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.totalServiceFees}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, totalServiceFees: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-emerald-700 bg-emerald-50/50 border border-emerald-300 focus:border-emerald-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>ค่าอาหาร</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-emerald-600 font-bold">+ ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.totalFoodAllowance}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, totalFoodAllowance: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-emerald-700 bg-emerald-50/50 border border-emerald-300 focus:border-emerald-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>เบี้ยขยัน</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-emerald-600 font-bold">+ ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.diligenceAllowance}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, diligenceAllowance: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-emerald-700 bg-emerald-50/50 border border-emerald-300 focus:border-emerald-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>หักเบิกล่วงหน้า</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-rose-500 font-bold">- ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.totalAdvances}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, totalAdvances: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-rose-600 bg-rose-50/50 border border-rose-300 focus:border-rose-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="flex justify-between items-center text-slate-600 gap-2">
                              <span>หักยอดค้างชำระสินค้า/คอร์ส</span>
                              <div className="flex items-center gap-1">
                                 <span className="text-rose-500 font-bold">- ฿</span>
                                 <input
                                    type="number"
                                    value={payrollEditForm.totalPendingDebt}
                                    onChange={e => setPayrollEditForm({ ...payrollEditForm, totalPendingDebt: e.target.value })}
                                    className="w-28 md:w-32 text-right font-bold text-rose-600 bg-rose-50/50 border border-rose-300 focus:border-rose-500 rounded-lg px-2.5 py-1 outline-none"
                                 />
                              </div>
                           </div>
                           <div className="border-t border-dashed border-slate-200 pt-2 mt-2 flex justify-between items-center">
                              <span className="font-black text-slate-800">รายรับสุทธิ</span>
                              <span className="font-black text-emerald-600 text-base">
                                 ฿{(
                                    parseNumber(payrollEditForm.baseSalary) +
                                    parseNumber(payrollEditForm.totalCommission) +
                                    parseNumber(payrollEditForm.totalServiceFees) +
                                    parseNumber(payrollEditForm.totalFoodAllowance) +
                                    parseNumber(payrollEditForm.diligenceAllowance) -
                                    parseNumber(payrollEditForm.totalAdvances) -
                                    parseNumber(payrollEditForm.totalPendingDebt)
                                 ).toLocaleString()}
                              </span>
                           </div>
                           <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                              {payrollEmployee.hasOverride && (
                                 <button
                                    type="button"
                                    onClick={handleResetPayrollOverride}
                                    disabled={isSavingPayroll}
                                    className="mr-auto flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 transition-colors"
                                 >
                                    <RotateCcw size={13} /> รีเซ็ตตามระบบ
                                 </button>
                              )}
                              <button
                                 type="button"
                                 onClick={() => setIsEditingPayroll(false)}
                                 disabled={isSavingPayroll}
                                 className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                              >
                                 ยกเลิก
                              </button>
                              <button
                                 type="button"
                                 onClick={handleSavePayrollOverride}
                                 disabled={isSavingPayroll}
                                 className="flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
                              >
                                 <Check size={14} /> {isSavingPayroll ? 'กำลังบันทึก...' : 'บันทึกตัวเลข'}
                              </button>
                           </div>
                        </div>
                     ) : (
                        <div className="space-y-2 text-xs md:text-sm">
                           <div className="flex justify-between items-center text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                              <span className="font-bold">วันทำงานเดือนนี้</span>
                              <span className="font-extrabold text-indigo-700">{payrollEmployee.daysWorked || 0} / {payrollEmployee.expectedWorkingDays || 26} วัน <span className="text-[10px] text-slate-400 font-normal">(หยุดได้ 4 วัน)</span></span>
                           </div>
                           <div className="flex justify-between items-center text-slate-600">
                              <div>
                                 <span>ฐานเงินเดือน</span>
                                 {payrollEmployee.absenceDeduction > 0 && (
                                    <span className="text-[10px] text-slate-400 block font-normal">(ฐานเต็ม ฿{(payrollEmployee.rawBaseSalary || 0).toLocaleString()})</span>
                                 )}
                              </div>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>฿{(Number(payrollEmployee.rawBaseSalary || payrollEmployee.baseSalary) || 0).toLocaleString()}</span>
                           </div>
                           {payrollEmployee.absenceDeduction > 0 && (
                              <div className="flex justify-between items-center text-rose-600">
                                 <div>
                                    <span>หักไม่ได้มาทำงาน ({payrollEmployee.missingDays} วัน)</span>
                                    <span className="text-[10px] text-rose-400 block font-normal">สิทธิ์วันหยุด 4 วัน/เดือน</span>
                                 </div>
                                 <span className="font-bold">- ฿{payrollEmployee.absenceDeduction.toLocaleString()}</span>
                              </div>
                           )}
                           <div className="flex justify-between items-center text-slate-600">
                              <span>ค่าคอมมิชชัน (จากยอดขาย)</span>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-emerald-600 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>+ ฿{(payrollEmployee.totalCommission || 0).toLocaleString()}</span>
                           </div>
                           <div className="flex justify-between items-center text-slate-600">
                              <span>ค่ามือ / ค่าจี้ไฝ</span>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-emerald-600 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>+ ฿{(payrollEmployee.totalServiceFees || 0).toLocaleString()}</span>
                           </div>
                           <div className="flex justify-between items-center text-slate-600">
                              <span>ค่าอาหาร</span>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-emerald-600 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>+ ฿{(payrollEmployee.totalFoodAllowance || 0).toLocaleString()}</span>
                           </div>
                           <div className="flex justify-between items-center text-slate-600">
                              <span>เบี้ยขยัน</span>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-emerald-600 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>+ ฿{(payrollEmployee.diligenceAllowance || 0).toLocaleString()}</span>
                           </div>

                           {/* 🌟 ยอดรวมรายได้ทั้งหมด (ก่อนหัก) */}
                           <div className="bg-emerald-50/80 border border-emerald-200 p-3 rounded-xl flex justify-between items-center my-2 shadow-xs">
                              <div className="flex items-center gap-1.5 text-emerald-800 font-extrabold text-xs md:text-sm">
                                 <Sparkles size={16} className="text-emerald-600" />
                                 <span>รวมรายได้ทั้งหมด (ก่อนหัก)</span>
                              </div>
                              <span className="font-black text-emerald-700 text-base md:text-lg">
                                 ฿{(payrollEmployee.grossEarnings || (
                                    (payrollEmployee.baseSalary || 0) +
                                    (payrollEmployee.totalCommission || 0) +
                                    (payrollEmployee.totalServiceFees || 0) +
                                    (payrollEmployee.totalFoodAllowance || 0) +
                                    (payrollEmployee.diligenceAllowance || 0)
                                 )).toLocaleString()}
                              </span>
                           </div>

                           <div className="flex justify-between items-center text-slate-600">
                              <span>หักเบิกล่วงหน้า</span>
                              <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-rose-500 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>- ฿{(payrollEmployee.totalAdvances || 0).toLocaleString()}</span>
                           </div>
                           {payrollEmployee.totalPendingDebt > 0 && (
                              <div className="flex justify-between items-center text-rose-600">
                                 <div>
                                    <span>หักยอดค้างชำระสินค้า/คอร์ส</span>
                                    {((payrollEmployee.pendingDebtCourses?.length > 0) || (payrollEmployee.pendingDebtOrders?.length > 0)) && (
                                       <span className="text-[10px] text-rose-400 block font-normal">
                                          ({[
                                             ...(payrollEmployee.pendingDebtCourses || []).map(c => c.computedCourseName || c['ชื่อคอส'] || 'คอร์ส'),
                                             ...(payrollEmployee.pendingDebtOrders || []).map(o => `บิล ${o.orderNo}`)
                                          ].join(', ')})
                                       </span>
                                    )}
                                 </div>
                                 <span onClick={isAdmin || isOwnerPayrollUnlocked ? handleStartEditPayroll : undefined} className={`font-bold text-rose-600 ${isAdmin || isOwnerPayrollUnlocked ? 'cursor-pointer hover:underline decoration-dashed' : ''}`}>- ฿{(payrollEmployee.totalPendingDebt || 0).toLocaleString()}</span>
                              </div>
                           )}
                           <div className="border-t border-dashed border-slate-200 pt-2.5 mt-2 flex justify-between items-center">
                              <div>
                                 <span className="font-black text-slate-800 text-sm md:text-base">ยอดคงเหลือรับสุทธิ</span>
                                 <span className="text-[10px] text-slate-400 block font-normal">(หลังหักเบิกเงินและยอดค้างชำระ)</span>
                              </div>
                              <span className="font-black text-indigo-700 text-lg md:text-xl">฿{(payrollEmployee.netSalary || 0).toLocaleString()}</span>
                           </div>
                        </div>
                     )}
                  </div>

                  {payrollEmployee.totalPendingDebt > 0 && (
                     <div className="bg-rose-50/90 border border-rose-200 rounded-2xl p-4 text-xs shadow-xs space-y-2">
                        <div className="flex items-center justify-between text-rose-800 font-bold">
                           <span className="flex items-center gap-1.5"><AlertCircle size={16} className="text-rose-600"/> รายการค้างชำระที่นำมาหักรายได้สุทธิ</span>
                           <span className="text-rose-700 font-black text-sm">-฿{payrollEmployee.totalPendingDebt.toLocaleString()}</span>
                        </div>
                        <p className="text-[11px] text-rose-600/90 leading-relaxed">
                           ระบบหักยอดค้างชำระสินค้า/คอร์สจากรายรับสุทธิแบบเรียลไทม์ หากชำระที่ POS เรียบร้อย ยอดรายรับจะอัปเดตคืนทันที
                        </p>
                        {((payrollEmployee.pendingDebtCourses?.length > 0) || (payrollEmployee.pendingDebtOrders?.length > 0)) && (
                           <div className="bg-white/80 rounded-xl p-2.5 border border-rose-100 space-y-2">
                              {payrollEmployee.pendingDebtCourses?.map((c, i) => (
                                 <div key={`course-${i}`} className="flex justify-between items-center text-[11px] pb-1 border-b border-rose-50 last:border-0 last:pb-0">
                                    <div>
                                       <span className="font-bold text-slate-800">{c.computedCourseName || c['ชื่อคอส'] || 'คอร์สค้างชำระ'}</span>
                                       <span className="text-[10px] text-slate-400 block">{c['เลขที่ใบคอส'] ? `ใบคอร์ส: ${c['เลขที่ใบคอส']}` : 'คอร์สคงค้าง'}</span>
                                    </div>
                                    <span className="font-black text-rose-600">ค้าง ฿{(Number(c.computedPendingAmount) || 0).toLocaleString()}</span>
                                 </div>
                              ))}
                              {payrollEmployee.pendingDebtOrders?.map((o, i) => {
                                 let pending = Number(o.pendingAmount ?? o.unpaidAmount ?? 0);
                                 if (pending <= 0 && o.splitPayment && Number(o.splitPayment.cod) > 0) {
                                    pending = Number(o.splitPayment.cod);
                                 }
                                 if (pending <= 0 && String(o.paymentMethod || '').includes('ค้าง')) {
                                    const match = String(o.paymentMethod).match(/(?:ค้าง\/COD|ค้าง|COD):\s*([\d.]+)/);
                                    if (match) pending = parseFloat(match[1]);
                                 }
                                 if (pending <= 0) pending = Number(o.price || 0);

                                 return (
                                    <div key={`order-${i}`} className="flex justify-between items-center text-[11px] pb-1 border-b border-rose-50 last:border-0 last:pb-0">
                                       <div>
                                          <span className="font-bold text-slate-800">บิลสินค้า {o.orderNo}: {o.courseName || 'สินค้า'}</span>
                                          <span className="text-[10px] text-slate-400 block">{o.paymentMethod || 'ค้าง/COD'} • {o.createdAt ? new Date(o.createdAt).toLocaleDateString('th-TH') : '-'}</span>
                                       </div>
                                       <span className="font-black text-rose-600">ค้าง ฿{pending.toLocaleString()}</span>
                                    </div>
                                 );
                              })}
                           </div>
                        )}
                     </div>
                  )}
                  
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                     <div className="flex justify-between items-center mb-2">
                        <div className="text-sm font-bold text-slate-700 flex items-center gap-2"><ShoppingCart size={16} className="text-pink-500"/> เป้าหมายยอดขายสาขา {employee.branch}</div>
                        {branchTargetStats.target > 0 ? (
                           <div className="text-xs font-bold text-slate-500">{branchTargetStats.percent.toFixed(1)}%</div>
                        ) : (
                           <div className="text-[10px] font-bold text-rose-500 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">ยังไม่ตั้งเป้า</div>
                        )}
                     </div>
                     <div className="w-full bg-slate-100 rounded-full h-3 mb-2 overflow-hidden">
                        <div className="bg-gradient-to-r from-pink-500 to-rose-500 h-3 rounded-full transition-all duration-1000" style={{ width: `${branchTargetStats.percent}%` }}></div>
                     </div>
                     <div className="flex justify-between text-xs font-bold text-slate-400">
                        <span>ทำได้ ฿{branchTargetStats.branchSales.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        <span>เป้า ฿{branchTargetStats.target.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                     </div>
                     {branchTargetStats.target > 0 && (
                        <div className="mt-3 pt-3 border-t border-dashed border-slate-200 space-y-1.5">
                           {branchTargetStats.remainingAmount > 0 ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 bg-pink-50/70 border border-pink-100 rounded-xl px-3 py-2">
                                 <span className="text-xs font-bold text-pink-700">
                                    🎯 ต้องทำเฉลี่ยอีกวันละ <span className="text-sm font-black text-rose-600">฿{branchTargetStats.dailyNeeded.toLocaleString()}</span>
                                 </span>
                                 <span className="text-[11px] font-bold text-pink-600/80">
                                    ขาดอีก ฿{branchTargetStats.remainingAmount.toLocaleString(undefined, { maximumFractionDigits: 0 })} ({branchTargetStats.remainingDays} วันที่เหลือ)
                                 </span>
                              </div>
                           ) : (
                              <div className="flex items-center justify-between bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2 text-xs font-bold text-emerald-700">
                                 <span>🎉 ทะลุเป้าหมายเดือนนี้แล้ว!</span>
                                 <span>เกินเป้า +฿{(branchTargetStats.branchSales - branchTargetStats.target).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                              </div>
                           )}
                           <div className="flex justify-between text-[11px] font-bold text-slate-400 px-1">
                              <span>ทำได้เฉลี่ย: ฿{branchTargetStats.currentDailyAvg.toLocaleString()}/วัน</span>
                              <span>เป้าเฉลี่ยทั้งเดือน: ฿{branchTargetStats.baseDailyTarget.toLocaleString()}/วัน</span>
                           </div>
                        </div>
                     )}
                  </div>
                  {/* Monthly Requests Summary */}
                  <div className="bg-white p-4 md:p-5 rounded-3xl border border-slate-200 shadow-sm mb-4">
                     <div className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2"><Send size={16} className="text-indigo-500"/> สถานะคำร้องเดือนนี้</div>
                     <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                        {(() => {
                           const currentMonthPrefix = getLocalYYYYMMDD().substring(0, 7); // YYYY-MM
                           
                           // Combine leaves, advances, requisitions for the current employee and current month
                           const empLeaves = leaves.filter(l => l.employeeId === employee.id && getLocalYYYYMMDD(l.createdAt).startsWith(currentMonthPrefix))
                              .map(l => ({ ...l, reqType: 'leave', title: l.leaveType, amount: null }));
                           const empAdvances = advancePayments.filter(a => a.employeeId === employee.id && getLocalYYYYMMDD(a.createdAt).startsWith(currentMonthPrefix))
                              .map(a => ({ ...a, reqType: 'advance', title: 'เบิกเงินล่วงหน้า', amount: a.amount }));
                           const empRequisitions = requisitions.filter(r => r.employeeId === employee.id && getLocalYYYYMMDD(r.createdAt).startsWith(currentMonthPrefix))
                              .map(r => ({ ...r, reqType: 'requisition', title: 'เบิกของใช้: ' + r.itemName, amount: r.quantity }));
                           const empPurchases = (localExpenses || []).filter(e => {
                              const isMy = e.employeeId === employee.id || (e.source === 'store_purchase' && e.employeeName === employee.name);
                              return isMy && getLocalYYYYMMDD(e.createdAt || e.date).startsWith(currentMonthPrefix);
                           }).map(e => ({
                              ...e,
                              reqType: 'purchase',
                              title: 'ซื้อของเข้าร้าน: ' + (e.title || e.itemName),
                              amount: e.amount,
                              status: isExpensePaid(e) ? 'จ่ายแล้ว' : 'ยังไม่จ่าย'
                           }));
                              
                           const allMyRequests = [...empLeaves, ...empAdvances, ...empRequisitions, ...empPurchases]
                              .sort((a,b) => new Date(b.createdAt || b.date) - new Date(a.createdAt || a.date));
                              
                           if (allMyRequests.length === 0) {
                              return <div className="text-center text-slate-400 font-bold py-6 bg-slate-50 rounded-2xl text-xs border border-slate-100">ไม่มีคำร้องในเดือนนี้</div>;
                           }
                           
                           return allMyRequests.map((req, idx) => (
                              <div key={idx} className="flex justify-between items-center bg-slate-50 border border-slate-100 p-3 rounded-2xl">
                                 <div>
                                    <div className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                                      <div className={`w-2 h-2 rounded-full ${
                                          req.status === 'อนุมัติ' || req.status === 'อนุมัติแล้ว' || req.status === 'จ่ายแล้ว' ? 'bg-emerald-500' :
                                          req.status === 'ไม่อนุมัติ' ? 'bg-rose-500' :
                                          'bg-amber-400'
                                      }`}></div>
                                      {req.title}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-medium mt-1">
                                       {new Date(req.createdAt || req.date).toLocaleDateString('th-TH')}
                                       {req.reqType === 'leave' && req.startDate && ` (${new Date(req.startDate).toLocaleDateString('th-TH')})`}
                                       {req.reqType === 'advance' && ` - ฿${Number(req.amount).toLocaleString()}`}
                                       {req.reqType === 'purchase' && ` - ฿${parseNumber(req.amount).toLocaleString()}`}
                                       {req.reqType === 'requisition' && ` - จำนวน: ${req.amount}`}
                                    </div>
                                 </div>
                                 <div>
                                     <span className={`text-[10px] font-bold px-2 py-1 rounded-lg ${
                                          req.status === 'อนุมัติ' || req.status === 'อนุมัติแล้ว' || req.status === 'จ่ายแล้ว' ? 'bg-emerald-100 text-emerald-700' :
                                          req.status === 'ไม่อนุมัติ' ? 'bg-rose-100 text-rose-700' :
                                          'bg-amber-100 text-amber-700'
                                     }`}>
                                        {req.status || 'รออนุมัติ'}
                                     </span>
                                 </div>
                              </div>
                           ));
                        })()}
                     </div>
                  </div>
               </div>
            )}

            {/* Attendance History View */}
            {activeTab === 'history' && (
               <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-full max-h-[70vh]">
                  <div className="p-4 md:p-6 border-b border-slate-200">
                     <h3 className="text-lg md:text-xl font-black text-slate-800 flex items-center gap-2"><History className="text-indigo-500" /> ประวัติการลงเวลา</h3>
                  </div>
                  <div className="overflow-auto p-2">
                     <div className="space-y-2">
                        {myAttendance.length === 0 ? (
                           <div className="py-8 text-center text-slate-400 font-bold">ไม่มีข้อมูลประวัติลงเวลา</div>
                        ) : myAttendance.map(att => {
                           const attDateStr = att.date ? getLocalYYYYMMDD(att.date) : (att.clockIn ? getLocalYYYYMMDD(att.clockIn) : '');
                           const dayLogs = (serviceLogs || []).filter(s => {
                              const isEmp = s.employeeId === employee.id || s.employeeName === employee.name;
                              if (!isEmp) return false;
                              const sDateStr = s.date ? getLocalYYYYMMDD(s.date) : (s.createdAt ? getLocalYYYYMMDD(s.createdAt) : '');
                              return sDateStr === attDateStr;
                           });
                           let dayFee = 0;
                           dayLogs.forEach(s => {
                              dayFee += calculateServiceLogFee(s);
                           });
                           dayFee = Math.ceil(dayFee);

                           return (
                           <div key={att.id} className="bg-slate-50 border border-slate-100 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                              <div>
                                 <p className="font-bold text-slate-800">{new Date(att.date || att.clockIn).toLocaleDateString('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                 <p className="text-xs font-bold text-slate-500 mt-1">สาขา: {att.branch || employee.branch || '-'}</p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                 <div className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${dayFee > 0 ? 'bg-amber-100 text-amber-900 border border-amber-200 shadow-sm' : 'bg-slate-100 text-slate-500'}`}>
                                    <DollarSign size={13} className={dayFee > 0 ? 'text-amber-600' : 'text-slate-400'} />
                                    <span>ค่ามือ:</span>
                                    <span className={dayFee > 0 ? 'font-black text-amber-700 text-sm' : 'font-bold'}>฿{dayFee.toLocaleString()}</span>
                                    {dayLogs.length > 0 && <span className="text-[10px] text-amber-800 font-medium">({dayLogs.length} รายการ)</span>}
                                 </div>
                                 <div className="bg-emerald-100 text-emerald-700 px-3 py-1.5 rounded-lg text-xs font-bold">
                                    เข้า: {new Date(att.clockIn).toLocaleTimeString('th-TH')}
                                 </div>
                                 <div className="bg-rose-100 text-rose-700 px-3 py-1.5 rounded-lg text-xs font-bold">
                                    ออก: {att.clockOut ? new Date(att.clockOut).toLocaleTimeString('th-TH') : '-'}
                                 </div>
                              </div>
                           </div>
                           );
                        })}
                     </div>
                  </div>
               </div>
            )}

            {/* Income & Commissions Dashboard View */}
            {activeTab === 'service' && (() => {
               const totalAllIncome = totalFilteredServiceFees + commissionDetails.totalProductCommission + commissionDetails.totalCourseCommission;
               const pctService = totalAllIncome > 0 ? Math.round((totalFilteredServiceFees / totalAllIncome) * 100) : 0;
               const pctProduct = totalAllIncome > 0 ? Math.round((commissionDetails.totalProductCommission / totalAllIncome) * 100) : 0;
               const pctCourse = totalAllIncome > 0 ? Math.max(0, 100 - pctService - pctProduct) : 0;

               const formatMonthLabel = (ym) => {
                  if (!ym) return '';
                  const [y, m] = ym.split('-').map(Number);
                  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
                  return `${thaiMonths[(m || 1) - 1]} ${(y || 2026) + 543}`;
               };

               return (
                  <div className="flex flex-col gap-6">
                     {/* 1. Header & Month Selector */}
                     <div className="bg-white p-5 md:p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                           <div className="flex items-center gap-2.5">
                              <span className="p-2.5 rounded-2xl bg-indigo-50 text-indigo-600">
                                 <Wallet size={22} />
                              </span>
                              <div>
                                 <h2 className="text-xl md:text-2xl font-black text-slate-800">ดูรายได้และค่าตอบแทน</h2>
                                 <p className="text-xs font-bold text-slate-500 mt-0.5">
                                    พนักงาน: <span className="text-slate-800 font-extrabold">{employee.name}</span> ({employee.branch || 'สาขาหลัก'}) • คอมคอร์ส <span className="text-indigo-600 font-extrabold">{commissionDetails?.courseTierInfo?.enabled ? `ขั้นบันได (${commissionDetails.courseTierInfo.currentTier?.rate || 0}%)` : `${employee.commissionRate || 0}%`}</span> • คอมสินค้า <span className="text-amber-600 font-extrabold">{employee.productCommissionRate || 0}%</span>
                                 </p>
                              </div>
                           </div>
                        </div>

                        <div className="flex items-center gap-2 self-start md:self-auto">
                           <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2 text-xs font-bold text-slate-700">
                              <Calendar size={15} className="text-slate-400" />
                              <span className="text-slate-400">เดือน:</span>
                              <input 
                                 type="month" 
                                 value={payrollMonth} 
                                 onChange={e => setPayrollMonth(e.target.value)} 
                                 className="bg-transparent font-black text-slate-800 outline-none cursor-pointer"
                              />
                           </div>
                           {payrollMonth !== getLocalYYYYMMDD().substring(0, 7) && (
                              <button 
                                 type="button"
                                 onClick={() => setPayrollMonth(getLocalYYYYMMDD().substring(0, 7))}
                                 className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 rounded-2xl transition-colors shrink-0"
                              >
                                 เดือนนี้
                              </button>
                           )}
                        </div>
                     </div>

                     {/* 2. Sub-tabs Navigation */}
                     <div className="flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 gap-1.5 overflow-x-auto no-scrollbar">
                        {[
                           { 
                              id: 'summary', 
                              icon: BarChart3, 
                              label: 'สรุปยอดแต่ละประเภท', 
                              badge: `฿${totalAllIncome.toLocaleString()}`, 
                              badgeColor: 'bg-emerald-100 text-emerald-800' 
                           },
                           { 
                              id: 'service', 
                              icon: UserCheck, 
                              label: 'ค่ามือ / ค่าบริการ', 
                              badge: `฿${totalFilteredServiceFees.toLocaleString()}`, 
                              badgeColor: 'bg-pink-100 text-pink-700' 
                           },
                           { 
                              id: 'product', 
                              icon: Package, 
                              label: 'คอมสินค้า', 
                              badge: `฿${commissionDetails.totalProductCommission.toLocaleString()}`, 
                              badgeColor: 'bg-amber-100 text-amber-800' 
                           },
                           { 
                              id: 'course', 
                              icon: Sparkles, 
                              label: 'คอมคอส', 
                              badge: `฿${commissionDetails.totalCourseCommission.toLocaleString()}`, 
                              badgeColor: 'bg-indigo-100 text-indigo-800' 
                           },
                        ].map(tab => (
                           <button
                              key={tab.id}
                              onClick={() => setIncomeSubTab(tab.id)}
                              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs md:text-sm whitespace-nowrap transition-all ${
                                 incomeSubTab === tab.id
                                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80 font-black'
                                    : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'
                              }`}
                           >
                              <tab.icon size={16} className={incomeSubTab === tab.id ? 'text-indigo-600' : 'text-slate-400'} />
                              <span>{tab.label}</span>
                              <span className={`text-[10px] md:text-xs font-black px-2 py-0.5 rounded-full ${tab.badgeColor}`}>
                                 {tab.badge}
                              </span>
                           </button>
                        ))}
                     </div>

                     {/* 3. Sub-tab Content: summary (สรุปยอดแต่ละประเภท) */}
                     {incomeSubTab === 'summary' && (
                        <div className="space-y-6">
                           {/* 4 Cards Overview */}
                           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                              <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 text-white p-5 rounded-3xl shadow-lg shadow-indigo-600/20 flex flex-col justify-between">
                                 <div>
                                    <div className="flex items-center justify-between mb-2">
                                       <span className="text-xs font-bold text-indigo-200 uppercase tracking-wider">รายได้รวมทั้งหมด</span>
                                       <span className="p-1.5 rounded-xl bg-white/10 text-white"><Coins size={16} /></span>
                                    </div>
                                    <h3 className="text-2xl md:text-3xl font-black">฿{totalAllIncome.toLocaleString()}</h3>
                                 </div>
                                 <p className="text-[11px] text-indigo-200 font-medium mt-3 pt-3 border-t border-white/10">
                                    ค่ามือ + คอมสินค้า + คอมคอร์ส
                                 </p>
                              </div>

                              <div className="bg-white p-5 rounded-3xl border border-pink-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                                 <div>
                                    <div className="flex items-center justify-between mb-2">
                                       <span className="text-xs font-bold text-pink-600 uppercase tracking-wider flex items-center gap-1.5">
                                          <UserCheck size={14} /> ค่ามือ / ค่าบริการ (DF)
                                       </span>
                                       <span className="text-[10px] font-bold text-pink-700 bg-pink-50 px-2 py-0.5 rounded-full border border-pink-100">
                                          {pctService}%
                                       </span>
                                    </div>
                                    <h3 className="text-2xl font-black text-pink-600">฿{totalFilteredServiceFees.toLocaleString()}</h3>
                                    <p className="text-xs font-bold text-slate-500 mt-1">
                                       {myFilteredServiceLogs.filter(s => !s.isCancelled && s.status !== 'ยกเลิก').length} รายการ
                                    </p>
                                 </div>
                                 <button
                                    onClick={() => setIncomeSubTab('service')}
                                    className="mt-3 pt-3 border-t border-slate-100 text-xs font-bold text-pink-600 hover:text-pink-700 flex items-center justify-between"
                                 >
                                    <span>บันทึก & ดูประวัติค่ามือ</span>
                                    <ArrowRight size={14} />
                                 </button>
                              </div>

                              <div className="bg-white p-5 rounded-3xl border border-amber-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                                 <div>
                                    <div className="flex items-center justify-between mb-2">
                                       <span className="text-xs font-bold text-amber-700 uppercase tracking-wider flex items-center gap-1.5">
                                          <Package size={14} /> คอมมิชชั่นสินค้า
                                       </span>
                                       <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-100">
                                          {employee.productCommissionRate || 0}%
                                       </span>
                                    </div>
                                    <h3 className="text-2xl font-black text-amber-600">฿{commissionDetails.totalProductCommission.toLocaleString()}</h3>
                                    <p className="text-xs font-bold text-slate-500 mt-1">
                                       ยอดขาย ฿{commissionDetails.totalProductSales.toLocaleString()} ({commissionDetails.productItems.length} รายการ)
                                    </p>
                                 </div>
                                 <button
                                    onClick={() => setIncomeSubTab('product')}
                                    className="mt-3 pt-3 border-t border-slate-100 text-xs font-bold text-amber-700 hover:text-amber-800 flex items-center justify-between"
                                 >
                                    <span>ดูรายการคอมสินค้า</span>
                                    <ArrowRight size={14} />
                                 </button>
                              </div>

                              <div className="bg-white p-5 rounded-3xl border border-indigo-200/80 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                                 <div>
                                    <div className="flex items-center justify-between mb-2">
                                       <span className="text-xs font-bold text-indigo-700 uppercase tracking-wider flex items-center gap-1.5">
                                          <Sparkles size={14} /> คอมมิชชั่นคอร์ส
                                       </span>
                                       <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                                          {commissionDetails?.courseTierInfo?.enabled
                                            ? `ขั้นบันได ${commissionDetails.courseTierInfo.currentTier?.rate || 0}%`
                                            : `${employee.commissionRate || 0}%`}
                                       </span>
                                    </div>
                                    <h3 className="text-2xl font-black text-indigo-600">฿{commissionDetails.totalCourseCommission.toLocaleString()}</h3>
                                    <p className="text-xs font-bold text-slate-500 mt-1">
                                       ยอดขาย ฿{commissionDetails.totalCourseSales.toLocaleString()} ({commissionDetails.courseItems.length} รายการ)
                                    </p>
                                 </div>
                                 <button
                                    onClick={() => setIncomeSubTab('course')}
                                    className="mt-3 pt-3 border-t border-slate-100 text-xs font-bold text-indigo-700 hover:text-indigo-800 flex items-center justify-between"
                                 >
                                    <span>ดูรายการคอมคอส</span>
                                    <ArrowRight size={14} />
                                 </button>
                              </div>
                           </div>

                           {/* Visual Distribution Bar */}
                           <div className="bg-white p-5 md:p-6 rounded-3xl border border-slate-200 shadow-sm">
                              <div className="flex justify-between items-center mb-3">
                                 <h3 className="font-black text-slate-800 text-sm md:text-base flex items-center gap-2">
                                    <PieChart size={18} className="text-indigo-600" /> สัดส่วนรายได้แต่ละประเภท ({formatMonthLabel(payrollMonth)})
                                 </h3>
                                 <span className="text-xs font-bold text-slate-500">รวม ฿{totalAllIncome.toLocaleString()}</span>
                              </div>
                              
                              <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex gap-0.5 p-0.5">
                                 {pctService > 0 && (
                                    <div 
                                       style={{ width: `${pctService}%` }} 
                                       className="bg-pink-500 h-full rounded-full transition-all duration-500 cursor-pointer hover:opacity-90"
                                       title={`ค่ามือ: ${pctService}% (฿${totalFilteredServiceFees.toLocaleString()})`}
                                       onClick={() => setIncomeSubTab('service')}
                                    />
                                 )}
                                 {pctProduct > 0 && (
                                    <div 
                                       style={{ width: `${pctProduct}%` }} 
                                       className="bg-amber-500 h-full rounded-full transition-all duration-500 cursor-pointer hover:opacity-90"
                                       title={`คอมสินค้า: ${pctProduct}% (฿${commissionDetails.totalProductCommission.toLocaleString()})`}
                                       onClick={() => setIncomeSubTab('product')}
                                    />
                                 )}
                                 {pctCourse > 0 && (
                                    <div 
                                       style={{ width: `${pctCourse}%` }} 
                                       className="bg-indigo-600 h-full rounded-full transition-all duration-500 cursor-pointer hover:opacity-90"
                                       title={`คอมคอส: ${pctCourse}% (฿${commissionDetails.totalCourseCommission.toLocaleString()})`}
                                       onClick={() => setIncomeSubTab('course')}
                                    />
                                 )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-3 border-t border-slate-100 text-xs">
                                 <div className="flex items-center gap-2 cursor-pointer hover:opacity-80" onClick={() => setIncomeSubTab('service')}>
                                    <span className="w-3 h-3 rounded-full bg-pink-500 shrink-0" />
                                    <span className="font-bold text-slate-600">ค่ามือ:</span>
                                    <span className="font-black text-pink-600">฿{totalFilteredServiceFees.toLocaleString()}</span>
                                    <span className="text-slate-400 text-[11px]">({pctService}%)</span>
                                 </div>
                                 <div className="flex items-center gap-2 cursor-pointer hover:opacity-80" onClick={() => setIncomeSubTab('product')}>
                                    <span className="w-3 h-3 rounded-full bg-amber-500 shrink-0" />
                                    <span className="font-bold text-slate-600">คอมสินค้า:</span>
                                    <span className="font-black text-amber-600">฿{commissionDetails.totalProductCommission.toLocaleString()}</span>
                                    <span className="text-slate-400 text-[11px]">({pctProduct}%)</span>
                                 </div>
                                 <div className="flex items-center gap-2 cursor-pointer hover:opacity-80" onClick={() => setIncomeSubTab('course')}>
                                    <span className="w-3 h-3 rounded-full bg-indigo-600 shrink-0" />
                                    <span className="font-bold text-slate-600">คอมคอส:</span>
                                    <span className="font-black text-indigo-600">฿{commissionDetails.totalCourseCommission.toLocaleString()}</span>
                                    <span className="text-slate-400 text-[11px]">({pctCourse}%)</span>
                                 </div>
                              </div>
                           </div>

                           {/* Detailed Category Table */}
                           <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                              <div className="p-5 border-b border-slate-100 flex justify-between items-center">
                                 <h3 className="font-black text-slate-800 text-sm md:text-base flex items-center gap-2">
                                    <Layers size={18} className="text-indigo-600" /> ตารางสรุปรายละเอียดรายได้แต่ละประเภท
                                 </h3>
                                 <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
                                    {formatMonthLabel(payrollMonth)}
                                 </span>
                              </div>

                              <div className="overflow-x-auto">
                                 <table className="w-full text-left text-xs md:text-sm">
                                    <thead className="bg-slate-50 text-slate-600 font-black border-b border-slate-200">
                                       <tr>
                                          <th className="py-3.5 px-5">ประเภทรายได้</th>
                                          <th className="py-3.5 px-4 text-center">อัตราผลตอบแทน</th>
                                          <th className="py-3.5 px-4 text-right">ฐานคิด / ยอดขาย</th>
                                          <th className="py-3.5 px-4 text-center">จำนวนรายการ</th>
                                          <th className="py-3.5 px-5 text-right font-black">รายได้ที่ได้รับ</th>
                                          <th className="py-3.5 px-4 text-center">สัดส่วน</th>
                                          <th className="py-3.5 px-4 text-center">ดูรายละเอียด</th>
                                       </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-bold">
                                       <tr className="hover:bg-slate-50/70 transition-colors">
                                          <td className="py-4 px-5">
                                             <div className="flex items-center gap-2.5">
                                                <span className="p-2 rounded-xl bg-pink-50 text-pink-600 shrink-0">
                                                   <UserCheck size={16} />
                                                </span>
                                                <div>
                                                   <p className="font-black text-slate-800">ค่ามือ / ค่าบริการ (DF)</p>
                                                   <p className="text-[11px] text-slate-400 font-medium">หัตถการหน้าร้าน, กดสิว, สปา, จี้ไฝ/กระ/ติ่งเนื้อ</p>
                                                </div>
                                             </div>
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600 text-xs">
                                             10-20% หรือ 10-100 บ./ครั้ง
                                          </td>
                                          <td className="py-4 px-4 text-right text-slate-700">
                                             ฿{myFilteredServiceLogs.reduce((sum, s) => sum + (s.isCancelled ? 0 : Number(s.amount || 0)), 0).toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {myFilteredServiceLogs.filter(s => !s.isCancelled && s.status !== 'ยกเลิก').length} ครั้ง
                                          </td>
                                          <td className="py-4 px-5 text-right font-black text-pink-600 text-base">
                                             ฿{totalFilteredServiceFees.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {pctService}%
                                          </td>
                                          <td className="py-4 px-4 text-center">
                                             <button 
                                                onClick={() => setIncomeSubTab('service')}
                                                className="text-xs text-pink-600 hover:text-pink-800 bg-pink-50 hover:bg-pink-100 px-3 py-1.5 rounded-xl font-bold transition-colors inline-flex items-center gap-1"
                                             >
                                                ดูรายการ <ChevronRight size={13} />
                                             </button>
                                          </td>
                                       </tr>

                                       <tr className="hover:bg-slate-50/70 transition-colors">
                                          <td className="py-4 px-5">
                                             <div className="flex items-center gap-2.5">
                                                <span className="p-2 rounded-xl bg-amber-50 text-amber-600 shrink-0">
                                                   <Package size={16} />
                                                </span>
                                                <div>
                                                   <p className="font-black text-slate-800">ค่าคอมมิชชั่นสินค้า</p>
                                                   <p className="text-[11px] text-slate-400 font-medium">ยอดขายเวชสำอางและผลิตภัณฑ์</p>
                                                </div>
                                             </div>
                                          </td>
                                          <td className="py-4 px-4 text-center text-amber-700 font-black">
                                             {employee.productCommissionRate || 0}%
                                          </td>
                                          <td className="py-4 px-4 text-right text-slate-700">
                                             ฿{commissionDetails.totalProductSales.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {commissionDetails.productItems.length} รายการ
                                          </td>
                                          <td className="py-4 px-5 text-right font-black text-amber-600 text-base">
                                             ฿{commissionDetails.totalProductCommission.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {pctProduct}%
                                          </td>
                                          <td className="py-4 px-4 text-center">
                                             <button 
                                                onClick={() => setIncomeSubTab('product')}
                                                className="text-xs text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 rounded-xl font-bold transition-colors inline-flex items-center gap-1"
                                             >
                                                ดูรายการ <ChevronRight size={13} />
                                             </button>
                                          </td>
                                       </tr>

                                       <tr className="hover:bg-slate-50/70 transition-colors">
                                          <td className="py-4 px-5">
                                             <div className="flex items-center gap-2.5">
                                                <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600 shrink-0">
                                                   <Sparkles size={16} />
                                                </span>
                                                <div>
                                                   <p className="font-black text-slate-800">ค่าคอมมิชชั่นคอร์ส</p>
                                                   <p className="text-[11px] text-slate-400 font-medium">ยอดขายคอร์สใหม่, เปิดคอร์ส, ซื้อเพิ่ม</p>
                                                </div>
                                             </div>
                                          </td>
                                          <td className="py-4 px-4 text-center text-indigo-700 font-black">
                                             {commissionDetails?.courseTierInfo?.enabled
                                               ? `ขั้นบันได (${commissionDetails.courseTierInfo.effectiveRate}%)`
                                               : `${employee.commissionRate || 0}%`}
                                          </td>
                                          <td className="py-4 px-4 text-right text-slate-700">
                                             ฿{commissionDetails.totalCourseSales.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {commissionDetails.courseItems.length} รายการ
                                          </td>
                                          <td className="py-4 px-5 text-right font-black text-indigo-600 text-base">
                                             ฿{commissionDetails.totalCourseCommission.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             {pctCourse}%
                                          </td>
                                          <td className="py-4 px-4 text-center">
                                             <button 
                                                onClick={() => setIncomeSubTab('course')}
                                                className="text-xs text-indigo-700 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl font-bold transition-colors inline-flex items-center gap-1"
                                             >
                                                ดูรายการ <ChevronRight size={13} />
                                             </button>
                                          </td>
                                       </tr>
                                    </tbody>
                                    <tfoot className="bg-slate-50 font-black text-slate-900 border-t-2 border-slate-200">
                                       <tr>
                                          <td colSpan="4" className="py-4 px-5 text-sm md:text-base">
                                             รวมรายได้จากงานบริการ & ค่าคอมทั้งหมด
                                          </td>
                                          <td className="py-4 px-5 text-right text-emerald-600 text-lg md:text-xl font-black">
                                             ฿{totalAllIncome.toLocaleString()}
                                          </td>
                                          <td className="py-4 px-4 text-center text-slate-600">
                                             100%
                                          </td>
                                          <td></td>
                                       </tr>
                                    </tfoot>
                                 </table>
                              </div>
                           </div>

                           {/* Full Monthly Payroll Card */}
                           {payrollEmployee && (
                              <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white rounded-3xl p-6 shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                                 <div>
                                    <div className="flex items-center gap-2 text-indigo-300 font-bold text-xs uppercase tracking-wider mb-1">
                                       <Receipt size={16} /> สรุปรายได้รวมประจำเดือน ({formatMonthLabel(payrollMonth)})
                                    </div>
                                    <h4 className="text-2xl md:text-3xl font-black text-white flex items-baseline gap-2">
                                       <span>฿{(payrollEmployee.grossEarnings ?? payrollEmployee.totalIncome ?? 0).toLocaleString()}</span>
                                       <span className="text-xs text-emerald-400 font-bold">(รายได้รวมก่อนหัก)</span>
                                    </h4>
                                    <p className="text-xs text-slate-300 mt-1.5 font-medium leading-relaxed">
                                       ฐาน ฿{(payrollEmployee.baseSalary ?? 0).toLocaleString()} • ค่าอาหาร ฿{(payrollEmployee.totalFoodAllowance ?? 0).toLocaleString()} • ค่าคอม+ค่ามือ ฿{((payrollEmployee.totalCommission || 0) + (payrollEmployee.totalServiceFees || 0)).toLocaleString()}{payrollEmployee.totalAdvances > 0 ? ` • เบิกล่วงหน้า -฿${payrollEmployee.totalAdvances.toLocaleString()}` : ''}{payrollEmployee.totalPendingDebt > 0 ? ` • หักค้างชำระ -฿${payrollEmployee.totalPendingDebt.toLocaleString()}` : ''}
                                    </p>
                                    <div className="mt-2 text-xs font-bold text-slate-300 flex items-center gap-1.5">
                                       <span>ยอดคงเหลือรับสุทธิ:</span>
                                       <span className="text-emerald-400 font-black font-mono text-sm">฿{(payrollEmployee.totalIncome ?? 0).toLocaleString()}</span>
                                    </div>
                                 </div>
                                 <button
                                    type="button"
                                    onClick={() => setShowPayslip(true)}
                                    className="py-3 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-sm shadow-lg shadow-indigo-600/30 transition-all flex items-center gap-2 shrink-0 active:scale-95"
                                 >
                                    <Printer size={16} /> ดูสลิปเงินเดือน
                                 </button>
                              </div>
                           )}
                        </div>
                     )}

                     {/* 4. Sub-tab Content: service (ค่ามือ / ค่าบริการ) */}
                     {incomeSubTab === 'service' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-6 flex items-center gap-2">
                                 <UserCheck className="text-pink-500" /> บันทึกค่ามือ / ค่าจี้ไฝ
                              </h3>
                              <form onSubmit={handleSubmitService} className="space-y-4">
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">วันที่ทำงาน</label>
                                     <input required type="date" value={serviceForm.date} onChange={e => setServiceForm({...serviceForm, date: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" />
                                  </div>
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">ประเภท</label>
                                     <select required value={serviceForm.type} onChange={e => setServiceForm({...serviceForm, type: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700">
                                        <option value="ค่ามือ">ค่ามือ</option>
                                        <option value="ค่าจี้ไฝ">ค่าจี้ไฝ</option>
                                     </select>
                                  </div>
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">จำนวนเงิน (บาท)</label>
                                     <input required type="number" min="0" step="any" value={serviceForm.amount} onChange={e => setServiceForm({...serviceForm, amount: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-lg" placeholder="ระบุจำนวนเงิน..." />
                                  </div>
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">รายละเอียด (ไม่บังคับ)</label>
                                     <textarea rows="2" value={serviceForm.note} onChange={e => setServiceForm({...serviceForm, note: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="ระบุรายละเอียดเพิ่มเติม..."></textarea>
                                  </div>
                                  <button type="submit" disabled={isSubmittingService} className="w-full py-4 bg-pink-500 hover:bg-pink-600 text-white rounded-2xl font-black shadow-xl shadow-pink-500/30 transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50 mt-4">
                                    <Check size={18} /> บันทึกยอด
                                  </button>
                              </form>
                           </div>

                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <div className="flex justify-between items-center mb-6">
                                 <div>
                                    <h3 className="text-lg md:text-xl font-black text-slate-800">ประวัติการบันทึกค่ามือ</h3>
                                    <p className="text-xs font-bold text-slate-400 mt-0.5">ประจำเดือน {formatMonthLabel(payrollMonth)}</p>
                                 </div>
                                 <span className="text-sm font-black text-pink-600 bg-pink-50 px-3 py-1 rounded-full border border-pink-100">
                                    รวม ฿{totalFilteredServiceFees.toLocaleString()}
                                 </span>
                              </div>

                              <div className="space-y-3">
                                 {myFilteredServiceLogs.length === 0 ? (
                                    <div className="py-12 text-center text-slate-400 font-bold bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                                       ไม่มีประวัติการบันทึกค่ามือในเดือนนี้
                                    </div>
                                 ) : myFilteredServiceLogs.map(log => {
                                       const posMatch = String(log.note || '').match(/POS:?\s*(POS[A-Za-z0-9_-]+)/i) || String(log.note || '').match(/(POS\d+)/i);
                                       const posNo = posMatch ? posMatch[1] : (log.orderNo || null);
                                       const linkedOrder = posNo ? orders.find(o => o.orderNo === posNo || o.id === posNo) : null;
                                       const isCancelled = log.isCancelled || log.status === 'ยกเลิก' || log.status === 'cancelled' || (linkedOrder && (linkedOrder.status === 'ยกเลิก' || linkedOrder.status === 'cancelled'));
                                       const fee = isCancelled ? 0 : Math.ceil(calculateServiceLogFee(log));

                                       return (
                                          <div key={log.id} className={`p-4 rounded-2xl border transition-all ${isCancelled ? 'border-rose-100 bg-rose-50/30' : 'border-slate-100 bg-slate-50'} flex flex-col gap-2`}>
                                             <div className="flex justify-between items-start">
                                                <div>
                                                   {isCancelled ? (
                                                      <h4 className="font-black text-slate-400 text-lg flex items-center gap-2 flex-wrap">
                                                         <span className="line-through">฿{Number(log.amount).toLocaleString()}</span>
                                                         <span className="text-xs font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                                            ❌ บิลยกเลิก (ได้ ฿0)
                                                         </span>
                                                      </h4>
                                                   ) : (
                                                      <h4 className="font-black text-pink-600 text-lg flex items-center gap-2 flex-wrap">
                                                         ฿{Number(log.amount).toLocaleString()} 
                                                         <span className="text-sm font-bold text-emerald-500">
                                                            (ได้ ฿{fee.toLocaleString()})
                                                         </span>
                                                      </h4>
                                                   )}
                                                   <p className="text-xs font-bold text-slate-500 mt-0.5">{new Date(log.date).toLocaleDateString('th-TH')} - {log.type}</p>
                                                   {(log.staffCount > 1 || log.sharedWith) && (
                                                      <div className="text-[11px] font-bold text-indigo-600 bg-indigo-50/70 px-2 py-0.5 rounded-md border border-indigo-100 inline-flex items-center gap-1 mt-1">
                                                         <Users size={12}/> ทำร่วมกัน {log.staffCount || 2} คน (ยอดบิลเต็ม ฿{Number(log.totalBillAmount || (log.amount * (log.staffCount || 2))).toLocaleString()})
                                                      </div>
                                                   )}
                                                </div>
                                                <button 
                                                   onClick={() => {
                                                      if (window.confirm('ต้องการลบประวัติค่ามือนี้หรือไม่?')) {
                                                         internalDeleteServiceLog(log.id);
                                                      }
                                                   }}
                                                   className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors flex-shrink-0 ml-2"
                                                   title="ลบข้อมูล"
                                                >
                                                   <Trash2 size={16} />
                                                </button>
                                             </div>
                                             
                                             {posNo ? (
                                                <button 
                                                   type="button"
                                                   onClick={() => {
                                                      setSelectedPosReceipt(linkedOrder || {
                                                         orderNo: posNo,
                                                         branch: log.branch || employee.branch,
                                                         createdAt: log.createdAt || log.date,
                                                         price: log.totalBillAmount || log.amount,
                                                         status: isCancelled ? 'ยกเลิก' : 'สำเร็จ',
                                                         paymentStaff: log.sharedWith || log.employeeName || employee.name,
                                                         courseName: log.type,
                                                         cartItems: [{ name: log.type, qty: 1, price: log.totalBillAmount || log.amount, type: 'service' }]
                                                      });
                                                   }}
                                                   className="w-full mt-1.5 flex items-center justify-between p-2.5 rounded-xl bg-white hover:bg-indigo-50/80 border border-slate-200 hover:border-indigo-300 transition-all group shadow-sm text-left"
                                                >
                                                   <div className="flex items-center gap-2.5">
                                                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isCancelled ? 'bg-rose-50 text-rose-500 border border-rose-100' : 'bg-indigo-50 text-indigo-600 border border-indigo-100 group-hover:bg-indigo-600 group-hover:text-white transition-colors'}`}>
                                                         <Receipt size={16} />
                                                      </div>
                                                      <div>
                                                         <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                                                            <span>POS: {posNo}</span>
                                                            {isCancelled ? (
                                                               <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">บิลยกเลิก</span>
                                                            ) : (
                                                               <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">สำเร็จ</span>
                                                            )}
                                                         </div>
                                                         <div className="text-[10px] text-slate-400 font-medium">แตะเพื่อดูใบเสร็จและรายการย้อนหลัง</div>
                                                      </div>
                                                   </div>
                                                   <div className="flex items-center gap-1 text-xs font-bold text-indigo-600 group-hover:translate-x-0.5 transition-transform shrink-0">
                                                      <FileText size={13} />
                                                      <span className="text-[11px]">ดูใบเสร็จ</span>
                                                      <ChevronRight size={14} className="text-slate-400 group-hover:text-indigo-600" />
                                                   </div>
                                                </button>
                                             ) : log.note ? (
                                                <p className="text-sm text-slate-600 bg-white p-2 rounded-xl border border-slate-100 mt-1">{log.note}</p>
                                             ) : null}
                                          </div>
                                       );
                                    })}
                              </div>
                           </div>
                        </div>
                     )}

                     {/* 5. Sub-tab Content: product (คอมสินค้า) */}
                     {incomeSubTab === 'product' && (
                        <div className="space-y-4">
                           {/* Summary Banner */}
                           <div className="bg-amber-50/80 border border-amber-200/80 p-5 rounded-3xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                              <div className="flex items-center gap-3">
                                 <span className="p-3 bg-amber-500 text-white rounded-2xl shadow-md shadow-amber-500/20">
                                    <Package size={22} />
                                 </span>
                                 <div>
                                    <h3 className="text-lg font-black text-amber-950">ประวัติค่าคอมมิชชั่นสินค้า</h3>
                                    <p className="text-xs font-bold text-amber-800/80 mt-0.5">
                                       อัตรา {employee.productCommissionRate || 0}% • ยอดขายสินค้ารวม ฿{commissionDetails.totalProductSales.toLocaleString()} ({commissionDetails.productItems.length} รายการ)
                                    </p>
                                 </div>
                              </div>
                              <div className="text-left sm:text-right">
                                 <p className="text-[11px] font-bold text-amber-700 uppercase">ค่าคอมมิชชั่นสินค้าที่ได้รับ</p>
                                 <p className="text-2xl font-black text-amber-700">฿{commissionDetails.totalProductCommission.toLocaleString()}</p>
                              </div>
                           </div>

                           {/* Product Items List */}
                           {commissionDetails.productItems.length === 0 ? (
                              <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 font-bold">
                                 <Package size={44} className="mx-auto text-slate-300 mb-2 stroke-1" />
                                 <p>ไม่มีรายการขายสินค้าในเดือน {formatMonthLabel(payrollMonth)}</p>
                              </div>
                           ) : (
                              <div className="space-y-3">
                                 {commissionDetails.productItems.map((item, idx) => {
                                    const posNo = item.orderNo;
                                    const linkedOrder = posNo ? orders.find(o => o.orderNo === posNo || o.id === posNo) : null;
                                    
                                    return (
                                       <div key={item.id || idx} className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col gap-2.5">
                                          <div className="flex justify-between items-start gap-3">
                                             <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                   <h4 className="font-black text-slate-800 text-base">{item.itemName}</h4>
                                                   {item.isBundle && (
                                                      <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                                                         เซตผลิตภัณฑ์คู่คอร์ส
                                                      </span>
                                                   )}
                                                   {item.isCreditDeducted && (
                                                      <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200">
                                                         หักยอดชำระด้วยเครดิต (คิดเฉพาะยอดชำระเพิ่ม ฿{Math.round(item.price).toLocaleString()})
                                                      </span>
                                                   )}
                                                </div>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                   {item.date} {item.time && `• ${item.time}`} • ลูกค้า: <span className="font-bold text-slate-700">{item.customerName}</span> {item.customerPhone ? `(${item.customerPhone})` : ''}
                                                </p>
                                                {item.shareCount > 1 && (
                                                   <div className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 inline-flex items-center gap-1 mt-1.5">
                                                      <Users size={12}/> ทำร่วมกัน {item.shareCount} คน ({item.staffNames?.join(', ')})
                                                   </div>
                                                )}
                                             </div>

                                             <div className="text-right shrink-0">
                                                <div className="text-lg font-black text-emerald-600">
                                                   +฿{Math.ceil(item.commission).toLocaleString()}
                                                </div>
                                                <p className="text-[11px] text-slate-400 font-medium">
                                                   {item.rate}% จาก ฿{Math.round(item.salesShare).toLocaleString()}
                                                </p>
                                             </div>
                                          </div>

                                          {posNo && (
                                             <button
                                                type="button"
                                                onClick={() => {
                                                   setSelectedPosReceipt(linkedOrder || item.linkedOrder || {
                                                      orderNo: posNo,
                                                      branch: item.branch || employee.branch,
                                                      createdAt: item.date,
                                                      price: item.price,
                                                      status: 'สำเร็จ',
                                                      paymentStaff: item.staffNames?.join('/') || employee.name,
                                                      courseName: item.itemName,
                                                      cartItems: [{ name: item.itemName, qty: 1, price: item.price, type: 'product' }]
                                                   });
                                                }}
                                                className="w-full mt-1 flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-left transition-colors group"
                                             >
                                                <div className="flex items-center gap-2">
                                                   <Receipt size={14} className="text-indigo-600" />
                                                   <span className="text-xs font-bold text-slate-700">POS: {posNo}</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-indigo-600 flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                                                   <FileText size={12} /> ดูใบเสร็จ <ChevronRight size={13} />
                                                </span>
                                             </button>
                                          )}
                                       </div>
                                    );
                                 })}
                              </div>
                           )}
                        </div>
                     )}

                     {/* 6. Sub-tab Content: course (คอมคอส) */}
                     {incomeSubTab === 'course' && (
                        <div className="space-y-4">
                           {/* Summary Banner */}
                           <div className="bg-indigo-50/80 border border-indigo-200/80 p-5 rounded-3xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                              <div className="flex items-center gap-3">
                                 <span className="p-3 bg-indigo-600 text-white rounded-2xl shadow-md shadow-indigo-600/20">
                                    <Sparkles size={22} />
                                 </span>
                                 <div>
                                    <h3 className="text-lg font-black text-indigo-950">ประวัติค่าคอมมิชชั่นคอร์ส</h3>
                                    <p className="text-xs font-bold text-indigo-800/80 mt-0.5">
                                       {commissionDetails?.courseTierInfo?.enabled
                                         ? `แบบขั้นบันได (เฉลี่ย ${commissionDetails.courseTierInfo.effectiveRate}% · ขั้นปัจจุบัน ${commissionDetails.courseTierInfo.currentTier?.rate || 0}%)`
                                         : `อัตรา ${employee.commissionRate || 0}%`} • ยอดขายคอร์สรวม ฿{commissionDetails.totalCourseSales.toLocaleString()} ({commissionDetails.courseItems.length} รายการ)
                                    </p>
                                 </div>
                              </div>
                              <div className="text-left sm:text-right">
                                 <p className="text-[11px] font-bold text-indigo-700 uppercase">ค่าคอมมิชชั่นคอร์สที่ได้รับ</p>
                                 <p className="text-2xl font-black text-indigo-700">฿{commissionDetails.totalCourseCommission.toLocaleString()}</p>
                              </div>
                           </div>

                           {/* Course Items List */}
                           {commissionDetails.courseItems.length === 0 ? (
                              <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 font-bold">
                                 <Sparkles size={44} className="mx-auto text-slate-300 mb-2 stroke-1" />
                                 <p>ไม่มีรายการขายคอร์สในเดือน {formatMonthLabel(payrollMonth)}</p>
                              </div>
                           ) : (
                              <div className="space-y-3">
                                 {commissionDetails.courseItems.map((item, idx) => {
                                    const posNo = item.orderNo;
                                    const linkedOrder = posNo ? orders.find(o => o.orderNo === posNo || o.id === posNo) : null;
                                    
                                    return (
                                       <div key={item.id || idx} className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col gap-2.5">
                                          <div className="flex justify-between items-start gap-3">
                                             <div>
                                                <h4 className="font-black text-slate-800 text-base">{item.itemName}</h4>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                   {item.date} {item.time && `• ${item.time}`} • ลูกค้า: <span className="font-bold text-slate-700">{item.customerName}</span> {item.customerPhone ? `(${item.customerPhone})` : ''}
                                                </p>
                                                {item.shareCount > 1 && (
                                                   <div className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 inline-flex items-center gap-1 mt-1.5">
                                                      <Users size={12}/> ทำร่วมกัน {item.shareCount} คน ({item.staffNames?.join(', ')})
                                                   </div>
                                                )}
                                             </div>

                                             <div className="text-right shrink-0">
                                                <div className="text-lg font-black text-indigo-600">
                                                   +฿{Math.ceil(item.commission).toLocaleString()}
                                                </div>
                                                <p className="text-[11px] text-slate-400 font-medium">
                                                   {item.rate}% จาก ฿{Math.round(item.salesShare).toLocaleString()}
                                                </p>
                                             </div>
                                          </div>

                                          {posNo && (
                                             <button
                                                type="button"
                                                onClick={() => {
                                                   setSelectedPosReceipt(linkedOrder || item.linkedOrder || {
                                                      orderNo: posNo,
                                                      branch: item.branch || employee.branch,
                                                      createdAt: item.date,
                                                      price: item.price,
                                                      status: 'สำเร็จ',
                                                      paymentStaff: item.staffNames?.join('/') || employee.name,
                                                      courseName: item.itemName,
                                                      cartItems: [{ name: item.itemName, qty: 1, price: item.price, type: 'course' }]
                                                   });
                                                }}
                                                className="w-full mt-1 flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-left transition-colors group"
                                             >
                                                <div className="flex items-center gap-2">
                                                   <Receipt size={14} className="text-indigo-600" />
                                                   <span className="text-xs font-bold text-slate-700">POS: {posNo}</span>
                                                </div>
                                                <span className="text-[11px] font-bold text-indigo-600 flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                                                   <FileText size={12} /> ดูใบเสร็จ <ChevronRight size={13} />
                                                </span>
                                             </button>
                                          )}
                                       </div>
                                    );
                                 })}
                              </div>
                           )}
                        </div>
                     )}
                  </div>
               );
            })()}
            
            {/* Requests Group */}
            {activeTab === 'requests_group' && (
               <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-full max-h-[80vh]">
                  <div className="flex overflow-x-auto custom-scrollbar bg-slate-50 border-b border-slate-200">
                     <button onClick={() => setRequestsSubTab('leave')} className={`flex-1 min-w-[110px] py-4 font-bold text-sm transition-colors whitespace-nowrap text-center ${requestsSubTab === 'leave' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>ยื่นขอลา</button>
                     <button onClick={() => setRequestsSubTab('finance')} className={`flex-1 min-w-[110px] py-4 font-bold text-sm transition-colors whitespace-nowrap text-center ${requestsSubTab === 'finance' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>เบิกเงินล่วงหน้า</button>
                     <button onClick={() => setRequestsSubTab('supplies')} className={`flex-1 min-w-[110px] py-4 font-bold text-sm transition-colors whitespace-nowrap text-center ${requestsSubTab === 'supplies' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>เบิกของใช้</button>
                     <button onClick={() => setRequestsSubTab('purchase')} className={`flex-1 min-w-[130px] py-4 font-bold text-sm transition-colors whitespace-nowrap text-center flex items-center justify-center gap-1.5 ${requestsSubTab === 'purchase' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>
                        <ShoppingBag size={16} /> ซื้อของเข้าร้าน
                     </button>
                  </div>
                  <div className="flex-1 overflow-y-auto custom-scrollbar p-0">
                     {requestsSubTab === 'leave' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-4 md:p-6">
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-2 flex items-center gap-2"><Send className="text-indigo-500" /> ยื่นคำขอลา</h3>
                              <p className="text-sm text-slate-500 font-bold mb-6">ส่งแบบฟอร์มขอลาหยุดให้ผู้จัดการพิจารณา</p>
                              <form onSubmit={handleSaveLeave} className="space-y-4">
                                 <div>
                                    <label className="block text-xs font-bold text-slate-500 mb-1">ประเภทการลา</label>
                                    <select required value={leaveForm.leaveType} onChange={e => setLeaveForm({...leaveForm, leaveType: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700">
                                       <option value="ลาป่วย">ลาป่วย</option>
                                       <option value="ลากิจ">ลากิจ</option>
                                       <option value="ลาพักร้อน">ลาพักร้อน</option>
                                       <option value="สลับวันหยุด">สลับวันหยุด</option>
                                       <option value="อื่นๆ">อื่นๆ</option>
                                    </select>
                                 </div>
                                 <div className="mt-4 p-4 bg-indigo-50 border border-indigo-100 rounded-xl">
                                        <label className="block text-xs font-bold text-indigo-800 mb-2">วันที่เลือก ({leaveForm.dates?.length || 0} วัน):</label>
                                        <div className="flex flex-wrap gap-2">
                                            {leaveForm.dates && leaveForm.dates.length > 0 ? (
                                                leaveForm.dates.map(d => (
                                                    <span key={d} className="px-3 py-1 bg-white text-indigo-700 rounded-lg text-sm font-bold shadow-sm border border-indigo-200">
                                                        {new Date(d).toLocaleDateString('th-TH')}
                                                    </span>
                                                ))
                                            ) : (
                                                <span className="text-sm text-slate-500 font-bold">ยังไม่ได้เลือกวัน (กรุณากลับไปเลือกที่ปฏิทิน)</span>
                                            )}
                                        </div>
                                     </div>
                                     {leaveForm.leaveType === 'สลับวันหยุด' && (
                                         <div>
                                            <label className="block text-xs font-bold text-slate-500 mb-1">วันที่มาทำงานชดเชย</label>
                                            <input required type="date" value={leaveForm.replacementDate} onChange={e => setLeaveForm({...leaveForm, replacementDate: e.target.value})} className="w-full bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 font-bold focus:border-amber-500 outline-none text-amber-700 text-sm" />
                                         </div>
                                     )}
                                 <div>
                                    <label className="block text-xs font-bold text-slate-500 mb-1">เหตุผลการลา</label>
                                    <textarea required rows="3" value={leaveForm.reason} onChange={e => setLeaveForm({...leaveForm, reason: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="ระบุเหตุผล..."></textarea>
                                 </div>
                                 <button type="submit" disabled={isSubmittingLeave} className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black shadow-xl shadow-indigo-600/30 transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50">
                                    <Send size={18} /> ส่งคำขอลา
                                 </button>
                              </form>
                           </div>
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-6">ประวัติการขอลา</h3>
                              <div className="space-y-3">
                                 {myLeaves.length === 0 ? (
                                    <div className="py-8 text-center text-slate-400 font-bold">ไม่มีประวัติการขอลา</div>
                                 ) : myLeaves.map(leave => (
                                    <div key={leave.id} className="p-4 rounded-2xl border border-slate-100 bg-slate-50 flex flex-col gap-2">
                                       <div className="flex justify-between items-start">
                                          <div>
                                             <h4 className="font-bold text-slate-700 text-sm">{leave.leaveType}</h4>
                                             <p className="text-xs font-bold text-slate-500 mt-0.5">{new Date(leave.startDate).toLocaleDateString('th-TH')} - {new Date(leave.endDate).toLocaleDateString('th-TH')}</p>
                                          </div>
                                          <span className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                                             leave.status === 'อนุมัติ' ? 'bg-emerald-100 text-emerald-700' :
                                             leave.status === 'ไม่อนุมัติ' ? 'bg-rose-100 text-rose-700' :
                                             'bg-amber-100 text-amber-700'
                                          }`}>
                                             {leave.status}
                                          </span>
                                       </div>
                                       <p className="text-sm text-slate-600 bg-white p-2 rounded-xl border border-slate-100">{leave.reason || '-'}</p>
                                    </div>
                                 ))}
                              </div>
                           </div>
                        </div>
                     )}
                     
                     {requestsSubTab === 'finance' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-4 md:p-6">
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-2 flex items-center gap-2"><Wallet className="text-emerald-500" /> ขอเบิกเงินล่วงหน้า</h3>
                              <p className="text-sm text-slate-500 font-bold mb-6">กรอกแบบฟอร์มเพื่อส่งคำขอเบิกเงินล่วงหน้าให้ผู้จัดการพิจารณา</p>
                              
                              <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-100 mb-6 flex flex-col sm:flex-row justify-between sm:items-end gap-4">
                                 <div>
                                   <div className="text-xs font-bold text-emerald-600 mb-1">ฐานเงินเดือนของคุณ</div>
                                   <div className="text-2xl font-black text-emerald-700 flex items-center gap-1">
                                     <DollarSign size={20} />
                                     {employee.baseSalary ? Number(employee.baseSalary).toLocaleString() : '0'} <span className="text-sm font-bold">บาท</span>
                                   </div>
                                 </div>
                                 <div className="flex flex-col sm:flex-row gap-2">
                                    <input 
                                      type="month" 
                                      value={payrollMonth} 
                                      onChange={e => setPayrollMonth(e.target.value)}
                                      className="bg-white border border-emerald-200 px-3 py-2 rounded-xl font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm text-emerald-700 w-full sm:w-auto"
                                    />
                                    <button onClick={() => setShowPayslip(true)} className="py-2 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-md transition-colors text-sm whitespace-nowrap">
                                       ดูสลิปเงินเดือน
                                    </button>
                                 </div>
                              </div>

                              <form onSubmit={handleSaveAdvance} className="space-y-4">
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">จำนวนเงินที่ต้องการเบิก (บาท)</label>
                                     <input required type="number" min="1" value={advanceForm.amount} onChange={e => setAdvanceForm({...advanceForm, amount: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-lg" placeholder="ตัวอย่าง: 1000" />
                                  </div>
                                  <div>
                                     <label className="block text-xs font-bold text-slate-500 mb-1">เหตุผลความจำเป็น</label>
                                     <textarea required rows="3" value={advanceForm.reason} onChange={e => setAdvanceForm({...advanceForm, reason: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="ระบุเหตุผล..."></textarea>
                                  </div>
                                  <button type="submit" disabled={isSubmittingAdvance} className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black shadow-xl shadow-emerald-600/30 transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50">
                                    <Send size={18} /> ส่งคำขอเบิกเงิน
                                  </button>
                              </form>
                           </div>

                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-6">ประวัติการขอเบิกเงิน</h3>
                              <div className="space-y-3">
                                 {myAdvances.length === 0 ? (
                                    <div className="py-8 text-center text-slate-400 font-bold">ไม่มีประวัติการเบิกเงินล่วงหน้า</div>
                                 ) : myAdvances.map(adv => (
                                    <div key={adv.id} className="p-4 rounded-2xl border border-slate-100 bg-slate-50 flex flex-col gap-2">
                                       <div className="flex justify-between items-start">
                                          <div>
                                             <h4 className="font-black text-emerald-600 text-lg">฿{Number(adv.amount).toLocaleString()}</h4>
                                             <p className="text-xs font-bold text-slate-500 mt-0.5">{new Date(adv.createdAt).toLocaleDateString('th-TH')}</p>
                                          </div>
                                          <span className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                                             adv.status === 'อนุมัติ' ? 'bg-emerald-100 text-emerald-700' :
                                             adv.status === 'ไม่อนุมัติ' ? 'bg-rose-100 text-rose-700' :
                                             'bg-amber-100 text-amber-700'
                                          }`}>
                                             {adv.status === 'อนุมัติ' && <Check size={14}/>}
                                             {adv.status === 'ไม่อนุมัติ' && <XCircle size={14}/>}
                                             {adv.status}
                                          </span>
                                       </div>
                                       <p className="text-sm text-slate-600 bg-white p-2 rounded-xl border border-slate-100">{adv.reason || '-'}</p>
                                    </div>
                                 ))}
                              </div>
                           </div>
                        </div>
                     )}
                     {requestsSubTab === 'supplies' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-4 md:p-6">
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 mb-2 flex items-center gap-2"><ShoppingCart className="text-indigo-500" /> ขอเบิกของใช้ในร้าน</h3>
                              <p className="text-sm text-slate-500 font-bold mb-6">ระบุของใช้ที่ต้องการเบิกเพื่อใช้ในงาน</p>
                              <form onSubmit={handleSaveSupplies} className="space-y-4">
                                 <div>
                                    <label className="block text-xs font-bold text-slate-500 mb-1">ชื่อของใช้</label>
                                    <input required type="text" value={suppliesForm.itemName} onChange={e => setSuppliesForm({...suppliesForm, itemName: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="เช่น กระดาษทิชชู่, น้ำยาทำความสะอาด..." />
                                 </div>
                                 <div>
                                    <label className="block text-xs font-bold text-slate-500 mb-1">จำนวนที่ต้องการ</label>
                                    <input required type="text" value={suppliesForm.quantity} onChange={e => setSuppliesForm({...suppliesForm, quantity: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="เช่น 2 แพ็ค, 1 ขวด" />
                                 </div>
                                 <div>
                                    <label className="block text-xs font-bold text-slate-500 mb-1">เหตุผล/หมายเหตุ (ถ้ามี)</label>
                                    <textarea rows="3" value={suppliesForm.reason} onChange={e => setSuppliesForm({...suppliesForm, reason: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="ระบุเหตุผลในการเบิก..."></textarea>
                                 </div>
                                 <button type="submit" disabled={isSubmittingSupplies} className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black shadow-xl shadow-indigo-600/30 transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50">
                                    <Send size={18} /> ส่งคำขอเบิกของ
                                 </button>
                              </form>
                           </div>
                           
                           <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-full">
                              <h3 className="text-lg font-black text-slate-800 mb-4 flex items-center gap-2"><Clock className="text-slate-500" /> ประวัติการเบิกของใช้</h3>
                              <div className="space-y-3 flex-1 overflow-y-auto custom-scrollbar pr-2">
                                 {myRequisitions.length === 0 ? (
                                    <div className="text-center text-slate-500 text-sm font-bold mt-10">ยังไม่มีประวัติการเบิกของใช้</div>
                                 ) : myRequisitions.map(req => (
                                    <div key={req.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                                       <div className="flex justify-between items-start mb-2">
                                          <div>
                                             <div className="font-bold text-slate-800">{req.itemName}</div>
                                             <div className="text-xs text-slate-500">{new Date(req.createdAt).toLocaleDateString('th-TH')} - จำนวน {req.quantity}</div>
                                          </div>
                                          <span className={`text-xs font-bold px-3 py-1 rounded-full ${
                                             req.status === 'อนุมัติแล้ว' ? 'bg-emerald-100 text-emerald-700' :
                                             req.status === 'ไม่อนุมัติ' ? 'bg-red-100 text-red-700' :
                                             'bg-amber-100 text-amber-700'
                                          }`}>{req.status}</span>
                                       </div>
                                       {req.reason && <p className="text-xs text-slate-600 mt-2 bg-slate-50 p-2 rounded-lg border border-slate-100">เหตุผล: {req.reason}</p>}
                                       {req.status === 'ไม่อนุมัติ' && req.note && (
                                          <p className="text-xs text-red-600 mt-2 bg-red-50 p-2 rounded-lg border border-red-100">หมายเหตุ: {req.note}</p>
                                       )}
                                    </div>
                                 ))}
                              </div>
                           </div>
                        </div>
                     )}

                     {requestsSubTab === 'purchase' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 p-4 md:p-6">
                           {/* Left Column: Purchase Form */}
                           <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-fit">
                              <div className="flex items-center justify-between mb-2">
                                 <h3 className="text-lg md:text-xl font-black text-slate-800 flex items-center gap-2">
                                    <ShoppingBag className="text-emerald-500" /> บันทึกซื้อของเข้าร้าน
                                 </h3>
                                 <span className="text-[11px] font-bold px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-100">
                                    คำนวณเข้าต้นทุนร้าน
                                 </span>
                              </div>
                              <p className="text-xs text-slate-500 font-medium mb-6">
                                 บันทึกของที่ซื้อเข้าร้าน หากเลือกสถานะ <b className="text-emerald-600">"จ่ายแล้ว"</b> ยอดจะถูกนำไปคำนวณในค่าใช้จ่ายร้านของฝั่งแอดมินโดยอัตโนมัติ
                              </p>

                              <form onSubmit={handleSavePurchase} className="space-y-4">
                                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                       <label className="block text-xs font-bold text-slate-600 mb-1">วันที่ซื้อ</label>
                                       <input
                                          required
                                          type="date"
                                          value={purchaseForm.date}
                                          onChange={e => setPurchaseForm({ ...purchaseForm, date: e.target.value })}
                                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-sm"
                                       />
                                    </div>
                                    <div>
                                       <label className="block text-xs font-bold text-slate-600 mb-1">หมวดหมู่ค่าใช้จ่าย</label>
                                       <select
                                          value={purchaseForm.category}
                                          onChange={e => setPurchaseForm({ ...purchaseForm, category: e.target.value })}
                                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-sm"
                                       >
                                          <option value="ค่าอุปกรณ์/เบิกจิปาถะ">ค่าอุปกรณ์/เบิกจิปาถะ</option>
                                          <option value="สั่งซื้อสินค้าจากศูนย์ใหญ่">สั่งซื้อสินค้าจากศูนย์ใหญ่</option>
                                          <option value="ค่าน้ำ">ค่าน้ำ</option>
                                          <option value="ค่าไฟ">ค่าไฟ</option>
                                          <option value="ค่าอินเทอร์เน็ต">ค่าอินเทอร์เน็ต</option>
                                          <option value="ค่าเช่าที่">ค่าเช่าที่</option>
                                          <option value="อื่นๆ">อื่นๆ</option>
                                       </select>
                                    </div>
                                 </div>

                                 <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">
                                       ชื่อรายการ/สินค้าที่ซื้อ <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                       required
                                       type="text"
                                       value={purchaseForm.itemName}
                                       onChange={e => setPurchaseForm({ ...purchaseForm, itemName: e.target.value })}
                                       className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-sm"
                                       placeholder="เช่น กระดาษทิชชู่ 5 แพ็ค, น้ำยาถูพื้น, หลอดไฟ..."
                                    />
                                 </div>

                                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                       <label className="block text-xs font-bold text-slate-600 mb-1">
                                          จำนวนเงิน (บาท) <span className="text-rose-500">*</span>
                                       </label>
                                       <div className="relative">
                                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">฿</span>
                                          <input
                                             required
                                             type="number"
                                             step="any"
                                             min="0.01"
                                             value={purchaseForm.amount}
                                             onChange={e => setPurchaseForm({ ...purchaseForm, amount: e.target.value })}
                                             className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-4 py-3 font-black focus:border-indigo-500 outline-none text-slate-800 text-base"
                                             placeholder="0.00"
                                          />
                                       </div>
                                    </div>
                                    <div>
                                       <label className="block text-xs font-bold text-slate-600 mb-1">ซื้อจากร้าน/ผู้จำหน่าย (ถ้ามี)</label>
                                       <input
                                          type="text"
                                          value={purchaseForm.vendor}
                                          onChange={e => setPurchaseForm({ ...purchaseForm, vendor: e.target.value })}
                                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700 text-sm"
                                          placeholder="เช่น แม็คโคร, 7-Eleven, โลตัส..."
                                       />
                                    </div>
                                 </div>

                                 <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1.5">
                                       สถานะการจ่ายเงิน <span className="text-rose-500">*</span>
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                       <button
                                          type="button"
                                          onClick={() => setPurchaseForm({ ...purchaseForm, status: 'จ่ายแล้ว' })}
                                          className={`py-3 px-3 rounded-2xl font-bold text-xs flex flex-col items-center justify-center gap-1 border transition-all cursor-pointer ${
                                             purchaseForm.status === 'จ่ายแล้ว'
                                                ? 'bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20'
                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                          }`}
                                       >
                                          <div className="flex items-center gap-1.5">
                                             <CheckCircle size={15} />
                                             <span className="font-black text-sm">จ่ายแล้ว</span>
                                          </div>
                                          <span className="text-[10px] opacity-90 font-medium">คำนวณเข้าต้นทุนร้านทันที</span>
                                       </button>

                                       <button
                                          type="button"
                                          onClick={() => setPurchaseForm({ ...purchaseForm, status: 'ยังไม่จ่าย' })}
                                          className={`py-3 px-3 rounded-2xl font-bold text-xs flex flex-col items-center justify-center gap-1 border transition-all cursor-pointer ${
                                             purchaseForm.status === 'ยังไม่จ่าย'
                                                ? 'bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/20'
                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                          }`}
                                       >
                                          <div className="flex items-center gap-1.5">
                                             <Clock size={15} />
                                             <span className="font-black text-sm">ยังไม่จ่าย</span>
                                          </div>
                                          <span className="text-[10px] opacity-90 font-medium">ยังไม่คำนวณจนกว่าจะจ่าย</span>
                                       </button>
                                    </div>
                                 </div>

                                 <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">หมายเหตุ/รายละเอียดเพิ่มเติม</label>
                                    <textarea
                                       rows="2"
                                       value={purchaseForm.note}
                                       onChange={e => setPurchaseForm({ ...purchaseForm, note: e.target.value })}
                                       className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-medium focus:border-indigo-500 outline-none text-slate-700 text-sm"
                                       placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)..."
                                    />
                                 </div>

                                 <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">แนบรูปถ่ายใบเสร็จ / บิล (ถ้ามี)</label>
                                    {purchaseForm.receiptPreview ? (
                                       <div className="relative rounded-2xl overflow-hidden border border-slate-200 max-h-48 bg-slate-100 flex items-center justify-center group">
                                          <img src={purchaseForm.receiptPreview} alt="Receipt preview" className="w-full h-44 object-contain" />
                                          <button
                                             type="button"
                                             onClick={() => setPurchaseForm({ ...purchaseForm, receiptFile: null, receiptPreview: null })}
                                             className="absolute top-2 right-2 bg-rose-500 hover:bg-rose-600 text-white p-1.5 rounded-full shadow-lg transition-colors cursor-pointer"
                                          >
                                             <X size={14} />
                                          </button>
                                       </div>
                                    ) : (
                                       <label className="border-2 border-dashed border-slate-200 hover:border-emerald-400 bg-slate-50/70 hover:bg-emerald-50/30 rounded-2xl p-4 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors text-slate-500 hover:text-emerald-600">
                                          <Camera size={22} className="text-slate-400 group-hover:text-emerald-500" />
                                          <span className="text-xs font-bold">แตะเพื่อถ่ายรูปหรือเลือกใบเสร็จ</span>
                                          <span className="text-[10px] text-slate-400 font-medium">PNG, JPG, JPEG</span>
                                          <input
                                             type="file"
                                             accept="image/*"
                                             capture="environment"
                                             className="hidden"
                                             onChange={e => {
                                                const file = e.target.files?.[0];
                                                if (file) {
                                                   setPurchaseForm({
                                                      ...purchaseForm,
                                                      receiptFile: file,
                                                      receiptPreview: URL.createObjectURL(file)
                                                   });
                                                }
                                             }}
                                          />
                                       </label>
                                    )}
                                 </div>

                                 <button
                                    type="submit"
                                    disabled={isSubmittingPurchase}
                                    className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-2xl font-black shadow-lg shadow-emerald-600/25 transition-transform active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50 text-sm cursor-pointer"
                                 >
                                    <Send size={16} /> {isSubmittingPurchase ? 'กำลังบันทึกข้อมูล...' : 'บันทึกรายการซื้อของ'}
                                 </button>
                              </form>
                           </div>

                           {/* Right Column: Purchases History */}
                           <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col h-full">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                                 <div>
                                    <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                                       <History className="text-slate-500" /> ประวัติการซื้อของเข้าร้าน
                                    </h3>
                                    <p className="text-[11px] text-slate-400 font-medium">กดปุ่มสถานะเพื่อสลับเป็น "จ่ายแล้ว" หรือ "ยังไม่จ่าย"</p>
                                 </div>

                                 {(() => {
                                    const paidSum = myPurchases.filter(isExpensePaid).reduce((s, p) => s + parseNumber(p.amount), 0);
                                    const unpaidSum = myPurchases.filter(p => !isExpensePaid(p)).reduce((s, p) => s + parseNumber(p.amount), 0);
                                    return (
                                       <div className="flex items-center gap-1.5 text-xs font-bold">
                                          <span className="bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-xl border border-emerald-200" title="ยอดที่นำไปคิดในค่าใช้จ่ายร้านแล้ว">
                                             จ่ายแล้ว: ฿{paidSum.toLocaleString()}
                                          </span>
                                          {unpaidSum > 0 && (
                                             <span className="bg-amber-100 text-amber-800 px-2.5 py-1 rounded-xl border border-amber-200" title="ยอดที่ยังไม่ได้นำไปคิด">
                                                ค้างจ่าย: ฿{unpaidSum.toLocaleString()}
                                             </span>
                                          )}
                                       </div>
                                    );
                                 })()}
                              </div>

                              <div className="space-y-3 flex-1 overflow-y-auto custom-scrollbar pr-2 max-h-[600px]">
                                 {myPurchases.length === 0 ? (
                                    <div className="text-center text-slate-400 text-sm font-bold mt-12 py-8 bg-white rounded-2xl border border-slate-200/60">
                                       ยังไม่มีประวัติการบันทึกซื้อของเข้าร้าน
                                    </div>
                                 ) : (
                                    myPurchases.map(item => {
                                       const isPaid = isExpensePaid(item);
                                       return (
                                          <div key={item.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-slate-300 transition-all flex flex-col gap-2">
                                             <div className="flex justify-between items-start gap-2">
                                                <div className="flex-1 min-w-0">
                                                   <div className="font-extrabold text-slate-800 text-sm truncate">
                                                      {item.title || item.itemName}
                                                   </div>
                                                   <div className="text-[11px] text-slate-500 font-medium flex flex-wrap items-center gap-1.5 mt-0.5">
                                                      <span>{new Date(item.date || item.createdAt).toLocaleDateString('th-TH')}</span>
                                                      <span>•</span>
                                                      <span className="text-slate-600 font-bold">{item.category}</span>
                                                      {item.vendor && (
                                                         <>
                                                            <span>•</span>
                                                            <span className="text-slate-400">ร้าน: {item.vendor}</span>
                                                         </>
                                                      )}
                                                   </div>
                                                   {item.employeeName && (
                                                      <p className="text-[10px] text-slate-400">ผู้บันทึก: {item.employeeName}</p>
                                                   )}
                                                   {item.note && (
                                                      <p className="text-xs text-slate-600 mt-1 bg-slate-50 p-2 rounded-xl border border-slate-100">
                                                         {item.note}
                                                      </p>
                                                   )}
                                                </div>

                                                <div className="text-right shrink-0">
                                                   <span className="text-base font-black text-slate-800 block">
                                                      ฿{parseNumber(item.amount).toLocaleString()}
                                                   </span>
                                                   {item.receiptUrl && (
                                                      <button
                                                         type="button"
                                                         onClick={() => setPreviewReceiptImage(item.receiptUrl)}
                                                         className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-lg border border-indigo-100 inline-flex items-center gap-1 mt-1 transition-colors cursor-pointer"
                                                      >
                                                         <ImageIcon size={10} /> ดูใบเสร็จ
                                                      </button>
                                                   )}
                                                </div>
                                             </div>

                                             {/* Status bar & Action */}
                                             <div className="flex items-center justify-between pt-2 border-t border-slate-100 mt-1">
                                                <button
                                                   type="button"
                                                   onClick={() => handleTogglePurchaseStatus(item)}
                                                   className={`px-3 py-1 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95 shadow-xs cursor-pointer ${
                                                      isPaid
                                                         ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 border border-emerald-300/50'
                                                         : 'bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-300/50'
                                                   }`}
                                                   title="คลิกเพื่อสลับสถานะ จ่ายแล้ว / ยังไม่จ่าย"
                                                >
                                                   {isPaid ? <CheckCircle size={13} className="text-emerald-600" /> : <Clock size={13} className="text-amber-600" />}
                                                   <span>{isPaid ? 'จ่ายแล้ว' : 'ยังไม่จ่าย'}</span>
                                                   <span className="text-[9px] font-normal opacity-70 underline ml-0.5">(แตะเพื่อเปลี่ยน)</span>
                                                </button>

                                                <button
                                                   type="button"
                                                   onClick={() => handleDeletePurchase(item.id)}
                                                   className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 p-1.5 rounded-lg transition-colors cursor-pointer"
                                                   title="ลบรายการ"
                                                >
                                                   <Trash2 size={14} />
                                                </button>
                                             </div>
                                          </div>
                                       );
                                    })
                                 )}
                              </div>
                           </div>
                        </div>
                     )}
                  </div>
               </div>
            )}
            {/* Schedule & History Group */}
            {activeTab === 'schedule_group' && (
               <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-full max-h-[80vh]">
                  <div className="flex bg-slate-50 border-b border-slate-200">
                     <button onClick={() => setScheduleSubTab('schedule')} className={`flex-1 py-4 font-bold text-sm transition-colors ${scheduleSubTab === 'schedule' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>ตารางงาน</button>
                     <button onClick={() => setScheduleSubTab('history')} className={`flex-1 py-4 font-bold text-sm transition-colors ${scheduleSubTab === 'history' ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' : 'text-slate-500 hover:bg-slate-100'}`}>ประวัติลงเวลา</button>
                  </div>
                  <div className="flex-1 overflow-y-auto custom-scrollbar p-4 md:p-6">
                     {scheduleSubTab === 'schedule' && (
                        <div className="space-y-4 flex flex-col h-full">
                           <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                              <h3 className="text-lg md:text-xl font-black text-slate-800 flex items-center gap-2"><Calendar className="text-indigo-500" /> ตารางงานของฉัน</h3>
                              <input 
                                type="month" 
                                value={scheduleMonth} 
                                onChange={e => setScheduleMonth(e.target.value)}
                                className="bg-slate-50 border border-slate-200 px-4 py-2 rounded-xl font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full sm:w-auto text-slate-600"
                              />
                           </div>
                           
                           <div className="grid grid-cols-7 gap-1 md:gap-2">
                              {['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'].map(d => (
                                 <div key={d} className="text-center font-bold text-slate-500 text-xs md:text-sm py-2">{d}</div>
                              ))}
                              
                              {(() => {
                                 const year = parseInt(scheduleMonth.split('-')[0]);
                                 const month = parseInt(scheduleMonth.split('-')[1]) - 1;
                                 const daysInMonth = new Date(year, month + 1, 0).getDate();
                                 const firstDayOfWeek = new Date(year, month, 1).getDay();
                                 
                                 const blanks = Array.from({length: firstDayOfWeek}, (_, i) => <div key={`blank-${i}`} className="p-1 md:p-2"></div>);
                                 
                                 const days = Array.from({length: daysInMonth}, (_, i) => {
                                    const day = i + 1;
                                    const dateObj = new Date(year, month, day);
                                    const dayOfWeek = dateObj.getDay();
                                    const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
                                    
                                    const isWeeklyOff = employee.weeklyDaysOff?.includes(dayOfWeek);
                                    const customLeave = myLeaves.find(l => l.startDate <= dateStr && l.endDate >= dateStr);
                                    
                                    let bgColor = 'bg-slate-50 border-slate-100';
                                    let textColor = 'text-slate-700';
                                    let label = '';
                                    
                                    if (isWeeklyOff) {
                                        bgColor = 'bg-red-50 border-red-100';
                                        textColor = 'text-red-600';
                                        label = 'หยุด';
                                    } else if (customLeave) {
                                        if (customLeave.status === 'รออนุมัติ') {
                                            bgColor = 'bg-amber-50 border-amber-200 border-dashed';
                                            textColor = 'text-amber-600';
                                            label = 'รออนุมัติ';
                                        } else if (customLeave.status === 'ไม่อนุมัติ') {
                                            bgColor = 'bg-slate-50 border-slate-200';
                                            textColor = 'text-slate-400';
                                            label = 'ทำงาน';
                                        } else {
                                            bgColor = 'bg-orange-50 border-orange-100';
                                            textColor = 'text-orange-600';
                                            label = customLeave.leaveType;
                                        }
                                    }
                                    
                                    const handleClick = async () => {
                                        if (customLeave) {
                                            if (window.confirm(`คุณต้องการยกเลิกคำขอ${customLeave.leaveType}ในวันที่ ${new Date(customLeave.startDate).toLocaleDateString('th-TH')} ใช่หรือไม่?`)) {
                                                try {
                                                    await deleteDoc(doc(db, 'employee_leaves', customLeave.id));
                                                    alert('ยกเลิกการลาเรียบร้อยแล้ว');
                                                } catch (err) {
                                                    alert('เกิดข้อผิดพลาดในการยกเลิก: ' + err.message);
                                                }
                                            }
                                            return;
                                        }

                                        let newSelection = [...(calendarSelection || [])];
                                        if (newSelection.includes(dateStr)) {
                                            newSelection = newSelection.filter(d => d !== dateStr);
                                        } else {
                                            newSelection.push(dateStr);
                                            newSelection.sort();
                                        }
                                        setCalendarSelection(newSelection);
                                    };

                                    const isSelected = calendarSelection && calendarSelection.includes(dateStr);

                                    if (isSelected) {
                                        bgColor = 'bg-indigo-500 border-indigo-600 shadow-md scale-105';
                                        textColor = 'text-white';
                                        label = 'เลือกแล้ว';
                                    }

                                    return (
                                      <div key={day} onClick={handleClick} className={`p-1 md:p-3 rounded-xl md:rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${bgColor} cursor-pointer hover:shadow-md`}>
                                         <span className={`font-bold text-sm md:text-lg ${textColor}`}>{day}</span>
                                         {label && <span className={`text-[8px] md:text-[10px] font-bold px-1 py-0.5 rounded-md ${isSelected ? 'bg-indigo-700/50 text-white' : 'bg-white/50 ' + textColor} truncate max-w-full`}>{label}</span>}
                                      </div>
                                    );
                                 });
                                 
                                 return [...blanks, ...days];
                              })()}
                           </div>
                           
                           {calendarSelection && calendarSelection.length > 0 && (
                                <div className="mt-4 flex flex-col sm:flex-row items-center justify-between bg-indigo-50 border border-indigo-100 p-4 rounded-2xl animate-in fade-in slide-in-from-bottom-2">
                                    <div className="text-indigo-800 font-bold mb-2 sm:mb-0">
                                        เลือกทั้งหมด: {calendarSelection.length} วัน
                                    </div>
                                    <div className="flex gap-2 w-full sm:w-auto">
                                        <button 
                                          onClick={() => setCalendarSelection([])}
                                          className="flex-1 sm:flex-none px-4 py-2 bg-white hover:bg-slate-50 text-slate-600 font-bold rounded-xl border border-slate-200 transition-colors"
                                        >
                                          ล้าง
                                        </button>
                                        <button 
                                          onClick={() => {
                                              setLeaveForm({ ...leaveForm, dates: [...calendarSelection] });
                                              setActiveTab('requests_group');
                                              setRequestsSubTab('leave');
                                          }}
                                          className="flex-1 sm:flex-none px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2"
                                        >
                                          ดำเนินการแจ้งลา <Send size={18} />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                     )}
                     {scheduleSubTab === 'history' && (
                        <div className="space-y-3">
                           <h3 className="text-lg md:text-xl font-black text-slate-800 flex items-center gap-2 mb-4"><History className="text-indigo-500" /> ประวัติการลงเวลา</h3>
                           {myAttendance.length === 0 ? (
                              <div className="py-8 text-center text-slate-400 font-bold">ไม่มีข้อมูลประวัติลงเวลา</div>
                           ) : myAttendance.map(att => (
                              <div key={att.id} className="bg-slate-50 border border-slate-100 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                 <div>
                                    <p className="font-bold text-slate-800">{new Date(att.date).toLocaleDateString('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                    <p className="text-xs font-bold text-slate-500 mt-1">สาขา: {att.branch || employee.branch}</p>
                                 </div>
                                 <div className="flex gap-2">
                                    <div className="bg-emerald-100 text-emerald-700 px-3 py-1.5 rounded-lg text-xs font-bold">
                                       เข้า: {att.clockIn ? new Date(att.clockIn).toLocaleTimeString('th-TH') : '-'}
                                    </div>
                                    <div className="bg-rose-100 text-rose-700 px-3 py-1.5 rounded-lg text-xs font-bold">
                                       ออก: {att.clockOut ? new Date(att.clockOut).toLocaleTimeString('th-TH') : '-'}
                                    </div>
                                 </div>
                              </div>
                           ))}
                        </div>
                     )}
                  </div>
               </div>
            )}
         </div>
      </div>

      {showPayslip && (
         <PayslipModal
           employee={payrollEmployee}
           payrollMonth={payrollMonth}
           onClose={() => setShowPayslip(false)}
         />
      )}

      {/* Settings / Change PIN View */}
      {activeTab === 'settings' && (
         <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
               <div className="bg-gradient-to-br from-indigo-500 to-indigo-600 px-6 py-5 text-white relative">
                  <button onClick={() => setActiveTab('dashboard')} className="absolute top-3 right-3 p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-colors">
                     <X size={20} />
                  </button>
                  <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center mb-2">
                     <Lock size={28} />
                  </div>
                  <h2 className="text-lg font-black">เปลี่ยนรหัส PIN</h2>
                  <p className="text-xs text-white/80 mt-1">PIN 4 หลักสำหรับเข้าแดชบอร์ดของคุณ</p>
               </div>

               <form onSubmit={handleChangePin} className="px-6 py-6 space-y-4">
                  <div>
                     <label className="block text-xs font-bold text-slate-500 mb-1">PIN เดิม</label>
                     <input
                       type="password"
                       inputMode="numeric"
                       pattern="[0-9]*"
                       maxLength={4}
                       value={pinForm.oldPin}
                       onChange={(e) => setPinForm({ ...pinForm, oldPin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                       className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-mono text-lg tracking-[0.3em] focus:border-indigo-500 outline-none"
                       placeholder="••••"
                       autoFocus
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 mb-1">PIN ใหม่ (4 หลัก)</label>
                     <input
                       type="password"
                       inputMode="numeric"
                       pattern="[0-9]*"
                       maxLength={4}
                       value={pinForm.newPin}
                       onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                       className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-mono text-lg tracking-[0.3em] focus:border-indigo-500 outline-none"
                       placeholder="••••"
                     />
                  </div>
                  <div>
                     <label className="block text-xs font-bold text-slate-500 mb-1">ยืนยัน PIN ใหม่</label>
                     <input
                       type="password"
                       inputMode="numeric"
                       pattern="[0-9]*"
                       maxLength={4}
                       value={pinForm.confirmPin}
                       onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                       className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-mono text-lg tracking-[0.3em] focus:border-indigo-500 outline-none"
                       placeholder="••••"
                     />
                  </div>

                  {pinFormMessage.text && (
                     <p className={`text-center text-sm font-bold ${pinFormMessage.type === 'success' ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {pinFormMessage.text}
                     </p>
                  )}

                  <div className="flex gap-3 pt-2">
                     <button type="button" onClick={() => { setActiveTab('dashboard'); setPinForm({ oldPin: '', newPin: '', confirmPin: '' }); setPinFormMessage({ type: '', text: '' }); }} className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-colors">
                        ยกเลิก
                     </button>
                     <button type="submit" disabled={isSubmittingPin} className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold transition-colors disabled:opacity-50">
                        บันทึก PIN ใหม่
                     </button>
                  </div>

                  <p className="text-[11px] text-center text-slate-400 font-bold pt-1">
                     หากยังไม่เคยตั้ง PIN รหัสเริ่มต้นคือ <span className="font-mono">1234</span>
                  </p>
               </form>
            </div>
         </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-40 flex justify-around items-end h-[68px] pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.05)] px-2">
         {[
            { id: 'dashboard', icon: Clock, label: 'ลงเวลา' },
            { id: 'requests_group', icon: Send, label: 'คำร้อง' },
            ...((isActiveShift || isAdmin) ? [
               { id: 'service', icon: Wallet, label: 'ดูรายได้' },
               { id: 'schedule_group', icon: Calendar, label: 'ตาราง' },
               { id: 'settings', icon: Lock, label: 'ตั้งค่า' }
            ] : [])
         ].map(tab => (
            <button 
               key={tab.id}
               onClick={() => setActiveTab(tab.id)} 
               className={`flex flex-col items-center justify-center w-full h-full pb-1.5 space-y-1 ${activeTab === tab.id ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
            >
               <tab.icon size={22} className={activeTab === tab.id ? 'stroke-[2.5px]' : ''} />
               <span className="text-[10px] font-bold">{tab.label}</span>
            </button>
         ))}
      </div>
      {benefitForm.show && (
        <div className="fixed inset-0 bg-black/60 z-[240] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 flex flex-col gap-4 animate-in zoom-in-95 duration-200">
             <h3 className="text-xl font-black text-slate-800 flex items-center gap-2">
               {benefitForm.type === 'product_limit' ? '🛍️ ขอเบิกวงเงินผลิตภัณฑ์' : '👕 ขอเบิกค่าชุดยูนิฟอร์ม'}
             </h3>
             <form onSubmit={handleSaveBenefitRequest} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">จำนวนเงินที่ต้องการเบิก (บาท)</label>
                  <input type="number" required max={
                      benefitForm.type === 'product_limit' 
                        ? Math.max(0, (employee.vipProductLimit !== undefined ? Number(employee.vipProductLimit) : 2000) - (Number(employee.usedVipProductLimit) || 0))
                        : Math.max(0, (employee.vipUniformAllowance !== undefined ? Number(employee.vipUniformAllowance) : 1500) - (Number(employee.usedVipUniformAllowance) || 0))
                    }
                    value={benefitForm.amount} onChange={e => setBenefitForm({...benefitForm, amount: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-bold focus:border-indigo-500 outline-none text-slate-700" placeholder="ระบุจำนวนเงิน (ไม่เกินยอดคงเหลือ)" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">รายละเอียด / รายการ</label>
                  <textarea required value={benefitForm.note} onChange={e => setBenefitForm({...benefitForm, note: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-medium focus:border-indigo-500 outline-none text-slate-700 text-sm h-24" placeholder="ระบุรายการสินค้าที่ขอใช้สิทธิ์..."></textarea>
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setBenefitForm({ show: false, type: '', amount: '', note: '' })} className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors">ยกเลิก</button>
                  <button type="submit" disabled={isSubmittingBenefit} className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-bold shadow-lg shadow-indigo-600/30 hover:bg-indigo-700 transition-colors disabled:opacity-50">ส่งคำขอ</button>
                </div>
             </form>
          </div>
        </div>
      )}
      
      {showContract && (
        <EmploymentContractModal employee={employee} onClose={() => setShowContract(false)} />
      )}

      {showClockOutSummary && (
        <ClockOutSummaryModal
          isOpen={showClockOutSummary}
          courseTierInfo={commissionDetails?.courseTierInfo}
          onClose={() => setShowClockOutSummary(false)}
          onConfirmClockOut={async () => {
            setShowClockOutSummary(false);
            if (onClockOut) await onClockOut(todayAtt);
          }}
          employee={employee}
          attendanceRecord={todayAtt}
          orders={orders}
          serviceLogs={serviceLogs}
          histories={histories}
          bookings={bookings}
          dailySales={dailySales}
          onGoToPOS={() => {
            setShowClockOutSummary(false);
            onClose();
            if (onGoToPOS) onGoToPOS();
          }}
        />
      )}

      {/* 🧾 POS Receipt Viewer Modal */}
      {selectedPosReceipt && (
        <div className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-100 flex flex-col">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 rounded-t-3xl">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                  <Receipt size={20} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-base">ใบเสร็จรับเงิน / รายการ POS</h3>
                  <p className="text-[11px] font-bold text-slate-400">บิล #{selectedPosReceipt.orderNo}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPosReceipt(null)}
                className="w-8 h-8 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body / Receipt Ticket */}
            <div className="p-6 space-y-4">
              {/* Status Banner */}
              {selectedPosReceipt.status === 'ยกเลิก' ? (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center gap-2.5 text-rose-700 text-xs font-bold">
                  <AlertCircle size={18} className="text-rose-500 shrink-0" />
                  <div>
                    <div>บิลนี้ถูกยกเลิกแล้ว (Cancelled)</div>
                    <div className="text-[10px] font-medium text-rose-600">รายการขายและค่ามือทั้งหมดในบิลนี้ถือเป็นโมฆะ ไม่นำมาคิดรายได้</div>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-emerald-800 text-xs font-bold">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle size={16} className="text-emerald-600" /> ชำระเงินเรียบร้อยแล้ว
                  </span>
                  <span className="bg-emerald-100/80 text-emerald-700 px-2 py-0.5 rounded-md text-[10px]">
                    {selectedPosReceipt.orderChannel || 'หน้าร้าน POS'}
                  </span>
                </div>
              )}

              {/* Clinic & Order Info Box */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2 text-xs">
                <div className="flex justify-between items-center text-slate-500">
                  <span>สาขา:</span>
                  <span className="font-bold text-slate-700">{selectedPosReceipt.branch || 'เฉวง'}</span>
                </div>
                <div className="flex justify-between items-center text-slate-500">
                  <span>วันที่-เวลา:</span>
                  <span className="font-bold text-slate-700">
                    {selectedPosReceipt.createdAt ? new Date(selectedPosReceipt.createdAt).toLocaleString('th-TH') : (selectedPosReceipt.date || '-')}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-500">
                  <span>ลูกค้า:</span>
                  <span className="font-bold text-slate-800">
                    {selectedPosReceipt.customerName || selectedPosReceipt.customer || 'ลูกค้าทั่วไป / Walk-in'}
                    {selectedPosReceipt.customerPhone ? ` (${selectedPosReceipt.customerPhone})` : ''}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-500">
                  <span>ผู้ให้บริการ / บันทึกบิล:</span>
                  <span className="font-bold text-indigo-600">
                    {selectedPosReceipt.paymentStaff || selectedPosReceipt.staffName || employee.name}
                  </span>
                </div>
              </div>

              {/* Items List */}
              <div>
                <div className="text-xs font-bold text-slate-400 mb-2 uppercase tracking-wider">รายการสินค้า / บริการ</div>
                <div className="border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100 bg-white">
                  {selectedPosReceipt.cartItems && selectedPosReceipt.cartItems.length > 0 ? (
                    selectedPosReceipt.cartItems.map((item, idx) => (
                      <div key={idx} className="p-3 flex justify-between items-start text-xs hover:bg-slate-50/50">
                        <div className="flex-1 pr-2">
                          <div className="font-bold text-slate-800">{item.name || item.courseName || 'รายการ'}</div>
                          <div className="text-[11px] text-slate-400">
                            จำนวน: {item.qty || 1} {item.price ? `x ฿${Number(item.price).toLocaleString()}` : ''}
                          </div>
                        </div>
                        <div className="font-black text-slate-800 text-right shrink-0">
                          ฿{((Number(item.price) || 0) * (Number(item.qty) || 1)).toLocaleString()}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-3 flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-800">{selectedPosReceipt.courseName || 'บริการจี้ไฝ / ค่ามือ'}</span>
                      <span className="font-black text-slate-800">฿{Number(selectedPosReceipt.price || 0).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Payment & Total Summary */}
              <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-2">
                <div className="flex justify-between items-center text-slate-400 text-xs">
                  <span>ช่องทางชำระเงิน</span>
                  <span className="font-bold text-slate-200">{selectedPosReceipt.paymentMethod || 'โอนเงิน / เงินสด'}</span>
                </div>
                {Number(selectedPosReceipt.transferTip) > 0 && (
                  <div className="flex justify-between items-center text-amber-400 text-xs">
                    <span>ทิปโอนจากลูกค้า</span>
                    <span className="font-bold">+฿{Number(selectedPosReceipt.transferTip).toLocaleString()}</span>
                  </div>
                )}
                <div className="border-t border-slate-800 pt-2 flex justify-between items-center">
                  <span className="text-sm font-bold text-slate-300">ยอดรวมทั้งสิ้น</span>
                  <span className={`text-xl font-black ${selectedPosReceipt.status === 'ยกเลิก' ? 'line-through text-rose-400' : 'text-emerald-400'}`}>
                    ฿{Number(selectedPosReceipt.price || 0).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Shared Hand Fee info if multiple staff */}
              {selectedPosReceipt.paymentStaff && selectedPosReceipt.paymentStaff.includes('/') && (
                <div className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-100 text-xs space-y-1">
                  <div className="font-bold text-indigo-800 flex items-center gap-1.5">
                    <Users size={14} className="text-indigo-600" /> รายการนี้ทำร่วมกันหลายคน ({selectedPosReceipt.paymentStaff})
                  </div>
                  <p className="text-[11px] text-indigo-700 leading-relaxed">
                    ระบบแบ่งยอดคิดค่ามือตามจำนวนพนักงานที่ร่วมให้บริการ ({selectedPosReceipt.paymentStaff.split('/').length} คน) เพื่อคำนวณค่ามือเฉลี่ยให้อย่างถูกต้อง
                  </p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex gap-2 rounded-b-3xl">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-3 bg-white hover:bg-slate-100 text-slate-700 rounded-xl font-bold border border-slate-200 text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
              >
                <Printer size={15} /> พิมพ์ใบเสร็จ
              </button>
              <button
                type="button"
                onClick={() => setSelectedPosReceipt(null)}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-md shadow-indigo-600/20"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Receipt Image Modal */}
      {previewReceiptImage && (
        <div className="fixed inset-0 z-[250] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPreviewReceiptImage(null)}>
          <div className="relative max-w-2xl max-h-[90vh] bg-white rounded-3xl overflow-hidden shadow-2xl p-2" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setPreviewReceiptImage(null)}
              className="absolute top-4 right-4 z-10 w-9 h-9 bg-slate-900/70 hover:bg-slate-900 text-white rounded-full flex items-center justify-center transition-colors cursor-pointer"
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