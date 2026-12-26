import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  increment,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { QRCodeSVG } from 'qrcode.react';
import {
  BookOpen,
  Plus,
  Search,
  Send,
  Edit3,
  Trash2,
  Eye,
  ExternalLink,
  Copy,
  Check,
  X,
  Leaf,
  Clock,
  Sparkles,
  Upload,
  Loader2,
  MessageCircle,
  Smartphone,
  QrCode,
  User,
  ChevronUp,
  ChevronDown,
  Image as ImageIcon,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { db, storage } from '../config/firebase';
import { compressImage } from '../utils/parse';
import { sendSmsViaKub, buildSmsHref } from '../utils/smsTicketUtils';
import {
  ARTICLE_CATEGORIES,
  CURATED_ARTICLE_IMAGES,
  STARTER_ARTICLES,
} from '../data/starterArticles';
import { getPublicArticleUrl } from './PublicArticlePage';

const createEmptyArticleForm = () => ({
  id: '',
  title: '',
  subtitle: '',
  category: 'herbal_care',
  tagsText: 'ดูแลผิวหน้า, สมุนไพร',
  herbsText: 'ใบบัวบก, ว่านหางจระเข้',
  readMinutes: 4,
  status: 'published',
  coverImage: CURATED_ARTICLE_IMAGES[0].url,
  authorName: 'ทีมผู้เชี่ยวชาญ Iris Clinic',
  summaryForChat: '',
  caution:
    'บทความนี้จัดทำขึ้นเพื่อให้ความรู้ด้านการดูแลผิวเบื้องต้น หากมีอาการแพ้หรือผิวอักเสบ ควรปรึกษาผู้เชี่ยวชาญก่อนเลือกใช้ผลิตภัณฑ์ครับ',
  ctaLabel: 'ปรึกษาดูแลผิวกับ Iris Clinic',
  sections: [
    {
      heading: 'สาระสำคัญที่ควรรู้',
      body: '',
      bulletsText: '',
      tip: '',
    },
  ],
});

const slugifyId = (title) => {
  const base = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9ก-๙]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Date.now().toString(36).slice(-5);
  return base ? `art-${suffix}` : `art-${Date.now().toString(36)}`;
};

