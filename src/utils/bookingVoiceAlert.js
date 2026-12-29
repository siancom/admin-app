// 🔔 Luxury Spa Reception Chime + Lifelike Thai Gemini AI Voice Alert for Booking Notifications
const VOICE_TTS_URL = 'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/irisLotteryVoice';

let _audioCtx = null;
let _activeAudio = null;

function getAudioCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!_audioCtx) _audioCtx = new Ctx();
  if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(() => {});
  return _audioCtx;
}

export function unlockBookingAudio() {
  try {
    const ctx = getAudioCtx();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {}
}

/** 🛎️ Pleasant two-tone luxury clinic reception bell ("Ding-Dong!") */
export function playReceptionChime(kind = 'new') {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes =
      kind === 'cancel'
        ? [
            { freq: 659.25, t: 0, dur: 0.24 }, // E5
            { freq: 523.25, t: 0.22, dur: 0.36 }, // C5
          ]
        : kind === 'reschedule'
          ? [
              { freq: 587.33, t: 0, dur: 0.2 }, // D5
              { freq: 783.99, t: 0.18, dur: 0.34 }, // G5
            ]
          : [
              { freq: 783.99, t: 0, dur: 0.22 }, // G5
              { freq: 1046.5, t: 0.2, dur: 0.42 }, // C6
              { freq: 1318.5, t: 0.38, dur: 0.5 }, // E6
            ];

    notes.forEach(({ freq, t, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + t);
      gain.gain.setValueAtTime(0.001, now + t);
      gain.gain.linearRampToValueAtTime(0.24, now + t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + dur + 0.04);
    });
  } catch {}
}

const THAI_MONTHS_SPOKEN = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

function formatSpokenDate(dateStr) {
  if (!dateStr) return '';
  const s = String(dateStr).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const day = Number(isoMatch[3]);
    const monthIdx = Number(isoMatch[2]) - 1;
    if (day >= 1 && monthIdx >= 0 && monthIdx < 12) {
      return `วันที่ ${day} ${THAI_MONTHS_SPOKEN[monthIdx]}`;
    }
  }
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const monthIdx = Number(slashMatch[2]) - 1;
    if (day >= 1 && monthIdx >= 0 && monthIdx < 12) {
      return `วันที่ ${day} ${THAI_MONTHS_SPOKEN[monthIdx]}`;
    }
  }
  return '';
}

function formatSpokenTime(timeStr) {
  if (!timeStr) return '';
  const m = String(timeStr).match(/(\d{1,2}):(\d{2})/);
  if (!m) return `เวลา ${timeStr}`;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  return mm > 0 ? `เวลา ${hh} นาฬิกา ${mm} นาที` : `เวลา ${hh} นาฬิกา`;
}

export function formatAdminBookingSpeech(booking, kind = 'new') {
  const name = String(booking?.customerName || booking?.name || 'ลูกค้า').trim();
  const service = String(booking?.serviceName || booking?.courseName || 'ดูแลผิว').trim().slice(0, 42);
  const branch = String(booking?.branch || '').replace(/^สาขา/, '').trim();
  const datePart = formatSpokenDate(booking?.date || booking?.dateTime);
  const timePart = formatSpokenTime(booking?.time || (booking?.dateTime && String(booking.dateTime).includes('T') ? String(booking.dateTime).split('T')[1] : ''));

  if (kind === 'cancel') {
    return `แจ้งเตือนคิวถูกยกเลิกค่ะ คิวนัดหมายของคุณ${name} ${datePart} ${timePart} ถูกยกเลิกแล้วค่ะ`.replace(/\s+/g, ' ').trim();
  }
  if (kind === 'reschedule') {
    return `มีการเลื่อนคิวนัดหมายค่ะ คุณ${name} เลื่อนเป็น ${datePart} ${timePart} ${branch ? `สาขา${branch}` : ''} ค่ะ`.replace(/\s+/g, ' ').trim();
  }
  return `มีคิวจองใหม่ค่ะ คุณ${name} จอง${service} ${datePart} ${timePart} ${branch ? `สาขา${branch}` : ''} ค่ะ`.replace(/\s+/g, ' ').trim();
}

function fallbackBrowserSpeak(text) {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'th-TH';
    utter.rate = 1.0;
    utter.pitch = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {}
}

export async function speakBookingAlert({
  text,
  mood = 'booking_admin',
  chimeType = 'new',
  playChime = true,
} = {}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return false;

  if (playChime) {
    playReceptionChime(chimeType);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(VOICE_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, mood }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.audioBase64) {
      if (_activeAudio) {
        try {
          _activeAudio.pause();
        } catch {}
      }
      const audio = new Audio(`data:${json.mimeType || 'audio/wav'};base64,${json.audioBase64}`);
      audio.volume = 1.0;
      _activeAudio = audio;
      await audio.play();
      return true;
    }
  } catch (err) {
    console.warn('Booking AI voice fallback to browser TTS:', err?.message || err);
  }

  fallbackBrowserSpeak(cleanText);
  return false;
}
