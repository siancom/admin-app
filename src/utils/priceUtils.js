import { getFuzzyKey } from './fuzzy';

// 🌟 ส่วนลด VIP ตามแบรนด์สินค้า 🌟
export const VIP_DISCOUNT_MAP = {
  'IRIS': 0.25,      // 25%
  'JENESS': 0.20,    // 20%
  'PUREFRESH': 0.20  // 20%
};

export const isNoDiscountProduct = (product) => {
  const name = String(getFuzzyKey(product, ["ชื่อสินค้า", "col_2", "name"]) || '').trim().toUpperCase();
  const nameNoSpace = name.replace(/\s+/g, '');
  const code = String(getFuzzyKey(product, ["รหัส", "col_1", "code", "sku"]) || '').trim().toUpperCase();
  const unit = String(getFuzzyKey(product, ["หน่วยนับ", "col_7", "col_5", "unit"]) || '').trim().toLowerCase();

  // ยกเว้นสินค้าประเภทซอง และสินค้าราคาพิเศษที่ไม่ร่วมส่วนลด (สบู่มินิ RTC013 จ่ายราคาเต็ม)
  if (unit.includes('ซอง')) return true;
  if (
    code === 'RTC013' ||
    nameNoSpace.includes('สบู่มินิ') ||
    nameNoSpace.includes('MINIHERBALSOAP') ||
    nameNoSpace.includes('MINISOAP')
  ) {
    return true;
  }
  return false;
};

export const isPurefreshProduct = (product) => {
  const category = String(getFuzzyKey(product, ["หมวดสินค้า", "หมวดหมู่", "col_4", "category"]) || '').trim().toUpperCase();
  const categoryNoSpace = category.replace(/\s+/g, '');
  const name = String(getFuzzyKey(product, ["ชื่อสินค้า", "col_2", "name"]) || '').trim().toUpperCase();
  const nameNoSpace = name.replace(/\s+/g, '');
  const code = String(getFuzzyKey(product, ["รหัส", "col_1", "code", "sku"]) || '').trim().toUpperCase();
  return (
    categoryNoSpace.includes('PUREFRESH') ||
    nameNoSpace.includes('PUREFRESH') ||
    category.includes('เพียว') ||
    name.includes('เพียว') ||
    code.startsWith('P')
  );
};

export const getVipDiscountRate = (product) => {
  if (isNoDiscountProduct(product)) return 0;

  const category = String(getFuzzyKey(product, ["หมวดสินค้า", "หมวดหมู่", "col_4", "category"]) || '').trim().toUpperCase();
  const name = String(getFuzzyKey(product, ["ชื่อสินค้า", "col_2", "name"]) || '').trim().toUpperCase();
  const code = String(getFuzzyKey(product, ["รหัส", "col_1", "code", "sku"]) || '').trim().toUpperCase();

  // PUREFRESH ลด 20%
  if (isPurefreshProduct(product)) {
    return VIP_DISCOUNT_MAP['PUREFRESH']; // 20%
  }

  // JENESS ลด 20%
  if (category === 'JENESS' || category.includes('JENESS') || name.includes('JENESS') || name.includes('เจเนส')) {
    return VIP_DISCOUNT_MAP['JENESS']; // 20%
  }

  // ตรวจสอบแบรนด์ IRIS จากหมวดหมู่, ชื่อสินค้า หรือ รหัสสินค้า (RTC, RTT, RTE, RTS, RTB, IQ, IR) -> ลด 25%
  if (
    category === 'IRIS' || category.includes('IRIS') || category.includes('ไอริส') ||
    code.startsWith('RTC') || code.startsWith('RTT') || code.startsWith('RTE') || code.startsWith('RTS') || code.startsWith('RTB') ||
    code.startsWith('IQ') || code.startsWith('IR') ||
    name.includes('IRIS') || name.includes('ไอริส')
  ) {
    return VIP_DISCOUNT_MAP['IRIS']; // 25%
  }

  return 0;
};

import { parseNumber } from './parse';

export const computeFinalPrice = (product, isVipCustomer) => {
    const fullPrice = parseNumber(getFuzzyKey(product, ["ราคาขายเต็ม", "ราคา", "col_6"]));
    if (!isVipCustomer) return fullPrice;

    // สินค้าที่ไม่ร่วมส่วนลด (สบู่มินิ RTC013, สินค้าประเภทซอง) จ่ายราคาเต็มเสมอ
    if (isNoDiscountProduct(product)) {
        return fullPrice;
    }

    // สินค้า PUREFRESH ลด 20% เสมอ
    if (isPurefreshProduct(product)) {
        return Math.ceil(fullPrice * (1 - VIP_DISCOUNT_MAP['PUREFRESH']));
    }

    // 1. ถ้ามีราคาสมาชิกที่ระบุไว้ชัดเจนและถูกกว่าราคาเต็ม ให้ใช้ค่านั้น
    const memberPriceRaw = parseNumber(getFuzzyKey(product, ["ราคาสมาชิก", "col_10"]));
    if (memberPriceRaw > 0 && memberPriceRaw < fullPrice) {
        return memberPriceRaw;
    }

    // 2. คำนวณส่วนลด VIP ตามแบรนด์ (IRIS 25%, JENESS 20%, PUREFRESH 20%)
    const discountRate = getVipDiscountRate(product);
    if (discountRate > 0) {
        return Math.ceil(fullPrice * (1 - discountRate));
    }

    // 3. Fallback to memberPriceRaw if available
    if (memberPriceRaw > 0) return memberPriceRaw;

    return fullPrice;
};

// 🌟 ส่วนลดราคาสั่งจัดซื้อ (ราคาต้นทุน) สำหรับเจ้าของร้าน 🌟
// iris 35%, pure 25%, jeness 40%
export const getOwnerDiscountRate = (product) => {
  const category = String(getFuzzyKey(product, ["หมวดสินค้า", "col_4"]) || '').trim().toUpperCase();
  const name = String(getFuzzyKey(product, ["ชื่อสินค้า", "col_2"]) || '').trim().toUpperCase();
  const checkString = (category + ' ' + name).toUpperCase();
  
  if (checkString.includes('IRIS') || checkString.includes('ไอริส')) return 0.35;
  if (checkString.includes('PURE') || checkString.includes('เพียว')) return 0.25;
  if (checkString.includes('JENESS') || checkString.includes('เจเนส')) return 0.40;
  
  // กำหนดค่าเริ่มต้นเป็น 35% (IRIS) เสมอหากไม่พบแบรนด์เฉพาะ 
  // เพื่อป้องกันปัญหากำไรเป็น 0 จากต้นทุนเท่ากับราคาขาย
  return 0.35;
};

export const computeOwnerCostPrice = (product) => {
  const explicitCost = parseNumber(getFuzzyKey(product, ["ต้นทุน", "costPrice"]));
  if (explicitCost > 0) return explicitCost;

  const fullPrice = parseNumber(getFuzzyKey(product, ["ราคาขายเต็ม", "ราคา", "col_6"]));
  const memberPrice = parseNumber(getFuzzyKey(product, ["ราคาสมาชิก", "col_10"]));
  const basePrice = memberPrice > 0 ? memberPrice : fullPrice;
  const discountRate = getOwnerDiscountRate(product);
  return Math.ceil(basePrice * (1 - discountRate));
};

