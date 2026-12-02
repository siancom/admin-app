import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Sparkles, X, Heart } from 'lucide-react';
import { getLocalYYYYMMDD } from '../utils/parse';

const THEME_STYLES = {
  motivation: {
    label: 'พลังใจ & ความมุ่งมั่น',
    emoji: '🔥',
    cardBg: 'from-amber-50 via-orange-50/70 to-rose-50/60 border-amber-200/80',
    modalHeader: 'from-amber-500 via-orange-500 to-rose-500',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    accent: 'text-orange-600',
  },
  service: {
    label: 'ใจบริการ & รอยยิ้ม',
    emoji: '💖',
    cardBg: 'from-rose-50 via-pink-50/70 to-fuchsia-50/50 border-rose-200/80',
    modalHeader: 'from-rose-500 via-pink-500 to-fuchsia-500',
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    accent: 'text-rose-600',
  },
  growth: {
    label: 'เติบโต & พัฒนาตัวเอง',
    emoji: '🌱',
    cardBg: 'from-emerald-50 via-teal-50/70 to-cyan-50/50 border-emerald-200/80',
    modalHeader: 'from-emerald-500 via-teal-500 to-cyan-600',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    accent: 'text-emerald-600',
  },
  teamwork: {
    label: 'ทีมเวิร์ค & มิตรภาพ',
    emoji: '🤝',
    cardBg: 'from-indigo-50 via-blue-50/70 to-sky-50/50 border-indigo-200/80',
    modalHeader: 'from-indigo-500 via-blue-500 to-sky-500',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    accent: 'text-indigo-600',
  },
  mindfulness: {
    label: 'ข้อคิด & พลังบวก',
    emoji: '🧘',
    cardBg: 'from-violet-50 via-purple-50/70 to-indigo-50/50 border-violet-200/80',
    modalHeader: 'from-violet-500 via-purple-500 to-indigo-600',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    accent: 'text-violet-600',
  },
  cheerful: {
    label: 'อารมณ์ดี & เติมรอยยิ้ม',
    emoji: '☀️',
    cardBg: 'from-sky-50 via-cyan-50/70 to-amber-50/50 border-sky-200/80',
    modalHeader: 'from-sky-500 via-cyan-500 to-teal-500',
    badge: 'bg-sky-100 text-sky-800 border-sky-200',
    accent: 'text-sky-600',
  },
};

