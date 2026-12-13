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
  Trash2,
  Move,
  RotateCcw,
  Plus,
  Eye,
  EyeOff,
  Sliders,
  Type,
  Smile,
} from 'lucide-react';
import { getFuzzyKey } from '../utils/fuzzy';

const AI_POSTER_URL =
  'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiReviewCardHelper';

const BRAND_STORAGE_KEY = 'iris_poster_studio_brand_v1';

const THEMES = {
  iris_emerald: {
    id: 'iris_emerald',
    name: 'ไอริส เขียว-ทอง',
    primaryDark: '#164A2C',
    primaryMid: '#246B3F',
    goldStart: '#F5D67B',
    goldMid: '#E3B64C',
    goldEnd: '#B9821E',
    titleText: '#7D510D',
    cardBg: 'rgba(255, 253, 246, 0.94)',
    cardBorder: '#E5C469',
    textMain: '#1E2D24',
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
    backdropTop: '#0A251E',
    backdropBottom: '#164538',
  },
};

const SIZES = {
  landscape: { id: 'landscape', label: '4:3 โพสต์เพจ', w: 1200, h: 900 },
  square: { id: 'square', label: '1:1 สี่เหลี่ยม', w: 1080, h: 1080 },
  story: { id: 'story', label: '9:16 สตอรี่', w: 1080, h: 1920 },
};

const STICKER_PRESETS = ['🌸', '🌿', '✨', '💛', '💖', '👑', '⭐', '😎', '🧴', '💎'];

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

function getDefaultLayout(sizeId) {
  if (sizeId === 'story') {
    return {
      brand: { x: 0.22, y: 0.06, scale: 1, opacity: 1, visible: true, label: 'โลโก้ & สาขา' },
      titleGroup: { x: 0.5, y: 0.21, scale: 1, opacity: 1, visible: true, label: 'หัวข้อ & ป้ายทอง' },
      checklist: { x: 0.5, y: 0.72, scale: 1, opacity: 1, visible: true, label: 'กล่อง 4 จุดเด่น' },
      price: { x: 0.5, y: 0.36, scale: 1, opacity: 1, visible: true, label: 'ป้ายราคา/โปร' },
      flower: { x: 0.09, y: 0.94, scale: 1.15, opacity: 1, visible: true, label: 'ดอกลีลาวดี' },
      footer: { x: 0.5, y: 0.96, scale: 1, opacity: 1, visible: true, label: 'แถบติดต่อด้านล่าง' },
    };
  }
  if (sizeId === 'square') {
    return {
      brand: { x: 0.19, y: 0.08, scale: 1, opacity: 1, visible: true, label: 'โลโก้ & สาขา' },
      titleGroup: { x: 0.67, y: 0.19, scale: 1, opacity: 1, visible: true, label: 'หัวข้อ & ป้ายทอง' },
      checklist: { x: 0.76, y: 0.62, scale: 1, opacity: 1, visible: true, label: 'กล่อง 4 จุดเด่น' },
      price: { x: 0.24, y: 0.72, scale: 1, opacity: 1, visible: true, label: 'ป้ายราคา/โปร' },
      flower: { x: 0.08, y: 0.93, scale: 1.05, opacity: 1, visible: true, label: 'ดอกลีลาวดี' },
      footer: { x: 0.5, y: 0.95, scale: 1, opacity: 1, visible: true, label: 'แถบติดต่อด้านล่าง' },
    };
  }
  return {
    brand: { x: 0.17, y: 0.09, scale: 1, opacity: 1, visible: true, label: 'โลโก้ & สาขา' },
    titleGroup: { x: 0.74, y: 0.2, scale: 1, opacity: 1, visible: true, label: 'หัวข้อ & ป้ายทอง' },
    checklist: { x: 0.81, y: 0.61, scale: 1, opacity: 1, visible: true, label: 'กล่อง 4 จุดเด่น' },
    price: { x: 0.24, y: 0.72, scale: 1, opacity: 1, visible: true, label: 'ป้ายราคา/โปร' },
    flower: { x: 0.07, y: 0.93, scale: 1.05, opacity: 1, visible: true, label: 'ดอกลีลาวดี' },
    footer: { x: 0.5, y: 0.94, scale: 1, opacity: 1, visible: true, label: 'แถบติดต่อด้านล่าง' },
  };
}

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

