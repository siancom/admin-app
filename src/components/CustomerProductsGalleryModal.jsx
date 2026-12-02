import React, { useMemo, useState } from 'react';
import {
  X, Search, ShoppingBag, Calendar, Layers, Package,
  Sparkles, ZoomIn, Clock, CheckCircle2
} from 'lucide-react';
import { getFuzzyKey } from '../utils/fuzzy';
import { isRealProductRequisition } from '../utils/courseUtils';

const cleanPhone = (val) => String(val || '').replace(/\D/g, '');

const normalizeName = (val) =>
  String(val || '')
    .toLowerCase()
    .replace(/\s*([x×]\s*\d+\s*)+$/gi, '')
    .replace(/\(\s*\d+\s*(ชิ้น|ขวด|หลอด|กระปุก|กล่อง|ซอง)?\s*\)$/gi, '')
    .replace(/[^a-z0-9ก-๙]/g, '')
    .trim();

const resolveProductImage = (p) => {
  if (!p) return null;
  const direct = p.firebaseImageUrl || p.imageUrl || (typeof p.image === 'string' ? p.image : null);
  if (direct && typeof direct === 'string') {
    const first = direct.split(',')[0].trim();
    if (first.startsWith('http://') || first.startsWith('https://')) return first;
  }
  if (Array.isArray(p.images) && p.images.length > 0) {
    const first = p.images[0];
    const src = typeof first === 'string' ? first : (first?.src || first?.url);
    if (src && typeof src === 'string' && (src.startsWith('http://') || src.startsWith('https://'))) {
      return src;
    }
  }
  if (p.image && typeof p.image === 'object') {
    const src = p.image.src || p.image.url;
    if (src && typeof src === 'string' && (src.startsWith('http://') || src.startsWith('https://'))) {
      return src;
    }
  }
  const fuzzyPic = getFuzzyKey(p, ['รูปภาพ', 'image', 'imageUrl', 'img', 'photo', 'picture']);
  if (fuzzyPic && typeof fuzzyPic === 'string') {
    const first = fuzzyPic.split(',')[0].trim();
    if (first.startsWith('http://') || first.startsWith('https://')) return first;
  }
  return null;
};

const parseDateMs = (raw) => {
  if (!raw) return 0;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') return raw.toMillis();
    if (typeof raw.seconds === 'number') return raw.seconds * 1000;
  }
  const str = String(raw).trim();
  if (!str || str === '-' || str === 'ยอดยกมา') return 0;
  const iso = Date.parse(str);
  if (!Number.isNaN(iso) && str.includes('-')) return iso;
  const parts = str.split(' ')[0].split(/[/.-]/);
  if (parts.length === 3) {
    let a = parseInt(parts[0], 10);
    let b = parseInt(parts[1], 10);
    let c = parseInt(parts[2], 10);
    if (a > 1900) {
      if (a > 2500) a -= 543;
      return new Date(a, (b || 1) - 1, c || 1).getTime();
    }
    if (c > 2500) c -= 543;
    else if (c < 100) c += 2000;
    return new Date(c, (b || 1) - 1, a || 1).getTime();
  }
  return 0;
};

const formatDateLabel = (raw, ms) => {
  if (ms > 0) {
    return new Date(ms).toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: '2-digit',
    });
  }
  const str = String(raw || '').trim();
  return str && str !== '-' ? str : 'ไม่ระบุวันที่';
};

const isNonProductItemName = (name) => {
  const s = String(name || '').trim().toLowerCase();
  if (!s || s === '-' || s === 'ไม่มี' || s === 'ไม่ระบุ') return true;
  if (
    s.includes('คืนเงิน') ||
    s.includes('เติมเครดิต') ||
    s.includes('รับเครดิต') ||
    s.includes('โอนเครดิต') ||
    s.includes('หักเครดิต') ||
    s.includes('ตัดคอร์ส') ||
    s.includes('ใช้คอร์ส') ||
    s.includes('ชำระค้าง') ||
    s.includes('ค้างชำระ') ||
    s.includes('ยอดยกมา') ||
    s.startsWith('คอร์ส') ||
    s.startsWith('course') ||
    s.includes('ค่าจัดส่ง') ||
    s.includes('ค่าส่ง')
  ) {
    return true;
  }
  return false;
};

