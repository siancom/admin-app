import React, { useState } from 'react';

const STICKER_STYLES = {
  iris_hello: { pill: 'bg-teal-600 text-white', anim: 'iris-bow', p1: '✨', p2: '🌟' },
  iris_welcome: { pill: 'bg-emerald-600 text-white', anim: 'iris-float', p1: '💖', p2: '✨' },
  iris_thankyou: { pill: 'bg-rose-500 text-white', anim: 'iris-bow', p1: '💐', p2: '💕' },
  iris_ok: { pill: 'bg-blue-600 text-white', anim: 'iris-bounce', p1: '✨', p2: '💙' },
  iris_wait: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-breathe', p1: '⏳', p2: '✨' },
  iris_booked: { pill: 'bg-indigo-600 text-white', anim: 'iris-bounce', p1: '✅', p2: '✨' },
  iris_see_you: { pill: 'bg-cyan-600 text-white', anim: 'iris-wave', p1: '🌴', p2: '✨' },
  iris_on_the_way: { pill: 'bg-purple-600 text-white', anim: 'iris-drive', p1: '💨', p2: '✨' },
  iris_arrived: { pill: 'bg-teal-700 text-white', anim: 'iris-bounce', p1: '📍', p2: '✨' },
  iris_remind: { pill: 'bg-pink-600 text-white', anim: 'iris-ring', p1: '⏰', p2: '💖' },
  iris_glow: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-float', p1: '✨', p2: '🌟' },
  iris_facial: { pill: 'bg-pink-500 text-white', anim: 'iris-breathe', p1: '🌸', p2: '✨' },
  iris_vip: { pill: 'bg-[#090e2c] text-amber-300', anim: 'iris-float', p1: '💎', p2: '✨' },
  iris_love: { pill: 'bg-rose-600 text-white', anim: 'iris-heartbeat', p1: '💖', p2: '❤️' },
  iris_review: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-bounce', p1: '⭐', p2: '✨' },
  iris_shipped: { pill: 'bg-orange-600 text-white', anim: 'iris-drive', p1: '💨', p2: '📦' },
  iris_paid: { pill: 'bg-emerald-600 text-white', anim: 'iris-bounce', p1: '✅', p2: '✨' },
  iris_promo: { pill: 'bg-red-600 text-white', anim: 'iris-ring', p1: '🔥', p2: '✨' },
  iris_coupon: { pill: 'bg-violet-600 text-white', anim: 'iris-float', p1: '🎟️', p2: '✨' },
  iris_goodnight: { pill: 'bg-indigo-900 text-amber-200', anim: 'iris-sleep', p1: '💤', p2: '🌙' },
  // +12 ทักทาย
  iris_goodmorning: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-float', p1: '☀️', p2: '✨' },
  iris_hi_there: { pill: 'bg-sky-500 text-white', anim: 'iris-wave', p1: '👋', p2: '💫' },
  iris_how_are_you: { pill: 'bg-pink-500 text-white', anim: 'iris-breathe', p1: '💐', p2: '🌸' },
  iris_miss_you: { pill: 'bg-rose-500 text-white', anim: 'iris-heartbeat', p1: '💖', p2: '🥺' },
  iris_fighting: { pill: 'bg-orange-500 text-white', anim: 'iris-bounce', p1: '💪', p2: '⭐' },
  iris_take_care: { pill: 'bg-emerald-600 text-white', anim: 'iris-breathe', p1: '🌸', p2: '💖' },
  iris_have_nice_day: { pill: 'bg-indigo-500 text-white', anim: 'iris-float', p1: '🌈', p2: '✨' },
  iris_happy_friday: { pill: 'bg-cyan-600 text-white', anim: 'iris-wave', p1: '🌺', p2: '🎉' },
  iris_sorry: { pill: 'bg-amber-600 text-white', anim: 'iris-bow', p1: '🙏', p2: '💧' },
  iris_no_problem: { pill: 'bg-blue-600 text-white', anim: 'iris-bounce', p1: '👍', p2: '✨' },
  iris_hbd: { pill: 'bg-fuchsia-600 text-white', anim: 'iris-bounce', p1: '🎂', p2: '🎉' },
  iris_bye: { pill: 'bg-teal-600 text-white', anim: 'iris-wave', p1: '👋', p2: '✨' },
  // +15 อื่นๆ
  iris_reschedule: { pill: 'bg-indigo-600 text-white', anim: 'iris-ring', p1: '🔄', p2: '🗓️' },
  iris_queue_open: { pill: 'bg-teal-600 text-white', anim: 'iris-bounce', p1: '✅', p2: '✨' },
  iris_massage: { pill: 'bg-fuchsia-500 text-white', anim: 'iris-breathe', p1: '🪷', p2: '🌿' },
  iris_drink_water: { pill: 'bg-sky-600 text-white', anim: 'iris-float', p1: '💧', p2: '✨' },
  iris_sunscreen: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-float', p1: '☀️', p2: '🧴' },
  iris_mask_time: { pill: 'bg-pink-500 text-white', anim: 'iris-breathe', p1: '✨', p2: '🌸' },
  iris_wow: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-bounce', p1: '🤩', p2: '🌟' },
  iris_secret: { pill: 'bg-violet-700 text-amber-200', anim: 'iris-float', p1: '💎', p2: '✨' },
  iris_free_ship: { pill: 'bg-orange-600 text-white', anim: 'iris-drive', p1: '💨', p2: '🚚' },
  iris_gift: { pill: 'bg-rose-600 text-white', anim: 'iris-bounce', p1: '🎁', p2: '🎀' },
  iris_received: { pill: 'bg-emerald-600 text-white', anim: 'iris-bounce', p1: '📦', p2: '💖' },
  iris_check_slip: { pill: 'bg-teal-700 text-white', anim: 'iris-bounce', p1: '✅', p2: '🧾' },
  iris_thinking: { pill: 'bg-indigo-600 text-white', anim: 'iris-breathe', p1: '💭', p2: '❓' },
  iris_laugh: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-bounce', p1: '😆', p2: '🎶' },
  iris_cheers: { pill: 'bg-orange-500 text-white', anim: 'iris-ring', p1: '🥂', p2: '🎊' },
  // +12 แนวผู้ชาย (หนุ่ม IRIS)
  iris_m_hello: { pill: 'bg-teal-700 text-white', anim: 'iris-wave', p1: '👋', p2: '✨' },
  iris_m_thankyou: { pill: 'bg-blue-700 text-white', anim: 'iris-bow', p1: '🙏', p2: '💙' },
  iris_m_ok: { pill: 'bg-sky-600 text-white', anim: 'iris-bounce', p1: '👍', p2: '✨' },
  iris_m_booked: { pill: 'bg-indigo-700 text-white', anim: 'iris-bounce', p1: '📅', p2: '✅' },
  iris_m_on_the_way: { pill: 'bg-slate-800 text-amber-300', anim: 'iris-drive', p1: '💨', p2: '🚗' },
  iris_m_arrived: { pill: 'bg-emerald-700 text-white', anim: 'iris-bounce', p1: '📍', p2: '✌️' },
  iris_m_paid: { pill: 'bg-emerald-600 text-white', anim: 'iris-bounce', p1: '✅', p2: '💸' },
  iris_m_ask: { pill: 'bg-cyan-700 text-white', anim: 'iris-breathe', p1: '💬', p2: '❓' },
  iris_m_cool: { pill: 'bg-[#090e2c] text-amber-300', anim: 'iris-float', p1: '😎', p2: '🌟' },
  iris_m_love: { pill: 'bg-amber-500 text-slate-950', anim: 'iris-bounce', p1: '⭐', p2: '👍' },
  iris_m_fighting: { pill: 'bg-orange-600 text-white', anim: 'iris-ring', p1: '💪', p2: '🔥' },
  iris_m_goodnight: { pill: 'bg-indigo-950 text-amber-200', anim: 'iris-sleep', p1: '💤', p2: '🌙' },
  // +12 ใช้ได้ทุกเพศ (Universal Pop-Art)
  iris_u_ok: { pill: 'bg-blue-600 text-amber-200', anim: 'iris-bounce', p1: '👌', p2: '✨' },
  iris_u_thanks: { pill: 'bg-rose-600 text-white', anim: 'iris-heartbeat', p1: '💖', p2: '✨' },
  iris_u_hi: { pill: 'bg-teal-600 text-amber-200', anim: 'iris-wave', p1: '👋', p2: '✨' },
  iris_u_yes: { pill: 'bg-emerald-600 text-white', anim: 'iris-bounce', p1: '✨', p2: '⭐' },
  iris_u_wait: { pill: 'bg-amber-600 text-white', anim: 'iris-breathe', p1: '⏳', p2: '✨' },
  iris_u_sorry: { pill: 'bg-violet-700 text-amber-200', anim: 'iris-bow', p1: '💧', p2: '🙏' },
  iris_u_love: { pill: 'bg-rose-600 text-amber-200', anim: 'iris-heartbeat', p1: '❤️', p2: '💖' },
  iris_u_on_way: { pill: 'bg-indigo-700 text-amber-200', anim: 'iris-drive', p1: '💨', p2: '✨' },
  iris_u_done: { pill: 'bg-emerald-700 text-amber-200', anim: 'iris-bounce', p1: '✅', p2: '✨' },
  iris_u_wow: { pill: 'bg-orange-600 text-white', anim: 'iris-ring', p1: '🌟', p2: '✨' },
  iris_u_5stars: { pill: 'bg-[#090e2c] text-amber-300', anim: 'iris-float', p1: '⭐', p2: '🏆' },
  iris_u_gn: { pill: 'bg-slate-900 text-amber-200', anim: 'iris-sleep', p1: '💤', p2: '🌙' },
};

