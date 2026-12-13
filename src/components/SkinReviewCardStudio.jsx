import React, { useState, useRef } from 'react';
import {
  X,
  Download,
  Copy,
  Check,
  Sparkles,
  EyeOff,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Sliders,
  Image as ImageIcon,
  Wand2,
  Palette,
  RefreshCw,
} from 'lucide-react';

const AI_REVIEW_HELPER_URL =
  'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiReviewCardHelper';

// 5 Curated Luxury Aesthetic Clinic Designer Templates (Korean / High-End Thai Dermatology style)
const CLINIC_TEMPLATES = {
  korean_ivory: {
    id: 'korean_ivory',
    name: 'คลินิกเกาหลี (Ivory)',
    swatch: ['#FAF8F5', '#EDE6DC', '#B89B72'],
    bgTop: '#FAF8F5',
    bgBottom: '#EFEAE2',
    surface: '#FFFFFF',
    borderColor: 'rgba(184, 155, 114, 0.35)',
    accent: '#9C7E54',
    textMain: '#1E1B18',
    textSub: '#6B6258',
    dividerColor: '#FFFFFF',
    badgeBeforeBg: 'rgba(30, 27, 24, 0.72)',
    badgeBeforeText: '#FAF8F5',
    badgeAfterBg: 'rgba(156, 126, 84, 0.90)',
    badgeAfterText: '#FFFFFF',
    chipBg: '#F6F1EA',
    chipBorder: '#E5DACB',
    chipText: '#5A4A36',
    isDark: false,
  },
  blush_champagne: {
    id: 'blush_champagne',
    name: 'โรสโกลด์แชมเปญ',
    swatch: ['#FDF8F6', '#F4E5E0', '#C48F7E'],
    bgTop: '#FDF8F6',
    bgBottom: '#F5E7E2',
    surface: '#FFFFFF',
    borderColor: 'rgba(196, 143, 126, 0.4)',
    accent: '#B57B68',
    textMain: '#2A1D19',
    textSub: '#7B6058',
    dividerColor: '#FFFFFF',
    badgeBeforeBg: 'rgba(42, 29, 25, 0.70)',
    badgeBeforeText: '#FDF8F6',
    badgeAfterBg: 'rgba(181, 123, 104, 0.92)',
    badgeAfterText: '#FFFFFF',
    chipBg: '#FBF1EE',
    chipBorder: '#EED6CE',
    chipText: '#7D4F40',
    isDark: false,
  },
  iris_mint: {
    id: 'iris_mint',
    name: 'ไอริส ขาว-มิ้นต์',
    swatch: ['#FFFFFF', '#E6F5F2', '#0F766E'],
    bgTop: '#FFFFFF',
    bgBottom: '#E9F6F4',
    surface: '#FFFFFF',
    borderColor: 'rgba(15, 118, 110, 0.25)',
    accent: '#0F766E',
    textMain: '#0F172A',
    textSub: '#475569',
    dividerColor: '#FFFFFF',
    badgeBeforeBg: 'rgba(15, 23, 42, 0.72)',
    badgeBeforeText: '#F8FAFC',
    badgeAfterBg: 'rgba(15, 118, 110, 0.92)',
    badgeAfterText: '#FFFFFF',
    chipBg: '#F0FDFA',
    chipBorder: '#99F6E4',
    chipText: '#0F766E',
    isDark: false,
  },
  editorial_magazine: {
    id: 'editorial_magazine',
    name: 'นิตยสาร Editorial',
    swatch: ['#FFFFFF', '#F4F4F5', '#18181B'],
    bgTop: '#FFFFFF',
    bgBottom: '#F4F4F5',
    surface: '#FFFFFF',
    borderColor: 'rgba(24, 24, 27, 0.22)',
    accent: '#18181B',
    textMain: '#18181B',
    textSub: '#52525B',
    dividerColor: '#FFFFFF',
    badgeBeforeBg: 'rgba(24, 24, 27, 0.78)',
    badgeBeforeText: '#FFFFFF',
    badgeAfterBg: 'rgba(13, 148, 136, 0.92)',
    badgeAfterText: '#FFFFFF',
    chipBg: '#F4F4F5',
    chipBorder: '#E4E4E7',
    chipText: '#27272A',
    isDark: false,
  },
  velvet_gold: {
    id: 'velvet_gold',
    name: 'พรีเมียม ดำ-ทอง',
    swatch: ['#121418', '#1C2028', '#D4B072'],
    bgTop: '#121418',
    bgBottom: '#1C2028',
    surface: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(212, 176, 114, 0.42)',
    accent: '#D4B072',
    textMain: '#F8F5F0',
    textSub: '#B8B2A6',
    dividerColor: '#121418',
    badgeBeforeBg: 'rgba(18, 20, 24, 0.80)',
    badgeBeforeText: '#E2D8C7',
    badgeAfterBg: 'rgba(212, 176, 114, 0.92)',
    badgeAfterText: '#121418',
    chipBg: 'rgba(212, 176, 114, 0.14)',
    chipBorder: 'rgba(212, 176, 114, 0.38)',
    chipText: '#EED6A4',
    isDark: true,
  },
};

const TEMPLATE_KEYS = Object.keys(CLINIC_TEMPLATES);

const LAYOUT_STYLES = [
  { id: 'seamless', label: 'ไร้ขอบเกาหลี (แนะนำ)' },
  { id: 'framed_card', label: 'การ์ดขอบมนมีเงา' },
  { id: 'polaroid', label: 'โพลารอยด์คลินิก' },
];

const MASK_STYLES = [
  { id: 'blur', label: 'เบลอเนียน (Blur)' },
  { id: 'brand', label: 'แถบคาดตา IRIS' },
  { id: 'glasses', label: 'แว่นกันแดดสมจริง' },
  { id: 'dark', label: 'แถบดำเรียบ' },
];

const CAPTION_TONES = [
  { id: 'clinic', label: 'คลินิกน่าเชื่อถือ' },
  { id: 'friendly', label: 'รีวิวเป็นกันเอง' },
  { id: 'tiktok', label: 'สั้นกระชับ TikTok' },
];