const QUOTES = [
  // 💪 พลังใจ & ความมุ่งมั่น
  { theme: 'motivation', text: 'ความสำเร็จไม่ได้เกิดจากก้าวที่ใหญ่ที่สุด แต่เกิดจากก้าวเล็กๆ ที่เราตั้งใจทำในทุกๆ วัน', sub: 'เริ่มวันใหม่ด้วยใจที่พร้อมลุยนะ!' },
  { theme: 'motivation', text: 'ทุกความพยายามที่ใส่ใจลงไปในวันนี้ คือรากฐานของความภูมิใจในวันพรุ่งนี้', sub: 'ทำวันนี้ให้ดีที่สุดในแบบของเรา' },
  { theme: 'motivation', text: 'งานที่ยากที่สุด มักมอบประสบการณ์ที่มีค่าที่สุดให้เราเสมอ', sub: 'เชื่อมั่นในความสามารถของตัวเองนะ' },
  { theme: 'motivation', text: 'ไม่ต้องสมบูรณ์แบบตั้งแต่วินาทีแรก แค่ตั้งใจทำให้ดีกว่าเมื่อวานวันละนิดก็เก่งมากแล้ว', sub: 'ก้าวเล็กๆ ก็นับเป็นความสำเร็จ' },
  { theme: 'motivation', text: 'ความเหนื่อยล้าจะผ่านไป แต่ความภาคภูมิใจในผลงานจะอยู่กับเราตลอดไป', sub: 'สู้ๆ นะวันนี้!' },
  { theme: 'motivation', text: 'โอกาสดีๆ มักวิ่งเข้าหาคนที่ตั้งใจทำหน้าที่ตรงหน้าให้ดีที่สุดเสมอ', sub: 'ทุกชั่วโมงที่ตั้งใจมีความหมาย' },
  { theme: 'motivation', text: 'วินัยคือสะพานที่เชื่อมระหว่างความฝันกับความสำเร็จเข้าด้วยกัน', sub: 'ภูมิใจในความสม่ำเสมอของตัวเอง' },
  { theme: 'motivation', text: 'ไม่มีใครเก่งมาตั้งแต่เกิด ทุกคนที่เก่งในวันนี้ล้วนเคยเริ่มจากคำว่า "ลองทำดู"', sub: 'พร้อมเรียนรู้และลงมือทำ!' },
  { theme: 'motivation', text: 'วันที่เราตั้งใจทำงานอย่างเต็มที่ คือวันที่เรากำลังสร้างอนาคตที่ดีให้ตัวเอง', sub: 'เป็นกำลังใจให้ตลอดทั้งวัน' },
  { theme: 'motivation', text: 'อย่ากลัวที่จะก้าวช้า แต่จงภูมิใจที่เรายังไม่หยุดเดิน', sub: 'ไปต่อด้วยรอยยิ้มนะ' },

  // 💖 ใจบริการ & รอยยิ้ม
  { theme: 'service', text: 'รอยยิ้มที่จริงใจของเรา อาจเป็นความสบายใจที่สุดของลูกค้าในวันนี้', sub: 'ส่งต่อความอบอุ่นให้ทุกคนที่เดินเข้ามา' },
  { theme: 'service', text: 'ลูกค้าอาจจำไม่ได้ทุกคำที่เราพูด แต่เขาจะจำความรู้สึกดีๆ ที่ได้รับจากเราได้เสมอ', sub: 'ดูแลด้วยหัวใจ สร้างความประทับใจไม่รู้ลืม' },
  { theme: 'service', text: 'ความใส่ใจในรายละเอียดเล็กๆ น้อยๆ คือสิ่งที่ทำให้บริการธรรมดากลายเป็นความประทับใจ', sub: 'ความประณีตคือเสน่ห์ของมืออาชีพ' },
  { theme: 'service', text: 'ทุกครั้งที่เราช่วยให้ลูกค้ามั่นใจและยิ้มได้ นั่นคือความหมายที่งดงามที่สุดของงานเรา', sub: 'ภูมิใจที่ได้ส่งต่อความสวยและความมั่นใจ' },
  { theme: 'service', text: 'การฟังด้วยความเข้าใจ คือกุญแจดอกแรกของการดูแลลูกค้าอย่างมืออาชีพ', sub: 'เปิดใจรับฟัง พร้อมดูแลอย่างอบอุ่น' },
  { theme: 'service', text: 'น้ำเสียงที่นุ่มนวลและสายตาที่จริงใจ เปลี่ยนวันธรรมดาของลูกค้าให้เป็นวันพิเศษได้เสมอ', sub: 'พลังบวกเริ่มที่ตัวเรา' },
  { theme: 'service', text: 'บริการที่ดีที่สุด ไม่ใช่แค่ทำตามหน้าที่ แต่คือการทำให้ลูกค้ารู้สึกว่าเราห่วงใยเขาจริงๆ', sub: 'ทำด้วยใจ ใครๆ ก็สัมผัสได้' },
  { theme: 'service', text: 'ความสวยสร้างได้ด้วยฝีมือ แต่ความประทับใจสร้างได้ด้วยหัวใจที่รักการบริการ', sub: 'วันนี้มาสร้างรอยยิ้มให้ลูกค้ากันนะ' },
  { theme: 'service', text: 'คำขอบคุณจากลูกค้าหนึ่งคำ คือรางวัลที่มีค่าที่สุดของคนทำงานบริการ', sub: 'ขอบคุณความทุ่มเทของคุณนะ' },
  { theme: 'service', text: 'ความสะอาด ความเรียบร้อย และรอยยิ้ม คือความประทับใจแรกที่ทรงพลังที่สุด', sub: 'พร้อมต้อนรับลูกค้าด้วยพลังงานดีๆ' },

  // 🌱 เติบโต & พัฒนาตัวเอง
  { theme: 'growth', text: 'ทุกคำถามของลูกค้า ทุกเคสที่เจอ คือบทเรียนที่ทำให้เราเก่งขึ้นกว่าเดิม', sub: 'มองทุกงานเป็นโอกาสในการเติบโต' },
  { theme: 'growth', text: 'คนเก่งไม่ได้รู้ทุกอย่างตั้งแต่วันแรก แต่คือคนที่ไม่เคยหยุดเรียนรู้และปรับปรุงตัวเอง', sub: 'เปิดรับสิ่งใหม่ๆ ในวันนี้' },
  { theme: 'growth', text: 'ความผิดพลาดไม่ได้แปลว่าล้มเหลว แต่มันคือเข็มทิศที่บอกว่าครั้งหน้าเราจะทำได้ดียิ่งขึ้น', sub: 'เรียนรู้ แก้ไข แล้วไปต่ออย่างมั่นใจ' },
  { theme: 'growth', text: 'ทักษะที่ฝึกฝนวันละ 1% จะทำให้เรากลายเป็นมืออาชีพที่ใครๆ ก็ไว้วางใจ', sub: 'สะสมประสบการณ์ทีละวัน' },
  { theme: 'growth', text: 'ยิ่งเรารู้ลึกและเข้าใจงานของเรามากเท่าไหร่ เรายิ่งทำงานได้อย่างมั่นใจและมีความสุขมากขึ้นเท่านั้น', sub: 'ความรู้คือพลังของมืออาชีพ' },
  { theme: 'growth', text: 'การเปิดใจรับคำแนะนำ คือทางลัดที่เร็วที่สุดสู่การเป็นตัวเองในเวอร์ชันที่ดีกว่าเดิม', sub: 'เติบโตไปด้วยกันทุกวัน' },
  { theme: 'growth', text: 'จงภูมิใจกับตัวเองในวันนี้ ที่เก่งขึ้นและเข้มแข็งขึ้นกว่าตัวเราเมื่อปีที่แล้ว', sub: 'คุณมาไกลมากแล้วนะ!' },
  { theme: 'growth', text: 'ความเชี่ยวชาญเกิดจากการทำเรื่องพื้นฐานให้ยอดเยี่ยมซ้ำแล้วซ้ำเล่า', sub: 'ใส่ใจทุกขั้นตอนเหมือนเป็นผลงานชิ้นเอก' },
  { theme: 'growth', text: 'ตั้งเป้าหมายเล็กๆ ในทุกเช้า แล้วฉลองให้ตัวเองทุกครั้งที่ทำสำเร็จ', sub: 'วันนี้ตั้งเป้าอะไรดีนะ?' },
  { theme: 'growth', text: 'เมื่อเราเปลี่ยนคำว่า "ทำไม่ได้" เป็น "เดี๋ยวลองเรียนรู้ดู" ประตูแห่งความสำเร็จจะเปิดออกทันที', sub: 'ใจพร้อม ทุกอย่างก็ง่ายขึ้น' },

  // 🤝 ทีมเวิร์ค & มิตรภาพ
  { theme: 'teamwork', text: 'เดินคนเดียวอาจไปได้ไว แต่เดินไปด้วยกันเป็นทีม เราจะไปได้ไกลและมีความสุขกว่าเสมอ', sub: 'ขอบคุณที่เป็นเพื่อนร่วมทีมที่ยอดเยี่ยม' },
  { theme: 'teamwork', text: 'คำชมเล็กๆ และคำขอบคุณให้เพื่อนร่วมงานในวันนี้ เติมพลังให้ทั้งร้านสดใสขึ้นได้ทันที', sub: 'ส่งต่อกำลังใจให้คนข้างๆ กันนะ' },
  { theme: 'teamwork', text: 'ทีมที่แข็งแกร่งไม่ใช่ทีมที่ไม่มีปัญหา แต่คือทีมที่พร้อมจับมือกันแก้ปัญหาและไม่ทิ้งกัน', sub: 'เราคือทีมเดียวกัน!' },
  { theme: 'teamwork', text: 'การช่วยเหลือกันคนละไม้คนละมือ ทำให้งานหนักกลายเป็นเรื่องเบา และทำให้ที่ทำงานเหมือนบ้านหลังที่สอง', sub: 'น้ำใจเล็กๆ สร้างทีมที่ยิ่งใหญ่' },
  { theme: 'teamwork', text: 'ความสำเร็จของร้านเกิดจากฟันเฟืองทุกตัวที่ตั้งใจหมุนไปพร้อมๆ กัน ขอบคุณที่คุณเป็นส่วนสำคัญนะ', sub: 'ทุกคนมีคุณค่าในแบบของตัวเอง' },
  { theme: 'teamwork', text: 'สื่อสารกันด้วยความเข้าใจ ให้เกียรติกันด้วยความจริงใจ บรรยากาศดีๆ เริ่มที่เราทุกคน', sub: 'วันนี้มาสร้างบรรยากาศดีๆ ด้วยกัน' },
  { theme: 'teamwork', text: 'เมื่อเพื่อนร่วมงานยิ้มได้ งานทั้งวันก็จะราบรื่นขึ้นอีกเท่าตัว', sub: 'แบ่งปันรอยยิ้มให้กันและกันนะ' },
  { theme: 'teamwork', text: 'ความไว้ใจกันในทีม คือพลังวิเศษที่ทำให้ทุกวันทำงานเต็มไปด้วยความสบายใจ', sub: 'ลุยไปด้วยกันนะทีม!' },

  // 🧘 ข้อคิด & พลังบวก
  { theme: 'mindfulness', text: 'เราควบคุมทุกเหตุการณ์ที่เข้ามาไม่ได้ แต่เราเลือกใจที่สงบและมุมมองที่ดีในการรับมือได้เสมอ', sub: 'หายใจเข้าลึกๆ ยิ้มเบาๆ แล้วค่อยๆ ทำทีละอย่าง' },
  { theme: 'mindfulness', text: 'โฟกัสกับสิ่งที่อยู่ตรงหน้าทีละอย่าง ใจจะเบาลง และงานจะออกมาดีเกินคาด', sub: 'อยู่กับปัจจุบัน ทำทีละขั้นอย่างมีสติ' },
  { theme: 'mindfulness', text: 'ทัศนคติที่ดีเปลี่ยนงานหนักให้เป็นความท้าทาย และเปลี่ยนวันธรรมดาให้เป็นวันที่มีความหมาย', sub: 'ใจเป็นสุข งานก็ราบรื่น' },
  { theme: 'mindfulness', text: 'อย่าลืมใจดีกับตัวเองบ้างนะ วันไหนที่เหนื่อยก็พักหายใจสักครู่ แล้วค่อยยิ้มสู้กันต่อ', sub: 'ดูแลใจตัวเองให้แข็งแรงด้วยนะ' },
  { theme: 'mindfulness', text: 'พลังงานบวกเหมือนแสงแดด ยิ่งเราแบ่งปันให้คนอื่น ตัวเราก็ยิ่งอบอุ่นขึ้นไปด้วย', sub: 'ขอให้วันนี้เป็นวันที่ราบรื่นและใจฟู' },
  { theme: 'mindfulness', text: 'ความสุขในการทำงาน ไม่ได้รอให้ทุกอย่างสมบูรณ์แบบ แต่เริ่มจากการขอบคุณสิ่งดีๆ เล็กๆ ที่มีในวันนี้', sub: 'มองหาเรื่องดีๆ ในวันนี้กันนะ' },
  { theme: 'mindfulness', text: 'ช้าลงนิดหนึ่งเมื่อใจเริ่มเร่งรีบ ความนิ่งจะช่วยให้เราตัดสินใจได้แม่นยำและรอบคอบเสมอ', sub: 'ใจเย็นๆ ทุกอย่างจัดการได้แน่นอน' },
  { theme: 'mindfulness', text: 'ทุกเช้าคือหน้ากระดาษสีขาวใบใหม่ พร้อมให้เราเขียนเรื่องราวดีๆ ลงไปอีกครั้ง', sub: 'ขอให้วันนี้มีแต่เรื่องดีๆ เข้ามานะ' },

  // ☀️ อารมณ์ดี & เติมรอยยิ้ม
  { theme: 'cheerful', text: 'ดื่มน้ำเยอะๆ ยืดเส้นยืดสายบ้าง และอย่าลืมยิ้มให้ตัวเองในกระจกก่อนเริ่มงานนะ!', sub: 'สดใสรับวันใหม่ พลังเต็มร้อย!' },
  { theme: 'cheerful', text: 'งานที่ดีเริ่มจากกาแฟแก้วโปรด หรือรอยยิ้มหวานๆ ของเราในเช้านี้... เลือกได้ทั้งสองอย่างเลย!', sub: 'ขอให้วันนี้ยอดปัง ลูกค้าน่ารักทุกคน' },
  { theme: 'cheerful', text: 'ขอให้วันนี้ลูกค้าใจดี งานไหลลื่น เงินเข้าปังๆ และเลิกงานตรงเวลาแบบสวยๆ นะ!', sub: 'รับพรดีๆ ก่อนเริ่มลุยงาน ✨' },
  { theme: 'cheerful', text: 'ยิ้มไว้ก่อน เดี๋ยวเรื่องดีๆ ก็วิ่งตามมาเอง เหมือนแม่เหล็กดูดโชคลาภเลยนะ!', sub: 'อารมณ์ดี = วันดีๆ' },
  { theme: 'cheerful', text: 'ถ้าวันนี้รู้สึกง่วง ให้คิดถึงค่าคอมมิชชันและรอยยิ้มตอนสิ้นเดือน... ตาสว่างทันที!', sub: 'ฮึบๆ ไปลุยกันเลย!' },
  { theme: 'cheerful', text: 'วันนี้ขอให้เป็นวันที่เจอลูกค้าน่ารัก งานเบาๆ มือขึ้น ทำอะไรก็ปังไปหมดทุกอย่าง!', sub: 'ส่งพลังความโชคดีให้เต็มกระเป๋า 🍀' },
  { theme: 'cheerful', text: 'จำไว้ว่าคุณเก่งกว่าที่คิด และน่ารักกว่าที่รู้ ขอให้วันนี้เป็นวันทำงานที่สนุกสุดๆ ไปเลย!', sub: 'Enjoy your day! 🌈' },
  { theme: 'cheerful', text: 'พักจิบน้ำ ยิ้มกว้างๆ แล้วบอกตัวเองว่า "วันนี้เราเอาอยู่แน่นอน!"', sub: 'พร้อมลุยแบบชิลๆ แต่มืออาชีพ' },
];

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return { text: 'สวัสดีตอนเช้า', icon: '🌅' };
  if (hour >= 12 && hour < 17) return { text: 'สวัสดีตอนบ่าย', icon: '☀️' };
  if (hour >= 17 && hour < 21) return { text: 'สวัสดีตอนเย็น', icon: '🌇' };
  return { text: 'สวัสดีรอบดึก', icon: '🌙' };
}

