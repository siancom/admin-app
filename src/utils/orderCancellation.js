/**
 * 🔄 Order & Course Deduction Cancellation Utility
 * ยกเลิกบิลและคืนทุกอย่างกลับสู่สถานะเดิม (สต๊อกสินค้า, สิทธิ์คอร์ส, เครดิต, ของแถม, ค่ามือ DF, ทิป)
 */

import { 
  query, where, getDocs, doc, writeBatch, getDoc, collection 
} from 'firebase/firestore';
import { db, getCol, getDocRef } from '../config/firebase';
import { getBranchStock, normalizeBranchName, parseNumber, parseQty } from './parse';
import { findAutoMatchedProduct, extractHistoryQty } from './courseUtils';
import { sendOrderLineNotification } from './lineUtils';
import { getFuzzyKey } from './fuzzy';
import { iShipAPI } from './iShipAPI';

export const REFUND_METHOD_LABELS = {
  omise_refund: 'คืนเงินผ่าน Omise อัตโนมัติ',
  transfer: 'โอนเงินคืนบัญชีลูกค้า',
  cash: 'คืนเงินสดหน้าร้าน',
  credit_wallet: 'คืนเป็นวงเงินเครดิตสะสมลูกค้า',
  credit_restore: 'คืนวงเงินเครดิตเดิมของลูกค้า',
  none: 'ยกเลิกบิล (ไม่มีการคืนเงิน)'
};

/**
 * ยกเลิกบิลคำสั่งซื้อ / ทำรายการคืนเงินให้ลูกค้า และคืนทุกสิทธิ์/สต๊อกกลับคืนทั้งหมด
 * พนักงานทุกคนสามารถทำรายการได้ พร้อมบันทึกชื่อผู้ทำรายการและเหตุผลครบถ้วน
 * @param {Object} params
 * @param {Object} params.order - ข้อมูลออเดอร์ที่ต้องการยกเลิก/คืนเงิน
 * @param {Array} params.products - รายการสินค้าทั้งหมดในระบบ (ใช้สำหรับคำนวณสต็อก)
 * @param {string} params.globalBranch - สาขาปัจจุบัน
 * @param {string} params.activeStaffName - ชื่อพนักงานผู้กดยกเลิก/คืนเงิน
 * @param {Object} [params.refundOptions] - ตัวเลือกการคืนเงิน { isRefund, refundAmount, refundMethod, refundReason, refundNote }
 * @returns {Promise<{success: boolean, orderNo: string, restoredCoursesCount: number, restoredStockCount: number, refundAmount: number, refundMethod: string}>}
 */
