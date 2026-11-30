import { THAI_ADDRESS_COMPACT } from '../data/thaiAddressData.js';

let _cachedList = null;
let _byZipMap = null;

/**
 * แปลงฐานข้อมูลจังหวัด/อำเภอ/ตำบล/รหัสไปรษณีย์ของประเทศไทย (77 จังหวัด 7,474 ตำบล) ให้อยู่ในหน่วยความจำ
 */
export function getThaiAddressList() {
  if (_cachedList) return _cachedList;

  const list = [];
  const byZip = new Map();

  for (const provEntry of THAI_ADDRESS_COMPACT) {
    const province = provEntry[0];
    const districts = provEntry[1] || [];
    for (const distEntry of districts) {
      const district = distEntry[0];
      const subDistricts = distEntry[1] || [];
      for (const subEntry of subDistricts) {
        const subDistrict = subEntry[0];
        const postcodes = subEntry[1] || [];
        for (const code of postcodes) {
          const zipcode = String(code);
          const item = {
            subDistrict,
            district,
            province,
            zipcode,
            searchKey: `${subDistrict} ${district} ${province} ${zipcode}`.toLowerCase(),
          };
          list.push(item);
          if (!byZip.has(zipcode)) byZip.set(zipcode, []);
          byZip.get(zipcode).push(item);
        }
      }
    }
  }

  _cachedList = list;
  _byZipMap = byZip;
  return _cachedList;
}

export function getThaiAddressesByZip(zipcode) {
  getThaiAddressList();
  return _byZipMap.get(String(zipcode || '').trim()) || [];
}

/**
 * ล้างคำนำหน้าซ้ำซ้อน เช่น ต. ตำบล แขวง อ. อำเภอ เขต จ. จังหวัด
 */
export function cleanAreaPrefix(value, type = 'any') {
  let v = String(value || '').trim();
  if (!v) return '';
  if (type === 'subDistrict' || type === 'any') {
    v = v.replace(/^(ตำบล|แขวง|ต\.)\s*/i, '');
  }
  if (type === 'district' || type === 'any') {
    v = v.replace(/^(อำเภอ|เขต|อ\.)\s*/i, '');
  }
  if (type === 'province' || type === 'any') {
    v = v.replace(/^(จังหวัด|จ\.)\s*/i, '');
    if (/^(กทม\.?|กรุงเทพฯ?)$/i.test(v)) v = 'กรุงเทพมหานคร';
  }
  return v.trim();
}

export function isBangkokProvince(province) {
  const p = cleanAreaPrefix(province, 'province');
  return p === 'กรุงเทพมหานคร' || p.includes('กรุงเทพ');
}

/**
 * ค้นหาที่อยู่ไทยแบบ Autocomplete รองรับทั้งค้นหารวมทุกช่อง และค้นหาเฉพาะช่อง
 */
export function searchThaiAddresses(queryText, field = 'all', limit = 30) {
  const raw = String(queryText || '').trim();
  if (!raw) return [];

  const list = getThaiAddressList();
  const cleaned = raw
    .replace(/(ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!cleaned) return [];

  const startsMatches = [];
  const containsMatches = [];

  if (field !== 'all' && ['subDistrict', 'district', 'province', 'zipcode'].includes(field)) {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const val = item[field].toLowerCase();
      if (val.startsWith(cleaned)) {
        startsMatches.push(item);
        if (startsMatches.length >= limit) break;
      } else if (startsMatches.length + containsMatches.length < limit * 2 && val.includes(cleaned)) {
        containsMatches.push(item);
      }
    }
    return [...startsMatches, ...containsMatches].slice(0, limit);
  }

  const tokens = cleaned.split(' ').filter(Boolean);
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    let allMatched = true;
    for (let t = 0; t < tokens.length; t++) {
      if (!item.searchKey.includes(tokens[t])) {
        allMatched = false;
        break;
      }
    }
    if (!allMatched) continue;

    const firstToken = tokens[0];
    if (
      item.zipcode.startsWith(firstToken) ||
      item.subDistrict.toLowerCase().startsWith(firstToken) ||
      item.district.toLowerCase().startsWith(firstToken)
    ) {
      startsMatches.push(item);
      if (startsMatches.length >= limit) break;
    } else if (containsMatches.length < limit) {
      containsMatches.push(item);
    }
  }

  return [...startsMatches, ...containsMatches].slice(0, limit);
}

