import React, { useState, useEffect } from 'react';
import {
  X,
  Package,
  Upload,
  Star,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  Loader2,
  CheckCircle2,
  Plus,
  Image as ImageIcon,
  ArrowLeft,
  ArrowRight,
  Scale,
  Camera,
} from 'lucide-react';
import { addDoc, updateDoc, doc, collection, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../config/firebase';
import { getFuzzyKey } from '../utils/fuzzy';
import { parseNumber } from '../utils/parse';

const SKIN_TYPE_OPTIONS = [
  'ทุกสภาพผิว',
  'ผิวแพ้ง่าย',
  'ผิวมัน / เป็นสิวง่าย',
  'ผิวแห้ง / ขาดน้ำ',
  'ผิวผสม',
  'ผิวมีฝ้า กระ จุดด่างดำ',
  'ผิวมีริ้วรอย',
];

const CATEGORY_SUGGESTIONS = [
  'IRIS',
  'เซรั่ม / บำรุงผิวหน้า',
  'ครีมกันแดด',
  'ทำความสะอาดผิวหน้า',
  'สมุนไพรพอกหน้า',
  'ดูแลสิว / รอยสิว',
  'ดูแลฝ้า กระ จุดด่างดำ',
  'บำรุงรอบดวงตา',
  'เซ็ตสุดคุ้ม',
  'อื่นๆ',
];

function extractInitialImages(p) {
  if (!p) return [];
  const list = [];
  if (Array.isArray(p.images)) {
    p.images.forEach((u) => {
      const s = typeof u === 'string' ? u.trim() : (u?.src || u?.url || '').trim();
      if (s && s.startsWith('http') && !list.includes(s)) list.push(s);
    });
  }
  const fb = typeof p.firebaseImageUrl === 'string' ? p.firebaseImageUrl : '';
  const raw = String(getFuzzyKey(p, ['รูปภาพ', 'รูป', 'image', 'img', 'col_13']) || '');
  [fb, raw].forEach((str) => {
    if (!str) return;
    str
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('http'))
      .forEach((s) => {
        if (!list.includes(s)) list.push(s);
      });
  });
  return list.slice(0, 8);
}