export async function cancelOrderAndRevertAll({
  order,
  products = [],
  globalBranch = 'เฉวง',
  activeStaffName = '',
  refundOptions = null
}) {
  if (!order || !order.id) {
    throw new Error('ไม่พบข้อมูลคำสั่งซื้อที่ต้องการยกเลิก');
  }

  const isAlreadyCancelled = 
    order.status === 'ยกเลิก' || 
    order.status === 'คืนเงินแล้ว' ||
    order.status === 'ยกเลิก/คืนเงิน' ||
    order.status === 'cancelled' || 
    order['สถานะ'] === 'ยกเลิก' || 
    order['สถานะ'] === 'คืนเงินแล้ว' ||
    order.isCancelled === true;

  if (isAlreadyCancelled) {
    throw new Error(`บิล ${order.orderNo || order.id} ถูกยกเลิกหรือคืนเงินไปแล้วก่อนหน้านี้`);
  }

  const staffActor = String(activeStaffName || 'พนักงาน').trim();
  const orderNo = String(order.orderNo || order.id || '').trim();
  const targetBranch = normalizeBranchName(order.branch || globalBranch || 'เฉวง') || 'เฉวง';
  const nowObj = new Date();
  const nowIso = nowObj.toISOString();
  const dateStrTh = nowObj.toLocaleDateString('th-TH');
  const timeStrTh = nowObj.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

  const isRefund = Boolean(refundOptions?.isRefund && Number(refundOptions?.refundAmount || 0) > 0);
  const refundAmount = isRefund ? Number(refundOptions.refundAmount || 0) : 0;
  const refundMethod = isRefund ? String(refundOptions?.refundMethod || 'transfer') : 'none';
  const refundReason = String(refundOptions?.refundReason || '').trim();
  const refundNote = String(refundOptions?.refundNote || '').trim();
  const finalOrderStatus = isRefund ? 'คืนเงินแล้ว' : 'ยกเลิก';

  // ─────────────────────────────────────────────────────────
  // 0. กรณีเลือกคืนเงินผ่านระบบ Omise อัตโนมัติ (เรียก Cloud Function ก่อน Commit)
  // ─────────────────────────────────────────────────────────
  let omiseRefundId = null;
  if (isRefund && refundMethod === 'omise_refund') {
    if (!order.chargeId) {
      throw new Error('บิลนี้ไม่มีรหัสชำระเงิน Omise (chargeId) กรุณาเลือกโอนเงินคืนบัญชีลูกค้าหรือคืนเป็นเครดิตแทน');
    }
    const resp = await fetch('https://asia-southeast1-iris-clinic-app.cloudfunctions.net/omiseRefund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chargeId: order.chargeId, amount: refundAmount })
    });
    const resData = await resp.json().catch(() => ({}));
    if (!resp.ok || resData.ok === false) {
      throw new Error(resData.error || resData.message || 'ไม่สามารถคืนเงินอัตโนมัติผ่าน Omise ได้ กรุณาเลือกโอนเงินคืนบัญชีลูกค้าแทน');
    }
    omiseRefundId = resData.refundId || resData.refund?.id || `omise_rf_${Date.now()}`;
  }

  // ─────────────────────────────────────────────────────────
  // 0.5 ยกเลิกการเรียกขนส่ง iShip อัตโนมัติ (กรณีบิลมีเลขพัสดุ)
  // ─────────────────────────────────────────────────────────
  const cleanTrackingNo = String(order.trackingNo || '').trim();
  const ishipCancelResult = {
    attempted: false,
    success: false,
    trackingNo: cleanTrackingNo,
    message: ''
  };
  if (cleanTrackingNo && order.ishipCancelStatus !== 'cancelled') {
    ishipCancelResult.attempted = true;
    try {
      const cancelRes = await iShipAPI.cancelOrder(cleanTrackingNo);
      if (cancelRes && cancelRes.status !== false) {
        ishipCancelResult.success = true;
        ishipCancelResult.message = cancelRes.message || 'ยกเลิกพัสดุ iShip สำเร็จ';
      } else {
        ishipCancelResult.success = false;
        ishipCancelResult.message = cancelRes?.message || cancelRes?.msg || 'iShip ไม่สามารถยกเลิกเลขพัสดุนี้ได้';
      }
    } catch (ishipErr) {
      console.warn('Auto cancel iShip order failed:', ishipErr);
      ishipCancelResult.success = false;
      ishipCancelResult.message = ishipErr?.message || 'เชื่อมต่อ iShip เพื่อยกเลิกพัสดุไม่สำเร็จ';
    }
  }

  const batch = writeBatch(db);

  // ─────────────────────────────────────────────────────────
  // 1. อัปเดตสถานะบิลใน orders เป็น "คืนเงินแล้ว" หรือ "ยกเลิก"
  // ─────────────────────────────────────────────────────────
  const orderRef = getDocRef('orders', order.id);
  batch.update(orderRef, {
    status: finalOrderStatus,
    'สถานะ': finalOrderStatus,
    isCancelled: true,
    isRefunded: isRefund,
    refundAmount: refundAmount,
    refundMethod: refundMethod,
    refundMethodLabel: REFUND_METHOD_LABELS[refundMethod] || refundMethod,
    refundReason: refundReason || null,
    refundNote: refundNote || null,
    omiseRefundId: omiseRefundId,
    refundedAt: isRefund ? nowIso : null,
    refundedBy: isRefund ? staffActor : null,
    cancelledAt: nowIso,
    cancelledBy: staffActor,
    ...(ishipCancelResult.attempted ? {
      ishipCancelStatus: ishipCancelResult.success ? 'cancelled' : 'failed',
      ishipCancelledAt: ishipCancelResult.success ? nowIso : null,
      ishipCancelMessage: ishipCancelResult.message || '',
    } : {}),
    updatedAt: nowIso
  });

  // ─────────────────────────────────────────────────────────
  // 2. ดึงประวัติ (histories) ทั้งหมดที่ผูกกับ orderNo นี้
  // ─────────────────────────────────────────────────────────
  const linkedHistories = [];
  const seenHistIds = new Set();

  if (orderNo) {
    const histQuery1 = query(getCol('histories'), where('หมายเลขคำสั่งซื้อ', '==', orderNo));
    const histQuery2 = query(getCol('histories'), where('อ้างอิง', '==', orderNo));
    const histQuery3 = query(getCol('histories'), where('orderNo', '==', orderNo));
    const [histSnap1, histSnap2, histSnap3] = await Promise.all([
      getDocs(histQuery1),
      getDocs(histQuery2),
      getDocs(histQuery3)
    ]);

    [...histSnap1.docs, ...histSnap2.docs, ...histSnap3.docs].forEach(d => {
      if (!seenHistIds.has(d.id)) {
        seenHistIds.add(d.id);
        linkedHistories.push({ id: d.id, ...d.data() });
        // บันทึกยกเลิก/คืนเงินในประวัติทุกใบที่ผูกกับบิลนี้
        batch.update(getDocRef('histories', d.id), {
          'สถานะ': finalOrderStatus,
          'col_22': finalOrderStatus,
          status: finalOrderStatus,
          isCancelled: true,
          isRefunded: isRefund,
          refundAmount: refundAmount,
          refundMethod: refundMethod,
          refundReason: refundReason || null,
          cancelledAt: nowIso,
          cancelledBy: staffActor
        });
      }
    });
  }

  // ─────────────────────────────────────────────────────────
  // 3. รวบรวมและคืนสิทธิ์คอร์สที่ถูกตัด (Course Usage Deltas)
  // ─────────────────────────────────────────────────────────
  const courseDeltaMap = new Map(); // courseId/refKey -> { restoreQty, courseRefNo }
  const addCourseDelta = (courseId, qty, refNo = '') => {
    if (!courseId) return;
    const cur = courseDeltaMap.get(courseId) || { restoreQty: 0, courseRefNo: refNo };
    cur.restoreQty += Number(qty) || 1;
    if (refNo && !cur.courseRefNo) cur.courseRefNo = refNo;
    courseDeltaMap.set(courseId, cur);
  };

  // 3.1 อ่านรายการสินค้า/บริการจาก order.cartItems
  let cartItemsList = [];
  if (Array.isArray(order.cartItems)) {
    cartItemsList = order.cartItems;
  } else if (typeof order.cartItems === 'string') {
    try { cartItemsList = JSON.parse(order.cartItems); } catch (e) {}
  }

  cartItemsList.forEach(item => {
    if (item.type === 'usage' && (item.id || item.courseId)) {
      addCourseDelta(item.courseId || item.id, item.qty || 1, item.courseRefNo || '');
    }
  });

  // 3.2 อ่านเพิ่มเติมจาก linkedHistories (กรณีคอร์สถูกตัดผ่านหน้าอื่น หรือ cartItems ไม่ระบุ type)
  linkedHistories.forEach(h => {
    const hType = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '');
    const isUsage = h.actionType === 'usage' || h.isUsage === true || 
      hType.includes('ใช้คอร์ส') || hType.includes('รับบริการ') || hType.includes('ตัดคอร์ส');
    if (isUsage && !hType.includes('ซื้อ') && !hType.includes('เปิด')) {
      const cId = h.courseId;
      const refNo = String(h['เลขที่ใบคอส'] || h['อ้างอิง'] || h.courseRef || '').trim();
      const qty = extractHistoryQty(h);
      if (cId) {
        addCourseDelta(cId, qty, refNo);
      } else if (refNo) {
        addCourseDelta(`ref:${refNo}`, qty, refNo);
      }
    }
  });

  // 3.3 คืนจำนวนครั้งที่ใช้และปลดล็อคสถานะคอร์สให้กลับมาใช้งานได้ทันที
  let restoredCoursesCount = 0;
  for (const [courseKey, deltaInfo] of courseDeltaMap.entries()) {
    let targetCourseSnap = null;
    let targetCourseRef = null;

    if (!courseKey.startsWith('ref:')) {
      targetCourseRef = getDocRef('courses', courseKey);
      try {
        const snap = await getDoc(targetCourseRef);
        if (snap.exists()) {
          targetCourseSnap = snap;
        }
      } catch (e) {
        console.warn('Error fetching course by id:', courseKey, e);
      }
    }

    if (!targetCourseSnap && deltaInfo.courseRefNo) {
      try {
        const qRef1 = query(getCol('courses'), where('เลขที่ใบคอส', '==', deltaInfo.courseRefNo));
        const qRef2 = query(getCol('courses'), where('col_2', '==', deltaInfo.courseRefNo));
        const [res1, res2] = await Promise.all([getDocs(qRef1), getDocs(qRef2)]);
        const foundDoc = res1.docs[0] || res2.docs[0];
        if (foundDoc) {
          targetCourseRef = getDocRef('courses', foundDoc.id);
          targetCourseSnap = foundDoc;
        }
      } catch (e) {
        console.warn('Error fetching course by refNo:', deltaInfo.courseRefNo, e);
      }
    }

    if (targetCourseSnap && targetCourseRef) {
      const cData = targetCourseSnap.data();
      const currentUsed = Number(cData['ครั้งที่ใช้'] || cData['col_5'] || 0);
      const currentRemain = Number(cData['ครั้งที่เหลือดิบ'] || cData['col_33'] || cData['col_4'] || 0);
      const restoreQty = deltaInfo.restoreQty;

      const newUsed = Math.max(0, currentUsed - restoreQty);
      const newRemain = Math.max(0, currentRemain + restoreQty);

      batch.update(targetCourseRef, {
        "ครั้งที่ใช้": String(newUsed),
        "col_5": String(newUsed),
        "ครั้งที่เหลือดิบ": String(newRemain),
        "col_33": String(newRemain),
        "col_4": String(newRemain),
        "สถานะ": "ยังคงเหลือ",
        "col_6": "ยังคงเหลือ",
        isClosed: false,
        closeReason: null,
        closedAt: null,
        closedBy: null
      });
      restoredCoursesCount++;
    }
  }

  // ─────────────────────────────────────────────────────────
  // 4. คืนสิทธิ์การเบิกของแถม / สินค้าจากคอร์ส (claimedItems)
  // ─────────────────────────────────────────────────────────
  for (const item of cartItemsList) {
    if (item.type === 'claim_item' && item.courseId) {
      const cleanClaimName = String(item.itemName || item.name || '').replace('[เบิกของแถม]', '').trim();
      const qty = Number(item.qty) || 1;
      try {
        const courseRef = getDocRef('courses', item.courseId);
        const courseSnap = await getDoc(courseRef);
        if (courseSnap.exists()) {
          const cData = courseSnap.data();
          let curClaimed = [...(cData.claimedItems || [])];
          for (let i = 0; i < qty; i++) {
            const idx = curClaimed.lastIndexOf(cleanClaimName) !== -1
              ? curClaimed.lastIndexOf(cleanClaimName)
              : curClaimed.findIndex(c => c && (c.includes(cleanClaimName) || cleanClaimName.includes(c)));
            if (idx !== -1) curClaimed.splice(idx, 1);
          }
          batch.update(courseRef, { claimedItems: curClaimed });
        }
      } catch (e) {
        console.warn('Error reverting claimed item:', e);
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  // 5. คืนเครดิตที่ใช้ไปในบิลนี้
  // ─────────────────────────────────────────────────────────
  const creditPaidInBill = Number(order.splitPayment?.credit || order.creditPaidAmount || 0);
  if (creditPaidInBill > 0) {
    for (const h of linkedHistories) {
      const hType = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '');
      if (hType.includes('เครดิต') || hType === 'เบิกสินค้า (ใช้เครดิต)' || hType === 'เบิกใช้เครดิต') {
        const hAmt = parseNumber(getFuzzyKey(h, ['ยอดเงิน', 'ยอดเบิก', 'col_19']));
        const cRefNo = String(h['เลขที่ใบคอส'] || h['อ้างอิง'] || '').trim();
        if (cRefNo) {
          try {
            const qC = query(getCol('courses'), where('เลขที่ใบคอส', '==', cRefNo));
            const snapC = await getDocs(qC);
            if (!snapC.empty) {
              const cDoc = snapC.docs[0];
              const cData = cDoc.data();
              const currentOldBerq = parseNumber(cData['ยอดเบิกดิบ'] || cData['เบิกไปแล้ว'] || 0);
              if (currentOldBerq > 0) {
                const newOldBerq = Math.max(0, currentOldBerq - hAmt);
                batch.update(getDocRef('courses', cDoc.id), {
                  'ยอดเบิกดิบ': String(newOldBerq),
                  'เบิกไปแล้ว': String(newOldBerq)
                });
              }
            }
          } catch (e) {
            console.warn('Error reverting course credit balance:', e);
          }
        }
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  // 6. ยกเลิกใบคอร์สใหม่ที่ถูกสร้างขึ้นในบิลนี้ (กรณียกเลิกบิลซื้อคอร์ส)
  // ─────────────────────────────────────────────────────────
  if (orderNo) {
    const qCourses1 = query(getCol('courses'), where('หมายเลขคำสั่งซื้อ', '==', orderNo));
    const qCourses2 = query(getCol('courses'), where('orderNo', '==', orderNo));
    const qCourses3 = query(getCol('courses'), where('refOrderNo', '==', orderNo));
    const [cSnap1, cSnap2, cSnap3] = await Promise.all([
      getDocs(qCourses1),
      getDocs(qCourses2),
      getDocs(qCourses3)
    ]);

    const seenCourseIds = new Set();
    [...cSnap1.docs, ...cSnap2.docs, ...cSnap3.docs].forEach(docSnap => {
      if (!seenCourseIds.has(docSnap.id)) {
        seenCourseIds.add(docSnap.id);
        batch.update(getDocRef('courses', docSnap.id), {
          status: 'ยกเลิก',
          "สถานะ": 'ยกเลิก',
          "col_6": 'ยกเลิก',
          isCancelled: true,
          cancelledAt: nowIso,
          cancelledBy: activeStaffName || 'พนักงาน'
        });
      }
    });

    // ค้นหาเพิ่มเติมจากประวัติซื้อคอร์ส
    for (const h of linkedHistories) {
      const hType = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '');
      if (hType.includes('ซื้อคอร์ส') || hType.includes('เปิดคอร์ส') || hType.includes('ซื้อคอส')) {
        const courseNo = String(h['เลขที่ใบคอส'] || h['อ้างอิง'] || '').trim();
        if (courseNo) {
          try {
            const qC1 = query(getCol('courses'), where('เลขที่ใบคอส', '==', courseNo));
            const qC2 = query(getCol('courses'), where('col_2', '==', courseNo));
            const [r1, r2] = await Promise.all([getDocs(qC1), getDocs(qC2)]);
            [...r1.docs, ...r2.docs].forEach(docSnap => {
              if (!seenCourseIds.has(docSnap.id)) {
                seenCourseIds.add(docSnap.id);
                batch.update(getDocRef('courses', docSnap.id), {
                  status: 'ยกเลิก',
                  "สถานะ": 'ยกเลิก',
                  "col_6": 'ยกเลิก',
                  isCancelled: true,
                  cancelledAt: nowIso,
                  cancelledBy: activeStaffName || 'พนักงาน'
                });
              }
            });
          } catch (e) {
            console.warn('Error cancelling new purchased course:', e);
          }
        }
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  // 7. คืนยอดค้างชำระ (กรณียกเลิกบิลชำระยอดค้าง / debt_payment)
  // ─────────────────────────────────────────────────────────
  for (const item of cartItemsList) {
    if (item.type === 'debt_payment') {
      const cId = item.originalItem?.id || item.courseId || item.id;
      if (cId) {
        try {
          const cRef = getDocRef('courses', cId);
          const cSnap = await getDoc(cRef);
          if (cSnap.exists()) {
            const cData = cSnap.data();
            const curPending = parseNumber(cData['ยอดค้างชำระ'] || 0);
            const curPaid = parseNumber(cData['ยอดชำระแล้วทั้งหมด'] || 0);
            const amt = Number(item.price) || 0;
            batch.update(cRef, {
              "ยอดค้างชำระ": String(curPending + amt),
              "ยอดชำระแล้วทั้งหมด": String(Math.max(0, curPaid - amt))
            });
          }
        } catch (e) {
          console.warn('Error reverting debt payment:', e);
        }
      }
    }
  }

  // ─────────────────────────────────────────────────────────
  // 8. คืนสต็อกสินค้า (Product Stock Restoration — เฉพาะบิลที่ตัดสต็อกไปแล้วจริง)
  // ─────────────────────────────────────────────────────────
  const isOwnerPurchase = order.transactionType === 'owner_purchase' || (order.courseName || '').includes('[ซื้อเข้า');
  const isBranchReq = order.transactionType === 'branch_requisition' || (order.courseName || '').includes('[เบิกจาก');
  const shouldRestoreStock = order.stockDeducted !== false;
  const prodStockCache = new Map();
  let restoredStockCount = 0;

  if (shouldRestoreStock) {
    // รวบรวมสินค้าจาก cartItems
    for (const item of cartItemsList) {
      if (item.skipStockDeduction) continue;
      const itemId = String(item.productId || item.id || item.linkedProductId || '');
      const isRealProduct = (item.type === 'product' || item.type === 'simple' || item.type === 'claim_item' || !item.type) && 
        itemId && !itemId.startsWith('free-item-') && !itemId.startsWith('unmapped_');
      
      if (isRealProduct) {
        let entry = prodStockCache.get(itemId);
        if (!entry) {
          try {
            const prodRef = getDocRef('products', itemId);
            const prodSnap = await getDoc(prodRef);
            if (prodSnap.exists()) {
              const prodData = prodSnap.data();
              entry = {
                ref: prodRef,
                prodData,
                stockByBranch: { ...(prodData?.stock_by_branch || {}) }
              };
              prodStockCache.set(itemId, entry);
            }
          } catch (e) {
            console.warn('Error fetching product for stock restoration:', itemId, e);
          }
        }

        if (entry) {
          const qty = Number(item.qty) || 1;
          const curTarget = entry.stockByBranch[targetBranch] !== undefined
            ? Number(entry.stockByBranch[targetBranch]) || 0
            : getBranchStock(entry.prodData, targetBranch);

          if (isOwnerPurchase) {
            // ยกเลิกบิลสั่งซื้อเข้าคลังหลัก -> หักสต๊อกที่เพิ่มเข้าไปออก
            entry.stockByBranch[targetBranch] = Math.max(0, curTarget - qty);
          } else if (isBranchReq) {
            // ยกเลิกบิลเบิกโอนสาขา -> หักจากสาขาปลายทาง และคืนเข้าสาขาเฉวง
            entry.stockByBranch[targetBranch] = Math.max(0, curTarget - qty);
            const curMain = entry.stockByBranch['เฉวง'] !== undefined
              ? Number(entry.stockByBranch['เฉวง']) || 0
              : getBranchStock(entry.prodData, 'เฉวง');
            entry.stockByBranch['เฉวง'] = curMain + qty;
          } else {
            // ยกเลิกบิลขาย/เบิกปกติ -> คืนสต๊อกสินค้าเข้าสาขา
            entry.stockByBranch[targetBranch] = curTarget + qty;
            restoredStockCount += qty;
          }

          // เพิ่ม log คืนสต็อกใน inventory_logs
          try {
            const invLogRef = doc(getCol('inventory_logs'));
            batch.set(invLogRef, {
              productId: itemId,
              productName: item.name || item.itemName || 'สินค้า',
              type: 'CANCEL_ORDER_RETURN',
              branch: targetBranch,
              diff: qty,
              orderNo: orderNo,
              reason: `${isRefund ? 'คืนเงิน/ยกเลิกบิล' : 'ยกเลิกบิล'} ${orderNo} คืนสต็อกสินค้าเข้าสาขา`,
              createdBy: staffActor,
              createdAt: nowIso
            });
          } catch (e) {
            console.warn('Error creating inventory log:', e);
          }
        }
      }
    }

    // อัปเดตสต็อกสินค้าลง Firestore
    for (const [, entry] of prodStockCache.entries()) {
      const nextTotal = Object.values(entry.stockByBranch).reduce((sum, v) => sum + (Number(v) || 0), 0);
      batch.set(entry.ref, {
        stock_by_branch: entry.stockByBranch,
        "จำนวนคงเหลือ": String(nextTotal)
      }, { merge: true });
    }
  }

  // ─────────────────────────────────────────────────────────
  // 8.5 กรณีพนักงานเลือก "คืนเป็นวงเงินเครดิตสะสมลูกค้า" (credit_wallet)
  // ─────────────────────────────────────────────────────────
  const cleanCustPhone = String(order.customerPhone || order.cleanPhone || '').replace(/\D/g, '');
  const custNameStr = String(order.customerName || 'ลูกค้า').trim();
  if (isRefund && refundMethod === 'credit_wallet' && refundAmount > 0 && cleanCustPhone.length >= 9) {
    // หากบิลเดิมจ่ายด้วยเครดิต ข้อ 5 ได้คืนเครดิตเดิมให้แล้ว จึงสร้างเครดิตใหม่เฉพาะส่วนที่จ่ายด้วยเงินสด/โอน/ออนไลน์
    const nonCreditRefund = Math.max(0, refundAmount - creditPaidInBill);
    if (nonCreditRefund > 0) {
      const creditCourseNo = `ICRF${Date.now().toString().slice(-6)}`;
      const creditCourseRef = doc(getCol('courses'));
      batch.set(creditCourseRef, {
        "เบอร์โทร": String(order.customerPhone || cleanCustPhone),
        "col_1": String(order.customerPhone || cleanCustPhone),
        "cleanPhone": cleanCustPhone,
        "เลขที่ใบคอส": creditCourseNo,
        "col_2": creditCourseNo,
        "วันที่ซื้อ": dateStrTh,
        "col_3": dateStrTh,
        "ผู้ซื้อคอส": custNameStr,
        "col_9": custNameStr,
        "ชื่อคอส": `วงเงินเครดิตคืนเงิน (บิล #${orderNo})`,
        "col_8": `วงเงินเครดิตคืนเงิน (บิล #${orderNo})`,
        "สาขาที่ซื้อ": targetBranch,
        "ราคา": "0",
        "col_13": "0",
        "เครดิตที่ได้รับ": String(nonCreditRefund),
        "col_14": String(nonCreditRefund),
        "จำนวนครั้งที่ได้": "1",
        "col_10": "1",
        "col_4": "1",
        "ยอดค้างชำระ": "0",
        "ยอดชำระแล้วทั้งหมด": "0",
        "ครั้งที่ใช้": "0",
        "col_5": "0",
        "ครั้งที่เหลือดิบ": "1",
        "col_33": "1",
        "สถานะ": "ยังคงเหลือ",
        "col_6": "ยังคงเหลือ",
        "ประเภทการชำระ": "คืนเงินเข้าวงเงินเครดิต",
        "รายการที่ได้รับ": refundReason || `คืนเงินจากบิล #${orderNo}`,
        "col_11": refundReason || `คืนเงินจากบิล #${orderNo}`,
        "claimedItems": [],
        "createdAt": nowIso,
        "refundFromOrderNo": orderNo,
        "createdBy": staffActor
      });

      const creditHistRef = doc(getCol('histories'));
      batch.set(creditHistRef, {
        "วันที่": dateStrTh,
        "เวลา": timeStrTh,
        "ชื่อลูกค้า": custNameStr,
        "เบอร์โทร": String(order.customerPhone || cleanCustPhone),
        "cleanPhone": cleanCustPhone,
        "เลขที่ใบคอส": creditCourseNo,
        "อ้างอิง": creditCourseNo,
        "courseId": creditCourseRef.id,
        "ประเภท": "รับเครดิต",
        "col_4": "รับเครดิต",
        "สถานะ": "เรียบร้อย",
        "สินค้า": `คืนเงินเข้าวงเงินเครดิต (บิล #${orderNo})`,
        "ยอดเงิน": String(nonCreditRefund),
        "รายละเอียด": `พนักงาน (${staffActor}) คืนเงินจากบิล #${orderNo} เป็นวงเงินเครดิต${refundReason ? ` (${refundReason})` : ''}`,
        "สาขา": targetBranch,
        "transactionType": "credit_refund",
        "isCreditRefund": true,
        "refundFromOrderNo": orderNo,
        "createdAt": nowIso
      });
    }
  }

  // ─────────────────────────────────────────────────────────
  // 9. ยกเลิกรายการค่ามือบริการ (DF) และทิปใน service_logs
  // ─────────────────────────────────────────────────────────
  if (orderNo) {
    try {
      const srvLogsQuery1 = query(getCol('service_logs'), where('note', '==', `POS: ${orderNo}`));
      const srvLogsQuery2 = query(getCol('service_logs'), where('note', '==', `ทิปโอนจากบิล POS: ${orderNo}`));
      const [srvSnap1, srvSnap2] = await Promise.all([getDocs(srvLogsQuery1), getDocs(srvLogsQuery2)]);
      [...srvSnap1.docs, ...srvSnap2.docs].forEach(docSnap => {
        batch.update(getDocRef('service_logs', docSnap.id), {
          "สถานะ": "ยกเลิก",
          status: "ยกเลิก",
          isCancelled: true,
          cancelledAt: nowIso
        });
      });
    } catch (srvErr) {
      console.warn("Could not cancel linked service logs:", srvErr);
    }
  }

  // ─────────────────────────────────────────────────────────
  // 10. ยกเลิกการจองเตียงที่เปิดไว้ในบิลนี้
  // ─────────────────────────────────────────────────────────
  try {
    if (order.customerPhone) {
      const cleanPhone = String(order.customerPhone).replace(/\D/g, '');
      const bQuery = query(getCol('bookings'), where('status', '==', 'กำลังใช้บริการ'));
      const bSnap = await getDocs(bQuery);
      bSnap.docs.forEach(d => {
        const bData = d.data();
        const bPhone = String(bData.customerPhone || bData.phone || '').replace(/\D/g, '');
        if (bPhone && bPhone === cleanPhone && (bData.isWalkIn || bData.courseId || bData.courseRef)) {
          batch.update(getDocRef('bookings', d.id), {
            status: 'ยกเลิก',
            isCancelled: true,
            cancelledAt: nowIso
          });
        }
      });
    }
  } catch (bErr) {
    console.warn("Could not cancel linked booking bed:", bErr);
  }

  // ─────────────────────────────────────────────────────────
  // 11. คืนสิทธิ์คูปอง (ถ้ามีการใช้คูปองในบิลนี้)
  // ─────────────────────────────────────────────────────────
  if (order.appliedVoucherId) {
    try {
      batch.set(getDocRef('coupons', order.appliedVoucherId), { 
        isUsed: false, 
        usedAt: null 
      }, { merge: true });
    } catch (e) {
      console.warn('Error resetting coupon:', e);
    }
  }

  // ─────────────────────────────────────────────────────────
  // 11.5 ยกเลิกสัญญาแบ่งจ่ายตรงกับร้าน (store_installments) ที่ผูกกับบิลนี้ (ถ้ามี)
  // ─────────────────────────────────────────────────────────
  try {
    const bnplQueries = [];
    if (order.id) bnplQueries.push(getDocs(query(getCol('store_installments'), where('orderId', '==', order.id))));
    if (orderNo) bnplQueries.push(getDocs(query(getCol('store_installments'), where('orderNo', '==', orderNo))));
    if (bnplQueries.length > 0) {
      const snaps = await Promise.all(bnplQueries);
      const seenBnpl = new Set();
      snaps.forEach(snap => {
        snap.docs.forEach(d => {
          if (!seenBnpl.has(d.id) && d.data()?.status !== 'cancelled') {
            seenBnpl.add(d.id);
            batch.update(getDocRef('store_installments', d.id), {
              status: 'cancelled',
              remainingAmount: 0,
              cancelledAt: nowIso,
              cancelledBy: staffActor,
            });
          }
        });
      });
    }
  } catch (bnplErr) {
    console.warn('Could not cancel linked store_installments:', bnplErr);
  }

  // ─────────────────────────────────────────────────────────
  // 12. Commit All Changes to Firestore
  // ─────────────────────────────────────────────────────────
  await batch.commit();

  // ─────────────────────────────────────────────────────────
  // 13. ส่งการแจ้งเตือน LINE สำหรับการยกเลิกบิล / คืนเงินให้ลูกค้า
  // ─────────────────────────────────────────────────────────
  try {
    let targetLineUid = order.lineUid || '';
    if (!targetLineUid && cleanCustPhone.length >= 9) {
      const custSnap = await getDocs(getCol('customers'));
      const targetCustomer = custSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .find(c => String(c.computedPhone || c["เบอร์โทร"] || c.col_3 || '').replace(/\D/g, '') === cleanCustPhone);
      if (targetCustomer?.lineUid) targetLineUid = targetCustomer.lineUid;
    }
    if (targetLineUid && !String(targetLineUid).includes('mock')) {
      await sendOrderLineNotification(order, finalOrderStatus, targetLineUid, {
        refundAmount,
        refundMethodLabel: REFUND_METHOD_LABELS[refundMethod] || refundMethod,
        refundReason: refundReason || refundNote
      });
    }
  } catch (err) {
    console.warn("Failed to send LINE cancel/refund notification:", err);
  }

  return {
    success: true,
    orderNo,
    restoredCoursesCount,
    restoredStockCount,
    isRefund,
    refundAmount,
    refundMethod,
    omiseRefundId,
    ishipCancelResult
  };
}

