import React, { useEffect, useMemo, useState } from 'react';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import {
  Camera,
  Sparkles,
  BookOpen,
  MessageCircle,
  Loader2,
  ShieldCheck,
  X,
  Droplets,
  Sun,
  Zap,
  Crosshair,
  Layers,
  Tag,
  ChevronRight,
} from 'lucide-react';
import { auth, db } from '../config/firebase';
import CustomerDiscoverBanner from './CustomerDiscoverBanner';

const LINE_LIFF_UNIVERSAL_URL = 'https://line.me/R/app/1657901378-jqDBnplK';

const REVIEW_CATEGORIES = [
  { id: 'all', label: 'ทั้งหมด', icon: Layers },
  { id: 'cream', label: 'รีวิวครีม / สินค้า', icon: Sparkles },
  { id: 'acne', label: 'สิว / รอยสิว', icon: Droplets },
  { id: 'melasma', label: 'ฝ้า / กระ', icon: Sun },
  { id: 'brightening', label: 'หน้าใส / บำรุงผิว', icon: Sparkles },
  { id: 'mole', label: 'จี้ไฝ / ติ่งเนื้อ', icon: Crosshair },
  { id: 'ipl', label: 'IPL / เลเซอร์', icon: Zap },
  { id: 'other', label: 'อื่นๆ', icon: Tag },
];

