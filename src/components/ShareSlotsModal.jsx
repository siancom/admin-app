import React, { useMemo, useState } from 'react';
import { Calendar, Check, Copy, Search, Send, X, Sparkles } from 'lucide-react';
import { getLocalYYYYMMDD } from '../utils/parse';
import { sendAvailableSlotsLineNotification } from '../utils/lineUtils';

const CLINIC_TIME_SLOTS = [
  '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30',
  '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00'
];
const CANCELLED_STATUSES = ['ยกเลิก', 'ยกเลิกโดยลูกค้า', 'ยกเลิกฉุกเฉิน'];
const LIFF_BOOKING_URL = 'https://liff.line.me/1657901378-jqDBnplK?page=booking';

function addDaysStr(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return getLocalYYYYMMDD(d);
}

function formatThaiDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function ShareSlotsModal({
  isOpen,
  initialDate,
  initialBranch = 'all',
  bookings = [],
  storeHolidays = [],
  branches = [],
  bookingConfig = {},
  customers = [],
  onClose,
}) {
  const [dateStr, setDateStr] = useState(initialDate || getLocalYYYYMMDD());
  const [branchFilter, setBranchFilter] = useState(initialBranch || 'all');
  const [copied, setCopied] = useState(false);
  const [custQuery, setCustQuery] = useState('');
  const [sendingUid, setSendingUid] = useState('');
  const [sentUid, setSentUid] = useState('');

  React.useEffect(() => {
    if (isOpen) {
      setDateStr(initialDate || getLocalYYYYMMDD());
      setBranchFilter(initialBranch || 'all');
      setCopied(false);
      setSentUid('');
    }
  }, [isOpen, initialDate, initialBranch]);

  const activeBranches = useMemo(() => {
    const list = (branches || [])
      .filter((b) => !b.isMaintenance && (b.name || b.id))
      .map((b) => String(b.name || b.id).replace(/^สาขา/, '').trim());
    return list.length > 0 ? list : ['เฉวง', 'บ่อผุด'];
  }, [branches]);

  const targetBranches = useMemo(() => {
    if (branchFilter === 'all') return activeBranches;
    const clean = String(branchFilter).replace(/^สาขา/, '').trim();
    return activeBranches.includes(clean) ? [clean] : activeBranches;
  }, [branchFilter, activeBranches]);

  const branchSummaries = useMemo(() => {
    const baseCap = Number(bookingConfig?.maxConcurrentBookings || 2);
    const overrides = bookingConfig?.extraSlotOverrides || {};
    const todayStr = getLocalYYYYMMDD();
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    const dayBookings = (bookings || []).filter(
      (b) => b.date === dateStr && !CANCELLED_STATUSES.includes(b.status)
    );

    return targetBranches.map((cleanBranch) => {
      const isHoliday = (storeHolidays || []).some((h) => {
        const matchesDate = h.date === dateStr || h.id === dateStr || (typeof h.id === 'string' && h.id.startsWith(`${dateStr}_`));
        if (!matchesDate) return false;
        if (h.branch === 'all' || (Array.isArray(h.branches) && h.branches.includes('all'))) return true;
        if (!h.branch && (!h.branches || h.branches.length === 0)) return true;
        const list = Array.isArray(h.branches) && h.branches.length > 0 ? h.branches : (h.branch ? [h.branch] : []);
        return list.some((b) => String(b || '').replace(/^สาขา/, '').trim() === cleanBranch);
      });

      const slots = CLINIC_TIME_SLOTS.map((slotTime) => {
        const [sh, sm] = slotTime.split(':').map(Number);
        const slotMinutes = sh * 60 + sm;
        const isPassed = dateStr === todayStr && slotMinutes <= nowMinutes + 15;
        const extra = Number(overrides[`${dateStr}_${cleanBranch}_${slotTime}`] || 0);
        const totalCap = baseCap + extra;
        const bookedCount = dayBookings.filter((b) => {
          const bBranch = String(b.branch || '').replace(/^สาขา/, '').trim();
          return bBranch === cleanBranch && (b.time === slotTime || (typeof b.time === 'string' && b.time.startsWith(slotTime)));
        }).length;
        return {
          time: slotTime,
          totalCap,
          bookedCount,
          remaining: Math.max(0, totalCap - bookedCount),
          isPassed,
        };
      });

      return { branchName: cleanBranch, isHoliday, slots };
    });
  }, [dateStr, targetBranches, bookings, storeHolidays, bookingConfig]);

  const thaiDateLabel = formatThaiDate(dateStr);

  const formattedChatText = useMemo(() => {
    const lines = [`📅 ตารางคิวว่าง ${thaiDateLabel}`];
    branchSummaries.forEach((br) => {
      lines.push('');
      lines.push(`📍 สาขา${br.branchName}`);
      if (br.isHoliday) {
        lines.push('🔴 ร้านหยุดให้บริการในวันนี้ค่ะ');
      } else {
        const avail = br.slots.filter((s) => !s.isPassed && s.remaining > 0);
        if (avail.length === 0) {
          lines.push('😔 คิวเต็มหมดแล้วค่ะ');
        } else {
          lines.push(`🟢 เวลาที่ว่าง (${avail.length} รอบ):`);
          lines.push(avail.map((s) => `${s.time} (ว่าง ${s.remaining})`).join(' | '));
          lines.push(`👉 กดจองเลย: ${LIFF_BOOKING_URL}&branch=${encodeURIComponent(br.branchName)}&date=${dateStr}`);
        }
      }
    });
    return lines.join('\n');
  }, [branchSummaries, thaiDateLabel, dateStr]);

  const lineCustomers = useMemo(() => {
    const q = custQuery.trim().toLowerCase();
    const withLine = (customers || []).filter((c) => c.lineUid && !String(c.lineUid).includes('mock'));
    if (!q) return withLine.slice(0, 6);
    return withLine
      .filter((c) => {
        const text = `${c.computedName || ''} ${c.computedNickname || ''} ${c.computedPhone || ''}`.toLowerCase();
        return text.includes(q);
      })
      .slice(0, 10);
  }, [customers, custQuery]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedChatText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = formattedChatText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleSendLine = async (customer) => {
    if (!customer?.lineUid) return;
    setSendingUid(customer.lineUid);
    try {
      await sendAvailableSlotsLineNotification(customer.lineUid, dateStr, thaiDateLabel, branchSummaries);
      setSentUid(customer.lineUid);
      setTimeout(() => setSentUid(''), 3000);
    } finally {
      setSendingUid('');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[220] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-2xl max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col border border-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-600 to-emerald-600 text-white p-4 sm:p-5 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-lg font-black flex items-center gap-2">
              <Sparkles size={18} /> คัดลอก / ส่งตารางคิวว่างในแชต
            </h3>
            <p className="text-xs text-teal-100 mt-0.5">
              ก๊อปปี้ไปวางใน LINE / Facebook / IG หรือส่งการ์ด Flex เข้า LINE ลูกค้าได้ทันที
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 custom-scrollbar">
          {/* Date & Branch Selector */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: 'วันนี้', val: addDaysStr(0) },
              { label: 'พรุ่งนี้', val: addDaysStr(1) },
              { label: 'มะรืน', val: addDaysStr(2) },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => setDateStr(btn.val)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  dateStr === btn.val
                    ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {btn.label}
              </button>
            ))}
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-700 outline-none"
            />
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">ทุกสาขา</option>
              {activeBranches.map((b) => (
                <option key={b} value={b}>สาขา{b}</option>
              ))}
            </select>
          </div>

          {/* Copyable Chat Text Preview */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Calendar size={14} className="text-teal-600" /> ข้อความพร้อมส่งในแชต
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-teal-600 hover:bg-teal-700 text-white shadow-xs'
                }`}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'คัดลอกแล้ว!' : 'คัดลอกข้อความ'}
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-white border border-slate-200 rounded-xl p-3 max-h-48 overflow-y-auto leading-relaxed">
              {formattedChatText}
            </pre>
          </div>

          {/* Direct Push Flex Message to LINE Customer */}
          {customers.length > 0 && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                <Send size={14} className="text-emerald-600" />
                ส่งการ์ดสล็อตคิวว่าง (Flex Message) เข้า LINE ลูกค้าโดยตรง
              </div>
              <div className="flex items-center bg-white border border-emerald-200 rounded-xl px-3 py-2">
                <Search size={14} className="text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  value={custQuery}
                  onChange={(e) => setCustQuery(e.target.value)}
                  placeholder="พิมพ์ชื่อ, ชื่อเล่น หรือเบอร์โทรลูกค้าที่เชื่อมต่อ LINE..."
                  className="w-full text-xs outline-none bg-transparent"
                />
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {lineCustomers.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-3">ไม่พบลูกค้าที่เชื่อมต่อ LINE</p>
                ) : (
                  lineCustomers.map((c) => {
                    const isSending = sendingUid === c.lineUid;
                    const isSent = sentUid === c.lineUid;
                    return (
                      <div
                        key={c.id || c.lineUid}
                        className="flex items-center justify-between gap-2 bg-white border border-emerald-100 rounded-xl px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 truncate">
                            {c.computedName} {c.computedNickname ? `(${c.computedNickname})` : ''}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">{c.computedPhone || '-'}</div>
                        </div>
                        <button
                          type="button"
                          disabled={isSending}
                          onClick={() => handleSendLine(c)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-black flex items-center gap-1 shrink-0 transition-all cursor-pointer ${
                            isSent
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-[#06C755] hover:bg-[#05b34c] text-white shadow-2xs'
                          }`}
                        >
                          {isSent ? <Check size={12} /> : <Send size={12} />}
                          {isSending ? 'กำลังส่ง...' : isSent ? 'ส่งเข้า LINE แล้ว' : 'ส่งเข้า LINE'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