const STICKER_KEYFRAMES = `
@keyframes irisPopIn {
  0% { transform: scale(0.55) translateY(10px); opacity: 0; }
  65% { transform: scale(1.07) translateY(-3px); opacity: 1; }
  100% { transform: scale(1) translateY(0); opacity: 1; }
}
@keyframes irisBow {
  0%, 100% { transform: rotate(0deg) translateY(0); }
  35% { transform: rotate(-4deg) translateY(4px) scale(0.98); }
  65% { transform: rotate(3deg) translateY(-3px) scale(1.03); }
}
@keyframes irisFloat {
  0%, 100% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-7px) scale(1.03); }
}
@keyframes irisBounce {
  0%, 100% { transform: translateY(0) scale(1, 1); }
  25% { transform: translateY(-9px) scale(0.97, 1.05); }
  50% { transform: translateY(0) scale(1.04, 0.95); }
  70% { transform: translateY(-4px) scale(0.99, 1.02); }
}
@keyframes irisWave {
  0%, 100% { transform: rotate(0deg) translateY(0); }
  25% { transform: rotate(-5deg) translateY(-3px); }
  75% { transform: rotate(5deg) translateY(-3px); }
}
@keyframes irisDrive {
  0%, 100% { transform: translateX(0) translateY(0) rotate(0deg); }
  25% { transform: translateX(4px) translateY(-3px) rotate(-2deg); }
  50% { transform: translateX(-2px) translateY(1px) rotate(1.5deg); }
  75% { transform: translateX(3px) translateY(-2px) rotate(-1.5deg); }
}
@keyframes irisRing {
  0%, 100% { transform: rotate(0deg) scale(1); }
  15% { transform: rotate(-7deg) scale(1.05); }
  30% { transform: rotate(7deg) scale(1.05); }
  45% { transform: rotate(-5deg) scale(1.03); }
  60% { transform: rotate(5deg) scale(1.03); }
  75% { transform: rotate(0deg) scale(1); }
}
@keyframes irisHeartbeat {
  0%, 100% { transform: scale(1); }
  18% { transform: scale(1.09); }
  36% { transform: scale(0.98); }
  54% { transform: scale(1.07); }
  72% { transform: scale(1); }
}
@keyframes irisBreathe {
  0%, 100% { transform: scale(1) translateY(0); }
  50% { transform: scale(1.04) translateY(-3px); }
}
@keyframes irisSleep {
  0%, 100% { transform: rotate(-2deg) translateY(0); }
  50% { transform: rotate(2.5deg) translateY(-4px); }
}
@keyframes irisParticleRise {
  0% { transform: translateY(8px) scale(0.6); opacity: 0; }
  30% { opacity: 1; }
  80% { opacity: 0.9; }
  100% { transform: translateY(-16px) scale(1.15); opacity: 0; }
}
.iris-sticker-pop { animation: irisPopIn 0.42s cubic-bezier(0.22, 1.3, 0.36, 1) both; }
.iris-bow { animation: irisBow 2.2s ease-in-out infinite; transform-origin: bottom center; }
.iris-float { animation: irisFloat 2.4s ease-in-out infinite; }
.iris-bounce { animation: irisBounce 1.9s ease-in-out infinite; transform-origin: bottom center; }
.iris-wave { animation: irisWave 2.1s ease-in-out infinite; transform-origin: bottom center; }
.iris-drive { animation: irisDrive 1.35s ease-in-out infinite; }
.iris-ring { animation: irisRing 1.7s ease-in-out infinite; transform-origin: center center; }
.iris-heartbeat { animation: irisHeartbeat 1.6s ease-in-out infinite; }
.iris-breathe { animation: irisBreathe 2.8s ease-in-out infinite; }
.iris-sleep { animation: irisSleep 3.2s ease-in-out infinite; transform-origin: bottom center; }
.iris-particle-1 { animation: irisParticleRise 2.2s ease-out infinite; }
.iris-particle-2 { animation: irisParticleRise 2.5s ease-out 1.1s infinite; }
`;

