import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import {
  Camera,
  Sparkles,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Upload,
  Trash2,
  Edit3,
  Palette,
  X,
  User,
  ShieldCheck,
  History,
  Layers,
  Loader2,
  Image as ImageIcon,
  ArrowRight,
  Droplets,
  Sun,
  Zap,
  Crosshair,
  Tag,
  RotateCw,
} from 'lucide-react';
import { db, storage } from '../config/firebase';
import { getFuzzyKey } from '../utils/fuzzy';
import { compressImage, normalizeBranchName } from '../utils/parse';
import SkinReviewCardStudio from './SkinReviewCardStudio';

const AI_REVIEW_HELPER_URL =
  'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiReviewCardHelper';

/**
 * หมุนภาพตามเข็มนาฬิกา (90 / 180 / 270 องศา) บน Canvas แล้วคืนค่าเป็น JPEG Blob
 * รองรับทั้ง File/Blob ในเครื่อง และ URL ระยะไกล (ผ่าน CORS proxy อัตโนมัติ)
 */
async function rotateImageToBlob(source, degrees = 90) {
  const normDeg = ((Number(degrees) % 360) + 360) % 360;
  if (normDeg === 0) return source instanceof Blob ? source : null;

  let objectUrl = '';
  let imgSrc = '';
  try {
    if (source instanceof Blob) {
      objectUrl = URL.createObjectURL(source);
      imgSrc = objectUrl;
    } else {
      const s = String(source || '').trim();
      if (s.startsWith('data:')) {
        imgSrc = s;
      } else {
        const proxyUrl = `${AI_REVIEW_HELPER_URL}?proxyImage=${encodeURIComponent(s)}`;
        const resp = await fetch(proxyUrl);
        if (!resp.ok) throw new Error(`โหลดรูปไม่สำเร็จ (HTTP ${resp.status})`);
        const blob = await resp.blob();
        objectUrl = URL.createObjectURL(blob);
        imgSrc = objectUrl;
      }
    }

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ภาพเพื่อหมุนได้'));
      el.src = imgSrc;
    });

    const swap = normDeg === 90 || normDeg === 270;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? h : w;
    canvas.height = swap ? w : h;
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normDeg * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2);

    const outBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('สร้างไฟล์ภาพหลังหมุนไม่สำเร็จ'))),
        'image/jpeg',
        0.88
      );
    });
    return outBlob;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export const SKIN_REVIEW_CATEGORIES = [
  { id: 'all', label: 'ทั้งหมด', icon: Layers, badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'cream', label: 'รีวิวครีม / สินค้า', icon: Sparkles, badge: 'bg-pink-50 text-pink-700 border-pink-200' },
  { id: 'acne', label: 'สิว / รอยสิว', icon: Droplets, badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  { id: 'melasma', label: 'ฝ้า / กระ / จุดด่างดำ', icon: Sun, badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  { id: 'brightening', label: 'หน้าใส / บำรุงผิว', icon: Sparkles, badge: 'bg-teal-50 text-teal-700 border-teal-200' },
  { id: 'mole', label: 'จี้ไฝ / ติ่งเนื้อ', icon: Crosshair, badge: 'bg-purple-50 text-purple-700 border-purple-200' },
  { id: 'ipl', label: 'IPL / เลเซอร์', icon: Zap, badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { id: 'other', label: 'อื่นๆ', icon: Tag, badge: 'bg-gray-100 text-gray-700 border-gray-200' },
];

const STATUS_META = {
  draft: { label: 'รอแต่งภาพ', badge: 'bg-amber-100 text-amber-800 border-amber-300' },
  ready: { label: 'พร้อมโพสต์', badge: 'bg-blue-100 text-blue-800 border-blue-300' },
  published: { label: 'โพสต์แล้ว', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
};

export const detectSkinCategory = (text = '') => {
  const s = String(text || '').toLowerCase();
  if (s.includes('ครีม') || s.includes('เซรั่ม') || s.includes('สบู่') || s.includes('กันแดด') || s.includes('เจล') || s.includes('cream') || s.includes('serum') || s.includes('soap') || s.includes('gel')) return 'cream';
  if (s.includes('ไฝ') || s.includes('ติ่ง') || s.includes('ขี้แมลงวัน') || s.includes('mole')) return 'mole';
  if (s.includes('ipl') || s.includes('เลเซอร์') || s.includes('laser') || s.includes('ขน')) return 'ipl';
  if (s.includes('ฝ้า') || s.includes('กระ') || s.includes('เม็ดสี') || s.includes('melasma')) return 'melasma';
  if (s.includes('สิว') || s.includes('acne') || s.includes('กดสิว') || s.includes('เคลียร์สิว')) return 'acne';
  if (s.includes('หน้าใส') || s.includes('ทำหน้า') || s.includes('ทรีท') || s.includes('มาส์ก') || s.includes('บำรุง') || s.includes('วิตามิน')) return 'brightening';
  return 'other';
};

const getCategoryMeta = (catId) =>
  SKIN_REVIEW_CATEGORIES.find((c) => c.id === catId) || SKIN_REVIEW_CATEGORIES[SKIN_REVIEW_CATEGORIES.length - 1];

export default function SkinReviewManager({
  histories = [],
  customers = [],
  masterCourses = [],
  products = [],
  branches = [],
  globalBranch = '',
  activeStaff = null,
  showToast,
}) {
  const [reviews, setReviews] = useState([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);

  const [subTab, setSubTab] = useState('gallery'); // 'gallery' | 'pos_inbox' | 'customer_timeline'
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Create / Edit Modal
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState(''); // 'before' | 'after' | ''
  const [aiBatchHint, setAiBatchHint] = useState('');
  const [aiBatchStatus, setAiBatchStatus] = useState('');
  const [isAiOrganizing, setIsAiOrganizing] = useState(false);
  const [customerLookup, setCustomerLookup] = useState('');
  const [form, setForm] = useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    branch: globalBranch || 'เฉวง',
    category: 'acne',
    courseName: '',
    sessionLabel: 'หลังทำครั้งที่ 1',
    beforePhoto: '',
    afterPhoto: '',
    beforeDate: '',
    afterDate: '',
    headline: '',
    notes: '',
    consentGranted: true,
    status: 'ready',
    sourceHistoryId: '',
    timelineEntries: [],
  });

  // Review Card Studio Modal
  const [studioReview, setStudioReview] = useState(null);

  // Customer Timeline Compare state
  const [timelineSearch, setTimelineSearch] = useState('');
  const [selectedTimelineCustomerKey, setSelectedTimelineCustomerKey] = useState('');
  const [pickedBeforePhoto, setPickedBeforePhoto] = useState(null);
  const [pickedAfterPhoto, setPickedAfterPhoto] = useState(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'skin_reviews'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setReviews(list);
        setIsLoadingReviews(false);
      },
      (err) => {
        console.error('skin_reviews listener error:', err);
        setIsLoadingReviews(false);
      }
    );
    return () => unsub();
  }, []);

  // Extract POS / Service histories that contain before/after photos
  const posPhotoItems = useMemo(() => {
    const importedHistoryIds = new Set(
      reviews.map((r) => r.sourceHistoryId).filter(Boolean)
    );
    const list = [];

    (histories || []).forEach((h) => {
      if (!h || h.isCancelled) return;
      const bPhotos = Array.isArray(h.customerPhotos?.before)
        ? h.customerPhotos.before.filter(Boolean)
        : Array.isArray(h.beforePhotos)
        ? h.beforePhotos.filter(Boolean)
        : [];
      const aPhotos = Array.isArray(h.customerPhotos?.after)
        ? h.customerPhotos.after.filter(Boolean)
        : Array.isArray(h.afterPhotos)
        ? h.afterPhotos.filter(Boolean)
        : h.customerPhoto
        ? [h.customerPhoto]
        : [];

      if (bPhotos.length === 0 && aPhotos.length === 0) return;

      const custName = String(
        getFuzzyKey(h, ['ชื่อลูกค้า', 'ลูกค้า', 'col_3', 'customerName']) || 'ลูกค้าทั่วไป'
      ).trim();
      const custPhone = String(
        getFuzzyKey(h, ['เบอร์โทร', 'col_2', 'phone', 'customerPhone']) || ''
      ).trim();
      const courseName = String(
        getFuzzyKey(h, ['รายการ', 'คอร์ส', 'ชื่อคอส', 'col_8', 'courseName']) ||
          getFuzzyKey(h, ['ประเภท', 'col_4']) ||
          'บริการดูแลผิวหน้า'
      ).trim();
      const dateStr = String(getFuzzyKey(h, ['วันที่', 'col_1', 'date']) || '').trim();
      const branchStr = String(
        getFuzzyKey(h, ['สาขา', 'col_21', 'branch']) || globalBranch || 'เฉวง'
      ).trim();

      list.push({
        id: h.id,
        customerName: custName,
        customerPhone: custPhone,
        courseName,
        dateStr,
        branch: branchStr,
        beforePhotos: bPhotos,
        afterPhotos: aPhotos,
        hasBoth: bPhotos.length > 0 && aPhotos.length > 0,
        alreadyImported: importedHistoryIds.has(h.id),
        category: detectSkinCategory(courseName),
        sortTs: new Date(h.createdAt || 0).getTime(),
      });
    });

    // Prioritize items with both Before & After that haven't been imported yet
    list.sort((a, b) => {
      if (a.alreadyImported !== b.alreadyImported) return a.alreadyImported ? 1 : -1;
      if (a.hasBoth !== b.hasBoth) return a.hasBoth ? -1 : 1;
      return b.sortTs - a.sortTs;
    });

    return list;
  }, [histories, reviews, globalBranch]);

  const unimportedPairCount = useMemo(
    () => posPhotoItems.filter((item) => item.hasBoth && !item.alreadyImported).length,
    [posPhotoItems]
  );

  // Group all photos per customer for cross-session Timeline Comparison
  const customerPhotoGroups = useMemo(() => {
    const map = new Map();
    posPhotoItems.forEach((item) => {
      const cleanPhone = item.customerPhone.replace(/\D/g, '');
      const key = cleanPhone || item.customerName.toLowerCase();
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, {
          key,
          customerName: item.customerName,
          customerPhone: item.customerPhone,
          branch: item.branch,
          photos: [],
        });
      }
      const group = map.get(key);
      item.beforePhotos.forEach((url, idx) => {
        group.photos.push({
          uid: `${item.id}_b_${idx}`,
          url,
          kind: 'Before',
          dateStr: item.dateStr,
          courseName: item.courseName,
          branch: item.branch,
          sortTs: item.sortTs,
        });
      });
      item.afterPhotos.forEach((url, idx) => {
        group.photos.push({
          uid: `${item.id}_a_${idx}`,
          url,
          kind: 'After',
          dateStr: item.dateStr,
          courseName: item.courseName,
          branch: item.branch,
          sortTs: item.sortTs + 1,
        });
      });
    });

    return Array.from(map.values())
      .map((g) => ({
        ...g,
        photos: g.photos.sort((a, b) => a.sortTs - b.sortTs),
      }))
      .filter((g) => g.photos.length >= 2)
      .sort((a, b) => b.photos.length - a.photos.length);
  }, [posPhotoItems]);

  const filteredReviews = useMemo(() => {
    const normGlobal = normalizeBranchName(globalBranch);
    return reviews.filter((r) => {
      if (selectedCategory !== 'all' && r.category !== selectedCategory) return false;
      if (selectedStatus !== 'all' && (r.status || 'draft') !== selectedStatus) return false;
      if (normGlobal && normGlobal !== 'สำนักงานใหญ่' && r.branch) {
        if (normalizeBranchName(r.branch) !== normGlobal) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hay = `${r.customerName || ''} ${r.customerPhone || ''} ${r.courseName || ''} ${r.headline || ''} ${r.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reviews, selectedCategory, selectedStatus, searchTerm, globalBranch]);

  const kpiStats = useMemo(() => {
    const total = reviews.length;
    const ready = reviews.filter((r) => r.status === 'ready').length;
    const published = reviews.filter((r) => r.status === 'published').length;
    const draft = reviews.filter((r) => !r.status || r.status === 'draft').length;
    return { total, ready, published, draft };
  }, [reviews]);

  const openNewForm = (prefill = null) => {
    setEditingReviewId(null);
    setCustomerLookup('');
    setForm({
      customerId: prefill?.customerId || '',
      customerName: prefill?.customerName || '',
      customerPhone: prefill?.customerPhone || '',
      branch: prefill?.branch || globalBranch || 'เฉวง',
      category: prefill?.category || detectSkinCategory(prefill?.courseName || ''),
      courseName: prefill?.courseName || '',
      sessionLabel: prefill?.sessionLabel || 'หลังทำครั้งที่ 1',
      beforePhoto: prefill?.beforePhoto || '',
      afterPhoto: prefill?.afterPhoto || '',
      beforeDate: prefill?.beforeDate || '',
      afterDate: prefill?.afterDate || '',
      headline: prefill?.headline || '',
      notes: prefill?.notes || '',
      consentGranted: prefill?.consentGranted !== false,
      status:
        (prefill?.beforePhoto && prefill?.afterPhoto) || (prefill?.timelineEntries?.length > 0)
          ? 'ready'
          : 'draft',
      sourceHistoryId: prefill?.sourceHistoryId || '',
      timelineEntries: Array.isArray(prefill?.timelineEntries) ? prefill.timelineEntries : [],
    });
    setIsFormModalOpen(true);
  };

  const openEditForm = (r) => {
    setEditingReviewId(r.id);
    setCustomerLookup('');
    setForm({
      customerId: r.customerId || '',
      customerName: r.customerName || '',
      customerPhone: r.customerPhone || '',
      branch: r.branch || globalBranch || 'เฉวง',
      category: r.category || 'other',
      courseName: r.courseName || '',
      sessionLabel: r.sessionLabel || '',
      beforePhoto: r.beforePhoto || '',
      afterPhoto: r.afterPhoto || '',
      beforeDate: r.beforeDate || '',
      afterDate: r.afterDate || '',
      headline: r.headline || '',
      notes: r.notes || '',
      consentGranted: r.consentGranted !== false,
      status: r.status || 'ready',
      sourceHistoryId: r.sourceHistoryId || '',
      timelineEntries: Array.isArray(r.timelineEntries)
        ? r.timelineEntries.map((entry, i) => ({
            id: entry.id || `step_${i}_${Date.now()}`,
            stageLabel: entry.stageLabel || '',
            date: entry.date || '',
            note: entry.note || '',
            photos: Array.isArray(entry.photos) ? entry.photos.filter(Boolean) : [],
          }))
        : [],
    });
    setIsFormModalOpen(true);
  };

  const addTimelineStep = () => {
    setForm((prev) => {
      const nextNum = (prev.timelineEntries?.length || 0) + 1;
      const defaultLabel =
        nextNum === 1 ? 'ก่อนเริ่มดูแล (Day 1)' : `ช่วงติดตามผลครั้งที่ ${nextNum}`;
      return {
        ...prev,
        timelineEntries: [
          ...(prev.timelineEntries || []),
          {
            id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            stageLabel: defaultLabel,
            date: '',
            note: '',
            photos: [],
          },
        ],
      };
    });
  };

  const updateTimelineStep = (idx, patch) => {
    setForm((prev) => ({
      ...prev,
      timelineEntries: (prev.timelineEntries || []).map((step, i) =>
        i === idx ? { ...step, ...patch } : step
      ),
    }));
  };

  const removeTimelineStep = (idx) => {
    setForm((prev) => ({
      ...prev,
      timelineEntries: (prev.timelineEntries || []).filter((_, i) => i !== idx),
    }));
  };

  const moveTimelineStep = (idx, dir) => {
    setForm((prev) => {
      const arr = [...(prev.timelineEntries || [])];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return { ...prev, timelineEntries: arr };
    });
  };

  const removeTimelinePhoto = (stepIdx, photoIdx) => {
    setForm((prev) => ({
      ...prev,
      timelineEntries: (prev.timelineEntries || []).map((step, i) =>
        i === stepIdx
          ? { ...step, photos: (step.photos || []).filter((_, pIdx) => pIdx !== photoIdx) }
          : step
      ),
    }));
  };

  const handleUploadTimelinePhotos = async (e, stepIdx) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploadingSlot(`timeline_${stepIdx}`);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        let uploadBlob = file;
        let fallbackDataUrl = '';
        try {
          const compressed = await compressImage(file, 1080, 0.84);
          if (typeof compressed === 'string' && compressed.startsWith('data:')) {
            fallbackDataUrl = compressed;
            const res = await fetch(compressed);
            uploadBlob = await res.blob();
          } else if (compressed instanceof Blob) {
            uploadBlob = compressed;
          }
        } catch (compErr) {
          console.warn('compressImage fallback:', compErr);
        }

        let finalUrl = fallbackDataUrl;
        try {
          const fileRef = ref(
            storage,
            `skin_reviews/timeline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`
          );
          await uploadBytes(fileRef, uploadBlob, { contentType: 'image/jpeg' });
          finalUrl = await getDownloadURL(fileRef);
        } catch (storageErr) {
          console.warn('Storage upload failed, using compressed data URL:', storageErr);
        }
        if (finalUrl) uploadedUrls.push(finalUrl);
      }

      if (uploadedUrls.length > 0) {
        setForm((prev) => ({
          ...prev,
          timelineEntries: (prev.timelineEntries || []).map((step, i) =>
            i === stepIdx
              ? { ...step, photos: [...(step.photos || []), ...uploadedUrls] }
              : step
          ),
        }));
      }
    } catch (err) {
      if (showToast) showToast('อัปโหลดรูปไทม์ไลน์ไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setUploadingSlot('');
      e.target.value = '';
    }
  };

  const handleUploadPhoto = async (e, slot) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSlot(slot);
    try {
      let uploadBlob = file;
      let fallbackDataUrl = '';
      try {
        const compressed = await compressImage(file, 1080, 0.84);
        if (typeof compressed === 'string' && compressed.startsWith('data:')) {
          fallbackDataUrl = compressed;
          const res = await fetch(compressed);
          uploadBlob = await res.blob();
        } else if (compressed instanceof Blob) {
          uploadBlob = compressed;
        }
      } catch (compErr) {
        console.warn('compressImage fallback:', compErr);
      }

      let finalUrl = '';
      try {
        const fileRef = ref(
          storage,
          `skin_reviews/${Date.now()}_${slot}_${Math.random().toString(36).slice(2, 7)}.jpg`
        );
        await uploadBytes(fileRef, uploadBlob, { contentType: 'image/jpeg' });
        finalUrl = await getDownloadURL(fileRef);
      } catch (storageErr) {
        console.warn('Storage upload fallback to dataURL:', storageErr);
        finalUrl = fallbackDataUrl;
      }

      if (finalUrl) {
        setForm((prev) => ({
          ...prev,
          [slot === 'before' ? 'beforePhoto' : 'afterPhoto']: finalUrl,
        }));
        if (showToast) showToast(`อัปโหลดรูป ${slot === 'before' ? 'Before' : 'After'} สำเร็จ`);
      }
    } catch (err) {
      if (showToast) showToast('อัปโหลดรูปไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setUploadingSlot('');
      e.target.value = '';
    }
  };

  const handleRotateExistingPhoto = async (photoUrl, slotKey) => {
    if (!photoUrl || uploadingSlot || isAiOrganizing) return;
    setUploadingSlot(`rotate_${slotKey}`);
    try {
      const rotatedBlob = await rotateImageToBlob(photoUrl, 90);
      if (!rotatedBlob) return;
      const fileRef = ref(
        storage,
        `skin_reviews/rotated_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`
      );
      await uploadBytes(fileRef, rotatedBlob, { contentType: 'image/jpeg' });
      const newUrl = await getDownloadURL(fileRef);

      setForm((prev) => ({
        ...prev,
        beforePhoto: prev.beforePhoto === photoUrl ? newUrl : prev.beforePhoto,
        afterPhoto: prev.afterPhoto === photoUrl ? newUrl : prev.afterPhoto,
        timelineEntries: (prev.timelineEntries || []).map((step) => ({
          ...step,
          photos: (step.photos || []).map((u) => (u === photoUrl ? newUrl : u)),
        })),
      }));
      if (showToast) showToast('หมุนปรับมุมรูป 90° เรียบร้อยแล้ว');
    } catch (err) {
      console.error('Rotate photo error:', err);
      if (showToast) showToast('หมุนรูปไม่สำเร็จ: ' + (err.message || 'กรุณาลองใหม่'), 'error');
    } finally {
      setUploadingSlot('');
    }
  };

  const handleSmartBatchAiUpload = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 16);
    if (files.length < 2) {
      if (showToast) showToast('กรุณาเลือกรูปอย่างน้อย 2 รูปขึ้นไป (สูงสุด 16 รูป) เพื่อให้ AI จัดไทม์ไลน์', 'error');
      e.target.value = '';
      return;
    }

    setIsAiOrganizing(true);
    try {
      const uploadedItems = [];
      const localBlobs = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setAiBatchStatus(`กำลังอัปโหลดรูปที่ ${i + 1} / ${files.length}...`);
        let uploadBlob = file;
        let fallbackDataUrl = '';
        try {
          const compressed = await compressImage(file, 1080, 0.84);
          if (typeof compressed === 'string' && compressed.startsWith('data:')) {
            fallbackDataUrl = compressed;
            const res = await fetch(compressed);
            uploadBlob = await res.blob();
          } else if (compressed instanceof Blob) {
            uploadBlob = compressed;
          }
        } catch (compErr) {
          console.warn('compressImage fallback:', compErr);
        }

        let finalUrl = fallbackDataUrl;
        try {
          const fileRef = ref(
            storage,
            `skin_reviews/batch_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}.jpg`
          );
          await uploadBytes(fileRef, uploadBlob, { contentType: 'image/jpeg' });
          finalUrl = await getDownloadURL(fileRef);
        } catch (storageErr) {
          console.warn('Storage upload failed, using data URL:', storageErr);
        }

        if (finalUrl) {
          uploadedItems.push({
            url: finalUrl,
            fileName: file.name || '',
            dateHint: file.lastModified ? new Date(file.lastModified).toISOString().slice(0, 10) : '',
          });
          localBlobs.push(uploadBlob);
        }
      }

      if (uploadedItems.length < 2) {
        throw new Error('อัปโหลดรูปได้ไม่ครบ กรุณาลองใหม่อีกครั้ง');
      }

      setAiBatchStatus(`✨ Gemini AI กำลังวิเคราะห์มุมรูปและจัดเรียง ${uploadedItems.length} รูปเป็นไทม์ไลน์...`);
      const resp = await fetch(AI_REVIEW_HELPER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'organize_timeline',
          images: uploadedItems,
          hintText: aiBatchHint.trim() || form.notes || '',
          courseName: form.courseName || '',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'AI ไม่สามารถจัดเรียงรูปได้ในขณะนี้');
      }

      // 🔄 หมุนปรับมุมรูปที่ AI ตรวจพบว่าตะแคง/กลับหัวให้ตั้งตรงอัตโนมัติ
      const rotations = Array.isArray(data.rotations) ? data.rotations : [];
      const toRotateIndices = rotations
        .map((deg, idx) => ({ deg: Number(deg) || 0, idx }))
        .filter((x) => [90, 180, 270].includes(x.deg) && localBlobs[x.idx]);

      const urlMap = new Map();
      if (toRotateIndices.length > 0) {
        for (let rIdx = 0; rIdx < toRotateIndices.length; rIdx += 1) {
          const { deg, idx } = toRotateIndices[rIdx];
          setAiBatchStatus(`🔄 กำลังหมุนปรับมุมรูปให้ตั้งตรงอัตโนมัติ (${rIdx + 1}/${toRotateIndices.length})...`);
          try {
            const rotatedBlob = await rotateImageToBlob(localBlobs[idx], deg);
            if (rotatedBlob) {
              const rotRef = ref(
                storage,
                `skin_reviews/batch_rot_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}.jpg`
              );
              await uploadBytes(rotRef, rotatedBlob, { contentType: 'image/jpeg' });
              const rotatedUrl = await getDownloadURL(rotRef);
              urlMap.set(uploadedItems[idx].url, rotatedUrl);
            }
          } catch (rotErr) {
            console.warn(`Auto-rotate image ${idx} failed:`, rotErr);
          }
        }
      }

      const mapUrl = (u) => (u && urlMap.has(u) ? urlMap.get(u) : u);
      const finalBefore = mapUrl(data.beforePhoto || '');
      const finalAfter = mapUrl(data.afterPhoto || '');
      const finalTimeline = Array.isArray(data.timelineEntries)
        ? data.timelineEntries.map((step) => ({
            ...step,
            photos: (step.photos || []).map(mapUrl),
          }))
        : [];

      setForm((prev) => ({
        ...prev,
        category: data.category || prev.category,
        headline: data.headline || prev.headline,
        courseName: prev.courseName || data.courseName || '',
        sessionLabel: data.sessionLabel || prev.sessionLabel,
        notes: data.notes || prev.notes,
        beforePhoto: finalBefore || prev.beforePhoto,
        afterPhoto: finalAfter || prev.afterPhoto,
        timelineEntries: finalTimeline.length > 0 ? finalTimeline : prev.timelineEntries,
        status: 'ready',
      }));

      if (showToast) {
        const rotNote = urlMap.size > 0 ? ` + หมุนปรับมุมตรงอัตโนมัติ ${urlMap.size} รูป` : '';
        showToast(
          `✨ AI จัดเรียง ${uploadedItems.length} รูป เป็นไทม์ไลน์ ${finalTimeline.length} ช่วงเวลา${rotNote}เรียบร้อย!`
        );
      }
    } catch (err) {
      console.error('Smart batch AI organize error:', err);
      if (showToast) showToast(err.message || 'AI จัดเรียงรูปไม่สำเร็จ', 'error');
    } finally {
      setIsAiOrganizing(false);
      setAiBatchStatus('');
      e.target.value = '';
    }
  };

  const handleSaveReview = async (e) => {
    e.preventDefault();
    const cleanedTimeline = (form.timelineEntries || [])
      .map((step, idx) => ({
        id: step.id || `step_${idx + 1}`,
        stageLabel: String(step.stageLabel || '').trim() || `ช่วงที่ ${idx + 1}`,
        date: String(step.date || '').trim(),
        note: String(step.note || '').trim(),
        photos: Array.isArray(step.photos) ? step.photos.filter(Boolean) : [],
      }))
      .filter((step) => step.photos.length > 0 || step.note || step.date);

    const allTimelinePhotos = cleanedTimeline.flatMap((s) => s.photos);
    const resolvedBeforePhoto = form.beforePhoto || allTimelinePhotos[0] || '';
    const resolvedAfterPhoto =
      form.afterPhoto ||
      (allTimelinePhotos.length > 1 ? allTimelinePhotos[allTimelinePhotos.length - 1] : '');

    if (!resolvedBeforePhoto && !resolvedAfterPhoto && allTimelinePhotos.length === 0) {
      if (showToast) showToast('กรุณาอัปโหลดรูปอย่างน้อย 1 รูป (Before/After หรือในไทม์ไลน์)', 'error');
      return;
    }
    setIsSavingForm(true);
    try {
      const nowIso = new Date().toISOString();
      const payload = {
        ...form,
        beforePhoto: resolvedBeforePhoto,
        afterPhoto: resolvedAfterPhoto,
        timelineEntries: cleanedTimeline,
        courseName: form.courseName.trim() || 'โปรแกรมดูแลผิวหน้า',
        customerName: form.customerName.trim() || 'ลูกค้า (ไม่ระบุชื่อ)',
        headline:
          form.headline.trim() ||
          `รีวิวผลลัพธ์ ${form.courseName.trim() || 'ดูแลผิวหน้า'} (${form.sessionLabel || 'หลังทำ'})`,
        updatedAt: nowIso,
      };

      if (editingReviewId) {
        await updateDoc(doc(db, 'skin_reviews', editingReviewId), payload);
        if (showToast) showToast('อัปเดตเคสรีวิวผิวหน้าเรียบร้อยแล้ว');
      } else {
        await addDoc(collection(db, 'skin_reviews'), {
          ...payload,
          createdAt: nowIso,
          createdBy: activeStaff?.name || 'แอดมิน',
        });
        if (showToast) showToast('บันทึกเคสรีวิวผิวหน้าเข้าคลังเรียบร้อยแล้ว!');
      }
      setIsFormModalOpen(false);
      setSubTab('gallery');
    } catch (err) {
      if (showToast) showToast('บันทึกเคสรีวิวไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleDeleteReview = async (r) => {
    if (!window.confirm(`ต้องการลบเคสรีวิว "${r.headline || r.courseName}" ใช่หรือไม่?`)) return;
    try {
      await deleteDoc(doc(db, 'skin_reviews', r.id));
      if (showToast) showToast('ลบเคสรีวิวเรียบร้อยแล้ว');
    } catch (err) {
      if (showToast) showToast('ลบเคสรีวิวไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  const handleCycleStatus = async (r, nextStatus) => {
    try {
      await updateDoc(doc(db, 'skin_reviews', r.id), {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      if (studioReview && studioReview.id === r.id) {
        setStudioReview((prev) => (prev ? { ...prev, status: nextStatus } : null));
      }
      if (showToast) showToast(`อัปเดตสถานะเป็น "${STATUS_META[nextStatus]?.label || nextStatus}" แล้ว`);
    } catch (err) {
      if (showToast) showToast('อัปเดตสถานะไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  const matchedCustomers = useMemo(() => {
    if (!customerLookup.trim()) return [];
    const q = customerLookup.trim().toLowerCase();
    return (customers || [])
      .filter((c) => {
        const name = String(getFuzzyKey(c, ['ชื่อ', 'col_1']) || c.computedName || c.name || '').toLowerCase();
        const phone = String(getFuzzyKey(c, ['เบอร์โทร', 'col_3', 'phone']) || c.computedPhone || c.phone || '');
        return name.includes(q) || phone.includes(q);
      })
      .slice(0, 6);
  }, [customers, customerLookup]);

  const activeTimelineGroup = useMemo(
    () => customerPhotoGroups.find((g) => g.key === selectedTimelineCustomerKey) || null,
    [customerPhotoGroups, selectedTimelineCustomerKey]
  );

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-12 animate-in fade-in">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-teal-600 via-emerald-600 to-cyan-700 rounded-[28px] p-5 sm:p-7 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-[11px] font-black mb-2">
              <Camera size={13} />
              <span>IRIS CLINIC • SKIN REVIEW HUB</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              คลังรีวิวผิวหน้า Before & After
            </h1>
            <p className="text-xs sm:text-sm text-teal-50 mt-1">
              จัดหมวดหมู่เคสรีวิวอย่างเป็นระบบ • ดึงรูปจากประวัติ POS อัตโนมัติ • แต่งกรอบคลินิก+ปิดตา PDPA พร้อมโพสต์
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openNewForm()}
              className="px-4 py-3 bg-gradient-to-r from-violet-500 to-indigo-600 hover:from-violet-600 hover:to-indigo-700 text-white rounded-2xl font-black text-xs sm:text-sm shadow-lg border border-white/20 flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
            >
              <Sparkles size={17} className="text-amber-300" />
              <span>AI โยนหลายรูปจัดไทม์ไลน์</span>
            </button>
            <button
              type="button"
              onClick={() => openNewForm()}
              className="px-5 py-3 bg-white text-teal-800 hover:bg-teal-50 rounded-2xl font-black text-sm shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
            >
              <Plus size={18} />
              <span>เพิ่มเคสรีวิวใหม่</span>
            </button>
          </div>
        </div>

        {/* KPI Pills */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-5">
          <div className="bg-white/15 backdrop-blur-xs rounded-2xl p-3 border border-white/20">
            <div className="text-[11px] text-teal-100 font-bold">เคสรีวิวในคลัง</div>
            <div className="text-2xl font-black mt-0.5">{kpiStats.total}</div>
          </div>
          <div className="bg-white/15 backdrop-blur-xs rounded-2xl p-3 border border-white/20">
            <div className="text-[11px] text-teal-100 font-bold">พร้อมโพสต์</div>
            <div className="text-2xl font-black mt-0.5 text-amber-200">{kpiStats.ready}</div>
          </div>
          <div className="bg-white/15 backdrop-blur-xs rounded-2xl p-3 border border-white/20">
            <div className="text-[11px] text-teal-100 font-bold">โพสต์ลงเพจแล้ว</div>
            <div className="text-2xl font-black mt-0.5 text-emerald-200">{kpiStats.published}</div>
          </div>
          <div
            onClick={() => setSubTab('pos_inbox')}
            className="bg-amber-400/25 hover:bg-amber-400/35 backdrop-blur-xs rounded-2xl p-3 border border-amber-300/40 cursor-pointer transition-colors"
          >
            <div className="text-[11px] text-amber-100 font-bold">รูปคู่จาก POS รอจัดเก็บ</div>
            <div className="text-2xl font-black mt-0.5 text-amber-200 flex items-center gap-1.5">
              <span>{unimportedPairCount}</span>
              <span className="text-[10px] font-bold bg-amber-300 text-slate-900 px-1.5 py-0.5 rounded-full">
                ดึงอัตโนมัติ
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSubTab('gallery')}
          className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
            subTab === 'gallery'
              ? 'bg-teal-600 text-white shadow-md'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Layers size={16} />
          <span>คลังเคสรีวิว ({reviews.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('pos_inbox')}
          className={`flex-1 min-w-[160px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
            subTab === 'pos_inbox'
              ? 'bg-teal-600 text-white shadow-md'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <History size={16} />
          <span>ดึงรูปจากประวัติ POS</span>
          {unimportedPairCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                subTab === 'pos_inbox' ? 'bg-white text-teal-700' : 'bg-amber-500 text-white'
              }`}
            >
              {unimportedPairCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('customer_timeline')}
          className={`flex-1 min-w-[160px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
            subTab === 'customer_timeline'
              ? 'bg-teal-600 text-white shadow-md'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Sparkles size={16} />
          <span>เทียบผิวข้ามครั้ง ({customerPhotoGroups.length} ราย)</span>
        </button>
      </div>

      {/* ==================== TAB 1: STRUCTURED REVIEW GALLERY ==================== */}
      {subTab === 'gallery' && (
        <div className="space-y-4">
          {/* Category Chips & Search */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {SKIN_REVIEW_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const isSelected = selectedCategory === cat.id;
                const count =
                  cat.id === 'all'
                    ? reviews.length
                    : reviews.filter((r) => r.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{cat.label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ค้นหาชื่อลูกค้า, โปรแกรม/คอร์ส, พาดหัวรีวิว..."
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-400 focus:bg-white"
                />
              </div>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-teal-400"
              >
                <option value="all">ทุกสถานะโพสต์</option>
                <option value="draft">รอแต่งภาพ</option>
                <option value="ready">พร้อมโพสต์</option>
                <option value="published">โพสต์ลงเพจแล้ว</option>
              </select>
            </div>
          </div>

          {/* Review Grid */}
          {isLoadingReviews ? (
            <div className="py-16 text-center text-slate-400 flex flex-col items-center gap-2">
              <Loader2 className="animate-spin text-teal-500" size={28} />
              <span className="text-sm font-bold">กำลังโหลดคลังรีวิวผิวหน้า...</span>
            </div>
          ) : filteredReviews.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 border border-dashed border-slate-300 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center mx-auto">
                <Camera size={28} />
              </div>
              <div>
                <h3 className="font-black text-slate-800 text-base">ยังไม่มีเคสรีวิวในหมวดนี้</h3>
                <p className="text-xs text-slate-500 mt-1">
                  กดปุ่ม "+ เพิ่มเคสรีวิวใหม่" หรือไปที่แท็บ "ดึงรูปจากประวัติ POS" เพื่อดึงรูป Before/After ที่มีอยู่แล้วมาจัดเก็บได้เลยครับ
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openNewForm()}
                  className="px-4 py-2 bg-teal-600 text-white rounded-xl text-xs font-black cursor-pointer"
                >
                  + เพิ่มเคสรีวิวใหม่
                </button>
                {posPhotoItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('pos_inbox')}
                    className="px-4 py-2 bg-amber-100 text-amber-800 rounded-xl text-xs font-black cursor-pointer"
                  >
                    ดึงรูปจากประวัติ POS ({posPhotoItems.length} รายการ)
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredReviews.map((r) => {
                const catMeta = getCategoryMeta(r.category);
                const stMeta = STATUS_META[r.status || 'draft'] || STATUS_META.draft;
                return (
                  <div
                    key={r.id}
                    className="bg-white rounded-3xl border border-slate-200/90 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col"
                  >
                    {/* Before / After Pair Preview */}
                    <div className="grid grid-cols-2 gap-0.5 bg-slate-900 relative aspect-[16/10]">
                      <div className="relative overflow-hidden bg-slate-800">
                        {r.beforePhoto ? (
                          <img
                            src={r.beforePhoto}
                            alt="Before"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                            ไม่มีรูป Before
                          </div>
                        )}
                        <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/80 text-amber-200 text-[10px] font-black">
                          BEFORE
                        </span>
                      </div>
                      <div className="relative overflow-hidden bg-slate-800">
                        {r.afterPhoto ? (
                          <img
                            src={r.afterPhoto}
                            alt="After"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                            ไม่มีรูป After
                          </div>
                        )}
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px] font-black">
                          AFTER
                        </span>
                      </div>
                      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white text-slate-900 font-black text-[10px] flex items-center justify-center shadow-md border-2 border-teal-500">
                        VS
                      </div>
                    </div>

                    {/* Card Content */}
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${catMeta.badge}`}>
                            {catMeta.label}
                          </span>
                          <div className="flex items-center gap-1">
                            {r.consentGranted && (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-0.5"
                                title="ลูกค้ายินยอมให้เผยแพร่ภาพรีวิว"
                              >
                                <ShieldCheck size={10} /> PDPA
                              </span>
                            )}
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${stMeta.badge}`}>
                              {stMeta.label}
                            </span>
                          </div>
                        </div>

                        <h3 className="font-black text-slate-800 text-sm leading-snug line-clamp-2">
                          {r.headline || r.courseName}
                        </h3>

                        {Array.isArray(r.timelineEntries) && r.timelineEntries.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1">
                              <Clock size={10} /> ไทม์ไลน์ {r.timelineEntries.length} ช่วงเวลา •{' '}
                              {r.timelineEntries.reduce((sum, s) => sum + (s.photos?.length || 0), 0)} รูป
                            </span>
                          </div>
                        )}

                        <div className="text-xs text-slate-600 space-y-0.5">
                          <div className="font-bold text-teal-700 truncate">
                            ✨ {r.courseName} {r.sessionLabel ? `• ${r.sessionLabel}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center justify-between">
                            <span>คุณ{r.customerName || 'ลูกค้า'}</span>
                            <span>สาขา{String(r.branch || 'เฉวง').replace(/^สาขา/, '')}</span>
                          </div>
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div className="pt-2.5 border-t border-slate-100 space-y-2">
                        <button
                          type="button"
                          onClick={() => setStudioReview(r)}
                          disabled={!r.beforePhoto || !r.afterPhoto}
                          className="w-full py-2.5 px-3 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 disabled:opacity-45 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
                        >
                          <Palette size={14} />
                          <span>แต่งภาพกรอบคลินิก & ปิดตาพร้อมโพสต์</span>
                        </button>

                        <div className="flex items-center justify-between gap-1.5">
                          <select
                            value={r.status || 'draft'}
                            onChange={(e) => handleCycleStatus(r, e.target.value)}
                            className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 focus:outline-none"
                          >
                            <option value="draft">สถานะ: รอแต่งภาพ</option>
                            <option value="ready">สถานะ: พร้อมโพสต์</option>
                            <option value="published">สถานะ: โพสต์แล้ว ✓</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => openEditForm(r)}
                            className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                            title="แก้ไขเคส"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReview(r)}
                            className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg cursor-pointer"
                            title="ลบเคส"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: POS PHOTO AUTO-IMPORT INBOX ==================== */}
      {subTab === 'pos_inbox' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black text-sm">
                ระบบดึงรูปถ่าย Before / After จากประวัติการทำบริการและ POS อัตโนมัติ
              </div>
              <p className="text-amber-800 mt-0.5">
                พบทั้งหมด <b>{posPhotoItems.length}</b> รายการที่มีรูปถ่าย (มีครบคู่ Before+After ที่รอจัดเก็บ{' '}
                <b>{unimportedPairCount}</b> รายการ) — กดปุ่มเพื่อจัดเก็บเข้าคลังรีวิวและแต่งภาพได้เลย
              </p>
            </div>
          </div>

          {posPhotoItems.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 border border-dashed border-slate-300 text-center text-slate-500 text-sm">
              ยังไม่มีรูปถ่าย Before/After ในประวัติบริการ POS
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {posPhotoItems.slice(0, 60).map((item) => {
                const catMeta = getCategoryMeta(item.category);
                return (
                  <div
                    key={item.id}
                    className={`bg-white rounded-3xl border overflow-hidden shadow-xs flex flex-col ${
                      item.alreadyImported ? 'border-emerald-200 opacity-80' : 'border-slate-200'
                    }`}
                  >
                    <div className="grid grid-cols-2 gap-0.5 bg-slate-900 aspect-[16/10] relative">
                      <div className="relative bg-slate-800">
                        {item.beforePhotos[0] ? (
                          <img src={item.beforePhotos[0]} alt="Before" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
                            ไม่มีรูป Before
                          </div>
                        )}
                        <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-black/75 text-amber-200 text-[9px] font-black">
                          BEFORE
                        </span>
                      </div>
                      <div className="relative bg-slate-800">
                        {item.afterPhotos[0] ? (
                          <img src={item.afterPhotos[0]} alt="After" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-400">
                            ไม่มีรูป After
                          </div>
                        )}
                        <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-emerald-600/90 text-white text-[9px] font-black">
                          AFTER
                        </span>
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${catMeta.badge}`}>
                            {catMeta.label}
                          </span>
                          {item.alreadyImported ? (
                            <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              ✓ นำเข้าคลังแล้ว
                            </span>
                          ) : item.hasBoth ? (
                            <span className="text-[10px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                              ครบคู่ Before+After
                            </span>
                          ) : null}
                        </div>
                        <div className="font-black text-sm text-slate-800 truncate">{item.courseName}</div>
                        <div className="text-xs text-slate-500 flex items-center justify-between">
                          <span>คุณ{item.customerName}</span>
                          <span>{item.dateStr || '-'}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          openNewForm({
                            customerName: item.customerName,
                            customerPhone: item.customerPhone,
                            branch: item.branch,
                            category: item.category,
                            courseName: item.courseName,
                            beforePhoto: item.beforePhotos[0] || '',
                            afterPhoto: item.afterPhotos[0] || '',
                            beforeDate: item.dateStr,
                            afterDate: item.dateStr,
                            sourceHistoryId: item.id,
                          })
                        }
                        className="w-full py-2.5 px-3 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>{item.alreadyImported ? 'สร้างเคสเพิ่มจากรายการนี้' : 'ดึงเข้าคลังรีวิว'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: CROSS-SESSION TIMELINE COMPARE ==================== */}
      {subTab === 'customer_timeline' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Customer List */}
          <div className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
            <div className="font-black text-sm text-slate-800">เลือกลูกค้าเพื่อเทียบผิวข้ามครั้ง</div>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={timelineSearch}
                onChange={(e) => setTimelineSearch(e.target.value)}
                placeholder="ค้นหาชื่อหรือเบอร์โทร..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-teal-400"
              />
            </div>

            <div className="space-y-1.5 max-h-[460px] overflow-y-auto pr-1">
              {customerPhotoGroups
                .filter((g) => {
                  if (!timelineSearch.trim()) return true;
                  const q = timelineSearch.trim().toLowerCase();
                  return (
                    g.customerName.toLowerCase().includes(q) ||
                    g.customerPhone.includes(q)
                  );
                })
                .map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setSelectedTimelineCustomerKey(g.key);
                      setPickedBeforePhoto(g.photos[0] || null);
                      setPickedAfterPhoto(g.photos[g.photos.length - 1] || null);
                    }}
                    className={`w-full p-3 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                      selectedTimelineCustomerKey === g.key
                        ? 'bg-teal-50 border-teal-400 shadow-2xs'
                        : 'bg-white border-slate-200 hover:border-teal-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-black text-xs text-slate-800 truncate">{g.customerName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{g.customerPhone || '-'}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-black shrink-0">
                      {g.photos.length} รูป
                    </span>
                  </button>
                ))}
              {customerPhotoGroups.length === 0 && (
                <div className="text-center py-8 text-xs text-slate-400">
                  ยังไม่มีลูกค้าที่มีรูปถ่ายตั้งแต่ 2 รูปขึ้นไปในประวัติบริการ
                </div>
              )}
            </div>
          </div>

          {/* Selected Customer Timeline Picker */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-4">
            {!activeTimelineGroup ? (
              <div className="py-16 text-center text-slate-400 space-y-2">
                <User size={32} className="mx-auto opacity-50" />
                <div className="font-bold text-sm">เลือกลูกค้าทางด้านซ้ายเพื่อเทียบพัฒนาการผิวหน้าข้ามครั้ง</div>
                <p className="text-xs">เช่น เลือกรูปวันแรกที่มาทำ (Before) เทียบกับครั้งที่ 5 (After)</p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="font-black text-base text-slate-800">
                      Timeline ผิวหน้า: คุณ{activeTimelineGroup.customerName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      แตะปุ่มใต้รูปเพื่อเลือกคู่ Before และ After ข้ามวัน/ข้ามครั้ง
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!activeTimelineGroup.photos?.length}
                      onClick={() => {
                        // จัดกลุ่มรูปทั้งหมดตามวันที่ (เรียงจากเก่าไปใหม่) เพื่อสร้างไทม์ไลน์ละเอียดในคลิกเดียว
                        const byDate = new Map();
                        [...activeTimelineGroup.photos]
                          .reverse()
                          .forEach((ph) => {
                            const key = ph.dateStr || 'ไม่ระบุวันที่';
                            if (!byDate.has(key)) {
                              byDate.set(key, {
                                date: ph.dateStr || '',
                                courseName: ph.courseName || '',
                                photos: [],
                              });
                            }
                            byDate.get(key).photos.push(ph.url);
                          });
                        const entries = Array.from(byDate.values()).map((g, idx, arr) => ({
                          id: `tl_${idx}_${Date.now()}`,
                          stageLabel:
                            idx === 0
                              ? 'ก่อนเริ่มดูแล (ครั้งที่ 1)'
                              : idx === arr.length - 1
                              ? `ผลลัพธ์ล่าสุด (ครั้งที่ ${idx + 1})`
                              : `ติดตามผลครั้งที่ ${idx + 1}`,
                          date: g.date,
                          note: g.courseName ? `บริการ: ${g.courseName}` : '',
                          photos: g.photos,
                        }));
                        const allUrls = entries.flatMap((en) => en.photos);
                        openNewForm({
                          customerName: activeTimelineGroup.customerName,
                          customerPhone: activeTimelineGroup.customerPhone,
                          branch: activeTimelineGroup.branch,
                          courseName: activeTimelineGroup.photos[0]?.courseName || '',
                          category: detectSkinCategory(activeTimelineGroup.photos[0]?.courseName || ''),
                          sessionLabel: `ไทม์ไลน์ ${entries.length} ช่วงเวลา (${allUrls.length} รูป)`,
                          beforePhoto: allUrls[0] || '',
                          afterPhoto: allUrls[allUrls.length - 1] || '',
                          beforeDate: entries[0]?.date || '',
                          afterDate: entries[entries.length - 1]?.date || '',
                          timelineEntries: entries,
                        });
                      }}
                      className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <History size={14} />
                      <span>นำเข้าทุกรูปเป็นไทม์ไลน์ ({activeTimelineGroup.photos?.length || 0} รูป)</span>
                    </button>

                    <button
                      type="button"
                      disabled={!pickedBeforePhoto || !pickedAfterPhoto}
                      onClick={() =>
                        openNewForm({
                          customerName: activeTimelineGroup.customerName,
                          customerPhone: activeTimelineGroup.customerPhone,
                          branch: activeTimelineGroup.branch,
                          courseName: pickedAfterPhoto.courseName || pickedBeforePhoto.courseName,
                          category: detectSkinCategory(
                            pickedAfterPhoto.courseName || pickedBeforePhoto.courseName
                          ),
                          sessionLabel:
                            pickedBeforePhoto.dateStr && pickedAfterPhoto.dateStr
                              ? `${pickedBeforePhoto.dateStr} → ${pickedAfterPhoto.dateStr}`
                              : 'เทียบพัฒนาการข้ามครั้ง',
                          beforePhoto: pickedBeforePhoto.url,
                          afterPhoto: pickedAfterPhoto.url,
                          beforeDate: pickedBeforePhoto.dateStr,
                          afterDate: pickedAfterPhoto.dateStr,
                        })
                      }
                      className="px-4 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles size={14} />
                      <span>สร้างเคสรีวิวจากคู่นี้</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>

                {/* Selected Pair Bar */}
                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <div className="flex items-center gap-2.5">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-200 shrink-0 border border-amber-400">
                      {pickedBeforePhoto && (
                        <img src={pickedBeforePhoto.url} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                        BEFORE ที่เลือก
                      </span>
                      <div className="text-xs font-bold text-slate-800 truncate mt-0.5">
                        {pickedBeforePhoto?.dateStr || '-'}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {pickedBeforePhoto?.courseName || ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-200 shrink-0 border border-emerald-500">
                      {pickedAfterPhoto && (
                        <img src={pickedAfterPhoto.url} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                        AFTER ที่เลือก
                      </span>
                      <div className="text-xs font-bold text-slate-800 truncate mt-0.5">
                        {pickedAfterPhoto?.dateStr || '-'}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {pickedAfterPhoto?.courseName || ''}
                      </div>
                    </div>
                  </div>
                </div>

                {/* All Photos Timeline Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
                  {activeTimelineGroup.photos.map((ph) => {
                    const isB = pickedBeforePhoto?.uid === ph.uid;
                    const isA = pickedAfterPhoto?.uid === ph.uid;
                    return (
                      <div
                        key={ph.uid}
                        className={`rounded-2xl border overflow-hidden bg-white flex flex-col ${
                          isB
                            ? 'ring-2 ring-amber-400 border-amber-400'
                            : isA
                            ? 'ring-2 ring-emerald-500 border-emerald-500'
                            : 'border-slate-200'
                        }`}
                      >
                        <div className="aspect-square relative bg-slate-100">
                          <img src={ph.url} alt="" className="w-full h-full object-cover" />
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold">
                            {ph.dateStr || '-'} ({ph.kind})
                          </span>
                        </div>
                        <div className="p-2 space-y-1.5">
                          <div className="text-[10px] font-bold text-slate-700 truncate">
                            {ph.courseName}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => setPickedBeforePhoto(ph)}
                              className={`py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                                isB
                                  ? 'bg-amber-500 text-white'
                                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                              }`}
                            >
                              ตั้ง Before
                            </button>
                            <button
                              type="button"
                              onClick={() => setPickedAfterPhoto(ph)}
                              className={`py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                                isA
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              ตั้ง After
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== CREATE / EDIT REVIEW MODAL ==================== */}
      {isFormModalOpen && (
        <div
          className="fixed inset-0 z-[190] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setIsFormModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-100 overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-teal-600 to-emerald-600 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Camera size={20} />
                <h3 className="font-black text-base sm:text-lg">
                  {editingReviewId ? 'แก้ไขเคสรีวิวผิวหน้า' : 'เพิ่มเคสรีวิวผิวหน้าใหม่'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveReview} className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* ✨ SMART BATCH AI ORGANIZER (โยนรูปจากอัลบั้มแชททีเดียว 2-16 รูป) ✨ */}
              <div className="bg-gradient-to-br from-violet-50 via-indigo-50/80 to-teal-50/60 border-2 border-dashed border-indigo-300 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-indigo-950 flex items-center gap-1.5">
                      <Sparkles size={15} className="text-violet-600" />
                      <span>โยนหลายรูปจากอัลบั้มแชท ให้ AI จัดเรียงเป็นรีวิวไทม์ไลน์อัตโนมัติ</span>
                    </h4>
                    <p className="text-[11px] text-indigo-800/80 mt-0.5 leading-relaxed">
                      เลือกรูปพร้อมกันทีเดียว 2–16 รูป ระบบจะช่วยเรียง Before → ระหว่างทำ → After, จัดกลุ่มมุมกล้อง, เลือกภาพปก และเขียนพาดหัว+คำอธิบายแต่ละช่วงให้ครบ
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={aiBatchHint}
                    onChange={(e) => setAiBatchHint(e.target.value)}
                    disabled={isAiOrganizing}
                    placeholder="คำใบ้เพิ่มเติมให้ AI (ไม่บังคับ) เช่น เคสสิวอักเสบ 4 ครั้ง, รีวิวครีมทาฝ้า 1 เดือน..."
                    className="flex-1 px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <label
                    className={`px-4 py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all shrink-0 ${
                      isAiOrganizing
                        ? 'bg-indigo-400 text-white cursor-wait'
                        : 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white cursor-pointer active:scale-95'
                    }`}
                  >
                    {isAiOrganizing ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>กำลังประมวลผล...</span>
                      </>
                    ) : (
                      <>
                        <Upload size={14} />
                        <span>เลือกรูปหลายรูป (AI จัดให้)</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isAiOrganizing}
                      onChange={handleSmartBatchAiUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {aiBatchStatus && (
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 bg-white/80 border border-indigo-200 rounded-xl px-3 py-2">
                    <Loader2 size={14} className="animate-spin text-violet-600 shrink-0" />
                    <span>{aiBatchStatus}</span>
                  </div>
                )}
              </div>

              {/* Upload Before & After Photos */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: 'before', label: 'รูปก่อนทำ (BEFORE)', val: form.beforePhoto, badge: 'bg-slate-900 text-amber-200' },
                  { key: 'after', label: 'รูปหลังทำ (AFTER)', val: form.afterPhoto, badge: 'bg-emerald-600 text-white' },
                ].map((slot) => (
                  <div key={slot.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black text-slate-700">{slot.label}</span>
                      {slot.val && (
                        <button
                          type="button"
                          disabled={Boolean(uploadingSlot)}
                          onClick={() => handleRotateExistingPhoto(slot.val, slot.key)}
                          className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          title="หมุนภาพ 90° ตามเข็มนาฬิกา"
                        >
                          {uploadingSlot === `rotate_${slot.key}` ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <RotateCw size={11} />
                          )}
                          <span>หมุน 90°</span>
                        </button>
                      )}
                    </div>
                    <label className="block relative aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 hover:border-teal-400 bg-slate-50 overflow-hidden cursor-pointer group">
                      {slot.val ? (
                        <>
                          <img src={slot.val} alt={slot.label} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                            <Upload size={15} /> เปลี่ยนรูป
                          </div>
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1.5">
                          {uploadingSlot === slot.key ? (
                            <Loader2 size={22} className="animate-spin text-teal-600" />
                          ) : (
                            <ImageIcon size={24} />
                          )}
                          <span className="text-xs font-bold">
                            {uploadingSlot === slot.key ? 'กำลังอัปโหลด...' : 'แตะเลือกรูป / ถ่ายภาพ'}
                          </span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUploadPhoto(e, slot.key)}
                        className="hidden"
                      />
                    </label>
                  </div>
                ))}
              </div>

              {/* Customer Lookup */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={customerLookup}
                    onChange={(e) => setCustomerLookup(e.target.value)}
                    placeholder="ค้นหาชื่อหรือเบอร์ลูกค้าจากฐานข้อมูล (ไม่บังคับ)..."
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-teal-400"
                  />
                  {matchedCustomers.length > 0 && (
                    <div className="absolute z-20 left-0 right-0 mt-1 bg-white rounded-xl shadow-xl border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                      {matchedCustomers.map((c) => {
                        const cName = String(getFuzzyKey(c, ['ชื่อ', 'col_1']) || c.computedName || c.name || '');
                        const cPhone = String(getFuzzyKey(c, ['เบอร์โทร', 'col_3', 'phone']) || c.computedPhone || c.phone || '');
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({
                                ...prev,
                                customerId: c.id,
                                customerName: cName,
                                customerPhone: cPhone,
                              }));
                              setCustomerLookup('');
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-teal-50 text-xs flex justify-between cursor-pointer"
                          >
                            <span className="font-bold text-slate-800">{cName}</span>
                            <span className="font-mono text-slate-500">{cPhone}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={form.customerName}
                    onChange={(e) => setForm((p) => ({ ...p, customerName: e.target.value }))}
                    placeholder="ชื่อลูกค้า (เก็บภายใน)"
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={form.customerPhone}
                    onChange={(e) => setForm((p) => ({ ...p, customerPhone: e.target.value }))}
                    placeholder="เบอร์โทร"
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                  />
                  <select
                    value={form.branch}
                    onChange={(e) => setForm((p) => ({ ...p, branch: e.target.value }))}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    {(branches && branches.length > 0
                      ? branches.map((b) => String(b.name || b.id).replace(/^สาขา/, ''))
                      : ['เฉวง', 'ละไม']
                    ).map((br) => (
                      <option key={br} value={br}>
                        สาขา{br}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Category & Program */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">หมวดปัญหาผิว *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-400"
                  >
                    {SKIN_REVIEW_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">จำนวนครั้ง / ระยะเวลาเห็นผล</label>
                  <input
                    type="text"
                    value={form.sessionLabel}
                    onChange={(e) => setForm((p) => ({ ...p, sessionLabel: e.target.value }))}
                    placeholder="เช่น หลังทำครั้งที่ 1, ทำต่อเนื่อง 3 ครั้ง"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {form.category === 'cream' ? 'ชื่อครีม / ผลิตภัณฑ์ที่ใช้ *' : 'ชื่อโปรแกรม / คอร์สที่ใช้ *'}
                </label>
                <input
                  type="text"
                  required
                  list="skin-review-master-courses"
                  value={form.courseName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((p) => ({
                      ...p,
                      courseName: val,
                      category: p.category === 'cream' ? 'cream' : (detectSkinCategory(val) !== 'other' ? detectSkinCategory(val) : p.category),
                    }));
                  }}
                  placeholder={form.category === 'cream' ? 'พิมพ์หรือเลือกชื่อครีม เช่น Absolute Gold Serum, เจลลดอาการ' : 'พิมพ์หรือเลือกชื่อคอร์ส เช่น เคลียร์สิว + มาส์กสิว'}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-400"
                />
                <datalist id="skin-review-master-courses">
                  {form.category === 'cream'
                    ? (products || []).map((pr, i) => {
                        const name = String(getFuzzyKey(pr, ['ชื่อสินค้า', 'col_2', 'ชื่อ', 'name']) || pr.name || '').trim();
                        return name ? <option key={pr.id || i} value={name} /> : null;
                      })
                    : (masterCourses || []).map((mc, i) => {
                        const name = String(mc['ชื่อคอส'] || mc.name || '').trim();
                        return name ? <option key={mc.id || i} value={name} /> : null;
                      })}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">พาดหัวรีวิว (จะแสดงบนการ์ดภาพ)</label>
                <input
                  type="text"
                  value={form.headline}
                  onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
                  placeholder="เช่น สิวอักเสบยุบไว รอยแดงจางลงตั้งแต่ครั้งแรก"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-teal-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">บันทึกสภาพผิว / รายละเอียดเพิ่มเติม</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="บันทึกผลลัพธ์หลังทำ หรือข้อควรแนะนำสำหรับทำแคปชั่น..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-teal-400"
                />
              </div>

              {/* ==================== TIMELINE & MULTI-PHOTO BUILDER ==================== */}
              <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                      <Clock size={14} className="text-indigo-600" />
                      <span>ไทม์ไลน์พัฒนาการ &amp; รูปประกอบหลายมุม ({form.timelineEntries?.length || 0} ช่วงเวลา)</span>
                    </h4>
                    <p className="text-[10px] text-indigo-700/80">
                      เพิ่มช่วงเวลา (เช่น ก่อนทำ / สัปดาห์ที่ 2 / ครบ 1 เดือน) และแนบรูปได้หลายรูปต่อช่วงเวลา
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addTimelineStep}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black flex items-center gap-1 shrink-0 shadow-xs active:scale-95 transition-all cursor-pointer"
                  >
                    <Plus size={13} /> เพิ่มช่วงเวลา
                  </button>
                </div>

                {form.timelineEntries && form.timelineEntries.length > 0 && (
                  <div className="space-y-2.5">
                    {form.timelineEntries.map((step, stepIdx) => (
                      <div
                        key={step.id || stepIdx}
                        className="bg-white rounded-xl border border-indigo-100 p-3 space-y-2.5 shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full">
                            ช่วงที่ {stepIdx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={stepIdx === 0}
                              onClick={() => moveTimelineStep(stepIdx, -1)}
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                              title="เลื่อนขึ้น"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={stepIdx === form.timelineEntries.length - 1}
                              onClick={() => moveTimelineStep(stepIdx, 1)}
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                              title="เลื่อนลง"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() => removeTimelineStep(stepIdx)}
                              className="p-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                              title="ลบช่วงเวลานี้"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={step.stageLabel}
                            onChange={(e) => updateTimelineStep(stepIdx, { stageLabel: e.target.value })}
                            placeholder="ชื่อช่วงเวลา เช่น ก่อนเริ่ม / สัปดาห์ที่ 2"
                            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold focus:outline-none focus:border-indigo-400"
                          />
                          <input
                            type="text"
                            value={step.date}
                            onChange={(e) => updateTimelineStep(stepIdx, { date: e.target.value })}
                            placeholder="วันที่ เช่น 15 พ.ย. 69 (ไม่บังคับ)"
                            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-indigo-400"
                          />
                        </div>

                        <textarea
                          rows={2}
                          value={step.note}
                          onChange={(e) => updateTimelineStep(stepIdx, { note: e.target.value })}
                          placeholder="อธิบายพัฒนาการหรือสภาพผิวในช่วงเวลานี้..."
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-indigo-400 resize-none"
                        />

                        {/* Photos Grid for this Timeline Step */}
                        <div className="flex flex-wrap items-center gap-2">
                          {(step.photos || []).map((photoUrl, pIdx) => (
                            <div
                              key={pIdx}
                              className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group"
                            >
                              <img src={photoUrl} alt="" className="w-full h-full object-cover" />
                              <button
                                type="button"
                                disabled={Boolean(uploadingSlot)}
                                onClick={() => handleRotateExistingPhoto(photoUrl, `tl_${stepIdx}_${pIdx}`)}
                                className="absolute bottom-0.5 left-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center opacity-90 hover:bg-indigo-600 cursor-pointer disabled:opacity-40"
                                title="หมุนภาพ 90°"
                              >
                                {uploadingSlot === `rotate_tl_${stepIdx}_${pIdx}` ? (
                                  <Loader2 size={10} className="animate-spin" />
                                ) : (
                                  <RotateCw size={10} />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => removeTimelinePhoto(stepIdx, pIdx)}
                                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center opacity-90 hover:bg-rose-600 cursor-pointer"
                                title="ลบรูปนี้"
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ))}

                          <label className="w-16 h-16 rounded-xl border-2 border-dashed border-indigo-300 hover:border-indigo-500 bg-indigo-50/50 flex flex-col items-center justify-center text-indigo-600 cursor-pointer transition-colors">
                            {uploadingSlot === `timeline_${stepIdx}` ? (
                              <Loader2 size={16} className="animate-spin" />
                            ) : (
                              <>
                                <Plus size={16} />
                                <span className="text-[9px] font-bold">เพิ่มรูป</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={(e) => handleUploadTimelinePhotos(e, stepIdx)}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* PDPA Consent + Status */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <label className="flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.consentGranted}
                    onChange={(e) => setForm((p) => ({ ...p, consentGranted: e.target.checked }))}
                    className="rounded text-emerald-600"
                  />
                  <span>ลูกค้ายินยอมให้ใช้ภาพรีวิว (PDPA Consent)</span>
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                  className="px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-bold text-emerald-800"
                >
                  <option value="draft">สถานะ: รอแต่งภาพ</option>
                  <option value="ready">สถานะ: พร้อมโพสต์</option>
                  <option value="published">สถานะ: โพสต์แล้ว</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingForm || Boolean(uploadingSlot)}
                  className="px-6 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingForm ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  <span>{editingReviewId ? 'บันทึกการแก้ไข' : 'บันทึกเคสรีวิวเข้าคลัง'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== REVIEW CARD STUDIO MODAL ==================== */}
      {studioReview && (
        <SkinReviewCardStudio
          review={studioReview}
          categoryLabel={getCategoryMeta(studioReview.category).label}
          onClose={() => setStudioReview(null)}
          onMarkPublished={(r) => handleCycleStatus(r, 'published')}
          showToast={showToast}
        />
      )}
    </div>
  );
}

