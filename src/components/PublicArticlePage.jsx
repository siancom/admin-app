import React, { useEffect, useMemo, useState } from 'react';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, updateDoc, increment } from 'firebase/firestore';
import {
  Sparkles,
  Clock,
  Leaf,
  Share2,
  Check,
  AlertCircle,
  Loader2,
  MessageCircle,
  BookOpen,
  ShieldAlert,
  ChevronRight,
  Heart,
} from 'lucide-react';
import { auth, db } from '../config/firebase';
import { ARTICLE_CATEGORIES, STARTER_ARTICLES } from '../data/starterArticles';
import CustomerDiscoverBanner from './CustomerDiscoverBanner';

const LINE_LIFF_UNIVERSAL_URL = 'https://line.me/R/app/1657901378-jqDBnplK';

export const getPublicArticleUrl = (articleOrId) => {
  const id = typeof articleOrId === 'object' ? articleOrId?.id : articleOrId;
  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    !window.location.origin.includes('localhost')
      ? window.location.origin
      : 'https://iris-clinic-admin.web.app';
  if (!id) return origin;
  return `${origin}/a/${encodeURIComponent(String(id).trim())}`;
};

export default function PublicArticlePage({ articleId }) {
  const [article, setArticle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let isMounted = true;
    let fetched = false;

    const cleanId = String(articleId || '').trim();
    if (!cleanId) {
      setErrorMsg('ไม่พบรหัสบทความ');
      setLoading(false);
      return undefined;
    }

    const loadArticle = async () => {
      if (fetched) return;
      fetched = true;
      try {
        const snap = await getDoc(doc(db, 'knowledge_articles', cleanId));
        if (!isMounted) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() };
          setArticle(data);
          setErrorMsg('');
          // Best-effort viewCount increment (once per session)
          const viewedKey = `iris_art_viewed_${cleanId}`;
          if (!sessionStorage.getItem(viewedKey)) {
            sessionStorage.setItem(viewedKey, '1');
            updateDoc(doc(db, 'knowledge_articles', cleanId), {
              viewCount: increment(1),
            }).catch(() => {});
          }
          setLoading(false);
          return;
        }
      } catch (err) {
        console.warn('Firestore article fetch fallback:', err);
      }

      // Fallback to built-in starter article if not yet saved in Firestore
      const starter = STARTER_ARTICLES.find((a) => a.id === cleanId);
      if (!isMounted) return;
      if (starter) {
        setArticle(starter);
        setErrorMsg('');
      } else {
        setArticle(null);
        setErrorMsg('ไม่พบบทความนี้ หรือบทความอาจถูกนำออกแล้ว');
      }
      setLoading(false);
    };

    const unsubAuth = onAuthStateChanged(auth, async (usr) => {
      if (usr) {
        loadArticle();
      } else {
        try {
          await signInAnonymously(auth);
        } catch {
          loadArticle();
        }
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
    };
  }, [articleId]);

  useEffect(() => {
    if (article?.title) {
      document.title = `${article.title} • Iris Clinic`;
    } else {
      document.title = 'บทความความรู้ดูแลผิว • Iris Clinic';
    }
  }, [article]);

  const categoryMeta = useMemo(() => {
    return (
      ARTICLE_CATEGORIES.find((c) => c.id === article?.category) || {
        label: 'ความรู้ดูแลผิว',
        emoji: '🌿',
      }
    );
  }, [article]);

  const relatedArticles = useMemo(() => {
    if (!article) return [];
    return STARTER_ARTICLES.filter((a) => a.id !== article.id).slice(0, 3);
  }, [article]);

  const handleShare = async () => {
    const url = getPublicArticleUrl(article?.id || articleId);
    const shareData = {
      title: article?.title || 'บทความความรู้ดูแลผิว • Iris Clinic',
      text: article?.summaryForChat || article?.subtitle || '',
      url,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user cancelled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(`${article?.title}\n${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt('คัดลอกลิงก์บทความ:', url);
    }
  };

  if (loading) {
    return (
      <div
        className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-6"
        style={{ fontFamily: "'Prompt', sans-serif" }}
      >
        <div className="bg-white p-8 rounded-3xl shadow-lg border border-stone-200/80 flex flex-col items-center max-w-xs w-full text-center">
          <Loader2 className="w-9 h-9 text-teal-600 animate-spin mb-3" />
          <p className="font-semibold text-stone-800 text-sm">กำลังเปิดบทความความรู้...</p>
          <p className="text-[11px] text-stone-400 mt-1">IRIS CLINIC JOURNAL</p>
        </div>
      </div>
    );
  }

  if (errorMsg || !article) {
    return (
      <div
        className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-5"
        style={{ fontFamily: "'Prompt', sans-serif" }}
      >
        <div className="bg-white p-7 rounded-3xl shadow-lg border border-stone-200 max-w-sm w-full text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 border border-rose-200 flex items-center justify-center mx-auto">
            <AlertCircle size={28} />
          </div>
          <div>
            <h1 className="font-bold text-lg text-stone-800">ไม่พบบทความนี้</h1>
            <p className="text-xs text-stone-500 mt-1 leading-relaxed">{errorMsg}</p>
          </div>
          <a
            href={LINE_LIFF_UNIVERSAL_URL}
            className="w-full py-3 px-4 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-all"
          >
            <MessageCircle size={18} /> ติดต่อ Iris Clinic ทาง LINE
          </a>
        </div>
      </div>
    );
  }

  const sections = Array.isArray(article.sections) ? article.sections : [];
  const herbsHighlight = Array.isArray(article.herbsHighlight) ? article.herbsHighlight : [];
  const tags = Array.isArray(article.tags) ? article.tags : [];

  return (
    <div
      className="min-h-screen bg-[#FAF8F5] text-stone-800 pb-20"
      style={{ fontFamily: "'Prompt', sans-serif" }}
    >
      {/* Top Luxury Brand Bar */}
      <header className="sticky top-0 z-30 bg-[#FAF8F5]/90 backdrop-blur-md border-b border-stone-200/70">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <a href="/articles" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-emerald-700 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <Leaf size={16} />
            </div>
            <div>
              <p
                className="text-sm font-bold tracking-widest text-stone-800 leading-none"
                style={{ fontFamily: "'Cormorant Garamond', serif" }}
              >
                IRIS CLINIC
              </p>
              <p className="text-[10px] text-teal-700 font-medium tracking-wide">
                SKIN &amp; HERBAL JOURNAL
              </p>
            </div>
          </a>
          <button
            type="button"
            onClick={handleShare}
            className="px-3.5 py-1.5 rounded-full bg-white border border-stone-200 hover:border-teal-400 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
          >
            {copied ? (
              <>
                <Check size={14} className="text-emerald-600" /> คัดลอกแล้ว
              </>
            ) : (
              <>
                <Share2 size={14} className="text-teal-600" /> แชร์บทความ
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Article Container */}
      <main className="max-w-2xl mx-auto px-4 pt-6 space-y-6">
        {/* Category + Reading Time */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200/70 font-semibold">
            <span>{categoryMeta.emoji}</span>
            <span>{categoryMeta.label}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-stone-500 font-medium">
            <Clock size={13} /> อ่านประมาณ {article.readMinutes || 4} นาที
          </span>
        </div>

        {/* Title & Subtitle */}
        <div className="space-y-3">
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 leading-snug tracking-tight">
            {article.title}
          </h1>
          {article.subtitle && (
            <p className="text-sm sm:text-base text-stone-600 leading-relaxed font-normal">
              {article.subtitle}
            </p>
          )}
          <div className="flex items-center gap-2 pt-1 text-xs text-stone-500">
            <Sparkles size={14} className="text-amber-500" />
            <span>เรียบเรียงโดย {article.authorName || 'ทีมผู้เชี่ยวชาญ Iris Clinic'}</span>
          </div>
        </div>

        {/* Cover Image */}
        {article.coverImage && (
          <div className="rounded-3xl overflow-hidden shadow-lg border border-stone-200/80 bg-white">
            <img
              src={article.coverImage}
              alt={article.title}
              className="w-full aspect-[16/9] object-cover"
            />
          </div>
        )}

        {/* Quick Herbal / Active Ingredients Highlight */}
        {herbsHighlight.length > 0 && (
          <div className="bg-gradient-to-br from-emerald-50/90 to-teal-50/70 border border-emerald-200/70 rounded-2xl p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-800 font-bold text-xs sm:text-sm">
              <Leaf size={16} className="text-emerald-600 shrink-0" />
              <span>สารสกัดสมุนไพร &amp; จุดเด่นในบทความนี้</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {herbsHighlight.map((item, idx) => (
                <span
                  key={idx}
                  className="px-3 py-1 rounded-full bg-white/90 border border-emerald-200 text-emerald-900 text-xs font-medium shadow-xs"
                >
                  🌿 {item}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Article Sections */}
        <article className="space-y-5">
          {sections.map((sec, idx) => (
            <section
              key={idx}
              className="bg-white rounded-3xl p-5 sm:p-7 shadow-sm border border-stone-200/70 space-y-3.5"
            >
              {sec.heading && (
                <h2 className="text-lg sm:text-xl font-bold text-stone-900 leading-snug flex items-start gap-2.5">
                  <span className="w-1.5 h-6 rounded-full bg-gradient-to-b from-teal-500 to-emerald-500 shrink-0 mt-0.5" />
                  <span>{sec.heading}</span>
                </h2>
              )}

              {sec.body && (
                <p className="text-sm sm:text-[15px] text-stone-700 leading-[1.85] whitespace-pre-line">
                  {sec.body}
                </p>
              )}

              {sec.image && (
                <figure className="pt-1">
                  <a
                    href={sec.image}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block max-w-[320px] mx-auto rounded-2xl overflow-hidden border border-stone-200 bg-stone-50 shadow-sm hover:opacity-95 transition-opacity"
                  >
                    <img
                      src={sec.image}
                      alt={sec.imageCaption || sec.heading || 'ภาพประกอบขั้นตอน'}
                      className="w-full h-auto object-contain block"
                      loading="lazy"
                    />
                  </a>
                  {sec.imageCaption && (
                    <figcaption className="text-xs text-stone-500 text-center mt-2">
                      {sec.imageCaption}
                    </figcaption>
                  )}
                </figure>
              )}

              {Array.isArray(sec.bullets) && sec.bullets.length > 0 && (
                <ul className="space-y-2 pt-1">
                  {sec.bullets.map((b, bIdx) => (
                    <li
                      key={bIdx}
                      className="flex items-start gap-2.5 text-sm text-stone-700 leading-relaxed"
                    >
                      <span className="w-5 h-5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">
                        ✓
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}

              {sec.tip && (
                <div className="mt-3 p-3.5 sm:p-4 rounded-2xl bg-[#FAF6EE] border border-amber-200/80 flex items-start gap-2.5">
                  <Sparkles size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs sm:text-sm text-amber-950 leading-relaxed">
                    <span className="font-bold text-amber-800">เคล็ดลับจากคลินิก: </span>
                    {sec.tip}
                  </div>
                </div>
              )}
            </section>
          ))}
        </article>

        {/* Caution / Medical Note */}
        {article.caution && (
          <div className="rounded-2xl bg-stone-100/90 border border-stone-200 p-4 flex items-start gap-3">
            <ShieldAlert size={18} className="text-stone-500 shrink-0 mt-0.5" />
            <p className="text-xs text-stone-600 leading-relaxed">
              <strong className="text-stone-700">ข้อควรระวังและคำแนะนำ: </strong>
              {article.caution}
            </p>
          </div>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {tags.map((t, idx) => (
              <span
                key={idx}
                className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-stone-500 text-[11px] font-medium"
              >
                #{t}
              </span>
            ))}
          </div>
        )}

        {/* Clinic CTA Card */}
        <div className="rounded-3xl bg-gradient-to-br from-teal-700 via-teal-800 to-emerald-900 text-white p-6 sm:p-7 shadow-xl space-y-4">
          <div className="flex items-center gap-2 text-teal-200 text-xs font-semibold tracking-wider uppercase">
            <Heart size={14} className="fill-teal-300 text-teal-300" />
            <span>IRIS CLINIC CARE</span>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg sm:text-xl font-bold leading-snug">
              อยากรู้ว่าผิวของคุณเหมาะกับการดูแลแบบไหน?
            </h3>
            <p className="text-xs sm:text-sm text-teal-100/90 leading-relaxed">
              ส่งภาพผิวหน้าหรือทักแชทปรึกษาผู้เชี่ยวชาญ Iris Clinic ได้ฟรี ไม่มีค่าใช้จ่ายในการประเมินผิวเบื้องต้น
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <a
              href={LINE_LIFF_UNIVERSAL_URL}
              className="flex-1 py-3 px-5 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
            >
              <MessageCircle size={18} />
              <span>{article.ctaLabel || 'ทักแชทปรึกษา Iris Clinic'}</span>
            </a>
            <button
              type="button"
              onClick={handleShare}
              className="py-3 px-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-semibold text-sm flex items-center justify-center gap-1.5 border border-white/20 transition-all"
            >
              <Share2 size={16} /> แชร์ให้เพื่อน
            </button>
          </div>
        </div>

        {/* Discover Banner: Reviews & All Articles */}
        <CustomerDiscoverBanner mode="both" compact />

        {/* Related Articles */}
        {relatedArticles.length > 0 && (
          <div className="pt-4 space-y-3">
            <div className="flex items-center gap-2 text-stone-700 font-bold text-sm">
              <BookOpen size={16} className="text-teal-600" />
              <span>บทความความรู้แนะนำเพิ่มเติม</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {relatedArticles.map((rel) => (
                <a
                  key={rel.id}
                  href={`/a/${encodeURIComponent(rel.id)}`}
                  className="group bg-white rounded-2xl overflow-hidden border border-stone-200/80 shadow-xs hover:shadow-md transition-all flex flex-col"
                >
                  {rel.coverImage && (
                    <img
                      src={rel.coverImage}
                      alt={rel.title}
                      className="w-full aspect-[16/10] object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                    <p className="text-xs font-bold text-stone-800 line-clamp-2 leading-snug group-hover:text-teal-700">
                      {rel.title}
                    </p>
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-600">
                      อ่านต่อ <ChevronRight size={12} />
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