const parseRawItemSegment = (segment) => {
  let text = String(segment || '').trim();
  if (!text) return null;
  // Remove leading numbering like "1. " or "- "
  text = text.replace(/^(\d+[.)]\s*|[-•*]\s*)/, '').trim();
  let qty = 1;
  // Match trailing x2, x 2, x1 x1, ×2
  const qtyMatch = text.match(/(?:\s*[x×]\s*(\d+))+\s*$/i);
  if (qtyMatch) {
    qty = Math.max(1, parseInt(qtyMatch[1], 10) || 1);
    text = text.replace(/(?:\s*[x×]\s*\d+)+\s*$/i, '').trim();
  } else {
    const parenQty = text.match(/\((\d+)\s*(?:ชิ้น|ขวด|หลอด|กระปุก|กล่อง|ซอง)?\)\s*$/);
    if (parenQty) {
      qty = Math.max(1, parseInt(parenQty[1], 10) || 1);
      text = text.replace(/\(\d+\s*(?:ชิ้น|ขวด|หลอด|กระปุก|กล่อง|ซอง)?\)\s*$/, '').trim();
    }
  }
  if (!text || isNonProductItemName(text)) return null;
  return { name: text, qty };
};

export default function CustomerProductsGalleryModal({
  isOpen,
  customer,
  products = [],
  orders = [],
  onClose,
}) {
  const [viewMode, setViewMode] = useState('gallery'); // 'gallery' | 'timeline'
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomItem, setZoomItem] = useState(null);

  // Build fast lookup catalog from products
  const catalog = useMemo(() => {
    const byId = new Map();
    const byCode = new Map();
    const byNormName = new Map();
    const list = [];

    (products || []).forEach((p) => {
      if (!p) return;
      const name = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || p.name || '').trim();
      const code = String(getFuzzyKey(p, ['รหัส', 'col_1']) || p.code || p.sku || '').trim();
      const category = String(getFuzzyKey(p, ['หมวดหมู่', 'ประเภท', 'col_3']) || p.category || '').trim();
      const image = resolveProductImage(p);
      const norm = normalizeName(name);
      const entry = { id: p.id, name, code, category, image, norm, raw: p };
      if (p.id) byId.set(String(p.id), entry);
      if (code) byCode.set(code.toLowerCase(), entry);
      if (norm) byNormName.set(norm, entry);
      if (norm.length >= 3) list.push(entry);
    });

    const matchProduct = (itemName, itemId, itemCode) => {
      if (itemId && byId.has(String(itemId))) return byId.get(String(itemId));
      if (itemCode && byCode.has(String(itemCode).toLowerCase())) return byCode.get(String(itemCode).toLowerCase());
      const norm = normalizeName(itemName);
      if (!norm) return null;
      if (byNormName.has(norm)) return byNormName.get(norm);
      // Substring fuzzy match (prefer longest matching catalog name)
      let best = null;
      let bestScore = 0;
      for (const entry of list) {
        if (norm.includes(entry.norm) || entry.norm.includes(norm)) {
          const score = Math.min(norm.length, entry.norm.length);
          if (score >= 4 && score > bestScore) {
            bestScore = score;
            best = entry;
          }
        }
      }
      return best;
    };

    return { matchProduct };
  }, [products]);

  // Extract all received/purchased product entries from histories + orders
  const { groupedProducts, timelineGroups, totalPieces } = useMemo(() => {
    if (!customer) return { groupedProducts: [], timelineGroups: [], totalPieces: 0 };

    const entries = [];
    const seenOrderKeys = new Set();

    const pushEntry = ({
      rawName,
      qty = 1,
      itemId = null,
      itemCode = null,
      itemImage = null,
      dateRaw = '',
      dateMs = 0,
      source = 'หน้าร้าน',
      recordId = '',
    }) => {
      if (!rawName || isNonProductItemName(rawName)) return;
      const matched = catalog.matchProduct(rawName, itemId, itemCode);
      const finalName = matched?.name || rawName;
      const finalImage = matched?.image || itemImage || null;
      const key = matched?.id ? `prod_${matched.id}` : `name_${normalizeName(finalName)}`;
      if (!key || key === 'name_') return;

      entries.push({
        key,
        name: finalName,
        rawName,
        category: matched?.category || '',
        code: matched?.code || itemCode || '',
        image: finalImage,
        qty: Math.max(1, Number(qty) || 1),
        dateMs,
        dateLabel: formatDateLabel(dateRaw, dateMs),
        source,
        recordId,
      });
    };

    // 1. From customer.myHistories
    const activeHistories = (customer.myHistories || []).filter((h) => {
      if (!h) return false;
      if (h.isCancelled || h.isRefunded || h.isRefund || h.isCreditRefund) return false;
      if (h.transactionType === 'refund' || h.transactionType === 'credit_refund') return false;
      const st = String(getFuzzyKey(h, ['สถานะ', 'col_7', 'col_8', 'col_9', 'col_22']) || '').trim();
      if (st.includes('ยกเลิก') || st.includes('คืนเงิน')) return false;
      const hType = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '').trim();
      if (hType.includes('คืนเงิน') || hType === 'รับเครดิต' || hType === 'รับโอนเครดิต' || hType.includes('เติมเครดิต')) return false;
      return true;
    });

    activeHistories.forEach((h, hIdx) => {
      const orderRef = h.orderId || h.orderNo || h.billNo || h.receiptNo;
      if (orderRef) seenOrderKeys.add(String(orderRef).trim());

      const hType = String(getFuzzyKey(h, ['ประเภท', 'col_4']) || '').trim();
      const dateRaw = h.createdAt || h.timestamp || getFuzzyKey(h, ['วันที่', 'col_1']) || '';
      const dateMs = parseDateMs(h.createdAt || h.timestamp) || parseDateMs(getFuzzyKey(h, ['วันที่', 'col_1']));
      const source = hType.includes('เบิก') || h.isCreditRequisition
        ? 'เบิกเครดิต/คอร์ส'
        : h.source === 'LIFF' || h.channel === 'LIFF'
          ? 'สั่งซื้อออนไลน์'
          : h.source === 'SHOPEE'
            ? 'Shopee'
            : hType.includes('POS') || h.source === 'POS'
              ? 'ซื้อหน้าร้าน'
              : 'ประวัติคลินิก';

      const arrItems = Array.isArray(h.items) ? h.items : (Array.isArray(h.cartItems) ? h.cartItems : null);
      if (arrItems && arrItems.length > 0) {
        arrItems.forEach((it, iIdx) => {
          if (!it) return;
          if (it.isCourse || it.type === 'course' || String(it.category || '').includes('คอร์ส')) return;
          const itName = String(it.name || it.productName || it.title || '').trim();
          const itQty = Number(it.qty || it.quantity || 1);
          const itImg = resolveProductImage(it);
          pushEntry({
            rawName: itName,
            qty: itQty,
            itemId: it.productId || it.id,
            itemCode: it.sku || it.code,
            itemImage: itImg,
            dateRaw,
            dateMs,
            source,
            recordId: `${h.id || hIdx}_${iIdx}`,
          });
        });
        return;
      }

      // Fallback: string fields (legacy / POS text summary)
      const rawProduct = String(getFuzzyKey(h, ['สินค้า', 'col_18', 'รายการสินค้า', 'รายการเบิก']) || '').trim();
      const rawAction = String(getFuzzyKey(h, ['รายการ', 'col_23']) || '').trim();
      const textToParse = isRealProductRequisition(rawProduct)
        ? rawProduct
        : (hType.includes('สินค้า') || hType.includes('เบิก') || hType.includes('POS'))
          ? rawAction
          : '';

      if (textToParse) {
        textToParse
          .split(/[,;\n+]+/)
          .map(parseRawItemSegment)
          .filter(Boolean)
          .forEach((seg, sIdx) => {
            pushEntry({
              rawName: seg.name,
              qty: seg.qty,
              dateRaw,
              dateMs,
              source,
              recordId: `${h.id || hIdx}_s${sIdx}`,
            });
          });
      }
    });

    // 2. From online / LIFF orders matching customer phone or lineUid
    const custPhone = cleanPhone(customer.computedPhone || customer.phone);
    const custLineUid = customer.lineUid || '';
    (orders || []).forEach((o, oIdx) => {
      if (!o) return;
      const oPhone = cleanPhone(o.customerPhone || o.phone || o.cleanPhone);
      const matchPhone = custPhone.length >= 9 && oPhone === custPhone;
      const matchLine = custLineUid && (o.lineUid === custLineUid || o.userId === custLineUid);
      if (!matchPhone && !matchLine) return;

      if (o.isCancelled || o.isRefunded) return;
      const st = String(o.status || '').trim();
      if (st.includes('ยกเลิก') || st.includes('คืนเงิน')) return;

      const oKey = String(o.id || o.orderNo || '').trim();
      if (oKey && seenOrderKeys.has(oKey)) return;
      if (o.orderNo && seenOrderKeys.has(String(o.orderNo).trim())) return;

      const dateRaw = o.createdAt || o.orderDate || o.date || '';
      const dateMs = parseDateMs(dateRaw);
      const source = o.source === 'SHOPEE' ? 'Shopee' : 'สั่งซื้อออนไลน์';
      const arrItems = Array.isArray(o.items) ? o.items : (Array.isArray(o.cartItems) ? o.cartItems : []);

      arrItems.forEach((it, iIdx) => {
        if (!it) return;
        if (it.isCourse || it.type === 'course' || String(it.category || '').includes('คอร์ส')) return;
        const itName = String(it.name || it.productName || it.title || '').trim();
        const itQty = Number(it.qty || it.quantity || 1);
        const itImg = resolveProductImage(it);
        pushEntry({
          rawName: itName,
          qty: itQty,
          itemId: it.productId || it.id,
          itemCode: it.sku || it.code,
          itemImage: itImg,
          dateRaw,
          dateMs,
          source,
          recordId: `ord_${o.id || oIdx}_${iIdx}`,
        });
      });
    });

    // Group by product for Gallery Grid
    const groupMap = new Map();
    entries.forEach((e) => {
      if (!groupMap.has(e.key)) {
        groupMap.set(e.key, {
          key: e.key,
          name: e.name,
          category: e.category,
          code: e.code,
          image: e.image,
          totalQty: 0,
          times: 0,
          latestMs: 0,
          latestDateLabel: e.dateLabel,
          sources: new Set(),
          history: [],
        });
      }
      const g = groupMap.get(e.key);
      if (!g.image && e.image) g.image = e.image;
      g.totalQty += e.qty;
      g.times += 1;
      g.sources.add(e.source);
      g.history.push({
        dateLabel: e.dateLabel,
        dateMs: e.dateMs,
        qty: e.qty,
        source: e.source,
      });
      if (e.dateMs >= g.latestMs) {
        g.latestMs = e.dateMs;
        g.latestDateLabel = e.dateLabel;
      }
    });

    const grouped = Array.from(groupMap.values())
      .map((g) => ({
        ...g,
        sources: Array.from(g.sources),
        history: g.history.sort((a, b) => b.dateMs - a.dateMs),
      }))
      .sort((a, b) => {
        if (b.latestMs !== a.latestMs) return b.latestMs - a.latestMs;
        return b.totalQty - a.totalQty;
      });

    // Group by date for Timeline view
    const dateMap = new Map();
    entries
      .slice()
      .sort((a, b) => b.dateMs - a.dateMs)
      .forEach((e) => {
        const dKey = `${e.dateLabel}_${e.source}`;
        if (!dateMap.has(dKey)) {
          dateMap.set(dKey, {
            key: dKey,
            dateLabel: e.dateLabel,
            dateMs: e.dateMs,
            source: e.source,
            items: [],
          });
        }
        dateMap.get(dKey).items.push(e);
      });

    const timeline = Array.from(dateMap.values()).sort((a, b) => b.dateMs - a.dateMs);
    const pieces = entries.reduce((sum, e) => sum + e.qty, 0);

    return { groupedProducts: grouped, timelineGroups: timeline, totalPieces: pieces };
  }, [customer, orders, catalog]);

  const filteredGallery = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groupedProducts;
    return groupedProducts.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.code.toLowerCase().includes(q)
    );
  }, [groupedProducts, searchQuery]);

  const filteredTimeline = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return timelineGroups;
    return timelineGroups
      .map((grp) => ({
        ...grp,
        items: grp.items.filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            it.category.toLowerCase().includes(q) ||
            grp.dateLabel.toLowerCase().includes(q)
        ),
      }))
      .filter((grp) => grp.items.length > 0);
  }, [timelineGroups, searchQuery]);

  if (!isOpen || !customer) return null;

  const custName = customer.computedName || 'ลูกค้าทั่วไป';
  const custNickname = customer.computedNickname || customer.nickname || '';

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col border border-gray-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-pink-600 via-rose-500 to-orange-500 text-white p-4 sm:p-5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-pink-100 text-xs font-bold mb-1">
                <Sparkles size={14} />
                <span>ประวัติครีม & สินค้าที่ลูกค้าเคยได้รับทั้งหมด</span>
              </div>
              <h3 className="text-lg sm:text-xl font-black truncate flex items-center gap-2 flex-wrap">
                <span>{custName}</span>
                {custNickname && (
                  <span className="text-xs font-bold bg-white/20 px-2 py-0.5 rounded-full">
                    ({custNickname})
                  </span>
                )}
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-2 text-xs font-bold">
                <span className="bg-white/20 px-2.5 py-1 rounded-full flex items-center gap-1">
                  <ShoppingBag size={12} /> {groupedProducts.length} รายการสินค้า
                </span>
                <span className="bg-white/20 px-2.5 py-1 rounded-full flex items-center gap-1">
                  <Package size={12} /> รวมทั้งหมด {totalPieces} ชิ้น
                </span>
                {groupedProducts[0]?.latestDateLabel && (
                  <span className="bg-white/20 px-2.5 py-1 rounded-full flex items-center gap-1">
                    <Clock size={12} /> ล่าสุด: {groupedProducts[0].latestDateLabel}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              title="ปิดหน้าต่าง"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Search & View Switcher */}
        <div className="p-3 sm:p-4 bg-gray-50 border-b border-gray-200 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between shrink-0">
          <div className="flex items-center bg-white border border-gray-200 rounded-xl px-3 py-2 flex-1">
            <Search size={16} className="text-gray-400 mr-2 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อครีม, สินค้า, หมวดหมู่..."
              className="w-full text-sm outline-none bg-transparent"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-gray-400 hover:text-gray-600 ml-1 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="flex bg-gray-200/80 p-1 rounded-xl shrink-0">
            <button
              onClick={() => setViewMode('gallery')}
              className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'gallery'
                  ? 'bg-white text-rose-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <Layers size={14} /> รูปสินค้าทั้งหมด ({filteredGallery.length})
            </button>
            <button
              onClick={() => setViewMode('timeline')}
              className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'timeline'
                  ? 'bg-white text-rose-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <Calendar size={14} /> ไทม์ไลน์ตามวันที่ ({filteredTimeline.length})
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar bg-slate-50/60">
          {groupedProducts.length === 0 ? (
            <div className="text-center py-16">
              <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-300 flex items-center justify-center mx-auto mb-3">
                <ShoppingBag size={32} />
              </div>
              <p className="font-black text-gray-700 text-base">ยังไม่มีประวัติการซื้อหรือรับสินค้า/ครีม</p>
              <p className="text-xs text-gray-400 mt-1">
                เมื่อลูกค้าซื้อสินค้าผ่าน POS, ออนไลน์ หรือเบิกครีมจากเครดิต ระบบจะรวบรวมรูปภาพมาแสดงที่นี่อัตโนมัติ
              </p>
            </div>
          ) : viewMode === 'gallery' ? (
            filteredGallery.length === 0 ? (
              <div className="text-center py-12 text-gray-400 text-sm font-bold">
                ไม่พบสินค้าที่ตรงกับคำค้นหา "{searchQuery}"
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
                {filteredGallery.map((item) => (
                  <div
                    key={item.key}
                    className="bg-white rounded-2xl border border-gray-200/80 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col group"
                  >
                    {/* Product Photo */}
                    <div
                      onClick={() => item.image && setZoomItem(item)}
                      className={`relative aspect-square bg-gradient-to-br from-rose-50 via-white to-orange-50 flex items-center justify-center overflow-hidden ${
                        item.image ? 'cursor-zoom-in' : ''
                      }`}
                    >
                      {item.image ? (
                        <>
                          <img
                            src={item.image}
                            alt={item.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <span className="opacity-0 group-hover:opacity-100 bg-white/90 text-gray-800 rounded-full p-2 shadow-md transition-opacity">
                              <ZoomIn size={16} />
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center text-rose-300 p-4 text-center">
                          <Package size={36} strokeWidth={1.6} />
                          <span className="text-[10px] font-bold text-gray-400 mt-1.5">ไม่มีรูปสินค้า</span>
                        </div>
                      )}

                      {/* Quantity Badge */}
                      <div className="absolute top-2 right-2 bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-md">
                        รวม {item.totalQty} ชิ้น
                      </div>
                      {item.times > 1 && (
                        <div className="absolute top-2 left-2 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-md">
                          ใช้ซ้ำ {item.times} รอบ
                        </div>
                      )}
                    </div>

                    {/* Details */}
                    <div className="p-3 flex-1 flex flex-col">
                      {item.category && (
                        <span className="text-[10px] font-bold text-rose-500 mb-0.5 truncate">
                          {item.category}
                        </span>
                      )}
                      <h4
                        className="text-xs sm:text-sm font-black text-gray-800 leading-snug line-clamp-2 mb-2"
                        title={item.name}
                      >
                        {item.name}
                      </h4>

                      <div className="mt-auto space-y-1.5 pt-2 border-t border-gray-100">
                        <div className="flex items-center justify-between text-[10px] text-gray-500 font-bold">
                          <span className="flex items-center gap-1">
                            <Calendar size={11} className="text-rose-400" />
                            ล่าสุด: {item.latestDateLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {item.sources.map((src) => (
                            <span
                              key={src}
                              className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600"
                            >
                              {src}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            /* Timeline View */
            filteredTimeline.length === 0 ? (
              <div className="text-center py-12 text-gray-400 text-sm font-bold">
                ไม่พบประวัติที่ตรงกับคำค้นหา "{searchQuery}"
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTimeline.map((grp) => (
                  <div
                    key={grp.key}
                    className="bg-white rounded-2xl border border-gray-200/80 p-3.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-gray-100">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                          <Calendar size={14} />
                        </span>
                        <div>
                          <div className="text-xs sm:text-sm font-black text-gray-800">{grp.dateLabel}</div>
                          <div className="text-[10px] text-gray-400 font-bold">{grp.source}</div>
                        </div>
                      </div>
                      <span className="text-[11px] font-black text-rose-600 bg-rose-50 px-2.5 py-1 rounded-full">
                        {grp.items.reduce((s, x) => s + x.qty, 0)} ชิ้น
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {grp.items.map((it, idx) => (
                        <div
                          key={`${it.recordId}_${idx}`}
                          className="flex items-center gap-3 p-2 rounded-xl bg-slate-50 border border-gray-100"
                        >
                          <div
                            onClick={() => it.image && setZoomItem(it)}
                            className={`w-12 h-12 rounded-xl bg-white border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center ${
                              it.image ? 'cursor-zoom-in' : ''
                            }`}
                          >
                            {it.image ? (
                              <img
                                src={it.image}
                                alt={it.name}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <Package size={20} className="text-rose-300" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-gray-800 line-clamp-2 leading-snug">
                              {it.name}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5 text-[10px] font-bold text-gray-500">
                              <span className="text-rose-600 flex items-center gap-0.5">
                                <CheckCircle2 size={10} /> จำนวน {it.qty} ชิ้น
                              </span>
                              {it.category && <span className="truncate">• {it.category}</span>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>

      {/* Lightbox Zoom */}
      {zoomItem && (
        <div
          className="fixed inset-0 z-[130] bg-black/85 flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            e.stopPropagation();
            setZoomItem(null);
          }}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setZoomItem(null)}
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
            >
              <X size={18} />
            </button>
            <img
              src={zoomItem.image}
              alt={zoomItem.name}
              className="w-full max-h-[65vh] object-contain bg-gray-50"
              referrerPolicy="no-referrer"
            />
            <div className="p-4 border-t border-gray-100">
              <h4 className="font-black text-gray-900 text-base">{zoomItem.name}</h4>
              <div className="flex flex-wrap gap-2 mt-1.5 text-xs font-bold text-gray-500">
                {zoomItem.totalQty && (
                  <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full">
                    รับไปแล้วรวม {zoomItem.totalQty} ชิ้น
                  </span>
                )}
                {zoomItem.latestDateLabel && (
                  <span className="bg-gray-100 px-2 py-0.5 rounded-full">
                    ล่าสุด: {zoomItem.latestDateLabel}
                  </span>
                )}
              </div>
              {Array.isArray(zoomItem.history) && zoomItem.history.length > 0 && (
                <div className="mt-3 pt-2 border-t border-gray-100 max-h-28 overflow-y-auto space-y-1">
                  <div className="text-[11px] font-bold text-gray-400">ประวัติการรับ/ซื้อ:</div>
                  {zoomItem.history.map((h, i) => (
                    <div key={i} className="flex justify-between text-xs text-gray-700">
                      <span>{h.dateLabel} ({h.source})</span>
                      <span className="font-bold text-rose-600">x{h.qty}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

