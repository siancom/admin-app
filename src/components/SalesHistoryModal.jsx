import React, { useState, useEffect } from 'react';
import { X, Search, FileText, AlertCircle, Trash2, Clock, CheckCircle, DollarSign, Banknote, Smartphone, CreditCard, Package, Truck, Wallet, Camera, RotateCcw } from 'lucide-react';
import { query, where, orderBy, getDocs, doc, writeBatch, getDoc, limit } from 'firebase/firestore';
import { db, getCol } from '../config/firebase';
import { getBranchStock, getLocalYYYYMMDD, normalizeBranchName, parseNumber } from '../utils/parse';
import { findAutoMatchedProduct } from '../utils/courseUtils';
import BarcodeScannerModal from './BarcodeScannerModal';
import { sendOrderLineNotification } from '../utils/lineUtils';
import ClearMonthlyPosSalesModal from './ClearMonthlyPosSalesModal';
import CancelRefundModal from './CancelRefundModal';

export default function SalesHistoryModal({ 
  isOpen, onClose, showToast, globalBranch, products = [], activeStaff = null, employees = [],
  appSettings, currentMonthSales, todaySales, todaySalesBreakdown, setShowEodModal, setShowEodPreviewA4,
  posFilterDate, setPosFilterDate, globalRole, onPrintReceipt, eodData, setEodData,
  onUpdateFloatCash, dailySales = [], liveOrders = null
}) {
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [cancelRefundTarget, setCancelRefundTarget] = useState(null);
  const [channelFilter, setChannelFilter] = useState('all'); // 'all' | 'pos' | 'liff' | 'shopee' | 'refunded'
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('sales');
  const [showScanner, setShowScanner] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);

  const isShopeeOrderObj = (o) => {
    if (!o) return false;
    const pay = String(o.paymentMethod || '').toLowerCase();
    return (
      o.source === 'SHOPEE' ||
      o.orderChannel === 'shopee' ||
      String(o.orderChannel || '').toLowerCase().includes('shopee') ||
      Boolean(o.shopeeNetReceived !== undefined && o.shopeeNetReceived !== '') ||
      pay.includes('shopee') ||
      pay.includes('ช้อปปี้') ||
      pay.includes('ช็อปปี้')
    );
  };

  const filterPosAndLiffOrders = (data) => {
    let filtered = data.filter(o =>
      o.source === 'POS' ||
      o.source === 'LIFF' ||
      isShopeeOrderObj(o) ||
      o.channel === 'liff' ||
      o.orderChannel === 'liff' ||
      Boolean(o.orderNo && String(o.orderNo).startsWith('LIFF')) ||
      Boolean(o.paymentMethod && String(o.paymentMethod).includes('omise')) ||
      Boolean(o.lineUid)
    );

    if (globalBranch && normalizeBranchName(globalBranch) !== 'สำนักงานใหญ่') {
      filtered = filtered.filter(o => !o.branch || normalizeBranchName(o.branch) === normalizeBranchName(globalBranch));
    }
    filtered.sort((a, b) => new Date(b.createdAt || b.orderDateIso || 0).getTime() - new Date(a.createdAt || a.orderDateIso || 0).getTime());
    return filtered;
  };

  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(liveOrders) && liveOrders.length > 0) {
      setOrders(filterPosAndLiffOrders(liveOrders));
      return;
    }
    let isMounted = true;
    const loadOrders = async () => {
      setIsLoading(true);
      try {
        const q = query(
          getCol('orders'),
          orderBy('createdAt', 'desc'),
          limit(1000)
        );
        
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        const filtered = filterPosAndLiffOrders(data);
          
        if (isMounted) setOrders(filtered);
      } catch (err) {
        console.error(err);
        if (isMounted) showToast('ไม่สามารถโหลดประวัติการขายได้', 'error');
      }
      if (isMounted) setIsLoading(false);
    };

    loadOrders();
    
    return () => { isMounted = false; };
  }, [isOpen, globalBranch, showToast, liveOrders]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const fetchOrders = async () => {
      if (!isOpen) return;
      setIsLoading(true);
      try {
        const q = query(
          getCol('orders'),
          orderBy('createdAt', 'desc'),
          limit(300)
        );
        
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setOrders(filterPosAndLiffOrders(data));
      } catch (err) {
        console.error(err);
        showToast('ไม่สามารถโหลดประวัติการขายได้', 'error');
      }
      setIsLoading(false);
  };

  const handleCancelBill = (order) => {
    setCancelRefundTarget(order);
  };

  if (!isOpen) return null;
  
  const displayedOrders = orders.filter(o => {
    // 1. Filter by view mode
    const isOldPO = (o.courseName || '').includes('[ซื้อเข้า') || (o.courseName || '').includes('[เบิกจาก');
    const isPO = o.transactionType === 'owner_purchase' || o.transactionType === 'branch_requisition' || isOldPO;
    
    if (viewMode === 'sales' && isPO) return false;
    if (viewMode === 'po' && !isPO) return false;

    const isShopee = isShopeeOrderObj(o);
    const isLiff = !isShopee && (o.source === 'LIFF' || o.channel === 'liff' || o.orderChannel === 'liff' || Boolean(o.orderNo && String(o.orderNo).startsWith('LIFF')) || Boolean(o.lineUid && o.source !== 'POS'));
    const isCancelledOrRefunded = o.isCancelled === true || o.isRefunded === true || o.status === 'ยกเลิก' || o.status === 'คืนเงินแล้ว' || o['สถานะ'] === 'ยกเลิก' || o['สถานะ'] === 'คืนเงินแล้ว';

    if (channelFilter === 'pos' && (isLiff || isShopee)) return false;
    if (channelFilter === 'liff' && !isLiff) return false;
    if (channelFilter === 'shopee' && !isShopee) return false;
    if (channelFilter === 'refunded' && !isCancelledOrRefunded) return false;

    // กรองตามวันที่ที่เลือกเมื่อไม่ได้พิมพ์คำค้นหา (ทั้งพนักงานและเจ้าของเลือกดูย้อนหลังได้)
    if (!searchTerm && channelFilter !== 'refunded' && posFilterDate) {
      const orderDateIso = o.orderDateIso || getLocalYYYYMMDD(o.createdAt);
      if (orderDateIso && orderDateIso !== posFilterDate) return false;
    }

    // 2. Filter by search term
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      (o.orderNo && String(o.orderNo).toLowerCase().includes(term)) ||
      (o.customerName && String(o.customerName).toLowerCase().includes(term)) ||
      (o.customerPhone && String(o.customerPhone).includes(term))
    );
  });

  // Calculate PO Totals
  const posFilterDateObj = new Date();
  if (posFilterDate) {
    const [y, m, d] = posFilterDate.split('-');
    posFilterDateObj.setFullYear(y, m - 1, d);
  }
  const today = posFilterDateObj.toLocaleDateString('th-TH');
  let todayTotalPO = 0;
  let todayTotalReq = 0;
  
  orders.forEach(o => {
    const oDate = new Date(o.createdAt).toLocaleDateString('th-TH');
    if (oDate === today) {
       const isOldPO = (o.courseName || '').includes('[ซื้อเข้า') || (o.courseName || '').includes('[เบิกจาก');
       const isReq = o.transactionType === 'branch_requisition' || (o.courseName || '').includes('[เบิกจาก');
       const isPO = o.transactionType === 'owner_purchase' || (o.courseName || '').includes('[ซื้อเข้า');
       
       if (isReq) todayTotalReq += Number(o.price || 0);
       else if (isPO) todayTotalPO += Number(o.price || 0);
    }
  });

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-4xl max-h-[92vh] shadow-2xl overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-3.5 sm:p-4 px-4 sm:px-6 border-b border-slate-200 flex justify-between items-center bg-slate-50/95 backdrop-blur-sm shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 text-white flex items-center justify-center shadow-xs">
              <FileText size={18} strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-800 leading-tight">
                รายงานและประวัติการขาย {globalBranch ? `(สาขา${globalBranch})` : ''}
              </h3>
              <p className="text-[10px] sm:text-xs text-slate-500 font-medium">สรุปยอดประจำวัน, EOD และประวัติบิล</p>
            </div>
          </div>

          <button 
            type="button"
            onClick={onClose} 
            className="flex items-center gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 bg-rose-500 hover:bg-rose-600 text-white font-black text-xs sm:text-sm rounded-xl transition-all active:scale-95 shadow-md shadow-rose-200 cursor-pointer"
            title="ปิดหน้าต่าง (Close)"
          >
            <X size={16} strokeWidth={2.5} />
            <span>ปิดหน้าต่าง</span>
          </button>
        </div>
        <div className="p-4 bg-white border-b border-slate-100 shadow-sm z-0 shrink-0 overflow-y-auto max-h-[40vh]">
          {/* Date Filter (เปิดให้ทั้งพนักงานและเจ้าของดูบิลย้อนหลังเพื่อตรวจสอบ/คืนเงินได้) */}
          <div className="mb-4 bg-orange-50 border border-orange-100 p-3 rounded-xl flex flex-wrap items-center justify-between gap-3 shadow-sm">
             <div className="flex flex-col">
               <span className="text-sm font-bold text-orange-800">เลือกวันที่ดูบิล / ประวัติการขาย</span>
               <span className="text-[10px] text-orange-600 font-medium">เลือกดูบิลย้อนหลังเพื่อพิมพ์ใบเสร็จ หรือทำรายการยกเลิกบิล/คืนเงินให้ลูกค้าได้ทันที</span>
             </div>
             <div className="flex items-center gap-2">
               {posFilterDate && (
                 <button
                   type="button"
                   onClick={() => setPosFilterDate('')}
                   className="px-2.5 py-1.5 bg-white border border-orange-200 rounded-lg text-xs font-bold text-orange-700 hover:bg-orange-100 cursor-pointer"
                 >
                   ดูทุกวันล่าสุด
                 </button>
               )}
               <input 
                 type="date"
                 value={posFilterDate || ''}
                 onChange={(e) => setPosFilterDate(e.target.value)}
                 className="p-2 border border-orange-200 rounded-lg text-sm font-bold text-orange-800 focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white"
               />
             </div>
          </div>
          
          {/* Tabs */}
          <div className="flex gap-2 mb-4 bg-slate-100 p-1.5 rounded-xl">
            <button 
              onClick={() => setViewMode('sales')} 
              className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${viewMode === 'sales' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              ประวัติยอดขาย
            </button>
            <button 
              onClick={() => setViewMode('po')} 
              className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${viewMode === 'po' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
              ประวัติสั่งซื้อ/เบิกสินค้า
            </button>
          </div>

          {viewMode === 'sales' ? (
            <>
              {/* Monthly Target Progress */}
              {(() => {
                 const branchName = globalBranch || 'สำนักงานใหญ่';
                 const cleanBranch = String(branchName).replace('สาขา', '').trim();
                 const altBranch = String(branchName).startsWith('สาขา') ? cleanBranch : `สาขา${cleanBranch}`;
                 const target = Number(appSettings?.branchTargets?.[branchName] || appSettings?.branchTargets?.[altBranch] || appSettings?.branchTargets?.[cleanBranch] || 0);
                 if (target <= 0) return null;
                 const progress = Math.min(100, (currentMonthSales / target) * 100);
                 const now = new Date();
                 const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                 const remainingDays = Math.max(1, daysInMonth - now.getDate() + 1);
                 const remainingAmount = Math.max(0, target - currentMonthSales);
                 const dailyNeeded = remainingAmount > 0 ? Math.ceil(remainingAmount / remainingDays) : 0;
                 const baseDailyTarget = Math.ceil(target / daysInMonth);
                 return (
                   <div className="mb-3 bg-gradient-to-r from-indigo-50 to-blue-50 p-3 rounded-xl border border-indigo-100 shadow-sm">
                      <div className="flex justify-between items-center mb-1.5">
                         <div className="text-xs font-bold text-indigo-800">เป้ายอดขายเดือนนี้ ({globalBranch || 'สำนักงานใหญ่'})</div>
                         <div className="text-xs font-bold text-indigo-600">
                            ฿{currentMonthSales.toLocaleString()} / ฿{target.toLocaleString()}
                         </div>
                      </div>
                      <div className="w-full bg-indigo-200/50 rounded-full h-1.5 mb-1.5 overflow-hidden">
                         <div 
                            className="bg-indigo-600 h-1.5 rounded-full transition-all duration-1000 ease-out" 
                            style={{ width: `${progress}%` }}
                         ></div>
                      </div>
                      <div className="flex flex-wrap justify-between items-center gap-1 text-[10px] text-indigo-600 font-bold">
                         <span>
                            {remainingAmount > 0
                              ? `ต้องทำเฉลี่ยอีกวันละ ฿${dailyNeeded.toLocaleString()} (ขาดอีก ฿${remainingAmount.toLocaleString()} · เหลือ ${remainingDays} วัน)`
                              : `🎉 ทะลุเป้าหมายเดือนนี้แล้ว! (เป้าเฉลี่ย ฿${baseDailyTarget.toLocaleString()}/วัน)`}
                         </span>
                         <span className="text-indigo-500 font-medium">คิดเป็น {progress.toFixed(1)}%</span>
                      </div>
                   </div>
                 );
              })()}

              {/* Unified Beautiful Sales Dashboard Banner */}
              {(() => {
                const expectedCash = (todaySalesBreakdown?.cash || 0) + (Number(String(eodData?.floatCash).replace(/,/g, '')) || 0);
                const shopeeSales = todaySalesBreakdown?.online || 0;
                const pureCodSales = Math.max(0, (todaySalesBreakdown?.cod || 0) - shopeeSales);
                const regularCodSales = todaySalesBreakdown?.regularCod ?? pureCodSales;
                const coursePendingSales = todaySalesBreakdown?.splitPending || 0;
                const nonCashSales = (todaySalesBreakdown?.transfer || 0) + shopeeSales;
                // 🌟 ยอดขายจริงวันนี้ รวมค้างค่าสินค้า/ครีม (regularCodSales) | ไม่รวมค้างคอร์สรักษาแบ่งจ่ายและเบิกเครดิต
                const actualSales = (todaySalesBreakdown?.cash || 0) + (todaySalesBreakdown?.transfer || 0) + shopeeSales + regularCodSales;
                
                const floatCashNum = Number(String(eodData?.floatCash).replace(/,/g, '')) || 0;
                const expectedDeposit = (todaySalesBreakdown?.cash || 0) + nonCashSales;
                const expectedNextDayFloat = floatCashNum;
                const expectedRemit = todaySalesBreakdown?.cash || 0;
                
                return (
                  <div className="bg-gradient-to-br from-indigo-50 to-white p-4 sm:p-5 rounded-2xl border border-indigo-100 shadow-sm mb-4 relative overflow-hidden">
                    {/* Decorative background element */}
                    <div className="absolute -right-10 -top-10 w-40 h-40 bg-indigo-200/30 rounded-full blur-3xl pointer-events-none"></div>
                    
                    <div className="flex flex-col xl:flex-row gap-5 xl:items-center justify-between relative z-10">
                      {/* Left: Total Sales */}
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-200/50 shrink-0">
                          <DollarSign size={32} strokeWidth={2.5} />
                        </div>
                        <div>
                          <div className="text-indigo-600/80 text-xs font-bold tracking-wide mb-1 flex items-center gap-2 flex-wrap">
                            <span>ยอดขายจริงวันนี้ ({globalBranch || 'ทุกสาขา'})</span>
                            {shopeeSales > 0 && (
                              <span className="text-[10px] text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-full font-bold">
                                รวม Shopee ฿{shopeeSales.toLocaleString()}
                              </span>
                            )}
                            {regularCodSales > 0 && (
                              <span className="text-[10px] text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-full font-bold">
                                รวมค้างค่าครีม/COD ฿{regularCodSales.toLocaleString()}
                              </span>
                            )}
                            {coursePendingSales > 0 && (
                              <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-bold">
                                ค้างคอร์สแบ่งจ่าย ฿{coursePendingSales.toLocaleString()} (ไม่รวมยอดขาย)
                              </span>
                            )}
                            {todaySalesBreakdown?.credit > 0 && (
                              <span className="text-[10px] text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full font-bold">
                                เบิกเครดิต ฿{todaySalesBreakdown.credit.toLocaleString()} (ตัดสต็อก ไม่รวมยอดขาย)
                              </span>
                            )}
                          </div>
                          <div className="text-2xl sm:text-3xl font-black text-indigo-900 tracking-tight">฿{actualSales.toLocaleString()}</div>
                        </div>
                      </div>

                      {/* Right: Breakdowns */}
                      <div className={`grid ${pureCodSales > 0 && shopeeSales > 0 ? 'grid-cols-5' : 'grid-cols-4'} gap-1.5 sm:gap-2 w-full xl:max-w-[560px]`}>
                        {/* 1. ยอดรวมฝาก */}
                        <div className="bg-white/80 backdrop-blur-sm rounded-xl p-2 border border-indigo-100 flex flex-col items-center justify-center text-center shadow-sm">
                          <div className="text-[9px] sm:text-[10px] font-bold text-indigo-500 mb-0.5">ยอดรวมฝาก</div>
                          <div className="text-xs sm:text-sm font-black text-indigo-700">฿{expectedDeposit.toLocaleString()}</div>
                        </div>
                        {/* 2. จริงสด */}
                        <div className="bg-rose-50/80 backdrop-blur-sm rounded-xl p-2 border border-rose-100 flex flex-col items-center justify-center text-center shadow-sm">
                          <div className="text-[9px] sm:text-[10px] font-bold text-rose-500 mb-0.5">นำฝากจริง(สด)</div>
                          <div className="text-xs sm:text-sm font-black text-rose-700">฿{expectedRemit.toLocaleString()}</div>
                        </div>
                        {/* 3. Shopee สุทธิ (แสดงเมื่อมียอด Shopee หรือแทนช่องค้างเมื่อไม่มี COD) */}
                        {(shopeeSales > 0 || pureCodSales === 0) && (
                          <div className="bg-orange-50/90 backdrop-blur-sm rounded-xl p-2 border border-orange-200 flex flex-col items-center justify-center text-center shadow-sm">
                            <div className="text-[9px] sm:text-[10px] font-bold text-orange-600 mb-0.5 leading-tight">Shopee (สุทธิ)</div>
                            <div className="text-xs sm:text-sm font-black text-orange-700">฿{shopeeSales.toLocaleString()}</div>
                          </div>
                        )}
                        {/* 3b. ปลายทาง/ค้าง (แสดงเมื่อมี COD จริง) */}
                        {pureCodSales > 0 && (
                          <div className="bg-amber-50/80 backdrop-blur-sm rounded-xl p-2 border border-amber-200 flex flex-col items-center justify-center text-center shadow-sm">
                            <div className="text-[9px] sm:text-[10px] font-bold text-amber-600 mb-0.5 leading-tight">ปลายทาง/ค้าง</div>
                            <div className="text-xs sm:text-sm font-black text-amber-700">฿{pureCodSales.toLocaleString()}</div>
                          </div>
                        )}
                        {/* 4. โอนเงิน */}
                        <div className="bg-blue-50/80 backdrop-blur-sm rounded-xl p-2 border border-blue-100 flex flex-col items-center justify-center text-center shadow-sm">
                          <div className="text-[9px] sm:text-[10px] font-bold text-blue-500 mb-0.5">โอนเงิน</div>
                          <div className="text-xs sm:text-sm font-black text-blue-700">฿{(todaySalesBreakdown?.transfer || 0).toLocaleString()}</div>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Actions */}
                    <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-indigo-100/60 relative z-10">
                      <button 
                        type="button"
                        onClick={async () => { 
                            const dateLabel = posFilterDate 
                              ? new Date(posFilterDate).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
                              : 'วันนี้';
                            const currentFloat = String(eodData?.floatCash || '0').replace(/,/g, '');
                            const val = window.prompt(`แก้ไขเงินทอนตั้งต้นในลิ้นชัก (ประจำวันที่ ${dateLabel}):`, currentFloat);
                            if (val !== null) {
                              const cleanVal = val.replace(/,/g, '').trim();
                              if (cleanVal === '' || isNaN(cleanVal) || Number(cleanVal) < 0) {
                                showToast('กรุณาระบุจำนวนเงินทอนเป็นตัวเลขที่ถูกต้อง', 'error');
                                return;
                              }
                              if (onUpdateFloatCash) {
                                await onUpdateFloatCash(cleanVal, posFilterDate);
                              } else {
                                setEodData(prev => ({ ...prev, floatCash: cleanVal }));
                                showToast('ตั้งค่าเงินทอนสำเร็จ', 'success');
                              }
                            }
                        }} 
                        className="flex-1 sm:flex-none px-3 py-2 bg-white text-amber-600 border border-amber-200 hover:bg-amber-50 rounded-xl text-[10px] sm:text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer hover:border-amber-400"
                        title="คลิกเพื่อแก้ไขเงินทอนตั้งต้น (บันทึกลงระบบทันที)"
                      >
                        <Wallet size={14} /> เงินทอน: ฿{Number(String(eodData?.floatCash || 0).replace(/,/g, '')).toLocaleString()}
                      </button>
                      <button 
                        onClick={() => { onClose(); setShowEodPreviewA4(true); }} 
                        className="flex-1 sm:flex-none px-3 py-2 bg-white text-indigo-600 border border-indigo-200 hover:bg-indigo-50 rounded-xl text-[10px] sm:text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5"
                      >
                        <FileText size={14} /> พรีวิวใบสรุปยอด
                      </button>
                      <button 
                        type="button"
                        onClick={() => setShowClearModal(true)} 
                        className="flex-1 sm:flex-none px-3 py-2 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-xl text-[10px] sm:text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                        title="ล้างข้อมูลการขาย POS เดือนนี้เพื่อเตรียมใช้งานจริง (ไม่รวมการส่งยอด)"
                      >
                        <Trash2 size={14} className="text-rose-600" /> ล้างยอดขาย POS เดือนนี้
                      </button>
                      <button 
                        onClick={() => { onClose(); setShowEodModal(true); }} 
                        className="w-full sm:w-auto px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all shadow-md shadow-indigo-200/50 active:scale-95 flex items-center justify-center gap-2 sm:ml-auto mt-2 sm:mt-0"
                      >
                        <CheckCircle size={14} /> ส่งยอดประจำวัน (EOD)
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center shadow-inner">
                  <FileText size={20} />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-800">ประวัติการขาย (POS)</h2>
                  <p className="text-xs text-slate-500 font-medium">ดูประวัติบิลและยกเลิกรายการ ({globalBranch || 'สาขาทั้งหมด'})</p>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* PO/Req Dashboard */}
              <div className="grid grid-cols-2 gap-4 mb-3">
                <div className="bg-teal-50 p-4 rounded-xl border border-teal-100 shadow-sm flex flex-col justify-between">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-600 flex items-center justify-center shrink-0">
                      <Package size={16} />
                    </div>
                    <div className="text-teal-700 font-bold">ยอดสั่งซื้อเข้า (เฉวง) วันนี้</div>
                  </div>
                  <div className="text-2xl font-black text-teal-800">฿{todayTotalPO.toLocaleString()}</div>
                </div>
                <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 shadow-sm flex flex-col justify-between">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                      <Truck size={16} />
                    </div>
                    <div className="text-amber-700 font-bold">ยอดเบิกสินค้าวันนี้ ({globalBranch || 'ทุกสาขา'})</div>
                  </div>
                  <div className="text-2xl font-black text-amber-800">฿{todayTotalReq.toLocaleString()}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-teal-100 text-teal-600 rounded-xl flex items-center justify-center shadow-inner">
                  <FileText size={20} />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-800">ประวัติสั่งซื้อ/เบิกสินค้า</h2>
                  <p className="text-xs text-slate-500 font-medium">ดูประวัติใบ PO และใบเบิก ({globalBranch || 'สาขาทั้งหมด'})</p>
                </div>
              </div>
            </>
          )}
        </div>
        
        <div className="p-4 border-b border-slate-100 bg-white space-y-2.5">
          <div className="flex gap-2">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text"
                placeholder="ค้นหาเลขบิล, ชื่อ, เบอร์โทร (ค้นข้ามวันได้ทันที)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all font-bold"
              />
            </div>
            <button 
              onClick={() => setShowScanner(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white p-3 rounded-xl shadow-md transition-colors flex items-center justify-center aspect-square active:scale-95"
            >
              <Camera size={20} />
            </button>
          </div>
          {viewMode === 'sales' && (
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'pos', label: '🏪 หน้าร้าน POS' },
                { id: 'liff', label: '📱 แอปลูกค้า (LIFF)' },
                { id: 'shopee', label: '🧡 Shopee' },
                { id: 'refunded', label: '💸 ยกเลิก / คืนเงินแล้ว' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChannelFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    channelFilter === tab.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 bg-slate-50/50">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
              <p>กำลังโหลดข้อมูล...</p>
            </div>
          ) : displayedOrders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400">
              <FileText size={48} className="mb-4 text-slate-200" />
              <p className="text-lg font-medium">ไม่พบประวัติบิล</p>
            </div>
          ) : (
            <div className="space-y-3">
              {displayedOrders.map(order => {
                const isRefunded = order.isRefunded === true || order.status === 'คืนเงินแล้ว' || order['สถานะ'] === 'คืนเงินแล้ว';
                const isCancelled = isRefunded || order.status === 'ยกเลิก' || order['สถานะ'] === 'ยกเลิก' || order.status === 'cancelled' || order.isCancelled === true;
                const isPendingUnpaid = ['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ'].includes(String(order.status || '').trim());
                const canCancel = !isCancelled;
                const isShopee = isShopeeOrderObj(order);
                const isLiff = !isShopee && (order.source === 'LIFF' || order.channel === 'liff' || order.orderChannel === 'liff' || Boolean(order.orderNo && String(order.orderNo).startsWith('LIFF')));
                const itemSummaryText = order.courseName || (Array.isArray(order.cartItems) && order.cartItems.length > 0 ? order.cartItems.map(i => `${i.name || 'สินค้า'} x${i.qty || 1}`).join(', ') : (order.itemName || 'รายการสินค้า/บริการ'));
                
                return (
                  <div key={order.id} className={`bg-white border rounded-2xl p-4 transition-all hover:shadow-md ${isRefunded ? 'border-purple-200 bg-purple-50/30 opacity-90' : isCancelled ? 'border-red-200 bg-red-50/30 opacity-75' : isShopee ? 'border-orange-200/80 shadow-sm' : 'border-slate-200 shadow-sm'}`}>
                    <div className="flex flex-col sm:flex-row justify-between gap-4">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-800 text-lg">#{order.orderNo || order.id}</span>
                          {isShopee && (
                            <span className="bg-orange-500 text-white px-2 py-0.5 rounded text-xs font-black shadow-2xs">🧡 Shopee</span>
                          )}
                          {isLiff && (
                            <span className="bg-teal-50 text-teal-700 px-2 py-0.5 rounded text-xs font-bold border border-teal-200">📱 แอปลูกค้า (LIFF)</span>
                          )}
                          {(order.transactionType === 'store_use' || order.isStoreUse || (order.courseName || '').includes('[เบิกใช้')) && (
                            <span className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded text-xs font-bold border border-purple-200">เบิกใช้ในร้าน</span>
                          )}
                          {((Number(order.splitPayment?.credit || order.creditPaidAmount || 0) >= parseNumber(order.price ?? order.totalPrice) && parseNumber(order.price ?? order.totalPrice) > 0) || order.isCreditRequisition || order.isCreditPaid || (Number(order.splitPayment?.credit || 0) > 0 && parseNumber(order.price ?? 0) === 0)) && (
                            <span className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded text-xs font-bold border border-purple-200">เบิกใช้เครดิต (฿0)</span>
                          )}
                          {isRefunded ? (
                            <span className="bg-purple-100 text-purple-800 px-2 py-0.5 rounded text-xs font-black border border-purple-300">
                              💸 คืนเงินแล้ว ฿{parseNumber(order.refundAmount).toLocaleString()}
                            </span>
                          ) : isCancelled ? (
                            <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded text-xs font-bold border border-red-200">ยกเลิกแล้ว</span>
                          ) : isPendingUnpaid ? (
                            <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-xs font-bold border border-amber-200">{String(order.status || '')}</span>
                          ) : (
                            <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-xs font-bold border border-emerald-200">{String(order.status || 'สำเร็จ')}</span>
                          )}
                          <span className="text-xs text-slate-500 flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded"><Clock size={12}/> {order.createdAt?.toDate ? order.createdAt.toDate().toLocaleString('th-TH') : (order.createdAt ? new Date(order.createdAt).toLocaleString('th-TH') : '-')}</span>
                        </div>
                        
                        <div className="flex items-center gap-4 text-sm text-slate-600 flex-wrap">
                           <div><span className="text-slate-400">ลูกค้า:</span> <span className="font-semibold">{String(order.customerName || '-')}</span> {order.customerPhone ? <span className="text-xs text-slate-400">({String(order.customerPhone)})</span> : null}</div>
                           <div><span className="text-slate-400">ช่องทาง:</span> <span className="font-semibold bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded">{isLiff ? 'แอปลูกค้า (LIFF)' : String(order.orderChannel || 'หน้าร้าน')}</span></div>
                           {order.paymentMethod && typeof order.paymentMethod !== 'object' && (
                             <div><span className="text-slate-400">ชำระ:</span> <span className="font-semibold text-slate-700">{String(order.paymentMethod)}</span></div>
                           )}
                           {Number(order.transferTip) > 0 && (
                             <div className="text-xs bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                               🎁 ทิปโอน: ฿{Number(order.transferTip).toLocaleString()} (สลิป ฿{(Number(order.transferSlipAmount) || (parseNumber(order.price) + Number(order.transferTip))).toLocaleString()})
                             </div>
                           )}
                        </div>
                        
                        <div className="text-sm bg-slate-50 p-2 rounded-lg border border-slate-100 text-slate-600 line-clamp-2" title={itemSummaryText}>
                           <span className="font-semibold text-slate-700">รายการ:</span> {itemSummaryText}
                        </div>

                        {isCancelled && (order.refundReason || order.cancelledBy || order.refundMethodLabel) && (
                          <div className="text-xs bg-white/80 p-2 rounded-lg border border-purple-100 text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                            {order.refundMethodLabel && isRefunded && (
                              <span><strong className="text-purple-700">วิธีคืนเงิน:</strong> {order.refundMethodLabel}</span>
                            )}
                            {order.refundReason && (
                              <span><strong>เหตุผล:</strong> {order.refundReason}</span>
                            )}
                            {(order.refundedBy || order.cancelledBy) && (
                              <span><strong>ผู้ทำรายการ:</strong> {order.refundedBy || order.cancelledBy}</span>
                            )}
                          </div>
                        )}
                        
                        {!order.cartItems && !isCancelled && (
                            <div className="text-[10px] text-amber-600 bg-amber-50 px-2 py-1 rounded border border-amber-100 flex items-center gap-1 inline-flex">
                                <AlertCircle size={12} /> บิลรุ่นเก่า: หากยกเลิก สต๊อกจะไม่ถูกคืนอัตโนมัติ
                            </div>
                        )}
                      </div>
                      
                      <div className="flex flex-col items-end justify-between shrink-0 border-l border-slate-100 pl-4">
                         <div className="text-right mb-4">
                           {(() => {
                             const baseOrderPrice = isShopee && order.shopeeNetReceived !== undefined && order.shopeeNetReceived !== ''
                               ? parseNumber(order.shopeeNetReceived)
                               : parseNumber(order.price ?? order.totalPrice ?? 0);
                             const orderCredit = Number(order.splitPayment?.credit || order.creditPaidAmount || 0);
                             const isCreditPaidBill = !isShopee && ((orderCredit >= baseOrderPrice && baseOrderPrice > 0) || order.isCreditRequisition || order.isCreditPaid || (orderCredit > 0 && baseOrderPrice === 0));
                             const displayOrderPrice = isCreditPaidBill ? 0 : Math.max(0, baseOrderPrice - (order.price !== undefined ? 0 : orderCredit));
                             return (
                               <>
                                 <div className="text-sm text-slate-500">{isShopee ? 'ยอดรับสุทธิ Shopee' : (isCreditPaidBill ? 'ยอดชำระ' : 'ยอดรวม')}</div>
                                 <div className={`text-2xl font-black ${isCancelled ? 'text-red-500 line-through' : isShopee ? 'text-orange-600' : isCreditPaidBill ? 'text-purple-600' : 'text-indigo-600'}`}>
                                   ฿{displayOrderPrice.toLocaleString()}
                                 </div>
                                 {isShopee && parseNumber(order.shopeeFees) > 0 && (
                                   <div className="text-[10px] font-bold text-slate-400 mt-0.5">
                                     ยอดขายเต็ม ฿{parseNumber(order.price).toLocaleString()} (หักค่าธรรมเนียม ฿{parseNumber(order.shopeeFees).toLocaleString()})
                                   </div>
                                 )}
                                 {isCreditPaidBill && (
                                   <div className="text-[11px] font-bold text-purple-600 mt-0.5">
                                     เบิกเครดิต ฿{(orderCredit || parseNumber(order.originalPrice || order.totalPrice || order.price)).toLocaleString()}
                                   </div>
                                 )}
                                 {viewMode === 'sales' && !isCancelled && !isCreditPaidBill && order.totalCost !== undefined && (
                                   <div className="text-xs font-bold text-emerald-600 mt-1 bg-emerald-50 px-2 py-0.5 rounded inline-block border border-emerald-100">
                                     กำไร: ฿{(Number(displayOrderPrice) - Number(order.totalCost)).toLocaleString()}
                                   </div>
                                 )}
                               </>
                             );
                           })()}
                         </div>
                         
                         <div className="flex flex-col gap-2 w-full sm:w-auto">
                           {canCancel && onPrintReceipt && (
                             <button 
                               onClick={() => onPrintReceipt({
                                 ...order,
                                 price: order.price ?? order.totalPrice ?? 0,
                                 courseName: itemSummaryText
                               })}
                               className="w-full sm:w-auto text-xs font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-1 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white border border-indigo-200 hover:border-indigo-600 transition-all shadow-sm active:scale-95 cursor-pointer"
                             >
                               <FileText size={14} /> {order.transactionType === 'store_use' || order.isStoreUse || (order.courseName || '').includes('[เบิกใช้') ? 'พิมพ์ใบเบิกใช้ในร้าน' : (order.transactionType === 'owner_purchase' || order.transactionType === 'branch_requisition' || (order.courseName || '').includes('[ซื้อเข้า') || (order.courseName || '').includes('[เบิกจาก') ? 'พิมพ์ใบสั่งซื้อ/ใบเบิก' : 'พิมพ์ใบเสร็จ')}
                             </button>
                           )}
                           
                           {canCancel && (
                             <button 
                               type="button"
                               onClick={() => handleCancelBill(order)}
                               className="w-full sm:w-auto text-xs font-bold px-4 py-2 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white border border-rose-200 hover:border-rose-600 cursor-pointer"
                             >
                               <RotateCcw size={14} />
                               <span>ยกเลิกบิล / คืนเงิน</span>
                             </button>
                           )}
                         </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer with Clear Close Button */}
        <div className="p-3.5 px-6 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-500 font-medium">
            พบทั้งหมด <span className="font-bold text-slate-700">{displayedOrders.length}</span> รายการ
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs sm:text-sm rounded-xl transition-all active:scale-95 cursor-pointer shadow-xs"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
      
      <BarcodeScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={(code) => {
          setSearchTerm(code);
          setShowScanner(false);
          showToast('อ่านบาร์โค้ดสำเร็จ', 'success');
        }}
      />

      <ClearMonthlyPosSalesModal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        globalBranch={globalBranch}
        showToast={showToast}
        onSuccess={() => {
          fetchOrders();
        }}
      />

      <CancelRefundModal
        isOpen={Boolean(cancelRefundTarget)}
        order={cancelRefundTarget}
        onClose={() => setCancelRefundTarget(null)}
        onSuccess={() => {
          fetchOrders();
        }}
        products={products}
        globalBranch={globalBranch}
        activeStaffName={activeStaff?.name || ''}
        employees={employees}
        showToast={showToast}
      />
    </div>
  );
}