function drawPlumeriaAccent(ctx, cx, cy, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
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
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#E8A825';
  ctx.fill();
  ctx.restore();
}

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
  globalBranch = '',
  showToast,
}) {
  const canvasRef = useRef(null);
  const hitBoxesRef = useRef([]); // [{ id, x, y, w, h, kind: 'core' | 'extra' }]
  const dragRef = useRef(null); // { id, kind, startCanvasX, startCanvasY, origX, origY }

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

  const [posterType, setPosterType] = useState('thankyou');
  const [themeId, setThemeId] = useState('iris_emerald');
  const [sizeId, setSizeId] = useState('landscape');

  const [layout, setLayout] = useState(() => getDefaultLayout('landscape'));
  const [selectedLayerId, setSelectedLayerId] = useState('titleGroup');
  const [extraLayers, setExtraLayers] = useState([]); // [{ id, type: 'sticker'|'text'|'image', content, x, y, scale, opacity, color, bgColor }]

  // Photo transform & lighting controls
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoOffsetX, setPhotoOffsetX] = useState(0); // -0.5..0.5
  const [photoOffsetY, setPhotoOffsetY] = useState(0); // -0.5..0.5
  const [photoBrightness, setPhotoBrightness] = useState(100); // 70..130
  const [glowOpacity, setGlowOpacity] = useState(65); // 0..100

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
  const loadedExtraImgsRef = useRef(new Map());
  const [imgTick, setImgTick] = useState(0);

  // เปลี่ยนขนาดภาพแล้วรีเซ็ต layout ให้สมดุลกับขนาดใหม่
  const handleChangeSize = (newSizeId) => {
    setSizeId(newSizeId);
    setLayout(getDefaultLayout(newSizeId));
  };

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

  // โหลดรูปเสริมใน extraLayers
  useEffect(() => {
    extraLayers
      .filter((l) => l.type === 'image' && l.content)
      .forEach((l) => {
        if (!loadedExtraImgsRef.current.has(l.id)) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            loadedExtraImgsRef.current.set(l.id, img);
            setImgTick((t) => t + 1);
          };
          img.src = l.content;
        }
      });
  }, [extraLayers]);

  const renderPoster = useCallback(
    (forExport = false) => {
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
      const boxes = [];

      // 1. พื้นหลัง & ภาพถ่าย (รองรับซูม + เลื่อนตำแหน่ง + ปรับความสว่าง)
      const bgGrad = ctx.createLinearGradient(0, 0, W, H);
      bgGrad.addColorStop(0, theme.backdropTop);
      bgGrad.addColorStop(1, theme.backdropBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      const photo = loadedPhotoRef.current;
      if (photo) {
        ctx.save();
        if (photoBrightness !== 100) {
          ctx.filter = `brightness(${photoBrightness}%)`;
        }
        const iw = photo.naturalWidth || photo.width;
        const ih = photo.naturalHeight || photo.height;
        const baseScale = Math.max(W / iw, H / ih) * photoZoom;
        const dw = iw * baseScale;
        const dh = ih * baseScale;
        const dx = (W - dw) / 2 + photoOffsetX * W;
        const dy = (H - dh) / 2 + photoOffsetY * H;
        ctx.drawImage(photo, dx, dy, dw, dh);
        ctx.restore();

        // แสงนุ่มช่วยให้ข้อความชัด (ปรับความเข้มได้ 0-100%)
        if (glowOpacity > 0) {
          const alpha = (glowOpacity / 100) * 0.78;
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
            themeId === 'dark_luxury'
              ? `rgba(10,37,30,${alpha})`
              : `rgba(255,252,244,${alpha})`
          );
          softGlow.addColorStop(
            0.65,
            themeId === 'dark_luxury'
              ? `rgba(10,37,30,${alpha * 0.4})`
              : `rgba(255,252,244,${alpha * 0.38})`
          );
          softGlow.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = softGlow;
          ctx.fillRect(0, 0, W, H);
        }
      } else {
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

      // 2. แถบโค้งสีเขียว-ทองด้านล่าง (Footer)
      if (layout.footer?.visible !== false) {
        const ft = layout.footer;
        const barH = isStory ? 150 : 108;
        ctx.save();
        ctx.globalAlpha = ft.opacity ?? 1;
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

        const contactPillW = Math.min(W * 0.78, 860) * (ft.scale || 1);
        const contactPillH = (isStory ? 74 : 58) * (ft.scale || 1);
        const cx = ft.x * W;
        const cy = ft.y * H;
        drawRoundRect(ctx, cx - contactPillW / 2, cy - contactPillH / 2, contactPillW, contactPillH, contactPillH / 2);
        ctx.fillStyle = 'rgba(10, 42, 24, 0.62)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = theme.goldStart;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${Math.round((isStory ? 28 : 24) * (ft.scale || 1))}px "Prompt", sans-serif`;
        const contactStr = `f  ${pageName || 'ไอริส คลินิก'}   |   ☎  ${phoneText || '-'}`;
        ctx.fillText(contactStr, cx, cy + 1);
        ctx.restore();

        boxes.push({
          id: 'footer',
          kind: 'core',
          x: cx - contactPillW / 2,
          y: cy - contactPillH / 2,
          w: contactPillW,
          h: contactPillH,
        });
      }

      // 3. โลโก้ + ชื่อสาขา (Draggable)
      if (layout.brand?.visible !== false) {
        const br = layout.brand;
        const sc = br.scale || 1;
        const badgeW = (isStory ? 390 : 330) * sc;
        const badgeH = (isStory ? 112 : 92) * sc;
        const cx = br.x * W;
        const cy = br.y * H;
        ctx.save();
        ctx.globalAlpha = br.opacity ?? 1;
        ctx.translate(cx, cy);
        ctx.scale(sc, sc);
        const bw = isStory ? 390 : 330;
        const bh = isStory ? 112 : 92;
        drawRoundRect(ctx, -bw / 2, -bh / 2, bw, bh, 24);
        ctx.fillStyle =
          themeId === 'dark_luxury' ? 'rgba(10,37,30,0.78)' : 'rgba(255, 253, 248, 0.84)';
        ctx.fill();

        const logoImg = loadedLogoRef.current;
        if (logoImg) {
          ctx.drawImage(logoImg, -bw / 2 + 12, -bh / 2 + 10, 70, 70);
        } else {
          drawIrisRoseEmblem(ctx, -bw / 2 + 47, -bh / 2 + 45, 32);
        }
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = themeId === 'dark_luxury' ? '#F8D87C' : theme.primaryDark;
        ctx.font = `800 ${isStory ? 36 : 32}px "Prompt", sans-serif`;
        ctx.fillText(brandTitle || 'ไอริส', -bw / 2 + 94, -bh / 2 + 12);

        ctx.fillStyle = themeId === 'dark_luxury' ? '#E6F4EC' : '#2C3A31';
        ctx.font = `600 ${isStory ? 20 : 18}px "Prompt", sans-serif`;
        const branchLines = wrapThaiLines(ctx, branchName, bw - 110, 2);
        branchLines.forEach((ln, idx) => {
          ctx.fillText(ln, -bw / 2 + 94, -bh / 2 + (isStory ? 52 : 46) + idx * 22);
        });
        ctx.restore();

        boxes.push({ id: 'brand', kind: 'core', x: cx - badgeW / 2, y: cy - badgeH / 2, w: badgeW, h: badgeH });
      }

      // 4. หัวข้อใหญ่ + ป้ายทอง (Draggable)
      if (layout.titleGroup?.visible !== false) {
        const tg = layout.titleGroup;
        const sc = tg.scale || 1;
        const cx = tg.x * W;
        const cy = tg.y * H;
        const basePillW = isStory ? W * 0.84 : isSquare ? 530 : 520;
        const basePillH = isStory ? 136 : 112;
        const titleFontSize = isStory ? 92 : isSquare ? 72 : 76;
        const totalBaseH = titleFontSize + 18 + basePillH;

        ctx.save();
        ctx.globalAlpha = tg.opacity ?? 1;
        ctx.translate(cx, cy);
        ctx.scale(sc, sc);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        const topY = -totalBaseH / 2;
        ctx.font = `400 ${titleFontSize}px "Sriracha", "Prompt", sans-serif`;
        ctx.lineWidth = 10;
        ctx.strokeStyle =
          themeId === 'dark_luxury' ? 'rgba(10,37,30,0.85)' : 'rgba(255, 252, 245, 0.92)';
        ctx.strokeText(headline || 'ขอบคุณลูกค้า', 0, topY);

        const titleGrad = ctx.createLinearGradient(-180, topY, 180, topY + titleFontSize);
        titleGrad.addColorStop(0, theme.titleText);
        titleGrad.addColorStop(0.5, theme.goldEnd);
        titleGrad.addColorStop(1, theme.titleText);
        ctx.fillStyle = titleGrad;
        ctx.fillText(headline || 'ขอบคุณลูกค้า', 0, topY);

        const pillY = topY + titleFontSize + 16;
        ctx.save();
        ctx.shadowColor = 'rgba(130, 88, 12, 0.28)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        drawRoundRect(ctx, -basePillW / 2, pillY, basePillW, basePillH, basePillH / 2);
        const pillGrad = ctx.createLinearGradient(-basePillW / 2, pillY, basePillW / 2, pillY + basePillH);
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
        ctx.fillText(subHeadline || 'ที่เข้ามาใช้บริการ', 0, pillY + (isStory ? 18 : 14));

        ctx.fillStyle = '#143822';
        ctx.font = `800 ${isStory ? 44 : 36}px "Prompt", sans-serif`;
        const progText = wrapThaiLines(ctx, programBadge || 'โปรแกรมดูแลผิวหน้า', basePillW - 56, 1)[0] || '';
        ctx.fillText(progText, 0, pillY + (isStory ? 58 : 48));
        ctx.restore();

        const boxW = basePillW * sc;
        const boxH = totalBaseH * sc;
        boxes.push({ id: 'titleGroup', kind: 'core', x: cx - boxW / 2, y: cy - boxH / 2, w: boxW, h: boxH });
      }

      // 5. ป้ายราคา / โปรโมชั่น (Draggable)
      if (priceText.trim() && layout.price?.visible !== false) {
        const pr = layout.price;
        const sc = pr.scale || 1;
        const cx = pr.x * W;
        const cy = pr.y * H;
        const pw = (isStory ? 420 : 320) * sc;
        const ph = 78 * sc;

        ctx.save();
        ctx.globalAlpha = pr.opacity ?? 1;
        ctx.translate(cx, cy);
        ctx.scale(sc, sc);
        const bw = isStory ? 420 : 320;
        const bh = 78;
        drawRoundRect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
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
        ctx.fillText(priceText.trim(), 0, 2);
        ctx.restore();

        boxes.push({ id: 'price', kind: 'core', x: cx - pw / 2, y: cy - ph / 2, w: pw, h: ph });
      }

      // 6. กล่องเช็กลิสต์ 4 จุดเด่น (Draggable)
      const activeBullets = bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 4);
      if (activeBullets.length > 0 && layout.checklist?.visible !== false) {
        const cl = layout.checklist;
        const sc = cl.scale || 1;
        const cx = cl.x * W;
        const cy = cl.y * H;
        const baseW = isStory ? W * 0.84 : isSquare ? 430 : 350;
        const itemRowH = isStory ? 92 : 68;
        const baseH = (isStory ? 105 : 82) + activeBullets.length * itemRowH;

        ctx.save();
        ctx.globalAlpha = cl.opacity ?? 1;
        ctx.translate(cx, cy);
        ctx.scale(sc, sc);

        const cardX = -baseW / 2;
        const cardY = -baseH / 2;
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        drawRoundRect(ctx, cardX, cardY, baseW, baseH, 28);
        ctx.fillStyle = theme.cardBg;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = theme.cardBorder;
        ctx.stroke();
        ctx.restore();

        const headW = baseW - 36;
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
        ctx.fillText(cTitle, 0, headY + headH / 2 + 1);

        activeBullets.forEach((bText, idx) => {
          const rowY = headY + headH + 20 + idx * itemRowH;
          const circleR = isStory ? 20 : 15;
          const circleX = cardX + 36;
          const circleY = rowY + 20;
          ctx.save();
          ctx.beginPath();
          ctx.arc(circleX, circleY, circleR, 0, Math.PI * 2);
          ctx.fillStyle = '#FFF9E6';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = theme.goldEnd;
          ctx.stroke();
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

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = theme.textMain;
          ctx.font = `600 ${isStory ? 25 : 19}px "Prompt", sans-serif`;
          const bLines = wrapThaiLines(ctx, bText, baseW - 84, 2);
          const startTextY = bLines.length === 1 ? rowY + 8 : rowY + 2;
          bLines.forEach((ln, lIdx) => {
            ctx.fillText(ln, cardX + 64, startTextY + lIdx * (isStory ? 31 : 24));
          });
        });
        ctx.restore();

        const boxW = baseW * sc;
        const boxH = baseH * sc;
        boxes.push({ id: 'checklist', kind: 'core', x: cx - boxW / 2, y: cy - boxH / 2, w: boxW, h: boxH });
      }

      // 7. ดอกลีลาวดีประดับ (Draggable)
      if (layout.flower?.visible !== false) {
        const fl = layout.flower;
        const cx = fl.x * W;
        const cy = fl.y * H;
        const sc = fl.scale || 1;
        ctx.save();
        ctx.globalAlpha = fl.opacity ?? 1;
        drawPlumeriaAccent(ctx, cx, cy, sc);
        ctx.restore();
        const r = 60 * sc;
        boxes.push({ id: 'flower', kind: 'core', x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
      }

      // 8. เลเยอร์ตกแต่งเสริม (สติกเกอร์ / ข้อความอิสระ / รูปสินค้าซ้อนทับ)
      extraLayers.forEach((layer) => {
        const cx = layer.x * W;
        const cy = layer.y * H;
        const sc = layer.scale || 1;
        ctx.save();
        ctx.globalAlpha = layer.opacity ?? 1;

        if (layer.type === 'sticker') {
          const fSize = Math.round(86 * sc);
          ctx.font = `${fSize}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(layer.content, cx, cy);
          const s = fSize * 1.1;
          boxes.push({ id: layer.id, kind: 'extra', x: cx - s / 2, y: cy - s / 2, w: s, h: s });
        } else if (layer.type === 'text') {
          const fSize = Math.round(34 * sc);
          ctx.font = `800 ${fSize}px "Prompt", sans-serif`;
          const textW = ctx.measureText(layer.content || 'ข้อความ').width;
          const padX = 24 * sc;
          const padY = 14 * sc;
          const bw = textW + padX * 2;
          const bh = fSize + padY * 2;
          if (layer.bgColor && layer.bgColor !== 'transparent') {
            drawRoundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, bh / 2);
            ctx.fillStyle = layer.bgColor;
            ctx.shadowColor = 'rgba(0,0,0,0.2)';
            ctx.shadowBlur = 10;
            ctx.fill();
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = layer.color || '#FFFFFF';
          ctx.fillText(layer.content || 'ข้อความ', cx, cy + 1);
          boxes.push({ id: layer.id, kind: 'extra', x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh });
        } else if (layer.type === 'image') {
          const exImg = loadedExtraImgsRef.current.get(layer.id);
          if (exImg) {
            const baseW = 220 * sc;
            const ratio = (exImg.naturalHeight || 1) / (exImg.naturalWidth || 1);
            const bw = baseW;
            const bh = baseW * ratio;
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.25)';
            ctx.shadowBlur = 16;
            drawRoundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, 20 * sc);
            ctx.clip();
            ctx.drawImage(exImg, cx - bw / 2, cy - bh / 2, bw, bh);
            ctx.restore();
            boxes.push({ id: layer.id, kind: 'extra', x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh });
          }
        }
        ctx.restore();
      });

      hitBoxesRef.current = boxes;

      // 9. กรอบประแสดงชิ้นส่วนที่กำลังเลือก (ไม่แสดงตอน Export PNG!)
      if (!forExport && selectedLayerId) {
        const selBox = boxes.find((b) => b.id === selectedLayerId);
        if (selBox) {
          ctx.save();
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 4;
          ctx.setLineDash([12, 8]);
          drawRoundRect(ctx, selBox.x - 6, selBox.y - 6, selBox.w + 12, selBox.h + 12, 16);
          ctx.stroke();
          ctx.restore();
        }
      }
    },
    [
      sizeId,
      themeId,
      layout,
      extraLayers,
      selectedLayerId,
      photoZoom,
      photoOffsetX,
      photoOffsetY,
      photoBrightness,
      glowOpacity,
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
    ]
  );

  useEffect(() => {
    renderPoster(false);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => renderPoster(false));
    }
  }, [renderPoster]);

  // --- DRAG & DROP POINTER HANDLERS ---
  const getCanvasPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e) => {
    const pt = getCanvasPoint(e);
    const boxes = hitBoxesRef.current;
    // ตรวจจากบนลงล่าง (ชิ้นที่อยู่บนสุดก่อน)
    let hit = null;
    for (let i = boxes.length - 1; i >= 0; i -= 1) {
      const b = boxes[i];
      if (pt.x >= b.x - 10 && pt.x <= b.x + b.w + 10 && pt.y >= b.y - 10 && pt.y <= b.y + b.h + 10) {
        hit = b;
        break;
      }
    }
    if (!hit) {
      setSelectedLayerId('');
      return;
    }
    setSelectedLayerId(hit.id);
    const targetObj =
      hit.kind === 'core'
        ? layout[hit.id]
        : extraLayers.find((l) => l.id === hit.id);
    if (!targetObj) return;
    dragRef.current = {
      id: hit.id,
      kind: hit.kind,
      startX: pt.x,
      startY: pt.y,
      origX: targetObj.x,
      origY: targetObj.y,
    };
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current || !canvasRef.current) return;
    if (e.cancelable) e.preventDefault();
    const pt = getCanvasPoint(e);
    const canvas = canvasRef.current;
    const dx = (pt.x - dragRef.current.startX) / canvas.width;
    const dy = (pt.y - dragRef.current.startY) / canvas.height;
    const nextX = Math.max(0.02, Math.min(0.98, dragRef.current.origX + dx));
    const nextY = Math.max(0.02, Math.min(0.98, dragRef.current.origY + dy));

    if (dragRef.current.kind === 'core') {
      const id = dragRef.current.id;
      setLayout((prev) => ({
        ...prev,
        [id]: { ...prev[id], x: nextX, y: nextY },
      }));
    } else {
      const id = dragRef.current.id;
      setExtraLayers((prev) =>
        prev.map((l) => (l.id === id ? { ...l, x: nextX, y: nextY } : l))
      );
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  // --- LAYER EDITING HELPERS ---
  const isSelectedCore = Boolean(selectedLayerId && layout[selectedLayerId]);
  const selectedObj = isSelectedCore
    ? layout[selectedLayerId]
    : extraLayers.find((l) => l.id === selectedLayerId) || null;

  const updateSelectedLayer = (patch) => {
    if (!selectedLayerId) return;
    if (isSelectedCore) {
      setLayout((prev) => ({
        ...prev,
        [selectedLayerId]: { ...prev[selectedLayerId], ...patch },
      }));
    } else {
      setExtraLayers((prev) =>
        prev.map((l) => (l.id === selectedLayerId ? { ...l, ...patch } : l))
      );
    }
  };

  const addStickerLayer = (emoji) => {
    const id = `stk_${Date.now()}`;
    setExtraLayers((prev) => [
      ...prev,
      { id, type: 'sticker', content: emoji, x: 0.5, y: 0.45, scale: 1, opacity: 1 },
    ]);
    setSelectedLayerId(id);
  };

  const addTextLayer = () => {
    const id = `txt_${Date.now()}`;
    setExtraLayers((prev) => [
      ...prev,
      {
        id,
        type: 'text',
        content: '✨ จองคิววันนี้ ฟรีปรึกษา',
        x: 0.3,
        y: 0.55,
        scale: 1,
        opacity: 1,
        color: '#FFFFFF',
        bgColor: '#164A2C',
      },
    ]);
    setSelectedLayerId(id);
  };

  const handleAddOverlayImage = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const id = `img_${Date.now()}`;
      setExtraLayers((prev) => [
        ...prev,
        { id, type: 'image', content: String(reader.result || ''), x: 0.28, y: 0.52, scale: 1, opacity: 1 },
      ]);
      setSelectedLayerId(id);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUploadPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoSrc(String(reader.result || ''));
      setPhotoZoom(1);
      setPhotoOffsetX(0);
      setPhotoOffsetY(0);
    };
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
        setBullets([...data.bullets, '', '', '', ''].slice(0, 4));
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
    renderPoster(true); // เรนเดอร์แบบไม่มีเส้นประกรอบเลือก
    const link = document.createElement('a');
    link.download = `iris-poster-${posterType}-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png', 1.0);
    link.click();
    renderPoster(false); // คืนกรอบเลือกกลับบนหน้าจอ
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
            <span>IRIS MARKETING POSTER STUDIO • DRAG &amp; DROP EDITOR</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            สตูดิโอทำภาพขอบคุณลูกค้า &amp; โปสเตอร์ AI (ลากขยับจัดวางอิสระ)
          </h1>
          <p className="text-xs sm:text-sm text-emerald-50 mt-1">
            คลิกหรือแตะลากขยับทุกชิ้นบนภาพได้อิสระ • ย่อ-ขยาย/ปรับแสง/เพิ่มสติกเกอร์/เพิ่มรูปสินค้าซ้อนได้เหมือน Canva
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
              <span>เทมเพลตด่วน</span>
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

          {/* 1. Photo & Background Transform */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <ImageIcon size={14} className="text-teal-600" />
                <span>1. รูปถ่ายลูกค้า &amp; ปรับตำแหน่ง/แสงภาพ</span>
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
              <label className="py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95">
                <Upload size={14} />
                <span>อัปโหลดรูปลูกค้า</span>
                <input type="file" accept="image/*" onChange={handleUploadPhoto} className="hidden" />
              </label>

              <button
                type="button"
                disabled={isAiDrawingBg}
                onClick={handleAiDrawBackground}
                className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:opacity-95 disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
              >
                {isAiDrawingBg ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                <span>{isAiDrawingBg ? 'AI กำลังวาด...' : 'ให้ AI วาดฉากหลัง'}</span>
              </button>
            </div>

            <input
              type="text"
              value={bgPrompt}
              onChange={(e) => setBgPrompt(e.target.value)}
              placeholder="(ไม่บังคับ) สั่งแนวฉากหลังให้ AI เช่น ดอกลีลาวดี สมุนไพรสีเขียวทอง..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px]"
            />

            {photoSrc && (
              <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-black text-slate-600">
                  <span className="flex items-center gap-1"><Sliders size={11} /> ปรับซูม / ขยับรูปพื้นหลัง / แสง</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoZoom(1);
                      setPhotoOffsetX(0);
                      setPhotoOffsetY(0);
                      setPhotoBrightness(100);
                      setGlowOpacity(65);
                    }}
                    className="text-teal-700 hover:underline cursor-pointer"
                  >
                    รีเซ็ต
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] text-slate-600">
                  <label>
                    ซูมภาพ ({Math.round(photoZoom * 100)}%)
                    <input type="range" min="1" max="2.2" step="0.05" value={photoZoom} onChange={(e) => setPhotoZoom(Number(e.target.value))} className="w-full accent-teal-600" />
                  </label>
                  <label>
                    ความสว่าง ({photoBrightness}%)
                    <input type="range" min="70" max="135" step="1" value={photoBrightness} onChange={(e) => setPhotoBrightness(Number(e.target.value))} className="w-full accent-teal-600" />
                  </label>
                  <label>
                    ขยับซ้าย-ขวา
                    <input type="range" min="-0.4" max="0.4" step="0.01" value={photoOffsetX} onChange={(e) => setPhotoOffsetX(Number(e.target.value))} className="w-full accent-teal-600" />
                  </label>
                  <label>
                    ขยับขึ้น-ลง
                    <input type="range" min="-0.4" max="0.4" step="0.01" value={photoOffsetY} onChange={(e) => setPhotoOffsetY(Number(e.target.value))} className="w-full accent-teal-600" />
                  </label>
                  <label className="col-span-2">
                    แสงนุ่มช่วยให้อ่านตัวหนังสือชัด ({glowOpacity}%)
                    <input type="range" min="0" max="100" step="5" value={glowOpacity} onChange={(e) => setGlowOpacity(Number(e.target.value))} className="w-full accent-amber-500" />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* 2. Add Extra Decorations (Stickers, Text, Overlay Product Image) */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Smile size={14} className="text-amber-500" />
              <span>2. เพิ่มของตกแต่ง / ข้อความ / รูปสินค้าซ้อนทับ (ลากวางได้)</span>
            </span>

            <div className="flex flex-wrap gap-1.5">
              {STICKER_PRESETS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => addStickerLayer(em)}
                  className="w-9 h-9 rounded-xl bg-amber-50/70 hover:bg-amber-100 border border-amber-200/70 text-lg flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
                  title="เพิ่มสติกเกอร์ลงบนภาพ"
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={addTextLayer}
                className="py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Type size={14} /> + เพิ่มกล่องข้อความ
              </button>
              <label className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus size={14} /> + เพิ่มรูปสินค้าซ้อน
                <input type="file" accept="image/*" onChange={handleAddOverlayImage} className="hidden" />
              </label>
            </div>
          </div>

          {/* 3. Content & AI Copywriter */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-800">3. ข้อความ &amp; 4 จุดเด่นบนภาพ</span>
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
              <input type="text" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="หัวข้อใหญ่" className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold" />
              <input type="text" value={subHeadline} onChange={(e) => setSubHeadline(e.target.value)} placeholder="คำโปรยบนป้ายทอง" className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold" />
              <input
                type="text"
                list="poster-program-list"
                value={programBadge}
                onChange={(e) => {
                  setProgramBadge(e.target.value);
                  setChecklistTitle(e.target.value);
                }}
                placeholder="ชื่อโปรแกรม / สินค้า"
                className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold"
              />
              <datalist id="poster-program-list">
                {Array.from(new Set(programSuggestions)).map((name, i) => (
                  <option key={i} value={name} />
                ))}
              </datalist>
              <input type="text" value={priceText} onChange={(e) => setPriceText(e.target.value)} placeholder="ป้ายราคา/โปร (เว้นว่างได้)" className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold" />
            </div>

            <div className="space-y-1.5">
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

          {/* 4. Theme, Size & Brand Footer */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
            <span className="text-xs font-black text-slate-800 block">4. โทนสี ขนาดภาพ &amp; ข้อมูลสาขา</span>
            <div className="grid grid-cols-3 gap-1.5">
              {Object.values(THEMES).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`p-2 rounded-xl border text-[10px] font-black cursor-pointer ${
                    themeId === t.id
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1 mb-1">
                    <span className="w-3.5 h-3.5 rounded-full border border-white" style={{ background: t.primaryDark }} />
                    <span className="w-3.5 h-3.5 rounded-full border border-white" style={{ background: t.goldMid }} />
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
                  onClick={() => handleChangeSize(s.id)}
                  className={`py-2 px-2 rounded-xl border text-[10px] font-bold cursor-pointer ${
                    sizeId === s.id
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input type="text" value={branchName} onChange={(e) => setBranchName(e.target.value)} placeholder="ชื่อสาขา" className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold" />
              <input type="text" value={phoneText} onChange={(e) => setPhoneText(e.target.value)} placeholder="เบอร์โทร" className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono" />
              <input type="text" value={pageName} onChange={(e) => setPageName(e.target.value)} placeholder="ชื่อเพจ Facebook" className="col-span-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold" />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload size={12} />
                <span>{logoDataUrl ? 'เปลี่ยนโลโก้ร้าน' : 'อัปโหลดโลโก้ PNG'}</span>
                <input type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
              </label>
              {logoDataUrl && (
                <button type="button" onClick={() => setLogoDataUrl('')} className="text-[11px] font-bold text-slate-400 hover:text-rose-500 cursor-pointer">
                  ใช้โลโก้เริ่มต้น
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Interactive Drag & Drop Canvas + Selected Layer Inspector */}
        <div className="lg:col-span-7 space-y-4 lg:sticky lg:top-4">
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Move size={14} className="text-amber-500" />
                <span>แตะ/คลิกลากขยับชิ้นส่วนบนภาพได้เลย ({SIZES[sizeId].w}×{SIZES[sizeId].h})</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLayout(getDefaultLayout(sizeId))}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw size={12} /> รีเซ็ตตำแหน่ง
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95"
                >
                  <Download size={14} /> บันทึก PNG
                </button>
              </div>
            </div>

            {/* Interactive Canvas */}
            <div className="w-full rounded-2xl overflow-hidden border-2 border-slate-200 bg-slate-100 flex items-center justify-center select-none">
              <canvas
                ref={canvasRef}
                onMouseDown={handlePointerDown}
                onMouseMove={handlePointerMove}
                onMouseUp={handlePointerUp}
                onMouseLeave={handlePointerUp}
                onTouchStart={handlePointerDown}
                onTouchMove={handlePointerMove}
                onTouchEnd={handlePointerUp}
                className="w-full h-auto max-h-[65vh] object-contain block cursor-grab active:cursor-grabbing touch-none"
              />
            </div>

            {/* Layer Quick Selector Bar */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {Object.entries(layout).map(([id, obj]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedLayerId(id)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                    selectedLayerId === id
                      ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                      : obj.visible
                      ? 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      : 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                  }`}
                >
                  <span>{obj.label}</span>
                </button>
              ))}
              {extraLayers.map((l, idx) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSelectedLayerId(l.id)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                    selectedLayerId === l.id
                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                      : 'bg-violet-50 text-violet-700 border-violet-200'
                  }`}
                >
                  {l.type === 'sticker' ? l.content : l.type === 'text' ? `ข้อความ ${idx + 1}` : `รูปเสริม ${idx + 1}`}
                </button>
              ))}
            </div>

            {/* Selected Layer Fine-Tuning Bar */}
            {selectedObj && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-amber-900">
                    ปรับแต่งชิ้นที่เลือก: {isSelectedCore ? selectedObj.label : selectedObj.type === 'sticker' ? `สติกเกอร์ ${selectedObj.content}` : selectedObj.type === 'text' ? 'กล่องข้อความ' : 'รูปซ้อนทับ'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isSelectedCore ? (
                      <button
                        type="button"
                        onClick={() => updateSelectedLayer({ visible: !selectedObj.visible })}
                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-[10px] font-bold text-amber-800 flex items-center gap-1 cursor-pointer"
                      >
                        {selectedObj.visible ? <EyeOff size={12} /> : <Eye size={12} />}
                        <span>{selectedObj.visible ? 'ซ่อนชิ้นนี้' : 'แสดงชิ้นนี้'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setExtraLayers((prev) => prev.filter((l) => l.id !== selectedLayerId));
                          setSelectedLayerId('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={12} /> ลบชิ้นนี้
                      </button>
                    )}
                  </div>
                </div>

                {/* Extra Text Editor */}
                {!isSelectedCore && selectedObj.type === 'text' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={selectedObj.content}
                      onChange={(e) => updateSelectedLayer({ content: e.target.value })}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 text-xs font-bold"
                    />
                    <div className="flex items-center gap-1.5">
                      <label className="text-[10px] font-bold text-amber-900 flex items-center gap-1">
                        สีอักษร
                        <input type="color" value={selectedObj.color || '#ffffff'} onChange={(e) => updateSelectedLayer({ color: e.target.value })} className="w-6 h-6 rounded cursor-pointer" />
                      </label>
                      <label className="text-[10px] font-bold text-amber-900 flex items-center gap-1">
                        พื้นหลัง
                        <input type="color" value={selectedObj.bgColor === 'transparent' ? '#164A2C' : selectedObj.bgColor || '#164A2C'} onChange={(e) => updateSelectedLayer({ bgColor: e.target.value })} className="w-6 h-6 rounded cursor-pointer" />
                      </label>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-[11px] font-bold text-amber-900">
                  <label>
                    ขนาด ({Math.round((selectedObj.scale || 1) * 100)}%)
                    <input
                      type="range"
                      min="0.45"
                      max="1.75"
                      step="0.05"
                      value={selectedObj.scale || 1}
                      onChange={(e) => updateSelectedLayer({ scale: Number(e.target.value) })}
                      className="w-full accent-amber-600"
                    />
                  </label>
                  <label>
                    ความชัด ({Math.round((selectedObj.opacity ?? 1) * 100)}%)
                    <input
                      type="range"
                      min="0.25"
                      max="1"
                      step="0.05"
                      value={selectedObj.opacity ?? 1}
                      onChange={(e) => updateSelectedLayer({ opacity: Number(e.target.value) })}
                      className="w-full accent-amber-600"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Caption Box */}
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
