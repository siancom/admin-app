import React from 'react';

/**
 * Custom LINE-style Chibi Mascot "Nong IRIS" (20 unique poses & expressions)
 * Transparent background + crisp white die-cut sticker outline + outlined Thai caption
 */
const POSE_CONFIG = {
  iris_hello: { eyes: 'happy', mouth: 'smile', prop: 'wai', badge: '✨', accent: '#14b8a6' },
  iris_welcome: { eyes: 'sparkle', mouth: 'open', prop: 'iris', badge: '💖', accent: '#10b981' },
  iris_thankyou: { eyes: 'happy', mouth: 'smile', prop: 'bouquet', badge: '💐', accent: '#f43f5e' },
  iris_ok: { eyes: 'wink', mouth: 'open', prop: 'ok', badge: '👌', accent: '#3b82f6' },
  iris_wait: { eyes: 'sparkle', mouth: 'small', prop: 'hourglass', badge: '⏳', accent: '#f59e0b' },
  iris_booked: { eyes: 'happy', mouth: 'open', prop: 'calendar', badge: '✅', accent: '#4f46e5' },
  iris_see_you: { eyes: 'happy', mouth: 'open', prop: 'palm', badge: '🌴', accent: '#06b6d4' },
  iris_on_the_way: { eyes: 'sparkle', mouth: 'open', prop: 'scooter', badge: '💨', accent: '#8b5cf6' },
  iris_arrived: { eyes: 'happy', mouth: 'open', prop: 'pin', badge: '📍', accent: '#0d9488' },
  iris_remind: { eyes: 'wink', mouth: 'open', prop: 'alarm', badge: '⏰', accent: '#ec4899' },
  iris_glow: { eyes: 'happy', mouth: 'smile', prop: 'glow', badge: '🌟', accent: '#eab308' },
  iris_facial: { eyes: 'sleepy', mouth: 'smile', prop: 'mask', badge: '🌸', accent: '#ec4899' },
  iris_vip: { eyes: 'sparkle', mouth: 'open', prop: 'crown', badge: '💎', accent: '#d97706' },
  iris_love: { eyes: 'heart', mouth: 'open', prop: 'hearts', badge: '❤️', accent: '#e11d48' },
  iris_review: { eyes: 'sparkle', mouth: 'open', prop: 'stars5', badge: '⭐', accent: '#f59e0b' },
  iris_shipped: { eyes: 'happy', mouth: 'open', prop: 'parcel', badge: '🚚', accent: '#ea580c' },
  iris_paid: { eyes: 'wink', mouth: 'smile', prop: 'phone', badge: '✅', accent: '#16a34a' },
  iris_promo: { eyes: 'sparkle', mouth: 'open', prop: 'gift', badge: '🔥', accent: '#ef4444' },
  iris_coupon: { eyes: 'happy', mouth: 'open', prop: 'coupon', badge: '✨', accent: '#7c3aed' },
  iris_goodnight: { eyes: 'sleepy', mouth: 'small', prop: 'moon', badge: '💤', accent: '#4338ca' },
};

