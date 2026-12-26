import React from 'react';

const LABEL_STYLES = {
  iris_hello: 'bg-teal-600 text-white',
  iris_welcome: 'bg-emerald-600 text-white',
  iris_thankyou: 'bg-rose-500 text-white',
  iris_ok: 'bg-blue-600 text-white',
  iris_wait: 'bg-amber-500 text-slate-950',
  iris_booked: 'bg-indigo-600 text-white',
  iris_see_you: 'bg-cyan-600 text-white',
  iris_on_the_way: 'bg-purple-600 text-white',
  iris_arrived: 'bg-teal-700 text-white',
  iris_remind: 'bg-pink-600 text-white',
  iris_glow: 'bg-amber-500 text-slate-950',
  iris_facial: 'bg-pink-500 text-white',
  iris_vip: 'bg-[#090e2c] text-amber-300',
  iris_love: 'bg-rose-600 text-white',
  iris_review: 'bg-amber-500 text-slate-950',
  iris_shipped: 'bg-orange-600 text-white',
  iris_paid: 'bg-emerald-600 text-white',
  iris_promo: 'bg-red-600 text-white',
  iris_coupon: 'bg-violet-600 text-white',
  iris_goodnight: 'bg-indigo-900 text-amber-200',
};

export default function IrisStickerArt({ sticker, size = 'md' }) {
  const id = sticker?.id || 'iris_hello';
  const isCompact = size === 'sm';
  const pillStyle = LABEL_STYLES[id] || 'bg-[#0f1b4c] text-white';
  const imgSrc = sticker?.imageUrl || `/stickers/${id}.webp`;

  return (
    <div
      className={`inline-flex flex-col items-center select-none ${
        isCompact ? 'w-full gap-1' : 'w-40 sm:w-44'
      }`}
    >
      <img
        src={imgSrc}
        alt={sticker?.label || 'IRIS Sticker'}
        loading="lazy"
        draggable={false}
        className={
          isCompact
            ? 'w-16 h-16 object-contain drop-shadow-[0_3px_5px_rgba(15,27,76,0.14)]'
            : 'w-36 h-36 sm:w-40 sm:h-40 object-contain drop-shadow-[0_8px_14px_rgba(15,27,76,0.22)]'
        }
      />
      {sticker?.label && (
        <span
          className={`${pillStyle} ${
            isCompact
              ? 'text-[10.5px] px-2 py-0.5 leading-tight max-w-full truncate'
              : '-mt-2.5 text-[13.5px] sm:text-sm px-3.5 py-1 leading-snug'
          } font-black rounded-full ring-2 ring-white shadow-md tracking-tight text-center`}
        >
          {sticker.label}
        </span>
      )}
    </div>
  );
}
