import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  Download,
  Upload,
  Wand2,
  Copy,
  Check,
  Loader2,
  Image as ImageIcon,
  Palette,
  RotateCw,
  Trash2,
  Heart,
  Tag,
} from 'lucide-react';
import { getFuzzyKey } from '../utils/fuzzy';

const AI_POSTER_URL =
  'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiReviewCardHelper';

const BRAND_STORAGE_KEY = 'iris_poster_studio_brand_v1';

const THEMES = {
  iris_emerald: {
    id: 'iris_emerald',
    name: 'ไอริส เขียว-ทอง (ซิกเนเจอร์)',
    primaryDark: '#164A2C',
    primaryMid: '#246B3F',
    goldStart: '#F5D67B',
    goldMid: '#E3B64C',
    goldEnd: '#B9821E',
    titleText: '#7D510D',
    cardBg: 'rgba(255, 253, 246, 0.94)',
    cardBorder: '#E5C469',
    textMain: '#1E2D24',
    accentLeaf: '#4D9A3D',
    backdropTop: '#FFFBF0',
    backdropBottom: '#E9F3EC',
  },
  rose_pearl: {
    id: 'rose_pearl',
    name: 'โรสโกลด์ มุกหรู',
    primaryDark: '#6B2444',
    primaryMid: '#9B3A63',
    goldStart: '#FCE1D5',
    goldMid: '#E8A89B',
    goldEnd: '#B86A5B',
    titleText: '#7E2E4D',
    cardBg: 'rgba(255, 250, 250, 0.95)',
    cardBorder: '#E9B5AA',
    textMain: '#331C26',
    accentLeaf: '#C87488',
    backdropTop: '#FFF7F6',
    backdropBottom: '#F7E5EA',
  },
  dark_luxury: {
    id: 'dark_luxury',
    name: 'เอเมอรัลด์ พรีเมียม',
    primaryDark: '#0D2F26',
    primaryMid: '#154A3C',
    goldStart: '#FCE399',
    goldMid: '#DFB04A',
    goldEnd: '#A67218',
    titleText: '#F8D87C',
    cardBg: 'rgba(13, 47, 38, 0.90)',
    cardBorder: '#E1B451',
    textMain: '#FFFDF7',
    accentLeaf: '#34A876',
    backdropTop: '#0A251E',
    backdropBottom: '#164538',
  },
};

const SIZES = {
  landscape: { id: 'landscape', label: '4:3 โพสต์เพจ (แบบตัวอย่าง)', w: 1200, h: 900 },
  square: { id: 'square', label: '1:1 สี่เหลี่ยม (FB / IG / LINE)', w: 1080, h: 1080 },
  story: { id: 'story', label: '9:16 สตอรี่ / TikTok', w: 1080, h: 1920 },
};

const PRESET_TEMPLATES = [
  {
    id: 'acne',
    label: 'ขอบคุณลูกค้า • กดสิว',
    posterType: 'thankyou',
    headline: 'ขอบคุณลูกค้า',
    subHeadline: 'ที่เข้ามาใช้บริการ',
    programBadge: 'โปรแกรมกดสิว',
    checklistTitle: 'โปรแกรมกดสิว',
    bullets: [
      'เคลียร์สิวอุดตัน ลดการเกิดสิวใหม่',
      'ทำความสะอาดรูขุมขนได้อย่างล้ำลึก',
      'ลดความมัน ผิวดูเรียบเนียนขึ้น',
      'ดูแลผิวอย่างอ่อนโยนโดยผู้เชี่ยวชาญ',
    ],
    priceText: '',
  },
  {
    id: 'melasma',
    label: 'ขอบคุณลูกค้า • ดูแลฝ้า-กระ',
    posterType: 'thankyou',
    headline: 'ขอบคุณลูกค้า',
    subHeadline: 'ที่เข้ามาใช้บริการ',
    programBadge: 'โปรแกรมดูแลฝ้า กระ',
    checklistTitle: 'โปรแกรมดูแลฝ้า กระ',
    bullets: [
      'ฟื้นบำรุงผิวหมองคล้ำ จุดด่างดำแลดูจางลง',
      'เติมความชุ่มชื้น เสริมเกราะป้องกันผิว',
      'อ่อนโยน ไม่แสบ ไม่ลอก ไม่ทำร้ายผิว',
      'วางแผนดูแลเฉพาะบุคคลโดยผู้เชี่ยวชาญ',
    ],
    priceText: '',
  },
  {
    id: 'promo_facial',
    label: 'โปสเตอร์โปรโมชั่นคอร์ส',
    posterType: 'promo',
    headline: 'โปรโมชั่นพิเศษ',
    subHeadline: 'ดูแลผิวหน้าใสสไตล์สมุนไพรไอริส',
    programBadge: 'คอร์สหน้าใส 1 แถม 1',
    checklistTitle: 'สิทธิพิเศษที่ได้รับ',
    bullets: [
      'ทำความสะอาดผิวล้ำลึก พร้อมผลักวิตามิน',
      'มาส์กสมุนไพรไอริสสูตรเฉพาะของคลินิก',
      'ผิวนุ่มชุ่มชื้น แลดูกระจ่างใสอย่างเป็นธรรมชาติ',
      'จองคิวล่วงหน้าผ่านแอป LINE ได้ทันที',
    ],
    priceText: 'เริ่มต้น ฿1,990',
  },
];

function drawRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapThaiLines(ctx, text, maxWidth, maxLines = 2) {
  const str = String(text || '').trim();
  if (!str) return [];
  if (ctx.measureText(str).width <= maxWidth) return [str];

  const hasSpaces = str.includes(' ');
  const tokens = hasSpaces ? str.split(/\s+/) : Array.from(str);
  const lines = [];
  let current = '';

  for (const tok of tokens) {
    const candidate = current ? (hasSpaces ? `${current} ${tok}` : `${current}${tok}`) : tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = tok;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    // Trim with ellipsis if still too long
    let tail = current;
    if (hasSpaces) {
      const usedCount = lines.join(' ').length;
      const remainder = str.slice(usedCount).trim();
      if (remainder.length > current.length) tail = remainder;
    }
    while (tail.length > 3 && ctx.measureText(tail).width > maxWidth) {
      tail = `${tail.slice(0, -2)}…`;
    }
    lines.push(tail);
  }
  return lines;
}

function drawCoverImage(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

// วาดดอกลีลาวดี + ใบไม้ประดับมุมล่างซ้าย (สไตล์ไอริส)
function drawPlumeriaAccent(ctx, cx, cy, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // ใบไม้เขียวด้านหลัง
  const leaves = [
    { angle: -2.4, rx: 42, ry: 15, color: '#2D6E3E' },
    { angle: -1.7, rx: 46, ry: 16, color: '#4B8F3B' },
    { angle: -0.9, rx: 38, ry: 14, color: '#61A844' },
  ];
  leaves.forEach((lf) => {
    ctx.save();
    ctx.rotate(lf.angle);
    ctx.beginPath();
    ctx.ellipse(32, 0, lf.rx, lf.ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = lf.color;
    ctx.fill();
    ctx.restore();
  });

  // กลีบดอกลีลาวดี 5 กลีบ
  for (let i = 0; i < 5; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 5 - 0.3);
    const grad = ctx.createRadialGradient(8, 0, 2, 24, 0, 34);
    grad.addColorStop(0, '#F7C948');
    grad.addColorStop(0.35, '#FFF5CC');
    grad.addColorStop(1, '#FFFFFF');
    ctx.beginPath();
    ctx.ellipse(24, 0, 26, 15, 0.15, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();
  }

  // เกสรกลางสีทอง
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#E8A825';
  ctx.fill();
  ctx.restore();
}

// วาดโลโก้ดอกกุหลาบทอง Iris (กรณีไม่ได้อัปโหลดไฟล์โลโก้เอง)
function drawIrisRoseEmblem(ctx, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, '#D9A73D');
  grad.addColorStop(0.5, '#F5D67B');
  grad.addColorStop(1, '#9E6D17');

  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, r * 0.08);
  for (let i = 0; i < 6; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.38, r * 0.42, r * 0.52, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export default function MarketingPosterStudio({
  masterCourses = [],
  products = [],
  branches = [],
  globalBranch = '',
  showToast,
}) {
  const canvasRef = useRef(null);

  const savedBrand = (() => {
    try {
      return JSON.parse(localStorage.getItem(BRAND_STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  })();

  const defaultBranchLabel =
    savedBrand.branchName ||
    (globalBranch ? `สาขา${String(globalBranch).replace(/^สาขา/, '')}` : 'สาขาเฉวง • เกาะสมุย');

  const [posterType, setPosterType] = useState('thankyou'); // 'thankyou' | 'promo'
  const [themeId, setThemeId] = useState('iris_emerald');
  const [sizeId, setSizeId] = useState('landscape');

  const [brandTitle, setBrandTitle] = useState(savedBrand.brandTitle || 'ไอริส');
  const [branchName, setBranchName] = useState(defaultBranchLabel);
  const [pageName, setPageName] = useState(savedBrand.pageName || `ไอริส ${defaultBranchLabel}`);
  const [phoneText, setPhoneText] = useState(savedBrand.phoneText || '081-535586');
  const [logoDataUrl, setLogoDataUrl] = useState(savedBrand.logoDataUrl || '');

  const [headline, setHeadline] = useState('ขอบคุณลูกค้า');
  const [subHeadline, setSubHeadline] = useState('ที่เข้ามาใช้บริการ');
  const [programBadge, setProgramBadge] = useState('โปรแกรมกดสิว');
  const [checklistTitle, setChecklistTitle] = useState('โปรแกรมกดสิว');
  const [bullets, setBullets] = useState([
    'เคลียร์สิวอุดตัน ลดการเกิดสิวใหม่',
    'ทำความสะอาดรูขุมขนได้อย่างล้ำลึก',
    'ลดความมัน ผิวดูเรียบเนียนขึ้น',
    'ดูแลผิวอย่างอ่อนโยนโดยผู้เชี่ยวชาญ',
  ]);
  const [priceText, setPriceText] = useState('');
  const [caption, setCaption] = useState('');
  const [copiedCaption, setCopiedCaption] = useState(false);

  const [photoSrc, setPhotoSrc] = useState('');
  const [bgPrompt, setBgPrompt] = useState('');
  const [isAiWriting, setIsAiWriting] = useState(false);
  const [isAiDrawingBg, setIsAiDrawingBg] = useState(false);

  const loadedPhotoRef = useRef(null);
  const loadedLogoRef = useRef(null);
  const [imgTick, setImgTick] = useState(0);

  // บันทึกข้อมูลแบรนด์/สาขาลง localStorage เพื่อไม่ต้องพิมพ์ใหม่ทุกครั้ง
  useEffect(() => {
    try {
      localStorage.setItem(
        BRAND_STORAGE_KEY,
        JSON.stringify({
          brandTitle,
          branchName,
          pageName,
          phoneText,
          logoDataUrl: logoDataUrl.length < 250000 ? logoDataUrl : '',
        })
      );
    } catch {
      // ignore quota error
    }
  }, [brandTitle, branchName, pageName, phoneText, logoDataUrl]);

  // โหลดรูปหลักเข้า Image object
  useEffect(() => {
    if (!photoSrc) {
      loadedPhotoRef.current = null;
      setImgTick((t) => t + 1);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedPhotoRef.current = img;
      setImgTick((t) => t + 1);
    };
    img.src = photoSrc;
  }, [photoSrc]);

  // โหลดโลโก้เข้า Image object
  useEffect(() => {
    if (!logoDataUrl) {
      loadedLogoRef.current = null;
      setImgTick((t) => t + 1);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedLogoRef.current = img;
      setImgTick((t) => t + 1);
    };
    img.src = logoDataUrl;
  }, [logoDataUrl]);

  // เรนเดอร์ Canvas ความละเอียดสูง
  const renderPoster = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = SIZES[sizeId] || SIZES.landscape;
    const theme = THEMES[themeId] || THEMES.iris_emerald;
    const W = size.w;
    const H = size.h;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const isStory = sizeId === 'story';
    const isSquare = sizeId === 'square';

    // 1. พื้นหลัง (ภาพถ่ายจริง หรือ ฉากสตูดิโอไล่สี)
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, theme.backdropTop);
    bgGrad.addColorStop(1, theme.backdropBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const photo = loadedPhotoRef.current;
    if (photo) {
      drawCoverImage(ctx, photo, 0, 0, W, H);
      // ไล่แสงนุ่มด้านบนขวาและด้านขวา เพื่อให้ข้อความและกล่องเช็กลิสต์อ่านคมชัด
      const softGlow = ctx.createRadialGradient(
        isStory ? W * 0.5 : W * 0.78,
        isStory ? H * 0.25 : H * 0.35,
        W * 0.08,
        isStory ? W * 0.5 : W * 0.78,
        isStory ? H * 0.35 : H * 0.45,
        W * 0.65
      );
      softGlow.addColorStop(
        0,
        themeId === 'dark_luxury' ? 'rgba(10,37,30,0.68)' : 'rgba(255,252,244,0.72)'
      );
      softGlow.addColorStop(
        0.65,
        themeId === 'dark_luxury' ? 'rgba(10,37,30,0.28)' : 'rgba(255,252,244,0.28)'
      );
      softGlow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = softGlow;
      ctx.fillRect(0, 0, W, H);
    } else {
      // ลวดลายวงกลมแสงสตูดิโอเมื่อยังไม่ได้อัปโหลดรูป
      ctx.save();
      ctx.fillStyle = 'rgba(227, 182, 76, 0.14)';
      ctx.beginPath();
      ctx.arc(W * 0.18, H * 0.72, W * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(36, 107, 63, 0.10)';
      ctx.beginPath();
      ctx.arc(W * 0.82, H * 0.2, W * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. โลโก้ + ชื่อสาขา มุมบนซ้าย
    ctx.save();
    const logoPadX = Math.round(W * 0.04);
    const logoPadY = Math.round(H * 0.04);
    const badgeH = isStory ? 112 : 92;
    const badgeW = isStory ? 390 : 330;
    drawRoundRect(ctx, logoPadX - 12, logoPadY - 10, badgeW, badgeH, 24);
    ctx.fillStyle =
      themeId === 'dark_luxury' ? 'rgba(10,37,30,0.76)' : 'rgba(255, 253, 248, 0.82)';
    ctx.fill();

    const logoImg = loadedLogoRef.current;
    if (logoImg) {
      ctx.drawImage(logoImg, logoPadX, logoPadY, 70, 70);
    } else {
      drawIrisRoseEmblem(ctx, logoPadX + 35, logoPadY + 35, 32);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = themeId === 'dark_luxury' ? '#F8D87C' : theme.primaryDark;
    ctx.font = `800 ${isStory ? 36 : 32}px "Prompt", sans-serif`;
    ctx.fillText(brandTitle || 'ไอริส', logoPadX + 82, logoPadY + 2);

    ctx.fillStyle = themeId === 'dark_luxury' ? '#E6F4EC' : '#2C3A31';
    ctx.font = `600 ${isStory ? 20 : 18}px "Prompt", sans-serif`;
    const branchLines = wrapThaiLines(ctx, branchName, badgeW - 105, 2);
    branchLines.forEach((ln, idx) => {
      ctx.fillText(ln, logoPadX + 82, logoPadY + (isStory ? 44 : 38) + idx * 22);
    });
    ctx.restore();

    // 3. หัวข้อใหญ่ (ขอบคุณลูกค้า / โปรโมชั่นพิเศษ) + ป้ายทอง
    const rightCenterX = isStory ? W * 0.5 : isSquare ? W * 0.67 : W * 0.74;
    const titleStartY = isStory ? H * 0.14 : H * 0.075;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const titleFontSize = isStory ? 92 : isSquare ? 72 : 76;
    ctx.font = `400 ${titleFontSize}px "Sriracha", "Prompt", sans-serif`;

    // ขอบขาวนุ่มด้านหลังตัวอักษร
    ctx.lineWidth = 10;
    ctx.strokeStyle =
      themeId === 'dark_luxury' ? 'rgba(10,37,30,0.85)' : 'rgba(255, 252, 245, 0.92)';
    ctx.strokeText(headline || 'ขอบคุณลูกค้า', rightCenterX, titleStartY);

    const titleGrad = ctx.createLinearGradient(
      rightCenterX - 180,
      titleStartY,
      rightCenterX + 180,
      titleStartY + titleFontSize
    );
    titleGrad.addColorStop(0, theme.titleText);
    titleGrad.addColorStop(0.5, theme.goldEnd);
    titleGrad.addColorStop(1, theme.titleText);
    ctx.fillStyle = titleGrad;
    ctx.fillText(headline || 'ขอบคุณลูกค้า', rightCenterX, titleStartY);

    // ป้ายทองคำโค้งมน (ที่เข้ามาใช้บริการ + ชื่อโปรแกรม)
    const pillW = isStory ? W * 0.84 : isSquare ? 530 : 520;
    const pillH = isStory ? 136 : 112;
    const pillX = rightCenterX - pillW / 2;
    const pillY = titleStartY + titleFontSize + (isStory ? 26 : 18);

    ctx.save();
    ctx.shadowColor = 'rgba(130, 88, 12, 0.28)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    drawRoundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY + pillH);
    pillGrad.addColorStop(0, theme.goldStart);
    pillGrad.addColorStop(0.5, theme.goldMid);
    pillGrad.addColorStop(1, theme.goldStart);
    ctx.fillStyle = pillGrad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFF9E6';
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#2B210B';
    ctx.font = `700 ${isStory ? 28 : 22}px "Prompt", sans-serif`;
    ctx.fillText(subHeadline || 'ที่เข้ามาใช้บริการ', rightCenterX, pillY + (isStory ? 18 : 14));

    ctx.fillStyle = '#143822';
    ctx.font = `800 ${isStory ? 44 : 36}px "Prompt", sans-serif`;
    const progText = wrapThaiLines(ctx, programBadge || 'โปรแกรมดูแลผิวหน้า', pillW - 56, 1)[0] || '';
    ctx.fillText(progText, rightCenterX, pillY + (isStory ? 58 : 48));
    ctx.restore();

    // 4. ป้ายราคา / โปรโมชั่น (ถ้ามี)
    if (priceText.trim()) {
      ctx.save();
      const px = isStory ? W * 0.5 : W * 0.25;
      const py = isStory ? pillY + pillH + 74 : H * 0.72;
      const pw = isStory ? 420 : 320;
      const ph = 78;
      drawRoundRect(ctx, px - pw / 2, py - ph / 2, pw, ph, ph / 2);
      ctx.fillStyle = theme.primaryDark;
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = theme.goldStart;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFE58F';
      ctx.font = `800 ${isStory ? 36 : 32}px "Prompt", sans-serif`;
      ctx.fillText(priceText.trim(), px, py + 2);
      ctx.restore();
    }

    // 5. กล่องเช็กลิสต์ 4 จุดเด่น (ด้านขวา หรือ ล่างกลางสำหรับ Story)
    const activeBullets = bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 4);
    if (activeBullets.length > 0) {
      const cardW = isStory ? W * 0.84 : isSquare ? 430 : 350;
      const itemRowH = isStory ? 92 : 68;
      const cardH = (isStory ? 105 : 82) + activeBullets.length * itemRowH;
      const cardX = isStory ? (W - cardW) / 2 : W - cardW - Math.round(W * 0.032);
      const cardY = isStory
        ? H - cardH - 220
        : Math.max(pillY + pillH + 26, H - cardH - 132);

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
      drawRoundRect(ctx, cardX, cardY, cardW, cardH, 28);
      ctx.fillStyle = theme.cardBg;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = theme.cardBorder;
      ctx.stroke();
      ctx.restore();

      // หัวกล่องสีเขียวเข้มโค้งมน
      const headW = cardW - 36;
      const headH = isStory ? 60 : 48;
      const headX = cardX + 18;
      const headY = cardY + 16;
      drawRoundRect(ctx, headX, headY, headW, headH, headH / 2);
      ctx.fillStyle = theme.primaryDark;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFDF5';
      ctx.font = `700 ${isStory ? 28 : 22}px "Prompt", sans-serif`;
      const cTitle = wrapThaiLines(ctx, checklistTitle || programBadge, headW - 24, 1)[0] || '';
      ctx.fillText(cTitle, headX + headW / 2, headY + headH / 2 + 1);

      // รายการเช็กลิสต์พร้อมวงกลมติ๊กถูกสีทอง
      activeBullets.forEach((bText, idx) => {
        const rowY = headY + headH + 20 + idx * itemRowH;
        const circleR = isStory ? 20 : 15;
        const circleX = cardX + 36;
        const circleY = rowY + 20;

        // วงกลมทอง
        ctx.save();
        ctx.beginPath();
        ctx.arc(circleX, circleY, circleR, 0, Math.PI * 2);
        ctx.fillStyle = '#FFF9E6';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = theme.goldEnd;
        ctx.stroke();

        // เครื่องหมายถูก
        ctx.beginPath();
        ctx.moveTo(circleX - circleR * 0.42, circleY);
        ctx.lineTo(circleX - circleR * 0.1, circleY + circleR * 0.35);
        ctx.lineTo(circleX + circleR * 0.45, circleY - circleR * 0.35);
        ctx.strokeStyle = theme.goldEnd;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();

        // ข้อความ (สูงสุด 2 บรรทัด)
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = theme.textMain;
        ctx.font = `600 ${isStory ? 25 : 19}px "Prompt", sans-serif`;
        const bLines = wrapThaiLines(ctx, bText, cardW - 84, 2);
        const startTextY = bLines.length === 1 ? rowY + 8 : rowY + 2;
        bLines.forEach((ln, lIdx) => {
          ctx.fillText(ln, cardX + 64, startTextY + lIdx * (isStory ? 31 : 24));
        });
      });
    }

    // 6. แถบโค้งสีเขียว-ทองด้านล่าง (Signature Iris Footer Bar)
    const barH = isStory ? 150 : 108;
    ctx.save();
    // เส้นขอบทองโค้งด้านบนแถบ
    ctx.beginPath();
    ctx.moveTo(0, H - barH + 14);
    ctx.quadraticCurveTo(W * 0.25, H - barH - 22, W * 0.5, H - barH + 6);
    ctx.quadraticCurveTo(W * 0.78, H - barH + 34, W, H - barH - 18);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    const goldBarGrad = ctx.createLinearGradient(0, H - barH, W, H);
    goldBarGrad.addColorStop(0, theme.goldEnd);
    goldBarGrad.addColorStop(0.5, theme.goldStart);
    goldBarGrad.addColorStop(1, theme.goldEnd);
    ctx.fillStyle = goldBarGrad;
    ctx.fill();

    // เนื้อแถบสีเขียวเข้ม
    ctx.beginPath();
    ctx.moveTo(0, H - barH + 22);
    ctx.quadraticCurveTo(W * 0.25, H - barH - 12, W * 0.5, H - barH + 14);
    ctx.quadraticCurveTo(W * 0.78, H - barH + 40, W, H - barH - 8);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    const greenBarGrad = ctx.createLinearGradient(0, H - barH, W, H);
    greenBarGrad.addColorStop(0, theme.primaryDark);
    greenBarGrad.addColorStop(0.5, theme.primaryMid);
    greenBarGrad.addColorStop(1, theme.primaryDark);
    ctx.fillStyle = greenBarGrad;
    ctx.fill();

    // กล่องแคปซูลชื่อเพจ + เบอร์โทร
    const contactPillW = Math.min(W * 0.78, isStory ? 860 : 860);
    const contactPillH = isStory ? 74 : 58;
    const contactPillX = (W - contactPillW) / 2 + (isStory ? 0 : 28);
    const contactPillY = H - contactPillH - (isStory ? 34 : 20);
    drawRoundRect(ctx, contactPillX, contactPillY, contactPillW, contactPillH, contactPillH / 2);
    ctx.fillStyle = 'rgba(10, 42, 24, 0.62)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.goldStart;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isStory ? 28 : 24}px "Prompt", sans-serif`;
    const contactStr = `f  ${pageName || 'ไอริส คลินิก'}   |   ☎  ${phoneText || '-'}`;
    ctx.fillText(contactStr, contactPillX + contactPillW / 2, contactPillY + contactPillH / 2 + 1);

    // ดอกลีลาวดี + ใบไม้ประดับมุมล่างซ้าย
    drawPlumeriaAccent(ctx, isStory ? 86 : 82, H - (isStory ? 86 : 58), isStory ? 1.25 : 1.05);
    ctx.restore();
  }, [
    sizeId,
    themeId,
    brandTitle,
    branchName,
    pageName,
    phoneText,
    headline,
    subHeadline,
    programBadge,
    checklistTitle,
    bullets,
    priceText,
    imgTick,
  ]);

  useEffect(() => {
    renderPoster();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => renderPoster());
    }
  }, [renderPoster]);

  const handleUploadPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoSrc(String(reader.result || ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUploadLogo = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAiGenerateCopy = async () => {
    setIsAiWriting(true);
    try {
      const resp = await fetch(AI_POSTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'marketing_poster',
          posterType,
          courseName: programBadge || checklistTitle,
          priceText,
          branchLabel: branchName,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'AI สร้างข้อความไม่สำเร็จ');
      if (data.headline) setHeadline(data.headline);
      if (data.subHeadline) setSubHeadline(data.subHeadline);
      if (data.programBadge) setProgramBadge(data.programBadge);
      if (data.checklistTitle) setChecklistTitle(data.checklistTitle);
      if (Array.isArray(data.bullets) && data.bullets.length > 0) {
        const padded = [...data.bullets, '', '', '', ''].slice(0, 4);
        setBullets(padded);
      }
      if (data.caption) setCaption(data.caption);
      showToast?.('✨ AI คิดหัวข้อ + จุดเด่น 4 ข้อ + แคปชั่นโพสต์เพจเรียบร้อย!');
    } catch (err) {
      showToast?.(err.message || 'AI ประมวลผลไม่สำเร็จ', 'error');
    } finally {
      setIsAiWriting(false);
    }
  };

  const handleAiDrawBackground = async () => {
    setIsAiDrawingBg(true);
    try {
      const resp = await fetch(AI_POSTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'generate_poster_bg',
          bgPrompt: bgPrompt.trim(),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!data?.ok || !data?.imageDataUrl) {
        throw new Error(data?.error || 'ยังไม่ได้เปิดสิทธิ์วาดภาพบน API Key นี้');
      }
      setPhotoSrc(data.imageDataUrl);
      showToast?.('🎨 AI วาดฉากหลังโปสเตอร์ให้เรียบร้อยแล้ว!');
    } catch (err) {
      showToast?.(err.message || 'ไม่สามารถวาดพื้นหลังได้', 'error');
    } finally {
      setIsAiDrawingBg(false);
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPoster();
    const link = document.createElement('a');
    link.download = `iris-poster-${posterType}-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png', 1.0);
    link.click();
    showToast?.('📥 ดาวน์โหลดภาพโปสเตอร์ PNG ความละเอียดสูงเรียบร้อย!');
  };

  const handleCopyCaption = async () => {
    if (!caption) return;
    try {
      await navigator.clipboard.writeText(caption);
      setCopiedCaption(true);
      showToast?.('คัดลอกแคปชั่นเรียบร้อยแล้ว!');
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      showToast?.('คัดลอกไม่สำเร็จ', 'error');
    }
  };

  const applyPreset = (p) => {
    setPosterType(p.posterType);
    setHeadline(p.headline);
    setSubHeadline(p.subHeadline);
    setProgramBadge(p.programBadge);
    setChecklistTitle(p.checklistTitle);
    setBullets(p.bullets);
    setPriceText(p.priceText || '');
  };

  const programSuggestions = [
    ...(masterCourses || []).map((c) => String(c['ชื่อคอส'] || c.name || '').trim()),
    ...(products || []).map((p) => String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2', 'ชื่อ', 'name']) || '').trim()),
  ].filter(Boolean);

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-12 animate-in fade-in">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-teal-700 to-amber-600 rounded-[28px] p-5 sm:p-7 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-[11px] font-black mb-2">
            <Palette size={13} />
            <span>IRIS MARKETING POSTER STUDIO • AI GRAPHIC</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            สตูดิโอทำภาพขอบคุณลูกค้า &amp; โปสเตอร์การตลาด AI
          </h1>
          <p className="text-xs sm:text-sm text-emerald-50 mt-1">
            อัปโหลดรูปลูกค้า + เลือกโปรแกรม → ให้ AI คิดจุดเด่น 4 ข้อ &amp; แคปชั่น → โหลดภาพ PNG ฟอนต์ไทยคมเป๊ะพร้อมโพสต์ใน 10 วินาที
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadPng}
          className="px-5 py-3.5 bg-white text-emerald-900 hover:bg-amber-50 rounded-2xl font-black text-sm shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <Download size={18} />
          <span>ดาวน์โหลด PNG คมชัด</span>
        </button>
      </div>

      {/* Main 2-Column Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Controls */}
        <div className="lg:col-span-5 space-y-4">
          {/* Quick Presets */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-2.5">
            <div className="text-xs font-black text-slate-700 flex items-center gap-1.5">
              <Sparkles size={14} className="text-amber-500" />
              <span>เทมเพลตด่วน (เลือกแล้วแก้ข้อความได้เลย)</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TEMPLATES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Photo & AI Background */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <ImageIcon size={14} className="text-teal-600" />
                <span>1. รูปถ่ายลูกค้า / ภาพพื้นหลัง</span>
              </span>
              {photoSrc && (
                <button
                  type="button"
                  onClick={() => setPhotoSrc('')}
                  className="text-[11px] font-bold text-rose-500 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} /> ลบรูป
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all">
                <Upload size={14} />
                <span>อัปโหลดรูปลูกค้า/สินค้า</span>
                <input type="file" accept="image/*" onChange={handleUploadPhoto} className="hidden" />
              </label>

              <button
                type="button"
                disabled={isAiDrawingBg}
                onClick={handleAiDrawBackground}
                className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:opacity-95 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all"
              >
                {isAiDrawingBg ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                <span>{isAiDrawingBg ? 'AI กำลังวาด...' : 'ให้ AI วาดฉากหลัง'}</span>
              </button>
            </div>

            <input
              type="text"
              value={bgPrompt}
              onChange={(e) => setBgPrompt(e.target.value)}
              placeholder="(ไม่บังคับ) สั่งแนวฉากหลังให้ AI เช่น ดอกลีลาวดี สมุนไพรสีเขียวทอง แสงอุ่น..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px]"
            />
          </div>

          {/* Content & AI Copywriter */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-800">2. ข้อความ &amp; 4 จุดเด่นบนภาพ</span>
              <button
                type="button"
                disabled={isAiWriting}
                onClick={handleAiGenerateCopy}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95 disabled:opacity-50 text-white text-[11px] font-black flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
              >
                {isAiWriting ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                <span>{isAiWriting ? 'AI กำลังคิด...' : 'AI คิด 4 จุดเด่น & แคปชั่น'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">หัวข้อใหญ่ (ฟอนต์ลายมือ)</label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">คำโปรยบนป้ายทอง</label>
                <input
                  type="text"
                  value={subHeadline}
                  onChange={(e) => setSubHeadline(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ชื่อโปรแกรม / สินค้า</label>
                <input
                  type="text"
                  list="poster-program-list"
                  value={programBadge}
                  onChange={(e) => {
                    setProgramBadge(e.target.value);
                    setChecklistTitle(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
                />
                <datalist id="poster-program-list">
                  {Array.from(new Set(programSuggestions)).map((name, i) => (
                    <option key={i} value={name} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">ป้ายราคา/โปร (ใส่เฉพาะตอนทำโปร)</label>
                <input
                  type="text"
                  value={priceText}
                  onChange={(e) => setPriceText(e.target.value)}
                  placeholder="เช่น เริ่มต้น ฿1,990 หรือเว้นว่าง"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-500">จุดเด่น 4 ข้อในกล่องเช็กลิสต์</label>
              {bullets.map((b, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={b}
                  onChange={(e) =>
                    setBullets((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
                  }
                  placeholder={`จุดเด่นข้อที่ ${idx + 1}...`}
                  className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                />
              ))}
            </div>
          </div>

          {/* Theme, Size & Brand Footer */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <span className="text-xs font-black text-slate-800 block">3. โทนสี ขนาดภาพ &amp; ข้อมูลสาขา</span>

            <div className="grid grid-cols-3 gap-1.5">
              {Object.values(THEMES).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`p-2 rounded-xl border text-[10px] font-black transition-all cursor-pointer ${
                    themeId === t.id
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1 mb-1">
                    <span className="w-3.5 h-3.5 rounded-full border border-white shadow-2xs" style={{ background: t.primaryDark }} />
                    <span className="w-3.5 h-3.5 rounded-full border border-white shadow-2xs" style={{ background: t.goldMid }} />
                  </div>
                  <div className="truncate">{t.name}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {Object.values(SIZES).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSizeId(s.id)}
                  className={`py-2 px-2 rounded-xl border text-[10px] font-bold transition-all cursor-pointer ${
                    sizeId === s.id
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <input
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="ชื่อสาขา (มุมบนซ้าย)"
                className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
              />
              <input
                type="text"
                value={phoneText}
                onChange={(e) => setPhoneText(e.target.value)}
                placeholder="เบอร์โทร (แถบล่าง)"
                className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono"
              />
              <input
                type="text"
                value={pageName}
                onChange={(e) => setPageName(e.target.value)}
                placeholder="ชื่อเพจ Facebook (แถบล่าง)"
                className="col-span-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload size={12} />
                <span>{logoDataUrl ? 'เปลี่ยนไฟล์โลโก้ร้าน' : 'อัปโหลดโลโก้ร้าน PNG (จำไว้ให้)'}</span>
                <input type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl('')}
                  className="text-[11px] font-bold text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  ใช้โลโก้ดอกกุหลาบเริ่มต้น
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Live High-Res Canvas Preview + Caption */}
        <div className="lg:col-span-7 space-y-4 lg:sticky lg:top-4">
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-700">
                พรีวิวภาพจริง ({SIZES[sizeId].w} × {SIZES[sizeId].h} px)
              </span>
              <button
                type="button"
                onClick={handleDownloadPng}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
              >
                <Download size={14} />
                <span>บันทึกภาพ PNG</span>
              </button>
            </div>

            <div className="w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="w-full h-auto max-h-[68vh] object-contain block"
              />
            </div>
          </div>

          {/* Ready-to-Post Caption Box */}
          {caption && (
            <div className="bg-white rounded-3xl p-4 border border-amber-200/80 shadow-2xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-amber-800 flex items-center gap-1.5">
                  <Sparkles size={14} /> แคปชั่นพร้อมโพสต์จาก AI
                </span>
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  className="px-3 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  {copiedCaption ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedCaption ? 'คัดลอกแล้ว' : 'คัดลอกแคปชั่น'}</span>
                </button>
              </div>
              <textarea
                rows={4}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-amber-50/40 border border-amber-100 text-xs text-slate-700 leading-relaxed"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
