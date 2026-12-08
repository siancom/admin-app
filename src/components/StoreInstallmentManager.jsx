import React, { useState, useEffect, useMemo } from 'react';
import {
  CreditCard,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Eye,
  X,
  Send,
  Wallet,
  Calendar,
  Phone,
  Ban,
  Check,
  Loader2,
} from 'lucide-react';
import { collection, onSnapshot, doc, getDoc, updateDoc, query, orderBy } from 'firebase/firestore';
import { db } from '../config/firebase';
import { sendLinePushMessage } from '../utils/lineUtils';
import { iShipAPI } from '../utils/iShipAPI';

const getTodayIso = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatThDate = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

export default function StoreInstallmentManager({ showToast, activeStaff }) {
  const [contracts, setContracts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all | pending_verify | overdue | active | completed
  const [searchTerm, setSearchTerm] = useState('');
  const [previewSlip, setPreviewSlip] = useState(null);
  const [busyKey, setBusyKey] = useState('');

  useEffect(() => {
    const q = query(collection(db, 'store_installments'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setContracts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error('store_installments listener error:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const todayIso = getTodayIso();

  const enriched = useMemo(() => {
    return contracts.map((c) => {
      const list = Array.isArray(c.installments) ? c.installments : [];
      const hasPendingVerify = list.some((i) => i.status === 'pending_verify');
      const hasOverdue =
        c.status !== 'completed' &&
        c.status !== 'cancelled' &&
        list.some((i) => i.status === 'unpaid' && i.dueDate && i.dueDate < todayIso);
      const paidCount = list.filter((i) => i.status === 'paid').length;
      const nextUnpaid = list.find((i) => i.status === 'unpaid' || i.status === 'pending_verify') || null;
      return { ...c, hasPendingVerify, hasOverdue, paidCount, nextUnpaid };
    });
  }, [contracts, todayIso]);

  const stats = useMemo(() => {
    const activeList = enriched.filter((c) => c.status !== 'completed' && c.status !== 'cancelled');
    const totalRemaining = activeList.reduce((s, c) => s + Number(c.remainingAmount || 0), 0);
    const pendingVerifyCount = activeList.filter((c) => c.hasPendingVerify).length;
    const overdueCount = activeList.filter((c) => c.hasOverdue).length;
    return {
      activeCount: activeList.length,
      totalRemaining,
      pendingVerifyCount,
      overdueCount,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enriched.filter((c) => {
      if (filter === 'pending_verify' && !c.hasPendingVerify) return false;
      if (filter === 'overdue' && !c.hasOverdue) return false;
      if (filter === 'active' && (c.status === 'completed' || c.status === 'cancelled')) return false;
      if (filter === 'completed' && c.status !== 'completed') return false;
      if (!q) return true;
      return (
        String(c.customerName || '').toLowerCase().includes(q) ||
        String(c.customerPhone || '').includes(q) ||
        String(c.orderNo || '').toLowerCase().includes(q) ||
        String(c.itemsSummary || '').toLowerCase().includes(q)
      );
    });
  }, [enriched, filter, searchTerm]);

  const handleApproveInstallment = async (contract, instNo, payChannel = 'โอนเงิน') => {
    const key = `${contract.id}_${instNo}`;
    setBusyKey(key);
    try {
      const nowIso = new Date().toISOString();
      const nextList = (contract.installments || []).map((it) => {
        if (it.no !== instNo) return it;
        return {
          ...it,
          status: 'paid',
          paidAt: nowIso,
          paidChannel: payChannel,
          approvedBy: activeStaff?.name || 'แอดมิน',
        };
      });
      const paidAmount = nextList
        .filter((i) => i.status === 'paid')
        .reduce((s, i) => s + Number(i.amount || 0), 0);
      const totalAmount = Number(contract.totalAmount || 0);
      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const allPaid = nextList.every((i) => i.status === 'paid');
      const nextStatus = allPaid ? 'completed' : 'active';

      await updateDoc(doc(db, 'store_installments', contract.id), {
        installments: nextList,
        paidAmount,
        remainingAmount,
        status: nextStatus,
        updatedAt: nowIso,
      });

      // Notify customer via LINE if lineUid exists
      if (contract.lineUid && !String(contract.lineUid).includes('mock')) {
        const msg = allPaid
          ? `✅ Iris Clinic ได้รับยอดชำระงวดที่ ${instNo}/${contract.termsCount} (บิล #${contract.orderNo}) เรียบร้อยแล้วค่ะ\n🎉 ปิดยอดแบ่งจ่ายครบทั้งหมดแล้ว ขอบคุณที่ใช้บริการค่ะ 💚`
          : `✅ Iris Clinic ยืนยันรับยอดแบ่งจ่ายงวดที่ ${instNo}/${contract.termsCount} (บิล #${contract.orderNo}) จำนวน ฿${Number(
              nextList.find((x) => x.no === instNo)?.amount || 0
            ).toLocaleString()} เรียบร้อยแล้วค่ะ\nยอดคงเหลือ ฿${remainingAmount.toLocaleString()} 💚`;
        sendLinePushMessage(contract.lineUid, msg).catch(() => {});
      }

      showToast?.(
        allPaid
          ? `อนุมัติงวดที่ ${instNo} และปิดยอดบิล #${contract.orderNo} เรียบร้อย!`
          : `อนุมัติรับชำระงวดที่ ${instNo} (บิล #${contract.orderNo}) แล้ว`,
        'success'
      );
    } catch (err) {
      showToast?.('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleRejectSlip = async (contract, instNo) => {
    if (!window.confirm(`ปฏิเสธสลิปงวดที่ ${instNo} ของบิล #${contract.orderNo} และให้ลูกค้าส่งใหม่?`)) return;
    setBusyKey(`${contract.id}_${instNo}_rej`);
    try {
      const nextList = (contract.installments || []).map((it) =>
        it.no === instNo ? { ...it, status: 'unpaid', slipImage: '', rejectedAt: new Date().toISOString() } : it
      );
      await updateDoc(doc(db, 'store_installments', contract.id), {
        installments: nextList,
        updatedAt: new Date().toISOString(),
      });
      if (contract.lineUid && !String(contract.lineUid).includes('mock')) {
        sendLinePushMessage(
          contract.lineUid,
          `⚠️ สลิปแบ่งจ่ายงวดที่ ${instNo} (บิล #${contract.orderNo}) ไม่ถูกต้องหรือไม่ชัดเจน กรุณาตรวจสอบและแนบสลิปใหม่อีกครั้งนะคะ`
        ).catch(() => {});
      }
      showToast?.('ปฏิเสธสลิปและแจ้งลูกค้าแล้ว', 'info');
    } catch (err) {
      showToast?.('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleSendReminder = async (contract) => {
    if (!contract.lineUid || String(contract.lineUid).includes('mock')) {
      showToast?.('ลูกค้ารายนี้ยังไม่ได้ผูก LINE UID', 'error');
      return;
    }
    const nextInst = contract.nextUnpaid;
    if (!nextInst) return;
    setBusyKey(`${contract.id}_rem`);
    try {
      const msg = `🔔 แจ้งเตือนครบกำหนดแบ่งจ่าย Iris Clinic\nบิล #${contract.orderNo} (${contract.itemsSummary || 'สินค้า/บริการ'})\nงวดที่ ${nextInst.no}/${contract.termsCount}: ยอด ฿${Number(nextInst.amount || 0).toLocaleString()}\nครบกำหนด: ${formatThDate(nextInst.dueDate)}\n\nสามารถกดชำระและแนบสลิปผ่านเมนู "ตารางผ่อนชำระ" ใน LINE คลินิกได้เลยค่ะ 💚`;
      await sendLinePushMessage(contract.lineUid, msg);
      showToast?.(`ส่งแจ้งเตือนเข้า LINE คุณ ${contract.customerName} เรียบร้อย`, 'success');
    } catch (err) {
      showToast?.('ส่งแจ้งเตือนไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleCancelContract = async (contract) => {
    if (!window.confirm(`ยืนยันยกเลิกสัญญาแบ่งจ่าย #${contract.orderNo} (คืนวงเงินให้ลูกค้า และยกเลิกขนส่ง iShip หากมีการจองไว้)?`)) return;
    setBusyKey(`${contract.id}_cancel`);
    try {
      const nowIso = new Date().toISOString();
      let ishipNote = '';
      if (contract.orderId) {
        try {
          const ordRef = doc(db, 'orders', contract.orderId);
          const ordSnap = await getDoc(ordRef);
          if (ordSnap.exists()) {
            const ordData = ordSnap.data() || {};
            const track = String(ordData.trackingNo || '').trim();
            if (track && ordData.ishipCancelStatus !== 'cancelled') {
              try {
                const cancelRes = await iShipAPI.cancelOrder(track);
                const ok = Boolean(cancelRes && cancelRes.status !== false);
                await updateDoc(ordRef, {
                  ishipCancelStatus: ok ? 'cancelled' : 'failed',
                  ishipCancelledAt: ok ? nowIso : null,
                  ishipCancelMessage: cancelRes?.message || cancelRes?.msg || '',
                  updatedAt: nowIso,
                });
                ishipNote = ok
                  ? ` • 🚚 ยกเลิกพัสดุ iShip (${track}) แล้ว`
                  : ` • ⚠️ ยกเลิกพัสดุ iShip (${track}) ไม่สำเร็จ: ${cancelRes?.message || 'ตรวจสอบใน iShip'}`;
              } catch (ishipErr) {
                ishipNote = ` • ⚠️ ยกเลิกพัสดุ iShip (${track}) ไม่สำเร็จ: ${ishipErr.message}`;
              }
            }
          }
        } catch (ordErr) {
          console.warn('Could not check linked order for iShip cancel:', ordErr);
        }
      }
      await updateDoc(doc(db, 'store_installments', contract.id), {
        status: 'cancelled',
        remainingAmount: 0,
        cancelledAt: nowIso,
        cancelledBy: activeStaff?.name || 'แอดมิน',
      });
      showToast?.(`ยกเลิกสัญญาแบ่งจ่ายแล้ว${ishipNote}`, 'info');
    } catch (err) {
      showToast?.('ยกเลิกไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-md">
            <CreditCard size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800">ระบบแบ่งจ่ายตรงกับร้าน (Store BNPL)</h2>
            <p className="text-xs text-slate-500">
              ติดตามยอดค้างชำระ ตรวจสอบสลิปงวด อนุมัติรับยอด และแจ้งเตือนลูกค้าเข้า LINE อัตโนมัติ
            </p>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-gradient-to-br from-indigo-600 to-purple-600 text-white rounded-2xl p-4 shadow-sm">
          <div className="text-[11px] font-bold text-indigo-100">ยอดค้างรับทั้งหมด</div>
          <div className="text-2xl font-black mt-1">฿{stats.totalRemaining.toLocaleString()}</div>
          <div className="text-[10px] text-indigo-100 mt-0.5">{stats.activeCount} สัญญาที่กำลังผ่อน</div>
        </div>
        <button
          type="button"
          onClick={() => setFilter(filter === 'pending_verify' ? 'all' : 'pending_verify')}
          className={`text-left rounded-2xl p-4 border transition cursor-pointer ${
            filter === 'pending_verify'
              ? 'bg-amber-500 text-white border-amber-500 shadow-md'
              : 'bg-white border-amber-200 hover:border-amber-400'
          }`}
        >
          <div className={`text-[11px] font-bold ${filter === 'pending_verify' ? 'text-amber-50' : 'text-amber-700'}`}>
            ⏳ รอตรวจสลิปงวด
          </div>
          <div className={`text-2xl font-black mt-1 ${filter === 'pending_verify' ? 'text-white' : 'text-amber-600'}`}>
            {stats.pendingVerifyCount}
          </div>
          <div className={`text-[10px] mt-0.5 ${filter === 'pending_verify' ? 'text-amber-100' : 'text-slate-400'}`}>
            แตะเพื่อกรอง
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFilter(filter === 'overdue' ? 'all' : 'overdue')}
          className={`text-left rounded-2xl p-4 border transition cursor-pointer ${
            filter === 'overdue'
              ? 'bg-rose-600 text-white border-rose-600 shadow-md'
              : 'bg-white border-rose-200 hover:border-rose-400'
          }`}
        >
          <div className={`text-[11px] font-bold ${filter === 'overdue' ? 'text-rose-50' : 'text-rose-700'}`}>
            🚨 ค้างเกินกำหนด
          </div>
          <div className={`text-2xl font-black mt-1 ${filter === 'overdue' ? 'text-white' : 'text-rose-600'}`}>
            {stats.overdueCount}
          </div>
          <div className={`text-[10px] mt-0.5 ${filter === 'overdue' ? 'text-rose-100' : 'text-slate-400'}`}>
            ล็อกวงเงินอัตโนมัติ
          </div>
        </button>
        <button
          type="button"
          onClick={() => setFilter(filter === 'completed' ? 'all' : 'completed')}
          className={`text-left rounded-2xl p-4 border transition cursor-pointer ${
            filter === 'completed'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-md'
              : 'bg-white border-emerald-200 hover:border-emerald-400'
          }`}
        >
          <div className={`text-[11px] font-bold ${filter === 'completed' ? 'text-emerald-50' : 'text-emerald-700'}`}>
            ✅ ปิดยอดครบแล้ว
          </div>
          <div className={`text-2xl font-black mt-1 ${filter === 'completed' ? 'text-white' : 'text-emerald-600'}`}>
            {enriched.filter((c) => c.status === 'completed').length}
          </div>
          <div className={`text-[10px] mt-0.5 ${filter === 'completed' ? 'text-emerald-100' : 'text-slate-400'}`}>
            สัญญาทั้งหมด {enriched.length}
          </div>
        </button>
      </div>

      {/* Filter & Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร, เลขบิล..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto">
          {[
            { id: 'all', label: 'ทั้งหมด' },
            { id: 'pending_verify', label: 'รอตรวจสลิป' },
            { id: 'overdue', label: 'เกินกำหนด' },
            { id: 'active', label: 'กำลังผ่อน' },
            { id: 'completed', label: 'ปิดยอดแล้ว' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                filter === f.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Contract List */}
      {loading ? (
        <div className="py-16 text-center text-xs text-slate-400 font-bold">กำลังโหลดข้อมูลแบ่งจ่าย...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
          <Wallet size={36} className="mx-auto text-slate-300" />
          <div className="text-sm font-bold text-slate-600">ยังไม่มีรายการแบ่งจ่ายในหมวดนี้</div>
          <p className="text-xs text-slate-400">
            เมื่อลูกค้าเลือกชำระแบบ &ldquo;แบ่งจ่ายตรงกับร้าน (0%)&rdquo; ใน LINE LIFF รายการจะแสดงที่นี่ทันที
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((c) => (
            <div
              key={c.id}
              className={`bg-white rounded-2xl border p-4 space-y-3 shadow-2xs ${
                c.hasOverdue
                  ? 'border-rose-300 bg-rose-50/20'
                  : c.hasPendingVerify
                    ? 'border-amber-300 bg-amber-50/20'
                    : 'border-slate-200'
              }`}
            >
              {/* Top Row */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-black text-sm text-slate-900">#{c.orderNo}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-700">
                      ผ่อน {c.termsCount} งวด (จ่ายแล้ว {c.paidCount}/{c.termsCount})
                    </span>
                    {c.hasOverdue && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700">
                        🚨 เกินกำหนด
                      </span>
                    )}
                    {c.hasPendingVerify && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                        ⏳ มีสลิปรอตรวจ
                      </span>
                    )}
                    {c.status === 'completed' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700">
                        ✅ ปิดยอดแล้ว
                      </span>
                    )}
                    {c.status === 'cancelled' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-600">
                        ยกเลิกแล้ว
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-700 mt-1 flex items-center gap-2 flex-wrap">
                    <span>{c.customerName}</span>
                    <span className="text-slate-400 font-mono flex items-center gap-0.5">
                      <Phone size={11} /> {c.customerPhone || '-'}
                    </span>
                    {c.branch && <span className="text-[11px] text-teal-700">สาขา {c.branch}</span>}
                  </div>
                  {c.itemsSummary && <div className="text-[11px] text-slate-500 mt-0.5">{c.itemsSummary}</div>}
                </div>

                <div className="text-right">
                  <div className="text-[10px] font-bold text-slate-400">ยอดค้าง / ยอดรวม</div>
                  <div className="text-base font-black text-indigo-700">
                    ฿{Number(c.remainingAmount || 0).toLocaleString()}{' '}
                    <span className="text-xs font-bold text-slate-400">
                      / ฿{Number(c.totalAmount || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Installments Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(c.installments || []).map((inst) => {
                  const isOverdue = inst.status === 'unpaid' && inst.dueDate && inst.dueDate < todayIso && c.status !== 'cancelled';
                  const isBusy = busyKey.startsWith(`${c.id}_${inst.no}`);
                  return (
                    <div
                      key={inst.no}
                      className={`p-3 rounded-xl border text-xs space-y-2 ${
                        inst.status === 'paid'
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : inst.status === 'pending_verify'
                            ? 'bg-amber-50 border-amber-300'
                            : isOverdue
                              ? 'bg-rose-50 border-rose-300'
                              : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-slate-800">งวดที่ {inst.no}</span>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                            inst.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-700'
                              : inst.status === 'pending_verify'
                                ? 'bg-amber-200 text-amber-900'
                                : isOverdue
                                  ? 'bg-rose-200 text-rose-800'
                                  : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {inst.status === 'paid'
                            ? 'ชำระแล้ว'
                            : inst.status === 'pending_verify'
                              ? 'รอตรวจสลิป'
                              : isOverdue
                                ? 'เกินกำหนด'
                                : 'รอชำระ'}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between">
                        <span className="text-base font-black text-slate-900">
                          ฿{Number(inst.amount || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-500 flex items-center gap-0.5">
                          <Calendar size={10} /> {formatThDate(inst.dueDate)}
                        </span>
                      </div>

                      {c.status !== 'cancelled' && inst.status !== 'paid' && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {inst.slipImage && (
                            <button
                              type="button"
                              onClick={() => setPreviewSlip(inst.slipImage)}
                              className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-amber-800 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye size={11} /> ดูสลิป
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleApproveInstallment(c, inst.no, inst.slipImage ? 'โอนเงิน' : 'รับชำระหน้าร้าน')}
                            className="flex-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                            {inst.status === 'pending_verify' ? 'อนุมัติงวด' : 'รับชำระแล้ว'}
                          </button>
                          {inst.status === 'pending_verify' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectSlip(c, inst.no)}
                              className="px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 text-[10px] font-bold cursor-pointer"
                            >
                              ปฏิเสธ
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Footer Actions */}
              {c.status !== 'completed' && c.status !== 'cancelled' && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-100">
                  {c.nextUnpaid && (
                    <button
                      type="button"
                      disabled={busyKey === `${c.id}_rem`}
                      onClick={() => handleSendReminder(c)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send size={13} /> ส่งแจ้งเตือนงวดเข้า LINE
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyKey === `${c.id}_cancel`}
                    onClick={() => handleCancelContract(c)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Ban size={13} /> ยกเลิกสัญญา
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Slip Preview Modal */}
      {previewSlip && (
        <div
          className="fixed inset-0 z-[9990] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewSlip(null)}
        >
          <div className="relative max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewSlip(null)}
              className="absolute -top-10 right-0 p-2 rounded-full bg-white/20 text-white hover:bg-white/30 cursor-pointer"
            >
              <X size={20} />
            </button>
            <img src={previewSlip} alt="Installment Slip" className="w-full max-h-[82vh] object-contain rounded-2xl bg-white" />
          </div>
        </div>
      )}
    </div>
  );
}

