import React, { useState, useEffect } from 'react';
import { collection, doc, writeBatch, onSnapshot, setDoc } from 'firebase/firestore';
import {
  FileSpreadsheet,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  PlusCircle,
  Edit3,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Eye,
  Database,
  Clock,
  Zap,
} from 'lucide-react';
import { db } from '../config/firebase';

const DEFAULT_SHEET_ID = '1eBU1sObLCpvi9ldaBA3h6dVY93eGJQQxF-ZjIWRNpVo';

const SYNC_TABS = [
  {
    key: 'customers',
    label: 'รายชื่อทั้งหมด',
    collectionName: 'customers',
    gid: '0',
    desc: 'จับคู่จากเบอร์โทร (หรือชื่อ) • เพิ่มลูกค้าใหม่และเติมฟิลด์ที่ยังว่าง',
  },
  {
    key: 'courses',
    label: 'ใบคอส',
    collectionName: 'courses',
    gid: '650138217',
    desc: 'จับคู่จากเลขที่ใบคอส • เพิ่มใบคอร์สใหม่และเติมฟิลด์ที่ยังว่าง',
  },
  {
    key: 'histories',
    label: 'ประวัติการใช้บริการ',
    collectionName: 'histories',
    gid: '1363874209',
    desc: 'จับคู่จากเลขที่อ้างอิง / วันที่+ลูกค้า+รายการ • เพิ่มประวัติใหม่และเติมฟิลด์ที่ยังว่าง',
  },
];

