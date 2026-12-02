import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { extractCustomerStandardAddress, formatStandardAddress } from '../utils/thaiAddress';

const FILTER_LABELS = {
  all: 'ลูกค้าทั้งหมด',
  legacy: 'ลูกค้าระบบเก่า',
  'บัตรสะสมยอด': 'บัตรสะสมยอดทั้งหมด',
  'อนุมัติแล้ว (Member)': 'VIP Member',
  'สะสมยอด': 'สะสมยอด',
  'ทั่วไป': 'ทั่วไป',
};

const SORT_LABELS = {
  newest: 'ลงทะเบียนล่าสุด',
  cardNo: 'หมายเลขสะสมยอดล่าสุด',
  accumulated: 'ยอดสะสมสูงสุด',
  name: 'ชื่อ (ก-ฮ)',
};

const getStatusLabel = (customer) => {
  if (customer.isEmployee) return 'พนักงาน (VIP)';
  if (customer.isApproved || customer.computedMemberStatus === 'สมาชิกระดับ VIP') return 'VIP Member';
  return customer.computedMemberStatus || 'ทั่วไป';
};

const formatRegDate = (customer) => {
  if (customer.createdAtTimestamp > 0) {
    return new Date(customer.createdAtTimestamp).toLocaleDateString('th-TH', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
    });
  }
  return 'ระบบเก่า';
};

const formatCustomerAddress = (customer) => {
  try {
    const std = extractCustomerStandardAddress(customer);
    const formatted = formatStandardAddress(std, { includeRecipient: false, includePhone: false });
    return formatted || '-';
  } catch {
    return '-';
  }
};

