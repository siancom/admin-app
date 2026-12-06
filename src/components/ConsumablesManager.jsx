import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  FlaskConical,
  AlertTriangle,
  PackagePlus,
  Minus,
  ClipboardCopy,
  Check,
  Edit3,
  Trash2,
  X,
  Clock,
  Sparkles,
  History,
  CheckCircle2,
  Droplets,
  Receipt,
  Loader2,
  Zap,
} from 'lucide-react';
import { collection, doc, writeBatch, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../config/firebase';
import { parseNumber, getBranchStock, getLocalYYYYMMDD, normalizeBranchName } from '../utils/parse';
import { getFuzzyKey } from '../utils/fuzzy';

const CONSUMABLE_CATEGORIES = [
  { id: 'all', label: 'ทั้งหมด', emoji: '📦' },
  { id: 'mask', label: 'มาร์คหน้า', emoji: '🧖' },
  { id: 'gel_cream', label: 'เจล / ครีมทรีตเมนต์', emoji: '🧴' },
  { id: 'disposable', label: 'สำลี / ก๊อซ / ถุงมือ / เข็ม', emoji: '🩹' },
  { id: 'bed_clean', label: 'น้ำยา / อุปกรณ์เตียง', emoji: '✨' },
];

const UNIT_PRESETS = ['ซอง', 'แผ่น', 'ขวด', 'กระปุก', 'หลอด', 'ห่อ', 'กล่อง', 'แพ็ค', 'ชิ้น'];

const AUTO_DEDUCT_SERVICE_PRESETS = [
  'มาร์ค',
  'กดสิว',
  'IPL',
  'RF',
  'เมโส',
  'โฟโน',
  'สปาเย็น',
  'โอโซน',
  'ขัดหน้า',
  'จี้ไฝ',
  'ทรีตเมนต์',
  'ทำหน้า',
];

const STARTER_CONSUMABLES = [
  { name: 'เจล RF / อัลตร้าซาวด์ (1,000 ml)', consumableCategory: 'gel_cream', unit: 'ขวด', minStock: 2, costPrice: 280, trackOpenBottle: true, autoDeductKeywords: ['rf'], autoDeductQty: 0.05 },
  { name: 'เจล IPL คูลลิ่ง (1,000 ml)', consumableCategory: 'gel_cream', unit: 'ขวด', minStock: 2, costPrice: 250, trackOpenBottle: true, autoDeductKeywords: ['ipl'], autoDeductQty: 0.05 },
  { name: 'มาร์คหน้าทองคำ / คอลลาเจน', consumableCategory: 'mask', unit: 'ซอง', minStock: 20, costPrice: 25, trackOpenBottle: false, autoDeductKeywords: ['มาร์ค'], autoDeductQty: 1 },
  { name: 'ผงมาร์คหน้ายาง (Rubber Mask)', consumableCategory: 'mask', unit: 'ถุง', minStock: 3, costPrice: 350, trackOpenBottle: true, autoDeductKeywords: [], autoDeductQty: 1 },
  { name: 'สำลีแผ่นรีดขอบ (ห่อใหญ่)', consumableCategory: 'disposable', unit: 'ห่อ', minStock: 5, costPrice: 45, trackOpenBottle: false, autoDeductKeywords: [], autoDeductQty: 1 },
  { name: 'ผ้าก๊อซเช็ดหน้า (แพ็ค)', consumableCategory: 'disposable', unit: 'แพ็ค', minStock: 5, costPrice: 55, trackOpenBottle: false, autoDeductKeywords: [], autoDeductQty: 1 },
  { name: 'ถุงมือไนไตร (กล่อง 100 ชิ้น)', consumableCategory: 'disposable', unit: 'กล่อง', minStock: 3, costPrice: 120, trackOpenBottle: true, autoDeductKeywords: [], autoDeductQty: 1 },
  { name: 'เข็มกดสิว / ไม้พันสำลีปลอดเชื้อ', consumableCategory: 'disposable', unit: 'กล่อง', minStock: 3, costPrice: 90, trackOpenBottle: false, autoDeductKeywords: ['กดสิว'], autoDeductQty: 0.05 },
  { name: 'คลีนซิ่งน้ำนมเช็ดหน้า (500 ml)', consumableCategory: 'gel_cream', unit: 'ขวด', minStock: 2, costPrice: 320, trackOpenBottle: true, autoDeductKeywords: [], autoDeductQty: 1 },
  { name: 'กระดาษปูเตียงแบบม้วน / แผ่น', consumableCategory: 'bed_clean', unit: 'ม้วน', minStock: 2, costPrice: 180, trackOpenBottle: true, autoDeductKeywords: [], autoDeductQty: 1 },
];

/**
 * 🧪 ConsumablesManager
 * ระบบจัดการวัสดุสิ้นเปลือง (มาร์ค, เจล, สำลี, ก๊อซ, ถุงมือ, อุปกรณ์เตียง) แบบครบวงจร
 * - แยกสต็อกตามสาขา + จุดสั่งซื้อขั้นต่ำ (Min Stock) + แจ้งเตือนใกล้หมด
 * - เบิกใช้ด่วน (-1) & ระบบ "เปิดขวดใหม่ / กำลังใช้หน้าเตียง"
 * - รับของเข้าคลัง + ลงรายจ่ายเข้าหน้าการเงิน (expenses) อัตโนมัติ
 * - สร้างรายการสั่งซื้อของใกล้หมด (Low-Stock PO) กดคัดลอกส่ง LINE ได้ทันที
 * - ประวัติการเบิกใช้และรับเข้าย้อนหลัง
 */
export default function ConsumablesManager({
  products = [],
  branches = [],
  globalBranch,
  user,
  inventoryLogs = [],
  triggerToast,
}) {
  const activeBranches = useMemo(() => {
    const list = (branches || [])
      .filter((b) => b && !b.isMaintenance)
      .map((b) => String(b.name || b.id || '').trim())
      .filter(Boolean);
    return list.length > 0 ? list : [globalBranch || 'เฉวง'];
  }, [branches, globalBranch]);

  const [selectedBranch, setSelectedBranch] = useState(() => {
    const normG = normalizeBranchName(globalBranch);
    const matched = activeBranches.find((b) => normalizeBranchName(b) === normG);
    return matched || activeBranches[0] || 'เฉวง';
  });

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showLogsPanel, setShowLogsPanel] = useState(false);

  // Add / Edit Modal
  const [formModal, setFormModal] = useState({ open: false, editingItem: null });
  const [itemForm, setItemForm] = useState({
    name: '',
    consumableCategory: 'mask',
    unit: 'ซอง',
    stock: '0',
    minStock: '5',
    costPrice: '',
    supplier: '',
    trackOpenBottle: false,
    autoDeductKeywords: [],
    autoDeductCustomKeyword: '',
    autoDeductQty: '1',
    note: '',
  });

  // Stock-In Modal
  const [stockInModal, setStockInModal] = useState({ open: false, item: null });
  const [stockInData, setStockInData] = useState({
    qty: '1',
    unitCost: '',
    supplier: '',
    note: '',
    recordExpense: true,
  });

  // Low-Stock PO Modal
  const [showPoModal, setShowPoModal] = useState(false);
  const [poCopied, setPoCopied] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  // ดึงรายการวัสดุสิ้นเปลืองทั้งหมดจาก products (isStoreUseOnly === true หรือ isConsumable === true)
  const consumables = useMemo(() => {
    return (products || [])
      .filter((p) => p && (p.isConsumable === true || p.isStoreUseOnly === true))
      .map((p) => {
        const name = String(getFuzzyKey(p, ['ชื่อสินค้า', 'col_2', 'name']) || 'ไม่มีชื่อ').trim();
        const unit = String(p.unit || getFuzzyKey(p, ['หน่วย', 'col_5']) || 'ชิ้น').trim();
        const stock = getBranchStock(p, selectedBranch);
        const minStock = Math.max(0, parseNumber(p.minStock ?? 5));
        const costPrice = parseNumber(p.costPrice ?? p['ราคาทุน'] ?? getFuzzyKey(p, ['ราคาทุน', 'ต้นทุน', 'cost']) ?? 0);
        const category = p.consumableCategory || 'gel_cream';
        const openedMap = p.opened_by_branch || {};
        const openedInfo = openedMap[selectedBranch] || openedMap[normalizeBranchName(selectedBranch)] || null;
        const isLow = stock <= minStock;
        return {
          ...p,
          _name: name,
          _unit: unit,
          _stock: stock,
          _minStock: minStock,
          _costPrice: costPrice,
          _category: category,
          _openedInfo: openedInfo,
          _isLow: isLow,
          _trackOpenBottle: Boolean(p.trackOpenBottle || ['ขวด', 'กระปุก', 'ถุง', 'กล่อง', 'ม้วน', 'หลอด'].includes(unit)),
        };
      })
      .sort((a, b) => {
        if (a._isLow !== b._isLow) return a._isLow ? -1 : 1;
        return a._name.localeCompare(b._name, 'th');
      });
  }, [products, selectedBranch]);

  const filteredConsumables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return consumables.filter((item) => {
      if (selectedCategory !== 'all' && item._category !== selectedCategory) return false;
      if (onlyLowStock && !item._isLow) return false;
      if (q && !item._name.toLowerCase().includes(q) && !String(item.supplier || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [consumables, selectedCategory, onlyLowStock, searchQuery]);

  const lowStockItems = useMemo(() => consumables.filter((c) => c._isLow), [consumables]);

  const kpiStats = useMemo(() => {
    const openedCount = consumables.filter((c) => Boolean(c._openedInfo?.openedAt)).length;
    const totalValue = consumables.reduce((sum, c) => sum + c._stock * c._costPrice, 0);
    return {
      total: consumables.length,
      lowCount: lowStockItems.length,
      openedCount,
      totalValue,
    };
  }, [consumables, lowStockItems]);

  const consumableLogs = useMemo(() => {
    const consumableIdSet = new Set(consumables.map((c) => c.id));
    return (inventoryLogs || [])
      .filter(
        (l) =>
          l &&
          (l.logCategory === 'CONSUMABLE' ||
            l.type === 'CONSUMABLE_USE' ||
            l.type === 'CONSUMABLE_OPEN' ||
            l.type === 'CONSUMABLE_IN' ||
            consumableIdSet.has(l.productId))
      )
      .filter((l) => !selectedBranch || !l.branch || normalizeBranchName(l.branch) === normalizeBranchName(selectedBranch))
      .sort((a, b) => {
        const ta = a.createdAt?.seconds ? a.createdAt.seconds * 1000 : new Date(a.createdAt || 0).getTime();
        const tb = b.createdAt?.seconds ? b.createdAt.seconds * 1000 : new Date(b.createdAt || 0).getTime();
        return tb - ta;
      })
      .slice(0, 60);
  }, [inventoryLogs, consumables, selectedBranch]);

  const openAddModal = () => {
    setItemForm({
      name: '',
      consumableCategory: 'mask',
      unit: 'ซอง',
      stock: '0',
      minStock: '5',
      costPrice: '',
      supplier: '',
      trackOpenBottle: false,
      autoDeductKeywords: [],
      autoDeductCustomKeyword: '',
      autoDeductQty: '1',
      note: '',
    });
    setFormModal({ open: true, editingItem: null });
  };

  const openEditModal = (item) => {
    setItemForm({
      name: item._name,
      consumableCategory: item._category,
      unit: item._unit,
      stock: String(item._stock),
      minStock: String(item._minStock),
      costPrice: item._costPrice ? String(item._costPrice) : '',
      supplier: item.supplier || '',
      trackOpenBottle: Boolean(item._trackOpenBottle),
      autoDeductKeywords: Array.isArray(item.autoDeductKeywords) ? item.autoDeductKeywords : [],
      autoDeductCustomKeyword: '',
      autoDeductQty: item.autoDeductQty !== undefined ? String(item.autoDeductQty) : '1',
      note: item.details || item.note || '',
    });
    setFormModal({ open: true, editingItem: item });
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    if (!itemForm.name.trim()) return triggerToast('กรุณาระบุชื่อวัสดุสิ้นเปลือง', 'error');
    setIsBusy(true);
    try {
      const stockNum = Math.max(0, parseNumber(itemForm.stock));
      const minNum = Math.max(0, parseNumber(itemForm.minStock));
      const costNum = Math.max(0, parseNumber(itemForm.costPrice));
      const extraKws = String(itemForm.autoDeductCustomKeyword || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const finalKeywords = Array.from(
        new Set([...(itemForm.autoDeductKeywords || []), ...extraKws].map((s) => String(s).trim()).filter(Boolean))
      );
      const finalAutoQty = Math.max(0.01, parseNumber(itemForm.autoDeductQty || 1) || 1);
      const batch = writeBatch(db);

      if (formModal.editingItem) {
        const existing = formModal.editingItem;
        const nextStockByBranch = { ...(existing.stock_by_branch || {}), [selectedBranch]: stockNum };
        batch.set(
          doc(db, 'products', existing.id),
          {
            ชื่อสินค้า: itemForm.name.trim(),
            col_2: itemForm.name.trim(),
            name: itemForm.name.trim(),
            unit: itemForm.unit.trim() || 'ชิ้น',
            consumableCategory: itemForm.consumableCategory,
            minStock: minNum,
            costPrice: costNum,
            ราคาทุน: costNum,
            supplier: itemForm.supplier.trim(),
            trackOpenBottle: Boolean(itemForm.trackOpenBottle),
            autoDeductKeywords: finalKeywords,
            autoDeductQty: finalAutoQty,
            details: itemForm.note.trim(),
            isStoreUseOnly: true,
            isConsumable: true,
            stock_by_branch: nextStockByBranch,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
        await batch.commit();
        triggerToast('แก้ไขรายการวัสดุสิ้นเปลืองเรียบร้อย', 'success');
      } else {
        const code = `CON-${Date.now().toString().slice(-5)}`;
        const newRef = doc(collection(db, 'products'));
        batch.set(newRef, {
          รหัส: code,
          col_1: code,
          ชื่อสินค้า: itemForm.name.trim(),
          col_2: itemForm.name.trim(),
          name: itemForm.name.trim(),
          หมวดหมู่: 'วัสดุสิ้นเปลือง',
          consumableCategory: itemForm.consumableCategory,
          unit: itemForm.unit.trim() || 'ชิ้น',
          ราคา: 0,
          ราคาสมาชิก: 0,
          costPrice: costNum,
          ราคาทุน: costNum,
          minStock: minNum,
          supplier: itemForm.supplier.trim(),
          trackOpenBottle: Boolean(itemForm.trackOpenBottle),
          autoDeductKeywords: finalKeywords,
          autoDeductQty: finalAutoQty,
          details: itemForm.note.trim(),
          isStoreUseOnly: true,
          isConsumable: true,
          stock_by_branch: { [selectedBranch]: stockNum },
          createdAt: new Date().toISOString(),
        });
        if (stockNum > 0) {
          batch.set(doc(collection(db, 'inventory_logs')), {
            productId: newRef.id,
            productName: itemForm.name.trim(),
            branch: selectedBranch,
            type: 'CONSUMABLE_IN',
            logCategory: 'CONSUMABLE',
            qty: stockNum,
            unit: itemForm.unit.trim() || 'ชิ้น',
            unitCost: costNum,
            reason: 'ตั้งยอดวัสดุสิ้นเปลืองเริ่มต้น',
            createdBy: user?.name || 'พนักงาน',
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
        triggerToast(`เพิ่ม "${itemForm.name.trim()}" เข้าคลังวัสดุสิ้นเปลืองแล้ว`, 'success');
      }
      setFormModal({ open: false, editingItem: null });
    } catch (err) {
      console.error(err);
      triggerToast('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  // ⚡ เพิ่มชุดวัสดุสิ้นเปลืองเริ่มต้นของคลินิกความงาม
  const handleSeedStarterPack = async () => {
    if (!window.confirm(`ต้องการเพิ่มชุดวัสดุสิ้นเปลืองมาตรฐาน ${STARTER_CONSUMABLES.length} รายการ (เจล RF, เจล IPL, มาร์ค, สำลี, ก๊อซ, ถุงมือ ฯลฯ) เข้าสาขา ${selectedBranch} ใช่หรือไม่?`)) {
      return;
    }
    setIsBusy(true);
    try {
      const existingNames = new Set(consumables.map((c) => c._name.toLowerCase()));
      const batch = writeBatch(db);
      let added = 0;
      STARTER_CONSUMABLES.forEach((tpl, idx) => {
        if (existingNames.has(tpl.name.toLowerCase())) return;
        const code = `CON-${Date.now().toString().slice(-4)}${idx}`;
        batch.set(doc(collection(db, 'products')), {
          รหัส: code,
          col_1: code,
          ชื่อสินค้า: tpl.name,
          col_2: tpl.name,
          name: tpl.name,
          หมวดหมู่: 'วัสดุสิ้นเปลือง',
          consumableCategory: tpl.consumableCategory,
          unit: tpl.unit,
          ราคา: 0,
          ราคาสมาชิก: 0,
          costPrice: tpl.costPrice,
          ราคาทุน: tpl.costPrice,
          minStock: tpl.minStock,
          trackOpenBottle: tpl.trackOpenBottle,
          autoDeductKeywords: tpl.autoDeductKeywords || [],
          autoDeductQty: tpl.autoDeductQty ?? 1,
          isStoreUseOnly: true,
          isConsumable: true,
          stock_by_branch: { [selectedBranch]: 0 },
          createdAt: new Date().toISOString(),
        });
        added++;
      });
      if (added === 0) {
        triggerToast('มีรายการมาตรฐานครบอยู่ในระบบแล้ว', 'info');
      } else {
        await batch.commit();
        triggerToast(`เพิ่มชุดวัสดุสิ้นเปลืองมาตรฐาน ${added} รายการสำเร็จ`, 'success');
      }
    } catch (err) {
      console.error(err);
      triggerToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  // ⚡ กดเบิกใช้วัสดุไว (-1)
  const handleQuickConsume = async (item, qty = 1, isOpenBottle = false) => {
    if (item._stock < qty) {
      return triggerToast(`สต็อก "${item._name}" ที่สาขา ${selectedBranch} ไม่เพียงพอ (เหลือ ${item._stock} ${item._unit})`, 'error');
    }
    setIsBusy(true);
    try {
      const newStock = Math.max(0, item._stock - qty);
      const nextStockByBranch = { ...(item.stock_by_branch || {}), [selectedBranch]: newStock };
      const updatePayload = {
        stock_by_branch: nextStockByBranch,
        updatedAt: new Date().toISOString(),
      };
      if (isOpenBottle) {
        updatePayload.opened_by_branch = {
          ...(item.opened_by_branch || {}),
          [selectedBranch]: {
            openedAt: new Date().toISOString(),
            openedBy: user?.name || 'พนักงาน',
          },
        };
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'products', item.id), updatePayload, { merge: true });
      batch.set(doc(collection(db, 'inventory_logs')), {
        productId: item.id,
        productName: item._name,
        branch: selectedBranch,
        type: isOpenBottle ? 'CONSUMABLE_OPEN' : 'CONSUMABLE_USE',
        logCategory: 'CONSUMABLE',
        qty: -qty,
        unit: item._unit,
        unitCost: item._costPrice,
        reason: isOpenBottle ? `เปิด${item._unit}ใหม่ใช้หน้าเตียง` : `เบิกใช้วัสดุสิ้นเปลือง ${qty} ${item._unit}`,
        createdBy: user?.name || 'พนักงาน',
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      triggerToast(
        isOpenBottle
          ? `เปิด "${item._name}" ${item._unit}ใหม่แล้ว (เหลือในสต็อก ${newStock} ${item._unit})`
          : `เบิกใช้ "${item._name}" -${qty} ${item._unit} (เหลือ ${newStock})`,
        'success'
      );
    } catch (err) {
      console.error(err);
      triggerToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  // ✅ แจ้งว่าขวดที่เปิดใช้อยู่หมดแล้ว
  const handleFinishOpenedBottle = async (item) => {
    setIsBusy(true);
    try {
      const nextOpened = { ...(item.opened_by_branch || {}) };
      delete nextOpened[selectedBranch];
      await updateDoc(doc(db, 'products', item.id), {
        opened_by_branch: nextOpened,
        updatedAt: new Date().toISOString(),
      });
      triggerToast(`บันทึกว่า "${item._name}" ขวดที่เปิดใช้อยู่หมดแล้ว`, 'info');
    } catch (err) {
      console.error(err);
      triggerToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  // 📥 รับวัสดุสิ้นเปลืองเข้าคลัง + ลงรายจ่ายเข้าหน้าการเงินอัตโนมัติ
  const handleConfirmStockIn = async (e) => {
    e.preventDefault();
    const item = stockInModal.item;
    if (!item) return;
    const qty = Math.max(1, parseNumber(stockInData.qty));
    const unitCost = Math.max(0, parseNumber(stockInData.unitCost));
    const totalExpense = qty * unitCost;

    setIsBusy(true);
    try {
      const newStock = item._stock + qty;
      const nextStockByBranch = { ...(item.stock_by_branch || {}), [selectedBranch]: newStock };
      const batch = writeBatch(db);

      batch.set(
        doc(db, 'products', item.id),
        {
          stock_by_branch: nextStockByBranch,
          ...(unitCost > 0 ? { costPrice: unitCost, ราคาทุน: unitCost } : {}),
          ...(stockInData.supplier.trim() ? { supplier: stockInData.supplier.trim() } : {}),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      batch.set(doc(collection(db, 'inventory_logs')), {
        productId: item.id,
        productName: item._name,
        branch: selectedBranch,
        type: 'CONSUMABLE_IN',
        logCategory: 'CONSUMABLE',
        qty,
        unit: item._unit,
        unitCost,
        supplier: stockInData.supplier.trim(),
        reason: stockInData.note.trim() || `รับเข้าวัสดุสิ้นเปลือง +${qty} ${item._unit}`,
        createdBy: user?.name || 'พนักงาน',
        createdAt: serverTimestamp(),
      });

      if (stockInData.recordExpense && totalExpense > 0) {
        batch.set(doc(collection(db, 'expenses')), {
          date: getLocalYYYYMMDD(),
          branch: selectedBranch,
          category: 'วัสดุสิ้นเปลือง / อุปกรณ์คลินิก',
          amount: totalExpense,
          note: `[วัสดุสิ้นเปลือง] ซื้อ ${item._name} จำนวน ${qty} ${item._unit} (@฿${unitCost.toLocaleString()})${stockInData.supplier.trim() ? ` • ร้าน ${stockInData.supplier.trim()}` : ''}${stockInData.note.trim() ? ` • ${stockInData.note.trim()}` : ''}`,
          createdBy: user?.name || 'พนักงาน',
          createdAt: new Date().toISOString(),
        });
      }

      await batch.commit();
      triggerToast(
        stockInData.recordExpense && totalExpense > 0
          ? `รับเข้า "${item._name}" +${qty} ${item._unit} และลงรายจ่าย ฿${totalExpense.toLocaleString()} แล้ว`
          : `รับเข้า "${item._name}" +${qty} ${item._unit} เรียบร้อย`,
        'success'
      );
      setStockInModal({ open: false, item: null });
    } catch (err) {
      console.error(err);
      triggerToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteItem = async (item) => {
    if (!window.confirm(`ต้องการลบวัสดุสิ้นเปลือง "${item._name}" ออกจากระบบใช่หรือไม่?`)) return;
    setIsBusy(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'products', item.id));
      batch.set(doc(collection(db, 'inventory_logs')), {
        productId: item.id,
        productName: item._name,
        branch: selectedBranch,
        type: 'DELETE',
        logCategory: 'CONSUMABLE',
        qty: 0,
        reason: 'ลบรายการวัสดุสิ้นเปลือง',
        createdBy: user?.name || 'พนักงาน',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      triggerToast(`ลบ "${item._name}" เรียบร้อย`, 'success');
    } catch (err) {
      console.error(err);
      triggerToast('ลบไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsBusy(false);
    }
  };

  // 📋 สร้างข้อความสั่งซื้อรายการใกล้หมดสำหรับคัดลอกส่ง LINE
  const poText = useMemo(() => {
    if (lowStockItems.length === 0) return '';
    const todayStr = new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
    let totalEst = 0;
    const lines = lowStockItems.map((item, idx) => {
      const suggestedQty = Math.max(1, item._minStock * 2 - item._stock);
      const est = suggestedQty * item._costPrice;
      totalEst += est;
      return `${idx + 1}. ${item._name} — สั่ง ${suggestedQty} ${item._unit} (เหลือ ${item._stock}/${item._minStock})${est > 0 ? ` ~฿${est.toLocaleString()}` : ''}`;
    });
    return [
      `📦 รายการสั่งซื้อวัสดุสิ้นเปลือง (สาขา${selectedBranch})`,
      `วันที่ ${todayStr}`,
      `────────────────`,
      ...lines,
      `────────────────`,
      `รวม ${lowStockItems.length} รายการ${totalEst > 0 ? ` • ประมาณการ ฿${totalEst.toLocaleString()}` : ''}`,
    ].join('\n');
  }, [lowStockItems, selectedBranch]);

  const handleCopyPo = async () => {
    try {
      await navigator.clipboard.writeText(poText);
      setPoCopied(true);
      triggerToast('คัดลอกรายการสั่งซื้อแล้ว วางส่ง LINE ได้เลย!', 'success');
      setTimeout(() => setPoCopied(false), 2500);
    } catch {
      triggerToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณากดเลือกข้อความแล้วคัดลอก', 'error');
    }
  };

  const formatShortDate = (iso) => {
    if (!iso) return '-';
    const d = iso?.seconds ? new Date(iso.seconds * 1000) : new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="space-y-4">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50 border border-violet-200/80">
          <div className="text-[11px] font-bold text-violet-700">รายการทั้งหมด ({selectedBranch})</div>
          <div className="text-2xl font-black text-violet-900 mt-1">{kpiStats.total}</div>
          <div className="text-[10px] font-semibold text-violet-500 mt-0.5">วัสดุสิ้นเปลือง / ของใช้ในร้าน</div>
        </div>

        <button
          type="button"
          onClick={() => setOnlyLowStock((prev) => !prev)}
          className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
            onlyLowStock
              ? 'bg-rose-600 text-white border-rose-700 shadow-md'
              : kpiStats.lowCount > 0
                ? 'bg-gradient-to-br from-rose-50 to-amber-50 border-rose-200 hover:border-rose-400'
                : 'bg-emerald-50/70 border-emerald-200'
          }`}
        >
          <div className={`text-[11px] font-bold flex items-center gap-1 ${onlyLowStock ? 'text-rose-100' : kpiStats.lowCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            <AlertTriangle size={12} /> ใกล้หมด / ต่ำกว่าขั้นต่ำ
          </div>
          <div className={`text-2xl font-black mt-1 ${onlyLowStock ? 'text-white' : kpiStats.lowCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {kpiStats.lowCount}
          </div>
          <div className={`text-[10px] font-semibold mt-0.5 ${onlyLowStock ? 'text-rose-100' : 'text-slate-500'}`}>
            {onlyLowStock ? 'กำลังกรองเฉพาะของใกล้หมด' : 'แตะเพื่อกรองดูรายการใกล้หมด'}
          </div>
        </button>

        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-cyan-50 to-sky-50 border border-cyan-200/80">
          <div className="text-[11px] font-bold text-cyan-700 flex items-center gap-1">
            <Droplets size={12} /> เปิดใช้งานอยู่หน้าเตียง
          </div>
          <div className="text-2xl font-black text-cyan-900 mt-1">{kpiStats.openedCount}</div>
          <div className="text-[10px] font-semibold text-cyan-600 mt-0.5">ขวด / กระปุก ที่เปิดใช้แล้ว</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200/80">
          <div className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
            <Receipt size={12} /> มูลค่าสต็อกคงเหลือ
          </div>
          <div className="text-2xl font-black text-emerald-900 mt-1">฿{kpiStats.totalValue.toLocaleString()}</div>
          <div className="text-[10px] font-semibold text-emerald-600 mt-0.5">คำนวณจากราคาทุน × คงเหลือ</div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200/80">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-black text-slate-800 outline-none focus:border-violet-400"
          >
            {activeBranches.map((br) => (
              <option key={br} value={br}>
                สาขา {br}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหามาร์ค, เจล, สำลี, ร้านค้า..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-violet-400"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLogsPanel((prev) => !prev)}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors cursor-pointer ${
              showLogsPanel
                ? 'bg-slate-800 text-white border-slate-800'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <History size={14} /> ประวัติเบิกใช้ ({consumableLogs.length})
          </button>

          <button
            type="button"
            onClick={() => setShowPoModal(true)}
            disabled={lowStockItems.length === 0}
            className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              lowStockItems.length > 0
                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <ClipboardCopy size={14} /> สั่งซื้อของใกล้หมด ({lowStockItems.length})
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={15} /> เพิ่มวัสดุสิ้นเปลือง
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CONSUMABLE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 border ${
              selectedCategory === cat.id
                ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-violet-50'
            }`}
          >
            <span>{cat.emoji}</span>
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      {/* History Logs Drawer (Collapsible) */}
      {showLogsPanel && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <History size={14} className="text-violet-600" /> ประวัติเบิกใช้ / เปิดขวด / รับเข้าล่าสุด (สาขา {selectedBranch})
            </h4>
            <button
              type="button"
              onClick={() => setShowLogsPanel(false)}
              className="text-xs font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              ซ่อน
            </button>
          </div>
          {consumableLogs.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4 font-bold">ยังไม่มีประวัติการเบิกใช้วัสดุสิ้นเปลือง</p>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {consumableLogs.map((log) => {
                const isIn = log.type === 'CONSUMABLE_IN' || Number(log.qty) > 0;
                const isOpen = log.type === 'CONSUMABLE_OPEN';
                const isAuto = log.type === 'CONSUMABLE_AUTO';
                return (
                  <div
                    key={log.id}
                    className="bg-white px-3 py-2 rounded-xl border border-slate-100 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-black shrink-0 ${
                            isIn
                              ? 'bg-emerald-100 text-emerald-700'
                              : isAuto
                                ? 'bg-violet-100 text-violet-700'
                                : isOpen
                                  ? 'bg-cyan-100 text-cyan-700'
                                  : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {isIn ? 'รับเข้า' : isAuto ? '⚡ ตัดอัตโนมัติ' : isOpen ? 'เปิดขวด' : 'เบิกใช้'}
                        </span>
                        <span className="truncate">{log.productName}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {formatShortDate(log.createdAt)} • โดย {log.createdBy || '-'} {log.reason ? `• ${log.reason}` : ''}
                      </div>
                    </div>
                    <span className={`font-black shrink-0 ${isIn ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {isIn ? `+${Math.abs(Number(log.qty || 0))}` : `-${Math.abs(Number(log.qty || 0))}`} {log.unit || ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Grid */}
      {filteredConsumables.length === 0 ? (
        <div className="text-center py-12 bg-slate-50/70 rounded-3xl border border-dashed border-slate-200 space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-100 text-violet-600 flex items-center justify-center">
            <FlaskConical size={28} />
          </div>
          <div>
            <h4 className="text-base font-black text-slate-800">
              {consumables.length === 0 ? 'ยังไม่มีรายการวัสดุสิ้นเปลืองในระบบ' : 'ไม่พบรายการที่ค้นหา'}
            </h4>
            <p className="text-xs font-medium text-slate-500 mt-1">
              {consumables.length === 0
                ? 'กดเพิ่มรายการเอง หรือกดโหลดชุดมาตรฐานคลินิก (เจล RF, เจล IPL, มาร์ค, สำลี, ก๊อซ, ถุงมือ) ได้ทันที'
                : 'ลองล้างคำค้นหาหรือเปลี่ยนหมวดหมู่ดูครับ'}
            </p>
          </div>
          {consumables.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSeedStarterPack}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles size={15} /> โหลดชุดวัสดุมาตรฐานคลินิก (10 รายการ)
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={15} /> เพิ่มรายการเอง
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredConsumables.map((item) => {
            const catMeta = CONSUMABLE_CATEGORIES.find((c) => c.id === item._category) || CONSUMABLE_CATEGORIES[0];
            const ratio = item._minStock > 0 ? Math.min(100, Math.round((item._stock / (item._minStock * 2)) * 100)) : 100;
            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                  item._isLow
                    ? 'bg-gradient-to-br from-rose-50/70 via-white to-amber-50/40 border-rose-200 shadow-xs'
                    : 'bg-white border-slate-200/90 hover:border-violet-300 shadow-2xs'
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                        {catMeta.emoji} {catMeta.label}
                      </span>
                      {item._isLow && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 border border-rose-200 animate-pulse">
                          ⚠️ ใกล้หมด
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-black text-slate-800 leading-snug">{item._name}</h4>
                    <div className="text-[11px] font-semibold text-slate-400 mt-0.5">
                      {item._costPrice > 0 ? `ทุน ฿${item._costPrice.toLocaleString()}/${item._unit}` : `หน่วย: ${item._unit}`}
                      {item.supplier ? ` • ${item.supplier}` : ''}
                    </div>
                    {Array.isArray(item.autoDeductKeywords) && item.autoDeductKeywords.length > 0 && (
                      <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-extrabold">
                        <Zap size={10} className="shrink-0" />
                        <span className="truncate max-w-[200px]">
                          ตัดอัตโนมัติ: {item.autoDeductKeywords.join(', ')} (-{item.autoDeductQty ?? 1} {item._unit}/ครั้ง)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                      title="แก้ไข"
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="ลบ"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Stock Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-end justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 block">คงเหลือ ({selectedBranch})</span>
                      <span className={`text-2xl font-black leading-none ${item._isLow ? 'text-rose-600' : 'text-slate-800'}`}>
                        {item._stock}
                      </span>
                      <span className="text-xs font-bold text-slate-500 ml-1">{item._unit}</span>
                    </div>
                    <span className="text-[10px] font-bold text-slate-400">
                      จุดเตือนขั้นต่ำ: {item._minStock} {item._unit}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        item._isLow ? 'bg-rose-500' : ratio < 60 ? 'bg-amber-400' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(4, ratio)}%` }}
                    />
                  </div>
                </div>

                {/* Opened Bottle Banner */}
                {item._openedInfo?.openedAt && (
                  <div className="px-2.5 py-2 rounded-xl bg-cyan-50 border border-cyan-200 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-black text-cyan-900 flex items-center gap-1">
                        <Droplets size={12} className="text-cyan-600 shrink-0" />
                        <span>เปิดใช้อยู่หน้าเตียง</span>
                      </div>
                      <div className="text-[10px] text-cyan-700 truncate">
                        เปิดเมื่อ {formatShortDate(item._openedInfo.openedAt)} ({item._openedInfo.openedBy || '-'})
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleFinishOpenedBottle(item)}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-cyan-100 text-cyan-800 border border-cyan-300 text-[10px] font-black shrink-0 cursor-pointer"
                    >
                      ใช้หมดแล้ว
                    </button>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={isBusy || item._stock <= 0}
                    onClick={() => handleQuickConsume(item, 1, false)}
                    className="flex-1 py-2 px-2 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-700 border border-rose-200 text-xs font-black flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Minus size={13} /> เบิกใช้ 1
                  </button>

                  {item._trackOpenBottle && (
                    <button
                      type="button"
                      disabled={isBusy || item._stock <= 0}
                      onClick={() => handleQuickConsume(item, 1, true)}
                      className="flex-1 py-2 px-2 rounded-xl bg-cyan-50 hover:bg-cyan-100 disabled:opacity-40 text-cyan-800 border border-cyan-200 text-xs font-black flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      title={`หักสต็อก 1 ${item._unit} และบันทึกวันที่เปิดใช้`}
                    >
                      <Droplets size={13} /> เปิด{item._unit}ใหม่
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setStockInData({
                        qty: String(Math.max(1, item._minStock)),
                        unitCost: item._costPrice ? String(item._costPrice) : '',
                        supplier: item.supplier || '',
                        note: '',
                        recordExpense: true,
                      });
                      setStockInModal({ open: true, item });
                    }}
                    className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1 cursor-pointer transition-colors shrink-0"
                    title="รับวัสดุเข้าคลัง"
                  >
                    <PackagePlus size={14} /> รับเข้า
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ➕ Add / Edit Consumable Modal */}
      {formModal.open && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setFormModal({ open: false, editingItem: null })}
        >
          <form
            onSubmit={handleSaveItem}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-violet-600 to-indigo-600 text-white flex items-center justify-between">
              <h3 className="text-base font-black flex items-center gap-2">
                <FlaskConical size={18} />
                {formModal.editingItem ? 'แก้ไขวัสดุสิ้นเปลือง' : 'เพิ่มวัสดุสิ้นเปลืองใหม่'}
              </h3>
              <button
                type="button"
                onClick={() => setFormModal({ open: false, editingItem: null })}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">ชื่อวัสดุสิ้นเปลือง *</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  placeholder="เช่น เจล RF 1,000ml, มาร์คทองคำ, สำลีแผ่น..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 outline-none focus:border-violet-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">หมวดหมู่</label>
                  <select
                    value={itemForm.consumableCategory}
                    onChange={(e) => setItemForm({ ...itemForm, consumableCategory: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 outline-none"
                  >
                    {CONSUMABLE_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">หน่วยนับ</label>
                  <input
                    type="text"
                    list="consumable-units-list"
                    value={itemForm.unit}
                    onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-violet-400"
                  />
                  <datalist id="consumable-units-list">
                    {UNIT_PRESETS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">คงเหลือ ({selectedBranch})</label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.stock}
                    onChange={(e) => setItemForm({ ...itemForm, stock: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-black text-slate-800 outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">เตือนเมื่อต่ำกว่า</label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.minStock}
                    onChange={(e) => setItemForm({ ...itemForm, minStock: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-black text-rose-600 outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">ทุน/หน่วย (฿)</label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.costPrice}
                    onChange={(e) => setItemForm({ ...itemForm, costPrice: e.target.value })}
                    placeholder="0"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-black text-emerald-700 outline-none focus:border-violet-400"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">ร้านค้า / ซัพพลายเออร์ (ถ้ามี)</label>
                <input
                  type="text"
                  value={itemForm.supplier}
                  onChange={(e) => setItemForm({ ...itemForm, supplier: e.target.value })}
                  placeholder="เช่น Shopee, ร้านเวชภัณฑ์..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-violet-400"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-cyan-50/70 border border-cyan-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={itemForm.trackOpenBottle}
                  onChange={(e) => setItemForm({ ...itemForm, trackOpenBottle: e.target.checked })}
                  className="w-4 h-4 accent-cyan-600 rounded"
                />
                <span className="text-xs font-bold text-cyan-900">
                  เปิดใช้งานปุ่ม &quot;เปิดขวด/กระปุกใหม่&quot; เพื่อติดตามของที่เปิดใช้อยู่หน้าเตียง
                </span>
              </label>

              {/* ⚡ ตั้งค่าตัดสต็อกอัตโนมัติตามหัตถการ / บริการ */}
              <div className="p-3.5 rounded-2xl bg-violet-50/70 border border-violet-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-violet-900 flex items-center gap-1.5">
                    <Zap size={13} className="text-violet-600" />
                    ตัดสต็อกอัตโนมัติเมื่อทำหัตถการ
                  </span>
                  {itemForm.autoDeductKeywords.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setItemForm({ ...itemForm, autoDeductKeywords: [], autoDeductCustomKeyword: '' })}
                      className="text-[10px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      ล้างทั้งหมด
                    </button>
                  )}
                </div>
                <p className="text-[10px] font-semibold text-violet-700/80">
                  เลือกบริการที่ต้องการให้หักวัสดุนี้อัตโนมัติตอนตัดคอร์ส/คิดเงิน POS (ไม่เลือก = ตัดมือเอง)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {AUTO_DEDUCT_SERVICE_PRESETS.map((kw) => {
                    const active = itemForm.autoDeductKeywords.some((k) => k.toLowerCase() === kw.toLowerCase());
                    return (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => {
                          setItemForm((prev) => ({
                            ...prev,
                            autoDeductKeywords: active
                              ? prev.autoDeductKeywords.filter((k) => k.toLowerCase() !== kw.toLowerCase())
                              : [...prev.autoDeductKeywords, kw],
                          }));
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                          active
                            ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                            : 'bg-white text-violet-800 border-violet-200 hover:bg-violet-100'
                        }`}
                      >
                        {active ? `✓ ${kw}` : `+ ${kw}`}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-violet-700 block mb-1">คำค้นบริการเพิ่มเติม (คั่นด้วย ,)</label>
                    <input
                      type="text"
                      value={itemForm.autoDeductCustomKeyword}
                      onChange={(e) => setItemForm({ ...itemForm, autoDeductCustomKeyword: e.target.value })}
                      placeholder="เช่น พอกสด, เลเซอร์..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-violet-200 text-xs font-bold text-slate-800 outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-violet-700 block mb-1">ตัด/ครั้ง ({itemForm.unit || 'ชิ้น'})</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={itemForm.autoDeductQty}
                      onChange={(e) => setItemForm({ ...itemForm, autoDeductQty: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-violet-200 text-xs font-black text-violet-900 outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex gap-2">
              <button
                type="button"
                onClick={() => setFormModal({ open: false, editingItem: null })}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isBusy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                <span>บันทึก</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 📥 Stock-In + Auto Expense Modal */}
      {stockInModal.open && stockInModal.item && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setStockInModal({ open: false, item: null })}
        >
          <form
            onSubmit={handleConfirmStockIn}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <PackagePlus size={18} /> รับวัสดุเข้าคลัง ({selectedBranch})
                </h3>
                <p className="text-xs text-emerald-100 font-semibold truncate">{stockInModal.item._name}</p>
              </div>
              <button
                type="button"
                onClick={() => setStockInModal({ open: false, item: null })}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    จำนวนที่รับเข้า ({stockInModal.item._unit}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={stockInData.qty}
                    onChange={(e) => setStockInData({ ...stockInData, qty: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base font-black text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">ราคาทุนต่อ{stockInModal.item._unit} (฿)</label>
                  <input
                    type="number"
                    min="0"
                    value={stockInData.unitCost}
                    onChange={(e) => setStockInData({ ...stockInData, unitCost: e.target.value })}
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base font-black text-emerald-700 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">ร้านค้า / แหล่งซื้อ</label>
                <input
                  type="text"
                  value={stockInData.supplier}
                  onChange={(e) => setStockInData({ ...stockInData, supplier: e.target.value })}
                  placeholder="ระบุชื่อร้าน (ถ้ามี)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">หมายเหตุ</label>
                <input
                  type="text"
                  value={stockInData.note}
                  onChange={(e) => setStockInData({ ...stockInData, note: e.target.value })}
                  placeholder="เช่น รอบสั่งประจำเดือน..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stockInData.recordExpense}
                  onChange={(e) => setStockInData({ ...stockInData, recordExpense: e.target.checked })}
                  className="w-4 h-4 mt-0.5 accent-emerald-600 rounded"
                />
                <div className="text-xs">
                  <div className="font-black text-emerald-900">ลงบัญชีรายจ่ายหน้าการเงินอัตโนมัติ</div>
                  <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                    ยอดรายจ่าย: ฿{(Math.max(0, parseNumber(stockInData.qty)) * Math.max(0, parseNumber(stockInData.unitCost))).toLocaleString()} (หมวด: วัสดุสิ้นเปลือง / อุปกรณ์คลินิก)
                  </div>
                </div>
              </label>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex gap-2">
              <button
                type="button"
                onClick={() => setStockInModal({ open: false, item: null })}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isBusy ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />}
                <span>ยืนยันรับเข้าคลัง</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 📋 Auto Low-Stock Purchase Order Modal */}
      {showPoModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setShowPoModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-amber-500 to-orange-500 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-black flex items-center gap-2">
                  <ClipboardCopy size={18} /> รายการสั่งซื้อวัสดุใกล้หมด ({selectedBranch})
                </h3>
                <p className="text-xs text-amber-100 font-semibold">
                  คัดลอกข้อความด้านล่างส่ง LINE สั่งซัพพลายเออร์ได้ทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPoModal(false)}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <textarea
                readOnly
                rows={10}
                value={poText}
                className="w-full p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 leading-relaxed outline-none"
              />
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex gap-2">
              <button
                type="button"
                onClick={() => setShowPoModal(false)}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={handleCopyPo}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {poCopied ? <Check size={16} /> : <ClipboardCopy size={16} />}
                <span>{poCopied ? 'คัดลอกเรียบร้อย!' : 'คัดลอกข้อความส่ง LINE'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