/**
 * จัดรูปแบบที่อยู่ให้เป็นข้อความมาตรฐานเดียวกันทั้งระบบ
 * เช่น "123/45 ม.2 ถ.ทวีราษฎร์ภักดี ต.บ่อผุด อ.เกาะสมุย จ.สุราษฎร์ธานี 84320"
 * หรือสำหรับ กทม.: "99/1 ซ.สุขุมวิท 55 แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพมหานคร 10110"
 */
export function formatStandardAddress(addr = {}, options = {}) {
  if (!addr) return '';
  if (typeof addr === 'string') return addr.trim();

  const { includeRecipient = false, singleLine = false } = options;

  const name = String(addr.name || addr.deliveryName || addr.dstName || '').trim();
  const phone = String(addr.phone || addr.deliveryPhone || addr.dstPhone || '').replace(/[^0-9]/g, '');

  const rawAddressNo = String(addr.addressNo ?? addr.detail ?? addr.dstAddress ?? '').trim();
  const village = String(addr.village || '').trim();
  const soi = String(addr.soi || '').trim();
  const road = String(addr.road || '').trim();

  const subDistrict = cleanAreaPrefix(addr.subDistrict ?? addr.subdistrict ?? addr.dstDistrict ?? '', 'subDistrict');
  const district = cleanAreaPrefix(addr.district ?? addr.amphure ?? addr.dstAmphure ?? '', 'district');
  const province = cleanAreaPrefix(addr.province ?? addr.dstProvince ?? '', 'province');
  const zipcode = String(addr.zipcode ?? addr.postalCode ?? addr.dstZipcode ?? '').replace(/\D/g, '').slice(0, 5);

  const detailParts = [];
  if (rawAddressNo) detailParts.push(rawAddressNo);
  if (village && !rawAddressNo.includes(village)) {
    detailParts.push(/^(หมู่|ม\.|หมู่บ้าน)/.test(village) ? village : `หมู่บ้าน${village}`);
  }
  if (soi && !rawAddressNo.includes(soi)) {
    detailParts.push(/^(ซ\.|ซอย)/.test(soi) ? soi : `ซ.${soi}`);
  }
  if (road && !rawAddressNo.includes(road)) {
    detailParts.push(/^(ถ\.|ถนน)/.test(road) ? road : `ถ.${road}`);
  }

  let streetLine = detailParts.join(' ').replace(/\s+/g, ' ').trim();

  const isBkk = isBangkokProvince(province);
  const areaParts = [];
  if (subDistrict) areaParts.push(isBkk ? `แขวง${subDistrict}` : `ต.${subDistrict}`);
  if (district) areaParts.push(isBkk ? `เขต${district}` : `อ.${district}`);
  if (province) areaParts.push(isBkk ? 'กรุงเทพมหานคร' : `จ.${province}`);
  if (zipcode) areaParts.push(zipcode);

  const areaLine = areaParts.join(' ').trim();

  let fullBody = '';
  if (streetLine && areaLine) {
    fullBody = `${streetLine} ${areaLine}`;
  } else if (streetLine || areaLine) {
    fullBody = streetLine || areaLine;
  } else if (typeof addr.address === 'string' && addr.address.trim()) {
    fullBody = addr.address.trim();
  }

  if (!includeRecipient) {
    return fullBody;
  }

  const recipientHeader = [name, phone ? `(${phone})` : ''].filter(Boolean).join(' ').trim();
  if (!recipientHeader) return fullBody;
  if (!fullBody) return recipientHeader;

  return singleLine ? `${recipientHeader} ${fullBody}` : `${recipientHeader}\n${fullBody}`;
}

/**
 * แปลง shippingAddress ทุกชนิด (ทั้ง String, Object จาก LIFF รุ่นเก่า, หรือ shippingDetails) ให้เป็น String ที่ปลอดภัยเสมอ
 */
export function normalizeShippingAddressString(raw, fallbackOrder = null) {
  if (!raw && !fallbackOrder) return '';

  if (fallbackOrder?.shippingDetails && typeof fallbackOrder.shippingDetails === 'object') {
    const formatted = formatStandardAddress(fallbackOrder.shippingDetails, { includeRecipient: true });
    if (formatted) return formatted;
  }

  if (typeof raw === 'object' && raw !== null) {
    return formatStandardAddress(raw, { includeRecipient: true });
  }

  const str = String(raw || '').trim();
  if (!str || str === '[object Object]') return '';
  return str;
}

