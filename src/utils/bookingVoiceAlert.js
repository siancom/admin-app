// 🔔 Luxury Spa Reception Chime + Lifelike Thai Gemini AI Voice Alert for Booking Notifications
// Uses unlocked Web Audio API (AudioContext + decodeAudioData) as primary playback so async
// Firestore onSnapshot booking alerts NEVER get blocked by Safari/iOS/Chrome autoplay policies.
const VOICE_TTS_URL = 'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/irisLotteryVoice';

// Minimal valid 44-byte silent WAV (8kHz 8-bit mono, 1 sample) for HTMLAudioElement unlock
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let _audioCtx = null;
let _sharedAudio = null;
let _activeSource = null;
let _audioUnlocked = false;
let _listenersBound = false;

function getAudioCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!_audioCtx) {
    _audioCtx = new Ctx();
  }
  return _audioCtx;
}

export function isBookingAudioUnlocked() {
  if (_audioUnlocked) return true;
  if (_audioCtx && _audioCtx.state === 'running') {
    _audioUnlocked = true;
    return true;
  }
  return false;
}

/** 🔓 Unlock both Web Audio API (AudioContext) and HTMLAudioElement on user gesture */
export function unlockBookingAudio() {
  try {
    const ctx = getAudioCtx();
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (ctx.state === 'running') _audioUnlocked = true;
        }).catch(() => {});
      }
      // Play 1-sample silent buffer (required by iOS / iPadOS Safari to truly unlock AudioContext)
      try {
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch {}
      if (ctx.state === 'running') {
        _audioUnlocked = true;
      }
    }

    if (typeof Audio !== 'undefined') {
      if (!_sharedAudio) {
        _sharedAudio = new Audio();
        _sharedAudio.playsInline = true;
      }
      if (!_audioUnlocked) {
        _sharedAudio.src = SILENT_WAV_DATA_URI;
        _sharedAudio.volume = 0.01;
        const p = _sharedAudio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            _sharedAudio.pause();
            _sharedAudio.volume = 1.0;
            _audioUnlocked = true;
          }).catch(() => {});
        }
      }
    }
  } catch {}
  return isBookingAudioUnlocked();
}

/** Bind global gesture listeners once so ANY tap/click/key anywhere on the dashboard unlocks audio */
export function ensureBookingAudioAutoUnlock(onUnlocked) {
  if (typeof window === 'undefined' || _listenersBound) return;
  _listenersBound = true;

  const events = ['pointerdown', 'touchstart', 'click', 'keydown'];
  const handler = () => {
    const ok = unlockBookingAudio();
    if (ok) {
      if (typeof onUnlocked === 'function') {
        try { onUnlocked(); } catch {}
      }
      events.forEach((ev) => window.removeEventListener(ev, handler, true));
      _listenersBound = false;
    }
  };
  events.forEach((ev) => window.addEventListener(ev, handler, { capture: true, passive: true }));
}

function base64ToArrayBuffer(base64) {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/** 🛎️ Pleasant multi-tone luxury clinic reception bell ("Ding-Dong!") */
export function playReceptionChime(kind = 'new') {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    const notes =
      kind === 'cancel'
        ? [
            { freq: 659.25, t: 0, dur: 0.28 }, // E5
            { freq: 523.25, t: 0.24, dur: 0.42 }, // C5
          ]
        : kind === 'reschedule'
          ? [
              { freq: 587.33, t: 0, dur: 0.24 }, // D5
              { freq: 783.99, t: 0.2, dur: 0.4 }, // G5
            ]
          : [
              { freq: 783.99, t: 0, dur: 0.25 }, // G5
              { freq: 1046.5, t: 0.22, dur: 0.45 }, // C6
              { freq: 1318.5, t: 0.42, dur: 0.55 }, // E6
            ];

    notes.forEach(({ freq, t, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + t);
      gain.gain.setValueAtTime(0.001, now + t);
      gain.gain.linearRampToValueAtTime(0.32, now + t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + dur + 0.05);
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
  const timePart = formatSpokenTime(
    booking?.time ||
      (booking?.dateTime && String(booking.dateTime).includes('T')
        ? String(booking.dateTime).split('T')[1]
        : '')
  );

  if (kind === 'cancel') {
    return `แจ้งเตือนคิวถูกยกเลิกค่ะ คิวนัดหมายของคุณ${name} ${datePart} ${timePart} ถูกยกเลิกแล้วค่ะ`
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (kind === 'reschedule') {
    return `มีการเลื่อนคิวนัดหมายค่ะ คุณ${name} เลื่อนเป็น ${datePart} ${timePart} ${branch ? `สาขา${branch}` : ''} ค่ะ`
      .replace(/\s+/g, ' ')
      .trim();
  }
  return `มีคิวจองใหม่ค่ะ คุณ${name} จอง${service} ${datePart} ${timePart} ${branch ? `สาขา${branch}` : ''} ค่ะ`
    .replace(/\s+/g, ' ')
    .trim();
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

async function playWavBase64(base64, mimeType = 'audio/wav') {
  // 1) Primary: Play through unlocked Web Audio API (bypasses async autoplay blocks on Safari/Chrome)
  try {
    const ctx = getAudioCtx();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
        const arrayBuf = base64ToArrayBuffer(base64);
        const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
        if (_activeSource) {
          try {
            _activeSource.stop();
          } catch {}
          _activeSource = null;
        }
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        const gain = ctx.createGain();
        gain.gain.value = 1.15;
        source.connect(gain);
        gain.connect(ctx.destination);
        _activeSource = source;
        source.start(0);
        return true;
      }
    }
  } catch (err) {
    console.warn('WebAudio decode/play fallback to HTMLAudio:', err?.message || err);
  }

  // 2) Secondary: Reusable pre-unlocked HTMLAudioElement
  try {
    const audio = _sharedAudio || new Audio();
    _sharedAudio = audio;
    audio.pause();
    audio.src = `data:${mimeType};base64,${base64}`;
    audio.volume = 1.0;
    audio.playsInline = true;
    await audio.play();
    return true;
  } catch (err) {
    console.warn('HTMLAudio play blocked:', err?.message || err);
    return false;
  }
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
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(VOICE_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, mood }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.audioBase64) {
      const played = await playWavBase64(json.audioBase64, json.mimeType || 'audio/wav');
      if (played) return true;
    }
  } catch (err) {
    console.warn('Booking AI voice fallback to browser TTS:', err?.message || err);
  }

  fallbackBrowserSpeak(cleanText);
  return false;
}
