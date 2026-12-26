import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MessageCircle,
  Send,
  Search,
  Crown,
  Image as ImageIcon,
  ShoppingBag,
  Ticket,
  Sparkles,
  Package,
  Phone,
  Loader2,
  User,
  ChevronLeft,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';

const ADMIN_QUICK_REPLIES = [
  {
    label: '👋 ทักทาย',
    text: 'สวัสดีค่ะ ศูนย์ความงามไอริส เกาะสมุย ยินดีให้บริการค่ะ สอบถามข้อมูลเพิ่มเติมได้เลยนะคะ 💖',
  },
  {
    label: '🚚 ส่งฟรี ฿300',
    text: 'ช้อปสินค้าครบ ฿300 รับสิทธิ์ส่งฟรี + เก็บปลายทางฟรี (COD) อัตโนมัติทันทีค่ะ ✨',
  },
  {
    label: '👑 ส่วนลด VIP',
    text: 'สมาชิก VIP รับส่วนลดผลิตภัณฑ์ IRIS 25% และ Purefresh / Jeness 20% อัตโนมัติเมื่อเข้าสู่ระบบด้วยเบอร์โทรค่ะ 👑',
  },
  {
    label: '🕒 เวลาเปิด-ปิด',
    text: 'ศูนย์ความงามไอริสเปิดให้บริการ 11:00 - 21:00 น. (ปิดทุกวันอังคาร) สาขาเฉวง / บ่อผุด เกาะสมุย สามารถกดจองคิวผ่านแท็บจองคิวในแอพได้เลยค่ะ 📅',
  },
  {
    label: '🧴 แนะนำการดูแลผิว',
    text: 'สามารถส่งภาพผิวหน้าหรือแจ้งสภาพผิว (ผิวมัน/ผิวแห้ง/สิว/ฝ้า) ให้ผู้เชี่ยวชาญช่วยจัดเซตดูแลผิวที่เหมาะกับคุณได้เลยค่ะ ✨',
  },
];

const formatTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const isToday = new Date().toDateString() === d.toDateString();
  if (isToday) return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export default function AdminChatCenter({
  db,
  storage,
  customers = [],
  products = [],
  orders = [],
  courses = [],
  coupons = [],
  activeStaff,
  showToast,
}) {
  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [messages, setMessages] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [showCouponPicker, setShowCouponPicker] = useState(false);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);

  // Subscribe all chat rooms sorted by latest message
  useEffect(() => {
    if (!db) return undefined;
    const q = query(collection(db, 'chat_rooms'), orderBy('lastMessageAtIso', 'desc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setRooms(list);
      },
      (err) => console.warn('Admin chat rooms listener:', err?.message)
    );
    return () => unsub();
  }, [db]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) || null,
    [rooms, selectedRoomId]
  );

  // Subscribe messages of selected room + mark unreadByAdmin = 0
  useEffect(() => {
    if (!db || !selectedRoomId) {
      setMessages([]);
      return undefined;
    }
    setDoc(doc(db, 'chat_rooms', selectedRoomId), { unreadByAdmin: 0 }, { merge: true }).catch(() => {});
    const q = query(
      collection(db, 'chat_rooms', selectedRoomId, 'messages'),
      orderBy('createdAtIso', 'asc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setTimeout(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }, 60);
      },
      () => {}
    );
    return () => unsub();
  }, [db, selectedRoomId]);

  const filteredRooms = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) =>
      `${r.customerName || ''} ${r.customerPhone || ''} ${r.lastMessage || ''}`.toLowerCase().includes(q)
    );
  }, [rooms, searchTerm]);

  // Match customer profile, active courses, recent orders for the right sidebar
  const matchedCustomer = useMemo(() => {
    if (!selectedRoom) return null;
    if (selectedRoom.customerId) {
      const byId = customers.find((c) => String(c.id) === String(selectedRoom.customerId));
      if (byId) return byId;
    }
    const cleanPhone = String(selectedRoom.customerPhone || '').replace(/\D/g, '');
    if (cleanPhone.length >= 9) {
      const last9 = cleanPhone.slice(-9);
      return customers.find((c) => {
        const p = String(c['เบอร์โทร'] || c['เบอร์โทรศัพท์'] || c.phone || '').replace(/\D/g, '');
        return p && p.endsWith(last9);
      });
    }
    return null;
  }, [selectedRoom, customers]);

  const customerCourses = useMemo(() => {
    if (!matchedCustomer) return [];
    const cId = String(matchedCustomer.id || '');
    const cPhone = String(matchedCustomer['เบอร์โทร'] || matchedCustomer.phone || '').replace(/\D/g, '');
    return courses.filter((cr) => {
      if (cr.customerId && String(cr.customerId) === cId) return true;
      const p = String(cr.customerPhone || cr.phone || '').replace(/\D/g, '');
      return cPhone.length >= 9 && p.endsWith(cPhone.slice(-9));
    });
  }, [matchedCustomer, courses]);

  const customerOrders = useMemo(() => {
    if (!selectedRoom) return [];
    const cId = String(selectedRoom.customerId || matchedCustomer?.id || '');
    const cPhone = String(selectedRoom.customerPhone || matchedCustomer?.['เบอร์โทร'] || '').replace(/\D/g, '');
    return orders
      .filter((o) => {
        if (cId && String(o.customerId || '') === cId) return true;
        const p = String(o.customerPhone || o.phone || '').replace(/\D/g, '');
        return cPhone.length >= 9 && p.endsWith(cPhone.slice(-9));
      })
      .slice(0, 5);
  }, [selectedRoom, matchedCustomer, orders]);

  const sendAdminPayload = async ({ type = 'text', text = '', imageUrl = '', card = null }) => {
    if (!db || !selectedRoomId) return;
    const nowIso = new Date().toISOString();
    const staffName = activeStaff?.name || activeStaff?.nickname || 'แอดมิน IRIS';
    const preview =
      type === 'image'
        ? '📷 แอดมินส่งรูปภาพ'
        : type === 'product'
        ? `🛍️ แนะนำสินค้า: ${card?.name || ''}`
        : type === 'coupon'
        ? `🎟️ ส่งคูปอง: ${card?.couponCode || ''}`
        : text;

    await setDoc(
      doc(db, 'chat_rooms', selectedRoomId),
      {
        lastMessage: preview.slice(0, 140),
        lastMessageType: type,
        lastSender: 'admin',
        lastMessageAtIso: nowIso,
        unreadByAdmin: 0,
        unreadByCustomer: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await addDoc(collection(db, 'chat_rooms', selectedRoomId, 'messages'), {
      sender: 'admin',
      senderName: staffName,
      type,
      text: String(text || ''),
      imageUrl: String(imageUrl || ''),
      card: card || null,
      createdAt: serverTimestamp(),
      createdAtIso: nowIso,
    });
  };

  const handleSendText = async (e, overrideText = null) => {
    if (e?.preventDefault) e.preventDefault();
    const txt = String(overrideText !== null ? overrideText : input).trim();
    if (!txt || sending || !selectedRoomId) return;
    setSending(true);
    if (overrideText === null) setInput('');
    try {
      await sendAdminPayload({ type: 'text', text: txt });
    } catch (err) {
      showToast?.('ส่งข้อความไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setSending(false);
    }
  };

  const handleUploadImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingImg || !selectedRoomId || !storage) return;
    setUploadingImg(true);
    try {
      const path = `chat_images/${selectedRoomId}/admin_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const sRef = storageRef(storage, path);
      await uploadBytes(sRef, file);
      const url = await getDownloadURL(sRef);
      await sendAdminPayload({ type: 'image', text: 'ส่งรูปภาพ', imageUrl: url });
    } catch (err) {
      showToast?.('อัปโหลดรูปไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setUploadingImg(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = products.filter((p) => p && (p.name || p.title));
    if (!q) return list.slice(0, 20);
    return list.filter((p) => String(p.name || p.title || '').toLowerCase().includes(q)).slice(0, 20);
  }, [products, productQuery]);

  return (
    <div className="h-[calc(100vh-115px)] min-h-[560px] bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex">
      {/* LEFT: Room List */}
      <div
        className={`${
          selectedRoomId ? 'hidden md:flex' : 'flex'
        } w-full md:w-80 border-r border-slate-200 flex-col bg-slate-50/60 shrink-0`}
      >
        <div className="p-4 bg-gradient-to-r from-[#090e2c] to-[#16215a] text-white">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black flex items-center gap-2">
              <MessageCircle size={18} className="text-amber-300" />
              แชทลูกค้า IRIS
            </h2>
            <span className="text-[11px] font-bold bg-white/15 px-2.5 py-0.5 rounded-full">
              {rooms.length} ห้อง
            </span>
          </div>
          <div className="relative mt-2.5">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหาชื่อลูกค้า / เบอร์โทร..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/15 text-white placeholder:text-blue-200/70 text-xs focus:outline-none focus:bg-white/25"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70">
          {filteredRooms.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              ยังไม่มีข้อความแชทจากลูกค้า
            </div>
          ) : (
            filteredRooms.map((r) => {
              const active = r.id === selectedRoomId;
              const unread = Number(r.unreadByAdmin || 0);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoomId(r.id)}
                  className={`w-full text-left p-3.5 transition-colors flex items-start gap-3 ${
                    active ? 'bg-amber-50/90 border-l-4 border-l-[#0f1b4c]' : 'hover:bg-white'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-[#0f1b4c] text-amber-300 font-black flex items-center justify-center shrink-0 relative">
                    {(r.customerName || 'ล').slice(0, 1)}
                    {r.isVip && (
                      <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-amber-400 text-[#090e2c] flex items-center justify-center">
                        <Crown size={9} />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs truncate ${unread > 0 ? 'font-black text-slate-900' : 'font-bold text-slate-700'}`}>
                        {r.customerName || 'ลูกค้า IRIS'}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{formatTime(r.lastMessageAtIso)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className={`text-[11px] truncate ${unread > 0 ? 'font-bold text-slate-800' : 'text-slate-500'}`}>
                        {r.lastSender === 'admin' ? 'คุณ: ' : ''}
                        {r.lastMessage || '...'}
                      </p>
                      {unread > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* CENTER: Active Chat Thread */}
      <div className={`${selectedRoomId ? 'flex' : 'hidden md:flex'} flex-1 flex-col bg-slate-100 min-w-0`}>
        {!selectedRoom ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
            <div className="w-16 h-16 rounded-3xl bg-slate-200/70 flex items-center justify-center mb-3">
              <MessageCircle size={30} />
            </div>
            <p className="text-sm font-black text-slate-600">เลือกห้องแชทด้านซ้ายเพื่อเริ่มตอบลูกค้า</p>
            <p className="text-xs mt-1">เมื่อตอบกลับ ระบบจะส่งแจ้งเตือนหน้าจอล็อกมือถือลูกค้าพร้อมเสียง &ldquo;ไอริส!&rdquo; ทันที</p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedRoomId('')}
                  className="md:hidden p-1.5 rounded-lg bg-slate-100 text-slate-600"
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="min-w-0">
                  <div className="text-sm font-black text-slate-900 flex items-center gap-1.5 truncate">
                    {selectedRoom.customerName}
                    {selectedRoom.isVip && (
                      <span className="text-[10px] font-black bg-amber-400 text-[#090e2c] px-2 py-0.5 rounded-full">
                        VIP
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {selectedRoom.customerPhone ? `📞 ${selectedRoom.customerPhone}` : 'ผู้เยี่ยมชม (Guest)'}
                    {selectedRoom.branch ? ` • สาขา${selectedRoom.branch}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowCouponPicker(false);
                    setShowProductPicker((v) => !v);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-black flex items-center gap-1"
                >
                  <ShoppingBag size={13} /> ส่งสินค้า
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProductPicker(false);
                    setShowCouponPicker((v) => !v);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-black flex items-center gap-1"
                >
                  <Ticket size={13} /> ส่งคูปอง
                </button>
              </div>
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const isAdmin = m.sender === 'admin';
                return (
                  <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                        isAdmin
                          ? 'bg-[#0f1b4c] text-white rounded-br-sm'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                      }`}
                    >
                      {m.type === 'image' && m.imageUrl && (
                        <a href={m.imageUrl} target="_blank" rel="noreferrer" className="block mb-1">
                          <img src={m.imageUrl} alt="chat" className="max-w-full max-h-60 rounded-xl object-cover" />
                        </a>
                      )}
                      {m.type === 'product' && m.card && (
                        <div className={`flex items-center gap-2.5 p-2 rounded-xl mb-1.5 border ${isAdmin ? 'bg-white/10 border-white/20' : 'bg-slate-50 border-slate-200'}`}>
                          {m.card.image && <img src={m.card.image} alt="" className="w-11 h-11 rounded-lg object-cover bg-white shrink-0" />}
                          <div className="min-w-0">
                            <div className="text-xs font-black line-clamp-2">{m.card.name}</div>
                            {m.card.price > 0 && <div className="text-xs font-black text-amber-400">฿{Number(m.card.price).toLocaleString()}</div>}
                          </div>
                        </div>
                      )}
                      {m.type === 'order' && m.card && (
                        <div className="p-2 rounded-xl mb-1.5 bg-orange-50 border border-orange-200 text-slate-900">
                          <div className="text-xs font-black">📦 ออเดอร์ {m.card.orderNo}</div>
                          <div className="text-[11px] text-slate-600">{m.card.status} • ฿{Number(m.card.total || 0).toLocaleString()}</div>
                        </div>
                      )}
                      {m.type === 'coupon' && m.card && (
                        <div className="p-2 rounded-xl mb-1.5 bg-gradient-to-r from-rose-500 to-orange-500 text-white">
                          <div className="text-[10px] font-bold">🎟️ คูปองส่วนลด</div>
                          <div className="text-sm font-black">{m.card.couponCode}</div>
                          {m.card.desc && <div className="text-[10.5px]">{m.card.desc}</div>}
                        </div>
                      )}
                      {m.text && m.type !== 'image' && (
                        <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-0.5 px-1">
                      {isAdmin ? `${m.senderName || 'แอดมิน'} • ` : ''}
                      {formatTime(m.createdAtIso)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Product Picker Drawer */}
            {showProductPicker && (
              <div className="bg-white border-t border-slate-200 p-3 max-h-56 overflow-y-auto shrink-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="ค้นหาชื่อสินค้าเพื่อส่งการ์ดเข้าแชท..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs"
                  />
                  <button type="button" onClick={() => setShowProductPicker(false)} className="p-1 text-slate-400">
                    <X size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={async () => {
                        setShowProductPicker(false);
                        await sendAdminPayload({
                          type: 'product',
                          text: `แนะนำสินค้า "${p.name || p.title}" ค่ะ แตะที่การ์ดเพื่อดูรายละเอียดหรือสั่งซื้อได้เลยนะคะ 💖`,
                          card: {
                            id: p.id,
                            name: p.name || p.title,
                            price: Number(p.price || 0),
                            image: p.image || (Array.isArray(p.images) ? p.images[0] : '') || '',
                          },
                        });
                      }}
                      className="text-left p-2 rounded-xl bg-slate-50 hover:bg-amber-50 border border-slate-200 flex items-center gap-2"
                    >
                      {p.image && <img src={p.image} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />}
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-slate-800 truncate">{p.name || p.title}</div>
                        <div className="text-[11px] font-black text-orange-600">฿{Number(p.price || 0).toLocaleString()}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Coupon Picker Drawer */}
            {showCouponPicker && (
              <div className="bg-white border-t border-slate-200 p-3 max-h-48 overflow-y-auto shrink-0 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-700">เลือกคูปองส่งให้ลูกค้า</span>
                  <button type="button" onClick={() => setShowCouponPicker(false)} className="p-1 text-slate-400">
                    <X size={16} />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {coupons.filter((c) => c.code && c.isActive !== false).slice(0, 12).map((c) => (
                    <button
                      key={c.id || c.code}
                      type="button"
                      onClick={async () => {
                        setShowCouponPicker(false);
                        await sendAdminPayload({
                          type: 'coupon',
                          text: `มอบคูปองพิเศษโค้ด ${c.code} ให้คุณค่ะ! ${c.desc || ''}`,
                          card: { couponCode: c.code, desc: c.desc || '' },
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-black"
                    >
                      🎟️ {c.code}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Replies Bar */}
            <div className="bg-white border-t border-slate-200 px-3 pt-2 flex gap-1.5 overflow-x-auto shrink-0">
              {ADMIN_QUICK_REPLIES.map((qr) => (
                <button
                  key={qr.label}
                  type="button"
                  onClick={() => handleSendText(null, qr.text)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 text-[11px] font-bold shrink-0 transition-colors"
                >
                  {qr.label}
                </button>
              ))}
            </div>

            {/* Composer */}
            <form onSubmit={handleSendText} className="bg-white p-3 flex items-center gap-2 shrink-0">
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUploadImage} className="hidden" />
              <button
                type="button"
                disabled={uploadingImg}
                onClick={() => fileInputRef.current?.click()}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
                title="ส่งรูปภาพ"
              >
                {uploadingImg ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={18} />}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="พิมพ์คำตอบให้ลูกค้า (เด้งแจ้งเตือนหน้าจอล็อกทันที)..."
                className="flex-1 bg-slate-100 rounded-2xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f1b4c]/30"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                className="px-4 h-10 rounded-2xl bg-[#0f1b4c] hover:bg-[#16215a] text-amber-300 font-black text-xs flex items-center gap-1.5 disabled:opacity-40 shrink-0"
              >
                <Send size={15} /> ส่ง
              </button>
            </form>
          </>
        )}
      </div>

      {/* RIGHT: Customer VIP & Orders Sidebar (Desktop XL) */}
      {selectedRoom && (
        <div className="hidden xl:flex w-72 border-l border-slate-200 bg-slate-50/70 flex-col p-4 overflow-y-auto space-y-4 shrink-0">
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-[#0f1b4c] text-amber-300 flex items-center justify-center">
                <User size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 truncate">{selectedRoom.customerName}</div>
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Phone size={11} /> {selectedRoom.customerPhone || 'ยังไม่ผูกเบอร์'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${selectedRoom.isVip ? 'bg-amber-400 text-[#090e2c]' : 'bg-slate-200 text-slate-700'}`}>
                {selectedRoom.isVip ? '👑 สมาชิก VIP' : 'ลูกค้าทั่วไป'}
              </span>
              {matchedCustomer && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">
                  คอร์ส {customerCourses.length} รายการ
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-700 flex items-center gap-1.5">
              <Package size={13} /> คำสั่งซื้อล่าสุด ({customerOrders.length})
            </h4>
            {customerOrders.length === 0 ? (
              <p className="text-[11px] text-slate-400">ยังไม่มีประวัติคำสั่งซื้อ</p>
            ) : (
              customerOrders.map((o) => (
                <div key={o.id} className="bg-white rounded-xl p-2.5 border border-slate-200 text-xs space-y-0.5">
                  <div className="flex items-center justify-between font-black text-slate-800">
                    <span>{o.orderNo || `#${String(o.id).slice(-6)}`}</span>
                    <span className="text-orange-600">฿{Number(o.total || o.finalTotal || o.price || 0).toLocaleString()}</span>
                  </div>
                  <div className="text-[10.5px] text-slate-500">{o.status || 'รอดำเนินการ'}</div>
                </div>
              ))
            )}
          </div>

          {customerCourses.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Sparkles size={13} /> คอร์สของลูกค้า
              </h4>
              {customerCourses.slice(0, 5).map((cr) => (
                <div key={cr.id} className="bg-white rounded-xl p-2.5 border border-slate-200 text-[11px]">
                  <div className="font-bold text-slate-800 truncate">{cr.courseName || cr.name || 'คอร์สบริการ'}</div>
                  <div className="text-[10px] text-teal-700 font-bold mt-0.5">
                    คงเหลือ {cr.remaining ?? cr.remainingSessions ?? '-'} ครั้ง
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