/**
 * แยกข้อความที่อยู่แบบอัจฉริยะ (Smart Parse) แบบ Offline 100%
 * รองรับการวางข้อความยาวจากแชท LINE / Shopee / Facebook เช่น
 * "สมหญิง ใจดี 089-123-4567 99/8 ม.4 ซอยวัดบ่อผุด ต.บ่อผุด อ.เกาะสมุย สุราษฎร์ธานี 84320"
 */
export function smartParseFullAddress(rawInput, options = { extractRecipient: false }) {
  if (!rawInput) {
    return { name: '', phone: '', addressNo: '', subDistrict: '', district: '', province: '', zipcode: '' };
  }

  if (typeof rawInput === 'object') {
    const sub = cleanAreaPrefix(rawInput.subDistrict || rawInput.subdistrict || rawInput.dstDistrict || '', 'subDistrict');
    const dist = cleanAreaPrefix(rawInput.district || rawInput.amphure || rawInput.dstAmphure || '', 'district');
    const prov = cleanAreaPrefix(rawInput.province || rawInput.dstProvince || '', 'province');
    const zip = String(rawInput.zipcode || rawInput.postalCode || rawInput.dstZipcode || '').replace(/\D/g, '').slice(0, 5);
    const addrNo = String(rawInput.addressNo || rawInput.detail || rawInput.dstAddress || '').trim();
    const nm = String(rawInput.name || rawInput.deliveryName || rawInput.dstName || '').trim();
    const ph = String(rawInput.phone || rawInput.deliveryPhone || rawInput.dstPhone || '').replace(/[^0-9]/g, '');

    if (sub || dist || prov || zip || addrNo) {
      return { name: nm, phone: ph, addressNo: addrNo, subDistrict: sub, district: dist, province: prov, zipcode: zip };
    }
    if (typeof rawInput.address === 'string') {
      const parsed = smartParseFullAddress(rawInput.address, options);
      return {
        ...parsed,
        name: nm || parsed.name,
        phone: ph || parsed.phone,
      };
    }
  }

  let working = String(rawInput || '').replace(/\r\n/g, '\n').trim();
  if (!working || working === '[object Object]') {
    return { name: '', phone: '', addressNo: '', subDistrict: '', district: '', province: '', zipcode: '' };
  }

  const list = getThaiAddressList();

  // 1. ดึงเบอร์โทรศัพท์ (รองรับมือถือ 10 หลัก 06/08/09 และเบอร์บ้าน 9 หลัก 02/03/04/05/07 โดยไม่กินเลขที่บ้านถัดไป)
  let phone = '';
  const phoneRegex = /(?:(?:\+66|66)[\s-]?[689]|0[689])(?:[\s-]?\d){8}(?!\d)|(?:(?:\+66|66)[\s-]?[23457]|0[23457])(?:[\s-]?\d){7}(?!\d)/;
  const phoneMatch = working.match(phoneRegex);
  if (phoneMatch) {
    let digits = phoneMatch[0].replace(/\D/g, '');
    if (digits.startsWith('66') && digits.length >= 10) {
      digits = '0' + digits.slice(2);
    }
    if (digits.length === 9 || digits.length === 10) {
      phone = digits;
      working = working.replace(phoneMatch[0], ' ');
    }
  }
  working = working.replace(/(?:เบอร์โทร(?:ศัพท์)?|โทร\.?|Tel\.?|Phone)\s*[:：-]?\s*\(\s*\)/gi, ' ');
  working = working.replace(/(?:เบอร์โทร(?:ศัพท์)?|โทร\.?|Tel\.?|Phone)\s*[:：-]?(?=\s|$)/gi, ' ');

  // 2. ดึงรหัสไปรษณีย์ 5 หลัก (ไม่ชนกับเลขบัตรประชาชนหรือบ้านเลขที่ทับ)
  let zipcode = '';
  const zipMatches = [...working.matchAll(/(?:^|[\s,.)])([1-9]\d{4})(?=$|[\s,(])/g)];
  if (zipMatches.length > 0) {
    const candidateZip = zipMatches[zipMatches.length - 1][1];
    if (getThaiAddressesByZip(candidateZip).length > 0) {
      zipcode = candidateZip;
    }
  }

  // 3. ดึงคำนำหน้าชัดเจน (ถ้ามี)
  const explicitSub = working.match(/(?:ตำบล|แขวง|ต\.)\s*([ก-๙A-Za-z]+)/)?.[1] || '';
  const explicitDist = working.match(/(?:อำเภอ|เขต|อ\.)\s*([ก-๙A-Za-z]+)/)?.[1] || '';
  const explicitProv = working.match(/(?:จังหวัด|จ\.)\s*([ก-๙A-Za-z.]+)/)?.[1] || '';

  let subDistrict = cleanAreaPrefix(explicitSub, 'subDistrict');
  let district = cleanAreaPrefix(explicitDist, 'district');
  let province = cleanAreaPrefix(explicitProv, 'province');

  // 4. จับคู่กับฐานข้อมูลไปรษณีย์ไทย 7,474 ตำบล เพื่อความแม่นยำ 100% และเติมรหัสไปรษณีย์ให้อัตโนมัติ
  let matchedEntry = null;

  if (zipcode) {
    const candidates = getThaiAddressesByZip(zipcode);
    if (candidates.length === 1) {
      matchedEntry = candidates[0];
    } else if (candidates.length > 1) {
      let bestScore = -1;
      for (const c of candidates) {
        let score = 0;
        if (subDistrict && c.subDistrict === subDistrict) score += 10;
        else if (working.includes(c.subDistrict)) score += 6;
        if (district && c.district === district) score += 8;
        else if (working.includes(c.district)) score += 4;
        if (province && c.province === province) score += 4;
        if (score > bestScore) {
          bestScore = score;
          matchedEntry = c;
        }
      }
    }
  } else {
    // กรณีลูกค้าไม่ได้พิมพ์รหัสไปรษณีย์มา ให้ค้นหาจาก ตำบล + อำเภอ + จังหวัด
    let bestScore = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      let score = 0;
      if (subDistrict && c.subDistrict === subDistrict) score += 10;
      else if (c.subDistrict.length >= 3 && working.includes(c.subDistrict)) score += 4;

      if (district && (c.district === district || c.district === `เมือง${district}`)) score += 8;
      else if (c.district.length >= 3 && working.includes(c.district)) score += 4;

      if (province && c.province === province) score += 6;
      else if (c.province.length >= 4 && working.includes(c.province)) score += 3;

      if (score > bestScore && score >= 8) {
        bestScore = score;
        matchedEntry = c;
      }
    }
  }

  if (matchedEntry) {
    subDistrict = matchedEntry.subDistrict;
    district = matchedEntry.district;
    province = matchedEntry.province;
    zipcode = matchedEntry.zipcode;
  }

  // 5. แยกบ้านเลขที่ / ซอย / ถนน และชื่อผู้รับออกจากส่วนตำบล/อำเภอ/จังหวัด/รหัสไปรษณีย์
  let remaining = working;
  if (zipcode) {
    remaining = remaining.replace(new RegExp(`(?:รหัสไปรษณีย์)?\\s*${zipcode}\\b`, 'g'), ' ');
  }
  if (province) {
    const escapedProv = province.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    remaining = remaining.replace(new RegExp(`(?:จังหวัด|จ\\.)?\\s*${escapedProv}`, 'g'), ' ');
    if (province === 'กรุงเทพมหานคร') {
      remaining = remaining.replace(/(?:จังหวัด|จ\.)?\s*(?:กทม\.?|กรุงเทพฯ?)/g, ' ');
    }
  }
  if (district) {
    const escapedDist = district.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    remaining = remaining.replace(new RegExp(`(?:อำเภอ|เขต|อ\\.)\\s*${escapedDist}`, 'g'), ' ');
    // ลบชื่ออำเภอท้ายข้อความหากไม่มีคำนำหน้า (แต่ไม่ลบถ้าเป็นส่วนหนึ่งของชื่อซอย/ถนน เช่น ถนนบ่อผุด)
    remaining = remaining.replace(new RegExp(`(?<!ซอย|ซ\\.|ถนน|ถ\\.|หมู่บ้าน|วัด|โรงเรียน)\\s+${escapedDist}(?=\\s|$)`, 'g'), ' ');
  }
  if (subDistrict) {
    const escapedSub = subDistrict.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    remaining = remaining.replace(new RegExp(`(?:ตำบล|แขวง|ต\\.)\\s*${escapedSub}`, 'g'), ' ');
    remaining = remaining.replace(new RegExp(`(?<!ซอย|ซ\\.|ถนน|ถ\\.|หมู่บ้าน|วัด|โรงเรียน)\\s+${escapedSub}(?=\\s|$)`, 'g'), ' ');
  }

  remaining = remaining
    .replace(/\(\s*\)/g, ' ')
    .replace(/(?:ชื่อผู้รับ|ผู้รับ|จัดส่งที่|ที่อยู่จัดส่ง|ที่อยู่)\s*[:：]?\s*/gi, '')
    .trim();

  let name = '';
  let addressNo = remaining;

  if (options?.extractRecipient) {
    const lines = remaining.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length >= 2 && !/\d/.test(lines[0])) {
      name = lines[0].replace(/^[,;-]+|[,;-]+$/g, '').trim();
      addressNo = lines.slice(1).join(' ').replace(/\s+/g, ' ').trim();
    } else {
      // กรณีพิมพ์บรรทัดเดียว เช่น "คุณสมหญิง ใจดี 99/8 ม.4 ..."
      const singleLineMatch = remaining.match(/^([ก-๙A-Za-z.\s]{3,40}?)\s+(?=(?:บ้านเลขที่|เลขที่|\d+\s*(?:\/|\s+ม\.|\s+หมู่|\s+ซ\.|\s+ซอย|\s+ถ\.|\s+ถนน|\s+อาคาร)))/);
      if (singleLineMatch) {
        const candidateName = singleLineMatch[1].trim();
        if (!/(หมู่บ้าน|อาคาร|คอนโด|บริษัท|หอพัก|ห้อง|ชั้น|ซอย|ถนน)/.test(candidateName)) {
          name = candidateName;
          addressNo = remaining.slice(singleLineMatch[0].length).trim();
        }
      }
    }
  }

  addressNo = addressNo.replace(/\s+/g, ' ').replace(/^[,;/-]+|[,;-]+$/g, '').trim();

  return {
    name,
    phone,
    addressNo,
    subDistrict,
    district,
    province,
    zipcode,
  };
}

