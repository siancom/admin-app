// Utility for generating public E-Ticket URLs, sending automated SMS via SMS-KUB Cloud Function,
// and providing native mobile SMS fallback links (iOS & Android)

export const SMSKUB_PROXY_URL =
  'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/smsKubProxy';

export const PUBLIC_TICKET_BASE_ORIGIN = 'https://iris-clinic-admin.web.app';

export const getBookingTicketUrl = (bookingOrId) => {
  const id = typeof bookingOrId === 'object' ? bookingOrId?.id : bookingOrId;
  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    !window.location.origin.includes('localhost')
      ? window.location.origin
      : PUBLIC_TICKET_BASE_ORIGIN;
  if (!id) return origin;
  return `${origin}/t/${encodeURIComponent(String(id).trim())}`;
};

export const formatThaiShortDate = (booking) => {
  if (!booking) return '-';
  const rawDt =
    booking.dateTime || (booking.date ? `${booking.date}T${booking.time || '00:00'}` : '');
  if (rawDt) {
    const parsed = new Date(rawDt.includes('T') ? rawDt : `${rawDt}T00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
      });
    }
  }
  return booking.date || '-';
};

export const formatBookingTimeLabel = (booking) => {
  if (!booking) return '-';
  if (booking.time) {
    const t = String(booking.time).trim().substring(0, 5);
    return t.endsWith('น.') ? t : `${t} น.`;
  }
  if (booking.dateTime && String(booking.dateTime).includes('T')) {
    const t = String(booking.dateTime).split('T')[1]?.substring(0, 5) || '';
    if (t) return `${t} น.`;
  }
  return '-';
};

export const buildBookingSmsText = (booking, options = {}) => {
  if (!booking) return '';
  const includeLink = options.includeLink !== false;
  const customerName = String(booking.customerName || booking.name || 'ลูกค้า').trim();
  const serviceName = String(
    booking.checkedInCourseName || booking.courseName || booking.service || 'บริการทั่วไป'
  ).trim();
  const branchName = String(booking.branch || 'เฉวง').replace(/^สาขา/, '').trim();
  const dateLabel = formatThaiShortDate(booking);
  const timeLabel = formatBookingTimeLabel(booking);

  const lines = [
    `Iris Clinic ยืนยันนัดคุณ${customerName}`,
    `บริการ: ${serviceName}`,
    `นัด: ${dateLabel} เวลา ${timeLabel} (สาขา${branchName})`,
  ];

  if (includeLink) {
    lines.push(`ตั๋วจอง: ${getBookingTicketUrl(booking)}`);
  } else {
    const refCode = String(
      booking.ticketNo || (booking.id ? booking.id.slice(-6).toUpperCase() : '')
    );
    if (refCode) lines.push(`รหัสคิว: #${refCode}`);
  }

  return lines.join('\n');
};

export const fetchSmsKubStatus = async (overrideConfig = {}) => {
  try {
    const res = await fetch(SMSKUB_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status', ...overrideConfig }),
    });
    const data = await res.json().catch(() => ({}));
    return data;
  } catch (err) {
    return { ok: false, error: err?.message || 'ไม่สามารถเชื่อมต่อระบบ SMS ได้' };
  }
};

export const sendSmsViaKub = async ({
  to,
  message,
  sender,
  bookingId,
  forceTest = false,
  apiKey,
  provider,
  traccarToken,
  traccarUrl,
  traccarSlot,
}) => {
  try {
    const payload = {
      action: 'send',
      to,
      message,
      ...(provider ? { provider } : {}),
      ...(sender ? { sender } : {}),
      ...(bookingId ? { bookingId } : {}),
      ...(forceTest ? { forceTest: true } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(traccarToken ? { traccarToken } : {}),
      ...(traccarUrl ? { traccarUrl } : {}),
      ...(traccarSlot !== undefined && traccarSlot !== '' && traccarSlot !== null
        ? { traccarSlot }
        : {}),
    };
    const res = await fetch(SMSKUB_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return data;
  } catch (err) {
    return { ok: false, error: err?.message || 'เชื่อมต่อเซิร์ฟเวอร์ส่ง SMS ไม่สำเร็จ' };
  }
};

export const sendBookingSmsViaApi = async (booking, options = {}) => {
  if (!booking) return { ok: false, error: 'ไม่พบข้อมูลการจอง' };
  const phone = booking.customerPhone || booking.phone || booking.cleanPhone || '';
  if (!phone) return { ok: false, error: 'ไม่พบเบอร์โทรศัพท์ของลูกค้า' };

  const message = buildBookingSmsText(booking, {
    includeLink: options.includeLink !== false,
  });

  return sendSmsViaKub({
    to: phone,
    message,
    sender: options.sender,
    bookingId: booking.id,
    forceTest: Boolean(options.forceTest),
  });
};

export const buildSmsHref = (phone, messageText) => {
  const cleanPhone = String(phone || '').replace(/[^\d+]/g, '');
  const encodedBody = encodeURIComponent(String(messageText || ''));
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAppleDevice = /iPad|iPhone|iPod|Macintosh/i.test(ua);
  const separator = isAppleDevice ? '&' : '?';
  if (!cleanPhone) {
    return `sms:${separator}body=${encodedBody}`;
  }
  return `sms:${cleanPhone}${separator}body=${encodedBody}`;
};

export const openNativeSmsForBooking = (booking) => {
  if (typeof window === 'undefined' || !booking) return;
  const phone = booking.customerPhone || booking.phone || booking.cleanPhone || '';
  const smsText = buildBookingSmsText(booking);
  const href = buildSmsHref(phone, smsText);
  try {
    window.location.href = href;
  } catch (err) {
    console.warn('Unable to auto-open SMS app:', err);
  }
};
