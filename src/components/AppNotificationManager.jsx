import React, { useState, useEffect, useMemo } from 'react';
import { Bell, Send, Sparkles, Users, Crown, Smartphone, CheckCircle2, Clock, KeyRound, Gift, Package, Calendar, MapPin, Trash2, X } from 'lucide-react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc, limit } from 'firebase/firestore';
import { sendPinAddressLineFlex, broadcastPinAddressLineFlex } from '../utils/lineUtils';

const QUICK_TEMPLATES = [
  {
    label: '🚚 ส่งฟรี + COD ฿300',
    category: 'promo',
    icon: '🚚',
    title: '🚚 ส่งฟรี! + เก็บปลายทางฟรี เมื่อช้อปครบ ฿300',
    body: 'ช้อปสกินแคร์ IRIS Queen Nature ครบ 300 บาท รับสิทธิ์ส่งฟรีและฟรีค่า COD อัตโนมัติทันที ไม่ต้องกรอกโค้ดค่ะ',
    targetTab: 'shop',
    couponCode: '',
  },
  {
    label: '👑 ส่วนลด VIP 25%',
    category: 'vip',
    icon: '👑',
    title: '👑 สิทธิพิเศษสมาชิก VIP ลดสูงสุด 25%!',
    body: 'ผลิตภัณฑ์ IRIS ลดทันที 25% • Purefresh & Jeness ลด 20% ของแท้ส่งตรงจากคลินิกเกาะสมุย แตะช้อปเลยค่ะ',
    targetTab: 'shop',
    couponCode: '',
  },
  {
    label: '📅 ชวนจองคิวดูแลผิว',
    category: 'booking',
    icon: '📅',
    title: '✨ ถึงเวลาปรนนิบัติผิวแล้วค่ะ!',
    body: 'เช็คตารางคิวว่างแบบเรียลไทม์และจองคิวล่วงหน้าได้เลยในแอพ พร้อมรับตั๋วนัด E-Ticket ทันทีค่ะ',
    targetTab: 'booking',
    couponCode: '',
  },
];