function getDailyQuoteIndex(employeeId, dateStr) {
  const seed = `${employeeId || 'staff'}_${dateStr}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % QUOTES.length;
}

export default function DailyInspirationCard({ employee }) {
  const todayStr = getLocalYYYYMMDD();
  const storageKey = `emp_daily_quote_seen_${employee?.id || 'guest'}_${todayStr}`;

  const defaultIndex = useMemo(
    () => getDailyQuoteIndex(employee?.id, todayStr),
    [employee?.id, todayStr]
  );

  const [quoteIdx, setQuoteIdx] = useState(defaultIndex);
  const [showWelcomePopup, setShowWelcomePopup] = useState(false);

  useEffect(() => {
    setQuoteIdx(defaultIndex);
  }, [defaultIndex]);

  useEffect(() => {
    if (!employee?.id) return;
    try {
      const seen = localStorage.getItem(storageKey);
      if (!seen) {
        setShowWelcomePopup(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [employee?.id, storageKey]);

  const handleClosePopup = () => {
    setShowWelcomePopup(false);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleShuffle = () => {
    if (QUOTES.length <= 1) return;
    let next = Math.floor(Math.random() * QUOTES.length);
    if (next === quoteIdx) {
      next = (quoteIdx + 1) % QUOTES.length;
    }
    setQuoteIdx(next);
  };

  const quote = QUOTES[quoteIdx] || QUOTES[0];
  const theme = THEME_STYLES[quote.theme] || THEME_STYLES.motivation;
  const greeting = getTimeGreeting();
  const firstName = employee?.nickname || employee?.name || 'ทีมงาน';

  return (
    <>
      {/* Compact Daily Inspiration Banner on Employee Home */}
      <div
        className={`relative overflow-hidden rounded-3xl border bg-gradient-to-br p-4 md:p-5 shadow-xs transition-all ${theme.cardBg}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="text-xs font-black text-slate-700 flex items-center gap-1">
                <span>{greeting.icon}</span>
                <span>{greeting.text}, คุณ{firstName}</span>
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${theme.badge}`}
              >
                <span>{theme.emoji}</span>
                <span>{theme.label}</span>
              </span>
            </div>

            <p className="text-sm md:text-base font-black text-slate-800 leading-relaxed">
              “{quote.text}”
            </p>
            {quote.sub && (
              <p className={`text-[11px] font-bold mt-1.5 flex items-center gap-1 ${theme.accent}`}>
                <Sparkles size={12} className="shrink-0" />
                <span>{quote.sub}</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleShuffle}
            className="shrink-0 p-2 rounded-xl bg-white/80 hover:bg-white text-slate-600 hover:text-indigo-600 border border-white shadow-2xs transition-all active:scale-90 cursor-pointer"
            title="สุ่มข้อคิด / คำคมใหม่"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* First-visit Daily Greeting Popup (shown once per employee per day) */}
      {showWelcomePopup && (
        <div
          className="fixed inset-0 z-[130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={handleClosePopup}
        >
          <div
            className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-white/60 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`bg-gradient-to-r ${theme.modalHeader} text-white p-5 relative`}>
              <button
                type="button"
                onClick={handleClosePopup}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors cursor-pointer"
                title="ปิด"
              >
                <X size={16} />
              </button>
              <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-xs px-3 py-1 rounded-full text-[11px] font-bold mb-2">
                <span>{theme.emoji}</span>
                <span>ข้อคิดประจำวัน · {theme.label}</span>
              </div>
              <h3 className="text-xl font-black flex items-center gap-2">
                <span>{greeting.icon}</span>
                <span>{greeting.text} คุณ{firstName}!</span>
              </h3>
              <p className="text-xs text-white/85 font-medium mt-0.5">
                {new Date().toLocaleDateString('th-TH', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>

            <div className="p-6 text-center space-y-4">
              <div className="bg-slate-50 border border-slate-100 rounded-2xl p-5">
                <p className="text-base sm:text-lg font-black text-slate-800 leading-relaxed">
                  “{quote.text}”
                </p>
                {quote.sub && (
                  <p className={`text-xs font-bold mt-2.5 flex items-center justify-center gap-1 ${theme.accent}`}>
                    <Heart size={12} className="fill-current shrink-0" />
                    <span>{quote.sub}</span>
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleShuffle}
                  className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer"
                >
                  <RefreshCw size={14} /> สุ่มใหม่
                </button>
                <button
                  type="button"
                  onClick={handleClosePopup}
                  className={`flex-1 py-3 rounded-2xl bg-gradient-to-r ${theme.modalHeader} text-white font-black text-sm shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer`}
                >
                  <Sparkles size={16} /> รับพลังใจ เริ่มงานกันเลย!
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

