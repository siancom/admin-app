import React, { useEffect, useMemo, useState } from 'react';
import {
  Trophy,
  CheckCircle2,
  XCircle,
  Gift,
  Settings,
  Save,
  ExternalLink,
  Trash2,
  Plus,
  Users,
  Activity,
  Clock,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

const DEFAULT_RUN_CONFIG = {
  enabled: true,
  title: 'แคมเปญวิ่งเอาหน้า (Run for Glow)',
  subtitle: 'วิ่งสะสมระยะ แลกทำหน้าใสฟรีที่ IRIS เกาะสมุย!',
  maxQuota: 100,
  maxSpeedKmh: 25,
  autoApproveGps: true,
  tiers: [
    { id: 'tier_10', km: 10, title: 'คูปองส่วนลด ฿150', desc: 'ใช้เป็นส่วนลดทำหน้าหรือซื้อครีม IRIS', code: 'RUNFACE10', badge: '🥉' },
    { id: 'tier_30', km: 30, title: 'ทรีตเมนต์ผลักวิตามินหน้าใสฟรี', desc: 'มูลค่า ฿590 ที่สาขาเฉวง เกาะสมุย', code: 'RUNFACE30', badge: '🥈' },
    { id: 'tier_50', km: 50, title: 'คอร์ส "วิ่งเอาหน้า" เต็มรูปแบบฟรี!', desc: 'ดูแลผิวหน้าใสครบสูตร มูลค่า ฿1,200', code: 'RUNFACE50', badge: '🥇' },
  ],
};

export default function RunForGlowAdmin({ db, showToast }) {
  const [subTab, setSubTab] = useState('pending'); // 'pending' | 'all' | 'redemptions' | 'leaderboard' | 'settings'
  const [config, setConfig] = useState(DEFAULT_RUN_CONFIG);
  const [submissions, setSubmissions] = useState([]);
  const [redemptions, setRedemptions] = useState([]);
  const [savingCfg, setSavingCfg] = useState(false);
  const [zoomProof, setZoomProof] = useState('');

  useEffect(() => {
    if (!db) return undefined;
    const unsubCfg = onSnapshot(doc(db, 'settings', 'run_campaign_config'), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setConfig({
          ...DEFAULT_RUN_CONFIG,
          ...d,
          tiers: Array.isArray(d.tiers) && d.tiers.length > 0 ? d.tiers : DEFAULT_RUN_CONFIG.tiers,
        });
      }
    });

    const unsubSub = onSnapshot(
      query(collection(db, 'run_submissions'), orderBy('createdAtIso', 'desc'), limit(300)),
      (snap) => setSubmissions(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );

    const unsubRed = onSnapshot(
      query(collection(db, 'run_redemptions'), orderBy('createdAtIso', 'desc'), limit(200)),
      (snap) => setRedemptions(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );

    return () => {
      unsubCfg();
      unsubSub();
      unsubRed();
    };
  }, [db]);

  const pendingList = useMemo(() => submissions.filter((s) => s.status === 'pending'), [submissions]);
  const totalApprovedKm = useMemo(
    () => submissions.filter((s) => s.status === 'approved').reduce((s, r) => s + (Number(r.distanceKm) || 0), 0),
    [submissions]
  );

  const leaderboard = useMemo(() => {
    const map = new Map();
    submissions
      .filter((s) => s.status === 'approved')
      .forEach((s) => {
        const key = s.customerId || s.customerPhone || s.customerName;
        if (!key) return;
        const prev = map.get(key) || {
          key,
          name: s.customerName || 'นักวิ่ง IRIS',
          phone: s.customerPhone || '',
          totalKm: 0,
          runs: 0,
        };
        prev.totalKm += Number(s.distanceKm) || 0;
        prev.runs += 1;
        map.set(key, prev);
      });
    return Array.from(map.values()).sort((a, b) => b.totalKm - a.totalKm);
  }, [submissions]);

  const handleUpdateSubmissionStatus = async (item, nextStatus) => {
    if (!db) return;
    await setDoc(
      doc(db, 'run_submissions', item.id),
      { status: nextStatus, reviewedAt: serverTimestamp() },
      { merge: true }
    );
    showToast?.(
      nextStatus === 'approved'
        ? `อนุมัติระยะวิ่ง ${item.distanceKm} กม. ของ ${item.customerName} แล้ว ✅`
        : `ปฏิเสธรายการของ ${item.customerName} แล้ว`
    );
  };

  const handleDeleteSubmission = async (item) => {
    if (!db || !window.confirm(`ลบรายการวิ่ง ${item.distanceKm} กม. ของ ${item.customerName}?`)) return;
    await deleteDoc(doc(db, 'run_submissions', item.id));
    showToast?.('ลบรายการเรียบร้อย');
  };

  const handleMarkRedemptionUsed = async (r) => {
    if (!db) return;
    const next = r.status === 'used' ? 'active' : 'used';
    await setDoc(doc(db, 'run_redemptions', r.id), { status: next, usedAt: serverTimestamp() }, { merge: true });
    showToast?.(next === 'used' ? `บันทึกการใช้สิทธิ์ ${r.couponCode} เรียบร้อย ✅` : 'เปลี่ยนสถานะกลับเป็นพร้อมใช้แล้ว');
  };

  const handleSaveConfig = async () => {
    if (!db || savingCfg) return;
    setSavingCfg(true);
    try {
      await setDoc(
        doc(db, 'settings', 'run_campaign_config'),
        { ...config, updatedAt: serverTimestamp() },
        { merge: true }
      );
      showToast?.('บันทึกการตั้งค่าแคมเปญวิ่งเอาหน้าเรียบร้อย 🏃‍♀️');
    } catch (err) {
      showToast?.('บันทึกไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setSavingCfg(false);
    }
  };

  const updateTier = (idx, field, value) => {
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t, i) => (i === idx ? { ...t, [field]: field === 'km' ? Number(value) : value } : t)),
    }));
  };

  return (
    <div className="space-y-4">
      {/* Header Stats */}
      <div className="bg-gradient-to-r from-[#07142b] via-[#0f2954] to-[#0a4a47] rounded-3xl p-5 text-white shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2">
            🏃‍♀️ ศูนย์จัดการแคมเปญวิ่งเอาหน้า (Run for Glow)
          </h2>
          <p className="text-xs text-emerald-200 mt-1">
            ตรวจหลักฐานผลวิ่ง • อนุมัติระยะทาง • ตัดสิทธิ์แลกทำหน้าฟรีหน้าร้าน • ตั้งค่าขั้นรางวัล
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="bg-white/10 rounded-2xl px-3.5 py-2 text-center min-w-[92px]">
            <div className="text-lg font-black text-amber-300">{pendingList.length}</div>
            <div className="text-[10px] text-blue-100">รอตรวจผลวิ่ง</div>
          </div>
          <div className="bg-white/10 rounded-2xl px-3.5 py-2 text-center min-w-[92px]">
            <div className="text-lg font-black text-emerald-300">{totalApprovedKm.toFixed(1)}</div>
            <div className="text-[10px] text-blue-100">กม. รวมทั้งหมด</div>
          </div>
          <div className="bg-white/10 rounded-2xl px-3.5 py-2 text-center min-w-[92px]">
            <div className="text-lg font-black text-white">{redemptions.length}/{config.maxQuota}</div>
            <div className="text-[10px] text-blue-100">แลกรางวัลแล้ว</div>
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'pending', label: `⏳ รอตรวจสอบ (${pendingList.length})` },
          { id: 'all', label: `📋 ผลวิ่งทั้งหมด (${submissions.length})` },
          { id: 'redemptions', label: `🎁 ผู้แลกรางวัล (${redemptions.length})` },
          { id: 'leaderboard', label: `🏆 อันดับนักวิ่ง (${leaderboard.length})` },
          { id: 'settings', label: '⚙️ ตั้งค่าแคมเปญ & รางวัล' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-2 rounded-2xl text-xs font-black transition-colors cursor-pointer ${
              subTab === t.id
                ? 'bg-[#0f1b4c] text-amber-300 shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* PENDING / ALL SUBMISSIONS */}
      {(subTab === 'pending' || subTab === 'all') && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
          {(subTab === 'pending' ? pendingList : submissions).length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {subTab === 'pending' ? 'ไม่มีรายการรอตรวจสอบในขณะนี้ ✅' : 'ยังไม่มีข้อมูลการส่งผลวิ่ง'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(subTab === 'pending' ? pendingList : submissions).map((s) => (
                <div key={s.id} className="rounded-2xl border border-slate-200 p-3.5 flex gap-3 items-start bg-slate-50/50">
                  {s.proofImageUrl ? (
                    <button
                      type="button"
                      onClick={() => setZoomProof(s.proofImageUrl)}
                      className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-white cursor-pointer"
                      title="คลิกดูภาพขนาดใหญ่"
                    >
                      <img src={s.proofImageUrl} alt="proof" className="w-full h-full object-cover" />
                    </button>
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex flex-col items-center justify-center shrink-0 text-xs font-black">
                      <Activity size={20} />
                      <span>GPS สด</span>
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-slate-900 truncate">{s.customerName || 'ลูกค้า IRIS'}</span>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                          s.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-700'
                            : s.status === 'rejected'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {s.status === 'approved' ? 'อนุมัติแล้ว' : s.status === 'rejected' ? 'ไม่อนุมัติ' : 'รอตรวจ'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      📞 {s.customerPhone || '-'} • {s.appSource || s.mode}
                    </div>
                    <div className="text-sm font-black text-teal-700">
                      🏃‍♀️ {Number(s.distanceKm || 0).toFixed(2)} กม.
                      {s.avgSpeedKmh > 0 && (
                        <span className="text-xs font-bold text-slate-500 ml-2">({s.avgSpeedKmh} กม./ชม.)</span>
                      )}
                    </div>
                    <div className="text-[10.5px] text-slate-400 flex items-center gap-1">
                      <Clock size={11} />
                      {s.createdAtIso ? new Date(s.createdAtIso).toLocaleString('th-TH') : ''}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      {s.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubmissionStatus(s, 'approved')}
                          className="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> อนุมัติ
                        </button>
                      )}
                      {s.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubmissionStatus(s, 'rejected')}
                          className="px-3 py-1 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-black flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle size={13} /> ปฏิเสธ
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteSubmission(s)}
                        className="p-1.5 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 ml-auto cursor-pointer"
                        title="ลบรายการ"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REDEMPTIONS */}
      {subTab === 'redemptions' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5">
          {redemptions.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">ยังไม่มีลูกค้าแลกรางวัล</div>
          ) : (
            redemptions.map((r) => (
              <div key={r.id} className="rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Gift size={15} className="text-amber-500" />
                    <span>{r.customerName}</span>
                    <span className="text-xs font-bold text-slate-500">({r.customerPhone || '-'})</span>
                  </div>
                  <div className="text-xs font-bold text-teal-700 mt-0.5">
                    {r.tierTitle} (ครบ {r.targetKm} กม.) • โค้ด: <span className="font-mono bg-amber-100 px-1.5 py-0.5 rounded text-amber-900">{r.couponCode}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkRedemptionUsed(r)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                    r.status === 'used'
                      ? 'bg-slate-200 text-slate-600'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {r.status === 'used' ? '✅ ใช้สิทธิ์แล้ว (คลิกยกเลิก)' : 'กดตัดสิทธิ์เมื่อมาทำหน้าหน้าร้าน'}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* LEADERBOARD */}
      {subTab === 'leaderboard' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2">
          {leaderboard.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">ยังไม่มีสถิติผู้เข้าร่วม</div>
          ) : (
            leaderboard.map((row, idx) => (
              <div key={row.key} className="rounded-2xl border border-slate-200 px-4 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-7 text-center font-black text-amber-600">
                    {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                  </span>
                  <div>
                    <div className="text-sm font-black text-slate-900">{row.name}</div>
                    <div className="text-xs text-slate-500">📞 {row.phone || '-'} • {row.runs} ครั้ง</div>
                  </div>
                </div>
                <div className="text-sm font-black text-teal-700">{row.totalKm.toFixed(2)} กม.</div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SETTINGS */}
      {subTab === 'settings' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Settings size={16} className="text-teal-600" /> ตั้งค่าแคมเปญวิ่งเอาหน้า
            </h3>
            <label className="flex items-center gap-2 text-xs font-black text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled !== false}
                onChange={(e) => setConfig((p) => ({ ...p, enabled: e.target.checked }))}
                className="w-4 h-4 accent-emerald-600"
              />
              เปิดใช้งานแคมเปญ
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">ชื่อแคมเปญ</label>
              <input
                type="text"
                value={config.title}
                onChange={(e) => setConfig((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">คำโปรย</label>
              <input
                type="text"
                value={config.subtitle}
                onChange={(e) => setConfig((p) => ({ ...p, subtitle: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">จำนวนสิทธิ์ทั้งหมด (คน)</label>
              <input
                type="number"
                value={config.maxQuota}
                onChange={(e) => setConfig((p) => ({ ...p, maxQuota: Number(e.target.value) || 100 }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">จำกัดความเร็วกันโกง GPS (กม./ชม.)</label>
              <input
                type="number"
                value={config.maxSpeedKmh}
                onChange={(e) => setConfig((p) => ({ ...p, maxSpeedKmh: Number(e.target.value) || 25 }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoApproveGps !== false}
              onChange={(e) => setConfig((p) => ({ ...p, autoApproveGps: e.target.checked }))}
              className="w-4 h-4 accent-emerald-600"
            />
            อนุมัติระยะทางอัตโนมัติสำหรับโหมดวิ่ง GPS สดในแอป (โหมดส่งรูปจะรอแอดมินอนุมัติเสมอ)
          </label>

          {/* Reward Tiers Editor */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-800">ขั้นบันไดรางวัล (กิโลเมตร → ของรางวัล)</span>
              <button
                type="button"
                onClick={() =>
                  setConfig((p) => ({
                    ...p,
                    tiers: [
                      ...p.tiers,
                      { id: `tier_${Date.now()}`, km: 100, title: 'รางวัลพิเศษ', desc: 'รายละเอียดรางวัล', code: 'RUNVIP', badge: '🏆' },
                    ],
                  }))
                }
                className="text-xs font-black text-teal-700 flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} /> เพิ่มขั้นรางวัล
              </button>
            </div>
            {(config.tiers || []).map((t, idx) => (
              <div key={t.id} className="grid grid-cols-12 gap-2 p-2.5 rounded-2xl bg-slate-50 border border-slate-200 items-center">
                <input
                  type="number"
                  value={t.km}
                  onChange={(e) => updateTier(idx, 'km', e.target.value)}
                  className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-black"
                  placeholder="กม."
                />
                <input
                  type="text"
                  value={t.title}
                  onChange={(e) => updateTier(idx, 'title', e.target.value)}
                  className="col-span-4 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                  placeholder="ชื่อรางวัล"
                />
                <input
                  type="text"
                  value={t.desc}
                  onChange={(e) => updateTier(idx, 'desc', e.target.value)}
                  className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                  placeholder="รายละเอียด"
                />
                <input
                  type="text"
                  value={t.code}
                  onChange={(e) => updateTier(idx, 'code', e.target.value)}
                  className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                  placeholder="โค้ด"
                />
                <button
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, tiers: p.tiers.filter((_, i) => i !== idx) }))}
                  className="col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={savingCfg}
            onClick={handleSaveConfig}
            className="px-5 py-2.5 rounded-2xl bg-[#0f1b4c] hover:bg-[#16215a] text-amber-300 font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save size={14} /> {savingCfg ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าแคมเปญ'}
          </button>
        </div>
      )}

      {/* Proof Zoom Lightbox */}
      {zoomProof && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setZoomProof('')}
        >
          <div className="max-w-lg w-full space-y-2 text-center" onClick={(e) => e.stopPropagation()}>
            <img src={zoomProof} alt="หลักฐานการวิ่ง" className="max-h-[80vh] mx-auto rounded-2xl shadow-2xl" />
            <a
              href={zoomProof}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-amber-300 underline"
            >
              เปิดภาพเต็ม <ExternalLink size={12} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