/**
 * ฟังก์ชันเดิมแบบ async สำหรับโค้ดส่วนที่เรียก parseThaiAddress(text) (คืนค่าทั้งชื่อฟิลด์เก่าและใหม่)
 */
export const parseThaiAddress = async (fullAddressText) => {
  const res = smartParseFullAddress(fullAddressText, { extractRecipient: false });
  return {
    province: res.province,
    amphure: res.district,
    district: res.subDistrict,
    subDistrict: res.subDistrict,
    districtAmphoe: res.district,
    zipcode: res.zipcode,
    addressNo: res.addressNo,
    name: res.name,
    phone: res.phone,
  };
};

/**
 * ดึงข้อมูลที่อยู่มาตรฐานจากออบเจกต์ลูกค้า (รองรับทั้งข้อมูลโครงสร้างใหม่และข้อความรวมแบบเก่า)
 */
export function extractCustomerStandardAddress(customer = {}) {
  if (!customer) {
    return { name: '', phone: '', addressNo: '', subDistrict: '', district: '', province: '', zipcode: '' };
  }

  const rawFull = String(
    customer.address || customer['ที่อยู่'] || customer.col_4 || ''
  ).trim();

  const hasStructured = Boolean(
    customer.subDistrict || customer.district || customer.province || customer.zipcode
  );

  const parsedFallback = !hasStructured && rawFull
    ? smartParseFullAddress(rawFull, { extractRecipient: false })
    : { addressNo: '', subDistrict: '', district: '', province: '', zipcode: '' };

  // กรณีข้อมูลเก่าเคยบันทึก "จังหวัด / รหัสไปรษณีย์" รวมกันในช่อง province เช่น "สุราษฎร์ธานี 84320"
  let rawProv = String(customer.province || parsedFallback.province || '').trim();
  let rawZip = String(customer.zipcode || parsedFallback.zipcode || '').replace(/\D/g, '').slice(0, 5);
  if (!rawZip && rawProv) {
    const zMatch = rawProv.match(/([1-9]\d{4})/);
    if (zMatch) {
      rawZip = zMatch[1];
      rawProv = rawProv.replace(zMatch[1], '').trim();
    }
  }

  const defaultName = String(
    customer.deliveryName ||
    customer.computedName ||
    customer.name ||
    customer['ชื่อ'] ||
    customer['ชื่อลูกค้า'] ||
    customer.col_1 ||
    [customer.firstName, customer.lastName].filter(Boolean).join(' ') ||
    ''
  ).trim();

  const defaultPhone = String(
    customer.deliveryPhone ||
    customer.computedPhone ||
    customer.phone ||
    customer.cleanPhone ||
    customer['เบอร์โทร'] ||
    customer.col_3 ||
    ''
  ).replace(/[^0-9]/g, '');

  const detailParts = [
    customer.addressNo || parsedFallback.addressNo || (!hasStructured ? '' : ''),
    customer.village ? (/^(หมู่|ม\.|หมู่บ้าน)/.test(customer.village) ? customer.village : `หมู่บ้าน${customer.village}`) : '',
    customer.soi ? (/^(ซ\.|ซอย)/.test(customer.soi) ? customer.soi : `ซ.${customer.soi}`) : '',
    customer.road ? (/^(ถ\.|ถนน)/.test(customer.road) ? customer.road : `ถ.${customer.road}`) : '',
  ].filter(Boolean);

  let addressNo = detailParts.join(' ').trim();
  if (!addressNo && rawFull && !parsedFallback.subDistrict) {
    addressNo = rawFull;
  }

  return {
    name: defaultName === 'ลูกค้าทั่วไป' ? '' : defaultName,
    phone: defaultPhone,
    addressNo,
    subDistrict: cleanAreaPrefix(customer.subDistrict || parsedFallback.subDistrict || '', 'subDistrict'),
    district: cleanAreaPrefix(customer.district || parsedFallback.district || '', 'district'),
    province: cleanAreaPrefix(rawProv, 'province'),
    zipcode: rawZip,
  };
}

