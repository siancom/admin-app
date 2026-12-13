import React, { useState } from 'react';
import {
  MessageSquare,
  Copy,
  Check,
  ExternalLink,
  X,
  CheckCircle2,
  Phone,
  Ticket,
  AlertTriangle,
} from 'lucide-react';
import {
  getBookingTicketUrl,
  buildBookingSmsText,
  buildSmsHref,
} from '../utils/smsTicketUtils';

export default function BookingSmsShareModal({ booking, lineSent = false, smsError = '', onClose }) {
  const [copiedType, setCopiedType] = useState(''); // 'all' | 'link' | ''

  if (!booking) return null;

  const phone = booking.customerPhone || booking.phone || booking.cleanPhone || '';
  const ticketUrl = getBookingTicketUrl(booking);
  const smsText = buildBookingSmsText(booking);
  const smsHref = buildSmsHref(phone, smsText);

  const handleCopy = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(''), 2200);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedType(type);
      setTimeout(() => setCopiedType(''), 2200);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-100 overflow-hidden animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-500 to-emerald-600 p-5 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
              <Ticket size={22} />
            </div>
            <div>
              <h3 className="font-black text-lg leading-tight">บันทึกคิวจองสำเร็จ!</h3>
              <p className="text-xs text-teal-50 mt-0.5">
                ส่งลิงก์ตั๋วจอง E-Ticket ให้คุณ{booking.customerName || 'ลูกค้า'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {smsError && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
              <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div>ส่ง SMS อัตโนมัติ (SMS-KUB) ไม่ผ่าน: {smsError}</div>
                <div className="font-normal text-rose-700 mt-0.5">
                  สามารถคัดลอกลิงก์ตั๋วด้านล่าง หรือกดปุ่มส่งผ่านแอป SMS มือถือสำรองได้ทันทีครับ
                </div>
              </div>
            </div>
          )}

          {/* LINE Status Notice */}
          {lineSent ? (
            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>ระบบส่ง E-Ticket เข้า LINE ของลูกค้าให้อัตโนมัติแล้ว (สามารถส่งทาง SMS เพิ่มได้)</span>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
              <Phone size={15} className="text-amber-600 shrink-0" />
              <span>
                ลูกค้ายังไม่ได้ผูก LINE — กดปุ่มด้านล่างเพื่อเด้งแอป SMS ส่งลิงก์ตั๋วไปที่เบอร์{' '}
                <span className="font-mono underline">{phone || '-'}</span>
              </span>
            </div>
          )}

          {/* SMS Preview Box */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                ตัวอย่างข้อความที่จะส่งใน SMS
              </span>
              <a
                href={ticketUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-teal-600 hover:text-teal-700 inline-flex items-center gap-1"
              >
                <span>ดูหน้าตั๋ว</span>
                <ExternalLink size={11} />
              </a>
            </div>
            <pre className="text-xs font-sans text-slate-700 whitespace-pre-wrap break-all leading-relaxed bg-white p-3 rounded-xl border border-slate-200/80">
              {smsText}
            </pre>
          </div>

          {/* Primary Action: Native SMS App Anchor */}
          <div className="space-y-2.5">
            <a
              href={smsHref}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-500/25 active:scale-[0.98] transition-all"
            >
              <MessageSquare size={18} />
              <span>เด้งเข้าแอป SMS ในมือถือ ({phone || 'ระบุเบอร์'})</span>
            </a>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopy(smsText, 'all')}
                className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              >
                {copiedType === 'all' ? (
                  <>
                    <Check size={14} className="text-emerald-600" />
                    <span className="text-emerald-700">คัดลอกข้อความแล้ว</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>คัดลอกข้อความ+ลิงก์</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleCopy(ticketUrl, 'link')}
                className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              >
                {copiedType === 'link' ? (
                  <>
                    <Check size={14} className="text-emerald-600" />
                    <span className="text-emerald-700">คัดลอกลิงก์แล้ว</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>คัดลอกเฉพาะลิงก์</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
          >
            ปิดหน้าต่างนี้
          </button>
        </div>
      </div>
    </div>
  );
}

