import React from 'react';
import { Sparkles, BookOpen, ChevronRight, Camera, Leaf } from 'lucide-react';

/**
 * แบนเนอร์ฝั่งลูกค้าสำหรับสลับไปดู "รีวิวผิวหน้า Before & After" และ "คลังบทความความรู้ดูแลผิว"
 * mode: 'both' | 'reviews_only' | 'articles_only'
 */
export default function CustomerDiscoverBanner({ mode = 'both', compact = false }) {
  const showReviews = mode === 'both' || mode === 'reviews_only';
  const showArticles = mode === 'both' || mode === 'articles_only';

  return (
    <div
      className="w-full space-y-2.5"
      style={{ fontFamily: "'Prompt', sans-serif" }}
    >
      <div className="flex items-center justify-between px-1">
        <p className="text-xs font-bold text-stone-600 flex items-center gap-1.5">
          <Sparkles size={13} className="text-teal-600" />
          <span>แนะนำสำหรับคุณจาก Iris Clinic</span>
        </p>
        <span
          className="text-[10px] font-bold tracking-widest text-stone-400 uppercase"
          style={{ fontFamily: "'Cormorant Garamond', serif" }}
        >
          IRIS CARE
        </span>
      </div>

      <div
        className={`grid gap-3 ${
          showReviews && showArticles ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {showReviews && (
          <a
            href="/reviews"
            className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#FAF6EE] via-white to-amber-50/80 border border-amber-200/80 shadow-sm hover:shadow-md transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
              compact ? 'p-3.5' : 'p-4'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-sm shrink-0 group-hover:scale-105 transition-transform">
                <Camera size={20} />
              </div>
              <div className="min-w-0">
                <span className="inline-block text-[10px] font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-full mb-0.5">
                  Before &amp; After จริง
                </span>
                <h3 className="text-sm font-bold text-stone-900 leading-snug truncate">
                  ดูรีวิวผิวหน้าลูกค้าจริง
                </h3>
                <p className="text-[11px] text-stone-500 line-clamp-1">
                  ผลลัพธ์เคสสิว ฝ้า กระ หน้าใส และจี้ไฝ
                </p>
              </div>
            </div>
            <div className="w-8 h-8 rounded-full bg-white border border-amber-200/80 text-amber-700 flex items-center justify-center shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ChevronRight size={16} />
            </div>
          </a>
        )}

        {showArticles && (
          <a
            href="/articles"
            className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/80 border border-teal-200/80 shadow-sm hover:shadow-md transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
              compact ? 'p-3.5' : 'p-4'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0 group-hover:scale-105 transition-transform">
                <Leaf size={20} />
              </div>
              <div className="min-w-0">
                <span className="inline-block text-[10px] font-bold text-teal-800 bg-teal-100/80 px-2 py-0.5 rounded-full mb-0.5">
                  สมุนไพร &amp; โครงสร้างผิว
                </span>
                <h3 className="text-sm font-bold text-stone-900 leading-snug truncate">
                  คลังบทความดูแลผิวหน้า
                </h3>
                <p className="text-[11px] text-stone-500 line-clamp-1">
                  รวมเคล็ดลับทานาคา ว่านหางจระเข้ &amp; สกินแคร์ไอริส
                </p>
              </div>
            </div>
            <div className="w-8 h-8 rounded-full bg-white border border-teal-200/80 text-teal-700 flex items-center justify-center shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ChevronRight size={16} />
            </div>
          </a>
        )}
      </div>
    </div>
  );
}