export default function PublicReviewsPage() {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [lightboxReview, setLightboxReview] = useState(null);

  useEffect(() => {
    document.title = 'รีวิวผิวหน้า Before & After จริง • Iris Clinic';
  }, []);

  useEffect(() => {
    let isMounted = true;
    let fetched = false;

    const loadReviews = async () => {
      if (fetched) return;
      fetched = true;
      try {
        const snap = await getDocs(collection(db, 'skin_reviews'));
        if (!isMounted) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter(
            (r) =>
              r.consentGranted !== false &&
              (r.status === 'published' || r.status === 'ready') &&
              (r.beforePhoto || r.afterPhoto)
          )
          .sort((a, b) =>
            String(b.updatedAt || b.createdAt || '').localeCompare(
              String(a.updatedAt || a.createdAt || '')
            )
          );
        setReviews(list);
      } catch (err) {
        console.warn('Public reviews fetch error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    const unsubAuth = onAuthStateChanged(auth, async (usr) => {
      if (usr) {
        loadReviews();
      } else {
        try {
          await signInAnonymously(auth);
        } catch {
          loadReviews();
        }
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
    };
  }, []);

  const filteredReviews = useMemo(() => {
    if (selectedCategory === 'all') return reviews;
    return reviews.filter((r) => r.category === selectedCategory);
  }, [reviews, selectedCategory]);

  const getCatLabel = (catId) =>
    REVIEW_CATEGORIES.find((c) => c.id === catId)?.label || 'ดูแลผิวหน้า';

  return (
    <div
      className="min-h-screen bg-[#FAF8F5] text-stone-800 pb-20"
      style={{ fontFamily: "'Prompt', sans-serif" }}
    >
      {/* Top Brand Header */}
      <header className="sticky top-0 z-30 bg-[#FAF8F5]/90 backdrop-blur-md border-b border-stone-200/70">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-sm">
              <Camera size={16} />
            </div>
            <div>
              <p
                className="text-sm font-bold tracking-widest text-stone-800 leading-none"
                style={{ fontFamily: "'Cormorant Garamond', serif" }}
              >
                IRIS CLINIC
              </p>
              <p className="text-[10px] text-amber-700 font-semibold tracking-wide">
                REAL SKIN REVIEWS
              </p>
            </div>
          </div>

          <a
            href="/articles"
            className="px-3.5 py-1.5 rounded-full bg-white border border-stone-200 hover:border-teal-400 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <BookOpen size={14} className="text-teal-600" />
            <span>บทความดูแลผิว</span>
          </a>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-6 space-y-6">
        {/* Hero Banner */}
        <section className="rounded-3xl bg-gradient-to-br from-[#231F1D] via-[#2F2925] to-[#1B1918] text-white p-6 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-amber-400/15 blur-2xl pointer-events-none" />
          <div className="relative space-y-2.5 max-w-xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-amber-200 text-[11px] font-semibold">
              <ShieldCheck size={13} /> รีวิวผลลัพธ์จริงจากผู้ใช้บริการ (ได้รับความยินยอม PDPA)
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold leading-snug">
              คลังรีวิวผิวหน้า Before &amp; After
            </h1>
            <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
              ชมความเปลี่ยนแปลงของผิวหน้าจริง เคสสิว ฝ้า กระ จุดด่างดำ จี้ไฝ และการฟื้นฟูผิวด้วยสมุนไพรจากศูนย์ความงามไอริส
            </p>
          </div>
        </section>

        {/* Category Filter */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {REVIEW_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1.5 border transition-all ${
                  active
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-600 border-stone-200 hover:border-amber-400'
                }`}
              >
                <Icon size={13} />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* Reviews Grid */}
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center text-stone-400">
            <Loader2 size={30} className="animate-spin text-amber-600 mb-3" />
            <p className="text-xs font-semibold">กำลังโหลดรีวิวผิวหน้า...</p>
          </div>
        ) : filteredReviews.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 border border-stone-200/80 text-center space-y-3">
            <Camera size={36} className="mx-auto text-stone-300" />
            <h2 className="font-bold text-stone-700 text-sm">
              ยังไม่มีรีวิวในหมวดหมู่นี้ในขณะนี้
            </h2>
            <p className="text-xs text-stone-400 max-w-sm mx-auto leading-relaxed">
              คลินิกกำลังทยอยอัปเดตรีวิวเคสจริงเพิ่มเติม คุณสามารถทักแชทขอดูรีวิวเคสที่ใกล้เคียงกับสภาพผิวของคุณได้โดยตรงทาง LINE ค่ะ
            </p>
            <a
              href={LINE_LIFF_UNIVERSAL_URL}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#06C755] text-white text-xs font-bold shadow-sm"
            >
              <MessageCircle size={15} /> ขอดูรีวิวเพิ่มเติมทาง LINE
            </a>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredReviews.map((rev) => (
              <div
                key={rev.id}
                onClick={() => setLightboxReview(rev)}
                className="bg-white rounded-3xl overflow-hidden border border-stone-200/80 shadow-xs hover:shadow-lg transition-all cursor-pointer group flex flex-col"
              >
                {/* Seamless Hairline Before / After Split */}
                <div className="relative grid grid-cols-2 bg-stone-100 aspect-[16/10] overflow-hidden">
                  <div className="relative overflow-hidden border-r border-white">
                    {rev.beforePhoto ? (
                      <img
                        src={rev.beforePhoto}
                        alt="Before"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-stone-400">
                        ไม่มีภาพก่อนทำ
                      </div>
                    )}
                    <span className="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10px] font-bold tracking-wider">
                      BEFORE
                    </span>
                  </div>

                  <div className="relative overflow-hidden">
                    {rev.afterPhoto ? (
                      <img
                        src={rev.afterPhoto}
                        alt="After"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-stone-400">
                        กำลังติดตามผล
                      </div>
                    )}
                    <span className="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-teal-600/90 backdrop-blur-xs text-white text-[10px] font-bold tracking-wider">
                      AFTER
                    </span>
                  </div>
                </div>

                {/* Details */}
                <div className="p-4 sm:p-5 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 text-[10px] font-bold">
                        {getCatLabel(rev.category)}
                      </span>
                      {rev.sessionLabel && (
                        <span className="px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200/70 text-[10px] font-bold">
                          {rev.sessionLabel}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-stone-900 text-sm sm:text-base leading-snug line-clamp-2">
                      {rev.headline || rev.courseName || 'รีวิวผลลัพธ์การดูแลผิวหน้า'}
                    </h3>
                    {rev.courseName && rev.headline && (
                      <p className="text-xs text-teal-700 font-medium">{rev.courseName}</p>
                    )}
                    {rev.notes && (
                      <p className="text-xs text-stone-500 line-clamp-2 leading-relaxed">
                        {rev.notes}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-400">
                    <span>สาขา{String(rev.branch || 'ไอริส').replace(/^สาขา/, '')}</span>
                    <span className="text-amber-700 font-semibold inline-flex items-center gap-0.5">
                      แตะเพื่อดูภาพขยาย <ChevronRight size={12} />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Cross-link Banner to Knowledge Articles */}
        <div className="pt-2">
          <CustomerDiscoverBanner mode="articles_only" />
        </div>

        {/* Disclaimer + LINE CTA */}
        <div className="rounded-3xl bg-gradient-to-br from-teal-700 to-emerald-900 text-white p-6 text-center space-y-3 shadow-lg">
          <p className="text-base sm:text-lg font-bold">
            อยากปรึกษาปัญหาผิวหน้าแบบเฉพาะบุคคล?
          </p>
          <p className="text-xs text-teal-100/90 max-w-md mx-auto leading-relaxed">
            *ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล ส่งภาพผิวหน้าให้ผู้เชี่ยวชาญ Iris Clinic ประเมินเบื้องต้นได้ฟรีค่ะ
          </p>
          <a
            href={LINE_LIFF_UNIVERSAL_URL}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-sm shadow-md transition-all"
          >
            <MessageCircle size={18} /> ทักแชทปรึกษาผิวทาง LINE
          </a>
        </div>
      </main>

      {/* Lightbox Modal */}
      {lightboxReview && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxReview(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-bold text-stone-900 text-sm truncate">
                  {lightboxReview.headline || lightboxReview.courseName || 'รีวิวผิวหน้า'}
                </h3>
                <p className="text-[11px] text-stone-500">
                  {getCatLabel(lightboxReview.category)}
                  {lightboxReview.sessionLabel ? ` • ${lightboxReview.sessionLabel}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxReview(null)}
                className="p-1.5 rounded-full hover:bg-stone-100 text-stone-500"
              >
                <X size={18} />
              </button>
            </div>
            <div className="max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 bg-stone-100">
                {lightboxReview.beforePhoto && (
                  <div className="relative border-b sm:border-b-0 sm:border-r border-white">
                    <img
                      src={lightboxReview.beforePhoto}
                      alt="Before"
                      className="w-full max-h-[50vh] object-cover"
                    />
                    <span className="absolute bottom-3 left-3 px-3 py-1 rounded-full bg-black/65 text-white text-xs font-bold">
                      BEFORE
                    </span>
                  </div>
                )}
                {lightboxReview.afterPhoto && (
                  <div className="relative">
                    <img
                      src={lightboxReview.afterPhoto}
                      alt="After"
                      className="w-full max-h-[50vh] object-cover"
                    />
                    <span className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-teal-600/90 text-white text-xs font-bold">
                      AFTER
                    </span>
                  </div>
                )}
              </div>
              {lightboxReview.notes && (
                <div className="p-4 text-xs sm:text-sm text-stone-600 leading-relaxed bg-[#FAF8F5]">
                  {lightboxReview.notes}
                </div>
              )}
              {Array.isArray(lightboxReview.timelineEntries) && lightboxReview.timelineEntries.length > 0 && (
                <div className="p-4 sm:p-5 bg-white border-t border-stone-100 space-y-3">
                  <p className="text-xs font-bold text-stone-800">
                    ไทม์ไลน์พัฒนาการ ({lightboxReview.timelineEntries.length} ช่วงเวลา)
                  </p>
                  <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-0.5 before:bg-teal-200">
                    {lightboxReview.timelineEntries.map((step, sIdx) => (
                      <div key={step.id || sIdx} className="relative bg-stone-50 rounded-2xl p-3 border border-stone-100 space-y-2">
                        <span className="absolute -left-5 top-3 w-4 h-4 rounded-full bg-teal-600 text-white text-[9px] font-bold flex items-center justify-center ring-4 ring-white">
                          {sIdx + 1}
                        </span>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-stone-900">{step.stageLabel || `ช่วงที่ ${sIdx + 1}`}</span>
                          {step.date && (
                            <span className="text-[10px] font-semibold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full">
                              {step.date}
                            </span>
                          )}
                        </div>
                        {step.note && <p className="text-xs text-stone-600 leading-relaxed">{step.note}</p>}
                        {Array.isArray(step.photos) && step.photos.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                            {step.photos.map((u, pIdx) => (
                              <img key={pIdx} src={u} alt="" className="w-full aspect-square object-cover rounded-xl border border-stone-200" />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

