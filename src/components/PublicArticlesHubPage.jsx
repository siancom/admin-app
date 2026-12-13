import React, { useEffect, useMemo, useState } from 'react';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import {
  Leaf,
  Search,
  Clock,
  Camera,
  ChevronRight,
  Loader2,
  X,
  Sparkles,
  MessageCircle,
} from 'lucide-react';
import { auth, db } from '../config/firebase';
import { ARTICLE_CATEGORIES, STARTER_ARTICLES } from '../data/starterArticles';
import CustomerDiscoverBanner from './CustomerDiscoverBanner';

const LINE_LIFF_UNIVERSAL_URL = 'https://line.me/R/app/1657901378-jqDBnplK';

export default function PublicArticlesHubPage() {
  const [articles, setArticles] = useState(STARTER_ARTICLES);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    document.title = 'คลังบทความความรู้ดูแลผิว & สมุนไพร • Iris Clinic';
  }, []);

  useEffect(() => {
    let isMounted = true;
    let fetched = false;

    const loadArticles = async () => {
      if (fetched) return;
      fetched = true;
      try {
        const snap = await getDocs(collection(db, 'knowledge_articles'));
        if (!isMounted) return;
        const dbList = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((a) => (a.status || 'published') === 'published');

        // Merge Firestore published articles + any starter articles not yet in Firestore
        const mapById = new Map();
        STARTER_ARTICLES.forEach((a) => mapById.set(a.id, a));
        dbList.forEach((a) => mapById.set(a.id, a));

        const merged = Array.from(mapById.values()).sort((a, b) =>
          String(b.updatedAt || b.createdAt || '').localeCompare(
            String(a.updatedAt || a.createdAt || '')
          )
        );
        setArticles(merged);
      } catch (err) {
        console.warn('Public articles fetch fallback to starter:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    const unsubAuth = onAuthStateChanged(auth, async (usr) => {
      if (usr) {
        loadArticles();
      } else {
        try {
          await signInAnonymously(auth);
        } catch {
          loadArticles();
        }
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
    };
  }, []);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (selectedCategory !== 'all' && art.category !== selectedCategory) return false;
      if (!q) return true;
      const hay = [
        art.title,
        art.subtitle,
        ...(Array.isArray(art.tags) ? art.tags : []),
        ...(Array.isArray(art.herbsHighlight) ? art.herbsHighlight : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [articles, selectedCategory, searchQuery]);

  const getCategoryMeta = (catId) =>
    ARTICLE_CATEGORIES.find((c) => c.id === catId) || { label: 'ความรู้ดูแลผิว', emoji: '🌿' };

  return (
    <div
      className="min-h-screen bg-[#FAF8F5] text-stone-800 pb-20"
      style={{ fontFamily: "'Prompt', sans-serif" }}
    >
      {/* Top Luxury Brand Bar */}
      <header className="sticky top-0 z-30 bg-[#FAF8F5]/90 backdrop-blur-md border-b border-stone-200/70">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-emerald-700 text-white flex items-center justify-center shadow-sm">
              <Leaf size={16} />
            </div>
            <div>
              <p
                className="text-sm font-bold tracking-widest text-stone-800 leading-none"
                style={{ fontFamily: "'Cormorant Garamond', serif" }}
              >
                IRIS CLINIC
              </p>
              <p className="text-[10px] text-teal-700 font-semibold tracking-wide">
                SKIN &amp; HERBAL JOURNAL
              </p>
            </div>
          </div>

          <a
            href="/reviews"
            className="px-3.5 py-1.5 rounded-full bg-white border border-stone-200 hover:border-amber-400 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <Camera size={14} className="text-amber-600" />
            <span>ดูรีวิวผิวหน้า</span>
          </a>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 space-y-6">
        {/* Hero */}
        <section className="rounded-3xl bg-gradient-to-br from-teal-700 via-emerald-800 to-teal-900 text-white p-6 sm:p-8 shadow-xl space-y-2.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-teal-100 text-[11px] font-semibold">
            <Sparkles size={13} /> IRIS BEAUTY KNOWLEDGE HUB
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold leading-snug">
            คลังบทความความรู้ดูแลผิว &amp; สมุนไพรไอริส
          </h1>
          <p className="text-xs sm:text-sm text-teal-100/90 max-w-xl leading-relaxed">
            รวมสาระความรู้เรื่องโครงสร้างผิวหน้า สมุนไพรไทยอย่างทานาคา ว่านหางจระเข้ ใบบัวบก และวิธีใช้ผลิตภัณฑ์ศูนย์ความงามไอริสให้ผิวสวยแข็งแรง
          </p>
        </section>

        {/* Search & Category Filter */}
        <div className="space-y-3">
          <div className="flex items-center bg-white rounded-2xl px-4 py-2.5 border border-stone-200 shadow-2xs focus-within:border-teal-500">
            <Search size={17} className="text-stone-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาบทความ เช่น ทานาคา, ว่านหางจระเข้, โครงสร้างผิว, สิว, ฝ้า..."
              className="w-full mx-2.5 bg-transparent outline-none text-xs sm:text-sm text-stone-800 placeholder-stone-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-stone-400 hover:text-stone-600"
              >
                <X size={15} />
              </button>
            )}
          </div>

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
                      ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                      : 'bg-white text-stone-600 border-stone-200 hover:border-teal-400'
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
        {loading && articles.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-stone-400">
            <Loader2 size={28} className="animate-spin text-teal-600 mb-2" />
            <p className="text-xs font-semibold">กำลังโหลดคลังบทความ...</p>
          </div>
        ) : filteredArticles.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 border border-stone-200 text-center space-y-2">
            <p className="font-bold text-stone-700 text-sm">ไม่พบบทความที่ตรงกับคำค้นหา</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="text-xs font-bold text-teal-700 hover:underline"
            >
              แสดงบทความทั้งหมด
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredArticles.map((art) => {
              const cat = getCategoryMeta(art.category);
              return (
                <a
                  key={art.id}
                  href={`/a/${encodeURIComponent(art.id)}`}
                  className="group bg-white rounded-3xl overflow-hidden border border-stone-200/80 shadow-xs hover:shadow-lg transition-all flex flex-col"
                >
                  <div className="relative aspect-[16/10] bg-stone-100 overflow-hidden">
                    {art.coverImage && (
                      <img
                        src={art.coverImage}
                        alt={art.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    )}
                    <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-white/95 text-stone-800 text-[10px] font-bold shadow-xs">
                      {cat.emoji} {cat.label}
                    </span>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <h2 className="font-bold text-stone-900 text-sm leading-snug line-clamp-2 group-hover:text-teal-700 transition-colors">
                        {art.title}
                      </h2>
                      {art.subtitle && (
                        <p className="text-[11px] text-stone-500 line-clamp-2 leading-relaxed">
                          {art.subtitle}
                        </p>
                      )}
                    </div>
                    <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[11px]">
                      <span className="text-stone-400 inline-flex items-center gap-1">
                        <Clock size={11} /> {art.readMinutes || 4} นาที
                      </span>
                      <span className="text-teal-700 font-bold inline-flex items-center gap-0.5">
                        อ่านบทความ <ChevronRight size={12} />
                      </span>
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        )}

        {/* Cross-link Banner to Reviews */}
        <div className="pt-2">
          <CustomerDiscoverBanner mode="reviews_only" />
        </div>

        {/* Clinic LINE CTA */}
        <div className="rounded-3xl bg-white border border-stone-200/80 p-6 text-center space-y-3 shadow-xs">
          <p className="text-sm sm:text-base font-bold text-stone-800">
            ต้องการคำแนะนำผลิตภัณฑ์หรือคอร์สดูแลผิวที่เหมาะกับคุณ?
          </p>
          <a
            href={LINE_LIFF_UNIVERSAL_URL}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-sm shadow-md transition-all"
          >
            <MessageCircle size={18} /> ปรึกษาผู้เชี่ยวชาญทาง LINE
          </a>
        </div>
      </main>
    </div>
  );
}

