import React, { useEffect, useState } from 'react';
import { signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { QRCodeSVG } from 'qrcode.react';
import {
  Calendar,
  Clock,
  MapPin,
  User,
  Users,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageCircle,
  Bed,
  Ticket,
} from 'lucide-react';
import { auth, db } from '../config/firebase';
import { getSafeDateTime, getBookingStatus } from '../utils/dateUtils';
import CustomerDiscoverBanner from './CustomerDiscoverBanner';

const LINE_LIFF_UNIVERSAL_URL = 'https://line.me/R/app/1657901378-jqDBnplK';

export default function PublicBookingTicketPage({ ticketId }) {
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let unsubDoc = null;
    let isMounted = true;

    const cleanId = String(ticketId || '').trim();
    if (!cleanId) {
      setErrorMsg('ไม่พบรหัสตั๋วจองคิว');
      setLoading(false);
      return undefined;
    }

    const subscribeBooking = () => {
      if (unsubDoc) return;
      const docRef = doc(db, 'bookings', cleanId);
      unsubDoc = onSnapshot(
        docRef,
        (snap) => {
          if (!isMounted) return;
          if (snap.exists()) {
            setBooking({ id: snap.id, ...snap.data() });
            setErrorMsg('');
          } else {
            setBooking(null);
            setErrorMsg('ไม่พบข้อมูลตั๋วจองคิวนี้ หรือรายการอาจถูกยกเลิก/ลบแล้ว');
          }
          setLoading(false);
        },
        (err) => {
          console.error('Public ticket read error:', err);
          if (!isMounted) return;
          setErrorMsg('ไม่สามารถโหลดข้อมูลตั๋วจองได้ กรุณาลองใหม่อีกครั้ง');
          setLoading(false);
        }
      );
    };

    const unsubAuth = onAuthStateChanged(auth, async (usr) => {
      if (usr) {
        subscribeBooking();
      } else {
        try {
          await signInAnonymously(auth);
        } catch (err) {
          console.error('Anonymous auth error on ticket page:', err);
          // Attempt direct read fallback in case Firestore rules allow public document get
          subscribeBooking();
        }
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
      if (unsubDoc) unsubDoc();
    };
  }, [ticketId]);

  useEffect(() => {
    if (booking?.customerName) {
      document.title = `บัตรคิว E-Ticket คุณ${booking.customerName} • Iris Clinic`;
    } else {
      document.title = 'บัตรคิวนัดหมาย E-Ticket • Iris Clinic';
    }
  }, [booking]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-teal-50 via-slate-50 to-white flex flex-col items-center justify-center p-6">
        <div className="bg-white p-8 rounded-3xl shadow-xl border border-teal-100 flex flex-col items-center max-w-xs w-full text-center">
          <Loader2 className="w-10 h-10 text-teal-600 animate-spin mb-3" />
          <p className="font-black text-slate-800 text-base">กำลังโหลดตั๋วจองคิว...</p>
          <p className="text-xs text-slate-400 mt-1">Iris Clinic E-Ticket</p>
        </div>
      </div>
    );
  }

  if (errorMsg || !booking) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-rose-50/70 via-slate-50 to-white flex flex-col items-center justify-center p-5">
        <div className="bg-white p-7 rounded-3xl shadow-xl border border-slate-200 max-w-sm w-full text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 border border-rose-200 flex items-center justify-center mx-auto">
            <AlertCircle size={28} />
          </div>
          <div>
            <h1 className="font-black text-lg text-slate-800">ไม่พบตั๋วจองคิว</h1>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">{errorMsg}</p>
          </div>
          <a
            href={LINE_LIFF_UNIVERSAL_URL}
            className="w-full py-3 px-4 rounded-2xl bg-[#06C755] hover:bg-[#05b34c] text-white font-black text-sm flex items-center justify-center gap-2 shadow-md transition-all"
          >
            <MessageCircle size={18} />
            <span>ติดต่อคลินิก / จองคิวผ่าน LINE</span>
          </a>
        </div>
      </div>
    );
  }

  const status = getBookingStatus(booking);
  const safeDt = getSafeDateTime(booking);
  let displayDate = booking.date || '-';
  let displayTime = booking.time ? `${String(booking.time).substring(0, 5)} น.` : '-';

  if (safeDt && safeDt.includes('T')) {
    const dtObj = new Date(safeDt);
    if (!Number.isNaN(dtObj.getTime())) {
      displayDate = dtObj.toLocaleDateString('th-TH', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
    const timePart = safeDt.split('T')[1]?.substring(0, 5);
    if (timePart) displayTime = `${timePart} น.`;
  }

  const branchName = String(booking.branch || 'เฉวง').replace(/^สาขา/, '').trim();
  const serviceName = String(
    booking.checkedInCourseName || booking.courseName || booking.service || 'บริการทั่วไป'
  );
  const guestsCount = Number(booking.guestsCount || booking.pax || 1);
  const qrValue = String(booking.ticketNo || booking.id || '');
  const shortTicketCode = String(
    booking.ticketNo || (booking.id ? booking.id.slice(-6).toUpperCase() : '')
  );

  const headerGradient =
    status === 'กำลังใช้บริการ'
      ? 'from-purple-600 via-indigo-600 to-violet-700'
      : status === 'เสร็จสิ้น'
      ? 'from-emerald-600 to-teal-700'
      : status === 'ยกเลิก'
      ? 'from-rose-600 to-red-700'
      : status === 'ยืนยันแล้ว'
      ? 'from-teal-600 via-emerald-600 to-teal-700'
      : 'from-amber-500 to-orange-600';

  const statusBadgeClass =
    status === 'กำลังใช้บริการ'
      ? 'bg-purple-100 text-purple-800 border-purple-300'
      : status === 'เสร็จสิ้น'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
      : status === 'ยกเลิก'
      ? 'bg-rose-100 text-rose-800 border-rose-300'
      : status === 'ยืนยันแล้ว'
      ? 'bg-teal-100 text-teal-800 border-teal-300'
      : 'bg-amber-100 text-amber-800 border-amber-300';

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-50/90 via-slate-50 to-slate-100 py-6 px-4 flex flex-col items-center justify-center">
      <div className="w-full max-w-md bg-white rounded-[32px] shadow-2xl border border-slate-200/80 overflow-hidden">
        {/* Top Brand & Status Header */}
        <div className={`bg-gradient-to-r ${headerGradient} p-6 text-white relative overflow-hidden`}>
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-xs font-black tracking-wide">
              <Ticket size={14} />
              <span>IRIS CLINIC • E-TICKET</span>
            </div>
            <span className="font-mono text-xs font-bold bg-black/20 px-2.5 py-1 rounded-lg">
              #{shortTicketCode}
            </span>
          </div>

          <div className="mt-4">
            <div className="text-xs opacity-90 font-medium">บัตรคิวนัดหมายของคุณ</div>
            <h1 className="text-2xl font-black tracking-tight mt-0.5">
              {booking.customerName || 'ลูกค้าคนสำคัญ'}
            </h1>
          </div>

          <div className="mt-3 inline-flex items-center gap-1.5 bg-white text-slate-900 px-3 py-1 rounded-full text-xs font-black shadow-sm">
            <CheckCircle2
              size={14}
              className={
                status === 'ยกเลิก'
                  ? 'text-rose-600'
                  : status === 'กำลังใช้บริการ'
                  ? 'text-purple-600'
                  : 'text-emerald-600'
              }
            />
            <span>สถานะ: {status}</span>
          </div>
        </div>

        {/* Appointment Time Highlight */}
        <div className="p-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 text-center">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-center gap-1">
              <Clock size={13} className="text-teal-600" />
              <span>วันและเวลานัดหมาย</span>
            </div>
            <div className="text-3xl font-black text-teal-700 mt-1">{displayTime}</div>
            <div className="text-sm font-bold text-slate-700 mt-0.5 flex items-center justify-center gap-1.5">
              <Calendar size={14} className="text-slate-400" />
              <span>{displayDate}</span>
            </div>
          </div>

          {booking.cancelReason && status === 'ยกเลิก' && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
              หมายเหตุการยกเลิก: {booking.cancelReason}
            </div>
          )}

          {/* Booking Details */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 space-y-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="text-slate-400 font-bold text-xs flex items-center gap-1.5 shrink-0">
                <Sparkles size={14} className="text-teal-600" />
                บริการ / คอร์ส
              </span>
              <span className="font-black text-slate-800 text-right">{serviceName}</span>
            </div>

            <div className="border-t border-dashed border-slate-100 pt-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-400 font-bold text-xs flex items-center gap-1.5">
                <MapPin size={14} className="text-teal-600" />
                สาขาที่ใช้บริการ
              </span>
              <span className="font-black text-slate-800">สาขา{branchName}</span>
            </div>

            <div className="border-t border-dashed border-slate-100 pt-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-400 font-bold text-xs flex items-center gap-1.5">
                <Users size={14} className="text-teal-600" />
                จำนวนผู้รับบริการ
              </span>
              <span className="font-bold text-slate-700">{guestsCount} ท่าน</span>
            </div>

            {booking.bedNumber && (
              <div className="border-t border-dashed border-slate-100 pt-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-400 font-bold text-xs flex items-center gap-1.5">
                  <Bed size={14} className="text-purple-600" />
                  เตียงบริการ
                </span>
                <span className="font-black text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-lg border border-purple-200 text-xs">
                  เตียง {booking.bedNumber}
                </span>
              </div>
            )}

            <div className="border-t border-dashed border-slate-100 pt-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-400 font-bold text-xs flex items-center gap-1.5">
                <User size={14} className="text-teal-600" />
                สถานะคิวล่าสุด
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-black border ${statusBadgeClass}`}>
                {status}
              </span>
            </div>
          </div>

          {/* Perforated Ticket Divider */}
          <div className="relative flex items-center justify-center my-1">
            <div className="w-full border-t-2 border-dashed border-slate-200"></div>
          </div>

          {/* QR Code for Check-in */}
          {status !== 'ยกเลิก' && (
            <div className="flex flex-col items-center text-center pt-1 pb-2">
              <p className="text-xs font-black text-slate-700 mb-2.5">
                แสดง QR Code นี้ให้พนักงานเมื่อมาถึงสาขา
              </p>
              <div className="p-3.5 bg-white rounded-2xl border-2 border-teal-100 shadow-md">
                <QRCodeSVG value={qrValue} size={176} level="H" />
              </div>
              <p className="text-[11px] font-mono font-bold text-slate-400 mt-2">
                รหัสอ้างอิง: {booking.ticketNo || booking.id}
              </p>
            </div>
          )}

          {/* Connect LINE CTA */}
          <div className="pt-1 space-y-2">
            <a
              href={LINE_LIFF_UNIVERSAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#06C755] to-[#00B900] hover:opacity-95 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition-all"
            >
              <MessageCircle size={18} />
              <span>เชื่อมต่อ LINE รับแจ้งเตือนคิวอัตโนมัติ</span>
            </a>
            <p className="text-[11px] text-center text-slate-400">
              กรุณามาถึงสาขาก่อนเวลานัดหมายประมาณ 5–10 นาที ขอบคุณที่ใช้บริการ Iris Clinic ค่ะ
            </p>
          </div>
        </div>
      </div>

      {/* Customer Discover Banner: Reviews & Skincare Articles */}
      <div className="max-w-md w-full mt-5">
        <CustomerDiscoverBanner mode="both" compact />
      </div>
    </div>
  );
}