export default function AppNotificationManager({ db, showToast, customers = [] }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('promo');
  const [icon, setIcon] = useState('🎁');
  const [targetScope, setTargetScope] = useState('all'); // 'all' | 'vip' | 'user'
  const [targetPhone, setTargetPhone] = useState('');
  const [targetTab, setTargetTab] = useState('shop');
  const [couponCode, setCouponCode] = useState('');
  const [sending, setSending] = useState(false);

  // 📍 LINE OA Broadcast: Pin GPS Delivery Address campaign
  const [testPinPhone, setTestPinPhone] = useState('');
  const [pinAudienceFilter, setPinAudienceFilter] = useState('samui_only'); // 'samui_only' | 'samui_or_empty' | 'all_unpinned' | 'oa_narrowcast_south' | 'oa_broadcast_all'
  const isOaWideMode = pinAudienceFilter === 'oa_broadcast_all' || pinAudienceFilter === 'oa_narrowcast_south';
  const [pinSending, setPinSending] = useState(false);
  const [pinProgress, setPinProgress] = useState({ sent: 0, total: 0 });
  const [confirmPinBroadcast, setConfirmPinBroadcast] = useState(false);

  const isSamuiAddressText = (c) => {
    const joined = [
      c.address,
      c['ที่อยู่'],
      c.col_4,
      c.addressNo,
      c.subDistrict,
      c.district,
      c.province,
      c.zipcode,
      c.defaultBranch,
      c.branch,
      c['สาขา'],
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const hasAddressText = Boolean(
      String(c.address || c['ที่อยู่'] || c.col_4 || c.district || c.province || c.zipcode || '').trim()
    );
    const samuiMatch =
      /สมุย|samui|84140|84310|84320|84330|บ่อผุด|มะเร็ต|แม่น้ำ|อ่างทอง|ลิปะน้อย|ตลิ่งงาม|หน้าเมือง|เฉวง|หน้าทอน|ละไม|เชิงมน|บางรักษ์|ปลาแหลม/i.test(
        joined
      );
    return { isSamui: samuiMatch, hasAddressText };
  };

  const lineGpsStats = useMemo(() => {
    const linked = [];
    const needPinAll = [];
    const needPinSamui = [];
    const needPinSamuiOrEmpty = [];
    const seenUid = new Set();
    (customers || []).forEach((c) => {
      const uid = String(c.lineUid || c.col_35 || '').trim();
      if (!uid || uid.includes('mock') || seenUid.has(uid)) return;
      seenUid.add(uid);
      const name = String(c.deliveryName || c.name || c['ชื่อ'] || c.col_1 || '').trim();
      const phone = String(c.deliveryPhone || c.phone || c.cleanPhone || c['เบอร์โทร'] || c.col_3 || '').replace(/\D/g, '');
      const hasGps = Boolean((c.deliveryLat != null && c.deliveryLng != null) || (c.lat != null && c.lng != null));
      const { isSamui, hasAddressText } = isSamuiAddressText(c);
      const rec = { uid, name, phone, hasGps, isSamui, hasAddressText };
      linked.push(rec);
      if (!hasGps) {
        needPinAll.push(rec);
        if (isSamui) needPinSamui.push(rec);
        if (isSamui || !hasAddressText) needPinSamuiOrEmpty.push(rec);
      }
    });
    return {
      linked,
      needPin: needPinAll,
      needPinSamui,
      needPinSamuiOrEmpty,
      pinnedCount: linked.length - needPinAll.length,
    };
  }, [customers]);

  const activePinTargets = useMemo(() => {
    if (pinAudienceFilter === 'samui_only') return lineGpsStats.needPinSamui;
    if (pinAudienceFilter === 'samui_or_empty') return lineGpsStats.needPinSamuiOrEmpty;
    return lineGpsStats.needPin;
  }, [pinAudienceFilter, lineGpsStats]);

  const handleTestPinLine = async () => {
    const cleanPhone = String(testPinPhone || '').replace(/\D/g, '');
    if (!cleanPhone) {
      showToast?.('กรุณากรอกเบอร์โทรลูกค้า (หรือเบอร์คุณเอง) ที่เชื่อม LINE แล้วเพื่อทดสอบส่งค่ะ', 'error');
      return;
    }
    const found = lineGpsStats.linked.find((c) => c.phone && c.phone.endsWith(cleanPhone.slice(-9)));
    if (!found) {
      showToast?.('ไม่พบเบอร์นี้ในรายชื่อลูกค้าที่เชื่อม LINE OA ค่ะ', 'error');
      return;
    }
    setPinSending(true);
    try {
      await sendPinAddressLineFlex(found.uid, found.name);
      showToast?.(`✅ ส่งการ์ดทดสอบปักหมุดเข้า LINE ของ "${found.name || cleanPhone}" เรียบร้อยแล้ว!`, 'success');
    } catch (err) {
      showToast?.('ส่งทดสอบไม่สำเร็จ: ' + (err?.message || err), 'error');
    } finally {
      setPinSending(false);
    }
  };

  const handleBroadcastPinLine = async () => {
    if (isOaWideMode) {
      setConfirmPinBroadcast(false);
      setPinSending(true);
      try {
        const mode = pinAudienceFilter === 'oa_narrowcast_south' ? 'narrowcast_south' : 'broadcast';
        await broadcastPinAddressLineFlex(mode);
        showToast?.(
          mode === 'narrowcast_south'
            ? '🧭 ส่ง LINE Narrowcast (เพื่อนภาคใต้ รวมคนที่ยังไม่ลงทะเบียน) เรียบร้อยแล้ว!'
            : '📢 ส่ง LINE Broadcast ถึงเพื่อน LINE OA ทั้งหมด (รวมคนที่ยังไม่ลงทะเบียน) เรียบร้อยแล้ว!',
          'success'
        );
      } catch (err) {
        const msg = String(err?.message || err);
        showToast?.(
          pinAudienceFilter === 'oa_narrowcast_south'
            ? `ส่ง Narrowcast ภาคใต้ไม่สำเร็จ (${msg}) — แนะนำใช้โหมด "📢 เพื่อน LINE OA ทั้งหมด" แทนค่ะ`
            : `ส่ง LINE Broadcast ไม่สำเร็จ: ${msg}`,
          'error'
        );
      } finally {
        setPinSending(false);
      }
      return;
    }

    const targets = activePinTargets;
    if (targets.length === 0) {
      showToast?.('ไม่มีรายชื่อลูกค้าในกลุ่มที่เลือกที่ยังไม่ปักหมุดค่ะ 🎉', 'success');
      setConfirmPinBroadcast(false);
      return;
    }
    setConfirmPinBroadcast(false);
    setPinSending(true);
    setPinProgress({ sent: 0, total: targets.length });
    let okCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        try {
          await sendPinAddressLineFlex(t.uid, t.name);
          okCount += 1;
        } catch {}
        setPinProgress({ sent: i + 1, total: targets.length });
        if (i < targets.length - 1) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
      showToast?.(`📍 ส่งบรอดแคสชวนปักหมุด GPS เข้า LINE สำเร็จ ${okCount}/${targets.length} คนแล้ว!`, 'success');
    } finally {
      setPinSending(false);
      setPinProgress({ sent: 0, total: 0 });
    }
  };

  const [history, setHistory] = useState([]);
  const [tokenCount, setTokenCount] = useState(0);
  const [pushTokens, setPushTokens] = useState([]);
  const [showDevicesModal, setShowDevicesModal] = useState(false);
  const [vapidKey, setVapidKey] = useState('');
  const [savingVapid, setSavingVapid] = useState(false);
  const [showVapidBox, setShowVapidBox] = useState(false);

  const pushDeviceSummary = useMemo(() => {
    const phones = new Set();
    let ios = 0;
    let android = 0;
    let web = 0;
    let guest = 0;
    pushTokens.forEach((t) => {
      const p = String(t.platform || t.os || '').toLowerCase();
      if (p.includes('ios') || p.includes('iphone') || p.includes('ipad')) ios += 1;
      else if (p.includes('android')) android += 1;
      else web += 1;
      const ph = String(t.phone || t.customerPhone || '').replace(/\D/g, '');
      if (ph) phones.add(ph);
      else guest += 1;
    });
    return { uniquePeople: phones.size, ios, android, web, guest };
  }, [pushTokens]);

  useEffect(() => {
    if (!db) return undefined;
    const qHist = query(collection(db, 'notification_broadcasts'), orderBy('createdAtIso', 'desc'), limit(25));
    const unsubHist = onSnapshot(
      qHist,
      (snap) => setHistory(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {}
    );
    const unsubTokens = onSnapshot(
      collection(db, 'customer_push_tokens'),
      (snap) => {
        const activeDocs = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((x) => x.active !== false)
          .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
        setPushTokens(activeDocs);
        setTokenCount(activeDocs.length);
      },
      () => {}
    );
    const unsubCfg = onSnapshot(
      doc(db, 'config', 'notifications'),
      (snap) => {
        if (snap.exists()) setVapidKey(String(snap.data()?.vapidKey || ''));
      },
      () => {}
    );
    return () => {
      unsubHist();
      unsubTokens();
      unsubCfg();
    };
  }, [db]);

  const handleCategoryChange = (cat) => {
    setCategory(cat);
    if (cat === 'order') setIcon('📦');
    else if (cat === 'booking') setIcon('📅');
    else if (cat === 'vip') setIcon('👑');
    else setIcon('🎁');
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      showToast?.('กรุณากรอกหัวข้อและข้อความแจ้งเตือนก่อนส่งค่ะ');
      return;
    }
    if (targetScope === 'user' && !targetPhone.trim()) {
      showToast?.('กรุณาระบุเบอร์โทรลูกค้าเป้าหมาย');
      return;
    }
    setSending(true);
    try {
      await addDoc(collection(db, 'notification_broadcasts'), {
        title: title.trim(),
        body: body.trim(),
        category,
        icon,
        targetScope,
        targetPhone: targetScope === 'user' ? targetPhone.trim() : '',
        targetTab,
        couponCode: couponCode.trim().toUpperCase(),
        status: 'sending',
        createdAtIso: new Date().toISOString(),
      });
      showToast?.('🔔 ส่งแจ้งเตือนเข้าแอพและ Push มือถือเรียบร้อยแล้ว!');
      setTitle('');
      setBody('');
      setCouponCode('');
      setTargetPhone('');
    } catch (err) {
      showToast?.('ส่งแจ้งเตือนไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setSending(false);
    }
  };

  const handleSaveVapid = async () => {
    setSavingVapid(true);
    try {
      await setDoc(
        doc(db, 'config', 'notifications'),
        { vapidKey: vapidKey.trim(), updatedAt: new Date().toISOString() },
        { merge: true }
      );
      showToast?.('✅ บันทึก Web Push VAPID Key เรียบร้อยแล้ว');
      setShowVapidBox(false);
    } catch (err) {
      showToast?.('บันทึกไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setSavingVapid(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#090e2c] via-[#16215a] to-[#0f1b4c] rounded-3xl p-6 text-white shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300 shrink-0">
            <Bell size={28} />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-black tracking-tight">ศูนย์ส่งแจ้งเตือนแอพ &amp; Push มือถือ</h1>
            <p className="text-xs md:text-sm text-blue-100 mt-0.5">
              ส่งแจ้งเตือนเข้ากระดิ่งในแอพแบบ Shopee + เด้งหน้าจอล็อกมือถือลูกค้าอัตโนมัติ (ออเดอร์ &amp; นัดหมายส่งอัตโนมัติอยู่แล้ว)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowDevicesModal(true)}
            className="bg-white/10 hover:bg-white/20 border border-white/20 rounded-2xl px-4 py-2 text-center transition-all cursor-pointer active:scale-95"
            title="แตะเพื่อดูรายชื่ออุปกรณ์และลูกค้าที่เปิดรับ Push"
          >
            <div className="text-[10px] text-amber-200 font-bold">อุปกรณ์เปิดรับ Push (กดดูรายชื่อ)</div>
            <div className="text-base font-black text-white">
              {tokenCount} เครื่อง <span className="text-xs font-bold text-emerald-300">({pushDeviceSummary.uniquePeople} คน)</span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setShowVapidBox((v) => !v)}
            className="px-3.5 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-[#090e2c] text-xs font-black flex items-center gap-1.5 shadow-sm"
          >
            <KeyRound size={15} />
            ตั้งค่า Push Key
          </button>
        </div>
      </div>

      {/* Optional VAPID Key Config Box */}
      {showVapidBox && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-amber-950 flex items-center gap-1.5">
              <KeyRound size={16} /> ตั้งค่า Firebase Web Push VAPID Key (สำหรับเด้งหน้าจอล็อก iPhone / Android)
            </h3>
            <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${vapidKey ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-200 text-amber-900'}`}>
              {vapidKey ? '✔ ตั้งค่าแล้ว' : 'ยังไม่ใส่ Key'}
            </span>
          </div>
          <p className="text-xs text-amber-900/90 leading-relaxed">
            เข้าไปที่ <strong>Firebase Console → Project Settings (iris-clinic-app) → Cloud Messaging → Web Push certificates</strong> แล้วกด <strong>Generate key pair</strong> นำ Key Pair มาวางด้านล่างแล้วกดบันทึกครับ
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={vapidKey}
              onChange={(e) => setVapidKey(e.target.value)}
              placeholder="วาง Web Push VAPID Key (เช่น BEl62iUYgUivxIkv69yViEuiBIa...)"
              className="flex-1 px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-xs font-mono"
            />
            <button
              type="button"
              disabled={savingVapid}
              onClick={handleSaveVapid}
              className="px-4 py-2 rounded-xl bg-[#0f1b4c] text-white text-xs font-black hover:bg-[#16215a] disabled:opacity-60"
            >
              {savingVapid ? 'กำลังบันทึก...' : 'บันทึก Key'}
            </button>
          </div>
        </div>
      )}

      {/* 📍 LINE OA Broadcast: ชวนลูกค้าปักหมุด GPS รับส่งด่วน */}
      <div className="bg-gradient-to-br from-emerald-50 via-teal-50/70 to-white border border-emerald-200 rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#00B900] text-white flex items-center justify-center shrink-0 shadow-sm">
              <MapPin size={22} />
            </div>
            <div>
              <h2 className="text-sm md:text-base font-black text-emerald-950 flex items-center gap-2 flex-wrap">
                <span>บรอดแคสชวนลูกค้าปักหมุด GPS รับส่งด่วน (LINE OA)</span>
                <span className="text-[10px] font-black bg-white border border-emerald-200 text-emerald-700 px-2 py-0.5 rounded-full">
                  LINE Flex Card + เปิดหน้าปักหมุดอัตโนมัติ
                </span>
              </h2>
              <p className="text-xs text-emerald-800/85 mt-0.5 leading-relaxed">
                ส่งการ์ดสวยๆ เข้า LINE ให้ลูกค้าแตะ 1 ครั้งเพื่อเปิดหน้าปักหมุดพิกัด GPS และบันทึกลงฐานข้อมูลทันที (คัดกรองเฉพาะคนที่ยังไม่เคยปักหมุดเพื่อประหยัดโควต้า LINE OA)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <div className="bg-white border border-emerald-200 rounded-2xl px-3 py-1.5 text-center">
              <div className="text-[10px] font-bold text-slate-500">เชื่อม LINE</div>
              <div className="text-sm font-black text-slate-900">{lineGpsStats.linked.length} คน</div>
            </div>
            <div className="bg-white border border-emerald-200 rounded-2xl px-3 py-1.5 text-center">
              <div className="text-[10px] font-bold text-emerald-600">มีหมุดแล้ว</div>
              <div className="text-sm font-black text-emerald-700">{lineGpsStats.pinnedCount} คน</div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-3 py-1.5 text-center">
              <div className="text-[10px] font-bold text-amber-700">ยังไม่ปักหมุด</div>
              <div className="text-sm font-black text-amber-800">{lineGpsStats.needPin.length} คน</div>
            </div>
          </div>
        </div>

        {/* ตัวกรองกลุ่มเป้าหมาย (เฉพาะเกาะสมุย / สมุย+ยังไม่กรอกที่อยู่ / สมาชิกทั้งหมด / เพื่อน LINE OA ที่ยังไม่ลงทะเบียน) */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-black text-emerald-900 mr-1">🎯 กลุ่มเป้าหมาย:</span>
            {[
              { key: 'samui_only', label: `🌴 เฉพาะเกาะสมุย (${lineGpsStats.needPinSamui.length} คน)` },
              { key: 'samui_or_empty', label: `📍 สมุย + ยังไม่มีที่อยู่ (${lineGpsStats.needPinSamuiOrEmpty.length} คน)` },
              { key: 'all_unpinned', label: `👥 สมาชิกที่ยังไม่ปักหมุด (${lineGpsStats.needPin.length} คน)` },
              { key: 'oa_narrowcast_south', label: '🧭 เพื่อน LINE OA ภาคใต้ (รวมยังไม่ลงทะเบียน)' },
              { key: 'oa_broadcast_all', label: '📢 เพื่อน LINE OA ทั้งหมด (รวมยังไม่ลงทะเบียน)' },
            ].map((opt) => {
              const isOaOpt = opt.key === 'oa_narrowcast_south' || opt.key === 'oa_broadcast_all';
              const active = pinAudienceFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setPinAudienceFilter(opt.key);
                    setConfirmPinBroadcast(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition-all cursor-pointer ${
                    active
                      ? isOaOpt
                        ? 'bg-indigo-700 text-white border-indigo-700 shadow-2xs'
                        : 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                      : isOaOpt
                        ? 'bg-indigo-50/70 text-indigo-900 border-indigo-200 hover:bg-indigo-100/70'
                        : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isOaWideMode && (
            <div className="rounded-2xl bg-indigo-50/80 border border-indigo-200 px-3.5 py-2.5 text-[11px] text-indigo-950 leading-relaxed">
              {pinAudienceFilter === 'oa_narrowcast_south' ? (
                <>
                  <strong>🧭 โหมดเพื่อน LINE OA ภาคใต้ (Narrowcast):</strong> ส่งถึงเพื่อนใน LINE OA ที่ระบบ LINE ระบุว่าอยู่ภาคใต้ <strong>รวมคนที่ยังไม่เคยลงทะเบียนในระบบ</strong> (ต้องมีเพื่อนกลุ่มนี้ตั้งแต่ 100 คนขึ้นไปตามเงื่อนไข LINE) • การ์ดจะพาดหัว <em>"เฉพาะลูกค้าพื้นที่เกาะสมุย"</em> พร้อมปุ่มแชร์พิกัด + ลงทะเบียน และเมื่อลูกค้าลงทะเบียน ระบบจะดึงพิกัดที่ปักไว้มาผูกเข้าโปรไฟล์ให้อัตโนมัติค่ะ
                </>
              ) : (
                <>
                  <strong>📢 โหมดเพื่อน LINE OA ทั้งหมด (Broadcast):</strong> ส่งถึงเพื่อนใน LINE OA <strong>ทุกคน</strong> (รวมคนที่ยังไม่เคยลงทะเบียนในระบบ) • การ์ดจะพาดหัว <em>"เฉพาะลูกค้าพื้นที่เกาะสมุย"</em> พร้อมปุ่มแชร์พิกัดผ่าน LINE + ปุ่มลงทะเบียน หากเพื่อนที่ยังไม่ลงทะเบียนกดปักหมุด ระบบจะเก็บพิกัดรอไว้และผูกเข้าโปรไฟล์อัตโนมัติทันทีที่เขาลงทะเบียนในแอป IRIS ค่ะ
                </>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          {/* ทดสอบส่งเข้า LINE ตัวเองก่อน */}
          <div className="md:col-span-7 flex gap-2">
            <input
              type="tel"
              value={testPinPhone}
              onChange={(e) => setTestPinPhone(e.target.value)}
              placeholder="กรอกเบอร์โทรคุณ (ที่เชื่อม LINE แล้ว) เพื่อทดสอบดูก่อนส่งจริง"
              className="flex-1 min-w-0 bg-white border border-emerald-200 focus:border-[#00B900] rounded-xl px-3.5 py-2.5 text-xs outline-none"
            />
            <button
              type="button"
              disabled={pinSending}
              onClick={handleTestPinLine}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-black shrink-0 shadow-2xs disabled:opacity-50"
            >
              🧪 ทดสอบส่ง
            </button>
          </div>

          {/* ปุ่มบรอดแคสจริง */}
          <div className="md:col-span-5 flex justify-end">
            <button
              type="button"
              disabled={pinSending || (!isOaWideMode && activePinTargets.length === 0)}
              onClick={() => setConfirmPinBroadcast(true)}
              className={`w-full py-2.5 px-4 rounded-xl text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 ${
                isOaWideMode ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-[#00B900] hover:bg-[#009E00]'
              }`}
            >
              <Send size={14} />
              {pinSending
                ? pinProgress.total > 0
                  ? `กำลังส่ง ${pinProgress.sent}/${pinProgress.total} คน...`
                  : 'กำลังส่ง LINE Broadcast...'
                : pinAudienceFilter === 'oa_narrowcast_south'
                  ? '🧭 บรอดแคสเพื่อน LINE OA ภาคใต้'
                  : pinAudienceFilter === 'oa_broadcast_all'
                    ? '📢 บรอดแคสเพื่อน LINE OA ทั้งหมด'
                    : `📤 บรอดแคสกลุ่มที่เลือก (${activePinTargets.length} คน)`}
            </button>
          </div>
        </div>

        {confirmPinBroadcast && (
          <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs font-bold text-amber-950">
              {pinAudienceFilter === 'oa_broadcast_all' ? (
                <>⚠️ ยืนยันส่ง LINE Broadcast ชวนปักหมุดเกาะสมุย ถึง <b>เพื่อนใน LINE OA ทั้งหมด (รวมคนที่ยังไม่ลงทะเบียน)</b>? จะใช้โควต้า LINE OA ตามจำนวนเพื่อนทั้งหมด</>
              ) : pinAudienceFilter === 'oa_narrowcast_south' ? (
                <>⚠️ ยืนยันส่ง LINE Narrowcast ชวนปักหมุดเกาะสมุย ถึง <b>เพื่อนใน LINE OA พื้นที่ภาคใต้ (รวมคนที่ยังไม่ลงทะเบียน)</b>? จะใช้โควต้าตามจำนวนเพื่อนภาคใต้</>
              ) : (
                <>⚠️ ยืนยันส่ง LINE Flex ชวนปักหมุด GPS ให้ลูกค้ากลุ่มที่เลือกทั้งหมด <b>{activePinTargets.length} คน</b>? (จะใช้โควต้าข้อความ LINE OA {activePinTargets.length} ข้อความ)</>
              )}
            </p>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmPinBroadcast(false)}
                className="px-3.5 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-bold"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleBroadcastPinLine}
                className="px-4 py-1.5 rounded-xl bg-[#00B900] hover:bg-[#009E00] text-white text-xs font-black"
              >
                ยืนยันส่งเลย
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Composer Form */}
        <form onSubmit={handleSend} className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Sparkles size={18} className="text-amber-500" />
              สร้างแจ้งเตือนใหม่ (Broadcast / รายบุคคล)
            </h2>
          </div>

          {/* Quick Templates */}
          <div className="flex flex-wrap gap-2">
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setCategory(tpl.category);
                  setIcon(tpl.icon);
                  setTitle(tpl.title);
                  setBody(tpl.body);
                  setTargetTab(tpl.targetTab);
                  setCouponCode(tpl.couponCode);
                }}
                className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-950 text-xs font-bold transition-colors"
              >
                + {tpl.label}
              </button>
            ))}
          </div>

          {/* Target Audience */}
          <div>
            <label className="block text-xs font-black text-slate-700 mb-1.5">กลุ่มเป้าหมาย</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'all', label: 'ลูกค้าทุกคน', icon: Users },
                { id: 'vip', label: 'เฉพาะ VIP', icon: Crown },
                { id: 'user', label: 'ระบุเบอร์โทร', icon: Smartphone },
              ].map((t) => {
                const Icon = t.icon;
                const active = targetScope === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTargetScope(t.id)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                      active
                        ? 'bg-[#0f1b4c] text-amber-300 border-[#0f1b4c] shadow-sm'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon size={14} />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {targetScope === 'user' && (
            <div>
              <label className="block text-xs font-black text-slate-700 mb-1">เบอร์โทรลูกค้าเป้าหมาย</label>
              <input
                type="tel"
                value={targetPhone}
                onChange={(e) => setTargetPhone(e.target.value)}
                placeholder="เช่น 0815093284"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
              />
            </div>
          )}

          {/* Category + Target Tab */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black text-slate-700 mb-1">หมวดหมู่แจ้งเตือน</label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="promo">🎁 โปรโมชั่น &amp; คูปอง</option>
                <option value="vip">👑 สิทธิพิเศษ VIP</option>
                <option value="order">📦 คำสั่งซื้อ / พัสดุ</option>
                <option value="booking">📅 นัดหมาย / คอร์ส</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-black text-slate-700 mb-1">เมื่อลูกค้าแตะ ให้พาไปหน้า</label>
              <select
                value={targetTab}
                onChange={(e) => setTargetTab(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="shop">🛒 หน้าร้านค้าออนไลน์</option>
                <option value="orders">📦 รายการคำสั่งซื้อ</option>
                <option value="booking">📅 หน้าจองคิวบริการ</option>
                <option value="home">🎫 คอร์สของฉัน</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-black text-slate-700 mb-1">หัวข้อแจ้งเตือน *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="เช่น 🔥 แฟลชเซลวันนี้! เซรั่ม IRIS ลดพิเศษ + ส่งฟรี"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-black text-slate-700 mb-1">รายละเอียดข้อความ *</label>
            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={350}
              placeholder="พิมพ์ข้อความเชิญชวนหรือรายละเอียดโปรโมชั่น..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-black text-slate-700 mb-1">โค้ดคูปองแนบ (ไม่บังคับ)</label>
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="เช่น FREECOD300"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono uppercase"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-60 transition-all"
          >
            <Send size={16} />
            {sending ? 'กำลังส่งแจ้งเตือน...' : 'ส่งแจ้งเตือนทันที (เข้าแอพ + Push มือถือ)'}
          </button>
        </form>

        {/* Live Preview + Sent History */}
        <div className="lg:col-span-5 space-y-4">
          {/* Phone Preview */}
          <div className="bg-slate-900 rounded-3xl p-4 text-white shadow-md">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              ตัวอย่างการเด้งบนหน้าจอมือถือลูกค้า
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-3 flex items-start gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#0f1b4c] border border-amber-400/60 flex items-center justify-center text-lg shrink-0">
                {icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-amber-300">IRIS Queen Nature</span>
                  <span className="text-[9px] text-slate-400">ตอนนี้</span>
                </div>
                <div className="text-xs font-bold text-white mt-0.5 truncate">
                  {title || 'หัวข้อแจ้งเตือนของคุณจะแสดงตรงนี้'}
                </div>
                <div className="text-[11px] text-slate-300 line-clamp-2 mt-0.5">
                  {body || 'รายละเอียดข้อความที่ลูกค้าจะเห็นบนหน้าจอล็อกและในศูนย์แจ้งเตือน...'}
                </div>
              </div>
            </div>
          </div>

          {/* Sent History */}
          <div className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
            <h3 className="text-sm font-black text-slate-900 mb-3 flex items-center justify-between">
              <span>ประวัติการส่งล่าสุด</span>
              <span className="text-[11px] font-bold text-slate-400">{history.length} รายการ</span>
            </h3>
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {history.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">ยังไม่มีประวัติการส่งแจ้งเตือน</p>
              ) : (
                history.map((h) => (
                  <div key={h.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800 truncate">
                        {h.icon || '🔔'} {h.title}
                      </span>
                      {h.status === 'sent' ? (
                        <span className="text-[10px] font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-0.5 shrink-0">
                          <CheckCircle2 size={10} /> ส่งแล้ว
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full flex items-center gap-0.5 shrink-0">
                          <Clock size={10} /> กำลังส่ง
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 line-clamp-2">{h.body}</p>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                      <span>
                        เป้าหมาย:{' '}
                        {h.targetScope === 'all' ? 'ทุกคน' : h.targetScope === 'vip' ? 'VIP' : h.targetPhone}
                        {typeof h.pushSentCount === 'number' ? ` • Push ${h.pushSentCount}/${h.pushTotalTokens || 0}` : ''}
                      </span>
                      <span>
                        {h.createdAtIso
                          ? new Date(h.createdAtIso).toLocaleDateString('th-TH', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : ''}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      {/* 📱 Modal ดูรายชื่ออุปกรณ์ & ลูกค้าที่เปิดรับ Push */}
      {showDevicesModal && (
        <div
          className="fixed inset-0 z-[120] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setShowDevicesModal(false)}
        >
          <div
            className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[#090e2c] to-[#16215a] p-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black flex items-center gap-2">
                  <Smartphone size={17} className="text-amber-300" /> รายชื่ออุปกรณ์เปิดรับ Push ({tokenCount} เครื่อง)
                </h3>
                <p className="text-[11px] text-blue-200 mt-0.5">
                  คนไม่ซ้ำ (ล็อกอินแล้ว) <b>{pushDeviceSummary.uniquePeople} คน</b> • Guest/ยังไม่ล็อกอิน <b>{pushDeviceSummary.guest} เครื่อง</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDevicesModal(false)}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-4 gap-2 text-center">
              <div className="bg-white rounded-xl p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500 font-bold">คนไม่ซ้ำ</div>
                <div className="text-sm font-black text-emerald-700">{pushDeviceSummary.uniquePeople}</div>
              </div>
              <div className="bg-white rounded-xl p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500 font-bold">iPhone / iOS</div>
                <div className="text-sm font-black text-slate-900">{pushDeviceSummary.ios}</div>
              </div>
              <div className="bg-white rounded-xl p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500 font-bold">Android</div>
                <div className="text-sm font-black text-teal-700">{pushDeviceSummary.android}</div>
              </div>
              <div className="bg-white rounded-xl p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500 font-bold">เว็บ / LIFF</div>
                <div className="text-sm font-black text-indigo-700">{pushDeviceSummary.web}</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {pushTokens.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">ยังไม่มีอุปกรณ์ที่เปิดรับ Push</div>
              ) : (
                pushTokens.map((t) => {
                  const ph = String(t.phone || t.customerPhone || '').replace(/\D/g, '');
                  const matchedCust = ph
                    ? (customers || []).find((c) => {
                        const cp = String(c.phone || c.cleanPhone || c['เบอร์โทร'] || c.col_3 || '').replace(/\D/g, '');
                        return cp && cp.endsWith(ph.slice(-9));
                      })
                    : null;
                  const displayName =
                    t.customerName ||
                    t.name ||
                    matchedCust?.name ||
                    matchedCust?.['ชื่อ'] ||
                    matchedCust?.col_1 ||
                    (ph ? 'ลูกค้าสมาชิก' : 'ผู้เยี่ยมชม (Guest / เครื่องทดสอบ)');
                  const plat = String(t.platform || t.os || 'web').toUpperCase();
                  const dateStr = t.updatedAt || t.createdAt
                    ? new Date(t.updatedAt || t.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
                    : '-';
                  return (
                    <div
                      key={t.id}
                      className="rounded-2xl bg-slate-50/80 border border-slate-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-800 truncate">{displayName}</span>
                          <span className="text-[9.5px] font-black px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {plat}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                          <span className="font-mono">{ph || 'ยังไม่ล็อกอิน'}</span>
                          <span>•</span>
                          <span>อัปเดต: {dateStr}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteDoc(doc(db, 'customer_push_tokens', t.id));
                            showToast?.('ลบ Token อุปกรณ์เก่าออกแล้ว', 'success');
                          } catch (err) {
                            showToast?.('ลบไม่สำเร็จ: ' + err.message, 'error');
                          }
                        }}
                        className="p-2 rounded-xl bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 shrink-0 cursor-pointer"
                        title="ลบ Token อุปกรณ์นี้"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

