import React, { useState, useEffect } from 'react';
import { Bell, Send, Sparkles, Users, Crown, Smartphone, CheckCircle2, Clock, KeyRound, Gift, Package, Calendar } from 'lucide-react';
import { addDoc, collection, doc, onSnapshot, orderBy, query, setDoc, limit } from 'firebase/firestore';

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

export default function AppNotificationManager({ db, showToast }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('promo');
  const [icon, setIcon] = useState('🎁');
  const [targetScope, setTargetScope] = useState('all'); // 'all' | 'vip' | 'user'
  const [targetPhone, setTargetPhone] = useState('');
  const [targetTab, setTargetTab] = useState('shop');
  const [couponCode, setCouponCode] = useState('');
  const [sending, setSending] = useState(false);

  const [history, setHistory] = useState([]);
  const [tokenCount, setTokenCount] = useState(0);
  const [vapidKey, setVapidKey] = useState('');
  const [savingVapid, setSavingVapid] = useState(false);
  const [showVapidBox, setShowVapidBox] = useState(false);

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
        const active = snap.docs.filter((d) => d.data()?.active !== false).length;
        setTokenCount(active);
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
          <div className="bg-white/10 border border-white/20 rounded-2xl px-4 py-2 text-center">
            <div className="text-[10px] text-amber-200 font-bold">อุปกรณ์เปิดรับ Push</div>
            <div className="text-lg font-black text-white">{tokenCount} เครื่อง</div>
          </div>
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
    </div>
  );
}