export default function CustomerTablePrintView({
  customers = [],
  getCustomerCourses,
  shopName = 'IrisCare Clinic',
  filterStatus = 'all',
  sortMode = 'newest',
  searchTerm = '',
  onBack,
}) {
  const [orientation, setOrientation] = useState('portrait');
  const [rowLimit, setRowLimit] = useState('all');
  const [columns, setColumns] = useState({
    cardNo: true,
    nickname: true,
    phone: true,
    status: true,
    accumulated: true,
    courses: true,
    regDate: true,
    address: false,
    note: false,
  });

  const toggleColumn = (key) => {
    setColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const displayedCustomers = useMemo(() => {
    if (rowLimit === 'all') return customers;
    const limitNum = Number(rowLimit) || customers.length;
    return customers.slice(0, limitNum);
  }, [customers, rowLimit]);

  const rows = useMemo(() => {
    return displayedCustomers.map((c, idx) => {
      const custCourses = typeof getCustomerCourses === 'function' ? getCustomerCourses(c.computedPhone) || [] : [];
      const remainQty = custCourses.reduce((sum, co) => sum + (Number(co.computedRemainQty) || 0), 0);
      const pendingDebt = custCourses.reduce((sum, co) => sum + (Number(co.computedPendingAmount) || 0), 0);
      return {
        idx: idx + 1,
        id: c.id || idx,
        cardNo: c.membershipCardNo || '-',
        name: c.computedName || '-',
        nickname: c.computedNickname || '-',
        phone: c.computedPhone || '-',
        status: getStatusLabel(c),
        accumulated: Number(c.realAccumulatedAmount) || 0,
        courseCount: custCourses.length,
        remainQty,
        pendingDebt,
        regDate: formatRegDate(c),
        address: columns.address ? formatCustomerAddress(c) : '',
      };
    });
  }, [displayedCustomers, getCustomerCourses, columns.address]);

  const totalAccumulated = useMemo(
    () => rows.reduce((sum, r) => sum + r.accumulated, 0),
    [rows]
  );

  const handleExportCsv = () => {
    const headers = ['ลำดับ'];
    if (columns.cardNo) headers.push('เลขบัตรสะสม');
    headers.push('ชื่อ-นามสกุล');
    if (columns.nickname) headers.push('ชื่อเล่น');
    if (columns.phone) headers.push('เบอร์โทร');
    if (columns.status) headers.push('สถานะ');
    if (columns.accumulated) headers.push('ยอดสะสม (บาท)');
    if (columns.courses) headers.push('คอร์ส (คงเหลือครั้ง)');
    if (columns.regDate) headers.push('ลงทะเบียน');
    if (columns.address) headers.push('ที่อยู่จัดส่ง');
    if (columns.note) headers.push('หมายเหตุ');

    const escapeCsv = (val) => {
      const str = String(val ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const csvLines = [headers.map(escapeCsv).join(',')];
    rows.forEach((r) => {
      const line = [r.idx];
      if (columns.cardNo) line.push(r.cardNo);
      line.push(r.name);
      if (columns.nickname) line.push(r.nickname);
      if (columns.phone) line.push(`="${r.phone}"`);
      if (columns.status) line.push(r.status);
      if (columns.accumulated) line.push(r.accumulated);
      if (columns.courses) line.push(r.courseCount > 0 ? `${r.courseCount} คอร์ส (เหลือ ${r.remainQty} ครั้ง)` : '-');
      if (columns.regDate) line.push(r.regDate);
      if (columns.address) line.push(r.address);
      if (columns.note) line.push('');
      csvLines.push(line.map(escapeCsv).join(','));
    });

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const dateSlug = new Date().toISOString().slice(0, 10);
    a.download = `customer-table-${filterStatus}-${dateSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columnOptions = [
    { key: 'cardNo', label: 'เลขบัตรสะสม' },
    { key: 'nickname', label: 'ชื่อเล่น' },
    { key: 'phone', label: 'เบอร์โทร' },
    { key: 'status', label: 'สถานะ' },
    { key: 'accumulated', label: 'ยอดสะสม' },
    { key: 'courses', label: 'คอร์สคงเหลือ' },
    { key: 'regDate', label: 'วันที่ลงทะเบียน' },
    { key: 'address', label: 'ที่อยู่จัดส่ง' },
    { key: 'note', label: 'ช่องหมายเหตุ' },
  ];

  return (
    <div className="p-4 sm:p-8 bg-white min-h-screen text-black print:p-0">
      <style>{`
        @media print {
          @page { size: A4 ${orientation}; margin: 10mm; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; break-inside: avoid; }
        }
      `}</style>

      {/* Toolbar (hidden on print) */}
      <div className="print:hidden max-w-6xl mx-auto mb-6 bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onBack}
              className="px-4 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-xl font-bold text-sm flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <ArrowLeft size={16} /> กลับ
            </button>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <Printer size={16} /> พิมพ์ตาราง ({rows.length.toLocaleString()} คน)
            </button>
            <button
              onClick={handleExportCsv}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-sm flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Download size={16} /> ส่งออก Excel (CSV)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value)}
              className="bg-white border border-gray-300 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 outline-none cursor-pointer"
            >
              <option value="portrait">📄 กระดาษ A4 แนวตั้ง</option>
              <option value="landscape">📄 กระดาษ A4 แนวนอน</option>
            </select>

            <select
              value={rowLimit}
              onChange={(e) => setRowLimit(e.target.value)}
              className="bg-white border border-gray-300 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 outline-none cursor-pointer"
            >
              <option value="all">แสดงทั้งหมด ({customers.length.toLocaleString()} คน)</option>
              {customers.length > 50 && <option value="50">50 รายการแรก</option>}
              {customers.length > 100 && <option value="100">100 รายการแรก</option>}
              {customers.length > 300 && <option value="300">300 รายการแรก</option>}
              {customers.length > 500 && <option value="500">500 รายการแรก</option>}
            </select>
          </div>
        </div>

        {/* Column Toggles */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200">
          <span className="text-xs font-bold text-gray-500 mr-1">คอลัมน์ที่แสดง:</span>
          {columnOptions.map((col) => (
            <label
              key={col.key}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer select-none transition-colors ${
                columns[col.key]
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                  : 'bg-white border-gray-200 text-gray-400 hover:text-gray-600'
              }`}
            >
              <input
                type="checkbox"
                checked={columns[col.key]}
                onChange={() => toggleColumn(col.key)}
                className="accent-indigo-600"
              />
              {col.label}
            </label>
          ))}
        </div>
      </div>

      {/* Printable Report Area */}
      <div className="max-w-6xl mx-auto print:max-w-full print:w-full">
        <div className="text-center mb-4 pb-3 border-b-2 border-gray-800">
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            {shopName} — ตารางข้อมูลลูกค้า
          </h1>
          <div className="text-xs sm:text-sm text-gray-600 mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1">
            <span>กลุ่ม: <strong>{FILTER_LABELS[filterStatus] || filterStatus}</strong></span>
            <span>เรียงตาม: <strong>{SORT_LABELS[sortMode] || sortMode}</strong></span>
            {searchTerm && <span>คำค้นหา: <strong>"{searchTerm}"</strong></span>}
            <span>จำนวน: <strong>{rows.length.toLocaleString()} คน</strong></span>
            <span>พิมพ์เมื่อ: {new Date().toLocaleString('th-TH')}</span>
          </div>
        </div>

        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full border-collapse border border-gray-400 text-xs">
            <thead>
              <tr className="bg-gray-100 text-gray-800">
                <th className="border border-gray-400 px-2 py-1.5 text-center w-10">#</th>
                {columns.cardNo && (
                  <th className="border border-gray-400 px-2 py-1.5 text-center w-24">เลขบัตรสะสม</th>
                )}
                <th className="border border-gray-400 px-2 py-1.5 text-left">ชื่อ-นามสกุล</th>
                {columns.nickname && (
                  <th className="border border-gray-400 px-2 py-1.5 text-left w-24">ชื่อเล่น</th>
                )}
                {columns.phone && (
                  <th className="border border-gray-400 px-2 py-1.5 text-center w-28">เบอร์โทร</th>
                )}
                {columns.status && (
                  <th className="border border-gray-400 px-2 py-1.5 text-center w-24">สถานะ</th>
                )}
                {columns.accumulated && (
                  <th className="border border-gray-400 px-2 py-1.5 text-right w-24">ยอดสะสม (฿)</th>
                )}
                {columns.courses && (
                  <th className="border border-gray-400 px-2 py-1.5 text-center w-28">คอร์สคงเหลือ</th>
                )}
                {columns.regDate && (
                  <th className="border border-gray-400 px-2 py-1.5 text-center w-24">ลงทะเบียน</th>
                )}
                {columns.address && (
                  <th className="border border-gray-400 px-2 py-1.5 text-left">ที่อยู่จัดส่ง</th>
                )}
                {columns.note && (
                  <th className="border border-gray-400 px-2 py-1.5 text-left w-28">หมายเหตุ</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="border border-gray-400 p-6 text-center text-gray-500">
                    ไม่พบข้อมูลลูกค้าตามเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="even:bg-gray-50/50">
                    <td className="border border-gray-300 px-2 py-1 text-center text-gray-600">{r.idx}</td>
                    {columns.cardNo && (
                      <td className="border border-gray-300 px-2 py-1 text-center font-mono font-semibold">
                        {r.cardNo}
                      </td>
                    )}
                    <td className="border border-gray-300 px-2 py-1 font-medium">{r.name}</td>
                    {columns.nickname && (
                      <td className="border border-gray-300 px-2 py-1 text-gray-700">{r.nickname}</td>
                    )}
                    {columns.phone && (
                      <td className="border border-gray-300 px-2 py-1 text-center font-mono">{r.phone}</td>
                    )}
                    {columns.status && (
                      <td className="border border-gray-300 px-2 py-1 text-center">{r.status}</td>
                    )}
                    {columns.accumulated && (
                      <td className="border border-gray-300 px-2 py-1 text-right font-semibold">
                        {r.accumulated > 0 ? r.accumulated.toLocaleString() : '0'}
                      </td>
                    )}
                    {columns.courses && (
                      <td className="border border-gray-300 px-2 py-1 text-center">
                        {r.courseCount > 0 ? (
                          <span>
                            {r.courseCount} คอร์ส ({r.remainQty} ครั้ง)
                            {r.pendingDebt > 0 && (
                              <span className="block text-[10px] text-red-600 font-bold">
                                ค้าง ฿{r.pendingDebt.toLocaleString()}
                              </span>
                            )}
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                    )}
                    {columns.regDate && (
                      <td className="border border-gray-300 px-2 py-1 text-center text-gray-600">
                        {r.regDate}
                      </td>
                    )}
                    {columns.address && (
                      <td className="border border-gray-300 px-2 py-1 text-[11px] leading-snug">
                        {r.address}
                      </td>
                    )}
                    {columns.note && <td className="border border-gray-300 px-2 py-1"></td>}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap justify-between items-center text-xs sm:text-sm font-bold text-gray-700 border-t border-gray-300 pt-2">
          <span>รวมทั้งหมด: {rows.length.toLocaleString()} รายการ</span>
          {columns.accumulated && (
            <span>ยอดสะสมรวม: ฿{totalAccumulated.toLocaleString()}</span>
          )}
        </div>
      </div>
    </div>
  );
}