/**
 * ตรวจสอบความครบถ้วนของฟอร์มที่อยู่จัดส่งมาตรฐาน
 */
export function validateStandardAddress(addr = {}, options = { requireRecipient: true }) {
  const { requireRecipient = true } = options;
  const missingFields = [];

  if (requireRecipient) {
    if (!String(addr.name || '').trim()) missingFields.push('ชื่อ-นามสกุลผู้รับ');
    const cleanPhone = String(addr.phone || '').replace(/\D/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 10) missingFields.push('เบอร์โทรศัพท์ (9-10 หลัก)');
  }

  if (!String(addr.addressNo || '').trim()) missingFields.push('บ้านเลขที่ / ซอย / ถนน');
  if (!String(addr.subDistrict || '').trim()) missingFields.push('ตำบล / แขวง');
  if (!String(addr.district || '').trim()) missingFields.push('อำเภอ / เขต');
  if (!String(addr.province || '').trim()) missingFields.push('จังหวัด');
  const cleanZip = String(addr.zipcode || '').replace(/\D/g, '');
  if (cleanZip.length !== 5) missingFields.push('รหัสไปรษณีย์ (5 หลัก)');

  return {
    isValid: missingFields.length === 0,
    missingFields,
    errorMessage: missingFields.length > 0 ? `กรุณาระบุข้อมูลให้ครบถ้วน: ${missingFields.join(', ')}` : '',
  };
}