// RFC-4180 CSV Parser (รองรับเครื่องหมายคำพูด, คอมม่าในช่อง และขึ้นบรรทัดใหม่ในช่อง)
function parseCSV(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function normStr(v) {
  return String(v ?? '').trim();
}

function normPhone(v) {
  const digits = String(v ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('66') && digits.length === 11) return `0${digits.slice(2)}`;
  if (digits.length === 9 && !digits.startsWith('0')) return `0${digits}`;
  return digits;
}

function isEmptyVal(v) {
  return v === undefined || v === null || String(v).trim() === '';
}

function extractSheetId(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : s;
}

// ดึง CSV แบบ Read-Only 100% (HTTP GET เท่านั้น)
async function fetchSheetCsvReadOnly(sheetId, gid) {
  const urls = [
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`,
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`,
  ];
  let lastErr = null;
  for (const url of urls) {
    try {
      const resp = await fetch(url, { method: 'GET', mode: 'cors' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      if (text && !text.trim().toLowerCase().startsWith('<!doctype html')) {
        return text;
      }
      throw new Error('ไฟล์ไม่ได้เปิดสิทธิ์แชร์แบบ Viewer');
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('ไม่สามารถอ่านไฟล์ Google Sheet ได้');
}

function buildRowPayload(headers, cells) {
  const payload = {};
  let hasAnyValue = false;
  headers.forEach((rawHeader, idx) => {
    const val = normStr(cells[idx]);
    if (!val) return;
    hasAnyValue = true;
    const h = normStr(rawHeader);
    if (h) payload[h] = val;
    payload[`col_${idx + 1}`] = val;
  });
  return hasAnyValue ? payload : null;
}

function getCustomerKeys(obj) {
  const phone = normPhone(obj['เบอร์โทร'] || obj.col_3 || obj.phone || obj.cleanPhone);
  const name = normStr(obj['ชื่อ'] || obj.col_1 || obj.cleanName || obj.name).toLowerCase();
  const keys = [];
  if (phone && phone.length >= 8) keys.push(`p:${phone}`);
  if (name) keys.push(`n:${name}`);
  return keys;
}

function getCourseKeys(obj) {
  const ref = normStr(obj['เลขที่ใบคอส'] || obj.col_2 || obj.courseRefKey).toUpperCase();
  const phone = normPhone(obj['เบอร์โทร'] || obj.col_1 || obj.phone);
  const buyDate = normStr(obj['วันที่ซื้อ'] || obj.col_3);
  const cName = normStr(obj['ชื่อคอส'] || obj.col_9).toLowerCase();
  const keys = [];
  if (ref) keys.push(`ref:${ref}`);
  if (phone && buyDate && cName) keys.push(`c:${phone}|${buyDate}|${cName}`);
  return keys;
}

function getHistoryKeys(obj) {
  const refNo = normStr(obj['เลขที่อ้างอิง'] || obj.col_38).toUpperCase();
  const orderNo = normStr(obj['หมายเลขคำสั่งซื้อ'] || obj.col_9).toUpperCase();
  const dateStr = normStr(obj['วันที่'] || obj.col_1);
  const cust = normStr(obj['ชื่อลูกค้า'] || obj.col_2).toLowerCase();
  const type = normStr(obj['ประเภท'] || obj.col_4).toLowerCase();
  const courseRef = normStr(obj['เลขที่ใบคอส'] || obj.col_6).toUpperCase();
  const courseName = normStr(obj['ชื่อคอส'] || obj.col_16 || obj['คอสที่ซื้อ'] || obj.col_7).toLowerCase();
  const prod = normStr(obj['สินค้า'] || obj.col_18).toLowerCase();
  const paid = normStr(obj['จำนวนเงินที่ชำระ'] || obj.col_28 || obj['ยอดสินค้า'] || obj.col_19);
  const branch = normStr(obj['สาขา'] || obj.col_39).toLowerCase();

  const keys = [];
  if (refNo) keys.push(`ref:${refNo}`);
  if (orderNo && (prod || courseName)) keys.push(`ord:${orderNo}|${dateStr}|${prod || courseName}`);
  if (dateStr && cust) {
    keys.push(`cmp:${dateStr}|${cust}|${type}|${courseRef}|${courseName}|${prod}|${paid}|${branch}`);
  }
  return keys;
}

function computeTabDiff(tabKey, csvText, existingDocs = []) {
  const rows = parseCSV(csvText);
  if (!rows.length) {
    return { totalSheetRows: 0, toCreate: [], toUpdate: [], unchanged: 0, skippedBlank: 0 };
  }
  const headers = rows[0];
  const dataRows = rows.slice(1);

  const keyFn =
    tabKey === 'customers' ? getCustomerKeys : tabKey === 'courses' ? getCourseKeys : getHistoryKeys;

  // Index existing Firestore docs
  const existingIndex = new Map();
  existingDocs.forEach((d) => {
    if (!d) return;
    keyFn(d).forEach((k) => {
      if (!existingIndex.has(k)) existingIndex.set(k, d);
    });
  });

  const seenNewKeys = new Set();
  const toCreate = [];
  const toUpdate = [];
  let unchanged = 0;
  let skippedBlank = 0;
  const nowIso = new Date().toISOString();

  dataRows.forEach((cells, rIdx) => {
    const payload = buildRowPayload(headers, cells);
    if (!payload) {
      skippedBlank += 1;
      return;
    }

    const rowKeys = keyFn(payload);
    let matchedDoc = null;
    for (const k of rowKeys) {
      if (existingIndex.has(k)) {
        matchedDoc = existingIndex.get(k);
        break;
      }
    }

    const displayLabel =
      tabKey === 'customers'
        ? `${payload['ชื่อ'] || payload.col_1 || 'ไม่ระบุชื่อ'} (${payload['เบอร์โทร'] || payload.col_3 || '-'})`
        : tabKey === 'courses'
        ? `${payload['เลขที่ใบคอส'] || payload.col_2 || '-'} • ${payload['ชื่อคอส'] || payload.col_9 || '-'} (${payload['ผู้ซื้อคอส'] || payload.col_10 || payload['เบอร์โทร'] || ''})`
        : `${payload['วันที่'] || payload.col_1 || '-'} • ${payload['ชื่อลูกค้า'] || payload.col_2 || '-'} • ${payload['ประเภท'] || payload.col_4 || ''} ${payload['ชื่อคอส'] || payload['สินค้า'] || ''}`.trim();

    if (matchedDoc) {
      // เติมเฉพาะฟิลด์ที่ยังว่างใน Firestore ห้ามทับข้อมูลเดิมเด็ดขาด!
      const patch = {};
      const filledLabels = [];
      Object.entries(payload).forEach(([k, val]) => {
        if (!isEmptyVal(val) && isEmptyVal(matchedDoc[k])) {
          patch[k] = val;
          if (!k.startsWith('col_')) filledLabels.push(k);
        }
      });

      if (Object.keys(patch).length > 0) {
        patch.lastSheetFillAt = nowIso;
        // ป้องกันการอัปเดตเอกสารเดิมซ้ำหลายรอบในพรีวิวเดียวกัน
        const existingQueued = toUpdate.find((u) => u.id === matchedDoc.id);
        if (existingQueued) {
          Object.entries(patch).forEach(([pk, pv]) => {
            if (isEmptyVal(existingQueued.patch[pk])) {
              existingQueued.patch[pk] = pv;
            }
          });
          filledLabels.forEach((fl) => {
            if (!existingQueued.filledLabels.includes(fl)) existingQueued.filledLabels.push(fl);
          });
        } else {
          toUpdate.push({
            id: matchedDoc.id,
            label: displayLabel,
            patch,
            filledLabels,
            rowNumber: rIdx + 2,
          });
        }
      } else {
        unchanged += 1;
      }
    } else {
      // กันแถวซ้ำกันเองภายใน Sheet
      const primaryKey = rowKeys[0];
      if (primaryKey && seenNewKeys.has(primaryKey)) {
        unchanged += 1;
        return;
      }
      if (primaryKey) seenNewKeys.add(primaryKey);

      const createPayload = {
        ...payload,
        ...(tabKey === 'customers' && payload['ชื่อ'] ? { cleanName: payload['ชื่อ'] } : {}),
        syncedFromSheet: true,
        syncedAt: nowIso,
      };
      toCreate.push({
        label: displayLabel,
        payload: createPayload,
        rowNumber: rIdx + 2,
      });
    }
  });

  return {
    totalSheetRows: dataRows.length - skippedBlank,
    toCreate,
    toUpdate,
    unchanged,
    skippedBlank,
  };
}

export default function GoogleSheetSyncCard({
  customersRaw = [],
  courses = [],
  histories = [],
  showToast,
}) {
  const [sheetUrlOrId, setSheetUrlOrId] = useState(DEFAULT_SHEET_ID);
  const [selectedTabs, setSelectedTabs] = useState({
    customers: true,
    courses: true,
    histories: true,
  });
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [previewResult, setPreviewResult] = useState(null);
  const [expandedTab, setExpandedTab] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Auto-Sync Schedule (Cloud Scheduler) state
  const [autoCfg, setAutoCfg] = useState({
    enabled: false,
    mode: 'interval',
    intervalHours: 3,
    dailyHour: 21,
    lastRunAt: '',
    lastStatus: '',
    lastError: '',
    lastTotalCreated: 0,
    lastTotalUpdated: 0,
  });
  const [savingAutoCfg, setSavingAutoCfg] = useState(false);
  const [runningServerSync, setRunningServerSync] = useState(false);

  useEffect(() => {
    const ref = doc(db, 'config', 'google_sheet_sync');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() || {};
          setAutoCfg((prev) => ({ ...prev, ...data }));
          if (data.sheetId) setSheetUrlOrId(data.sheetId);
          if (data.tabs && typeof data.tabs === 'object') {
            setSelectedTabs((prev) => ({ ...prev, ...data.tabs }));
          }
        }
      },
      (err) => console.warn('auto sync config listen error:', err)
    );
    return () => unsub();
  }, []);

  const scheduleSelectValue =
    autoCfg.mode === 'daily'
      ? `daily_${Number(autoCfg.dailyHour ?? 21)}`
      : `interval_${Number(autoCfg.intervalHours || 3)}`;

  const saveAutoSchedule = async (patch) => {
    setSavingAutoCfg(true);
    try {
      const cleanId = extractSheetId(sheetUrlOrId) || DEFAULT_SHEET_ID;
      await setDoc(
        doc(db, 'config', 'google_sheet_sync'),
        {
          sheetId: cleanId,
          tabs: selectedTabs,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      showToast?.('บันทึกการตั้งเวลาซิงค์อัตโนมัติเรียบร้อย ✅', 'success');
    } catch (err) {
      console.error('saveAutoSchedule error:', err);
      showToast?.('บันทึกการตั้งค่าไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      setSavingAutoCfg(false);
    }
  };

  const handleScheduleChange = (val) => {
    if (val.startsWith('daily_')) {
      const hr = Number(val.replace('daily_', '')) || 21;
      saveAutoSchedule({ mode: 'daily', dailyHour: hr });
    } else {
      const hrs = Number(val.replace('interval_', '')) || 3;
      saveAutoSchedule({ mode: 'interval', intervalHours: hrs });
    }
  };

  const handleRunServerSyncNow = async () => {
    setRunningServerSync(true);
    try {
      const cleanId = extractSheetId(sheetUrlOrId) || DEFAULT_SHEET_ID;
      const res = await fetch(
        'https://asia-southeast1-iris-clinic-app.cloudfunctions.net/runGoogleSheetSyncNow',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sheetId: cleanId, tabs: selectedTabs }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      showToast?.(
        `ซิงค์บนเซิร์ฟเวอร์สำเร็จ! เพิ่มใหม่ ${data.totalCreated || 0} • เติมฟิลด์ว่าง ${data.totalUpdated || 0} ✅`,
        'success'
      );
    } catch (err) {
      console.error('runGoogleSheetSyncNow error:', err);
      showToast?.('ซิงค์บนเซิร์ฟเวอร์ไม่สำเร็จ: ' + (err.message || err), 'error');
    } finally {
      setRunningServerSync(false);
    }
  };

  const handleToggleTab = (key) => {
    setSelectedTabs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePreviewSync = async () => {
    const cleanId = extractSheetId(sheetUrlOrId);
    if (!cleanId) {
      setErrorMsg('กรุณาระบุลิงก์หรือ Sheet ID ของ Google Sheet');
      return;
    }
    const activeTabs = SYNC_TABS.filter((t) => selectedTabs[t.key]);
    if (activeTabs.length === 0) {
      setErrorMsg('กรุณาเลือกอย่างน้อย 1 แท็บที่ต้องการดึงข้อมูล');
      return;
    }

    setErrorMsg('');
    setIsPreviewing(true);
    setPreviewResult(null);

    try {
      const results = {};
      for (const tab of activeTabs) {
        setProgressText(`กำลังอ่านแท็บ "${tab.label}" (Read-Only)...`);
        const csvText = await fetchSheetCsvReadOnly(cleanId, tab.gid);
        const existingDocs =
          tab.key === 'customers'
            ? customersRaw
            : tab.key === 'courses'
            ? courses
            : histories;
        results[tab.key] = computeTabDiff(tab.key, csvText, existingDocs);
      }

      setPreviewResult({
        sheetId: cleanId,
        fetchedAt: new Date().toLocaleTimeString('th-TH'),
        tabs: results,
      });

      const totalNew = Object.values(results).reduce((s, r) => s + r.toCreate.length, 0);
      const totalFill = Object.values(results).reduce((s, r) => s + r.toUpdate.length, 0);
      showToast?.(
        `พรีวิวเสร็จแล้ว: พบรายการใหม่ ${totalNew.toLocaleString()} รายการ • เติมฟิลด์ว่าง ${totalFill.toLocaleString()} รายการ`
      );
    } catch (err) {
      console.error('Google Sheet preview error:', err);
      setErrorMsg(err.message || 'ไม่สามารถอ่านข้อมูลจาก Google Sheet ได้');
      showToast?.('ดึงข้อมูลจาก Google Sheet ไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsPreviewing(false);
      setProgressText('');
    }
  };

  const handleApplySync = async () => {
    if (!previewResult) return;
    const entries = Object.entries(previewResult.tabs);
    const totalOps = entries.reduce(
      (sum, [, r]) => sum + r.toCreate.length + r.toUpdate.length,
      0
    );
    if (totalOps === 0) {
      showToast?.('ข้อมูลตรงกันทั้งหมดแล้ว ไม่มีรายการที่ต้องบันทึกเพิ่ม');
      return;
    }

    setIsApplying(true);
    setErrorMsg('');
    let doneOps = 0;
    let createdCount = 0;
    let updatedCount = 0;

    try {
      const CHUNK_SIZE = 400;

      for (const [tabKey, diff] of entries) {
        const tabMeta = SYNC_TABS.find((t) => t.key === tabKey);
        if (!tabMeta) continue;

        // 1. สร้างรายการใหม่
        for (let i = 0; i < diff.toCreate.length; i += CHUNK_SIZE) {
          const slice = diff.toCreate.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          slice.forEach((item) => {
            const newRef = doc(collection(db, tabMeta.collectionName));
            batch.set(newRef, item.payload);
          });
          setProgressText(
            `กำลังเพิ่มรายการใหม่ใน "${tabMeta.label}" (${doneOps}/${totalOps})...`
          );
          await batch.commit();
          doneOps += slice.length;
          createdCount += slice.length;
        }

        // 2. เติมเฉพาะฟิลด์ที่ยังว่างในเอกสารเดิม
        for (let i = 0; i < diff.toUpdate.length; i += CHUNK_SIZE) {
          const slice = diff.toUpdate.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          slice.forEach((item) => {
            const docRef = doc(db, tabMeta.collectionName, item.id);
            batch.update(docRef, item.patch);
          });
          setProgressText(
            `กำลังเติมฟิลด์ที่ว่างใน "${tabMeta.label}" (${doneOps}/${totalOps})...`
          );
          await batch.commit();
          doneOps += slice.length;
          updatedCount += slice.length;
        }
      }

      showToast?.(
        `✅ ซิงค์สำเร็จ! เพิ่มใหม่ ${createdCount.toLocaleString()} รายการ • เติมฟิลด์ว่าง ${updatedCount.toLocaleString()} รายการ (ไม่ได้แก้ไขไฟล์ Google Sheet)`
      );
      setPreviewResult(null);
    } catch (err) {
      console.error('Google Sheet apply sync error:', err);
      setErrorMsg('บันทึกลงฐานข้อมูลไม่สำเร็จ: ' + (err.message || 'กรุณาลองใหม่'));
      showToast?.('บันทึกข้อมูลไม่สำเร็จ: ' + err.message, 'error');
    } finally {
      setIsApplying(false);
      setProgressText('');
    }
  };

  const totalPendingChanges = previewResult
    ? Object.values(previewResult.tabs).reduce(
        (sum, r) => sum + r.toCreate.length + r.toUpdate.length,
        0
      )
    : 0;

  return (
    <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-emerald-200/80 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black mb-2">
            <ShieldCheck size={13} />
            <span>READ-ONLY 100% • อ่านอย่างเดียว ห้ามแก้ไขไฟล์ Google Sheet</span>
          </div>
          <h3 className="text-xl font-black text-gray-900 flex items-center gap-2.5">
            <FileSpreadsheet className="text-emerald-600 shrink-0" size={24} />
            <span>ซิงค์ข้อมูลจาก Google Sheet เข้าฐานข้อมูล</span>
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 mt-1 leading-relaxed">
            ดึงข้อมูลแบบอ่านอย่างเดียว (HTTP GET) เพื่อ <strong>เพิ่มเฉพาะรายการใหม่</strong> และ{' '}
            <strong>เติมเฉพาะฟิลด์ที่ยังว่าง</strong> โดยไม่เขียนทับข้อมูลที่แก้ไขในแอปแล้ว และไม่แตะต้องไฟล์ต้นฉบับ
          </p>
        </div>
      </div>

      {/* Auto-Sync Schedule Panel (Server-side Cloud Scheduler) */}
      <div className="bg-gradient-to-br from-indigo-50/80 via-white to-emerald-50/50 border border-indigo-200/80 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className={`p-2 rounded-xl shrink-0 ${autoCfg.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
              <Clock size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-black text-slate-900">
                  ตั้งเวลาซิงค์อัตโนมัติ (ทำงานเองแม้ปิดคอมพ์)
                </h4>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                    autoCfg.enabled
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                  }`}
                >
                  {autoCfg.enabled ? '🟢 กำลังเปิดทำงาน' : '⚪ ปิดอยู่'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                รันบนเซิร์ฟเวอร์ Firebase อัตโนมัติแบบ READ-ONLY 100% เพิ่มเฉพาะข้อมูลใหม่และเติมฟิลด์ที่ว่าง
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingAutoCfg}
            onClick={() => saveAutoSchedule({ enabled: !autoCfg.enabled })}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
              autoCfg.enabled ? 'bg-emerald-500' : 'bg-slate-300'
            } disabled:opacity-50`}
            title={autoCfg.enabled ? 'ปิดการซิงค์อัตโนมัติ' : 'เปิดการซิงค์อัตโนมัติ'}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                autoCfg.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-700">ความถี่:</label>
            <select
              value={scheduleSelectValue}
              disabled={savingAutoCfg}
              onChange={(e) => handleScheduleChange(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="interval_1">ทุก 1 ชั่วโมง</option>
              <option value="interval_3">ทุก 3 ชั่วโมง (แนะนำ)</option>
              <option value="interval_6">ทุก 6 ชั่วโมง</option>
              <option value="interval_12">ทุก 12 ชั่วโมง</option>
              <option value="daily_21">วันละครั้ง เวลา 21:00 น.</option>
            </select>
          </div>

          <button
            type="button"
            disabled={runningServerSync || isPreviewing || isApplying}
            onClick={handleRunServerSyncNow}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
          >
            {runningServerSync ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>กำลังซิงค์บนเซิร์ฟเวอร์...</span>
              </>
            ) : (
              <>
                <Zap size={14} />
                <span>ซิงค์ทันทีบนเซิร์ฟเวอร์</span>
              </>
            )}
          </button>

          {autoCfg.lastRunAt && (
            <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5 ml-auto">
              <span>รันล่าสุด:</span>
              <span className="font-mono font-bold text-slate-800">
                {new Date(autoCfg.lastRunAt).toLocaleString('th-TH', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              {autoCfg.lastStatus === 'ok' ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                  ✓ เพิ่ม {autoCfg.lastTotalCreated || 0} • เติมว่าง {autoCfg.lastTotalUpdated || 0}
                </span>
              ) : autoCfg.lastStatus === 'error' ? (
                <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-bold" title={autoCfg.lastError}>
                  ✕ ผิดพลาด
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Sheet ID / URL Input */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
        <div>
          <label className="block text-xs font-black text-slate-700 mb-1">
            ลิงก์หรือ ID ของ Google Sheet (แชร์สิทธิ์ Viewer)
          </label>
          <input
            type="text"
            value={sheetUrlOrId}
            onChange={(e) => setSheetUrlOrId(e.target.value)}
            disabled={isPreviewing || isApplying}
            placeholder="วางลิงก์ Google Sheet หรือ Spreadsheet ID..."
            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-700 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {/* Tab Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {SYNC_TABS.map((tab) => {
            const checked = Boolean(selectedTabs[tab.key]);
            return (
              <label
                key={tab.key}
                className={`p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                  checked
                    ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isPreviewing || isApplying}
                  onChange={() => handleToggleTab(tab.key)}
                  className="mt-0.5 accent-emerald-600 rounded"
                />
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <span>{tab.label}</span>
                    <span className="text-[9px] font-mono text-slate-400">gid:{tab.gid}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-snug mt-0.5">{tab.desc}</p>
                </div>
              </label>
            );
          })}
        </div>

        {/* Action Button: Step 1 Preview */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={isPreviewing || isApplying}
            onClick={handlePreviewSync}
            className="px-5 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white rounded-2xl text-xs sm:text-sm font-black shadow-md flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
          >
            {isPreviewing ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>กำลังดึงข้อมูล &amp; ตรวจสอบ...</span>
              </>
            ) : (
              <>
                <Eye size={16} />
                <span>ดึงข้อมูล &amp; พรีวิวก่อนบันทึก</span>
              </>
            )}
          </button>

          {progressText && (
            <span className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
              <Loader2 size={14} className="animate-spin" />
              {progressText}
            </span>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 text-xs font-bold text-red-700 flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Preview Dashboard */}
      {previewResult && (
        <div className="bg-emerald-50/40 border border-emerald-200 rounded-2xl p-4 sm:p-5 space-y-4 animate-in fade-in">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-emerald-950 flex items-center gap-1.5">
                <Database size={16} className="text-emerald-600" />
                <span>ผลพรีวิวก่อนบันทึก (ดึงเมื่อ {previewResult.fetchedAt})</span>
              </h4>
              <p className="text-[11px] text-emerald-800/80">
                ตรวจสอบจำนวนรายการด้านล่างก่อนกดยืนยันบันทึกเข้า Firestore
              </p>
            </div>

            <button
              type="button"
              disabled={isApplying || totalPendingChanges === 0}
              onClick={handleApplySync}
              className="px-5 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 disabled:opacity-45 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
            >
              {isApplying ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>กำลังบันทึก...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={15} />
                  <span>ยืนยันบันทึก ({totalPendingChanges.toLocaleString()} รายการ)</span>
                </>
              )}
            </button>
          </div>

          {/* Per-tab Summary Cards */}
          <div className="space-y-3">
            {SYNC_TABS.filter((t) => previewResult.tabs[t.key]).map((tab) => {
              const diff = previewResult.tabs[tab.key];
              const isOpen = expandedTab === tab.key;
              return (
                <div
                  key={tab.key}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                >
                  <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black text-slate-900">{tab.label}</div>
                      <div className="text-[10px] text-slate-400">
                        อ่านได้ทั้งหมด {diff.totalSheetRows.toLocaleString()} แถวใน Sheet
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black flex items-center gap-1">
                        <PlusCircle size={12} /> ใหม่ +{diff.toCreate.length.toLocaleString()}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-black flex items-center gap-1">
                        <Edit3 size={12} /> เติมฟิลด์ว่าง {diff.toUpdate.length.toLocaleString()}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold">
                        ตรงกันแล้ว {diff.unchanged.toLocaleString()}
                      </span>

                      {(diff.toCreate.length > 0 || diff.toUpdate.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setExpandedTab(isOpen ? '' : tab.key)}
                          className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <span>{isOpen ? 'ซ่อนตัวอย่าง' : 'ดูตัวอย่าง'}</span>
                          {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Sample List */}
                  {isOpen && (
                    <div className="border-t border-slate-100 bg-slate-50/70 p-3.5 space-y-3 max-h-72 overflow-y-auto">
                      {diff.toCreate.length > 0 && (
                        <div>
                          <p className="text-[11px] font-black text-emerald-700 mb-1.5">
                            + ตัวอย่างรายการใหม่ที่จะเพิ่ม (แสดงสูงสุด 25 จาก {diff.toCreate.length} รายการ):
                          </p>
                          <div className="space-y-1">
                            {diff.toCreate.slice(0, 25).map((item, idx) => (
                              <div
                                key={idx}
                                className="text-[11px] bg-white border border-emerald-100 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
                              >
                                <span className="font-bold text-slate-800 truncate">{item.label}</span>
                                <span className="text-[9px] font-mono text-slate-400 shrink-0">
                                  แถว {item.rowNumber}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {diff.toUpdate.length > 0 && (
                        <div>
                          <p className="text-[11px] font-black text-blue-700 mb-1.5">
                            ✎ ตัวอย่างรายการเดิมที่จะเติมเฉพาะฟิลด์ที่ว่าง (แสดงสูงสุด 25 จาก {diff.toUpdate.length} รายการ):
                          </p>
                          <div className="space-y-1">
                            {diff.toUpdate.slice(0, 25).map((item, idx) => (
                              <div
                                key={idx}
                                className="text-[11px] bg-white border border-blue-100 rounded-lg px-2.5 py-1.5 space-y-0.5"
                              >
                                <div className="font-bold text-slate-800 truncate">{item.label}</div>
                                <div className="text-[10px] text-blue-600">
                                  เติมฟิลด์ว่าง: {item.filledLabels.slice(0, 8).join(', ')}
                                  {item.filledLabels.length > 8 ? ` (+${item.filledLabels.length - 8} ฟิลด์)` : ''}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

