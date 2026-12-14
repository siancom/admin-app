import React, { useState, useEffect, useMemo } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import {
  X,
  Camera,
  Clock,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Image as ImageIcon,
  ArrowRight,
  Star,
} from 'lucide-react';
import { db } from '../config/firebase';
import { getFuzzyKey } from '../utils/fuzzy';

function normPhone(v) {
  const digits = String(v ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('66') && digits.length === 11) return `0${digits.slice(2)}`;
  if (digits.length === 9 && !digits.startsWith('0')) return `0${digits}`;
  return digits;
}

function normName(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const STATUS_LABEL = {
  draft: { label: 'รอแต่งภาพ', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  ready: { label: 'พร้อมโพสต์', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  published: { label: 'โพสต์แล้ว', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

export default function CustomerReviewGalleryModal({
  isOpen,
  customer,
  histories = [],
  onClose,
  onGoToSkinReviews,
}) {
  const [skinReviews, setSkinReviews] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [lightbox, setLightbox] = useState(null); // { photos: [{ url, caption }], index: 0 }

  const custName = String(
    customer?.computedName || getFuzzyKey(customer, ['ชื่อ', 'col_1']) || customer?.name || ''
  ).trim();
  const custPhone = normPhone(
    customer?.computedPhone || getFuzzyKey(customer, ['เบอร์โทร', 'col_3', 'phone']) || customer?.phone
  );
  const custNormName = normName(custName);

  useEffect(() => {
    if (!isOpen || !customer) return;
    let mounted = true;
    setIsLoading(true);
    getDocs(collection(db, 'skin_reviews'))
      .then((snap) => {
        if (!mounted) return;
        const matched = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => {
            if (r.customerId && customer.id && r.customerId === customer.id) return true;
            const rPhone = normPhone(r.customerPhone);
            if (custPhone && rPhone && rPhone === custPhone) return true;
            const rName = normName(r.customerName);
            if (custNormName && rName && (rName === custNormName || rName.includes(custNormName) || custNormName.includes(rName))) {
              return true;
            }
            return false;
          })
          .sort((a, b) =>
            String(b.updatedAt || b.createdAt || '').localeCompare(
              String(a.updatedAt || a.createdAt || '')
            )
          );
        setSkinReviews(matched);
      })
      .catch((err) => {
        console.error('CustomerReviewGalleryModal fetch error:', err);
        if (mounted) setSkinReviews([]);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, customer, custPhone, custNormName]);

  // รูปก่อน-หลังจากประวัติการใช้บริการ (POS / จี้ไฝ / ทำหน้า) ของลูกค้ารายนี้
  const historyPhotoVisits = useMemo(() => {
    if (!customer) return [];
    const list = [];
    (histories || []).forEach((h) => {
      if (!h || h.isCancelled) return;
      const hPhone = normPhone(getFuzzyKey(h, ['เบอร์โทร', 'col_2', 'phone', 'customerPhone']));
      const hName = normName(getFuzzyKey(h, ['ชื่อลูกค้า', 'ลูกค้า', 'col_3', 'customerName']));
      const isMatch =
        (custPhone && hPhone && hPhone === custPhone) ||
        (custNormName && hName && (hName === custNormName || hName.includes(custNormName)));
      if (!isMatch) return;

      const bPhotos = [
        ...(Array.isArray(h.customerPhotos?.before) ? h.customerPhotos.before : []),
        ...(Array.isArray(h.beforePhotos) ? h.beforePhotos : []),
        ...(typeof h['รูปก่อนจี้'] === 'string' && h['รูปก่อนจี้'].startsWith('http') ? [h['รูปก่อนจี้']] : []),
      ].filter(Boolean);

      const aPhotos = [
        ...(Array.isArray(h.customerPhotos?.after) ? h.customerPhotos.after : []),
        ...(Array.isArray(h.afterPhotos) ? h.afterPhotos : []),
        ...(h.customerPhoto ? [h.customerPhoto] : []),
        ...(typeof h['รูปหลังจี้'] === 'string' && h['รูปหลังจี้'].startsWith('http') ? [h['รูปหลังจี้']] : []),
      ].filter(Boolean);

      if (bPhotos.length === 0 && aPhotos.length === 0) return;

      list.push({
        id: h.id,
        dateStr: String(getFuzzyKey(h, ['วันที่', 'col_1', 'date']) || '').trim(),
        courseName: String(
          getFuzzyKey(h, ['ชื่อคอส', 'รายการ', 'คอร์ส', 'col_16', 'col_8', 'ประเภท', 'col_4']) ||
            'บริการดูแลผิวหน้า'
        ).trim(),
        beforePhotos: Array.from(new Set(bPhotos)),
        afterPhotos: Array.from(new Set(aPhotos)),
      });
    });
    return list;
  }, [customer, histories, custPhone, custNormName]);

  // รวมรูปทั้งหมดไว้สำหรับเปิด Lightbox เลื่อนดูต่อเนื่อง
  const allPhotos = useMemo(() => {
    const arr = [];
    const seen = new Set();
    const push = (url, caption) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      arr.push({ url, caption });
    };
    skinReviews.forEach((r) => {
      const title = r.headline || r.courseName || 'เคสรีวิว';
      if (r.beforePhoto) push(r.beforePhoto, `${title} • BEFORE`);
      if (r.afterPhoto) push(r.afterPhoto, `${title} • AFTER`);
      (r.timelineEntries || []).forEach((s, idx) => {
        (s.photos || []).forEach((u) =>
          push(u, `${title} • ${s.stageLabel || `ช่วงที่ ${idx + 1}`}${s.date ? ` (${s.date})` : ''}`)
        );
      });
    });
    historyPhotoVisits.forEach((v) => {
      v.beforePhotos.forEach((u) => push(u, `${v.courseName} (${v.dateStr || '-'}) • ก่อนทำ`));
      v.afterPhotos.forEach((u) => push(u, `${v.courseName} (${v.dateStr || '-'}) • หลังทำ`));
    });
    return arr;
  }, [skinReviews, historyPhotoVisits]);

  if (!isOpen || !customer) return null;

  const openLightbox = (url) => {
    const idx = allPhotos.findIndex((p) => p.url === url);
    setLightbox({
      photos: allPhotos.length > 0 ? allPhotos : [{ url, caption: custName }],
      index: idx >= 0 ? idx : 0,
    });
  };

  const totalItems = skinReviews.length + historyPhotoVisits.length;

  return (
    <div
      className="fixed inset-0 z-[240] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-2xl max-h-[90vh] rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
              <Camera size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-base leading-tight truncate">
                รูปรีวิว &amp; พัฒนาการผิว: {custName || 'ลูกค้า'}
              </h3>
              <p className="text-[11px] text-amber-50 truncate">
                {custPhone || '-'} • พบ {skinReviews.length} เคสรีวิวในคลัง • {historyPhotoVisits.length} ครั้งที่มีรูปบริการ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5 bg-slate-50/60">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400">
              <Loader2 size={28} className="animate-spin text-amber-500 mb-2" />
              <p className="text-xs font-bold">กำลังโหลดรูปรีวิวของลูกค้า...</p>
            </div>
          ) : totalItems === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-3">
              <ImageIcon size={38} className="mx-auto text-slate-300" />
              <h4 className="font-black text-slate-700 text-sm">
                ยังไม่มีรูปรีวิวหรือรูปก่อน-หลังของลูกค้ารายนี้
              </h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                คุณสามารถเพิ่มเคสรีวิวหรือโยนหลายรูปจากอัลบั้มแชทให้ AI จัดไทม์ไลน์ได้ในเมนู "รีวิวผิวหน้า"
              </p>
              {onGoToSkinReviews && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToSkinReviews();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-black shadow-sm hover:opacity-95 cursor-pointer"
                >
                  <Sparkles size={14} />
                  <span>ไปที่คลังรีวิวเพื่อเพิ่มรูป</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Section 1: คลังรีวิว (skin_reviews) */}
              {skinReviews.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-amber-500" />
                    <span>เคสรีวิวในคลัง ({skinReviews.length} เคส)</span>
                  </h4>

                  {skinReviews.map((r) => {
                    const st = STATUS_LABEL[r.status || 'draft'] || STATUS_LABEL.draft;
                    const timeline = Array.isArray(r.timelineEntries) ? r.timelineEntries : [];
                    return (
                      <div
                        key={r.id}
                        className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden"
                      >
                        {/* Header Row */}
                        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-black text-sm text-slate-900 truncate">
                              {r.headline || r.courseName || 'เคสรีวิวผิวหน้า'}
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                              {r.courseName && <span className="font-bold text-teal-700">{r.courseName}</span>}
                              {r.sessionLabel && <span>• {r.sessionLabel}</span>}
                              {r.rating > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold">
                                  <Star size={11} className="fill-amber-400 text-amber-400" /> {r.rating}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>

                        {/* Before / After Pair */}
                        {(r.beforePhoto || r.afterPhoto) && (
                          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-2">
                            {r.beforePhoto && (
                              <div
                                onClick={() => openLightbox(r.beforePhoto)}
                                className="relative rounded-xl overflow-hidden aspect-[4/3] bg-white cursor-zoom-in"
                              >
                                <img src={r.beforePhoto} alt="Before" className="w-full h-full object-cover" />
                                <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-black/70 text-white text-[9px] font-black">
                                  BEFORE
                                </span>
                              </div>
                            )}
                            {r.afterPhoto && (
                              <div
                                onClick={() => openLightbox(r.afterPhoto)}
                                className="relative rounded-xl overflow-hidden aspect-[4/3] bg-white cursor-zoom-in"
                              >
                                <img src={r.afterPhoto} alt="After" className="w-full h-full object-cover" />
                                <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-md bg-teal-600/90 text-white text-[9px] font-black">
                                  AFTER
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {r.notes && (
                          <p className="px-4 pt-3 text-xs text-slate-600 leading-relaxed">{r.notes}</p>
                        )}

                        {/* Timeline Photos if any */}
                        {timeline.length > 0 && (
                          <div className="p-4 space-y-2.5">
                            <div className="text-[11px] font-black text-indigo-700 flex items-center gap-1">
                              <Clock size={12} />
                              <span>ไทม์ไลน์พัฒนาการ ({timeline.length} ช่วงเวลา)</span>
                            </div>
                            <div className="space-y-2">
                              {timeline.map((step, sIdx) => (
                                <div
                                  key={step.id || sIdx}
                                  className="bg-slate-50 border border-slate-100 rounded-xl p-2.5 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-black text-slate-800">
                                      {sIdx + 1}. {step.stageLabel || `ช่วงที่ ${sIdx + 1}`}
                                    </span>
                                    {step.date && (
                                      <span className="text-[10px] font-bold text-indigo-600">{step.date}</span>
                                    )}
                                  </div>
                                  {step.note && (
                                    <p className="text-[11px] text-slate-600">{step.note}</p>
                                  )}
                                  {Array.isArray(step.photos) && step.photos.length > 0 && (
                                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                                      {step.photos.map((u, pIdx) => (
                                        <img
                                          key={pIdx}
                                          src={u}
                                          alt=""
                                          onClick={() => openLightbox(u)}
                                          className="w-full aspect-square object-cover rounded-lg border border-slate-200 cursor-zoom-in hover:opacity-90"
                                        />
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Section 2: รูปก่อน-หลังจากประวัติบริการ (histories) */}
              {historyPhotoVisits.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <Camera size={14} className="text-teal-600" />
                    <span>รูปถ่ายก่อน-หลังจากประวัติการใช้บริการ ({historyPhotoVisits.length} ครั้ง)</span>
                  </h4>

                  <div className="space-y-2.5">
                    {historyPhotoVisits.map((v) => (
                      <div
                        key={v.id}
                        className="bg-white rounded-2xl border border-slate-200/80 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-black text-slate-800 truncate">{v.courseName}</span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {v.dateStr || '-'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                          {v.beforePhotos.map((u, idx) => (
                            <div
                              key={`b_${idx}`}
                              onClick={() => openLightbox(u)}
                              className="relative aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-zoom-in"
                            >
                              <img src={u} alt="Before" className="w-full h-full object-cover" />
                              <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[8px] font-black">
                                ก่อนทำ
                              </span>
                            </div>
                          ))}
                          {v.afterPhotos.map((u, idx) => (
                            <div
                              key={`a_${idx}`}
                              onClick={() => openLightbox(u)}
                              className="relative aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-zoom-in"
                            >
                              <img src={u} alt="After" className="w-full h-full object-cover" />
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-teal-600/90 text-white text-[8px] font-black">
                                หลังทำ
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
          {onGoToSkinReviews ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToSkinReviews();
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles size={13} />
              <span>จัดการในคลังรีวิว</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>

      {/* Fullscreen Photo Lightbox */}
      {lightbox && lightbox.photos?.[lightbox.index] && (
        <div
          className="fixed inset-0 z-[300] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightbox(null);
          }}
        >
          <div className="w-full max-w-2xl flex items-center justify-between text-white mb-3">
            <div className="min-w-0">
              <p className="text-xs font-black truncate">
                {lightbox.photos[lightbox.index].caption}
              </p>
              <p className="text-[10px] text-white/60">
                รูปที่ {lightbox.index + 1} / {lightbox.photos.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div
            className="relative w-full max-w-2xl flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightbox.photos[lightbox.index].url}
              alt=""
              className="max-h-[78vh] w-auto max-w-full rounded-2xl object-contain shadow-2xl"
            />
            {lightbox.photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) => ({
                      ...prev,
                      index: (prev.index - 1 + prev.photos.length) % prev.photos.length,
                    }))
                  }
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) => ({
                      ...prev,
                      index: (prev.index + 1) % prev.photos.length,
                    }))
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

