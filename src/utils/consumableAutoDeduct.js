import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { getBranchStock, parseNumber } from './parse';
import { getFuzzyKey } from './fuzzy';

/**
 * ⚡ autoDeductConsumablesForService
 * ตัดสต็อกวัสดุสิ้นเปลืองอัตโนมัติเมื่อมีการทำบริการ / ตัดคอร์ส ที่ตรงกับคำสำคัญที่ตั้งค่าไว้
 * เช่น บริการ "สปาเย็น>>มาร์คตามสภาพผิว" ตรงกับ keyword "มาร์ค" → หักมาร์คหน้า 1 ซองอัตโนมัติ
 */
export async function autoDeductConsumablesForService({
  products = [],
  serviceText = '',
  branch = 'เฉวง',
  qtyMultiplier = 1,
  staffName = 'ระบบอัตโนมัติ',
  refNote = '',
}) {
  try {
    const cleanText = String(serviceText || '').trim().toLowerCase();
    if (!cleanText || !Array.isArray(products) || products.length === 0) {
      return [];
    }

    const targetBranch = String(branch || 'เฉวง').trim();
    const mult = Math.max(1, Number(qtyMultiplier) || 1);

    const matchedItems = [];
    products.forEach((p) => {
      if (!p || (!p.isConsumable && !p.isStoreUseOnly)) return;
      const keywords = Array.isArray(p.autoDeductKeywords)
        ? p.autoDeductKeywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
        : [];
      if (keywords.length === 0) return;

      const matchedKeyword = keywords.find((kw) => cleanText.includes(kw));
      if (!matchedKeyword) return;

      const perUse = parseNumber(p.autoDeductQty ?? 1);
      if (perUse <= 0) return;

      const deductQty = Number((perUse * mult).toFixed(2));
      const currentStock = getBranchStock(p, targetBranch);
      const nextStock = Number(Math.max(0, currentStock - deductQty).toFixed(2));
      const pName = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2', 'name']) || 'วัสดุสิ้นเปลือง').trim();
      const unit = String(p.unit || getFuzzyKey(p, ['หน่วย', 'col_5']) || 'ชิ้น').trim();
      const costPrice = parseNumber(p.costPrice ?? p['ราคาทุน'] ?? 0);

      matchedItems.push({
        product: p,
        productName: pName,
        unit,
        costPrice,
        matchedKeyword,
        deductQty,
        currentStock,
        nextStock,
      });
    });

    if (matchedItems.length === 0) return [];

    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();

    matchedItems.forEach((m) => {
      const nextStockByBranch = {
        ...(m.product.stock_by_branch || {}),
        [targetBranch]: m.nextStock,
      };
      batch.set(
        doc(db, 'products', m.product.id),
        {
          stock_by_branch: nextStockByBranch,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      batch.set(doc(collection(db, 'inventory_logs')), {
        productId: m.product.id,
        productName: m.productName,
        branch: targetBranch,
        type: 'CONSUMABLE_AUTO',
        logCategory: 'CONSUMABLE',
        qty: -m.deductQty,
        unit: m.unit,
        unitCost: m.costPrice,
        matchedKeyword: m.matchedKeyword,
        reason: `ตัดอัตโนมัติ (${m.matchedKeyword})${refNote ? ` • ${refNote}` : ''}`,
        createdBy: staffName || 'ระบบอัตโนมัติ',
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
    return matchedItems;
  } catch (err) {
    console.warn('autoDeductConsumablesForService error:', err);
    return [];
  }
}