export default function IrisStickerArt({ sticker, size = 'md' }) {
  const id = sticker?.id || 'iris_hello';
  const cfg = POSE_CONFIG[id] || POSE_CONFIG.iris_hello;
  const isCompact = size === 'sm';
  const uid = `st_${id}_${isCompact ? 's' : 'm'}`;

  return (
    <div
      className={`inline-flex flex-col items-center select-none ${
        isCompact ? 'w-full' : 'w-36 sm:w-40'
      }`}
    >
      <svg
        viewBox="0 0 180 175"
        className={`w-full h-auto overflow-visible ${
          isCompact ? 'max-h-[76px]' : 'max-h-[148px] drop-shadow-[0_6px_12px_rgba(15,27,76,0.22)]'
        }`}
        aria-label={sticker?.label || 'IRIS Sticker'}
      >
        <defs>
          {/* Crisp white LINE-sticker die-cut outline filter */}
          <filter id={uid} x="-18%" y="-18%" width="136%" height="136%">
            <feMorphology in="SourceAlpha" result="DILATED" operator="dilate" radius="4.5" />
            <feFlood floodColor="#FFFFFF" floodOpacity="1" result="WHITE" />
            <feComposite in="WHITE" in2="DILATED" operator="in" result="OUTLINE" />
            <feMerge>
              <feMergeNode in="OUTLINE" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g filter={`url(#${uid})`}>
          {/* Soft pastel halo behind character */}
          <circle cx="90" cy="86" r="56" fill={cfg.accent} opacity="0.16" />

          {/* Back hair (dark brown) */}
          <ellipse cx="90" cy="76" rx="44" ry="42" fill="#3b2314" />
          {/* Cute top bun */}
          <circle cx="90" cy="28" r="17" fill="#3b2314" />
          <path d="M77 33 Q90 26 103 33" fill="none" stroke="#f59e0b" strokeWidth="3.5" strokeLinecap="round" />

          {/* VIP Crown (on iris_vip) */}
          {cfg.prop === 'crown' && (
            <g transform="translate(69, 4)">
              <path
                d="M4 22 L0 6 L12 13 L21 2 L30 13 L42 6 L38 22 Z"
                fill="#fbbf24"
                stroke="#b45309"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle cx="21" cy="14" r="2.8" fill="#ef4444" />
            </g>
          )}

          {/* Spa headband (on iris_facial) */}
          {cfg.prop === 'mask' && (
            <path d="M50 62 Q90 36 130 62" fill="none" stroke="#ffffff" strokeWidth="11" strokeLinecap="round" />
          )}

          {/* Navy-gold luxury spa tunic body */}
          <path
            d="M57 122 C57 104 123 104 123 122 L129 152 C129 158 122 162 114 162 L66 162 C58 162 51 158 51 152 Z"
            fill="#0f1b4c"
          />
          {/* Gold V-collar trim */}
          <path
            d="M73 111 L90 132 L107 111"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Tiny gold clinic brooch */}
          <circle cx="90" cy="134" r="3.5" fill="#fde047" />

          {/* Neck */}
          <rect x="83" y="102" width="14" height="12" rx="6" fill="#ffdfc4" />

          {/* Ears */}
          <circle cx="49" cy="79" r="7.5" fill="#ffdfc4" />
          <circle cx="131" cy="79" r="7.5" fill="#ffdfc4" />

          {/* Chibi Face */}
          <ellipse cx="90" cy="77" rx="40" ry="36" fill="#ffe5d0" />

          {/* White facial sheet mask overlay (on iris_facial) */}
          {cfg.prop === 'mask' && (
            <ellipse cx="90" cy="79" rx="34" ry="30" fill="#ffffff" opacity="0.92" stroke="#e2e8f0" strokeWidth="1.5" />
          )}

          {/* Cute bangs */}
          <path
            d="M50 74 C52 44 128 44 130 74 C122 57 108 55 98 63 C92 52 78 52 72 64 C63 55 55 59 50 74 Z"
            fill="#3b2314"
          />

          {/* Signature Purple-Blue Iris Flower Hair Clip */}
          <g transform="translate(115, 48)">
            <circle cx="-4" cy="-3" r="6" fill="#7c3aed" />
            <circle cx="4" cy="-3" r="6" fill="#8b5cf6" />
            <circle cx="0" cy="4" r="6" fill="#6366f1" />
            <circle cx="0" cy="0" r="3.2" fill="#fde047" />
          </g>

          {/* Sleep mask resting on forehead (on iris_goodnight) */}
          {cfg.prop === 'moon' && (
            <path
              d="M64 53 Q90 44 116 53 Q114 63 102 62 Q90 58 78 62 Q66 63 64 53 Z"
              fill="#1e1b4b"
              stroke="#fbbf24"
              strokeWidth="1.8"
            />
          )}

          {/* Rosy cheeks */}
          <ellipse cx="64" cy="86" rx="7.5" ry="4.5" fill="#fb7185" opacity="0.45" />
          <ellipse cx="116" cy="86" rx="7.5" ry="4.5" fill="#fb7185" opacity="0.45" />

          {/* Eyes */}
          {cfg.eyes === 'happy' && (
            <>
              <path d="M67 78 Q74 70 81 78" fill="none" stroke="#2d1a10" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M99 78 Q106 70 113 78" fill="none" stroke="#2d1a10" strokeWidth="3.2" strokeLinecap="round" />
            </>
          )}
          {cfg.eyes === 'sleepy' && (
            <>
              <path d="M67 77 Q74 82 81 77" fill="none" stroke="#2d1a10" strokeWidth="2.8" strokeLinecap="round" />
              <path d="M99 77 Q106 82 113 77" fill="none" stroke="#2d1a10" strokeWidth="2.8" strokeLinecap="round" />
            </>
          )}
          {cfg.eyes === 'wink' && (
            <>
              <circle cx="74" cy="76" r="5.5" fill="#2d1a10" />
              <circle cx="72" cy="74" r="2" fill="#ffffff" />
              <path d="M99 77 Q106 70 113 77" fill="none" stroke="#2d1a10" strokeWidth="3.2" strokeLinecap="round" />
            </>
          )}
          {cfg.eyes === 'sparkle' && (
            <>
              <circle cx="74" cy="76" r="5.8" fill="#2d1a10" />
              <circle cx="72" cy="73.5" r="2.2" fill="#ffffff" />
              <circle cx="76" cy="78" r="1.1" fill="#ffffff" />
              <circle cx="106" cy="76" r="5.8" fill="#2d1a10" />
              <circle cx="104" cy="73.5" r="2.2" fill="#ffffff" />
              <circle cx="108" cy="78" r="1.1" fill="#ffffff" />
            </>
          )}
          {cfg.eyes === 'heart' && (
            <>
              <text x="65" y="83" fontSize="17">❤️</text>
              <text x="97" y="83" fontSize="17">❤️</text>
            </>
          )}

          {/* Mouth */}
          {cfg.mouth === 'smile' && (
            <path d="M83 92 Q90 99 97 92" fill="none" stroke="#be123c" strokeWidth="2.6" strokeLinecap="round" />
          )}
          {cfg.mouth === 'open' && (
            <path d="M82 91 Q90 103 98 91 Z" fill="#f43f5e" stroke="#9f1239" strokeWidth="1.6" />
          )}
          {cfg.mouth === 'small' && (
            <circle cx="90" cy="94" r="3" fill="#f43f5e" />
          )}

          {/* Hands & Unique Props */}
          {cfg.prop === 'wai' ? (
            <g>
              <path d="M79 138 Q90 118 101 138 Q90 144 79 138 Z" fill="#ffe5d0" stroke="#e2a885" strokeWidth="1.5" />
              <line x1="90" y1="121" x2="90" y2="140" stroke="#e2a885" strokeWidth="1.4" />
            </g>
          ) : cfg.prop === 'glow' ? (
            <>
              <circle cx="57" cy="95" r="8" fill="#ffe5d0" stroke="#e2a885" strokeWidth="1.3" />
              <circle cx="123" cy="95" r="8" fill="#ffe5d0" stroke="#e2a885" strokeWidth="1.3" />
            </>
          ) : (
            <>
              <circle cx="56" cy="133" r="8.5" fill="#ffe5d0" stroke="#e2a885" strokeWidth="1.3" />
              <circle cx="124" cy="133" r="8.5" fill="#ffe5d0" stroke="#e2a885" strokeWidth="1.3" />
            </>
          )}

          {/* Featured Prop Icons */}
          {cfg.prop === 'iris' && <text x="122" y="128" fontSize="28">🌿</text>}
          {cfg.prop === 'bouquet' && <text x="72" y="152" fontSize="30">💐</text>}
          {cfg.prop === 'ok' && <text x="120" y="126" fontSize="28">👌</text>}
          {cfg.prop === 'hourglass' && <text x="124" y="114" fontSize="27">⏳</text>}
          {cfg.prop === 'calendar' && <text x="118" y="138" fontSize="29">📅</text>}
          {cfg.prop === 'palm' && <text x="122" y="124" fontSize="30">🌴</text>}
          {cfg.prop === 'scooter' && <text x="116" y="148" fontSize="31">🛵</text>}
          {cfg.prop === 'pin' && <text x="122" y="118" fontSize="30">📍</text>}
          {cfg.prop === 'alarm' && <text x="120" y="118" fontSize="28">⏰</text>}
          {cfg.prop === 'crown' && <text x="122" y="136" fontSize="26">💎</text>}
          {cfg.prop === 'hearts' && (
            <>
              <text x="18" y="64" fontSize="20">💖</text>
              <text x="136" y="64" fontSize="20">💕</text>
            </>
          )}
          {cfg.prop === 'stars5' && <text x="36" y="28" fontSize="19">⭐⭐⭐⭐⭐</text>}
          {cfg.prop === 'parcel' && <text x="72" y="154" fontSize="32">📦</text>}
          {cfg.prop === 'phone' && <text x="120" y="134" fontSize="28">📱</text>}
          {cfg.prop === 'gift' && <text x="72" y="154" fontSize="32">🎁</text>}
          {cfg.prop === 'coupon' && <text x="116" y="136" fontSize="30">🎟️</text>}
          {cfg.prop === 'moon' && <text x="126" y="62" fontSize="26">🌙</text>}

          {/* Floating Sparkle / Accent */}
          <text x="18" y="48" fontSize="20">{cfg.badge}</text>
          {cfg.prop === 'glow' && <text x="136" y="48" fontSize="20">✨</text>}
        </g>

        {/* LINE-style bold outlined Thai caption pill */}
        <g transform="translate(90, 160)">
          <rect
            x="-76"
            y="-14"
            width="152"
            height="24"
            rx="12"
            fill={cfg.accent}
            stroke="#ffffff"
            strokeWidth="3"
          />
          <text
            x="0"
            y="2.5"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="12.5"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {sticker?.label || 'สวัสดีค่ะ!'}
          </text>
        </g>
      </svg>
    </div>
  );
}
