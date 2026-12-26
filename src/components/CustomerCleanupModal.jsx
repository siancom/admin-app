import React, { useMemo, useState } from 'react';
import { X, Users, Trash2, GitMerge, AlertTriangle, CheckCircle2, Phone, Loader2, Sparkles } from 'lucide-react';
import { doc, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';

function normalizePhoneDigits(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('66') && d.length >= 11) return '0' + d.slice(2);
  return d;
}

export function isEmptyGhostCustomer(c, getCustomerCourses) {
  const digits = normalizePhoneDigits(c?.computedPhone || c?.phone || c?.['เบอร์โทร']);
  const hasValidPhone = digits.length >= 9;
  if (hasValidPhone) return false;
  const courses = (typeof getCustomerCourses === 'function' ? getCustomerCourses(c?.computedPhone) : []) || [];
  const spent = Number(c?.realAccumulatedAmount || 0);
  const points = Number(c?.points || 0);
  const hasLine = Boolean(String(c?.lineUid || c?.lineUserId || '').trim());
  return courses.length === 0 && spent <= 0 && points <= 0 && !hasLine;
}

export default function CustomerCleanupModal({
  isOpen,
  onClose,
  customers = [],
  getCustomerCourses,
  notify,
}) {
  const [tab, setTab] = useState('duplicates'); // 'duplicates' | 'empty'
  const [primaryByPhone, setPrimaryByPhone] = useState({});
  const [selectedEmptyIds, setSelectedEmptyIds] = useState([]);
  const [busyKey, setBusyKey] = useState('');

  // 1. Group customers sharing the same normalized phone (>= 9 digits)
  const duplicateGroups = useMemo(() => {
    const map = new Map();
    for (const c of customers) {
      const digits = normalizePhoneDigits(c.computedPhone || c.phone || c['เบอร์โทร']);
      if (digits.length < 9) continue;
      const key = digits.slice(-9);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    }
    const groups = [];
    for (const [key, list] of map.entries()) {
      if (list.length > 1) {
        const sorted = [...list].sort((a, b) => {
          const scoreA =
            ((getCustomerCourses?.(a.computedPhone) || []).length * 1000) +
            (Number(a.realAccumulatedAmount || 0) > 0 ? 500 : 0) +
            (a.lineUid || a.lineUserId ? 200 : 0) +
            (a.isApproved ? 100 : 0) +
            (a.membershipCardNo ? 50 : 0);
          const scoreB =
            ((getCustomerCourses?.(b.computedPhone) || []).length * 1000) +
            (Number(b.realAccumulatedAmount || 0) > 0 ? 500 : 0) +
            (b.lineUid || b.lineUserId ? 200 : 0) +
            (b.isApproved ? 100 : 0) +
            (b.membershipCardNo ? 50 : 0);
          return scoreB - scoreA;
        });
        groups.push({ phoneKey: key, displayPhone: '0' + key, members: sorted });
      }
    }
    return groups;
  }, [customers, getCustomerCourses]);

  // 2. Empty ghost accounts (no valid phone, 0 courses, ฿0 spent, no LINE)
  const emptyAccounts = useMemo(() => {
    return customers.filter((c) => isEmptyGhostCustomer(c, getCustomerCourses));
  }, [customers, getCustomerCourses]);

  if (!isOpen) return null;

  const handleMergeGroup = async (group) => {
    const primaryId = primaryByPhone[group.phoneKey] || group.members[0]?.id;
    const primary = group.members.find((m) => m.id === primaryId) || group.members[0];
    const duplicates = group.members.filter((m) => m.id !== primary.id);
    if (!primary || duplicates.length === 0) return;

    const ok = window.confirm(
      `ยืนยันรวมบัญชีเบอร์ ${group.displayPhone} (${group.members.length} รายการ) เป็นบัญชีหลัก "${primary.computedName || primary.id}"?\n\nระบบจะรวมแต้ม สิทธิ์ VIP, LINE UID และข้อมูลที่ขาดเข้าบัญชีหลัก แล้วลบบัญชีซ้ำ ${duplicates.length} รายการออกอย่างปลอดภัย`
    );
    if (!ok) return;

    setBusyKey(`merge_${group.phoneKey}`);
    try {
      const batch = writeBatch(db);
      const mergedUpdate = {};

      // Merge valuable non-empty fields from duplicates into primary
      const totalPoints = group.members.reduce((sum, m) => sum + Number(m.points || 0), 0);
      if (totalPoints > Number(primary.points || 0)) mergedUpdate.points = totalPoints;

      const pickFirst = (field) => {
        if (primary[field]) return;
        const found = duplicates.find((d) => d[field]);
        if (found) mergedUpdate[field] = found[field];
      };
      [
        'lineUid',
        'lineUserId',
        'fcmToken',
        'appPlatform',
        'membershipCardNo',
        'address',
        'email',
        'nickname',
        'computedNickname',
        'referralCode',
      ].forEach(pickFirst);

      if (!primary.isApproved && duplicates.some((d) => d.isApproved)) {
        mergedUpdate.isApproved = true;
      }
      mergedUpdate.mergedFromIds = [
        ...(Array.isArray(primary.mergedFromIds) ? primary.mergedFromIds : []),
        ...duplicates.map((d) => d.id),
      ];
      mergedUpdate.updatedAt = new Date().toISOString();

      batch.update(doc(db, 'customers', primary.id), mergedUpdate);
      for (const dup of duplicates) {
        batch.delete(doc(db, 'customers', dup.id));
      }
      await batch.commit();
      notify?.(`รวมบัญชีเบอร์ ${group.displayPhone} เรียบร้อยแล้ว (${duplicates.length} รายการซ้ำถูกลบออก)`, 'success');
    } catch (err) {
      console.error('Merge customers error:', err);
      notify?.(`รวมบัญชีไม่สำเร็จ: ${err?.message || 'error'}`, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteEmpty = async (idsToDelete) => {
    if (!idsToDelete || idsToDelete.length === 0) return;
    const ok = window.confirm(
      `ยืนยันลบบัญชีว่าง (ไม่มีเบอร์โทร • 0 คอร์ส • ยอด ฿0) จำนวน ${idsToDelete.length} รายการ?\nการลบนี้ไม่สามารถย้อนกลับได้`
    );
    if (!ok) return;

    setBusyKey('delete_empty');
    try {
      // Delete in chunks of 400 (Firestore batch limit is 500)
      for (let i = 0; i < idsToDelete.length; i += 400) {
        const chunk = idsToDelete.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, 'customers', id)));
        await batch.commit();
      }
      setSelectedEmptyIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));
      notify?.(`ลบบัญชีว่างเรียบร้อย ${idsToDelete.length} รายการ`, 'success');
    } catch (err) {
      console.error('Delete empty accounts error:', err);
      notify?.(`ลบบัญชีไม่สำเร็จ: ${err?.message || 'error'}`, 'error');
    } finally {
      setBusyKey('');
    }
  };

  const toggleEmptySelect = (id) => {
    setSelectedEmptyIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allEmptySelected =
    emptyAccounts.length > 0 && selectedEmptyIds.length === emptyAccounts.length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[150] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-3xl max-h-[88vh] rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#090e2c] via-[#14235e] to-[#0f1b4c] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300">
              <GitMerge size={20} />
            </div>
            <div>
              <h2 className="text-base font-black text-amber-300">
                จัดการลูกค้าซ้ำ &amp; ล้างบัญชีว่าง
              </h2>
              <p className="text-xs text-slate-300">
                รวมลูกค้าเบอร์โทรซ้ำเป็นใบเดียว (คอร์ส &amp; แต้มไม่หาย) และลบบัญชีว่างที่ไม่มีเบอร์/ไม่มียอดซื้อ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-100 flex gap-2 bg-slate-50/70 shrink-0">
          <button
            type="button"
            onClick={() => setTab('duplicates')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
              tab === 'duplicates'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <GitMerge size={14} />
            <span>เบอร์โทรซ้ำ ({duplicateGroups.length} กลุ่ม)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('empty')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
              tab === 'empty'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Trash2 size={14} />
            <span>บัญชีว่างไม่มีเบอร์ ({emptyAccounts.length} รายการ)</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {tab === 'duplicates' && (
            duplicateGroups.length === 0 ? (
              <div className="text-center py-14 space-y-2">
                <CheckCircle2 size={44} className="mx-auto text-emerald-500" />
                <p className="text-sm font-black text-slate-800">ไม่พบลูกค้าเบอร์โทรซ้ำในระบบ!</p>
                <p className="text-xs text-slate-500">ฐานข้อมูลลูกค้าของคุณสะอาดเรียบร้อยดีครับ</p>
              </div>
            ) : (
              duplicateGroups.map((group) => {
                const chosenPrimaryId = primaryByPhone[group.phoneKey] || group.members[0]?.id;
                const isBusy = busyKey === `merge_${group.phoneKey}`;
                return (
                  <div
                    key={group.phoneKey}
                    className="rounded-2xl border border-indigo-100 bg-indigo-50/30 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-mono font-black flex items-center gap-1">
                          <Phone size={12} /> {group.displayPhone}
                        </span>
                        <span className="text-xs font-bold text-indigo-700">
                          ซ้ำกัน {group.members.length} รายการ (เลือก 1 รายการเป็นบัญชีหลัก)
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleMergeGroup(group)}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? <Loader2 size={13} className="animate-spin" /> : <GitMerge size={13} />}
                        <span>รวมเป็นใบเดียว (Merge)</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {group.members.map((m, idx) => {
                        const isPrimary = m.id === chosenPrimaryId;
                        const courseCount = (getCustomerCourses?.(m.computedPhone) || []).length;
                        return (
                          <label
                            key={m.id}
                            className={`p-3 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-2.5 ${
                              isPrimary
                                ? 'bg-white border-indigo-500 shadow-xs'
                                : 'bg-white/70 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`primary_${group.phoneKey}`}
                              checked={isPrimary}
                              onChange={() =>
                                setPrimaryByPhone((prev) => ({ ...prev, [group.phoneKey]: m.id }))
                              }
                              className="mt-1 accent-indigo-600"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black text-slate-900 truncate">
                                  {m.computedName || '(ไม่ระบุชื่อ)'}
                                </span>
                                {idx === 0 && (
                                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                    แนะนำ
                                  </span>
                                )}
                                {isPrimary && (
                                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                                    บัญชีหลัก
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-1 space-x-2">
                                <span>คอร์ส: <strong>{courseCount}</strong></span>
                                <span>•</span>
                                <span>ยอดสะสม: <strong>฿{Number(m.realAccumulatedAmount || 0).toLocaleString()}</strong></span>
                                <span>•</span>
                                <span>แต้ม: <strong>{Number(m.points || 0)}</strong></span>
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5 flex flex-wrap gap-1.5">
                                {m.membershipCardNo && <span>บัตร: {m.membershipCardNo}</span>}
                                {(m.lineUid || m.lineUserId) && <span className="text-emerald-600 font-bold">💬 LINE</span>}
                                {m.isApproved && <span className="text-amber-600 font-bold">⭐ VIP</span>}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )
          )}

          {tab === 'empty' && (
            emptyAccounts.length === 0 ? (
              <div className="text-center py-14 space-y-2">
                <Sparkles size={44} className="mx-auto text-emerald-500" />
                <p className="text-sm font-black text-slate-800">ไม่มีบัญชีว่างค้างในระบบ!</p>
                <p className="text-xs text-slate-500">ทุกรายการมีเบอร์โทรหรือข้อมูลการใช้งานครบถ้วนครับ</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-amber-900 font-bold">
                    <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                    <span>
                      พบ {emptyAccounts.length} รายการที่ไม่มีเบอร์โทร • 0 คอร์ส • ยอด ฿0 • ยังไม่เชื่อม LINE
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEmptyIds(allEmptySelected ? [] : emptyAccounts.map((c) => c.id))
                      }
                      className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                    >
                      {allEmptySelected ? 'ยกเลิกเลือกทั้งหมด' : `เลือกทั้งหมด (${emptyAccounts.length})`}
                    </button>
                    <button
                      type="button"
                      disabled={selectedEmptyIds.length === 0 || Boolean(busyKey)}
                      onClick={() => handleDeleteEmpty(selectedEmptyIds)}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      {busyKey === 'delete_empty' ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                      <span>ลบที่เลือก ({selectedEmptyIds.length})</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {emptyAccounts.slice(0, 120).map((c) => {
                    const checked = selectedEmptyIds.includes(c.id);
                    return (
                      <div
                        key={c.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                          checked ? 'bg-rose-50/70 border-rose-300' : 'bg-white border-slate-200'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmptySelect(c.id)}
                            className="accent-rose-600"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-800 truncate">
                              {c.computedName || '(ไม่ระบุชื่อ)'}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              📞 {c.computedPhone || '-'} • คอร์ส 0 • ฿0
                              {c.membershipCardNo ? ` • ${c.membershipCardNo}` : ''}
                            </div>
                          </div>
                        </label>
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => handleDeleteEmpty([c.id])}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-100 cursor-pointer"
                          title="ลบรายการนี้"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {emptyAccounts.length > 120 && (
                  <p className="text-[11px] text-slate-400 text-center">
                    แสดง 120 รายการแรก (กด “เลือกทั้งหมด” เพื่อลบได้ครบทั้ง {emptyAccounts.length} รายการ)
                  </p>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

