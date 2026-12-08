import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Smartphone, Search, CheckCircle2, Clock, Truck, Printer,
  ShoppingCart, RotateCcw, Image as ImageIcon, MapPin, FileText,
  Package, ExternalLink, Loader2, Sparkles, Edit3
} from 'lucide-react';
import { doc, writeBatch, updateDoc } from 'firebase/firestore';
import { db, getCol, getDocRef } from '../config/firebase';
import { getFuzzyKey } from '../utils/fuzzy';
import { parseNumber, normalizeBranchName, getBranchStock, getTotalStock } from '../utils/parse';
import { normalizeShippingAddressString } from '../utils/thaiAddress';
import { sendOrderLineNotification } from '../utils/lineUtils';
import CancelRefundModal from './CancelRefundModal';
import ShippingLabelModal from './ShippingLabelModal';
import IShipBookingModal from './IShipBookingModal';

function safeStr(val, fallback = '') {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val?.toDate === 'function') {
    try { return val.toDate().toLocaleString('th-TH'); } catch { return fallback; }
  }
  if (Array.isArray(val)) return val.map(v => safeStr(v)).filter(Boolean).join(', ');
  if (typeof val === 'object') {
    // ป้องกัน React Error #31 กรณี field เก่าใน Firestore เก็บเป็น object เช่น shippingAddress
    return normalizeShippingAddressString(val) || fallback;
  }
  return String(val);
}

function getOrderTimestampMs(val) {
  if (!val) return 0;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.toDate === 'function') return val.toDate().getTime();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  const t = new Date(val).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function formatOrderDateTime(val) {
  const ms = getOrderTimestampMs(val);
  if (!ms) return '-';
  try {
    return new Date(ms).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return new Date(ms).toLocaleString('th-TH');
  }
}

export function isLiffCustomerOrder(o) {
  if (!o) return false;
  if (o.mergedIntoPosOrderNo) return false;
  if (o.source === 'POS' || o.source === 'POS_Parked' || o.source === 'SHOPEE') return false;
  return (
    o.source === 'LIFF' ||
    o.channel === 'liff' ||
    o.orderChannel === 'liff' ||
    Boolean(o.orderNo && String(o.orderNo).startsWith('LIFF')) ||
    Boolean(o.lineUid) ||
    Boolean(o.paymentGateway && String(o.paymentGateway).includes('omise')) ||
    Boolean(o.paymentMethod && String(o.paymentMethod).includes('omise'))
  );
}

export function isOrderActionNeededInPos(o) {
  if (!o || o.isCancelled || o.isRefunded) return false;
  const st = String(o.status || o['สถานะ'] || '').trim();
  if (st === 'ยกเลิก' || st === 'คืนเงินแล้ว' || st === 'ยกเลิก/คืนเงิน') return false;

  // 1. รอตรวจสลิป / รอชำระหน้าคลินิก / รอดำเนินการ
  if (['รอชำระเงิน', 'รอตรวจสอบ', 'รอตรวจสอบยอดโอน', 'รอดำเนินการ', 'รอประเมินราคา'].includes(st) || st.includes('รอชำระ')) {
    return true;
  }

  // 2. ออเดอร์มีสินค้าที่ต้องจัดส่ง แต่ยังไม่มีเลขพัสดุ และยังไม่จัดส่งสำเร็จ
  const hasProducts =
    o.itemType === 'product' ||
    Boolean(o.shippingAddress) ||
    (Array.isArray(o.cartItems) && o.cartItems.some(c => c && (c.type === 'product' || c.type === 'simple')));

  const isShippedOrDone =
    Boolean(o.trackingNo) ||
    st === 'กำลังจัดส่ง' ||
    st === 'จัดส่งแล้ว' ||
    st === 'จัดส่งสำเร็จ' ||
    o.fulfillment === 'shipped' ||
    o.fulfillment === 'delivered';

  if (hasProducts && !isShippedOrDone) {
    return true;
  }

  return false;
}

