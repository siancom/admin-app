import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Scissors,
  Layers,
  Bed,
  ShoppingCart,
  Check,
  Minus,
  Plus,
  Receipt,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { db, getCol } from '../config/firebase';
import { addDoc, doc, updateDoc } from 'firebase/firestore';
import { parseNumber } from '../utils/parse';

/**
 * ✂️🔀 BedBillSplitMergeModal
 * โมดัลกลางสำหรับ "แยกบิล (Split)" และ "รวมบิล (Merge)" ของบิลพักบนเตียง (POS_Parked)
 * ใช้ร่วมกันทั้งบนแบนเนอร์หน้านัดหมาย (BookingsBedBanner) และหน้าจัดการเตียงใน POS (RoomManagementBoard)
 */
export default function BedBillSplitMergeModal({
  mode, // 'split' | 'merge' | null
  sourceOrder = null, // สำหรับ mode === 'split'
  parkedOrders = [], // รายการบิลพักวันนี้ของสาขานี้ทั้งหมด
  allBedKeys = ['1', '2', '3', '4'],
  branch = 'เฉวง',
  onClose,
  onPullOrderToPos, // (order) => void
}) {
  const [isSaving, setIsSaving] = useState(false);

  // --- SPLIT STATE ---
  const [splitQtyMap, setSplitQtyMap] = useState({});
  const [splitTargetMode, setSplitTargetMode] = useState('pos'); // 'pos' | 'bed'
  const [splitTargetBed, setSplitTargetBed] = useState('');

  // --- MERGE STATE ---
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [mergeTargetBed, setMergeTargetBed] = useState('');
  const [mergeThenPullPos, setMergeThenPullPos] = useState(true);

  const occupiedBedSet = useMemo(() => {
    const s = new Set();
    parkedOrders.forEach((o) => {
      if (o?.bedNumber) s.add(String(o.bedNumber).trim());
    });
    return s;
  }, [parkedOrders]);

  useEffect(() => {
    if (mode === 'split' && sourceOrder) {
      setSplitQtyMap({});
      setSplitTargetMode('pos');
      const freeBed = allBedKeys.find(
        (k) => k !== String(sourceOrder.bedNumber || '').trim() && !occupiedBedSet.has(k)
      );
      const otherBed = allBedKeys.find((k) => k !== String(sourceOrder.bedNumber || '').trim());
      setSplitTargetBed(freeBed || otherBed || '1');
    } else if (mode === 'merge') {
      // Pre-select first 2 parked orders (unique per bed)
      const initialIds = parkedOrders.slice(0, 2).map((o) => o.id);
      setSelectedOrderIds(initialIds);
      setMergeTargetBed(String(parkedOrders[0]?.bedNumber || '1'));
      setMergeThenPullPos(true);
    }
  }, [mode, sourceOrder, parkedOrders, allBedKeys, occupiedBedSet]);

  // Compute Split breakdown
  const splitSummary = useMemo(() => {
    const items = Array.isArray(sourceOrder?.cartItems) ? sourceOrder.cartItems : [];
    const splitItems = [];
    const remainItems = [];
    let splitTotal = 0;
    let remainTotal = 0;
    let totalUnits = 0;
    let splitUnits = 0;

    items.forEach((it, idx) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const unitPrice = parseNumber(it.price || 0);
      const chosen = Math.min(qty, Math.max(0, Number(splitQtyMap[idx]) || 0));
      const left = qty - chosen;

      totalUnits += qty;
      splitUnits += chosen;

      if (chosen > 0) {
        splitItems.push({ ...it, qty: chosen });
        splitTotal += unitPrice * chosen;
      }
      if (left > 0) {
        remainItems.push({ ...it, qty: left });
        remainTotal += unitPrice * left;
      }
    });

    return {
      items,
      splitItems,
      remainItems,
      splitTotal,
      remainTotal,
      totalUnits,
      splitUnits,
      canSubmit: splitUnits > 0 && splitUnits < totalUnits,
    };
  }, [sourceOrder, splitQtyMap]);

  // Compute Merge breakdown
  const mergeSummary = useMemo(() => {
    const chosen = parkedOrders.filter((o) => selectedOrderIds.includes(o.id));
    const combinedItems = chosen.flatMap((o) => (Array.isArray(o.cartItems) ? o.cartItems : []));
    const totalPrice = chosen.reduce((s, o) => s + parseNumber(o.price || 0), 0);
    const totalDiscount = chosen.reduce((s, o) => s + parseNumber(o.discount || 0), 0);
    return {
      chosen,
      combinedItems,
      totalPrice,
      totalDiscount,
      canSubmit: chosen.length >= 2,
    };
  }, [parkedOrders, selectedOrderIds]);

  if (!mode) return null;

  const handleConfirmSplit = async () => {
    if (!sourceOrder || !splitSummary.canSubmit) return;
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const origDiscount = parseNumber(sourceOrder.discount || 0);
      const totalGross = splitSummary.splitTotal + splitSummary.remainTotal;
      const splitDiscount =
        origDiscount > 0 && totalGross > 0
          ? Math.round((origDiscount * splitSummary.splitTotal) / totalGross)
          : 0;
      const remainDiscount = Math.max(0, origDiscount - splitDiscount);

      // 1. Update original parked order with remaining items
      const remainPrice = Math.max(0, splitSummary.remainTotal - remainDiscount);
      await updateDoc(doc(db, 'orders', sourceOrder.id), {
        cartItems: splitSummary.remainItems,
        price: remainPrice,
        discount: remainDiscount,
        courseName: splitSummary.remainItems.map((i) => `${i.name} x${i.qty}`).join(', '),
        updatedAt: nowIso,
      });

      // 2. Create new parked order for split-out items
      const splitPrice = Math.max(0, splitSummary.splitTotal - splitDiscount);
      const targetBedNum =
        splitTargetMode === 'bed' ? String(splitTargetBed || '1') : String(sourceOrder.bedNumber || '1');
      const orderNo = `BED-${Date.now().toString().slice(-6)}`;

      const newOrderData = {
        orderNo,
        customerName: sourceOrder.customerName || 'ลูกค้าทั่วไป',
        customerPhone: sourceOrder.customerPhone || '',
        bedNumber: targetBedNum,
        branch: sourceOrder.branch || branch || 'เฉวง',
        source: 'POS_Parked',
        status: 'รอชำระเงิน',
        price: splitPrice,
        discount: splitDiscount,
        totalCost: 0,
        paymentMethod: 'โอนเงิน',
        cartItems: splitSummary.splitItems,
        createdAt: nowIso,
        courseName: splitSummary.splitItems.map((i) => `${i.name} x${i.qty}`).join(', '),
        splitFromOrderId: sourceOrder.id,
      };

      const docRef = await addDoc(getCol('orders'), newOrderData);
      const createdOrder = { id: docRef.id, ...newOrderData };

      onClose();
      if (splitTargetMode === 'pos' && onPullOrderToPos) {
        onPullOrderToPos(createdOrder);
      }
    } catch (err) {
      console.error('Split bill error:', err);
      alert('เกิดข้อผิดพลาดในการแยกบิล กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmMerge = async () => {
    if (!mergeSummary.canSubmit) return;
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const targetBedStr = String(mergeTargetBed || mergeSummary.chosen[0]?.bedNumber || '1');
      const primaryOrder =
        mergeSummary.chosen.find((o) => String(o.bedNumber || '').trim() === targetBedStr) ||
        mergeSummary.chosen[0];
      const otherOrders = mergeSummary.chosen.filter((o) => o.id !== primaryOrder.id);

      const uniqueNames = Array.from(
        new Set(
          mergeSummary.chosen
            .map((o) => String(o.customerName || '').trim())
            .filter((n) => n && n !== 'ลูกค้าทั่วไป')
        )
      );
      const mergedCustomerName = uniqueNames.length > 0 ? uniqueNames.join(' + ') : 'ลูกค้าทั่วไป';
      const firstPhone =
        mergeSummary.chosen.find((o) => String(o.customerPhone || '').trim())?.customerPhone || '';

      const mergedPayload = {
        cartItems: mergeSummary.combinedItems,
        price: mergeSummary.totalPrice,
        discount: mergeSummary.totalDiscount,
        courseName: mergeSummary.combinedItems.map((i) => `${i.name} x${i.qty || 1}`).join(', '),
        customerName: mergedCustomerName,
        customerPhone: firstPhone,
        bedNumber: targetBedStr,
        updatedAt: nowIso,
      };

      await updateDoc(doc(db, 'orders', primaryOrder.id), mergedPayload);

      await Promise.all(
        otherOrders.map((o) =>
          updateDoc(doc(db, 'orders', o.id), {
            status: 'ยกเลิก',
            isCancelled: true,
            cancelledAt: nowIso,
            cancelReason: `รวมบิลเข้าเตียง ${targetBedStr}`,
            mergedIntoOrderId: primaryOrder.id,
            bedNumber: null,
          })
        )
      );

      const mergedOrder = { ...primaryOrder, ...mergedPayload };
      onClose();
      if (mergeThenPullPos && onPullOrderToPos) {
        onPullOrderToPos(mergedOrder);
      }
    } catch (err) {
      console.error('Merge bill error:', err);
      alert('เกิดข้อผิดพลาดในการรวมบิล กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 flex items-center justify-between text-white ${
            mode === 'split'
              ? 'bg-gradient-to-r from-amber-500 to-orange-500'
              : 'bg-gradient-to-r from-indigo-600 to-violet-600'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center">
              {mode === 'split' ? <Scissors size={20} /> : <Layers size={20} />}
            </div>
            <div>
              <h3 className="text-base font-black leading-tight">
                {mode === 'split'
                  ? `แยกบิล • เตียง ${sourceOrder?.bedNumber || '-'}`
                  : 'รวมบิลหลายเตียงเป็นบิลเดียว'}
              </h3>
              <p className="text-xs font-semibold text-white/85">
                {mode === 'split'
                  ? 'เลือกรายการที่ต้องการแยกออกไปคิดเงินหรือย้ายไปอีกเตียง'
                  : 'เลือกเตียงที่ต้องการรวมรายการเพื่อชำระเงินพร้อมกัน'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {mode === 'split' ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-700">
                    เลือกรายการที่จะแยกออก ({splitSummary.splitUnits} / {splitSummary.totalUnits} ชิ้น)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSplitQtyMap({})}
                    className="text-[11px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    ล้างการเลือก
                  </button>
                </div>

                <div className="space-y-2">
                  {splitSummary.items.map((it, idx) => {
                    const maxQty = Math.max(1, Number(it.qty) || 1);
                    const chosen = Math.min(maxQty, Math.max(0, Number(splitQtyMap[idx]) || 0));
                    const unitPrice = parseNumber(it.price || 0);
                    return (
                      <div
                        key={idx}
                        className={`p-3 rounded-2xl border transition-all flex items-center justify-between gap-2 ${
                          chosen > 0
                            ? 'bg-amber-50/80 border-amber-300 shadow-2xs'
                            : 'bg-slate-50/80 border-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-black text-slate-800 truncate">{it.name}</div>
                          <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                            ฿{unitPrice.toLocaleString()} × {maxQty} ชิ้น
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setSplitQtyMap((prev) => ({ ...prev, [idx]: Math.max(0, chosen - 1) }))
                            }
                            disabled={chosen <= 0}
                            className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center text-slate-700 cursor-pointer"
                          >
                            <Minus size={13} />
                          </button>
                          <span className="w-7 text-center text-xs font-black text-amber-800">
                            {chosen}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSplitQtyMap((prev) => ({ ...prev, [idx]: Math.min(maxQty, chosen + 1) }))
                            }
                            disabled={chosen >= maxQty}
                            className="w-7 h-7 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Split Destination */}
              <div className="space-y-2">
                <span className="text-xs font-black text-slate-700 block">ปลายทางของบิลที่แยกออก</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSplitTargetMode('pos')}
                    className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                      splitTargetMode === 'pos'
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5">
                      <ShoppingCart size={14} /> คิดเงิน POS ทันที
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">ดึงรายการที่แยกไปหน้า POS เลย</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitTargetMode('bed')}
                    className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                      splitTargetMode === 'bed'
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1.5">
                      <Bed size={14} /> ย้ายไปพักอีกเตียง
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">สร้างบิลพักใหม่บนเตียงอื่น</div>
                  </button>
                </div>

                {splitTargetMode === 'bed' && (
                  <div className="pt-1">
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">เลือกเตียงปลายทาง</label>
                    <select
                      value={splitTargetBed}
                      onChange={(e) => setSplitTargetBed(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-800 outline-none focus:border-amber-400"
                    >
                      {allBedKeys
                        .filter((k) => k !== String(sourceOrder?.bedNumber || '').trim())
                        .map((k) => (
                          <option key={k} value={k}>
                            เตียง {k} {occupiedBedSet.has(k) ? '(มีบิลพักอยู่)' : '(ว่าง)'}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Split Summary */}
              <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 block">
                    คงไว้เตียง {sourceOrder?.bedNumber || '-'}
                  </span>
                  <span className="font-black text-slate-800">
                    ฿{splitSummary.remainTotal.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-500 ml-1">
                    ({splitSummary.totalUnits - splitSummary.splitUnits} ชิ้น)
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-amber-600 block">บิลใหม่ที่แยกออก</span>
                  <span className="font-black text-amber-700">
                    ฿{splitSummary.splitTotal.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-amber-600 ml-1">({splitSummary.splitUnits} ชิ้น)</span>
                </div>
              </div>
              {splitSummary.splitUnits === splitSummary.totalUnits && splitSummary.totalUnits > 0 && (
                <p className="text-[11px] font-bold text-rose-600 text-center">
                  ⚠️ ต้องเหลืออย่างน้อย 1 ชิ้นในบิลเดิม (หากต้องการคิดเงินทั้งหมด ให้กด &quot;ดึงบิลเข้า POS&quot;)
                </p>
              )}
            </>
          ) : (
            <>
              {/* MERGE MODE */}
              {parkedOrders.length < 2 ? (
                <div className="text-center py-8 text-sm font-bold text-slate-400">
                  ต้องมีบิลพักอย่างน้อย 2 เตียงขึ้นไปจึงจะสามารถรวมบิลได้
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <span className="text-xs font-black text-slate-700 block">
                      เลือกเตียงที่ต้องการรวมบิล (เลือกแล้ว {mergeSummary.chosen.length} บิล)
                    </span>
                    {parkedOrders.map((ord) => {
                      const checked = selectedOrderIds.includes(ord.id);
                      const itemCount = Array.isArray(ord.cartItems)
                        ? ord.cartItems.reduce((s, i) => s + (Number(i.qty) || 1), 0)
                        : 0;
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => {
                            setSelectedOrderIds((prev) =>
                              prev.includes(ord.id) ? prev.filter((id) => id !== ord.id) : [...prev, ord.id]
                            );
                          }}
                          className={`w-full p-3 rounded-2xl border-2 text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50/80 shadow-2xs'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {checked && <Check size={13} strokeWidth={3} />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px]">
                                  เตียง {ord.bedNumber || '-'}
                                </span>
                                <span className="truncate">{ord.customerName || 'ลูกค้าทั่วไป'}</span>
                              </div>
                              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">
                                {ord.courseName || `${itemCount} รายการ`}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-black text-indigo-700">
                              ฿{parseNumber(ord.price || 0).toLocaleString()}
                            </div>
                            <div className="text-[10px] font-bold text-slate-400">{itemCount} ชิ้น</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Destination Bed & Pull to POS option */}
                  {mergeSummary.chosen.length >= 2 && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="text-xs font-black text-slate-700 block mb-1">
                          รวมไว้ที่เตียงหลัก
                        </label>
                        <select
                          value={mergeTargetBed}
                          onChange={(e) => setMergeTargetBed(e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-800 outline-none focus:border-indigo-400"
                        >
                          {mergeSummary.chosen.map((o) => (
                            <option key={o.id} value={String(o.bedNumber || '1')}>
                              เตียง {o.bedNumber || '-'} ({o.customerName || 'ลูกค้าทั่วไป'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mergeThenPullPos}
                          onChange={(e) => setMergeThenPullPos(e.target.checked)}
                          className="w-4 h-4 accent-indigo-600 rounded"
                        />
                        <span className="text-xs font-black text-indigo-900">
                          รวมบิลเสร็จแล้วดึงเข้าหน้า POS คิดเงินทันที
                        </span>
                      </label>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-600 flex items-center gap-1.5">
                          <Receipt size={14} className="text-indigo-500" />
                          ยอดรวมหลังรวมบิล ({mergeSummary.combinedItems.length} รายการ)
                        </span>
                        <span className="text-base font-black text-indigo-700">
                          ฿{mergeSummary.totalPrice.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={isSaving || (mode === 'split' ? !splitSummary.canSubmit : !mergeSummary.canSubmit)}
            onClick={mode === 'split' ? handleConfirmSplit : handleConfirmMerge}
            className={`flex-1 py-2.5 rounded-xl text-white text-sm font-black shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
              mode === 'split'
                ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600'
                : 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700'
            }`}
          >
            {isSaving ? (
              <>
                <Loader2 size={16} className="animate-spin" /> กำลังดำเนินการ...
              </>
            ) : mode === 'split' ? (
              <>
                <Scissors size={16} /> ยืนยันแยกบิล <ArrowRight size={15} />
              </>
            ) : (
              <>
                <Layers size={16} /> ยืนยันรวมบิล ({mergeSummary.chosen.length} บิล)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