let stylesInjected = false;
function ensureStickerStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  if (document.getElementById('iris-sticker-anim-css')) {
    stylesInjected = true;
    return;
  }
  const style = document.createElement('style');
  style.id = 'iris-sticker-anim-css';
  style.textContent = STICKER_KEYFRAMES;
  document.head.appendChild(style);
  stylesInjected = true;
}

export default function IrisStickerArt({ sticker, size = 'md' }) {
  ensureStickerStyles();
  const [replayKey, setReplayKey] = useState(0);
  const id = sticker?.id || 'iris_hello';
  const isCompact = size === 'sm';
  const hasBuiltInText = id.startsWith('iris_u_');
  const cfg = STICKER_STYLES[id] || STICKER_STYLES.iris_hello;
  const imgSrc = sticker?.imageUrl || `/stickers/${id}.webp`;

  return (
    <div
      key={replayKey}
      onClick={!isCompact ? () => setReplayKey((k) => k + 1) : undefined}
      title={!isCompact ? 'แตะเพื่อเล่นแอนิเมชันอีกครั้ง' : undefined}
      className={`inline-flex flex-col items-center select-none relative ${
        isCompact ? 'w-full gap-1' : 'w-40 sm:w-44 iris-sticker-pop cursor-pointer'
      }`}
    >
      <div className="relative flex items-center justify-center">
        {!isCompact && (
          <>
            <span className="iris-particle-1 pointer-events-none absolute -top-1 left-2 text-lg z-10 drop-shadow-xs">
              {cfg.p1}
            </span>
            <span className="iris-particle-2 pointer-events-none absolute top-1 right-1 text-base z-10 drop-shadow-xs">
              {cfg.p2}
            </span>
          </>
        )}
        <img
          src={imgSrc}
          alt={sticker?.label || 'IRIS Sticker'}
          loading="lazy"
          draggable={false}
          className={
            isCompact
              ? `w-16 h-16 object-contain drop-shadow-[0_3px_5px_rgba(15,27,76,0.14)] hover:scale-110 transition-transform`
              : `w-36 h-36 sm:w-40 sm:h-40 object-contain drop-shadow-[0_8px_14px_rgba(15,27,76,0.22)] ${cfg.anim}`
          }
        />
      </div>
      {sticker?.label && !hasBuiltInText && (
        <span
          className={`${cfg.pill} ${
            isCompact
              ? 'text-[10.5px] px-2 py-0.5 leading-tight max-w-full truncate'
              : '-mt-2.5 text-[13.5px] sm:text-sm px-3.5 py-1 leading-snug relative z-10'
          } font-black rounded-full ring-2 ring-white shadow-md tracking-tight text-center`}
        >
          {sticker.label}
        </span>
      )}
    </div>
  );
}
