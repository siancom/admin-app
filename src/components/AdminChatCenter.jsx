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
  Pin,
  CheckCircle2,
  RotateCcw,
  Trash2,
  MapPin,
  Star,
  MailOpen,
  ExternalLink,
  StickyNote,
  Save,
  Smile,
  Mic,
  AudioLines,
  PhoneCall,
  Video,
} from 'lucide-react';
import { IRIS_STICKERS, STICKER_CATEGORIES, getStickerById, getRecentStickerIds, recordRecentSticker } from '../data/irisStickers';
import IrisStickerArt from './IrisStickerArt';
import ChatVoiceAudioBubble from './ChatVoiceAudioBubble';
import ChatVoiceCallOverlay from './ChatVoiceCallOverlay';
import { useChatVoiceTools } from '../hooks/useChatVoiceTools';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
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

const SHOP_LOCATION_CARD = {
  name: 'ศูนย์ความงามไอริส เกาะสมุย (เฉวง)',
  address: '1/51 หมู่ 6 ถ.ทวีราษฎร์ภักดี ต.บ่อผุด อ.เกาะสมุย จ.สุราษฎร์ธานี 84320',
  hours: 'เปิดบริการ 11:00 – 21:00 น. (ปิดทุกวันอังคาร)',
  phone: '063-126-3471',
  mapUrl: 'https://maps.app.goo.gl/zqLgeQW5pTrRngPC6',
};

const GOOGLE_REVIEW_CARD = {
  title: 'รีวิวความประทับใจให้ IRIS เกาะสมุย ⭐',
  desc: 'ขอบคุณที่มาใช้บริการค่ะ แตะปุ่มด้านล่างเพื่อให้คะแนนรีวิว 5 ดาวบน Google Maps ได้เลยนะคะ 💖',
  reviewUrl:
    'https://www.google.com/maps/place/%E0%B8%A8%E0%B8%B9%E0%B8%99%E0%B8%A2%E0%B9%8C%E0%B8%84%E0%B8%A7%E0%B8%B2%E0%B8%A1%E0%B8%87%E0%B8%B2%E0%B8%A1%E0%B9%84%E0%B8%AD%E0%B8%A3%E0%B8%B4%E0%B8%AA%E0%B9%80%E0%B8%81%E0%B8%B2%E0%B8%B0%E0%B8%AA%E0%B8%A1%E0%B8%B8%E0%B8%A2(%E0%B9%80%E0%B8%89%E0%B8%A7%E0%B8%87)/@9.5356983,100.041699,17z/data=!4m8!3m7!1s0x3054f1ea78c17ef7:0x7c171c82c96b0d49!8m2!3d9.5356983!4d100.041699!9m1!1b1!16s%2Fg%2F11h_d74rv9',
};

const isRealPhoto = (u) => typeof u === 'string' && u.startsWith('http') && !u.includes('dicebear.com');

const formatTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const isToday = new Date().toDateString() === d.toDateString();
  if (isToday) return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function CustomerAvatar({ photoUrl, name, isVip, size = 'md' }) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const sizeClass =
    size === 'lg' ? 'w-11 h-11 text-base' : size === 'sm' ? 'w-9 h-9 text-xs' : 'w-10 h-10 text-sm';

  return (
    <div className={`${sizeClass} rounded-2xl bg-[#0f1b4c] text-amber-300 font-black flex items-center justify-center shrink-0 relative`}>
      {isRealPhoto(photoUrl) && !imgFailed ? (
        <img
          src={photoUrl}
          alt={name || 'Customer'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover rounded-2xl border border-slate-200"
        />
      ) : (
        <span>{(name || 'ล').slice(0, 1)}</span>
      )}
      {isVip && (
        <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-amber-400 text-[#090e2c] flex items-center justify-center ring-2 ring-white">
          <Crown size={9} />
        </span>
      )}
    </div>
  );
}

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
  onOpenCustomerProfile,
}) {
  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [messages, setMessages] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [roomFilter, setRoomFilter] = useState('all'); // all | unread | member | guest | resolved
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [showCouponPicker, setShowCouponPicker] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [stickerCategory, setStickerCategory] = useState(() => (getRecentStickerIds().length > 0 ? 'recent' : 'all'));
  const [recentStickerIds, setRecentStickerIds] = useState(() => getRecentStickerIds());
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [callTrigger, setCallTrigger] = useState(0);
  const [videoCallTrigger, setVideoCallTrigger] = useState(0);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const textInputRef = useRef(null);
  const inputRef = useRef('');
  inputRef.current = input;

  // Auto-focus chat input when selecting a room so admin can type immediately
  useEffect(() => {
    if (!selectedRoomId) return undefined;
    const t = setTimeout(() => {
      textInputRef.current?.focus();
    }, 80);
    return () => clearTimeout(t);
  }, [selectedRoomId]);

  // Build fast customer lookup maps for photos & CRM data
  const customerLookup = useMemo(() => {
    const byId = new Map();
    const byPhone9 = new Map();
    const byLine = new Map();
    customers.forEach((c) => {
      if (!c) return;
      if (c.id) byId.set(String(c.id), c);
      const digits = String(c.computedPhone || c['เบอร์โทร'] || c['เบอร์โทรศัพท์'] || c.phone || '').replace(/\D/g, '');
      if (digits.length >= 9) byPhone9.set(digits.slice(-9), c);
      const luid = String(c.lineUid || c.lineUserId || '').trim();
      if (luid) byLine.set(luid, c);
    });
    return { byId, byPhone9, byLine };
  }, [customers]);

  const resolveRoomCustomer = (r) => {
    if (!r) return null;
    if (r.customerId && customerLookup.byId.has(String(r.customerId))) {
      return customerLookup.byId.get(String(r.customerId));
    }
    const cleanPhone = String(r.customerPhone || '').replace(/\D/g, '');
    if (cleanPhone.length >= 9 && customerLookup.byPhone9.has(cleanPhone.slice(-9))) {
      return customerLookup.byPhone9.get(cleanPhone.slice(-9));
    }
    const luid = String(r.lineUserId || r.lineUid || '').trim();
    if (luid && customerLookup.byLine.has(luid)) {
      return customerLookup.byLine.get(luid);
    }
    return null;
  };

  const resolveRoomPhoto = (r, cust = null) => {
    const c = cust || resolveRoomCustomer(r);
    const candidates = [
      c?.profilePicData?.primary,
      c?.imageUrl,
      c?.photoUrl,
      c?.linePhotoUrl,
      c?.googlePhotoUrl,
      c?.applePhotoUrl,
      r?.customerPhoto,
      r?.pictureUrl,
      r?.avatar,
    ];
    return candidates.find(isRealPhoto) || '';
  };

  // Subscribe all chat rooms sorted by latest message
  useEffect(() => {
    if (!db) return undefined;
    const q = query(collection(db, 'chat_rooms'), orderBy('lastMessageAtIso', 'desc'), limit(150));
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

  useEffect(() => {
    setNoteDraft(selectedRoom?.adminNote || '');
  }, [selectedRoom?.id, selectedRoom?.adminNote]);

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

  const isGuestRoom = (r) => {
    const phone = String(r?.customerPhone || '').replace(/\D/g, '');
    return !r?.customerId && phone.length < 9 && String(r?.customerName || '').includes('Guest');
  };

  const roomCounts = useMemo(() => {
    let unread = 0;
    let member = 0;
    let guest = 0;
    let resolved = 0;
    let active = 0;
    rooms.forEach((r) => {
      const isRes = r.status === 'resolved';
      if (isRes) {
        resolved++;
      } else {
        active++;
        if (Number(r.unreadByAdmin || 0) > 0) unread++;
        if (isGuestRoom(r)) guest++;
        else member++;
      }
    });
    return { active, unread, member, guest, resolved };
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rooms
      .filter((r) => {
        const isRes = r.status === 'resolved';
        if (roomFilter === 'resolved') {
          if (!isRes) return false;
        } else {
          if (isRes) return false;
          if (roomFilter === 'unread' && Number(r.unreadByAdmin || 0) <= 0) return false;
          if (roomFilter === 'member' && isGuestRoom(r)) return false;
          if (roomFilter === 'guest' && !isGuestRoom(r)) return false;
        }
        if (!q) return true;
        return `${r.customerName || ''} ${r.customerPhone || ''} ${r.lastMessage || ''} ${r.adminNote || ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
        if (pinDiff !== 0) return pinDiff;
        return String(b.lastMessageAtIso || '').localeCompare(String(a.lastMessageAtIso || ''));
      });
  }, [rooms, searchTerm, roomFilter]);

  const matchedCustomer = useMemo(
    () => (selectedRoom ? resolveRoomCustomer(selectedRoom) : null),
    [selectedRoom, customerLookup]
  );

  const selectedRoomPhoto = useMemo(
    () => (selectedRoom ? resolveRoomPhoto(selectedRoom, matchedCustomer) : ''),
    [selectedRoom, matchedCustomer]
  );

  const customerCourses = useMemo(() => {
    if (!matchedCustomer) return [];
    const cId = String(matchedCustomer.id || '');
    const cPhone = String(matchedCustomer.computedPhone || matchedCustomer['เบอร์โทร'] || matchedCustomer.phone || '').replace(/\D/g, '');
    return courses.filter((cr) => {
      if (cr.customerId && String(cr.customerId) === cId) return true;
      const p = String(cr.customerPhone || cr.phone || '').replace(/\D/g, '');
      return cPhone.length >= 9 && p.endsWith(cPhone.slice(-9));
    });
  }, [matchedCustomer, courses]);

  const customerOrders = useMemo(() => {
    if (!selectedRoom) return [];
    const cId = String(selectedRoom.customerId || matchedCustomer?.id || '');
    const cPhone = String(selectedRoom.customerPhone || matchedCustomer?.computedPhone || matchedCustomer?.['เบอร์โทร'] || '').replace(/\D/g, '');
    return orders
      .filter((o) => {
        if (cId && String(o.customerId || '') === cId) return true;
        const p = String(o.customerPhone || o.phone || '').replace(/\D/g, '');
        return cPhone.length >= 9 && p.endsWith(cPhone.slice(-9));
      })
      .slice(0, 5);
  }, [selectedRoom, matchedCustomer, orders]);

  const sendAdminPayload = async ({ type = 'text', text = '', imageUrl = '', audioUrl = '', durationSec = 0, card = null }) => {
    if (!db || !selectedRoomId) return;
    const nowIso = new Date().toISOString();
    const staffName = activeStaff?.name || activeStaff?.nickname || 'แอดมิน IRIS';
    const preview =
      type === 'image'
        ? '📷 แอดมินส่งรูปภาพ'
        : type === 'audio'
        ? `🎤 ข้อความเสียง (${durationSec || 1} วิ)`
        : type === 'call'
        ? text || '📞 สายสนทนาเสียง'
        : type === 'product'
        ? `🛍️ แนะนำสินค้า: ${card?.name || ''}`
        : type === 'coupon'
        ? `🎟️ ส่งคูปอง: ${card?.couponCode || ''}`
        : type === 'location'
        ? '📍 ส่งแผนที่นำทางมาร้าน'
        : type === 'review'
        ? '⭐ ส่งลิงก์รีวิว Google Maps'
        : type === 'sticker'
        ? `${card?.emoji || '✨'} สติกเกอร์: ${card?.label || ''}`
        : text;

    await setDoc(
      doc(db, 'chat_rooms', selectedRoomId),
      {
        status: 'open',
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
      audioUrl: String(audioUrl || ''),
      durationSec: Number(durationSec || 0),
      card: card || null,
      createdAt: serverTimestamp(),
      createdAtIso: nowIso,
    });
  };

  const voiceTools = useChatVoiceTools({
    storage,
    roomId: selectedRoomId,
    senderTag: 'admin',
    getInputText: () => inputRef.current,
    setInputText: setInput,
    onSendVoice: async ({ audioUrl, durationSec }) => {
      await sendAdminPayload({ type: 'audio', text: 'ข้อความเสียง', audioUrl, durationSec });
    },
    onError: (msg) => showToast?.(msg),
  });

  const handleSendText = async (e, overrideText = null) => {
    if (e?.preventDefault) e.preventDefault();
    if (voiceTools.isDictating) voiceTools.stopDictation();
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

  const handleSendCallSnapshot = async (blob) => {
    if (!blob || !selectedRoomId || !storage) return;
    const path = `chat_images/${selectedRoomId}/skin_call_${Date.now()}.jpg`;
    const sRef = storageRef(storage, path);
    await uploadBytes(sRef, blob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(sRef);
    await sendAdminPayload({
      type: 'image',
      imageUrl: url,
      text: '📸 ภาพตรวจผิวหน้าจากวิดีโอคอล',
    });
    showToast?.('บันทึกภาพตรวจผิวส่งเข้าแชทแล้ว 📸');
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

  const handleTogglePin = async () => {
    if (!selectedRoom || !db) return;
    const next = !selectedRoom.pinned;
    await setDoc(doc(db, 'chat_rooms', selectedRoom.id), { pinned: next }, { merge: true });
    showToast?.(next ? 'ปักหมุดห้องแชทแล้ว 📌' : 'ยกเลิกปักหมุดแล้ว');
  };

  const handleToggleResolve = async () => {
    if (!selectedRoom || !db) return;
    const nextStatus = selectedRoom.status === 'resolved' ? 'open' : 'resolved';
    await setDoc(
      doc(db, 'chat_rooms', selectedRoom.id),
      { status: nextStatus, unreadByAdmin: 0, updatedAt: serverTimestamp() },
      { merge: true }
    );
    showToast?.(nextStatus === 'resolved' ? 'ปิดเคสแชทนี้เรียบร้อย ✅' : 'เปิดห้องแชทกลับมาดูแลอีกครั้ง');
    if (nextStatus === 'resolved') setSelectedRoomId('');
  };

  const handleMarkUnread = async () => {
    if (!selectedRoom || !db) return;
    await setDoc(doc(db, 'chat_rooms', selectedRoom.id), { unreadByAdmin: 1 }, { merge: true });
    showToast?.('ทำเครื่องหมายว่ายังไม่ได้อ่านแล้ว');
    setSelectedRoomId('');
  };

  const handleSaveAdminNote = async () => {
    if (!selectedRoom || !db || savingNote) return;
    setSavingNote(true);
    try {
      await setDoc(
        doc(db, 'chat_rooms', selectedRoom.id),
        { adminNote: noteDraft.trim(), updatedAt: serverTimestamp() },
        { merge: true }
      );
      showToast?.('บันทึกโน้ตแอดมินแล้ว 📝');
    } catch (err) {
      showToast?.('บันทึกโน้ตไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!selectedRoom || !db || deletingRoom) return;
    const ok = window.confirm(`ยืนยันลบห้องแชทของ "${selectedRoom.customerName || 'ลูกค้า'}" ถาวรหรือไม่?`);
    if (!ok) return;
    setDeletingRoom(true);
    try {
      const msgSnap = await getDocs(collection(db, 'chat_rooms', selectedRoom.id, 'messages'));
      await Promise.all(msgSnap.docs.map((d) => deleteDoc(d.ref)));
      await deleteDoc(doc(db, 'chat_rooms', selectedRoom.id));
      setSelectedRoomId('');
      showToast?.('ลบห้องแชทเรียบร้อยแล้ว 🗑️');
    } catch (err) {
      showToast?.('ลบห้องแชทไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setDeletingRoom(false);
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
        } w-full md:w-84 border-r border-slate-200 flex-col bg-slate-50/60 shrink-0`}
      >
        <div className="p-4 bg-gradient-to-r from-[#090e2c] to-[#16215a] text-white space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black flex items-center gap-2">
              <MessageCircle size={18} className="text-amber-300" />
              แชทลูกค้า IRIS
            </h2>
            <span className="text-[11px] font-bold bg-white/15 px-2.5 py-0.5 rounded-full">
              {roomCounts.active} ห้อง
            </span>
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหาชื่อลูกค้า / เบอร์โทร / โน้ต..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/15 text-white placeholder:text-blue-200/70 text-xs focus:outline-none focus:bg-white/25"
            />
          </div>
          {/* Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
            {[
              { id: 'all', label: `ทั้งหมด (${roomCounts.active})` },
              { id: 'unread', label: `ยังไม่อ่าน (${roomCounts.unread})` },
              { id: 'member', label: `สมาชิก (${roomCounts.member})` },
              { id: 'guest', label: `Guest (${roomCounts.guest})` },
              { id: 'resolved', label: `ปิดเคส (${roomCounts.resolved})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoomFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  roomFilter === tab.id
                    ? 'bg-amber-400 text-[#090e2c]'
                    : 'bg-white/10 text-blue-100 hover:bg-white/20'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70">
          {filteredRooms.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              ไม่พบห้องแชทในหมวดนี้
            </div>
          ) : (
            filteredRooms.map((r) => {
              const active = r.id === selectedRoomId;
              const unread = Number(r.unreadByAdmin || 0);
              const matched = resolveRoomCustomer(r);
              const avatarUrl = resolveRoomPhoto(r, matched);
              const displayName = matched?.computedName || r.customerName || 'ลูกค้า IRIS';
              const isVip = Boolean(r.isVip || matched?.isApproved);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoomId(r.id)}
                  className={`w-full text-left p-3.5 transition-colors flex items-start gap-3 cursor-pointer ${
                    active ? 'bg-amber-50/90 border-l-4 border-l-[#0f1b4c]' : 'hover:bg-white'
                  }`}
                >
                  <CustomerAvatar photoUrl={avatarUrl} name={displayName} isVip={isVip} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`text-xs truncate flex items-center gap-1 ${unread > 0 ? 'font-black text-slate-900' : 'font-bold text-slate-700'}`}>
                        {r.pinned && <Pin size={10} className="text-amber-500 shrink-0 fill-amber-400" />}
                        <span className="truncate">{displayName}</span>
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
                    {r.adminNote && (
                      <p className="text-[9.5px] text-indigo-600 font-semibold truncate mt-0.5">
                        📝 {r.adminNote}
                      </p>
                    )}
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
            <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedRoomId('')}
                  className="md:hidden p-1.5 rounded-lg bg-slate-100 text-slate-600"
                >
                  <ChevronLeft size={18} />
                </button>
                <CustomerAvatar
                  photoUrl={selectedRoomPhoto}
                  name={matchedCustomer?.computedName || selectedRoom.customerName}
                  isVip={Boolean(selectedRoom.isVip || matchedCustomer?.isApproved)}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-black text-slate-900 flex items-center gap-1.5 truncate">
                    <span className="truncate">{matchedCustomer?.computedName || selectedRoom.customerName}</span>
                    {(selectedRoom.isVip || matchedCustomer?.isApproved) && (
                      <span className="text-[10px] font-black bg-amber-400 text-[#090e2c] px-2 py-0.5 rounded-full shrink-0">
                        VIP
                      </span>
                    )}
                    {selectedRoom.status === 'resolved' && (
                      <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full shrink-0">
                        ปิดเคสแล้ว
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {selectedRoom.customerPhone || matchedCustomer?.computedPhone
                      ? `📞 ${selectedRoom.customerPhone || matchedCustomer?.computedPhone}`
                      : 'ผู้เยี่ยมชม (Guest)'}
                    {selectedRoom.branch ? ` • สาขา${selectedRoom.branch}` : ''}
                  </div>
                </div>
              </div>

              {/* Action Toolbar */}
              <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={() => setVideoCallTrigger((v) => v + 1)}
                  className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-700 hover:to-cyan-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer shadow-2xs"
                  title="วิดีโอคอลตรวจผิวหน้าทางไกล HD (ฟรี)"
                >
                  <Video size={13} /> วิดีโอคอล
                </button>
                <button
                  type="button"
                  onClick={() => setCallTrigger((v) => v + 1)}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer shadow-2xs"
                  title="โทรเสียงผ่านแชท (ฟรี ไม่เสียค่าโทร)"
                >
                  <PhoneCall size={13} /> โทรแชท
                </button>
                {(selectedRoom.customerPhone || matchedCustomer?.computedPhone) && (
                  <a
                    href={`tel:${String(selectedRoom.customerPhone || matchedCustomer?.computedPhone).replace(/\D/g, '')}`}
                    className="px-2.5 py-1.5 rounded-xl bg-sky-100 hover:bg-sky-200 text-sky-800 text-xs font-black flex items-center gap-1"
                    title="โทรเบอร์มือถือลูกค้าโดยตรง"
                  >
                    <Phone size={13} /> โทรเบอร์
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowCouponPicker(false);
                    setShowProductPicker((v) => !v);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-black flex items-center gap-1 cursor-pointer"
                >
                  <ShoppingBag size={13} /> ส่งสินค้า
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProductPicker(false);
                    setShowCouponPicker((v) => !v);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-black flex items-center gap-1 cursor-pointer"
                >
                  <Ticket size={13} /> ส่งคูปอง
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendAdminPayload({
                      type: 'location',
                      text: 'ส่งแผนที่นำทางมาร้านศูนย์ความงามไอริส เกาะสมุย (เฉวง) ค่ะ แตะที่การ์ดเพื่อเปิด Google Maps ได้เลยนะคะ 📍',
                      card: SHOP_LOCATION_CARD,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-teal-100 hover:bg-teal-200 text-teal-800 text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="ส่งการ์ดแผนที่นำทางมาร้าน"
                >
                  <MapPin size={13} /> แผนที่
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendAdminPayload({
                      type: 'review',
                      text: 'ขอบคุณที่มาใช้บริการที่ศูนย์ความงามไอริส เกาะสมุยนะคะ 💖 ฝากรีวิว 5 ดาวบน Google Maps ให้เราด้วยนะคะ ⭐',
                      card: GOOGLE_REVIEW_CARD,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-yellow-100 hover:bg-yellow-200 text-amber-900 text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="ส่งการ์ดขอรีวิว Google Maps"
                >
                  <Star size={13} /> ขอรีวิว
                </button>

                {/* Room Management Buttons */}
                <button
                  type="button"
                  onClick={handleTogglePin}
                  className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                    selectedRoom.pinned
                      ? 'bg-amber-100 border-amber-300 text-amber-700'
                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                  }`}
                  title={selectedRoom.pinned ? 'ยกเลิกปักหมุด' : 'ปักหมุดไว้บนสุด'}
                >
                  <Pin size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleMarkUnread}
                  className="p-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-500 cursor-pointer"
                  title="ทำเครื่องหมายว่ายังไม่อ่าน"
                >
                  <MailOpen size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleToggleResolve}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer ${
                    selectedRoom.status === 'resolved'
                      ? 'bg-indigo-100 hover:bg-indigo-200 text-indigo-700'
                      : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-700'
                  }`}
                  title={selectedRoom.status === 'resolved' ? 'เปิดเคสอีกครั้ง' : 'ปิดเคส (ตอบเรียบร้อยแล้ว)'}
                >
                  {selectedRoom.status === 'resolved' ? <RotateCcw size={13} /> : <CheckCircle2 size={13} />}
                  <span className="hidden sm:inline">{selectedRoom.status === 'resolved' ? 'เปิดเคส' : 'ปิดเคส'}</span>
                </button>
                <button
                  type="button"
                  disabled={deletingRoom}
                  onClick={handleDeleteRoom}
                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 cursor-pointer disabled:opacity-50"
                  title="ลบห้องแชทนี้"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {/* Real-time WebRTC Voice & Video Consultation Call Overlay */}
            <ChatVoiceCallOverlay
              db={db}
              roomId={selectedRoomId}
              role="admin"
              myName={activeStaff?.name || activeStaff?.nickname || 'ผู้เชี่ยวชาญ IRIS'}
              peerName={matchedCustomer?.computedName || selectedRoom.customerName || 'ลูกค้า IRIS'}
              startCallTrigger={callTrigger}
              startVideoCallTrigger={videoCallTrigger}
              onCaptureSnapshot={handleSendCallSnapshot}
              onCallLogged={(summary) => sendAdminPayload({ type: 'call', text: summary }).catch(() => {})}
              onError={(msg) => showToast?.(msg)}
            />

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const isAdmin = m.sender === 'admin';
                const stickerObj = m.type === 'sticker' ? (m.card || getStickerById(m.stickerId)) : null;
                if (m.type === 'sticker' && stickerObj) {
                  return (
                    <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                      <IrisStickerArt sticker={stickerObj} size="md" />
                      <span className="text-[10px] text-slate-400 mt-1 px-1">
                        {isAdmin ? `${m.senderName || 'แอดมิน'} • ` : ''}
                        {formatTime(m.createdAtIso)}
                      </span>
                    </div>
                  );
                }
                if (m.type === 'call') {
                  return (
                    <div key={m.id} className="flex justify-center">
                      <div className="px-3.5 py-1.5 rounded-full bg-slate-200/90 text-slate-700 text-[11px] font-bold flex items-center gap-1.5">
                        <PhoneCall size={12} className="text-emerald-600" />
                        <span>{m.text || 'สายสนทนาเสียง'}</span>
                        <span className="text-slate-400">• {formatTime(m.createdAtIso)}</span>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={m.id} className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                        isAdmin
                          ? 'bg-[#0f1b4c] text-white rounded-br-sm'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                      }`}
                    >
                      {m.type === 'audio' && m.audioUrl && (
                        <ChatVoiceAudioBubble
                          audioUrl={m.audioUrl}
                          durationSec={m.durationSec || 0}
                          isMine={isAdmin}
                        />
                      )}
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
                      {m.type === 'location' && m.card && (
                        <div className="p-2.5 rounded-xl mb-1.5 bg-teal-600/20 border border-teal-300/40 text-white space-y-1">
                          <div className="text-xs font-black flex items-center gap-1">
                            <MapPin size={13} className="text-amber-300" /> {m.card.name}
                          </div>
                          <div className="text-[10.5px] text-blue-100">{m.card.hours}</div>
                          <a
                            href={m.card.mapUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[10.5px] font-black text-amber-300 underline"
                          >
                            เปิด Google Maps <ExternalLink size={10} />
                          </a>
                        </div>
                      )}
                      {m.type === 'review' && m.card && (
                        <div className="p-2.5 rounded-xl mb-1.5 bg-amber-400/20 border border-amber-300/40 text-white space-y-1">
                          <div className="text-xs font-black flex items-center gap-1 text-amber-200">
                            <Star size={13} className="fill-amber-300 text-amber-300" /> {m.card.title}
                          </div>
                          <a
                            href={m.card.reviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[10.5px] font-black text-amber-300 underline"
                          >
                            เปิดหน้ารีวิว Google Maps <ExternalLink size={10} />
                          </a>
                        </div>
                      )}
                      {m.text && m.type !== 'image' && m.type !== 'audio' && (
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
                      className="text-left p-2 rounded-xl bg-slate-50 hover:bg-amber-50 border border-slate-200 flex items-center gap-2 cursor-pointer"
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
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-black cursor-pointer"
                    >
                      🎟️ {c.code}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Sticker Picker Drawer (Custom IRIS Stickers + Recent) */}
            {showStickerPicker && (
              <div className="bg-white border-t border-slate-200 p-3 max-h-64 overflow-y-auto shrink-0 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setStickerCategory('recent')}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        stickerCategory === 'recent'
                          ? 'bg-[#0f1b4c] text-amber-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      🕒 ล่าสุด ({recentStickerIds.length})
                    </button>
                    {STICKER_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setStickerCategory(cat.id)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          stickerCategory === cat.id
                            ? 'bg-[#0f1b4c] text-amber-300'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setShowStickerPicker(false)} className="p-1 text-slate-400 shrink-0 cursor-pointer">
                    <X size={16} />
                  </button>
                </div>
                {(() => {
                  const displayedStickers =
                    stickerCategory === 'recent'
                      ? recentStickerIds.map((rid) => getStickerById(rid)).filter(Boolean)
                      : IRIS_STICKERS.filter((s) => stickerCategory === 'all' || s.category === stickerCategory);
                  if (displayedStickers.length === 0) {
                    return (
                      <div className="py-6 text-center text-xs text-slate-400">
                        ยังไม่มีสติกเกอร์ที่ใช้ล่าสุด ลองเลือกส่งจากหมวดอื่นดูก่อนนะคะ ✨
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                      {displayedStickers.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={async () => {
                            setShowStickerPicker(false);
                            setRecentStickerIds(recordRecentSticker(s.id));
                            await sendAdminPayload({
                              type: 'sticker',
                              text: `${s.emoji} ${s.label}`,
                              card: {
                                id: s.id,
                                emoji: s.emoji,
                                accent: s.accent,
                                label: s.label,
                                sub: s.sub,
                                gradient: s.gradient,
                                ring: s.ring,
                              },
                            });
                            textInputRef.current?.focus();
                          }}
                          className="rounded-2xl p-1.5 bg-slate-50/90 hover:bg-amber-50 border border-slate-100 hover:border-amber-200 hover:scale-[1.04] active:scale-95 transition-all cursor-pointer flex items-center justify-center"
                        >
                          <IrisStickerArt sticker={s} size="sm" />
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Quick Replies Bar */}
            <div className="bg-white border-t border-slate-200 px-3 pt-2 flex gap-1.5 overflow-x-auto shrink-0">
              {ADMIN_QUICK_REPLIES.map((qr) => (
                <button
                  key={qr.label}
                  type="button"
                  onClick={() => handleSendText(null, qr.text)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 text-[11px] font-bold shrink-0 transition-colors cursor-pointer"
                >
                  {qr.label}
                </button>
              ))}
            </div>

            {/* Speech-to-Text Active Banner */}
            {voiceTools.isDictating && (
              <div className="bg-rose-50 border-t border-rose-200 px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 text-xs font-black text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                  <span>กำลังฟังเสียงพูด... พูดได้เลย ข้อความจะขึ้นในช่องพิมพ์อัตโนมัติ</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      voiceTools.stopDictation();
                      voiceTools.setDictationLang((l) => (l === 'th-TH' ? 'en-US' : 'th-TH'));
                    }}
                    className="px-2 py-0.5 rounded-lg bg-white border border-rose-200 text-[10.5px] font-black text-rose-700 cursor-pointer"
                  >
                    {voiceTools.dictationLang === 'th-TH' ? '🇹🇭 ไทย' : '🇬🇧 EN'}
                  </button>
                  <button
                    type="button"
                    onClick={voiceTools.stopDictation}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10.5px] font-black cursor-pointer"
                  >
                    หยุดฟัง
                  </button>
                </div>
              </div>
            )}

            {/* Composer */}
            {voiceTools.isRecordingVoice ? (
              <div className="bg-rose-50 border-t border-rose-200 p-3 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-3 h-3 rounded-full bg-rose-500 animate-pulse shrink-0" />
                  <span className="text-sm font-black text-rose-700 tabular-nums">
                    กำลังอัดข้อความเสียง {Math.floor(voiceTools.recordingSec / 60)}:
                    {String(voiceTools.recordingSec % 60).padStart(2, '0')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={voiceTools.cancelVoiceRecording}
                    className="px-3 h-10 rounded-xl bg-white hover:bg-slate-100 border border-rose-200 text-rose-600 font-black text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={14} /> ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={voiceTools.stopAndSendVoice}
                    className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Send size={14} /> ส่งเสียง
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSendText} className="bg-white p-3 flex items-center gap-2 shrink-0">
                <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUploadImage} className="hidden" />
                <button
                  type="button"
                  disabled={uploadingImg}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer"
                  title="ส่งรูปภาพ"
                >
                  {uploadingImg ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={18} />}
                </button>
                <button
                  type="button"
                  disabled={voiceTools.uploadingVoice}
                  onClick={voiceTools.startVoiceRecording}
                  className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  title="อัดและส่งข้อความเสียง (Voice Message)"
                >
                  {voiceTools.uploadingVoice ? <Loader2 size={16} className="animate-spin" /> : <AudioLines size={18} />}
                </button>
                <div className="flex-1 min-w-0 bg-slate-100 rounded-2xl pl-4 pr-1.5 py-1 flex items-center gap-1 focus-within:ring-2 focus-within:ring-[#0f1b4c]/30">
                  <input
                    ref={textInputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="พิมพ์ข้อความ หรือแตะไมค์เพื่อพูด..."
                    className="flex-1 min-w-0 bg-transparent py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowProductPicker(false);
                      setShowCouponPicker(false);
                      setShowStickerPicker((v) => !v);
                    }}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      showStickerPicker
                        ? 'bg-amber-400 text-[#090e2c]'
                        : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-700'
                    }`}
                    title="ส่งสติกเกอร์ IRIS (71 แบบ)"
                  >
                    <Smile size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={voiceTools.toggleDictation}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      voiceTools.isDictating
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-700'
                    }`}
                    title="พูดแล้วแปลงเป็นข้อความ (Speech-to-Text)"
                  >
                    <Mic size={17} />
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!input.trim() || sending}
                  className="px-4 h-10 rounded-2xl bg-[#0f1b4c] hover:bg-[#16215a] text-amber-300 font-black text-xs flex items-center gap-1.5 disabled:opacity-40 shrink-0 cursor-pointer"
                >
                  <Send size={15} /> ส่ง
                </button>
              </form>
            )}
          </>
        )}
      </div>

      {/* RIGHT: Customer VIP, Notes & Orders Sidebar (Desktop XL) */}
      {selectedRoom && (
        <div className="hidden xl:flex w-76 border-l border-slate-200 bg-slate-50/70 flex-col p-4 overflow-y-auto space-y-4 shrink-0">
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <CustomerAvatar
                photoUrl={selectedRoomPhoto}
                name={matchedCustomer?.computedName || selectedRoom.customerName}
                isVip={Boolean(selectedRoom.isVip || matchedCustomer?.isApproved)}
                size="lg"
              />
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 truncate">
                  {matchedCustomer?.computedName || selectedRoom.customerName}
                </div>
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Phone size={11} /> {selectedRoom.customerPhone || matchedCustomer?.computedPhone || 'ยังไม่ผูกเบอร์'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${selectedRoom.isVip || matchedCustomer?.isApproved ? 'bg-amber-400 text-[#090e2c]' : 'bg-slate-200 text-slate-700'}`}>
                {selectedRoom.isVip || matchedCustomer?.isApproved ? '👑 สมาชิก VIP' : 'ลูกค้าทั่วไป'}
              </span>
              {matchedCustomer && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700">
                  คอร์ส {customerCourses.length} รายการ
                </span>
              )}
            </div>
            {matchedCustomer && onOpenCustomerProfile && (
              <button
                type="button"
                onClick={() => onOpenCustomerProfile(matchedCustomer)}
                className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-black text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <User size={13} /> เปิดแฟ้มประวัติลูกค้าเต็ม
              </button>
            )}
          </div>

          {/* Private Admin Note */}
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200 space-y-2">
            <h4 className="text-xs font-black text-slate-700 flex items-center gap-1.5">
              <StickyNote size={13} className="text-amber-500" /> โน้ตภายใน (เฉพาะแอดมินเห็น)
            </h4>
            <textarea
              rows={2}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="เช่น สนใจคอร์สหน้าใส, รอนัดพรุ่งนี้..."
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-indigo-400 resize-none"
            />
            <button
              type="button"
              disabled={savingNote}
              onClick={handleSaveAdminNote}
              className="w-full py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Save size={12} /> {savingNote ? 'กำลังบันทึก...' : 'บันทึกโน้ต'}
            </button>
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