export default function POSLiffOrdersModal({
  isOpen,
  onClose,
  orders = [],
  histories = [],
  customers = [],
  products = [],
  branches = [],
  globalBranch = 'เฉวง',
  activeStaff = null,
  employees = [],
  onPullToPosCart,
  onPrintReceipt,
  showToast
}) {
  const [activeTab, setActiveTab] = useState('action_needed'); // 'action_needed' | 'completed' | 'cancelled' | 'all'
  const [searchTerm, setSearchTerm] = useState('');
  const [showAllBranches, setShowAllBranches] = useState(false);
  const [approvingId, setApprovingId] = useState(null);
  const [previewSlipUrl, setPreviewSlipUrl] = useState(null);
  const [cancelRefundOrder, setCancelRefundOrder] = useState(null);
  const [shippingLabelOrder, setShippingLabelOrder] = useState(null);
  const [ishipTargetOrder, setIshipTargetOrder] = useState(null);
  const [manualTrackingModal, setManualTrackingModal] = useState(null); // { order, value }
  const [isSavingTracking, setIsSavingTracking] = useState(false);

  const normCurrentBranch = normalizeBranchName(globalBranch || 'เฉวง');

  const liffOrders = useMemo(() => {
    return (orders || [])
      .filter(isLiffCustomerOrder)
      .filter((o) => {
        if (showAllBranches || !normCurrentBranch || normCurrentBranch === 'สำนักงานใหญ่') return true;
        if (!o.branch) return true;
        return normalizeBranchName(o.branch) === normCurrentBranch;
      })
      .sort((a, b) => getOrderTimestampMs(b.createdAt) - getOrderTimestampMs(a.createdAt));
  }, [orders, showAllBranches, normCurrentBranch]);

  const counts = useMemo(() => {
    let actionNeeded = 0;
    let completed = 0;
    let cancelled = 0;
    liffOrders.forEach((o) => {
      const st = String(o.status || o['สถานะ'] || '').trim();
      const isCanc = o.isCancelled || o.isRefunded || st === 'ยกเลิก' || st === 'คืนเงินแล้ว' || st === 'ยกเลิก/คืนเงิน';
      if (isCanc) cancelled++;
      else if (isOrderActionNeededInPos(o)) actionNeeded++;
      else completed++;
    });
    return { actionNeeded, completed, cancelled, all: liffOrders.length };
  }, [liffOrders]);

  const filteredOrders = useMemo(() => {
    return liffOrders.filter((o) => {
      const st = String(o.status || o['สถานะ'] || '').trim();
      const isCanc = o.isCancelled || o.isRefunded || st === 'ยกเลิก' || st === 'คืนเงินแล้ว' || st === 'ยกเลิก/คืนเงิน';
      const needsAction = isOrderActionNeededInPos(o);

      if (activeTab === 'action_needed' && !needsAction) return false;
      if (activeTab === 'completed' && (isCanc || needsAction)) return false;
      if (activeTab === 'cancelled' && !isCanc) return false;

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        String(o.orderNo || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.customerPhone || '').includes(q) ||
        String(o.courseName || '').toLowerCase().includes(q) ||
        String(o.trackingNo || '').toLowerCase().includes(q)
      );
    });
  }, [liffOrders, activeTab, searchTerm]);

  if (!isOpen) return null;

  const isItemCourse = (item) => {
    if (!item) return false;
    return (
      item.type === 'course' ||
      item.type === 'single_course' ||
      item.category === 'ลงเครื่อง' ||
      Boolean(item.isAddon) ||
      Boolean(item.isCourse) ||
      Boolean(item.sessions)
    );
  };

  // 🌟 อนุมัติรับยอดโอน/สลิปจากแอปลูกค้า -> สร้างคอร์ส + ตัดสต็อกสินค้า + เข้ายอดขาย POS อัตโนมัติ
  const handleApproveOrder = async (order) => {
    if (!order?.id) return;
    setApprovingId(order.id);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = now.toLocaleDateString('th-TH');
      const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
      const targetBranch = normalizeBranchName(order.branch || globalBranch || 'เฉวง') || 'เฉวง';
      const cleanOrderPhone = String(order.customerPhone || order.cleanPhone || '').replace(/\D/g, '');
      const matchedCustomer = (customers || []).find((c) => {
        const cp = String(c.computedPhone || getFuzzyKey(c, ['เบอร์โทร', 'col_3']) || '').replace(/\D/g, '');
        return cp && cleanOrderPhone && (cp === cleanOrderPhone || cp.endsWith(cleanOrderPhone.slice(-9)));
      });
      const cName = String(order.customerName || matchedCustomer?.computedName || 'ลูกค้าทั่วไป').trim();
      const cartItems = Array.isArray(order.cartItems) ? order.cartItems : [];
      const resolvedPrice = parseNumber(order.totalPrice ?? order.price ?? 0);
      const summaryTitle = order.courseName || (cartItems.length > 0
        ? cartItems.map(i => `${i.name || 'สินค้า'} x${i.qty || 1}`).join(', ')
        : (order.itemName || 'รายการสั่งซื้อออนไลน์'));
      const staffActor = activeStaff?.name || 'พนักงาน POS';

      const batch = writeBatch(db);

      // 1. สร้างใบคอร์สใหม่เข้า POS (ถ้ามีคอร์สและยังไม่สร้าง)
      const courseItems = cartItems.filter(isItemCourse);
      if (!order.courseCreated && courseItems.length > 0) {
        for (const item of courseItems) {
          const itemQty = Number(item.qty) || 1;
          const itemSessions = String(item.sessions || item.selectedPromoOption?.sessions || item.promoOption?.sessions || '1');
          const itemPrice = parseNumber(item.price ?? resolvedPrice);
          const itemCredit = String(item.credit || '0');
          const itemItems = String(item.items || item.selectedPromoOption?.items || item.desc || '');
          const itemName = String(item.name || 'คอร์สบริการ');

          let expireDateStr = '';
          if (item.type === 'single_course' || item.category === 'ลงเครื่อง' || item.isAddon || String(itemSessions) === '1') {
            const expDate = new Date();
            expDate.setDate(expDate.getDate() + 7);
            const exY = expDate.getFullYear() + 543;
            expireDateStr = `${String(expDate.getDate()).padStart(2, '0')}/${String(expDate.getMonth() + 1).padStart(2, '0')}/${exY}`;
          }

          for (let q = 0; q < itemQty; q++) {
            const courseNo = `IC${Date.now().toString().slice(-6)}${q}`;
            const courseRef = doc(getCol('courses'));
            const courseData = {
              'เบอร์โทร': String(order.customerPhone || cleanOrderPhone),
              'col_1': String(order.customerPhone || cleanOrderPhone),
              'cleanPhone': cleanOrderPhone,
              'เลขที่ใบคอส': courseNo,
              'col_2': courseNo,
              'วันที่ซื้อ': dateStr,
              'col_3': dateStr,
              'ผู้ซื้อคอส': cName,
              'col_9': cName,
              'ชื่อคอส': itemName,
              'col_8': itemName,
              'สาขาที่ซื้อ': targetBranch,
              'ราคา': String(itemPrice),
              'col_13': String(itemPrice),
              'เครดิตที่ได้รับ': itemCredit,
              'col_14': itemCredit,
              'จำนวนครั้งที่ได้': itemSessions,
              'col_10': itemSessions,
              'col_4': itemSessions,
              'ยอดค้างชำระ': '0',
              'ยอดชำระแล้วทั้งหมด': String(itemPrice),
              'ครั้งที่ใช้': '0',
              'col_5': '0',
              'ครั้งที่เหลือดิบ': itemSessions,
              'col_33': itemSessions,
              'สถานะ': 'ยังคงเหลือ',
              'col_6': 'ยังคงเหลือ',
              'ประเภทการชำระ': 'จ่ายเต็ม (แอปลูกค้า)',
              'รายการที่ได้รับ': itemItems,
              'col_11': itemItems,
              'claimedItems': [],
              'createdAt': nowIso,
              'promoOption': item.selectedPromoOption || item.promoOption || null,
              'orderNo': String(order.orderNo || ''),
              'refOrderNo': String(order.orderNo || '')
            };
            if (expireDateStr) courseData['วันหมดอายุ'] = expireDateStr;
            batch.set(courseRef, courseData);

            batch.set(doc(getCol('histories')), {
              'วันที่': dateStr,
              'เวลา': timeStr,
              'ชื่อลูกค้า': cName,
              'col_2': cName,
              'เบอร์โทร': String(order.customerPhone || cleanOrderPhone),
              'col_3': String(order.customerPhone || cleanOrderPhone),
              'cleanPhone': cleanOrderPhone,
              'หมายเลขคำสั่งซื้อ': String(order.orderNo || ''),
              'ประเภท': 'ซื้อคอร์ส',
              'col_4': 'ซื้อคอร์ส',
              'สถานะ': 'เรียบร้อย',
              'สินค้า': itemName,
              'col_18': itemName,
              'ยอดเงิน': String(itemPrice),
              'col_19': String(itemPrice),
              'สาขา': targetBranch,
              'อ้างอิง': courseNo,
              'col_6': courseNo
            });
          }
        }
      }

      // 2. ตัดสต็อกสินค้าเข้าสาขา POS อัตโนมัติ (ถ้ามีสินค้าและยังไม่ตัดสต็อก)
      const productItems = cartItems.filter(i => i && (i.type === 'product' || i.type === 'simple'));
      if (!order.stockDeducted && productItems.length > 0) {
        const deductMap = new Map();
        productItems.forEach((item) => {
          const qty = Number(item.qty) || 1;
          const prod = (products || []).find(p =>
            (item.productId && p.id === item.productId) ||
            (item.id && p.id === item.id) ||
            (item.sku && String(getFuzzyKey(p, ['รหัส', 'รหัสสินค้า', 'col_1']) || '').trim() === String(item.sku).trim()) ||
            (item.name && String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || '').trim() === String(item.name).trim())
          );
          if (prod) {
            deductMap.set(prod.id, (deductMap.get(prod.id) || 0) + qty);
          }
        });

        deductMap.forEach((deductQty, prodId) => {
          const prod = (products || []).find(p => p.id === prodId);
          if (!prod) return;
          const nextStockByBranch = { ...(prod.stock_by_branch || {}) };
          const curBr = getBranchStock(prod, targetBranch);
          nextStockByBranch[targetBranch] = Math.max(0, curBr - deductQty);
          const curTotal = getTotalStock(prod, branches);
          const nextTotal = prod.stock_by_branch && Object.keys(prod.stock_by_branch).length > 0
            ? Object.values(nextStockByBranch).reduce((sum, v) => sum + (Number(v) || 0), 0)
            : Math.max(0, curTotal - deductQty);
          batch.update(getDocRef('products', prod.id), {
            stock_by_branch: nextStockByBranch,
            'จำนวนคงเหลือ': String(nextTotal)
          });
        });

        if (courseItems.length === 0) {
          batch.set(doc(getCol('histories')), {
            'วันที่': dateStr,
            'เวลา': timeStr,
            'ชื่อลูกค้า': cName,
            'col_2': cName,
            'เบอร์โทร': String(order.customerPhone || cleanOrderPhone),
            'col_3': String(order.customerPhone || cleanOrderPhone),
            'cleanPhone': cleanOrderPhone,
            'หมายเลขคำสั่งซื้อ': String(order.orderNo || ''),
            'ประเภท': 'ซื้อสินค้า',
            'col_4': 'ซื้อสินค้า',
            'สถานะ': 'เรียบร้อย',
            'สินค้า': summaryTitle,
            'col_18': summaryTitle,
            'รายการ': summaryTitle,
            'ยอดเงิน': String(resolvedPrice),
            'col_19': String(resolvedPrice),
            'สาขา': targetBranch
          });
        }
      }

      // 3. อัปเดตประวัติเดิมที่ค้างสถานะรอตรวจสอบ
      const matchingPendingHistories = (histories || []).filter(h =>
        String(getFuzzyKey(h, ['หมายเลขคำสั่งซื้อ', 'col_5', 'Order', 'Ref']) || '').trim() === String(order.orderNo || '').trim()
      );
      matchingPendingHistories.forEach((h) => {
        if (h.id) {
          batch.update(getDocRef('histories', h.id), {
            'สถานะ': 'เรียบร้อย',
            'col_22': 'เรียบร้อย',
            status: 'เรียบร้อย'
          });
        }
      });

      // 4. อัปเดตคำสั่งซื้อใน orders ให้สมบูรณ์ตามโครงสร้าง POS ทุกประการ
      batch.update(getDocRef('orders', order.id), {
        status: 'สำเร็จ',
        'สถานะ': 'สำเร็จ',
        courseCreated: true,
        stockDeducted: true,
        branch: targetBranch,
        courseName: summaryTitle,
        price: String(resolvedPrice),
        totalPrice: resolvedPrice,
        source: order.source || 'LIFF',
        channel: order.channel || 'liff',
        orderChannel: order.orderChannel || 'liff',
        paymentMethod: 'โอนเงิน',
        splitPayment: {
          cash: 0,
          transfer: resolvedPrice,
          credit: 0,
          cod: 0
        },
        paymentStaff: staffActor,
        approvedBy: staffActor,
        approvedAt: nowIso,
        updatedAt: nowIso
      });

      await batch.commit();

      const targetLineUid = order.lineUid || matchedCustomer?.lineUid || '';
      if (targetLineUid && !String(targetLineUid).includes('mock')) {
        sendOrderLineNotification(
          { ...order, courseName: summaryTitle, totalPrice: resolvedPrice, price: resolvedPrice },
          'อนุมัติแล้ว',
          targetLineUid
        ).catch(() => {});
      }

      if (showToast) {
        showToast(`✅ อนุมัติบิล #${order.orderNo} เข้ายอดขาย POS + ตัดสต๊อก/เปิดคอร์สเรียบร้อย!`, 'success');
      }
    } catch (err) {
      console.error('Approve LIFF order in POS error:', err);
      if (showToast) showToast('เกิดข้อผิดพลาด: ' + (err.message || err), 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const handleSaveManualTracking = async () => {
    if (!manualTrackingModal?.order?.id) return;
    const trk = String(manualTrackingModal.value || '').trim();
    if (!trk) {
      if (showToast) showToast('กรุณากรอกเลขพัสดุ', 'error');
      return;
    }
    setIsSavingTracking(true);
    try {
      const ord = manualTrackingModal.order;
      await updateDoc(getDocRef('orders', ord.id), {
        trackingNo: trk,
        status: 'กำลังจัดส่ง',
        'สถานะ': 'กำลังจัดส่ง',
        fulfillment: 'shipped',
        shippedAt: new Date().toISOString(),
        shippedBy: activeStaff?.name || 'พนักงาน POS',
        updatedAt: new Date().toISOString()
      });

      const cleanPhone = String(ord.customerPhone || ord.cleanPhone || '').replace(/\D/g, '');
      const matchedCust = (customers || []).find(c =>
        String(c.computedPhone || getFuzzyKey(c, ['เบอร์โทร', 'col_3']) || '').replace(/\D/g, '') === cleanPhone
      );
      const targetLineUid = ord.lineUid || matchedCust?.lineUid || '';
      if (targetLineUid && !String(targetLineUid).includes('mock')) {
        sendOrderLineNotification({ ...ord, trackingNo: trk }, 'กำลังจัดส่ง', targetLineUid).catch(() => {});
      }

      if (showToast) showToast(`📦 บันทึกเลขพัสดุ ${trk} และแจ้งเตือน LINE ลูกค้าเรียบร้อย!`, 'success');
      setManualTrackingModal(null);
    } catch (err) {
      if (showToast) showToast('บันทึกเลขพัสดุไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsSavingTracking(false);
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[900] flex items-center justify-center p-2 sm:p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in duration-150"
        onClick={onClose}
      >
        <div
          className="bg-white w-full max-w-5xl rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-teal-600 via-emerald-600 to-cyan-700 px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0 shadow-inner">
                <Smartphone size={22} className="text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black leading-tight flex items-center gap-2 flex-wrap">
                  <span>ศูนย์จัดการออเดอร์แอปลูกค้า (LIFF ➔ POS อัตโนมัติ)</span>
                  {counts.actionNeeded > 0 && (
                    <span className="bg-rose-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm animate-pulse">
                      รอดำเนินการ {counts.actionNeeded} รายการ
                    </span>
                  )}
                </h3>
                <p className="text-xs text-teal-100 mt-0.5 truncate">
                  ทุกออเดอร์จากฝั่งลูกค้าซิงค์เข้า POS ทันที • อนุมัติสลิป ตัดสต็อก เรียกขนส่ง พิมพ์ใบปะหน้า และกดคืนเงินได้ครบในจุดเดียว
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
            >
              <X size={16} />
              <span className="hidden sm:inline">ปิดหน้าต่าง</span>
            </button>
          </div>

          {/* Filter & Search Bar */}
          <div className="p-4 bg-white border-b border-slate-100 space-y-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'action_needed', label: '⚡ รอดำเนินการ / รอจัดส่ง', count: counts.actionNeeded, activeClass: 'bg-amber-500 text-white shadow-sm' },
                  { id: 'completed', label: '✅ สำเร็จ / จัดส่งแล้ว', count: counts.completed, activeClass: 'bg-emerald-600 text-white shadow-sm' },
                  { id: 'cancelled', label: '💸 ยกเลิก / คืนเงินแล้ว', count: counts.cancelled, activeClass: 'bg-purple-600 text-white shadow-sm' },
                  { id: 'all', label: '📋 ทั้งหมด', count: counts.all, activeClass: 'bg-slate-800 text-white shadow-sm' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                      activeTab === tab.id
                        ? tab.activeClass
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${activeTab === tab.id ? 'bg-white/25 text-white' : 'bg-white text-slate-700'}`}>
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showAllBranches}
                  onChange={(e) => setShowAllBranches(e.target.checked)}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                <span>แสดงทุกสาขา ({globalBranch ? `ปัจจุบัน: ${globalBranch}` : 'ทั้งหมด'})</span>
              </label>
            </div>

            <div className="relative">
              <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="ค้นหาเลขออเดอร์ LIFF, ชื่อลูกค้า, เบอร์โทร, รายการสินค้า หรือเลขพัสดุ..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white"
              />
            </div>
          </div>

          {/* Orders List */}
          <div className="flex-1 overflow-y-auto p-4 bg-slate-50/60 space-y-3">
            {filteredOrders.length === 0 ? (
              <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center">
                <Smartphone size={48} className="text-slate-200 mb-3" />
                <p className="text-base font-bold text-slate-500">ไม่มีรายการคำสั่งซื้อในหมวดนี้</p>
                <p className="text-xs text-slate-400 mt-1">เมื่อลูกค้าทำรายการผ่านแอป LINE ออเดอร์จะเด้งเข้าหน้านี้โดยอัตโนมัติทันที</p>
              </div>
            ) : (
              filteredOrders.map((order) => {
                const st = String(order.status || order['สถานะ'] || '').trim() || 'รอดำเนินการ';
                const isRefunded = order.isRefunded === true || st === 'คืนเงินแล้ว' || st === 'ยกเลิก/คืนเงิน';
                const isCancelled = isRefunded || order.isCancelled === true || st === 'ยกเลิก';
                const isPendingVerify = st === 'รอตรวจสอบ' || st === 'รอตรวจสอบยอดโอน' || Boolean(order.slipImage && st.includes('รอ'));
                const isPayAtClinic = st === 'รอชำระเงิน' || String(order.paymentMethod || '').includes('จ่ายหน้าคลินิก') || order.paymentGateway === 'cash';
                const isUnpaid = isPendingVerify || isPayAtClinic || st === 'รอดำเนินการ' || st === 'รอประเมินราคา';

                const cartItems = Array.isArray(order.cartItems) ? order.cartItems : [];
                const hasProducts =
                  order.itemType === 'product' ||
                  Boolean(order.shippingAddress) ||
                  cartItems.some(c => c && (c.type === 'product' || c.type === 'simple'));

                const totalAmt = parseNumber(order.totalPrice ?? order.price ?? 0);
                const creditUsed = parseNumber(order.splitPayment?.credit || order.creditPaidAmount || 0);
                const summaryTitle = safeStr(order.courseName) || (cartItems.length > 0
                  ? cartItems.map(i => `${safeStr(i?.name, 'สินค้า')} x${Number(i?.qty) || 1}`).join(', ')
                  : safeStr(order.itemName, 'รายการสั่งซื้อ'));
                const shippingAddrStr = normalizeShippingAddressString(order.shippingAddress, order);
                const paymentMethodStr = safeStr(order.paymentMethod);
                const branchStr = safeStr(order.branch, 'เฉวง');
                const customerNameStr = safeStr(order.customerName, 'ลูกค้าทั่วไป');
                const customerPhoneStr = safeStr(order.customerPhone);
                const trackingNoStr = safeStr(order.trackingNo);

                return (
                  <div
                    key={order.id}
                    className={`bg-white rounded-2xl border p-4 transition-all shadow-xs hover:shadow-md ${
                      isRefunded
                        ? 'border-purple-200 bg-purple-50/20'
                        : isCancelled
                          ? 'border-rose-200 bg-rose-50/20 opacity-80'
                          : isUnpaid
                            ? 'border-amber-300 ring-1 ring-amber-100'
                            : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row justify-between gap-4">
                      {/* Left Details */}
                      <div className="flex-1 space-y-2.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-base text-slate-900 font-mono">
                            #{safeStr(order.orderNo || order.id)}
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-black border ${
                            isRefunded
                              ? 'bg-purple-100 text-purple-800 border-purple-300'
                              : isCancelled
                                ? 'bg-rose-100 text-rose-700 border-rose-200'
                                : isUnpaid
                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                  : st === 'กำลังจัดส่ง'
                                    ? 'bg-sky-100 text-sky-800 border-sky-200'
                                    : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          }`}>
                            {isRefunded ? `💸 คืนเงินแล้ว ฿${parseNumber(order.refundAmount).toLocaleString()}` : st}
                          </span>
                          <span className="text-xs font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-lg flex items-center gap-1">
                            <Clock size={12} />
                            {formatOrderDateTime(order.createdAt)}
                          </span>
                          <span className="text-xs font-bold bg-teal-50 text-teal-700 border border-teal-200 px-2 py-0.5 rounded-lg">
                            สาขา: {branchStr}
                          </span>
                          {paymentMethodStr && (
                            <span className="text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-lg">
                              💳 {paymentMethodStr}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                          <div>
                            <span className="text-slate-400 font-medium">ลูกค้า: </span>
                            <span className="font-black text-slate-800">{customerNameStr}</span>
                            {customerPhoneStr && (
                              <span className="text-xs font-bold text-indigo-600 ml-1.5">({customerPhoneStr})</span>
                            )}
                          </div>
                          {trackingNoStr && (
                            <div className="flex items-center gap-1.5 bg-sky-50 border border-sky-200 text-sky-800 px-2.5 py-0.5 rounded-lg text-xs font-black">
                              <Truck size={13} />
                              <span>เลขพัสดุ: {trackingNoStr}</span>
                            </div>
                          )}
                        </div>

                        {/* Items */}
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-2.5 text-xs sm:text-sm text-slate-700 font-semibold">
                          {summaryTitle}
                        </div>

                        {/* Shipping Address if Product Order */}
                        {shippingAddrStr && (
                          <div className="text-xs text-slate-600 bg-orange-50/60 border border-orange-200/70 rounded-xl p-2.5 flex items-start gap-2">
                            <MapPin size={14} className="text-orange-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-black text-orange-900">ที่อยู่จัดส่ง: </span>
                              <span>{shippingAddrStr}</span>
                            </div>
                          </div>
                        )}

                        {/* Refund / Cancel Audit Info */}
                        {isCancelled && (order.refundReason || order.refundedBy || order.cancelledBy) && (
                          <div className="text-xs bg-purple-50/80 border border-purple-200 rounded-xl p-2.5 text-purple-900 flex flex-wrap gap-x-4 gap-y-1">
                            {order.refundMethodLabel && isRefunded && (
                              <span><strong>ช่องทางคืนเงิน:</strong> {safeStr(order.refundMethodLabel)}</span>
                            )}
                            {order.refundReason && (
                              <span><strong>สาเหตุ:</strong> {safeStr(order.refundReason)}</span>
                            )}
                            {(order.refundedBy || order.cancelledBy) && (
                              <span><strong>พนักงานผู้ทำรายการ:</strong> {safeStr(order.refundedBy || order.cancelledBy)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right Price & Action Buttons */}
                      <div className="flex flex-col justify-between items-end shrink-0 lg:border-l lg:border-slate-100 lg:pl-4 lg:min-w-[230px] gap-3">
                        <div className="text-right w-full flex lg:flex-col items-center lg:items-end justify-between">
                          <span className="text-xs font-bold text-slate-400">ยอดขายสุทธิ</span>
                          <div>
                            <div className={`text-2xl font-black ${isCancelled ? 'text-rose-500 line-through' : 'text-emerald-600'}`}>
                              ฿{totalAmt.toLocaleString()}
                            </div>
                            {Number(order.codAmount || 0) > totalAmt && (
                              <div className="text-[11px] font-black text-orange-600">
                                เก็บปลายทาง ฿{Number(order.codAmount).toLocaleString()}
                                {Number(order.codFee || 0) > 0 && ` (ค่า COD ฿${Number(order.codFee).toLocaleString()})`}
                              </div>
                            )}
                            {creditUsed > 0 && (
                              <div className="text-[11px] font-bold text-purple-600">
                                ตัดวงเงินเครดิต ฿{creditUsed.toLocaleString()}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-wrap lg:flex-col gap-1.5 w-full">
                          {/* ดูสลิปโอนเงิน */}
                          {order.slipImage && (
                            <button
                              type="button"
                              onClick={() => setPreviewSlipUrl(order.slipImage)}
                              className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <ImageIcon size={14} />
                              <span>ดูรูปสลิปโอนเงิน</span>
                            </button>
                          )}

                          {/* อนุมัติรับยอดเข้า POS ทันที */}
                          {!isCancelled && isUnpaid && !isPayAtClinic && (
                            <button
                              type="button"
                              disabled={approvingId === order.id}
                              onClick={() => handleApproveOrder(order)}
                              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-xs shadow-md shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                            >
                              {approvingId === order.id ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={15} />
                              )}
                              <span>อนุมัติรับยอดเข้า POS</span>
                            </button>
                          )}

                          {/* ดึงเข้าตะกร้า POS (สำหรับจ่ายหน้าคลินิก หรือต้องการคิดเงินแยกช่องทางใน POS) */}
                          {!isCancelled && isUnpaid && onPullToPosCart && (
                            <button
                              type="button"
                              onClick={() => {
                                onPullToPosCart(order);
                                onClose();
                              }}
                              className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md shadow-indigo-500/20 flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                              <ShoppingCart size={14} />
                              <span>ดึงเข้าตะกร้า POS คิดเงิน</span>
                            </button>
                          )}

                          {/* จัดการขนส่งพัสดุ (สำหรับออเดอร์สินค้าที่ยังไม่ยกเลิก) */}
                          {!isCancelled && hasProducts && (
                            <div className="grid grid-cols-2 gap-1.5 w-full">
                              <button
                                type="button"
                                onClick={() => setIshipTargetOrder(order)}
                                className="py-2 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
                              >
                                <Package size={13} />
                                <span>{order.trackingNo ? 'iShip ใหม่' : 'จอง iShip'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setShippingLabelOrder(order)}
                                className="py-2 px-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
                              >
                                <Printer size={13} />
                                <span>ใบปะหน้า</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setManualTrackingModal({ order, value: order.trackingNo || '' })}
                                className="col-span-2 py-1.5 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              >
                                <Edit3 size={12} />
                                <span>{order.trackingNo ? 'แก้ไขเลขพัสดุ' : 'กรอกเลขพัสดุเอง'}</span>
                              </button>
                            </div>
                          )}

                          {/* พิมพ์ใบเสร็จ POS */}
                          {!isCancelled && !isUnpaid && onPrintReceipt && (
                            <button
                              type="button"
                              onClick={() => onPrintReceipt({
                                ...order,
                                price: order.price ?? order.totalPrice ?? 0,
                                courseName: summaryTitle
                              })}
                              className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <FileText size={14} />
                              <span>พิมพ์ใบเสร็จ POS</span>
                            </button>
                          )}

                          {/* 🌟 ปุ่มยกเลิกบิล / คืนเงินให้ลูกค้า (พนักงานทุกคนมีสิทธิ์กดได้) */}
                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() => setCancelRefundOrder(order)}
                              className="w-full py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 hover:border-rose-600 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                            >
                              <RotateCcw size={13} />
                              <span>ยกเลิกบิล / คืนเงิน</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Preview Slip Image Modal */}
      {previewSlipUrl && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
          onClick={() => setPreviewSlipUrl(null)}
        >
          <div className="relative max-w-md w-full bg-white rounded-3xl p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center pb-2 mb-2 border-b border-slate-100 px-2">
              <span className="font-black text-sm text-slate-800">หลักฐานการโอนเงิน (สลิปลูกค้า)</span>
              <button
                type="button"
                onClick={() => setPreviewSlipUrl(null)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <img src={previewSlipUrl} alt="Slip" className="w-full max-h-[75vh] object-contain rounded-2xl" />
          </div>
        </div>
      )}

      {/* Manual Tracking Modal */}
      {manualTrackingModal && (
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs"
          onClick={() => !isSavingTracking && setManualTrackingModal(null)}
        >
          <div className="bg-white rounded-3xl p-5 max-w-sm w-full shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h4 className="font-black text-base text-slate-800">บันทึกเลขพัสดุจัดส่ง</h4>
              <button type="button" onClick={() => setManualTrackingModal(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              บิล #{manualTrackingModal.order?.orderNo} ({manualTrackingModal.order?.customerName || 'ลูกค้า'}) — ระบบจะอัปเดตสถานะเป็น "กำลังจัดส่ง" และแจ้งเลขพัสดุเข้า LINE ลูกค้าอัตโนมัติ
            </p>
            <input
              type="text"
              placeholder="เช่น TH0123456789A"
              value={manualTrackingModal.value}
              onChange={(e) => setManualTrackingModal(prev => ({ ...prev, value: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-mono font-bold text-sm focus:outline-none focus:border-sky-500"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setManualTrackingModal(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 font-bold text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSavingTracking}
                onClick={handleSaveManualTracking}
                className="flex-1 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs shadow-md cursor-pointer disabled:opacity-50"
              >
                {isSavingTracking ? 'กำลังบันทึก...' : 'บันทึก & แจ้ง LINE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shipping Label Modal */}
      <ShippingLabelModal
        isOpen={Boolean(shippingLabelOrder)}
        order={shippingLabelOrder}
        onClose={() => setShippingLabelOrder(null)}
        globalBranch={globalBranch}
      />

      {/* iShip Booking Modal directly inside POS LIFF Orders */}
      <IShipBookingModal
        isOpen={Boolean(ishipTargetOrder)}
        order={ishipTargetOrder}
        onClose={() => setIshipTargetOrder(null)}
        onPrintLabel={() => {
          const ord = ishipTargetOrder;
          setIshipTargetOrder(null);
          if (ord) setShippingLabelOrder(ord);
        }}
        onSubmit={async (data) => {
          const ord = ishipTargetOrder;
          if (ord?.id && data?.trackingNumber) {
            try {
              await updateDoc(getDocRef('orders', ord.id), {
                trackingNo: data.trackingNumber,
                isIShip: true,
                ishipCourier: data.courier || data.courierCode || '',
                courierCode: data.courierCode || '',
                waybillUrl: data.waybillUrl || '',
                shippingAddress: normalizeShippingAddressString(data.dstAddress || ord.shippingAddress, ord),
                status: 'กำลังจัดส่ง',
                'สถานะ': 'กำลังจัดส่ง',
                fulfillment: 'shipped',
                shippedAt: new Date().toISOString(),
                shippedBy: activeStaff?.name || 'พนักงาน POS',
                updatedAt: new Date().toISOString()
              });

              const cleanPhone = String(ord.customerPhone || ord.cleanPhone || '').replace(/\D/g, '');
              const matchedCust = (customers || []).find(c =>
                String(c.computedPhone || getFuzzyKey(c, ['เบอร์โทร', 'col_3']) || '').replace(/\D/g, '') === cleanPhone
              );
              const targetLineUid = ord.lineUid || matchedCust?.lineUid || '';
              if (targetLineUid && !String(targetLineUid).includes('mock')) {
                sendOrderLineNotification({ ...ord, trackingNo: data.trackingNumber }, 'กำลังจัดส่ง', targetLineUid).catch(() => {});
              }

              if (showToast) {
                showToast(`🚚 จองขนส่งสำเร็จ! เลขพัสดุ: ${data.trackingNumber}${data.pickupNote || ''}`, 'success');
              }
            } catch (err) {
              if (showToast) showToast('อัปเดตเลขพัสดุลงออเดอร์ไม่สำเร็จ: ' + err.message, 'error');
            }
          }
          setIshipTargetOrder(null);
        }}
      />

      {/* Cancel & Refund Modal */}
      <CancelRefundModal
        isOpen={Boolean(cancelRefundOrder)}
        order={cancelRefundOrder}
        onClose={() => setCancelRefundOrder(null)}
        products={products}
        globalBranch={globalBranch}
        activeStaffName={activeStaff?.name || ''}
        employees={employees}
        showToast={showToast}
      />
    </>,
    document.body
  );
}