export default function KnowledgeArticleManager({
  customers = [],
  activeStaff,
  showToast,
}) {
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const autoSeededRef = useRef(false);

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [editingArticle, setEditingArticle] = useState(null); // null | formObj
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [sendModalArticle, setSendModalArticle] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customRecipientName, setCustomRecipientName] = useState('');
  const [customRecipientPhone, setCustomRecipientPhone] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [copiedType, setCopiedType] = useState('');
  const [sendingSms, setSendingSms] = useState(false);
  const [showQrPanel, setShowQrPanel] = useState(false);

  const notify = (msg, type = 'success') => {
    if (typeof showToast === 'function') {
      showToast(msg, type);
    }
  };

  // Subscribe to Firestore knowledge_articles
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'knowledge_articles'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => {
            const ta = a.updatedAt || a.createdAt || '';
            const tb = b.updatedAt || b.createdAt || '';
            return String(tb).localeCompare(String(ta));
          });
        setArticles(list);
        setLoading(false);

        // Auto-seed missing starter articles once per version upgrade (or if empty)
        const seedVerKey = 'iris_knowledge_seed_v2_16';
        const existingIdSet = new Set(list.map((a) => a.id));
        const hasMissingStarter = STARTER_ARTICLES.some((s) => !existingIdSet.has(s.id));
        if (
          !autoSeededRef.current &&
          (list.length === 0 || (hasMissingStarter && !localStorage.getItem(seedVerKey)))
        ) {
          autoSeededRef.current = true;
          localStorage.setItem(seedVerKey, '1');
          seedStarterArticles(true, existingIdSet);
        }
      },
      (err) => {
        console.error('Load knowledge_articles error:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const seedStarterArticles = async (silent = false, overrideExistingIds = null) => {
    setSeeding(true);
    try {
      const existingIds = overrideExistingIds || new Set(articles.map((a) => a.id));
      const nowIso = new Date().toISOString();
      let added = 0;

      for (let i = 0; i < STARTER_ARTICLES.length; i++) {
        const art = STARTER_ARTICLES[i];
        if (existingIds.has(art.id)) continue;
        const ts = new Date(Date.now() - i * 60000).toISOString();
        await setDoc(
          doc(db, 'knowledge_articles', art.id),
          {
            ...art,
            viewCount: 0,
            sentCount: 0,
            createdAt: ts,
            updatedAt: nowIso,
            createdBy: activeStaff?.name || 'System',
          },
          { merge: true }
        );
        added++;
      }

      if (!silent) {
        if (added > 0) {
          notify(`เพิ่มบทความความรู้ตั้งต้น ${added} บทความเรียบร้อยครับ`);
        } else {
          notify(`มีบทความตั้งต้นครบทั้ง ${STARTER_ARTICLES.length} บทความแล้วครับ`);
        }
      }
    } catch (err) {
      console.error('Seed starter articles error:', err);
      if (!silent) notify('ไม่สามารถโหลดบทความตั้งต้นได้: ' + err.message, 'error');
    } finally {
      setSeeding(false);
    }
  };

  // Filtered articles
  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (selectedCategory !== 'all' && art.category !== selectedCategory) return false;
      if (statusFilter !== 'all' && (art.status || 'published') !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        art.title,
        art.subtitle,
        art.summaryForChat,
        ...(Array.isArray(art.tags) ? art.tags : []),
        ...(Array.isArray(art.herbsHighlight) ? art.herbsHighlight : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [articles, selectedCategory, statusFilter, searchQuery]);

  // Stats
  const stats = useMemo(() => {
    const total = articles.length;
    const published = articles.filter((a) => (a.status || 'published') === 'published').length;
    const totalViews = articles.reduce((sum, a) => sum + (Number(a.viewCount) || 0), 0);
    const totalSends = articles.reduce((sum, a) => sum + (Number(a.sentCount) || 0), 0);
    return { total, published, totalViews, totalSends };
  }, [articles]);

  // Filtered customers for Send Modal
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return [];
    return (customers || [])
      .filter((c) => {
        const str = `${c.name || ''} ${c.nickname || ''} ${c.phone || ''}`.toLowerCase();
        return str.includes(q);
      })
      .slice(0, 6);
  }, [customers, customerSearch]);

  // Open Editor
  const openNewArticle = () => {
    setEditingArticle(createEmptyArticleForm());
  };

  const openEditArticle = (art) => {
    setEditingArticle({
      id: art.id,
      title: art.title || '',
      subtitle: art.subtitle || '',
      category: art.category || 'herbal_care',
      tagsText: Array.isArray(art.tags) ? art.tags.join(', ') : '',
      herbsText: Array.isArray(art.herbsHighlight) ? art.herbsHighlight.join(', ') : '',
      readMinutes: Number(art.readMinutes) || 4,
      status: art.status || 'published',
      coverImage: art.coverImage || CURATED_ARTICLE_IMAGES[0].url,
      authorName: art.authorName || 'ทีมผู้เชี่ยวชาญ Iris Clinic',
      summaryForChat: art.summaryForChat || '',
      caution: art.caution || '',
      ctaLabel: art.ctaLabel || 'ปรึกษาดูแลผิวกับ Iris Clinic',
      sections:
        Array.isArray(art.sections) && art.sections.length > 0
          ? art.sections.map((s) => ({
              heading: s.heading || '',
              body: s.body || '',
              image: s.image || '',
              imageCaption: s.imageCaption || '',
              bulletsText: Array.isArray(s.bullets) ? s.bullets.join('\n') : '',
              tip: s.tip || '',
            }))
          : [{ heading: '', body: '', bulletsText: '', tip: '' }],
    });
  };

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const compressed = await compressImage(file, 1400, 0.85);
      const storageRef = ref(
        storage,
        `knowledge_articles/cover_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '')}`
      );
      await uploadBytes(storageRef, compressed);
      const url = await getDownloadURL(storageRef);
      setEditingArticle((prev) => ({ ...prev, coverImage: url }));
      notify('อัปโหลดภาพปกเรียบร้อยครับ');
    } catch (err) {
      console.error('Upload article cover error:', err);
      notify('อัปโหลดภาพไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleSaveArticle = async (e) => {
    e.preventDefault();
    if (!editingArticle?.title?.trim()) {
      notify('กรุณากรอกชื่อบทความครับ', 'error');
      return;
    }
    setSaving(true);
    try {
      const id = editingArticle.id || slugifyId(editingArticle.title);
      const nowIso = new Date().toISOString();

      const tags = editingArticle.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const herbsHighlight = editingArticle.herbsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const sections = (editingArticle.sections || [])
        .map((s) => ({
          heading: s.heading?.trim() || '',
          body: s.body?.trim() || '',
          ...(s.image?.trim() ? { image: s.image.trim() } : {}),
          ...(s.imageCaption?.trim() ? { imageCaption: s.imageCaption.trim() } : {}),
          bullets: (s.bulletsText || '')
            .split('\n')
            .map((b) => b.trim())
            .filter(Boolean),
          tip: s.tip?.trim() || '',
        }))
        .filter((s) => s.heading || s.body || s.image || s.bullets.length > 0);

      const payload = {
        title: editingArticle.title.trim(),
        subtitle: editingArticle.subtitle?.trim() || '',
        category: editingArticle.category || 'herbal_care',
        tags,
        herbsHighlight,
        readMinutes: Math.max(1, Number(editingArticle.readMinutes) || 4),
        status: editingArticle.status || 'published',
        coverImage: editingArticle.coverImage?.trim() || CURATED_ARTICLE_IMAGES[0].url,
        authorName: editingArticle.authorName?.trim() || 'ทีมผู้เชี่ยวชาญ Iris Clinic',
        summaryForChat: editingArticle.summaryForChat?.trim() || '',
        caution: editingArticle.caution?.trim() || '',
        ctaLabel: editingArticle.ctaLabel?.trim() || 'ปรึกษาดูแลผิวกับ Iris Clinic',
        sections,
        updatedAt: nowIso,
        updatedBy: activeStaff?.name || 'Admin',
      };

      if (!editingArticle.id) {
        payload.createdAt = nowIso;
        payload.createdBy = activeStaff?.name || 'Admin';
        payload.viewCount = 0;
        payload.sentCount = 0;
      }

      await setDoc(doc(db, 'knowledge_articles', id), payload, { merge: true });
      notify(editingArticle.id ? 'บันทึกการแก้ไขบทความแล้วครับ' : 'สร้างบทความใหม่เรียบร้อยครับ');
      setEditingArticle(null);
    } catch (err) {
      console.error('Save article error:', err);
      notify('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteArticle = async (art) => {
    if (!window.confirm(`ต้องการลบบทความ "${art.title}" ใช่หรือไม่?`)) return;
    try {
      await deleteDoc(doc(db, 'knowledge_articles', art.id));
      notify('ลบบทความเรียบร้อยแล้ว');
    } catch (err) {
      notify('ลบไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  // Send-to-Customer helpers
  const buildChatMessage = (art, name = '') => {
    const url = getPublicArticleUrl(art.id);
    const greeting = name ? `สวัสดีค่ะคุณ${name} 🌿` : 'สวัสดีค่ะ 🌿';
    const summary = art.summaryForChat || art.subtitle || '';
    return [
      `${greeting} แอดมิน Iris Clinic นำบทความความรู้ดูแลผิวมาฝากค่ะ`,
      '',
      `📖 ${art.title}`,
      summary ? `\n${summary}` : '',
      `\nอ่านบทความฉบับเต็มได้ที่นี่ค่ะ:\n${url}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const openSendModal = (art) => {
    setSendModalArticle(art);
    setSelectedCustomer(null);
    setCustomerSearch('');
    setCustomRecipientName('');
    setCustomRecipientPhone('');
    setCustomMessage(buildChatMessage(art, ''));
    setCopiedType('');
    setShowQrPanel(false);
  };

  const handleSelectCustomerForSend = (cust) => {
    setSelectedCustomer(cust);
    const displayName = cust.nickname || cust.name || '';
    setCustomRecipientName(displayName);
    setCustomRecipientPhone(cust.phone || '');
    setCustomerSearch('');
    if (sendModalArticle) {
      setCustomMessage(buildChatMessage(sendModalArticle, displayName));
    }
  };

  const recordArticleSent = async (articleId) => {
    try {
      await updateDoc(doc(db, 'knowledge_articles', articleId), {
        sentCount: increment(1),
        lastSentAt: new Date().toISOString(),
      });
    } catch {
      // ignore if offline
    }
  };

  const handleCopyText = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      if (sendModalArticle) recordArticleSent(sendModalArticle.id);
      notify(type === 'link' ? 'คัดลอกลิงก์บทความแล้วครับ' : 'คัดลอกข้อความพร้อมลิงก์แล้ว วางส่งให้ลูกค้าได้เลยครับ');
      setTimeout(() => setCopiedType(''), 2500);
    } catch {
      window.prompt('คัดลอกข้อความนี้:', text);
    }
  };

  const handleOpenLineShare = () => {
    if (!sendModalArticle) return;
    recordArticleSent(sendModalArticle.id);
    const lineUrl = `https://line.me/R/msg/text/?${encodeURIComponent(customMessage)}`;
    window.open(lineUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSendSms = async () => {
    if (!sendModalArticle) return;
    const phone = customRecipientPhone.trim();
    if (!phone) {
      notify('กรุณากรอกเบอร์โทรลูกค้าก่อนส่ง SMS ครับ', 'error');
      return;
    }
    setSendingSms(true);
    try {
      const url = getPublicArticleUrl(sendModalArticle.id);
      const shortSms = `Iris Clinic ฝากบทความดูแลผิว: ${sendModalArticle.title.slice(0, 55)} อ่านต่อ: ${url}`;
      const res = await sendSmsViaKub({
        to: phone,
        message: shortSms,
      });
      if (res?.ok) {
        recordArticleSent(sendModalArticle.id);
        notify(`ส่ง SMS บทความไปยัง ${phone} เรียบร้อยครับ`);
      } else {
        // Fallback to native SMS app on device
        const href = buildSmsHref(phone, shortSms);
        window.location.href = href;
        recordArticleSent(sendModalArticle.id);
        notify('เปิดแอป SMS ในเครื่องพร้อมข้อความแล้วครับ');
      }
    } catch {
      const url = getPublicArticleUrl(sendModalArticle.id);
      const shortSms = `Iris Clinic ฝากบทความดูแลผิว: ${sendModalArticle.title.slice(0, 55)} อ่านต่อ: ${url}`;
      window.location.href = buildSmsHref(phone, shortSms);
    } finally {
      setSendingSms(false);
    }
  };

  // Section editor helpers
  const updateSectionField = (idx, field, value) => {
    setEditingArticle((prev) => {
      const next = [...(prev.sections || [])];
      next[idx] = { ...next[idx], [field]: value };
      return { ...prev, sections: next };
    });
  };

  const addSection = () => {
    setEditingArticle((prev) => ({
      ...prev,
      sections: [
        ...(prev.sections || []),
        { heading: '', body: '', bulletsText: '', tip: '' },
      ],
    }));
  };

  const removeSection = (idx) => {
    setEditingArticle((prev) => ({
      ...prev,
      sections: (prev.sections || []).filter((_, i) => i !== idx),
    }));
  };

  const moveSection = (idx, dir) => {
    setEditingArticle((prev) => {
      const arr = [...(prev.sections || [])];
      const target = idx + dir;
      if (target < 0 || target >= arr.length) return prev;
      [arr[idx], arr[target]] = [arr[target], arr[idx]];
      return { ...prev, sections: arr };
    });
  };

  const getCategoryMeta = (catId) =>
    ARTICLE_CATEGORIES.find((c) => c.id === catId) || ARTICLE_CATEGORIES[0];

  return (
    <div className="max-w-7xl mx-auto pb-16 space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-teal-700 via-emerald-700 to-teal-800 rounded-3xl p-5 sm:p-6 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-teal-100 text-[11px] font-semibold">
            <Leaf size={12} /> IRIS CLINIC KNOWLEDGE HUB
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2">
            <BookOpen size={24} className="text-teal-200" />
            คลังบทความความรู้ดูแลผิวส่งลูกค้า
          </h2>
          <p className="text-xs sm:text-sm text-teal-100/90">
            จัดการบทความความรู้เรื่องโครงสร้างผิวหน้า สมุนไพรไทย และการดูแลผิว พร้อมลิงก์อ่านสวยๆ ส่งให้ลูกค้าทาง LINE / SMS / QR Code
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/articles"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <ExternalLink size={14} />
            <span>หน้าคลังบทความลูกค้า</span>
          </a>
          <a
            href="/reviews"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2.5 rounded-2xl bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 border border-amber-300/30 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <ExternalLink size={14} />
            <span>หน้ารีวิวลูกค้า</span>
          </a>
          <button
            type="button"
            onClick={() => seedStarterArticles(false)}
            disabled={seeding}
            className="px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-60"
          >
            {seeding ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            <span>โหลดบทความตั้งต้น ({STARTER_ARTICLES.length} เรื่อง)</span>
          </button>
          <button
            type="button"
            onClick={openNewArticle}
            className="px-4 py-2.5 rounded-2xl bg-white text-teal-800 hover:bg-teal-50 text-xs sm:text-sm font-black flex items-center gap-1.5 shadow-md transition-all active:scale-95"
          >
            <Plus size={16} /> เขียนบทความใหม่
          </button>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-400 font-semibold">บทความทั้งหมด</p>
            <p className="text-2xl font-black text-slate-800 mt-0.5">{stats.total}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
            <FileText size={20} />
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-400 font-semibold">พร้อมส่งลูกค้า</p>
            <p className="text-2xl font-black text-emerald-600 mt-0.5">{stats.published}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Sparkles size={20} />
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-400 font-semibold">ยอดลูกค้าเปิดอ่าน</p>
            <p className="text-2xl font-black text-sky-600 mt-0.5">{stats.totalViews}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
            <Eye size={20} />
          </div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] text-slate-400 font-semibold">จำนวนครั้งที่ส่งออก</p>
            <p className="text-2xl font-black text-amber-600 mt-0.5">{stats.totalSends}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Send size={20} />
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-3xl p-4 border border-slate-100 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex items-center flex-1 bg-slate-50 rounded-2xl px-3.5 py-2 border border-slate-200 focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-100">
            <Search size={17} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อบทความ, สมุนไพร (เช่น ขมิ้น, ใบบัวบก), โครงสร้างผิว, ฝ้า, สิว..."
              className="w-full mx-2 bg-transparent outline-none text-xs sm:text-sm text-slate-800 placeholder-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-slate-400 hover:text-slate-600"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl self-start">
            {[
              { id: 'all', label: 'ทั้งหมด' },
              { id: 'published', label: 'พร้อมส่ง' },
              { id: 'draft', label: 'ฉบับร่าง' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === st.id
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {ARTICLE_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1.5 border transition-all ${
                  active
                    ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300 hover:bg-teal-50/40'
                }`}
              >
                <span>{cat.emoji}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Articles Grid */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center text-slate-400">
          <Loader2 size={32} className="animate-spin text-teal-600 mb-3" />
          <p className="text-sm font-semibold">กำลังโหลดคลังบทความ...</p>
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 border border-dashed border-slate-200 text-center space-y-3">
          <BookOpen size={40} className="mx-auto text-slate-300" />
          <p className="font-bold text-slate-600">ไม่พบบทความที่ค้นหา</p>
          <p className="text-xs text-slate-400">
            ลองเปลี่ยนหมวดหมู่ หรือกดปุ่ม “เขียนบทความใหม่” / “โหลดบทความตั้งต้น” ด้านบนครับ
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredArticles.map((art) => {
            const cat = getCategoryMeta(art.category);
            const isDraft = art.status === 'draft';
            return (
              <div
                key={art.id}
                className="bg-white rounded-3xl overflow-hidden border border-slate-200/80 shadow-xs hover:shadow-lg transition-all flex flex-col group"
              >
                {/* Cover Image */}
                <div className="relative aspect-[16/9] bg-stone-100 overflow-hidden">
                  {art.coverImage ? (
                    <img
                      src={art.coverImage}
                      alt={art.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300">
                      <ImageIcon size={36} />
                    </div>
                  )}
                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-full bg-white/95 backdrop-blur-xs text-slate-800 text-[11px] font-bold shadow-xs">
                      {cat.emoji} {cat.label}
                    </span>
                  </div>
                  <div className="absolute top-3 right-3">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black shadow-xs ${
                        isDraft
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-500 text-white'
                      }`}
                    >
                      {isDraft ? 'ฉบับร่าง' : 'พร้อมส่ง'}
                    </span>
                  </div>
                </div>

                {/* Body */}
                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <h3 className="font-bold text-slate-900 text-sm sm:text-base leading-snug line-clamp-2">
                      {art.title}
                    </h3>
                    {art.subtitle && (
                      <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {art.subtitle}
                      </p>
                    )}

                    {/* Herbs highlight pills */}
                    {Array.isArray(art.herbsHighlight) && art.herbsHighlight.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {art.herbsHighlight.slice(0, 3).map((h, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-semibold"
                          >
                            🌿 {h.split('(')[0].trim()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Meta + Action Bar */}
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-medium">
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} /> {art.readMinutes || 4} นาที
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Eye size={12} /> {art.viewCount || 0} อ่าน
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Send size={12} /> {art.sentCount || 0} ส่ง
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openSendModal(art)}
                        className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95"
                      >
                        <Send size={13} /> ส่งให้ลูกค้า
                      </button>
                      <a
                        href={`/a/${encodeURIComponent(art.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="เปิดดูหน้าบทความฝั่งลูกค้า"
                        className="p-2 rounded-xl bg-slate-100 hover:bg-teal-50 text-slate-600 hover:text-teal-700 transition-colors"
                      >
                        <ExternalLink size={15} />
                      </a>
                      <button
                        type="button"
                        onClick={() => openEditArticle(art)}
                        title="แก้ไขบทความ"
                        className="p-2 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 transition-colors"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteArticle(art)}
                        title="ลบบทความ"
                        className="p-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== SEND TO CUSTOMER MODAL ==================== */}
      {sendModalArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto">
            {/* Header */}
            <div className="px-5 py-4 bg-gradient-to-r from-teal-700 to-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Send size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm sm:text-base truncate">
                    ส่งบทความความรู้ให้ลูกค้า
                  </h3>
                  <p className="text-[11px] text-teal-100 truncate">
                    {sendModalArticle.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSendModalArticle(null)}
                className="p-1.5 rounded-full hover:bg-white/15 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Customer Quick Picker */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <User size={14} className="text-teal-600" />
                  เลือกลูกค้าในระบบ (ไม่บังคับ — เพื่อใส่ชื่อและเบอร์โทรอัตโนมัติ)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="พิมพ์ชื่อ, ชื่อเล่น หรือเบอร์โทรลูกค้า..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-teal-500 outline-none"
                  />
                  {filteredCustomers.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-20 overflow-hidden">
                      {filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectCustomerForSend(c)}
                          className="w-full px-3.5 py-2 text-left hover:bg-teal-50 flex items-center justify-between text-xs border-b border-slate-100 last:border-0"
                        >
                          <span className="font-bold text-slate-800">
                            {c.name} {c.nickname ? `(${c.nickname})` : ''}
                          </span>
                          <span className="text-slate-400">{c.phone || '-'}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={customRecipientName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomRecipientName(val);
                      setCustomMessage(buildChatMessage(sendModalArticle, val));
                    }}
                    placeholder="ชื่อลูกค้า (เช่น คุณแอน)"
                    className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none focus:border-teal-500"
                  />
                  <input
                    type="tel"
                    value={customRecipientPhone}
                    onChange={(e) => setCustomRecipientPhone(e.target.value)}
                    placeholder="เบอร์โทรลูกค้า (สำหรับส่ง SMS)"
                    className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none focus:border-teal-500"
                  />
                </div>
              </div>

              {/* Editable Chat Message */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    ข้อความพร้อมลิงก์ที่จะส่งให้ลูกค้า
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(getPublicArticleUrl(sendModalArticle.id), 'link')
                    }
                    className="text-[11px] font-bold text-teal-700 hover:underline flex items-center gap-1"
                  >
                    {copiedType === 'link' ? <Check size={12} /> : <Copy size={12} />}
                    {copiedType === 'link' ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกเฉพาะลิงก์'}
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  className="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-800 leading-relaxed outline-none focus:border-teal-500"
                />
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCopyText(customMessage, 'msg')}
                  className="py-3 px-4 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95"
                >
                  {copiedType === 'msg' ? <Check size={16} /> : <Copy size={16} />}
                  {copiedType === 'msg' ? 'คัดลอกแล้ว!' : 'คัดลอกข้อความส่งแชท'}
                </button>

                <button
                  type="button"
                  onClick={handleOpenLineShare}
                  className="py-3 px-4 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95"
                >
                  <MessageCircle size={16} /> แชร์ผ่าน LINE ทันที
                </button>

                <button
                  type="button"
                  onClick={handleSendSms}
                  disabled={sendingSms}
                  className="py-2.5 px-4 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                >
                  {sendingSms ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Smartphone size={15} />
                  )}
                  ส่งลิงก์ทาง SMS
                </button>

                <button
                  type="button"
                  onClick={() => setShowQrPanel((v) => !v)}
                  className="py-2.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                >
                  <QrCode size={15} /> {showQrPanel ? 'ซ่อน QR Code' : 'แสดง QR ให้ลูกค้าสแกน'}
                </button>
              </div>

              {/* QR Code Panel */}
              {showQrPanel && (
                <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-stone-200 flex flex-col items-center text-center space-y-3">
                  <div className="p-3 bg-white rounded-2xl shadow-sm border border-stone-200">
                    <QRCodeSVG
                      value={getPublicArticleUrl(sendModalArticle.id)}
                      size={168}
                      level="M"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-stone-800">
                      ให้ลูกค้าสแกน QR เพื่อเปิดอ่านบทความบนมือถือทันที
                    </p>
                    <p className="text-[11px] text-stone-400 break-all">
                      {getPublicArticleUrl(sendModalArticle.id)}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== CREATE / EDIT ARTICLE MODAL ==================== */}
      {editingArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <form
            onSubmit={handleSaveArticle}
            className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <BookOpen size={18} className="text-teal-400" />
                <h3 className="font-bold text-sm sm:text-base">
                  {editingArticle.id ? 'แก้ไขบทความความรู้' : 'เขียนบทความความรู้ใหม่'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="p-1.5 rounded-full hover:bg-white/15"
              >
                <X size={18} />
              </button>
            </div>

            {/* Form Body */}
            <div className="p-5 space-y-5 overflow-y-auto flex-1">
              {/* Basic Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-700">ชื่อบทความ *</label>
                  <input
                    type="text"
                    required
                    value={editingArticle.title}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, title: e.target.value }))
                    }
                    placeholder="เช่น 5 สมุนไพรไทยดูแลผิวหน้า ใช้อย่างไรให้ผิวใสไม่แพ้"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:border-teal-500 outline-none"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-700">คำโปรย / หัวข้อรอง</label>
                  <input
                    type="text"
                    value={editingArticle.subtitle}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, subtitle: e.target.value }))
                    }
                    placeholder="สรุปสั้นๆ 1-2 บรรทัดให้น่าอ่าน..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-teal-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">หมวดหมู่</label>
                  <select
                    value={editingArticle.category}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:border-teal-500 outline-none"
                  >
                    {ARTICLE_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">สถานะ</label>
                    <select
                      value={editingArticle.status}
                      onChange={(e) =>
                        setEditingArticle((prev) => ({ ...prev, status: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:border-teal-500 outline-none"
                    >
                      <option value="published">เผยแพร่พร้อมส่ง</option>
                      <option value="draft">ฉบับร่าง</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">เวลาอ่าน (นาที)</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={editingArticle.readMinutes}
                      onChange={(e) =>
                        setEditingArticle((prev) => ({
                          ...prev,
                          readMinutes: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-teal-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Cover Image Picker */}
              <div className="space-y-2.5 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-teal-600" />
                    รูปภาพประกอบหน้าปก (เลือกจากคลังภาพคลินิก หรืออัปโหลดรูปใหม่)
                  </label>
                  <label className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 text-xs font-bold text-teal-700 cursor-pointer flex items-center gap-1.5 shadow-xs">
                    {uploadingCover ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>{uploadingCover ? 'กำลังอัปโหลด...' : 'อัปโหลดรูปจากเครื่อง'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleCoverUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Curated Gallery */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {CURATED_ARTICLE_IMAGES.map((img) => {
                    const selected = editingArticle.coverImage === img.url;
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() =>
                          setEditingArticle((prev) => ({ ...prev, coverImage: img.url }))
                        }
                        title={img.label}
                        className={`relative rounded-xl overflow-hidden aspect-[16/10] border-2 transition-all ${
                          selected
                            ? 'border-teal-600 ring-2 ring-teal-200'
                            : 'border-transparent hover:border-slate-300'
                        }`}
                      >
                        <img
                          src={img.url}
                          alt={img.label}
                          className="w-full h-full object-cover"
                        />
                        {selected && (
                          <div className="absolute inset-0 bg-teal-600/20 flex items-center justify-center">
                            <span className="w-5 h-5 rounded-full bg-teal-600 text-white flex items-center justify-center">
                              <Check size={12} />
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={editingArticle.coverImage}
                  onChange={(e) =>
                    setEditingArticle((prev) => ({ ...prev, coverImage: e.target.value }))
                  }
                  placeholder="หรือวาง URL รูปภาพ..."
                  className="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 outline-none focus:border-teal-500"
                />
              </div>

              {/* Herbs Highlight & Tags */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    สมุนไพร / สารสำคัญเด่น (คั่นด้วยลูกน้ำ ,)
                  </label>
                  <input
                    type="text"
                    value={editingArticle.herbsText}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, herbsText: e.target.value }))
                    }
                    placeholder="เช่น ขมิ้นชัน (Curcumin), ใบบัวบก, ว่านหางจระเข้"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-teal-500 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    แฮชแท็ก / คำค้นหา (คั่นด้วยลูกน้ำ ,)
                  </label>
                  <input
                    type="text"
                    value={editingArticle.tagsText}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, tagsText: e.target.value }))
                    }
                    placeholder="เช่น โครงสร้างผิวหน้า, สมุนไพรไทย, ผิวแพ้ง่าย"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-teal-500 outline-none"
                  />
                </div>
              </div>

              {/* Summary for Chat */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  ข้อความสรุปสั้น (สำหรับส่งในแชท LINE / Facebook ก่อนลิงก์บทความ)
                </label>
                <textarea
                  rows={2}
                  value={editingArticle.summaryForChat}
                  onChange={(e) =>
                    setEditingArticle((prev) => ({
                      ...prev,
                      summaryForChat: e.target.value,
                    }))
                  }
                  placeholder="สรุปใจความสำคัญ 1-2 ประโยคที่ลูกค้าอ่านแล้วอยากกดเปิดดู..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:border-teal-500 outline-none"
                />
              </div>

              {/* Sections Builder */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800">
                    เนื้อหาบทความ (แบ่งเป็นหัวข้อย่อยให้อ่านง่ายบนมือถือ)
                  </label>
                  <button
                    type="button"
                    onClick={addSection}
                    className="px-3 py-1 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 text-xs font-bold flex items-center gap-1"
                  >
                    <Plus size={13} /> เพิ่มหัวข้อย่อย
                  </button>
                </div>

                {(editingArticle.sections || []).map((sec, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-full">
                        หัวข้อที่ {idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveSection(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, 1)}
                          disabled={idx === editingArticle.sections.length - 1}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                        >
                          <ChevronDown size={14} />
                        </button>
                        {editingArticle.sections.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeSection(idx)}
                            className="p-1 rounded-lg hover:bg-rose-50 text-rose-500"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      value={sec.heading}
                      onChange={(e) => updateSectionField(idx, 'heading', e.target.value)}
                      placeholder="ชื่อหัวข้อย่อย เช่น 1. ชั้นหนังกำพร้า (Epidermis)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-bold outline-none focus:border-teal-500"
                    />

                    <textarea
                      rows={3}
                      value={sec.body}
                      onChange={(e) => updateSectionField(idx, 'body', e.target.value)}
                      placeholder="เนื้อหาอธิบายแบบเข้าใจง่าย..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm outline-none focus:border-teal-500"
                    />

                    <textarea
                      rows={2}
                      value={sec.bulletsText}
                      onChange={(e) => updateSectionField(idx, 'bulletsText', e.target.value)}
                      placeholder="รายการข้อย่อย (ขึ้นบรรทัดใหม่เพื่อแยกแต่ละข้อ)..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none focus:border-teal-500"
                    />

                    <input
                      type="text"
                      value={sec.tip}
                      onChange={(e) => updateSectionField(idx, 'tip', e.target.value)}
                      placeholder="เคล็ดลับจากคลินิก (กล่องไฮไลต์สีทอง — ไม่บังคับ)"
                      className="w-full px-3 py-2 rounded-xl bg-amber-50/50 border border-amber-200/80 text-xs outline-none focus:border-amber-400"
                    />
                  </div>
                ))}
              </div>

              {/* Caution & CTA */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">ข้อควรระวังท้ายบทความ</label>
                  <input
                    type="text"
                    value={editingArticle.caution}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, caution: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-teal-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">ข้อความบนปุ่มติดต่อคลินิก</label>
                  <input
                    type="text"
                    value={editingArticle.ctaLabel}
                    onChange={(e) =>
                      setEditingArticle((prev) => ({ ...prev, ctaLabel: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-teal-500"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-60"
              >
                {saving && <Loader2 size={14} className="animate-spin" />}
                <span>บันทึกบทความ</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
