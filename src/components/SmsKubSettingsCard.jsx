import React, { useState, useEffect } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  MessageSquare,
  RefreshCw,
  ToggleLeft,
  ToggleRight,
  Key,
  Eye,
  EyeOff,
  Save,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Cloud,
} from 'lucide-react';
import { db } from '../config/firebase';
import {
  fetchSmsKubStatus,
  sendSmsViaKub,
  getBookingTicketUrl,
} from '../utils/smsTicketUtils';

export default function SmsKubSettingsCard({ showToast }) {
  const [config, setConfig] = useState({
    provider: 'traccar', // 'traccar' | 'sms-kub'
    // Traccar SMS Gateway (Android SIM)
    traccarUrl: 'https://www.traccar.org/sms/',
    traccarToken: '',
    traccarSlot: '',
    // SMS-KUB
    baseUrl: 'https://console.sms-kub.com/api',
    apiId: '',
    apiKey: '',
    sender: 'SMS-DEMO',
    availableSenders: ['SMS-DEMO'],
    enabled: true,
    onlyNonLineCustomers: false,
    includeLink: true,
    lastBalance: null,
    expireDate: null,
  });

  const [showKey, setShowKey] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);

  useEffect(() => {
    let mounted = true;
    const loadSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'app_settings', 'sms'));
        if (snap.exists() && mounted) {
          const data = snap.data() || {};
          setConfig((prev) => ({
            ...prev,
            ...data,
            provider: data.provider || 'sms-kub',
            availableSenders:
              Array.isArray(data.availableSenders) && data.availableSenders.length > 0
                ? data.availableSenders
                : prev.availableSenders,
          }));
        }
      } catch (err) {
        console.warn('Load app_settings/sms error:', err);
      }
    };
    loadSettings();
    return () => {
      mounted = false;
    };
  }, []);

  const persistPatch = async (patch, toastMsg = '') => {
    const next = { ...config, ...patch, updatedAt: new Date().toISOString() };
    setConfig(next);
    try {
      await setDoc(doc(db, 'app_settings', 'sms'), next, { merge: true });
      if (toastMsg && showToast) showToast(toastMsg);
    } catch (err) {
      if (showToast) showToast('บันทึกตั้งค่า SMS ไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  const handleRefreshBalance = async () => {
    if (config.provider === 'traccar') {
      if (!config.traccarToken?.trim()) {
        if (showToast) showToast('กรุณาวาง Cloud API Key จากแอป Traccar SMS Gateway ก่อนครับ', 'error');
        return;
      }
      if (showToast) showToast('ตั้งค่า Traccar SMS Gateway พร้อมใช้งาน — ลองกดทดสอบยิง SMS ด้านล่างได้เลยครับ');
      return;
    }

    setIsLoadingStatus(true);
    setTestResult(null);
    const res = await fetchSmsKubStatus(
      config.apiKey
        ? { provider: 'sms-kub', apiKey: config.apiKey, baseUrl: config.baseUrl }
        : { provider: 'sms-kub' }
    );
    setIsLoadingStatus(false);

    if (res?.ok) {
      const senderNames = Array.isArray(res.senders)
        ? res.senders.map((s) => s.name).filter(Boolean)
        : [];
      const nextSender =
        config.sender && senderNames.includes(config.sender)
          ? config.sender
          : senderNames[0] || config.sender || 'SMS-DEMO';
      setConfig((prev) => ({
        ...prev,
        lastBalance: res.balance,
        expireDate: res.expireDate || prev.expireDate,
        availableSenders: senderNames.length > 0 ? senderNames : prev.availableSenders,
        sender: nextSender,
      }));
      if (showToast) {
        showToast(`เชื่อมต่อ SMS-KUB สำเร็จ • เครดิตคงเหลือ ${res.balance} เครดิต`);
      }
    } else if (showToast) {
      showToast(res?.error || 'ตรวจสอบเครดิต SMS-KUB ไม่สำเร็จ', 'error');
    }
  };

  const handleSaveCredentials = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    if (config.provider === 'traccar') {
      await persistPatch(
        {
          provider: 'traccar',
          traccarUrl: (config.traccarUrl || '').trim() || 'https://www.traccar.org/sms/',
          traccarToken: (config.traccarToken || '').trim(),
          traccarSlot: config.traccarSlot === '' ? '' : Number(config.traccarSlot),
          enabled: true,
        },
        'บันทึกและเปิดใช้ระบบส่ง SMS ผ่านซิมมือถือร้าน (Traccar) เรียบร้อยแล้ว!'
      );
      setIsSaving(false);
      return;
    }

    await persistPatch(
      {
        provider: 'sms-kub',
        apiId: (config.apiId || '').trim(),
        apiKey: (config.apiKey || '').trim(),
        sender: (config.sender || '').trim() || 'SMS-DEMO',
        baseUrl: (config.baseUrl || '').trim() || 'https://console.sms-kub.com/api',
      },
      'บันทึกการตั้งค่า SMS-KUB เรียบร้อยแล้ว'
    );
    setIsSaving(false);
    handleRefreshBalance();
  };

  const handleSendTestSms = async () => {
    const clean = String(testPhone || '').replace(/\D/g, '');
    if (!/^0[1-9]\d{7,8}$/.test(clean)) {
      if (showToast) showToast('กรุณากรอกเบอร์มือถือ 10 หลักที่ถูกต้องเพื่อทดสอบ', 'error');
      return;
    }
    setIsSendingTest(true);
    setTestResult(null);

    const sampleUrl = getBookingTicketUrl('TEST123');
    const msg =
      config.includeLink !== false
        ? `Iris Clinic ยืนยันนัดคุณลูกค้าทดสอบ\nบริการ: ทำหน้า\nนัด: วันนี้ เวลา 14:00 น. (สาขาเฉวง)\nตั๋วจอง: ${sampleUrl}`
        : `Iris Clinic ยืนยันนัดคุณลูกค้าทดสอบ\nบริการ: ทำหน้า\nนัด: วันนี้ เวลา 14:00 น. (สาขาเฉวง)\nรหัสคิว: #TEST12`;

    const res = await sendSmsViaKub({
      provider: config.provider,
      to: clean,
      message: msg,
      sender: config.sender || 'SMS-DEMO',
      forceTest: true,
      apiKey: config.provider === 'sms-kub' ? config.apiKey || undefined : undefined,
      traccarToken: config.provider === 'traccar' ? config.traccarToken || undefined : undefined,
      traccarUrl: config.provider === 'traccar' ? config.traccarUrl || undefined : undefined,
      traccarSlot: config.provider === 'traccar' ? config.traccarSlot : undefined,
    });

    setIsSendingTest(false);
    setTestResult(res);

    if (res?.balance !== undefined && res?.balance !== null) {
      setConfig((prev) => ({ ...prev, lastBalance: res.balance }));
    }

    if (res?.ok) {
      if (showToast) {
        showToast(
          config.provider === 'traccar'
            ? `สั่งส่ง SMS ผ่านมือถือร้าน (Traccar) ไปที่ ${clean} สำเร็จ!`
            : `ส่ง SMS ทดสอบไปที่ ${clean} สำเร็จ! (คงเหลือ ${res.balance ?? '-'} เครดิต)`
        );
      }
    } else if (showToast) {
      showToast(res?.error || 'ส่ง SMS ทดสอบไม่สำเร็จ', 'error');
    }
  };

  const isTraccar = config.provider === 'traccar';

  return (
    <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-gray-100">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-xl font-black text-gray-800 flex items-center gap-2.5">
            <MessageSquare className="text-teal-500" />
            <span>ตั้งค่าระบบส่ง SMS ตั๋วจองอัตโนมัติ</span>
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            ส่งข้อความยืนยันนัดหมายพร้อมลิงก์ E-Ticket ไปยังเบอร์ลูกค้าอัตโนมัติเมื่อแอดมินจองคิวให้
          </p>
        </div>

        {/* Status / Balance Badge */}
        {isTraccar ? (
          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-2xl">
            <Smartphone size={18} className="text-emerald-600" />
            <div>
              <div className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">
                ช่องทางที่เลือกใช้งาน
              </div>
              <div className="text-sm font-black text-emerald-900">
                {config.traccarToken ? 'ซิมมือถือร้าน (พร้อมส่ง)' : 'รอวาง Cloud API Key'}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-teal-50 border border-teal-200 px-3.5 py-2 rounded-2xl">
            <div>
              <div className="text-[10px] font-bold text-teal-700 uppercase tracking-wider">
                เครดิต SMS-KUB คงเหลือ
              </div>
              <div className="text-base font-black text-teal-900">
                {config.lastBalance !== null && config.lastBalance !== undefined
                  ? `${Number(config.lastBalance).toLocaleString()} เครดิต`
                  : 'กดเช็คเครดิต'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleRefreshBalance}
              disabled={isLoadingStatus}
              className="p-2 rounded-xl bg-white hover:bg-teal-100 text-teal-700 border border-teal-200 transition-all active:scale-95 cursor-pointer"
              title="เช็คเครดิตและอัปเดตรายชื่อผู้ส่ง"
            >
              <RefreshCw size={16} className={isLoadingStatus ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      {/* Provider Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
        <button
          type="button"
          onClick={() => persistPatch({ provider: 'traccar' }, 'สลับช่องทางเป็น ซิมมือถือร้าน (Traccar) แล้ว')}
          className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
            isTraccar
              ? 'border-emerald-500 bg-emerald-50/70 shadow-sm'
              : 'border-gray-200 bg-white hover:border-gray-300'
          }`}
        >
          <div className={`p-2 rounded-xl shrink-0 ${isTraccar ? 'bg-emerald-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
            <Smartphone size={18} />
          </div>
          <div>
            <div className="font-black text-sm text-gray-900 flex items-center gap-1.5">
              <span>ซิมมือถือร้าน (Traccar)</span>
              <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-md">
                แนะนำ
              </span>
            </div>
            <div className="text-[11px] text-gray-500 mt-0.5">
              ส่งจากซิมมือถือ Android ของร้าน ไม่ต้องเป็นนิติบุคคล แนบลิงก์ได้ปกติ
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => persistPatch({ provider: 'sms-kub' }, 'สลับช่องทางเป็น SMS-KUB API แล้ว')}
          className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
            !isTraccar
              ? 'border-teal-500 bg-teal-50/70 shadow-sm'
              : 'border-gray-200 bg-white hover:border-gray-300'
          }`}
        >
          <div className={`p-2 rounded-xl shrink-0 ${!isTraccar ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
            <Cloud size={18} />
          </div>
          <div>
            <div className="font-black text-sm text-gray-900">SMS-KUB API</div>
            <div className="text-[11px] text-gray-500 mt-0.5">
              ส่งผ่านค่าย SMS Gateway (เหมาะสำหรับนิติบุคคลที่อนุมัติ Sender Name แล้ว)
            </div>
          </div>
        </button>
      </div>

      {/* Toggles */}
      <div className="space-y-3 my-5">
        {[
          {
            key: 'enabled',
            label: 'เปิดใช้งานส่ง SMS อัตโนมัติเมื่อแอดมินจองคิว',
            desc: 'เมื่อกดบันทึกคิว ระบบหลังบ้านจะยิง SMS ส่งให้ลูกค้าทันที (รองรับทั้งจองจากคอมพิวเตอร์ iPad และมือถือ)',
          },
          {
            key: 'onlyNonLineCustomers',
            label: 'โหมดประหยัด: ตั้งค่าเริ่มต้นให้ส่งเฉพาะลูกค้าที่ยังไม่ได้ผูก LINE',
            desc: 'หากเปิดไว้ ลูกค้าที่มี LINE อยู่แล้วจะได้ E-Ticket ทาง LINE อย่างเดียว (แอดมินยังกดเปิดสวิตช์ส่ง SMS รายคิวในหน้าจองได้)',
          },
          {
            key: 'includeLink',
            label: 'แนบลิงก์หน้าตั๋วจองออนไลน์ (E-Ticket URL) ในข้อความ SMS',
            desc: 'แนบลิงก์ https://iris-clinic-admin.web.app/t/... เพื่อให้ลูกค้าเปิดดู QR Code เช็คอินได้ทันที',
          },
        ].map(({ key, label, desc }) => {
          const isOn =
            key === 'onlyNonLineCustomers'
              ? Boolean(config[key])
              : config[key] !== false;
          return (
            <div
              key={key}
              className={`flex items-center justify-between p-4 rounded-2xl border transition-all ${
                isOn ? 'border-teal-200 bg-teal-50/60' : 'border-gray-200 bg-gray-50'
              }`}
            >
              <div className="flex-1 mr-4">
                <div className={`font-bold text-sm ${isOn ? 'text-gray-900' : 'text-gray-500'}`}>
                  {label}
                </div>
                <div className="text-xs text-gray-500 mt-0.5 leading-relaxed">{desc}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  persistPatch(
                    { [key]: !isOn },
                    `${!isOn ? 'เปิด' : 'ปิด'} "${label}" แล้ว`
                  )
                }
                className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm transition-all shrink-0 cursor-pointer ${
                  isOn
                    ? 'bg-teal-500 text-white shadow-md shadow-teal-200'
                    : 'bg-gray-200 text-gray-500'
                }`}
              >
                {isOn ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                {isOn ? 'เปิด' : 'ปิด'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Credentials Form */}
      <form
        onSubmit={handleSaveCredentials}
        className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-4"
      >
        {isTraccar ? (
          <>
            <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Smartphone size={16} className="text-emerald-600" />
              <span>ตั้งค่าแอป Traccar SMS Gateway (Android)</span>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1 leading-relaxed">
              <div className="font-black">วิธีเอารหัสจากแอป Traccar SMS Gateway ในมือถือ Android:</div>
              <div>1. เปิดแอป <b>Traccar SMS Gateway</b> บนมือถือร้าน แล้วกดอนุญาตสิทธิ์ส่ง SMS (Allow)</div>
              <div>2. กดคัดลอกรหัสตรงช่อง <b>Cloud API Key</b> (รหัสยาวๆ บนหน้าแรกของแอป)</div>
              <div>3. นำมาวางในช่องด้านล่างแล้วกด <b>บันทึก</b> จากนั้นลองกดทดสอบส่ง SMS ได้ทันทีครับ</div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Cloud API Key (จากหน้าแรกของแอป Traccar SMS Gateway)
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={config.traccarToken || ''}
                  onChange={(e) => setConfig((prev) => ({ ...prev, traccarToken: e.target.value }))}
                  placeholder="วางรหัส Cloud API Key ที่คัดลอกจากแอป Traccar..."
                  className="w-full pl-3.5 pr-11 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-mono text-slate-800 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="absolute right-2.5 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  ช่องซิมการ์ด (กรณีมือถือมี 2 ซิม)
                </label>
                <select
                  value={config.traccarSlot === '' || config.traccarSlot === null || config.traccarSlot === undefined ? '' : String(config.traccarSlot)}
                  onChange={(e) => setConfig((prev) => ({ ...prev, traccarSlot: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:border-emerald-400"
                >
                  <option value="">ใช้ซิมหลักของเครื่อง (Default)</option>
                  <option value="0">SIM 1 (ช่องที่ 1)</option>
                  <option value="1">SIM 2 (ช่องที่ 2)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Cloud Endpoint URL (ไม่ต้องเปลี่ยน)
                </label>
                <input
                  type="text"
                  value={config.traccarUrl || 'https://www.traccar.org/sms/'}
                  onChange={(e) => setConfig((prev) => ({ ...prev, traccarUrl: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-600 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>บันทึกค่า Traccar SMS Gateway</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Key size={16} className="text-teal-600" />
              <span>ข้อมูลการเชื่อมต่อ API (console.sms-kub.com)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  API ID / ชื่อบัญชีอ้างอิง
                </label>
                <input
                  type="text"
                  value={config.apiId || ''}
                  onChange={(e) => setConfig((prev) => ({ ...prev, apiId: e.target.value }))}
                  placeholder="เช่น smecode_api001"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-mono text-slate-800 focus:outline-none focus:border-teal-400"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  ชื่อผู้ส่ง (Sender Name)
                </label>
                {Array.isArray(config.availableSenders) && config.availableSenders.length > 0 ? (
                  <select
                    value={config.sender || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, sender: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                  >
                    {config.availableSenders.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={config.sender || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, sender: e.target.value }))}
                    placeholder="เช่น SMS-DEMO"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:border-teal-400"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                SMS-KUB API Key
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={config.apiKey || ''}
                  onChange={(e) => setConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="วาง API Key จากหน้า Console ของ SMS-KUB..."
                  className="w-full pl-3.5 pr-11 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-mono text-slate-800 focus:outline-none focus:border-teal-400"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="absolute right-2.5 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-xs rounded-xl shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>บันทึกค่า API & ตรวจสอบเครดิต</span>
              </button>
            </div>
          </>
        )}
      </form>

      {/* Test Send Section */}
      <div className="border-t border-gray-100 pt-5 mt-6">
        <h4 className="font-bold text-gray-800 text-sm mb-1 flex items-center gap-2">
          <Send size={15} className="text-teal-600" />
          <span>ทดสอบยิง SMS ตั๋วจองจริง</span>
        </h4>
        <p className="text-xs text-gray-500 mb-3">
          {isTraccar
            ? 'กรอกเบอร์มือถือปลายทาง แล้วกดส่ง — มือถือ Android ของร้านจะยิง SMS ออกไปหาเบอร์นี้ภายใน 2–5 วินาที'
            : 'กรอกเบอร์มือถือเพื่อทดสอบยิง SMS ผ่าน SMS-KUB (ใช้เครดิตจริงตามความยาวข้อความ)'}
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="tel"
            maxLength={12}
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="กรอกเบอร์มือถือ 10 หลัก เช่น 0812345678"
            className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm font-mono text-gray-800 focus:outline-none focus:border-teal-400"
          />
          <button
            type="button"
            onClick={handleSendTestSms}
            disabled={isSendingTest || !testPhone.trim()}
            className="px-5 py-2.5 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-md flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
          >
            {isSendingTest ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            <span>{isSendingTest ? 'กำลังส่ง SMS...' : 'ส่ง SMS ทดสอบ'}</span>
          </button>
        </div>

        {testResult && (
          <div
            className={`mt-3 p-3.5 rounded-2xl border text-xs font-bold flex items-start gap-2 ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
            )}
            <div>
              {testResult.ok ? (
                <span>
                  {testResult.provider === 'traccar'
                    ? 'ส่งคำสั่งไปที่มือถือร้าน (Traccar) สำเร็จ! กรุณารอรับ SMS บนมือถือปลายทางภายใน 2–5 วินาที'
                    : `ส่ง SMS สำเร็จ! (ผู้ส่ง: ${testResult.from} • ใช้ไป ${testResult.used ?? 1} เครดิต • คงเหลือ ${testResult.balance ?? '-'} เครดิต)`}
                </span>
              ) : (
                <span>ส่งไม่สำเร็จ: {testResult.error || 'เกิดข้อผิดพลาดจากผู้ให้บริการ'}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