const pickBestTemplateForCase = (categoryLabel = '', courseName = '') => {
  const s = `${categoryLabel} ${courseName}`.toLowerCase();
  if (s.includes('ฝ้า') || s.includes('กระ') || s.includes('หน้าใส') || s.includes('บำรุง')) {
    return 'blush_champagne';
  }
  if (s.includes('ipl') || s.includes('เลเซอร์') || s.includes('ไฝ')) {
    return 'velvet_gold';
  }
  if (s.includes('สิว')) {
    return 'iris_mint';
  }
  return 'korean_ivory';
};

const loadImageForCanvas = (src) =>
  new Promise((resolve, reject) => {
    if (!src) return reject(new Error('Missing image source'));
    const tryLoad = (url, onFail) => {
      const img = new Image();
      if (!url.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = (err) => {
        if (onFail) onFail(err);
        else reject(err);
      };
      img.src = url;
    };

    if (src.startsWith('data:') || src.startsWith('blob:')) {
      tryLoad(src);
      return;
    }

    tryLoad(src, () => {
      const proxiedUrl = `${AI_REVIEW_HELPER_URL}?proxyImage=${encodeURIComponent(src)}`;
      tryLoad(proxiedUrl);
    });
  });

const drawRoundedRect = (ctx, x, y, w, h, r) => {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
};

const drawCoverImage = (ctx, img, x, y, w, h) => {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  if (imgRatio > boxRatio) {
    drawH = h;
    drawW = drawH * imgRatio;
  } else {
    drawW = w;
    drawH = drawW / imgRatio;
  }
  const dx = x + (w - drawW) / 2;
  const dy = y + (h - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
};

const drawVectorSunglassesOnCanvas = (ctx, barW) => {
  const w = barW;
  const h = barW * 0.34;
  const lensW = w * 0.41;
  const lensH = h * 0.86;
  const gap = w * 0.08;
  const leftX = -gap / 2 - lensW;
  const rightX = gap / 2;
  const topY = -lensH / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = Math.max(8, w * 0.06);
  ctx.shadowOffsetY = Math.max(4, h * 0.14);

  ctx.strokeStyle = 'rgba(20, 20, 24, 0.88)';
  ctx.lineWidth = Math.max(3, h * 0.1);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(leftX, topY + lensH * 0.24);
  ctx.lineTo(leftX - w * 0.06, topY + lensH * 0.18);
  ctx.moveTo(rightX + lensW, topY + lensH * 0.24);
  ctx.lineTo(rightX + lensW + w * 0.06, topY + lensH * 0.18);
  ctx.stroke();

  ctx.strokeStyle = '#e5c17b';
  ctx.lineWidth = Math.max(3, h * 0.09);
  ctx.beginPath();
  ctx.moveTo(leftX + lensW - 2, topY + lensH * 0.28);
  ctx.quadraticCurveTo(0, topY + lensH * 0.08, rightX + 2, topY + lensH * 0.28);
  ctx.stroke();

  const drawSingleLens = (lx, isLeft) => {
    ctx.save();
    ctx.beginPath();
    if (isLeft) {
      ctx.moveTo(lx + lensW * 0.08, topY + lensH * 0.06);
      ctx.quadraticCurveTo(lx + lensW * 0.52, topY - lensH * 0.04, lx + lensW * 0.96, topY + lensH * 0.16);
      ctx.quadraticCurveTo(lx + lensW * 1.03, topY + lensH * 0.62, lx + lensW * 0.78, topY + lensH * 0.94);
      ctx.quadraticCurveTo(lx + lensW * 0.42, topY + lensH * 1.06, lx + lensW * 0.14, topY + lensH * 0.82);
      ctx.quadraticCurveTo(lx - lensW * 0.04, topY + lensH * 0.44, lx + lensW * 0.08, topY + lensH * 0.06);
    } else {
      ctx.moveTo(lx + lensW * 0.04, topY + lensH * 0.16);
      ctx.quadraticCurveTo(lx + lensW * 0.48, topY - lensH * 0.04, lx + lensW * 0.92, topY + lensH * 0.06);
      ctx.quadraticCurveTo(lx + lensW * 1.04, topY + lensH * 0.44, lx + lensW * 0.86, topY + lensH * 0.82);
      ctx.quadraticCurveTo(lx + lensW * 0.58, topY + lensH * 1.06, lx + lensW * 0.22, topY + lensH * 0.94);
      ctx.quadraticCurveTo(lx - lensW * 0.03, topY + lensH * 0.62, lx + lensW * 0.04, topY + lensH * 0.16);
    }
    ctx.closePath();

    const lensGrad = ctx.createLinearGradient(lx, topY, lx + lensW, topY + lensH);
    lensGrad.addColorStop(0, '#1e293b');
    lensGrad.addColorStop(0.45, '#090d16');
    lensGrad.addColorStop(1, '#18181b');
    ctx.fillStyle = lensGrad;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(229, 193, 123, 0.72)';
    ctx.lineWidth = Math.max(2.2, h * 0.055);
    ctx.stroke();

    ctx.clip();
    const sheenGrad = ctx.createLinearGradient(lx, topY, lx + lensW * 0.7, topY + lensH * 0.7);
    sheenGrad.addColorStop(0, 'rgba(255,255,255,0.28)');
    sheenGrad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    sheenGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheenGrad;
    ctx.beginPath();
    ctx.moveTo(lx + lensW * 0.12, topY);
    ctx.lineTo(lx + lensW * 0.5, topY);
    ctx.lineTo(lx + lensW * 0.22, topY + lensH);
    ctx.lineTo(lx - lensW * 0.08, topY + lensH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawSingleLens(leftX, true);
  drawSingleLens(rightX, false);
  ctx.restore();
};

const drawEyeMaskOnCanvas = (ctx, boxX, boxY, boxW, boxH, maskCfg, styleId) => {
  if (!maskCfg?.enabled) return;
  const cx = boxX + (boxW * maskCfg.x) / 100;
  const cy = boxY + (boxH * maskCfg.y) / 100;
  const barW = (boxW * maskCfg.width) / 100;
  const barH = Math.max(22, barW * 0.24);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(((maskCfg.rotate || 0) * Math.PI) / 180);

  if (styleId === 'glasses') {
    drawVectorSunglassesOnCanvas(ctx, barW * 1.15);
  } else if (styleId === 'blur') {
    ctx.save();
    ctx.filter = 'blur(12px)';
    drawRoundedRect(ctx, -barW / 2, -barH * 0.65, barW, barH * 1.3, barH * 0.65);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
    ctx.fill();
    ctx.restore();
    drawRoundedRect(ctx, -barW / 2, -barH * 0.48, barW, barH * 0.96, barH * 0.48);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fill();
  } else {
    drawRoundedRect(ctx, -barW / 2, -barH / 2, barW, barH, barH * 0.45);
    if (styleId === 'dark') {
      ctx.fillStyle = 'rgba(15,23,42,0.92)';
      ctx.fill();
    } else {
      ctx.fillStyle = '#0f766e';
      ctx.fill();
      ctx.strokeStyle = 'rgba(212,176,114,0.75)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#faf8f5';
      ctx.font = `600 ${Math.max(13, Math.round(barH * 0.44))}px "Prompt", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IRIS CLINIC', 0, 1);
    }
  }
  ctx.restore();
};

export default function SkinReviewCardStudio({
  review,
  categoryLabel = 'รีวิวผิวหน้า',
  onClose,
  onMarkPublished,
  showToast,
}) {
  const [aspect, setAspect] = useState('square'); // 'square' (1:1) | 'story' (9:16)
  const [templateId, setTemplateId] = useState(() =>
    pickBestTemplateForCase(categoryLabel, review?.courseName)
  );
  const [layoutStyle, setLayoutStyle] = useState('seamless'); // 'seamless' | 'framed_card' | 'polaroid'
  const [swapped, setSwapped] = useState(false);

  const [headline, setHeadline] = useState(
    review?.headline || 'ผลลัพธ์ความเปลี่ยนแปลงหลังดูแลผิว'
  );
  const [courseLabel, setCourseLabel] = useState(
    review?.courseName || 'โปรแกรมดูแลผิวหน้า'
  );
  const [sessionLabel, setSessionLabel] = useState(
    review?.sessionLabel || 'หลังทำครั้งที่ 1'
  );
  const [branchLabel, setBranchLabel] = useState(
    review?.branch ? `สาขา${String(review.branch).replace(/^สาขา/, '')}` : 'สาขาเฉวง • ละไม'
  );

  // AI-generated highlights, summary & 3-tone captions
  const [highlights, setHighlights] = useState([]);
  const [aiSkinSummary, setAiSkinSummary] = useState('');
  const [aiCaptions, setAiCaptions] = useState(null);
  const [selectedTone, setSelectedTone] = useState('clinic');
  const [isAiGenerating, setIsAiGenerating] = useState(false);

  // PDPA Eye Masks (default to natural feathered blur!)
  const [maskStyle, setMaskStyle] = useState('blur');
  const [beforeMask, setBeforeMask] = useState({
    enabled: true,
    x: 50,
    y: 42,
    width: 48,
    rotate: 0,
  });
  const [afterMask, setAfterMask] = useState({
    enabled: true,
    x: 50,
    y: 42,
    width: 48,
    rotate: 0,
  });

  const [isExporting, setIsExporting] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const previewContainerRef = useRef(null);

  if (!review) return null;

  const beforeSrc = swapped ? review.afterPhoto : review.beforePhoto;
  const afterSrc = swapped ? review.beforePhoto : review.afterPhoto;
  const tpl = CLINIC_TEMPLATES[templateId] || CLINIC_TEMPLATES.korean_ivory;

  const defaultCaption = [
    `✨ รีวิวจริงจากลูกค้า Iris Clinic (${categoryLabel}) ✨`,
    headline ? `💬 ${headline}` : '',
    `💎 โปรแกรม: ${courseLabel}`,
    sessionLabel ? `🗓️ ผลลัพธ์: ${sessionLabel}` : '',
    highlights.length > 0 ? `✅ ${highlights.join(' • ')}` : '',
    review.notes ? `📝 ${review.notes}` : '',
    `📍 ${branchLabel} • ปรึกษาปัญหาผิวฟรี ทักแชทได้เลยค่ะ`,
    `#IrisClinic #รีวิวผิวหน้า #${String(categoryLabel).replace(/[\s/]+/g, '')} #คลินิกความงามสมุย`,
  ]
    .filter(Boolean)
    .join('\n');

  const activeCaption =
    aiCaptions && aiCaptions[selectedTone] ? aiCaptions[selectedTone] : defaultCaption;

  const handleAiAutoGenerate = async () => {
    if (!beforeSrc || !afterSrc) {
      if (showToast) showToast('ต้องมีทั้งรูป Before และ After เพื่อใช้ AI วิเคราะห์', 'error');
      return;
    }
    setIsAiGenerating(true);
    try {
      const resp = await fetch(AI_REVIEW_HELPER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'full',
          beforeImage: beforeSrc,
          afterImage: afterSrc,
          courseName: courseLabel,
          sessionLabel,
          categoryLabel,
          branchLabel,
          notes: review.notes || '',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'AI ไม่สามารถวิเคราะห์ภาพได้ในขณะนี้');
      }

      if (data.headline) setHeadline(data.headline);
      if (Array.isArray(data.highlights)) setHighlights(data.highlights.slice(0, 3));

      // Map AI recommendation cleanly onto our curated luxury clinic templates (never clashing raw hex!)
      const bestTpl = pickBestTemplateForCase(categoryLabel, courseLabel);
      setTemplateId(bestTpl);

      if (data.beforeEyes) {
        setBeforeMask((prev) => ({
          ...prev,
          enabled: Boolean(data.beforeEyes.detected),
          x: data.beforeEyes.x ?? prev.x,
          y: data.beforeEyes.y ?? prev.y,
          width: data.beforeEyes.width ?? prev.width,
        }));
      }
      if (data.afterEyes) {
        setAfterMask((prev) => ({
          ...prev,
          enabled: Boolean(data.afterEyes.detected),
          x: data.afterEyes.x ?? prev.x,
          y: data.afterEyes.y ?? prev.y,
          width: data.afterEyes.width ?? prev.width,
        }));
      }
      if (data.captions) setAiCaptions(data.captions);
      if (data.skinSummary) setAiSkinSummary(data.skinSummary);

      if (showToast) {
        showToast(
          `✨ AI วิเคราะห์ผิว + เลือกกรอบ "${CLINIC_TEMPLATES[bestTpl].name}" + สร้างแคปชั่น 3 โทนเสร็จแล้ว!`
        );
      }
    } catch (err) {
      console.error('AI review helper error:', err);
      if (showToast) showToast(err.message || 'AI ประมวลผลไม่สำเร็จ', 'error');
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleCycleTemplate = () => {
    const curIdx = TEMPLATE_KEYS.indexOf(templateId);
    const nextId = TEMPLATE_KEYS[(curIdx + 1) % TEMPLATE_KEYS.length];
    setTemplateId(nextId);
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(activeCaption);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeCaption;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCaption(true);
    if (showToast) showToast('คัดลอกแคปชั่นพร้อมแฮชแท็กเรียบร้อยแล้ว!');
    setTimeout(() => setCopiedCaption(false), 2200);
  };

  const handleExportPng = async () => {
    if (!beforeSrc || !afterSrc) {
      if (showToast) showToast('ต้องมีทั้งรูป Before และ After ก่อนดาวน์โหลดการ์ดรีวิว', 'error');
      return;
    }
    setIsExporting(true);
    try {
      // Wait for Google Fonts (Prompt & Cormorant Garamond) to be ready for crisp Canvas typography
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const W = 1080;
      const H = aspect === 'story' ? 1920 : 1080;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      // 1. Clean Luxury Studio Gradient Background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, tpl.bgTop);
      bgGrad.addColorStop(1, tpl.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle ultra-thin luxury inset border (Editorial feel, no gaudy thick lines)
      ctx.save();
      ctx.strokeStyle = tpl.borderColor;
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 26, 26, W - 52, H - 52, 24);
      ctx.stroke();
      ctx.restore();

      // 2. Refined Editorial Brand Header
      const headerTop = aspect === 'story' ? 110 : 72;
      ctx.fillStyle = tpl.accent;
      ctx.font = '700 26px "Cormorant Garamond", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('I R I S   C L I N I C   •   R E A L   R E V I E W', W / 2, headerTop);

      // Thin accent hairline under brand name
      ctx.save();
      ctx.strokeStyle = tpl.borderColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 90, headerTop + 16);
      ctx.lineTo(W / 2 + 90, headerTop + 16);
      ctx.stroke();
      ctx.restore();

      // Main Thai Headline in Prompt font
      ctx.fillStyle = tpl.textMain;
      ctx.font = `700 ${aspect === 'story' ? 46 : 38}px "Prompt", sans-serif`;
      const trimmedHeadline = headline.length > 34 ? `${headline.slice(0, 33)}…` : headline;
      ctx.fillText(trimmedHeadline, W / 2, headerTop + (aspect === 'story' ? 84 : 66));

      // Subhead: Program + Session
      ctx.fillStyle = tpl.textSub;
      ctx.font = `500 ${aspect === 'story' ? 28 : 23}px "Prompt", sans-serif`;
      ctx.fillText(
        `${courseLabel}  |  ${sessionLabel}`,
        W / 2,
        headerTop + (aspect === 'story' ? 132 : 104)
      );

      // 3. Load Before & After images
      const [imgBefore, imgAfter] = await Promise.all([
        loadImageForCanvas(beforeSrc),
        loadImageForCanvas(afterSrc),
      ]);

      // 4. Photo Comparison Area
      const hasHighlights = highlights.filter(Boolean).length > 0;
      const padX = layoutStyle === 'seamless' ? 48 : 56;
      const topStart = aspect === 'story' ? 295 : 206;
      const totalW = W - padX * 2;
      const totalH =
        aspect === 'story'
          ? hasHighlights
            ? 1240
            : 1330
          : hasHighlights
          ? 605
          : 668;

      if (layoutStyle === 'seamless') {
        // Seamless Korean Clinic Split Card (single clean rounded container with 3px hairline divider, NO clunky VS circle!)
        ctx.save();
        ctx.shadowColor = tpl.isDark ? 'rgba(0,0,0,0.45)' : 'rgba(30,27,24,0.12)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 12;
        drawRoundedRect(ctx, padX, topStart, totalW, totalH, 28);
        ctx.fillStyle = tpl.surface;
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, padX, topStart, totalW, totalH, 28);
        ctx.clip();

        let bBox, aBox;
        if (aspect === 'story') {
          const halfH = totalH / 2;
          bBox = { x: padX, y: topStart, w: totalW, h: halfH };
          aBox = { x: padX, y: topStart + halfH, w: totalW, h: halfH };
        } else {
          const halfW = totalW / 2;
          bBox = { x: padX, y: topStart, w: halfW, h: totalH };
          aBox = { x: padX + halfW, y: topStart, w: halfW, h: totalH };
        }

        // Draw BEFORE clipped to bBox
        ctx.save();
        ctx.beginPath();
        ctx.rect(bBox.x, bBox.y, bBox.w, bBox.h);
        ctx.clip();
        drawCoverImage(ctx, imgBefore, bBox.x, bBox.y, bBox.w, bBox.h);
        drawEyeMaskOnCanvas(ctx, bBox.x, bBox.y, bBox.w, bBox.h, beforeMask, maskStyle);
        ctx.restore();

        // Draw AFTER clipped to aBox
        ctx.save();
        ctx.beginPath();
        ctx.rect(aBox.x, aBox.y, aBox.w, aBox.h);
        ctx.clip();
        drawCoverImage(ctx, imgAfter, aBox.x, aBox.y, aBox.w, aBox.h);
        drawEyeMaskOnCanvas(ctx, aBox.x, aBox.y, aBox.w, aBox.h, afterMask, maskStyle);
        ctx.restore();

        // Crisp 4px hairline divider
        ctx.fillStyle = tpl.dividerColor;
        if (aspect === 'story') {
          ctx.fillRect(padX, topStart + totalH / 2 - 2, totalW, 4);
        } else {
          ctx.fillRect(padX + totalW / 2 - 2, topStart, 4, totalH);
        }

        // Refined Frosted BEFORE / AFTER Pills
        const drawMinimalPill = (px, py, label, bg, fg) => {
          const pw = 148;
          const ph = 42;
          drawRoundedRect(ctx, px, py, pw, ph, 21);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.fillStyle = fg;
          ctx.font = '600 20px "Prompt", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, px + pw / 2, py + ph / 2 + 1);
        };

        drawMinimalPill(bBox.x + 22, bBox.y + bBox.h - 64, 'BEFORE', tpl.badgeBeforeBg, tpl.badgeBeforeText);
        drawMinimalPill(
          aBox.x + (aspect === 'story' ? 22 : aBox.w - 170),
          aBox.y + aBox.h - 64,
          'AFTER',
          tpl.badgeAfterBg,
          tpl.badgeAfterText
        );
        ctx.restore();
      } else {
        // Framed Card or Polaroid Layout
        const gap = 24;
        let bBox, aBox;
        if (aspect === 'story') {
          const boxH = (totalH - gap) / 2;
          bBox = { x: padX, y: topStart, w: totalW, h: boxH };
          aBox = { x: padX, y: topStart + boxH + gap, w: totalW, h: boxH };
        } else {
          const boxW = (totalW - gap) / 2;
          bBox = { x: padX, y: topStart, w: boxW, h: totalH };
          aBox = { x: padX + boxW + gap, y: topStart, w: boxW, h: totalH };
        }

        const drawCard = (img, box, label, bg, fg, maskCfg) => {
          const isPol = layoutStyle === 'polaroid';
          ctx.save();
          ctx.shadowColor = tpl.isDark ? 'rgba(0,0,0,0.4)' : 'rgba(30,27,24,0.12)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 10;
          drawRoundedRect(ctx, box.x, box.y, box.w, box.h, isPol ? 18 : 26);
          ctx.fillStyle = isPol ? '#FFFFFF' : tpl.surface;
          ctx.fill();
          ctx.restore();

          const pad = isPol ? 16 : 0;
          const btm = isPol ? 60 : 0;
          const ix = box.x + pad;
          const iy = box.y + pad;
          const iw = box.w - pad * 2;
          const ih = box.h - pad - btm;

          ctx.save();
          drawRoundedRect(ctx, ix, iy, iw, ih, isPol ? 10 : 26);
          ctx.clip();
          drawCoverImage(ctx, img, ix, iy, iw, ih);
          drawEyeMaskOnCanvas(ctx, ix, iy, iw, ih, maskCfg, maskStyle);

          if (!isPol) {
            const pw = 148;
            const ph = 42;
            drawRoundedRect(ctx, ix + 20, iy + ih - 62, pw, ph, 21);
            ctx.fillStyle = bg;
            ctx.fill();
            ctx.fillStyle = fg;
            ctx.font = '600 20px "Prompt", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, ix + 20 + pw / 2, iy + ih - 40);
          }
          ctx.restore();

          if (isPol) {
            ctx.save();
            ctx.fillStyle = label === 'AFTER' ? tpl.accent : '#52525B';
            ctx.font = '600 23px "Prompt", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              label === 'BEFORE' ? 'BEFORE  •  ก่อนทำ' : 'AFTER  •  หลังทำ',
              box.x + box.w / 2,
              box.y + box.h - btm / 2
            );
            ctx.restore();
          }
        };

        drawCard(imgBefore, bBox, 'BEFORE', tpl.badgeBeforeBg, tpl.badgeBeforeText, beforeMask);
        drawCard(imgAfter, aBox, 'AFTER', tpl.badgeAfterBg, tpl.badgeAfterText, afterMask);
      }

      // 5. Refined Result Highlight Pills
      if (hasHighlights) {
        const chipY = topStart + totalH + (aspect === 'story' ? 42 : 34);
        const chipH = 48;
        const chipGap = 14;
        ctx.font = '500 21px "Prompt", sans-serif';
        const activeChips = highlights.filter(Boolean).slice(0, 3);
        const widths = activeChips.map((txt) =>
          Math.min(310, Math.max(170, ctx.measureText(`✓  ${txt}`).width + 44))
        );
        const totalRowW = widths.reduce((a, b) => a + b, 0) + chipGap * (activeChips.length - 1);
        let curX = (W - totalRowW) / 2;

        activeChips.forEach((txt, idx) => {
          const cw = widths[idx];
          ctx.save();
          drawRoundedRect(ctx, curX, chipY, cw, chipH, 24);
          ctx.fillStyle = tpl.chipBg;
          ctx.fill();
          ctx.strokeStyle = tpl.chipBorder;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = tpl.chipText;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const shortTxt = txt.length > 22 ? `${txt.slice(0, 21)}…` : txt;
          ctx.fillText(`✓  ${shortTxt}`, curX + cw / 2, chipY + chipH / 2 + 1);
          ctx.restore();
          curX += cw + chipGap;
        });
      }

      // 6. Clean Luxury Footer
      const footerY = aspect === 'story' ? H - 140 : H - 90;
      ctx.fillStyle = tpl.textMain;
      ctx.font = `600 ${aspect === 'story' ? 28 : 23}px "Prompt", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(`Iris Clinic  •  ${branchLabel}`, W / 2, footerY);

      ctx.fillStyle = tpl.textSub;
      ctx.font = `400 ${aspect === 'story' ? 20 : 17}px "Prompt", sans-serif`;
      ctx.fillText(
        '*ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล  •  ภาพรีวิวได้รับอนุญาตจากลูกค้าแล้ว',
        W / 2,
        footerY + 34
      );

      // 7. Download PNG
      const dataUrl = canvas.toDataURL('image/png', 0.96);
      const a = document.createElement('a');
      a.href = dataUrl;
      const safeName = String(courseLabel || 'skin-review')
        .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]+/g, '_')
        .slice(0, 30);
      a.download = `IrisReview_${safeName}_${aspect}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      if (showToast) showToast('ดาวน์โหลดภาพการ์ดรีวิวสไตล์คลินิกพรีเมียมสำเร็จ!');
    } catch (err) {
      console.error('Export review card failed:', err);
      if (showToast) {
        showToast('ไม่สามารถส่งออกภาพได้ กรุณาลองใหม่อีกครั้ง', 'error');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const renderMaskOverlay = (maskCfg) => {
    if (!maskCfg.enabled) return null;
    return (
      <div
        className="absolute pointer-events-none select-none flex items-center justify-center transition-all duration-100"
        style={{
          left: `${maskCfg.x}%`,
          top: `${maskCfg.y}%`,
          width: `${maskStyle === 'glasses' ? Math.min(92, maskCfg.width * 1.15) : maskCfg.width}%`,
          transform: `translate(-50%, -50%) rotate(${maskCfg.rotate}deg)`,
        }}
      >
        {maskStyle === 'glasses' ? (
          <svg
            viewBox="0 0 220 76"
            className="w-full h-auto drop-shadow-[0_4px_6px_rgba(0,0,0,0.42)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="irisLensGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1e293b" />
                <stop offset="48%" stopColor="#090d16" />
                <stop offset="100%" stopColor="#18181b" />
              </linearGradient>
              <linearGradient id="irisLensSheen" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
                <stop offset="55%" stopColor="#ffffff" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M12 22 L2 18 M208 22 L218 18" stroke="#18181b" strokeWidth="4.5" strokeLinecap="round" />
            <path d="M98 24 Q110 11 122 24" fill="none" stroke="#e5c17b" strokeWidth="4" strokeLinecap="round" />
            <path
              d="M16 14 Q56 4 98 18 Q103 48 82 66 Q48 73 22 58 Q6 36 16 14 Z"
              fill="url(#irisLensGrad)"
              stroke="#e5c17b"
              strokeWidth="2.4"
            />
            <path d="M24 14 L52 12 L34 62 L18 54 Z" fill="url(#irisLensSheen)" />
            <path
              d="M122 18 Q164 4 204 14 Q214 36 198 58 Q172 73 138 66 Q117 48 122 18 Z"
              fill="url(#irisLensGrad)"
              stroke="#e5c17b"
              strokeWidth="2.4"
            />
            <path d="M132 16 L160 12 L144 62 L128 54 Z" fill="url(#irisLensSheen)" />
          </svg>
        ) : maskStyle === 'blur' ? (
          <div className="w-full h-7 sm:h-8 rounded-full bg-white/45 backdrop-blur-md shadow-[0_0_16px_rgba(255,255,255,0.65)] border border-white/40" />
        ) : (
          <div
            className={`w-full py-1 px-2 rounded-full text-center font-semibold text-[9px] sm:text-[10px] tracking-widest shadow-md ${
              maskStyle === 'dark'
                ? 'bg-slate-950/92 text-transparent'
                : 'bg-teal-700 text-amber-100 border border-amber-300/70'
            }`}
          >
            {maskStyle === 'brand' ? 'IRIS CLINIC' : '•'}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[210] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-5xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="px-5 py-4 bg-gradient-to-r from-teal-600 via-emerald-600 to-teal-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center">
              <Sparkles size={20} />
            </div>
            <div>
              <h3 className="font-black text-base sm:text-lg leading-tight">
                สตูดิโอสร้างการ์ดรีวิวผิวหน้าสไตล์คลินิกพรีเมียม
              </h3>
              <p className="text-xs text-teal-50">
                เทมเพลตคลินิกเกาหลีมินิมอล • AI วิเคราะห์ผิว & วางเบลอตาอัตโนมัติ • ส่งออก PNG คมชัด
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Main 2-column Workspace */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 sm:p-6">
          {/* LEFT: Live Luxury Clinic Card Preview */}
          <div className="lg:col-span-7 flex flex-col items-center justify-start bg-slate-100 rounded-3xl p-4 sm:p-6 border border-slate-200">
            <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setAspect('square')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    aspect === 'square'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  โพสต์ 1:1 (FB/IG)
                </button>
                <button
                  type="button"
                  onClick={() => setAspect('story')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    aspect === 'story'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  แนวตั้ง 9:16 (TikTok/Story)
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSwapped((prev) => !prev)}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <ArrowLeftRight size={14} className="text-teal-600" />
                <span>สลับรูป Before/After</span>
              </button>
            </div>

            {/* Live Studio Card Preview */}
            <div
              ref={previewContainerRef}
              className={`w-full rounded-[26px] shadow-xl overflow-hidden relative p-5 sm:p-6 flex flex-col justify-between transition-all ${
                aspect === 'story' ? 'max-w-[320px] aspect-[9/16]' : 'max-w-[470px] aspect-square'
              }`}
              style={{
                background: `linear-gradient(180deg, ${tpl.bgTop} 0%, ${tpl.bgBottom} 100%)`,
                color: tpl.textMain,
                fontFamily: '"Prompt", sans-serif',
              }}
            >
              {/* Subtle Hairline Editorial Border */}
              <div
                className="absolute inset-2.5 rounded-[18px] border pointer-events-none"
                style={{ borderColor: tpl.borderColor }}
              />

              {/* Editorial Header */}
              <div className="relative z-10 text-center space-y-1 shrink-0 pt-0.5">
                <div
                  className="text-[10px] sm:text-[11px] font-bold tracking-[0.26em] uppercase"
                  style={{
                    color: tpl.accent,
                    fontFamily: '"Cormorant Garamond", Georgia, serif',
                  }}
                >
                  IRIS CLINIC • REAL REVIEW
                </div>
                <div
                  className="w-12 h-px mx-auto"
                  style={{ backgroundColor: tpl.borderColor }}
                />
                <div className="font-bold text-sm sm:text-base leading-snug line-clamp-1 px-2 pt-0.5">
                  {headline}
                </div>
                <div
                  className="text-[10px] sm:text-[11px] font-medium truncate px-2"
                  style={{ color: tpl.textSub }}
                >
                  {courseLabel}  |  {sessionLabel}
                </div>
              </div>

              {/* Photo Area */}
              {layoutStyle === 'seamless' ? (
                <div
                  className={`relative z-10 my-3 flex-1 min-h-0 rounded-2xl overflow-hidden shadow-lg grid ${
                    aspect === 'story' ? 'grid-rows-2 grid-cols-1' : 'grid-cols-2'
                  }`}
                  style={{
                    gap: '2px',
                    backgroundColor: tpl.dividerColor,
                  }}
                >
                  {/* BEFORE */}
                  <div className="relative overflow-hidden bg-slate-200/50">
                    {beforeSrc ? (
                      <img src={beforeSrc} alt="Before" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs opacity-50">
                        ไม่มีรูป Before
                      </div>
                    )}
                    {renderMaskOverlay(beforeMask)}
                    <span
                      className="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[9px] font-semibold tracking-wider backdrop-blur-xs"
                      style={{ backgroundColor: tpl.badgeBeforeBg, color: tpl.badgeBeforeText }}
                    >
                      BEFORE
                    </span>
                  </div>

                  {/* AFTER */}
                  <div className="relative overflow-hidden bg-slate-200/50">
                    {afterSrc ? (
                      <img src={afterSrc} alt="After" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs opacity-50">
                        ไม่มีรูป After
                      </div>
                    )}
                    {renderMaskOverlay(afterMask)}
                    <span
                      className={`absolute bottom-2.5 ${aspect === 'story' ? 'left-2.5' : 'right-2.5'} px-2.5 py-0.5 rounded-full text-[9px] font-semibold tracking-wider backdrop-blur-xs`}
                      style={{ backgroundColor: tpl.badgeAfterBg, color: tpl.badgeAfterText }}
                    >
                      AFTER
                    </span>
                  </div>
                </div>
              ) : (
                <div
                  className={`relative z-10 my-3 flex-1 min-h-0 grid gap-2.5 ${
                    aspect === 'story' ? 'grid-rows-2 grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {[
                    { key: 'BEFORE', labelTh: 'BEFORE • ก่อนทำ', src: beforeSrc, mask: beforeMask, bg: tpl.badgeBeforeBg, fg: tpl.badgeBeforeText },
                    { key: 'AFTER', labelTh: 'AFTER • หลังทำ', src: afterSrc, mask: afterMask, bg: tpl.badgeAfterBg, fg: tpl.badgeAfterText },
                  ].map((item) => {
                    const isPol = layoutStyle === 'polaroid';
                    return (
                      <div
                        key={item.key}
                        className={`relative overflow-hidden flex flex-col shadow-md ${
                          isPol ? 'bg-white p-1.5 pb-6 rounded-xl' : 'rounded-2xl'
                        }`}
                      >
                        <div className={`relative flex-1 min-h-0 overflow-hidden bg-slate-200/40 ${isPol ? 'rounded-lg' : 'rounded-2xl'}`}>
                          {item.src ? (
                            <img src={item.src} alt={item.key} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs opacity-50">
                              <ImageIcon size={20} />
                            </div>
                          )}
                          {renderMaskOverlay(item.mask)}
                          {!isPol && (
                            <span
                              className="absolute bottom-2 left-2 px-2.5 py-0.5 rounded-full text-[9px] font-semibold tracking-wider backdrop-blur-xs"
                              style={{ backgroundColor: item.bg, color: item.fg }}
                            >
                              {item.key}
                            </span>
                          )}
                        </div>
                        {isPol && (
                          <div
                            className="absolute bottom-1 left-0 right-0 text-center text-[9px] font-semibold tracking-wide"
                            style={{ color: item.key === 'AFTER' ? tpl.accent : '#52525B' }}
                          >
                            {item.labelTh}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Refined Highlight Pills */}
              {highlights.filter(Boolean).length > 0 && (
                <div className="relative z-10 flex flex-wrap items-center justify-center gap-1.5 mb-1.5 shrink-0">
                  {highlights.filter(Boolean).slice(0, 3).map((h, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-medium border"
                      style={{
                        backgroundColor: tpl.chipBg,
                        borderColor: tpl.chipBorder,
                        color: tpl.chipText,
                      }}
                    >
                      ✓ {h}
                    </span>
                  ))}
                </div>
              )}

              {/* Clean Footer */}
              <div className="relative z-10 text-center shrink-0">
                <div className="text-[11px] font-semibold tracking-wide">
                  Iris Clinic  •  {branchLabel}
                </div>
                <div className="text-[8px] mt-0.5" style={{ color: tpl.textSub, opacity: 0.85 }}>
                  *ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล • ภาพรีวิวได้รับอนุญาตจากลูกค้าแล้ว
                </div>
              </div>
            </div>

            {aiSkinSummary && (
              <div className="w-full max-w-[470px] mt-3 p-3 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs text-indigo-900">
                <div className="font-black text-indigo-700 flex items-center gap-1 mb-0.5">
                  <Sparkles size={13} />
                  <span>สรุปผลวิเคราะห์จาก AI:</span>
                </div>
                <p className="leading-relaxed">{aiSkinSummary}</p>
              </div>
            )}
          </div>

          {/* RIGHT: Controls Panel */}
          <div className="lg:col-span-5 space-y-3.5">
            {/* ✨ AI Auto-Generate Hero Button */}
            <button
              type="button"
              onClick={handleAiAutoGenerate}
              disabled={isAiGenerating || !beforeSrc || !afterSrc}
              className="w-full py-3.5 px-4 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 hover:from-violet-700 hover:via-indigo-700 hover:to-purple-700 disabled:opacity-50 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/30 active:scale-[0.98] transition-all cursor-pointer"
            >
              {isAiGenerating ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>AI กำลังวิเคราะห์ผิว & จัดกรอบ...</span>
                </>
              ) : (
                <>
                  <Wand2 size={18} />
                  <span>✨ ให้ AI วิเคราะห์ผิว + เขียนพาดหัว & แคปชั่น</span>
                </>
              )}
            </button>

            {/* 🎨 Curated Luxury Clinic Templates */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Palette size={14} className="text-teal-600" />
                  <span>เทมเพลตคลินิกพรีเมียม</span>
                </div>
                <button
                  type="button"
                  onClick={handleCycleTemplate}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={11} />
                  <span>สลับโทน</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {Object.values(CLINIC_TEMPLATES).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplateId(t.id)}
                    className={`p-2 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      templateId === t.id
                        ? 'border-teal-600 bg-teal-50/70 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1">
                      {t.swatch.map((hex, i) => (
                        <span
                          key={i}
                          className="w-3.5 h-3.5 rounded-full border border-slate-300/80"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <div className="text-[10px] font-bold text-slate-800 truncate">{t.name}</div>
                  </button>
                ))}
              </div>

              {/* Layout Style */}
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {LAYOUT_STYLES.map((ls) => (
                  <button
                    key={ls.id}
                    type="button"
                    onClick={() => setLayoutStyle(ls.id)}
                    className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                      layoutStyle === ls.id
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300'
                    }`}
                  >
                    {ls.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Text & Highlights Controls */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Sliders size={14} className="text-teal-600" />
                <span>ข้อความและจุดเด่นบนภาพรีวิว</span>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">พาดหัวรีวิว</label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">โปรแกรม/คอร์ส</label>
                  <input
                    type="text"
                    value={courseLabel}
                    onChange={(e) => setCourseLabel(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">จำนวนครั้ง / ระยะเวลา</label>
                  <input
                    type="text"
                    value={sessionLabel}
                    onChange={(e) => setSessionLabel(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  จุดเด่นบนการ์ด (คั่นด้วยลูกน้ำ , สูงสุด 3 ข้อ)
                </label>
                <input
                  type="text"
                  value={highlights.join(', ')}
                  onChange={(e) =>
                    setHighlights(
                      e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 3)
                    )
                  }
                  placeholder="เช่น รอยแดงจางลง, ผิวเรียบเนียนขึ้น, สิวยุบไว"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                />
              </div>
            </div>

            {/* PDPA Eye Mask Controls */}
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                  <EyeOff size={14} className="text-amber-600" />
                  <span>ปิดตา PDPA</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={beforeMask.enabled}
                      onChange={(e) =>
                        setBeforeMask((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="rounded text-teal-600"
                    />
                    <span>Before</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={afterMask.enabled}
                      onChange={(e) =>
                        setAfterMask((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="rounded text-teal-600"
                    />
                    <span>After</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {MASK_STYLES.map((ms) => (
                  <button
                    key={ms.id}
                    type="button"
                    onClick={() => setMaskStyle(ms.id)}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                      maskStyle === ms.id
                        ? 'bg-amber-500 text-white border-amber-600'
                        : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/50'
                    }`}
                  >
                    {ms.label}
                  </button>
                ))}
              </div>

              {beforeMask.enabled && (
                <div className="bg-white/90 rounded-xl p-2 border border-amber-200/80 space-y-1">
                  <div className="text-[10px] font-black text-slate-600">ตำแหน่งปิดตา: ภาพ BEFORE</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <label className="flex flex-col">
                      <span className="text-slate-500">ขึ้น-ลง ({beforeMask.y}%)</span>
                      <input type="range" min="15" max="85" value={beforeMask.y} onChange={(e) => setBeforeMask((p) => ({ ...p, y: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">ซ้าย-ขวา ({beforeMask.x}%)</span>
                      <input type="range" min="15" max="85" value={beforeMask.x} onChange={(e) => setBeforeMask((p) => ({ ...p, x: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">ขนาด ({beforeMask.width}%)</span>
                      <input type="range" min="25" max="85" value={beforeMask.width} onChange={(e) => setBeforeMask((p) => ({ ...p, width: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">เอียง ({beforeMask.rotate}°)</span>
                      <input type="range" min="-25" max="25" value={beforeMask.rotate} onChange={(e) => setBeforeMask((p) => ({ ...p, rotate: Number(e.target.value) }))} />
                    </label>
                  </div>
                </div>
              )}

              {afterMask.enabled && (
                <div className="bg-white/90 rounded-xl p-2 border border-amber-200/80 space-y-1">
                  <div className="text-[10px] font-black text-slate-600">ตำแหน่งปิดตา: ภาพ AFTER</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <label className="flex flex-col">
                      <span className="text-slate-500">ขึ้น-ลง ({afterMask.y}%)</span>
                      <input type="range" min="15" max="85" value={afterMask.y} onChange={(e) => setAfterMask((p) => ({ ...p, y: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">ซ้าย-ขวา ({afterMask.x}%)</span>
                      <input type="range" min="15" max="85" value={afterMask.x} onChange={(e) => setAfterMask((p) => ({ ...p, x: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">ขนาด ({afterMask.width}%)</span>
                      <input type="range" min="25" max="85" value={afterMask.width} onChange={(e) => setAfterMask((p) => ({ ...p, width: Number(e.target.value) }))} />
                    </label>
                    <label className="flex flex-col">
                      <span className="text-slate-500">เอียง ({afterMask.rotate}°)</span>
                      <input type="range" min="-25" max="25" value={afterMask.rotate} onChange={(e) => setAfterMask((p) => ({ ...p, rotate: Number(e.target.value) }))} />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* 3-Tone AI Caption Selector */}
            {aiCaptions && (
              <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3 space-y-2">
                <div className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                  <Sparkles size={13} className="text-indigo-600" />
                  <span>แคปชั่นจาก AI (เลือกโทนที่ต้องการ)</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CAPTION_TONES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTone(t.id)}
                      className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                        selectedTone === t.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-100/50'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={4}
                  value={activeCaption}
                  onChange={(e) =>
                    setAiCaptions((prev) => ({
                      ...(prev || {}),
                      [selectedTone]: e.target.value,
                    }))
                  }
                  className="w-full p-2.5 bg-white border border-indigo-200 rounded-xl text-[11px] text-slate-700 leading-relaxed focus:outline-none focus:border-indigo-400"
                />
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleExportPng}
                disabled={isExporting || !beforeSrc || !afterSrc}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 disabled:opacity-50 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-500/25 active:scale-[0.98] transition-all cursor-pointer"
              >
                {isExporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                <span>
                  {isExporting
                    ? 'กำลังสร้างไฟล์ภาพ...'
                    : `ดาวน์โหลดภาพรีวิวพร้อมโพสต์ (${aspect === 'story' ? '9:16' : '1:1'} PNG)`}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyCaption}
                  className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                >
                  {copiedCaption ? (
                    <>
                      <Check size={14} className="text-emerald-600" />
                      <span className="text-emerald-700">คัดลอกแคปชั่นแล้ว</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>คัดลอกแคปชั่นโพสต์</span>
                    </>
                  )}
                </button>

                {onMarkPublished && review.id && (
                  <button
                    type="button"
                    onClick={() => onMarkPublished(review)}
                    className="py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <CheckCircle2 size={14} />
                    <span>
                      {review.status === 'published' ? 'โพสต์ลงเพจแล้ว ✓' : 'ทำเครื่องหมาย "โพสต์แล้ว"'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