export default function ProductEditorModal({
  isOpen,
  onClose,
  product = null, // null = Create new product, object = Edit existing product
  allProducts = [],
  branches = [],
  defaultBranch = 'เฉวง',
  triggerToast,
}) {
  const isEdit = Boolean(product?.id);

  const [form, setForm] = useState({
    code: '',
    name: '',
    category: 'IRIS',
    brand: 'IRIS Queen Nature',
    fdaNumber: '',
    netVolume: '',
    weightGrams: '',
    shelfLife: '24 เดือน',
    skinTypes: ['ทุกสภาพผิว'],
    price: '',
    memberPrice: '',
    cost: '',
    initialStock: '0',
    images: [],
    highlights: '',
    details: '',
    ingredients: '',
    howToUse: '',
    warnings: 'หากเกิดอาการระคายเคือง ควรหยุดใช้และปรึกษาแพทย์หรือเภสัชกร ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล',
    seoTags: '',
    showInCustomerApp: true,
    variants: [],
    bundleItems: [],
    bundlePrice: '',
  });

  const [bundleSearch, setBundleSearch] = useState('');
  const [variantSearch, setVariantSearch] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCheckingAI, setIsCheckingAI] = useState(false);
  const [isScanningLabel, setIsScanningLabel] = useState(false);
  const [aiReport, setAiReport] = useState(null);
  const labelFileInputRef = React.useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setAiReport(null);
    setNewImageUrl('');
    if (product) {
      setForm({
        code: String(getFuzzyKey(product, ['รหัส', 'col_1']) || ''),
        name: String(getFuzzyKey(product, ['ชื่อสินค้า', 'col_2']) || ''),
        category: String(getFuzzyKey(product, ['หมวดสินค้า']) || 'IRIS'),
        brand: String(product.brand || 'IRIS Queen Nature'),
        fdaNumber: String(product.fdaNumber || product['เลขจดแจ้ง'] || ''),
        netVolume: String(product.netVolume || product['ปริมาณสุทธิ'] || ''),
        weightGrams: String(product.weightGrams || ''),
        shelfLife: String(product.shelfLife || '24 เดือน'),
        skinTypes: Array.isArray(product.skinTypes) && product.skinTypes.length > 0 ? product.skinTypes : ['ทุกสภาพผิว'],
        price: String(parseNumber(getFuzzyKey(product, ['ราคาขายเต็ม', 'ราคา', 'col_6'])) || ''),
        memberPrice: String(parseNumber(getFuzzyKey(product, ['ราคาสมาชิก', 'col_10'])) || ''),
        cost: String(parseNumber(getFuzzyKey(product, ['ต้นทุน', 'col_5'])) || ''),
        initialStock: '0',
        images: extractInitialImages(product),
        highlights: String(product.highlights || ''),
        details: String(
          getFuzzyKey(product, ['รายละเอียดสินค้า', 'รายละเอียด', 'รายละเอียดสินค้า (ถ้ามี)', 'details', 'description', 'col_11']) || ''
        ),
        ingredients: String(product.ingredients || ''),
        howToUse: String(product.howToUse || ''),
        warnings: String(
          product.warnings ||
            'หากเกิดอาการระคายเคือง ควรหยุดใช้และปรึกษาแพทย์หรือเภสัชกร ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล'
        ),
        seoTags: Array.isArray(product.seoTags) ? product.seoTags.join(', ') : String(product.seoTags || ''),
        showInCustomerApp: product.showInCustomerApp !== false && !product.isStoreUseOnly,
        variants: Array.isArray(product.variants) ? product.variants : [],
        bundleItems: Array.isArray(product.bundleItems) ? product.bundleItems : [],
        bundlePrice: String(parseNumber(product.bundlePrice) || ''),
      });
    } else {
      setForm({
        code: `IRIS-${Date.now().toString().slice(-5)}`,
        name: '',
        category: 'IRIS',
        brand: 'IRIS Queen Nature',
        fdaNumber: '',
        netVolume: '',
        weightGrams: '',
        shelfLife: '24 เดือน',
        skinTypes: ['ทุกสภาพผิว'],
        price: '',
        memberPrice: '',
        cost: '',
        initialStock: '10',
        images: [],
        highlights: '',
        details: '',
        ingredients: '',
        howToUse: '',
        warnings: 'หากเกิดอาการระคายเคือง ควรหยุดใช้และปรึกษาแพทย์หรือเภสัชกร ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล',
        seoTags: '',
        showInCustomerApp: true,
        variants: [],
        bundleItems: [],
        bundlePrice: '',
      });
    }
    setBundleSearch('');
    setVariantSearch('');
  }, [isOpen, product]);

  if (!isOpen) return null;

  const handleMultiImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 8 - form.images.length);
    if (remainingSlots === 0) {
      triggerToast?.('อัปโหลดได้สูงสุด 8 รูปต่อสินค้าครับ', 'error');
      return;
    }

    const toUpload = files.filter((f) => f.type.startsWith('image/')).slice(0, remainingSlots);
    if (toUpload.length === 0) {
      triggerToast?.('กรุณาเลือกไฟล์รูปภาพเท่านั้น', 'error');
      return;
    }

    setIsUploading(true);
    try {
      const uploadedUrls = [];
      for (const file of toUpload) {
        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storageRef = ref(storage, `products/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${cleanName}`);
        await uploadBytes(storageRef, file);
        const url = await getDownloadURL(storageRef);
        uploadedUrls.push(url);
      }
      setForm((prev) => ({ ...prev, images: [...prev.images, ...uploadedUrls].slice(0, 8) }));
      triggerToast?.(`อัปโหลดรูปภาพสำเร็จ ${uploadedUrls.length} รูป ✅`, 'success');
    } catch (err) {
      console.error('Multi upload error:', err);
      triggerToast?.('อัปโหลดรูปภาพไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const url = newImageUrl.trim();
    if (!url || !url.startsWith('http')) {
      triggerToast?.('กรุณาวางลิงก์รูปภาพที่ขึ้นต้นด้วย https://', 'error');
      return;
    }
    if (form.images.length >= 8) {
      triggerToast?.('เพิ่มได้สูงสุด 8 รูปครับ', 'error');
      return;
    }
    if (!form.images.includes(url)) {
      setForm((prev) => ({ ...prev, images: [...prev.images, url] }));
    }
    setNewImageUrl('');
  };

  const setAsCover = (idx) => {
    if (idx === 0) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [picked] = next.splice(idx, 1);
      next.unshift(picked);
      return { ...prev, images: next };
    });
  };

  const moveImage = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= form.images.length) return;
    setForm((prev) => {
      const next = [...prev.images];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, images: next };
    });
  };

  const removeImage = (idx) => {
    setForm((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== idx) }));
  };

  const toggleSkinType = (st) => {
    setForm((prev) => {
      const exists = prev.skinTypes.includes(st);
      const next = exists ? prev.skinTypes.filter((x) => x !== st) : [...prev.skinTypes, st];
      return { ...prev, skinTypes: next.length > 0 ? next : ['ทุกสภาพผิว'] };
    });
  };

  const handleRunAiCompliance = async () => {
    if (!form.name.trim() && !form.details.trim() && !form.highlights.trim()) {
      triggerToast?.('กรุณากรอกชื่อสินค้าหรือคำอธิบายก่อนให้ AI ตรวจสอบ', 'error');
      return;
    }
    setIsCheckingAI(true);
    setAiReport(null);
    try {
      const res = await fetch(
        'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiCheckProductCompliance',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productName: form.name,
            category: form.category,
            fdaNumber: form.fdaNumber,
            highlights: form.highlights,
            description: form.details,
            ingredients: form.ingredients,
            howToUse: form.howToUse,
            warnings: form.warnings,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.compliance) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setAiReport(data.compliance);
      triggerToast?.('AI ตรวจสอบคำโฆษณาตามกฎหมาย อย. เสร็จสิ้น ⚖️', 'success');
    } catch (err) {
      console.error('AI compliance error:', err);
      triggerToast?.('ตรวจ AI ไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      setIsCheckingAI(false);
    }
  };

  const handleApplyAiRewrite = () => {
    if (!aiReport?.rewritten) return;
    const rw = aiReport.rewritten;
    setForm((prev) => ({
      ...prev,
      highlights: rw.highlights || prev.highlights,
      details: rw.description || prev.details,
      howToUse: rw.howToUse || prev.howToUse,
      warnings: rw.warnings || prev.warnings,
    }));
    triggerToast?.('นำคำอธิบายที่ AI ปรับให้ถูกกฎหมาย อย. ไปใช้เรียบร้อย ✅', 'success');
  };

  // 📸 AI สแกนรูปฉลากสินค้าเพื่อกรอก เลข อย., ปริมาตร, จุดเด่น, ส่วนประกอบ, วิธีใช้, คำเตือน อัตโนมัติ
  const handleScanProductLabel = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsScanningLabel(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => {
          const img = new Image();
          img.onerror = reject;
          img.onload = () => {
            const scale = Math.min(1, 1280 / img.width);
            const w = Math.round(img.width * scale);
            const h = Math.round(img.height * scale);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.85));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });

      const res = await fetch('https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiScanProductLabel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          imageMimeType: 'image/jpeg',
          productName: form.name || '',
        }),
      });
      const json = await res.json();
      if (!json?.ok || !json?.data) {
        throw new Error(json?.error || 'AI ไม่สามารถอ่านฉลากได้');
      }

      const d = json.data;
      const validSkinTypes = (d.skinTypes || []).filter((s) => SKIN_TYPE_OPTIONS.includes(s));

      setForm((prev) => ({
        ...prev,
        fdaNumber: d.fdaNumber || prev.fdaNumber,
        netVolume: d.netVolume || prev.netVolume,
        brand: d.brand || prev.brand,
        highlights: d.highlights || prev.highlights,
        details: d.details || prev.details,
        ingredients: d.ingredients || prev.ingredients,
        howToUse: d.howToUse || prev.howToUse,
        warnings: d.warnings || prev.warnings,
        skinTypes: validSkinTypes.length > 0 ? validSkinTypes : prev.skinTypes,
      }));

      const filledParts = [];
      if (d.fdaNumber) filledParts.push(`เลข อย. ${d.fdaNumber}`);
      if (d.netVolume) filledParts.push(`ปริมาณ ${d.netVolume}`);
      if (d.ingredients) filledParts.push('ส่วนประกอบ');
      if (d.howToUse) filledParts.push('วิธีใช้');
      triggerToast?.(
        `📸 สแกนฉลากสำเร็จ! เติม ${filledParts.length > 0 ? filledParts.join(' • ') : 'รายละเอียดสินค้า'} เรียบร้อย ✅`,
        'success'
      );
    } catch (err) {
      console.error('AI scan label error:', err);
      triggerToast?.('สแกนฉลากไม่สำเร็จ: ' + (err.message || 'กรุณาลองถ่ายให้ชัดขึ้น'), 'error');
    } finally {
      setIsScanningLabel(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.code.trim()) {
      triggerToast?.('กรุณากรอกรหัสสินค้าและชื่อสินค้า', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const primaryImg = form.images[0] || '';
      const seoTagsArray = String(form.seoTags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        รหัส: String(form.code).trim(),
        ชื่อสินค้า: String(form.name).trim(),
        หมวดสินค้า: String(form.category || 'IRIS').trim(),
        ราคาขายเต็ม: String(form.price || '0'),
        ราคา: String(form.price || '0'),
        ราคาสมาชิก: String(form.memberPrice || ''),
        ต้นทุน: String(form.cost || '0'),
        รูปภาพ: primaryImg,
        firebaseImageUrl: primaryImg,
        images: form.images,
        รายละเอียดสินค้า: String(form.details || ''),
        brand: String(form.brand || 'IRIS Queen Nature').trim(),
        fdaNumber: String(form.fdaNumber || '').trim(),
        เลขจดแจ้ง: String(form.fdaNumber || '').trim(),
        netVolume: String(form.netVolume || '').trim(),
        ปริมาณสุทธิ: String(form.netVolume || '').trim(),
        weightGrams: Number(form.weightGrams || 0) || 0,
        shelfLife: String(form.shelfLife || '').trim(),
        skinTypes: form.skinTypes,
        highlights: String(form.highlights || '').trim(),
        ingredients: String(form.ingredients || '').trim(),
        howToUse: String(form.howToUse || '').trim(),
        warnings: String(form.warnings || '').trim(),
        seoTags: seoTagsArray,
        variants: (form.variants || [])
          .filter((v) => String(v.name || '').trim())
          .map((v, i) => ({
            id: v.id || `var-${Date.now()}-${i}`,
            name: String(v.name || '').trim(),
            price: parseNumber(v.price) || 0,
            memberPrice: parseNumber(v.memberPrice) || 0,
            linkedProductId: String(v.linkedProductId || ''),
            linkedSku: String(v.linkedSku || ''),
            image: String(v.image || ''),
          })),
        isBundle: Array.isArray(form.bundleItems) && form.bundleItems.length > 0,
        bundleItems: (form.bundleItems || []).map((b) => ({
          id: String(b.id || b.productId || ''),
          name: String(b.name || '').trim(),
          price: parseNumber(b.price) || 0,
          memberPrice: parseNumber(b.memberPrice) || 0,
          qty: Math.max(1, Number(b.qty) || 1),
          image: String(b.image || ''),
        })),
        bundlePrice: parseNumber(form.bundlePrice) || 0,
        showInCustomerApp: Boolean(form.showInCustomerApp),
        ...(form.showInCustomerApp ? { isStoreUseOnly: false } : {}),
        ...(aiReport
          ? {
              fdaComplianceStatus: aiReport.status || 'safe',
              fdaComplianceScore: Number(aiReport.score || 100),
              fdaComplianceCheckedAt: new Date().toISOString(),
            }
          : {}),
        updatedAt: serverTimestamp(),
      };

      if (isEdit) {
        await updateDoc(doc(db, 'products', product.id), payload);
        triggerToast?.('บันทึกการแก้ไขสินค้าเรียบร้อย ✅', 'success');
      } else {
        const initBranch = defaultBranch || branches?.[0]?.name || 'เฉวง';
        const initQty = Math.max(0, Number(form.initialStock || 0));
        await addDoc(collection(db, 'products'), {
          ...payload,
          stockByBranch: { [initBranch]: initQty },
          จำนวนคงเหลือ: initQty,
          createdAt: serverTimestamp(),
        });
        triggerToast?.('เพิ่มสินค้าใหม่เรียบร้อย ✅', 'success');
      }
      onClose();
    } catch (err) {
      console.error('Save product error:', err);
      triggerToast?.('บันทึกสินค้าไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[80] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[94vh] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Package size={20} />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">
                {isEdit ? 'แก้ไขรายละเอียดสินค้า (มาตรฐาน E-Commerce)' : 'เพิ่มสินค้าใหม่ (มาตรฐาน E-Commerce)'}
              </h3>
              <p className="text-xs text-slate-500">
                เพิ่มรูปได้สูงสุด 8 รูป • สเปกสินค้าครบชุด • AI ช่วยตรวจคำโฆษณาตามกฎหมาย อย. ไทย
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* 1. Multi-Image Gallery */}
          <div className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                <ImageIcon size={16} className="text-indigo-600" />
                <span>รูปภาพสินค้า ({form.images.length}/8 รูป)</span>
                <span className="text-[10px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                  รูปแรก = รูปปกหลัก
                </span>
              </h4>
              <label
                className={`cursor-pointer px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all ${
                  isUploading || form.images.length >= 8 ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                {isUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                <span>{isUploading ? 'กำลังอัปโหลด...' : 'อัปโหลดหลายรูปพร้อมกัน'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleMultiImageUpload}
                  className="hidden"
                  disabled={isUploading || form.images.length >= 8}
                />
              </label>
            </div>

            {/* Thumbnail Grid */}
            {form.images.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {form.images.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className={`relative rounded-2xl overflow-hidden border-2 bg-white group ${
                      idx === 0 ? 'border-amber-400 shadow-md' : 'border-slate-200'
                    }`}
                  >
                    <div className="aspect-square bg-slate-100">
                      <img src={url} alt={`Product ${idx + 1}`} className="w-full h-full object-cover" />
                    </div>
                    {idx === 0 && (
                      <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[9px] font-black shadow-sm flex items-center gap-0.5">
                        <Star size={9} className="fill-slate-900" /> รูปปกหลัก
                      </span>
                    )}
                    <div className="p-1.5 bg-white/95 border-t border-slate-100 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => setAsCover(idx)}
                            className="px-1.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-[10px] font-bold cursor-pointer"
                            title="ตั้งเป็นรูปปกหลัก"
                          >
                            ตั้งปก
                          </button>
                        )}
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => moveImage(idx, -1)}
                            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title="เลื่อนซ้าย"
                          >
                            <ArrowLeft size={11} />
                          </button>
                        )}
                        {idx < form.images.length - 1 && (
                          <button
                            type="button"
                            onClick={() => moveImage(idx, 1)}
                            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title="เลื่อนขวา"
                          >
                            <ArrowRight size={11} />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeImage(idx)}
                        className="p-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                        title="ลบรูปนี้"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border-2 border-dashed border-slate-300 rounded-2xl p-6 text-center text-xs text-slate-500">
                ยังไม่มีรูปสินค้า กดปุ่ม <strong>“อัปโหลดหลายรูปพร้อมกัน”</strong> ด้านบน หรือวางลิงก์รูปภาพด้านล่างได้เลยครับ
              </div>
            )}

            {/* Add by URL */}
            <div className="flex gap-2">
              <input
                type="text"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                placeholder="หรือวาง URL รูปภาพเพิ่มเติม (https://...) แล้วกดเพิ่ม"
                className="flex-1 px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleAddImageUrl}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} /> เพิ่มลิงก์รูป
              </button>
            </div>
          </div>

          {/* 2. Basic Info & E-Commerce Specs */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
            <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
              <Package size={16} className="text-blue-600" /> ข้อมูลพื้นฐาน &amp; สเปกสินค้า
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  รหัสสินค้า (SKU / บาร์โค้ด) <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  ชื่อสินค้า <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="เช่น เซรั่มบำรุงผิวหน้าสูตรสมุนไพร IRIS Absolute Gold 30ml"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">หมวดหมู่สินค้า</label>
                <input
                  list="iris-category-list"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                />
                <datalist id="iris-category-list">
                  {CATEGORY_SUGGESTIONS.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">แบรนด์</label>
                <input
                  type="text"
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-emerald-700 mb-1 flex items-center gap-1">
                  <ShieldCheck size={13} /> เลขที่ใบรับจดแจ้ง (อย.)
                </label>
                <input
                  type="text"
                  value={form.fdaNumber}
                  onChange={(e) => setForm({ ...form, fdaNumber: e.target.value })}
                  placeholder="เช่น 10-1-6700012345"
                  className="w-full px-3.5 py-2.5 bg-emerald-50/50 border border-emerald-200 rounded-xl text-sm font-mono font-bold text-emerald-900 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  ราคาขายปกติ (฿) <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-orange-600 mb-1">ราคาสมาชิก VIP (฿)</label>
                <input
                  type="number"
                  min="0"
                  value={form.memberPrice}
                  onChange={(e) => setForm({ ...form, memberPrice: e.target.value })}
                  placeholder="เว้นว่างถ้าไม่มี"
                  className="w-full px-3.5 py-2.5 bg-orange-50/40 border border-orange-200 rounded-xl text-sm font-black text-orange-700 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ราคาต้นทุน (฿)</label>
                <input
                  type="number"
                  min="0"
                  value={form.cost}
                  onChange={(e) => setForm({ ...form, cost: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                />
              </div>
              {!isEdit ? (
                <div>
                  <label className="block text-xs font-bold text-teal-700 mb-1">สต็อกเริ่มต้น ({defaultBranch})</label>
                  <input
                    type="number"
                    min="0"
                    value={form.initialStock}
                    onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-teal-50/50 border border-teal-200 rounded-xl text-sm font-black text-teal-800 focus:outline-none focus:border-teal-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">ปริมาณสุทธิ</label>
                  <input
                    type="text"
                    value={form.netVolume}
                    onChange={(e) => setForm({ ...form, netVolume: e.target.value })}
                    placeholder="เช่น 30 ml / 50 g"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {!isEdit && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">ปริมาณสุทธิ (ml / g)</label>
                  <input
                    type="text"
                    value={form.netVolume}
                    onChange={(e) => setForm({ ...form, netVolume: e.target.value })}
                    placeholder="เช่น 30 ml / 50 g"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">น้ำหนักจัดส่ง (กรัม)</label>
                <input
                  type="number"
                  min="0"
                  value={form.weightGrams}
                  onChange={(e) => setForm({ ...form, weightGrams: e.target.value })}
                  placeholder="เช่น 150"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">อายุการเก็บรักษา</label>
                <input
                  type="text"
                  value={form.shelfLife}
                  onChange={(e) => setForm({ ...form, shelfLife: e.target.value })}
                  placeholder="เช่น 24 เดือน"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
              {isEdit && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">แท็กค้นหา (คั่นด้วยลูกน้ำ)</label>
                  <input
                    type="text"
                    value={form.seoTags}
                    onChange={(e) => setForm({ ...form, seoTags: e.target.value })}
                    placeholder="เซรั่ม, ลดฝ้า, สมุนไพร"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}
            </div>

            {/* Skin Types Chips */}
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">สภาพผิวที่เหมาะสม (เลือกได้หลายข้อ)</label>
              <div className="flex flex-wrap gap-1.5">
                {SKIN_TYPE_OPTIONS.map((st) => {
                  const active = form.skinTypes.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => toggleSkinType(st)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Rich Copy + Thai FDA AI Compliance Checker */}
          <div className="bg-gradient-to-br from-emerald-50/60 via-white to-indigo-50/50 border border-emerald-200 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Scale size={16} className="text-emerald-600" />
                  <span>คำอธิบายสินค้า &amp; AI กรองคำโฆษณาตามกฎหมาย อย. ไทย</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  พิมพ์คำอธิบายคร่าวๆ แล้วกดให้ AI ช่วยตรวจคำต้องห้าม พ.ร.บ. เครื่องสำอาง พร้อมเรียบเรียงใหม่ให้ขายดีและปลอดภัย 100%
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={labelFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleScanProductLabel}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isScanningLabel}
                  onClick={() => labelFileInputRef.current?.click()}
                  className="px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                >
                  {isScanningLabel ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>กำลังสแกนฉลาก &amp; กรอกข้อมูล...</span>
                    </>
                  ) : (
                    <>
                      <Camera size={15} />
                      <span>📸 ถ่ายรูปฉลากให้ AI กรอกอัตโนมัติ</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isCheckingAI}
                  onClick={handleRunAiCompliance}
                  className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                >
                  {isCheckingAI ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>AI กำลังตรวจกฎหมาย อย....</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} />
                      <span>⚖️ AI ตรวจคำต้องห้าม อย. &amp; ปรับคำให้ถูกกฎหมาย</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* AI Compliance Result Panel */}
            {aiReport && (
              <div
                className={`rounded-2xl p-4 border space-y-3 animate-in fade-in ${
                  aiReport.status === 'safe'
                    ? 'bg-emerald-50 border-emerald-300'
                    : aiReport.status === 'high_risk'
                    ? 'bg-red-50 border-red-300'
                    : 'bg-amber-50 border-amber-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {aiReport.status === 'safe' ? (
                      <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle
                        size={18}
                        className={aiReport.status === 'high_risk' ? 'text-red-600 shrink-0' : 'text-amber-600 shrink-0'}
                      />
                    )}
                    <span className="text-xs sm:text-sm font-black text-slate-900">
                      {aiReport.status === 'safe'
                        ? `✅ ผ่านเกณฑ์กฎหมาย อย. (คะแนนความปลอดภัย ${aiReport.score || 100}/100)`
                        : aiReport.status === 'high_risk'
                        ? `🚨 พบคำต้องห้ามเสี่ยงผิดกฎหมาย อย. (${aiReport.score || 40}/100)`
                        : `⚠️ พบคำที่ควรปรับให้ปลอดภัยตามเกณฑ์ อย. (${aiReport.score || 75}/100)`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyAiRewrite}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 size={13} /> นำคำอธิบายที่ AI ปรับแล้วไปใช้
                  </button>
                </div>

                {aiReport.summary && <p className="text-xs text-slate-700 font-medium">{aiReport.summary}</p>}

                {Array.isArray(aiReport.flaggedTerms) && aiReport.flaggedTerms.length > 0 && (
                  <div className="bg-white/90 rounded-xl p-3 border border-slate-200 space-y-2">
                    <div className="text-[11px] font-black text-red-700">คำที่พบว่าเสี่ยงผิด พ.ร.บ. เครื่องสำอาง:</div>
                    {aiReport.flaggedTerms.map((f, idx) => (
                      <div key={idx} className="text-xs border-b border-slate-100 last:border-0 pb-1.5 last:pb-0">
                        <span className="font-bold text-red-600 line-through">“{f.term}”</span>
                        <span className="mx-1.5 text-slate-400">→</span>
                        <span className="font-bold text-emerald-700">“{f.suggestion}”</span>
                        <div className="text-[10px] text-slate-500 mt-0.5">เหตุผล: {f.reason}</div>
                      </div>
                    ))}
                  </div>
                )}

                {aiReport.rewritten?.description && (
                  <div className="bg-white/90 rounded-xl p-3 border border-emerald-200 space-y-1">
                    <div className="text-[11px] font-black text-emerald-700">ตัวอย่างคำอธิบายที่ AI ปรับให้ถูกกฎหมาย อย. แล้ว:</div>
                    <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">{aiReport.rewritten.description}</p>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">จุดเด่นสินค้า (Highlights)</label>
              <textarea
                rows={2}
                value={form.highlights}
                onChange={(e) => setForm({ ...form, highlights: e.target.value })}
                placeholder="• เนื้อบางเบา ซึมซาบไวไม่เหนียวเหนอะหนะ&#10;• อุดมด้วยสารสกัดสมุนไพรธรรมชาติอ่อนโยนต่อผิว"
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">คำอธิบายสินค้าแบบละเอียด</label>
              <textarea
                rows={4}
                value={form.details}
                onChange={(e) => setForm({ ...form, details: e.target.value })}
                placeholder="บรรยายคุณสมบัติ จุดเด่น และความรู้สึกหลังใช้..."
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">ส่วนประกอบสำคัญ (Key Ingredients)</label>
                <textarea
                  rows={3}
                  value={form.ingredients}
                  onChange={(e) => setForm({ ...form, ingredients: e.target.value })}
                  placeholder="เช่น สารสกัดใบบัวบก, ว่านหางจระเข้, วิตามินซี, ไนอะซินาไมด์..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">วิธีใช้ (How to Use)</label>
                <textarea
                  rows={3}
                  value={form.howToUse}
                  onChange={(e) => setForm({ ...form, howToUse: e.target.value })}
                  placeholder="เช่น ทาบำรุงทั่วใบหน้าและลำคอ เช้า-เย็น เป็นประจำทุกวัน"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">คำเตือน / ข้อควรระวัง (มาตรฐาน อย.)</label>
              <input
                type="text"
                value={form.warnings}
                onChange={(e) => setForm({ ...form, warnings: e.target.value })}
                className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* 🔀 SECTION: ตัวเลือกสินค้าย่อย (Product Variants - โหลดทันที 0ms ในแอปลูกค้า) */}
            <div className="bg-sky-50/60 border border-sky-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black text-sky-900">🔀 ตัวเลือกสินค้าย่อย (เช่น ใหญ่/เล็ก, สี/สูตร)</h4>
                  <p className="text-[11px] text-slate-500">เก็บตรงในระบบ โหลดทันที 0ms บนแอปลูกค้า ไม่ต้องรอ WooCommerce</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      variants: [
                        ...(prev.variants || []),
                        { id: `var-${Date.now()}`, name: '', price: prev.price || '', memberPrice: prev.memberPrice || '' },
                      ],
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1 shrink-0"
                >
                  <Plus size={13} /> เพิ่มตัวเลือก
                </button>
              </div>
              {/* Search & Pull another SKU from Inventory as a Variant */}
              <div className="relative">
                <input
                  type="text"
                  value={variantSearch}
                  onChange={(e) => setVariantSearch(e.target.value)}
                  placeholder="🔍 พิมพ์ชื่อหรือรหัส SKU อื่นในคลัง เพื่อดึงมาเป็นตัวเลือกย่อย (ดึงราคา & รูปให้อัตโนมัติ)..."
                  className="w-full px-3.5 py-2 bg-white border border-sky-200 rounded-xl text-xs focus:outline-none focus:border-sky-400"
                />
                {variantSearch.trim().length > 0 && (
                  <div className="mt-1.5 max-h-44 overflow-y-auto bg-white rounded-xl border border-sky-200 shadow-lg divide-y divide-slate-100">
                    {(allProducts || [])
                      .filter((p) => {
                        if (product?.id && p.id === product.id) return false;
                        const q = variantSearch.trim().toLowerCase();
                        const nm = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || p.name || '').toLowerCase();
                        const cd = String(getFuzzyKey(p, ['รหัส', 'col_1']) || '').toLowerCase();
                        return nm.includes(q) || cd.includes(q);
                      })
                      .slice(0, 8)
                      .map((p) => {
                        const cd = String(getFuzzyKey(p, ['รหัส', 'col_1']) || '').trim();
                        const nm = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || p.name || '').trim();
                        const pr = parseNumber(getFuzzyKey(p, ['ราคาขายเต็ม', 'ราคา', 'col_6'])) || 0;
                        const mp = parseNumber(getFuzzyKey(p, ['ราคาสมาชิก', 'col_10'])) || 0;
                        const img = p.firebaseImageUrl || p.image || String(getFuzzyKey(p, ['รูปภาพ', 'col_13']) || '').split(',')[0] || '';
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({
                                ...prev,
                                variants: [
                                  ...(prev.variants || []),
                                  {
                                    id: `sku-${p.id}`,
                                    name: nm,
                                    price: pr,
                                    memberPrice: mp,
                                    linkedProductId: p.id,
                                    linkedSku: cd,
                                    image: img,
                                  },
                                ],
                              }));
                              setVariantSearch('');
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-sky-50 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-[10px] font-black text-sky-600 mr-1.5">[{cd || p.id}]</span>
                              <span className="font-bold text-slate-800">{nm}</span>
                            </div>
                            <span className="text-[11px] font-black text-sky-700 shrink-0">
                              ฿{pr.toLocaleString()}{mp > 0 ? ` / สมาชิก ฿${mp.toLocaleString()}` : ''}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              {(form.variants || []).length > 0 && (
                <div className="space-y-2">
                  {(form.variants || []).map((v, idx) => (
                    <div key={v.id || idx} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-xl border border-sky-100">
                      <div className="col-span-5 flex items-center gap-2">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center text-sm">
                          {v.image ? (
                            <img src={v.image} alt="" className="w-full h-full object-cover" />
                          ) : (
                            '🧴'
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <input
                            type="text"
                            placeholder="ชื่อตัวเลือก เช่น หลอดเล็ก / ขาวเหลือง"
                            value={v.name || ''}
                            onChange={(e) => {
                              const next = [...form.variants];
                              next[idx] = { ...next[idx], name: e.target.value };
                              setForm({ ...form, variants: next });
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                          />
                          {v.linkedSku && (
                            <span className="inline-block text-[9px] font-mono font-black px-1.5 py-0.5 rounded bg-sky-100 text-sky-700">
                              🔗 ผูก SKU: {v.linkedSku}
                            </span>
                          )}
                        </div>
                      </div>
                      <input
                        type="number"
                        placeholder="ราคาปกติ"
                        value={v.price ?? ''}
                        onChange={(e) => {
                          const next = [...form.variants];
                          next[idx] = { ...next[idx], price: e.target.value };
                          setForm({ ...form, variants: next });
                        }}
                        className="col-span-3 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      />
                      <input
                        type="number"
                        placeholder="ราคาสมาชิก"
                        value={v.memberPrice ?? ''}
                        onChange={(e) => {
                          const next = [...form.variants];
                          next[idx] = { ...next[idx], memberPrice: e.target.value };
                          setForm({ ...form, variants: next });
                        }}
                        className="col-span-3 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, variants: form.variants.filter((_, i) => i !== idx) })}
                        className="col-span-1 flex items-center justify-center text-rose-500 hover:bg-rose-50 py-1.5 rounded-lg"
                        title="ลบตัวเลือก"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 🎁 SECTION: จัดเซตสินค้าสุดคุ้ม (Product Set / Bundle) */}
            <div className="bg-rose-50/60 border border-rose-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black text-rose-900">🎁 จัดเป็นเซตสินค้าสุดคุ้ม (Product Set / Bundle)</h4>
                  <p className="text-[11px] text-slate-500">เลือกสินค้าในคลังมารวมเป็นเซต ลูกค้ากด “เลือกครบทั้งเซต” หรือปรับจำนวนรายชิ้นได้ทันที</p>
                </div>
                {(form.bundleItems || []).length > 0 && (
                  <div className="text-right">
                    <span className="text-[10px] font-bold text-slate-500 block">
                      มูลค่ารวมแยกชิ้น: ฿
                      {(form.bundleItems || [])
                        .reduce((s, b) => s + (parseNumber(b.price) || 0) * (Number(b.qty) || 1), 0)
                        .toLocaleString()}
                    </span>
                  </div>
                )}
              </div>

              {/* Search & Add Product into Bundle */}
              <div className="relative">
                <input
                  type="text"
                  value={bundleSearch}
                  onChange={(e) => setBundleSearch(e.target.value)}
                  placeholder="🔍 พิมพ์ชื่อหรือรหัสสินค้าเพื่อเพิ่มเข้าเซตนี้..."
                  className="w-full px-3.5 py-2 bg-white border border-rose-200 rounded-xl text-xs focus:outline-none focus:border-rose-400"
                />
                {bundleSearch.trim().length > 0 && (
                  <div className="mt-1.5 max-h-44 overflow-y-auto bg-white rounded-xl border border-rose-200 shadow-lg divide-y divide-slate-100">
                    {(allProducts || [])
                      .filter((p) => {
                        if (product?.id && p.id === product.id) return false;
                        const q = bundleSearch.trim().toLowerCase();
                        const nm = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || p.name || '').toLowerCase();
                        const cd = String(getFuzzyKey(p, ['รหัส', 'col_1']) || '').toLowerCase();
                        return nm.includes(q) || cd.includes(q);
                      })
                      .slice(0, 8)
                      .map((p) => {
                        const nm = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2']) || p.name || '');
                        const pr = parseNumber(getFuzzyKey(p, ['ราคาขายเต็ม', 'ราคา', 'col_6'])) || 0;
                        const mp = parseNumber(getFuzzyKey(p, ['ราคาสมาชิก', 'col_10'])) || 0;
                        const img = p.firebaseImageUrl || p.image || String(getFuzzyKey(p, ['รูปภาพ', 'col_13']) || '').split(',')[0] || '';
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              const exists = (form.bundleItems || []).some((b) => b.id === p.id);
                              if (!exists) {
                                setForm((prev) => ({
                                  ...prev,
                                  bundleItems: [
                                    ...(prev.bundleItems || []),
                                    { id: p.id, name: nm, price: pr, memberPrice: mp, qty: 1, image: img },
                                  ],
                                }));
                              }
                              setBundleSearch('');
    setVariantSearch('');
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-rose-50 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-bold text-slate-800 truncate">{nm}</span>
                            <span className="text-[11px] font-black text-rose-600 shrink-0">+ ฿{pr.toLocaleString()}</span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              {(form.bundleItems || []).length > 0 && (
                <div className="space-y-2">
                  {(form.bundleItems || []).map((b, idx) => (
                    <div key={b.id || idx} className="flex items-center justify-between gap-2 bg-white p-2 rounded-xl border border-rose-100">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 truncate">{b.name}</p>
                        <p className="text-[10px] text-slate-500">฿{(parseNumber(b.price) || 0).toLocaleString()} / ชิ้น</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...form.bundleItems];
                            next[idx] = { ...next[idx], qty: Math.max(1, (Number(next[idx].qty) || 1) - 1) };
                            setForm({ ...form, bundleItems: next });
                          }}
                          className="w-6 h-6 rounded-lg bg-slate-100 font-black text-xs"
                        >
                          -
                        </button>
                        <span className="text-xs font-black w-5 text-center">{b.qty || 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...form.bundleItems];
                            next[idx] = { ...next[idx], qty: (Number(next[idx].qty) || 1) + 1 };
                            setForm({ ...form, bundleItems: next });
                          }}
                          className="w-6 h-6 rounded-lg bg-slate-100 font-black text-xs"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, bundleItems: form.bundleItems.filter((_, i) => i !== idx) })}
                          className="ml-1 text-rose-500 hover:bg-rose-50 p-1 rounded-lg"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <label className="text-[11px] font-black text-rose-800">ราคาเหมาทั้งเซตพิเศษ (ถ้ามี):</label>
                    <input
                      type="number"
                      placeholder="เว้นว่าง = คิดรวมตามชิ้น"
                      value={form.bundlePrice}
                      onChange={(e) => setForm({ ...form, bundlePrice: e.target.value })}
                      className="w-44 px-3 py-1.5 bg-white border border-rose-200 rounded-xl text-xs font-bold"
                    />
                    <span className="text-[10px] text-slate-500">บาท (เมื่อลูกค้าเลือกครบทุกชิ้นในเซต)</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer Submit */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2.5 cursor-pointer bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={Boolean(form.showInCustomerApp)}
                onChange={(e) => setForm({ ...form, showInCustomerApp: e.target.checked })}
                className="accent-emerald-600 w-4 h-4"
              />
              <span className="text-xs font-bold text-slate-700">
                {form.showInCustomerApp ? '🟢 แสดงสินค้านี้ในแอปลูกค้า' : '⚪ ซ่อนจากแอปลูกค้า (ขายเฉพาะหน้าร้าน POS)'}
              </span>
            </label>
            <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-bold cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSaving || isUploading}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-sm font-black shadow-lg shadow-indigo-500/25 flex items-center gap-2 cursor-pointer"
            >
              {isSaving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              <span>{isEdit ? 'บันทึกการแก้ไขสินค้า' : 'ยืนยันเพิ่มสินค้าใหม่'}</span>
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