/**
 * สร้าง Payload มาตรฐานสำหรับบันทึกลง Firestore คอลเลกชัน customers ให้เหมือนกันทั้งระบบ
 */
export function buildCustomerAddressFirestorePayload(addr = {}) {
  const cleanSub = cleanAreaPrefix(addr.subDistrict, 'subDistrict');
  const cleanDist = cleanAreaPrefix(addr.district, 'district');
  const cleanProv = cleanAreaPrefix(addr.province, 'province');
  const cleanZip = String(addr.zipcode || '').replace(/\D/g, '').slice(0, 5);
  const cleanAddrNo = String(addr.addressNo || '').trim();
  const formatted = formatStandardAddress(
    { ...addr, addressNo: cleanAddrNo, subDistrict: cleanSub, district: cleanDist, province: cleanProv, zipcode: cleanZip },
    { includeRecipient: false }
  );

  const payload = {
    addressNo: cleanAddrNo,
    subDistrict: cleanSub,
    district: cleanDist,
    province: cleanProv,
    zipcode: cleanZip,
    address: formatted,
    'ที่อยู่': formatted,
    col_4: formatted,
  };

  if (addr.name && String(addr.name).trim()) {
    payload.deliveryName = String(addr.name).trim();
  }
  if (addr.phone && String(addr.phone).replace(/\D/g, '')) {
    payload.deliveryPhone = String(addr.phone).replace(/\D/g, '');
  }

  return payload;
}
