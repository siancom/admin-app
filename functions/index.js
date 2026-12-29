const functions = require("firebase-functions/v1");
const { onDocumentWritten, onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
admin.initializeApp();

// 📦 17TRACK proxy — แก้ CORS (17TRACK ไม่ส่ง allow-origin ให้เบราว์เซอร์) + ซ่อน token ไว้ฝั่ง server
const TRACK17_TOKEN = 'ECC6D924E26BE074DDDF0B6344EE82BC';
const TRACK17_ACTIONS = ['register', 'gettrackinfo', 'retrack', 'delet'];

exports.track17 = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  // path: /register หรือ /gettrackinfo
  const action = String(req.path || '').replace(/^\/+|\/+$/g, '');
  if (!TRACK17_ACTIONS.includes(action)) return res.status(404).json({ error: 'invalid action', action });

  try {
    const r = await fetch(`https://api.17track.net/track/v2.2/${action}`, {
      method: 'POST',
      headers: { '17token': TRACK17_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body)
    });
    const text = await r.text();
    res.set('Content-Type', 'application/json');
    res.status(r.status).send(text);
  } catch (e) {
    res.status(502).json({ error: e.toString() });
  }
});

const LINE_ENDPOINTS = {
  push: 'https://api.line.me/v2/bot/message/push',
  multicast: 'https://api.line.me/v2/bot/message/multicast',
  broadcast: 'https://api.line.me/v2/bot/message/broadcast',
  narrowcast: 'https://api.line.me/v2/bot/message/narrowcast',
};

exports.lineProxy = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).send('');
    return;
  }
  
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    // Allow client to specify endpoint type via _endpoint field or query param
    const endpointKey = req.query.endpoint || req.body?._endpoint || 'push';
    const lineUrl = LINE_ENDPOINTS[endpointKey] || LINE_ENDPOINTS.push;

    // Remove internal _endpoint field before forwarding
    const body = { ...req.body };
    delete body._endpoint;

    const lineRes = await fetch(lineUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': req.headers.authorization
      },
      body: JSON.stringify(body)
    });
    const text = await lineRes.text();
    res.status(lineRes.status).send(text);
  } catch(e) {
    res.status(500).send(e.toString());
  }
});

exports.wooProxy = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.status(204).send('');
    return;
  }
  
  try {
    const targetUrl = req.query.url;
    if (!targetUrl) return res.status(400).send('Missing url param');
    
    const headers = { 'Accept': req.headers['accept'] || 'application/json' };
    if (req.headers.authorization) headers['Authorization'] = req.headers.authorization;
    if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];

    const fetchOpts = { method: req.method, headers };
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
      fetchOpts.body = typeof req.body === 'object' ? JSON.stringify(req.body) : req.body;
    }

    const r = await fetch(targetUrl, fetchOpts);
    const text = await r.text();
    res.set('Content-Type', r.headers.get('content-type') || 'application/json');
    res.status(r.status).send(text);
  } catch (e) {
    res.status(502).json({ error: e.toString() });
  }
});

// 🚚 iShip Open API Proxy — แก้ CORS + รองรับ Auto Refresh Token จาก Firestore (app_settings/shipping) + ดาวน์โหลดใบปะหน้า PDF
const ISHIP_ALLOWED_PATHS = [
  'auth/requestToken',
  'courier_code',
  'create_order',
  'request_courier',
  'query_orders',
  'cancel_order',
  'traces',
  'download/pdf'
];

exports.ishipProxy = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.status(204).send('');
    return;
  }

  try {
    let subPath = String(req.path || req.query.endpoint || '').replace(/^\/+|\/+$/g, '');
    if (subPath === 'requestToken') subPath = 'auth/requestToken';
    const isAllowed = ISHIP_ALLOWED_PATHS.includes(subPath) || /^get_order\/[A-Za-z0-9_-]+$/.test(subPath);
    if (!isAllowed) {
      return res.status(400).json({ status: false, message: `Unsupported iShip endpoint: ${subPath}` });
    }

    const db = getFirestore('iris-care');
    const shippingDocRef = db.collection('app_settings').doc('shipping');

    // กรณีขอ Token ใหม่ด้วยเบอร์โทร + รหัสผ่าน
    if (subPath === 'auth/requestToken') {
      const authRes = await fetch('https://app.iship.cloud/api/auth/requestToken', {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body || {})
      });
      const authText = await authRes.text();
      res.set('Content-Type', 'application/json');
      return res.status(authRes.status).send(authText);
    }

    // ดึง Token จาก Header หรือจาก Firestore app_settings/shipping
    let token = '';
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.replace(/^Bearer\s+/i, '').trim();
    }
    const shippingSnap = await shippingDocRef.get();
    const shippingCfg = shippingSnap.exists ? (shippingSnap.data() || {}) : {};
    if (!token && shippingCfg.ishipToken) {
      token = String(shippingCfg.ishipToken).trim();
    }

    const isPdfDownload = subPath === 'download/pdf';

    const callIShip = async (bearerToken) => {
      const queryStr = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      const targetUrl = `https://app.iship.cloud/api/${subPath}${queryStr}`;
      const fetchOpts = {
        method: req.method,
        headers: {
          'Accept': isPdfDownload ? 'application/pdf, application/json, */*' : 'application/json',
          ...(req.method !== 'GET' && req.method !== 'HEAD' ? { 'Content-Type': 'application/json' } : {}),
          ...(bearerToken ? { 'Authorization': `Bearer ${bearerToken}` } : {})
        }
      };
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
        fetchOpts.body = typeof req.body === 'object' ? JSON.stringify(req.body) : req.body;
      }
      return fetch(targetUrl, fetchOpts);
    };

    const sendPdfIfBinary = async (response) => {
      const respType = String(response.headers.get('content-type') || '').toLowerCase();
      if (respType.includes('pdf') || respType.includes('octet-stream')) {
        const pdfBuf = Buffer.from(await response.arrayBuffer());
        const safeTrack = String(req.query.tracks || 'waybill').replace(/[^a-zA-Z0-9_-]/g, '');
        res.set('Content-Type', 'application/pdf');
        res.set('Content-Disposition', `inline; filename="iship-label-${safeTrack}.pdf"`);
        res.status(response.status).send(pdfBuf);
        return true;
      }
      return false;
    };

    let r = await callIShip(token);
    if (isPdfDownload && r.ok && await sendPdfIfBinary(r)) {
      return;
    }

    let text = await r.text();

    // หาก Token หมดอายุ/ไม่ถูกต้อง และมีเบอร์โทร+รหัสผ่านบันทึกไว้ ให้ขอ Token ใหม่อัตโนมัติแล้วลองซ้ำ 1 ครั้ง
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    const isUnauth = r.status === 401 || parsed?.code === 9999 || parsed?.message === 'Unauthenticated';

    if (isUnauth && shippingCfg.ishipPhone && shippingCfg.ishipPassword) {
      const refreshRes = await fetch('https://app.iship.cloud/api/auth/requestToken', {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: shippingCfg.ishipPhone, password: shippingCfg.ishipPassword })
      });
      const refreshData = await refreshRes.json().catch(() => null);
      const newToken = refreshData?.data?.accessToken;
      if (newToken) {
        await shippingDocRef.set({ ishipToken: newToken, tokenUpdatedAt: new Date().toISOString() }, { merge: true });
        r = await callIShip(newToken);
        if (isPdfDownload && r.ok && await sendPdfIfBinary(r)) {
          return;
        }
        text = await r.text();
      }
    }

    res.set('Content-Type', 'application/json');
    return res.status(r.status).send(text);
  } catch (e) {
    console.error('ishipProxy error:', e);
    return res.status(502).json({ status: false, message: e.toString() });
  }
});

// 📱 SMS-KUB API Proxy — ส่ง SMS ลิงก์ตั๋วจองอัตโนมัติ & เช็คเครดิต/รายชื่อผู้ส่ง (Sender Name)
exports.smsKubProxy = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).send('');
  }

  try {
    const db = getFirestore('iris-care');
    const smsDocRef = db.collection('app_settings').doc('sms');
    const smsSnap = await smsDocRef.get();
    const smsCfg = smsSnap.exists ? (smsSnap.data() || {}) : {};

    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const subPath = String(req.path || req.query.action || body.action || '').replace(/^\/+|\/+$/g, '');
    const action = req.method === 'GET' ? (subPath || 'status') : (subPath || (body.to ? 'send' : 'status'));
    const provider = String(body.provider || smsCfg.provider || 'sms-kub').trim().toLowerCase();

    // =========================================================================
    // 📱 MODE A: TRACCAR SMS GATEWAY (ส่ง SMS อัตโนมัติผ่านซิมมือถือ Android ของร้าน)
    // =========================================================================
    if (provider === 'traccar') {
      const traccarUrl = String(body.traccarUrl || smsCfg.traccarUrl || 'https://www.traccar.org/sms/').trim();
      const traccarToken = String(body.traccarToken || smsCfg.traccarToken || '').trim();
      const rawSlot = body.traccarSlot !== undefined ? body.traccarSlot : smsCfg.traccarSlot;
      const traccarSlot = (rawSlot === 0 || rawSlot === 1 || rawSlot === '0' || rawSlot === '1') ? Number(rawSlot) : null;

      if (action === 'status' || action === 'balance') {
        if (!traccarToken) {
          return res.status(200).json({
            ok: false,
            provider: 'traccar',
            error: 'ยังไม่ได้วาง Cloud API Key จากแอป Traccar SMS Gateway ในหน้าตั้งค่า'
          });
        }
        return res.status(200).json({
          ok: true,
          provider: 'traccar',
          activeSender: 'ซิมมือถือร้าน (Traccar)',
          enabled: smsCfg.enabled !== false,
          balance: null
        });
      }

      if (action === 'send') {
        if (smsCfg.enabled === false && !body.forceTest) {
          return res.status(200).json({
            ok: false,
            skipped: true,
            error: 'ระบบส่ง SMS อัตโนมัติถูกปิดใช้งานอยู่ในหน้าตั้งค่า'
          });
        }
        if (!traccarToken) {
          return res.status(400).json({
            ok: false,
            error: 'ยังไม่ได้ตั้งค่า Cloud API Key ของ Traccar SMS Gateway ในหน้าตั้งค่าระบบ'
          });
        }

        let rawPhone = String(body.to || body.phone || '').replace(/\D/g, '');
        if (rawPhone.startsWith('66') && rawPhone.length === 11) {
          rawPhone = '0' + rawPhone.slice(2);
        }
        if (!/^0[1-9]\d{7,8}$/.test(rawPhone)) {
          return res.status(400).json({
            ok: false,
            error: `เบอร์โทรศัพท์ปลายทางไม่ถูกต้อง (${body.to || '-'})`
          });
        }

        const message = String(body.message || '').trim();
        if (!message) {
          return res.status(400).json({ ok: false, error: 'กรุณาระบุข้อความ SMS ที่ต้องการส่ง' });
        }

        const payload = { to: rawPhone, message };
        if (traccarSlot !== null) payload.slot = traccarSlot;

        const traccarRes = await fetch(traccarUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': traccarToken
          },
          body: JSON.stringify(payload)
        });

        const respText = await traccarRes.text().catch(() => '');
        if (!traccarRes.ok) {
          return res.status(200).json({
            ok: false,
            provider: 'traccar',
            error: `ส่งผ่าน Traccar ไม่สำเร็จ (HTTP ${traccarRes.status}): ${respText || 'ตรวจสอบ Cloud API Key และอินเทอร์เน็ตมือถือร้าน'}`
          });
        }

        if (body.bookingId) {
          await db.collection('bookings').doc(String(body.bookingId)).set({
            smsSent: true,
            smsSentAt: new Date().toISOString(),
            smsSender: 'Traccar-SIM',
            smsProvider: 'traccar'
          }, { merge: true }).catch(err => console.warn('Failed to update booking smsSent:', err));
        }

        return res.status(200).json({
          ok: true,
          provider: 'traccar',
          to: rawPhone,
          from: 'ซิมมือถือร้าน (Traccar)',
          sent: 1,
          used: 0,
          balance: null,
          raw: respText
        });
      }

      return res.status(400).json({ ok: false, error: `Unsupported Traccar SMS action: ${action}` });
    }

    // =========================================================================
    // 📱 MODE B: SMS-KUB API
    // =========================================================================
    const baseUrl = String(body.baseUrl || smsCfg.baseUrl || 'https://console.sms-kub.com/api').replace(/\/+$/, '');
    const apiKey = String(body.apiKey || smsCfg.apiKey || '').trim();

    if (!apiKey) {
      return res.status(400).json({
        ok: false,
        error: 'ยังไม่ได้ตั้งค่า SMS-KUB API Key ในหน้าตั้งค่าระบบ'
      });
    }

    // 1. ตรวจสอบเครดิตคงเหลือและรายชื่อ Sender ที่อนุมัติแล้ว
    if (action === 'status' || action === 'balance') {
      const [balRes, senderRes] = await Promise.all([
        fetch(`${baseUrl}/transactions/balance`, {
          method: 'GET',
          headers: { 'key': apiKey, 'Accept': 'application/json' }
        }),
        fetch(`${baseUrl}/senders/usable`, {
          method: 'GET',
          headers: { 'key': apiKey, 'Accept': 'application/json' }
        })
      ]);

      const balJson = await balRes.json().catch(() => ({}));
      const senderJson = await senderRes.json().catch(() => ({}));

      if (!balRes.ok || (balJson.code && balJson.code !== 200)) {
        return res.status(balRes.status === 200 ? 400 : balRes.status).json({
          ok: false,
          error: balJson.error || balJson.message || 'API Key ไม่ถูกต้อง หรือไม่สามารถเชื่อมต่อ SMS-KUB ได้',
          raw: balJson
        });
      }

      const senders = Array.isArray(senderJson?.data)
        ? senderJson.data.map(s => ({
            id: s.id || '',
            name: s.name || '',
            type: s.type || '',
            status: s.status || ''
          })).filter(s => s.name)
        : [];

      const balance = balJson?.data?.balance ?? balJson?.balance ?? 0;
      const expireDate = balJson?.data?.expire_date || null;
      const activeSender = smsCfg.sender || (senders[0]?.name || '');

      // อัปเดตแคชยอดเครดิตและผู้ส่งเริ่มต้นลง Firestore
      const cachePatch = {
        lastBalance: Number(balance),
        expireDate,
        availableSenders: senders.map(s => s.name),
        balanceUpdatedAt: new Date().toISOString()
      };
      if (!smsCfg.sender && activeSender) {
        cachePatch.sender = activeSender;
      }
      await smsDocRef.set(cachePatch, { merge: true });

      return res.status(200).json({
        ok: true,
        balance: Number(balance),
        expireDate,
        senders,
        activeSender,
        enabled: smsCfg.enabled !== false
      });
    }

    // 2. ส่งข้อความ SMS ด่วน (Instant SMS)
    if (action === 'send') {
      if (smsCfg.enabled === false && !body.forceTest) {
        return res.status(200).json({
          ok: false,
          skipped: true,
          error: 'ระบบส่ง SMS อัตโนมัติถูกปิดใช้งานอยู่ในหน้าตั้งค่า'
        });
      }

      let rawPhone = String(body.to || body.phone || '').replace(/\D/g, '');
      if (rawPhone.startsWith('66') && rawPhone.length === 11) {
        rawPhone = '0' + rawPhone.slice(2);
      }
      if (!/^0[1-9]\d{7,8}$/.test(rawPhone)) {
        return res.status(400).json({
          ok: false,
          error: `เบอร์โทรศัพท์ปลายทางไม่ถูกต้อง (${body.to || '-'})`
        });
      }

      const message = String(body.message || '').trim();
      if (!message) {
        return res.status(400).json({ ok: false, error: 'กรุณาระบุข้อความ SMS ที่ต้องการส่ง' });
      }

      let senderName = String(body.sender || body.from || smsCfg.sender || '').trim();
      if (!senderName) {
        const senderRes = await fetch(`${baseUrl}/senders/usable`, {
          method: 'GET',
          headers: { 'key': apiKey, 'Accept': 'application/json' }
        });
        const senderJson = await senderRes.json().catch(() => ({}));
        const firstSender = Array.isArray(senderJson?.data) && senderJson.data[0]?.name;
        senderName = firstSender || 'SMS-DEMO';
        if (firstSender) {
          await smsDocRef.set({ sender: firstSender }, { merge: true });
        }
      }

      const sendRes = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'key': apiKey
        },
        body: JSON.stringify({
          to: [rawPhone],
          from: senderName,
          message
        })
      });

      const sendJson = await sendRes.json().catch(() => ({}));
      const isCodeOk = sendRes.ok && Number(sendJson?.code) === 200;
      const sentCount = Number(sendJson?.data?.send ?? 0);
      const blockedCount = Number(sendJson?.data?.block ?? 0);
      const usedCredits = Number(sendJson?.data?.used ?? 0);
      const newBalance = sendJson?.data?.balance ?? sendJson?.balance ?? null;

      if (newBalance !== null && newBalance !== undefined) {
        await smsDocRef.set({
          lastBalance: Number(newBalance),
          balanceUpdatedAt: new Date().toISOString()
        }, { merge: true });
      }

      if (!isCodeOk) {
        return res.status(200).json({
          ok: false,
          error: sendJson?.error || sendJson?.message || 'ส่ง SMS ไม่สำเร็จ กรุณาตรวจสอบ Sender Name หรือเครดิตคงเหลือ',
          balance: newBalance,
          raw: sendJson
        });
      }

      if (sentCount <= 0 && blockedCount > 0) {
        return res.status(200).json({
          ok: false,
          blocked: true,
          error: 'เครือข่ายบล็อกการส่งข้อความนี้ (เบอร์อาจติด Blocklist หรือข้อความที่มีลิงก์ยังไม่ได้ Whitelist กับผู้ให้บริการ SMS)',
          balance: newBalance,
          data: sendJson?.data
        });
      }

      if (body.bookingId) {
        await db.collection('bookings').doc(String(body.bookingId)).set({
          smsSent: true,
          smsSentAt: new Date().toISOString(),
          smsSender: senderName,
          smsUsedCredits: usedCredits
        }, { merge: true }).catch(err => console.warn('Failed to update booking smsSent:', err));
      }

      return res.status(200).json({
        ok: true,
        to: rawPhone,
        from: senderName,
        sent: sentCount,
        blocked: blockedCount,
        used: usedCredits,
        balance: newBalance,
        type: sendJson?.data?.type || ''
      });
    }

    return res.status(400).json({ ok: false, error: `Unsupported SMS action: ${action}` });
  } catch (e) {
    console.error('smsKubProxy error:', e);
    return res.status(502).json({ ok: false, error: e.toString() });
  }
});

exports.omiseCharge = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).send('');
    return;
  }
  
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const { token, amount, description, returnUri, sourceType, installmentTerm } = req.body;
    if ((!token && !sourceType) || !amount) {
      return res.status(400).json({ error: 'Missing token, sourceType or amount' });
    }

    // Get secret key from Firestore 'iris-care' database
    const db = getFirestore('iris-care');
    const docSnap = await db.collection('app_settings').doc('payment').get();
    const omiseSecretKey = docSnap.exists ? docSnap.data().omiseSecretKey : null;

    if (!omiseSecretKey) {
      return res.status(500).json({ error: 'Omise Secret Key is not configured in backend' });
    }

    // Amount must be in subunits (THB -> satang)
    const amountInSatang = Math.round(Number(amount) * 100);

    // Call Omise API
    const authHeader = 'Basic ' + Buffer.from(omiseSecretKey + ':').toString('base64');
    
    const params = new URLSearchParams();
    params.append('amount', amountInSatang.toString());
    params.append('currency', 'THB');
    if (sourceType) {
      params.append('source[type]', sourceType);
      if (installmentTerm) params.append('source[installment_term]', installmentTerm.toString());
      params.append('return_uri', returnUri || 'https://iris-clinic-app.web.app/');
    } else if (token && token.startsWith('src_')) {
      params.append('source', token);
      params.append('return_uri', returnUri || 'https://iris-clinic-app.web.app/');
    } else if (token) {
      params.append('card', token);
    }
    if (description) params.append('description', description);

    const chargeRes = await fetch('https://api.omise.co/charges', {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    const chargeData = await chargeRes.json();
    
    if (!chargeRes.ok) {
      return res.status(chargeRes.status).json(chargeData);
    }
    
    // Return success
    res.status(200).json(chargeData);
  } catch (e) {
    console.error('omiseCharge error:', e);
    res.status(500).json({ error: e.toString() });
  }
});

exports.omiseWebhook = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
  try {
    const event = req.body;
    
    // We only care about charge.complete
    if (event.key === 'charge.complete' && event.data) {
      const charge = event.data;
      if (charge.status === 'successful') {
        const chargeId = charge.id;
        const db = getFirestore('iris-care');
        
        // Update histories
        const historiesRef = db.collection('histories');
        const historiesSnapshot = await historiesRef.where('chargeId', '==', chargeId).get();
        const batch = db.batch();
        
        if (!historiesSnapshot.empty) {
          for (const doc of historiesSnapshot.docs) {
            const data = doc.data();
            const statusCol = (data['สถานะ'] !== undefined) ? 'สถานะ' : 'col_22';
            const currentStatus = data[statusCol];
            if (currentStatus === 'รอชำระเงิน' || currentStatus === 'รอตรวจสอบ' || currentStatus === 'รอดำเนินการ') {
               batch.update(doc.ref, { [statusCol]: 'สำเร็จ', updatedAt: new Date().toISOString() });
            }
          }
        }

        // Update orders
        const ordersRef = db.collection('orders');
        const ordersSnapshot = await ordersRef.where('chargeId', '==', chargeId).get();
        if (!ordersSnapshot.empty) {
          for (const doc of ordersSnapshot.docs) {
            const data = doc.data();
            const currentStatus = data.status;
            const now = new Date();
            const dateStr = now.toLocaleDateString('th-TH');
            const cleanOrderPhone = String(data.customerPhone || data.cleanPhone || '').replace(/\D/g, '');
            const cName = String(data.customerName || 'ลูกค้าทั่วไป');

            // 🌟 ตรวจสอบและสร้างคอร์สเข้าสู่ระบบ POS อัตโนมัติเมื่อชำระเงินออนไลน์สำเร็จ
            if (!data.courseCreated) {
              const cartItems = Array.isArray(data.cartItems) ? data.cartItems : (Array.isArray(data.cart) ? data.cart : []);
              const courseItems = cartItems.filter(i => i && (i.type === 'course' || i.type === 'single_course' || i.category === 'ลงเครื่อง' || i.isAddon || i.isCourse || i.sessions));
              const itemsToCreate = courseItems.length > 0 ? courseItems : (data.courseName || data.itemType === 'course' ? [{
                name: data.courseName || data.itemName || 'คอร์สบริการ',
                price: data.totalPrice || data.price || 0,
                qty: Number(data.qty) || 1,
                sessions: data.sessions || "1",
                credit: data.credit || "0",
                desc: data.items || data.desc || ''
              }] : []);

              if (itemsToCreate.length > 0) {
                for (const item of itemsToCreate) {
                  const itemQty = Number(item.qty) || 1;
                  const itemSessions = String(item.sessions || item.selectedPromoOption?.sessions || "1");
                  const itemPrice = String(item.price || data.totalPrice || 0);
                  const itemName = String(item.name || data.courseName || 'คอร์สบริการ');

                  let expireDateStr = "";
                  if (item.type === 'single_course' || item.category === 'ลงเครื่อง' || item.isAddon || String(itemSessions) === '1') {
                    const expDate = new Date();
                    expDate.setDate(expDate.getDate() + 7);
                    const exY = expDate.getFullYear() + 543;
                    expireDateStr = `${String(expDate.getDate()).padStart(2, '0')}/${String(expDate.getMonth() + 1).padStart(2, '0')}/${exY}`;
                  }

                  for (let q = 0; q < itemQty; q++) {
                    const courseNo = `IC${Date.now().toString().slice(-6)}${q}`;
                    const courseRef = db.collection('courses').doc();
                    const courseData = {
                      "เบอร์โทร": String(data.customerPhone || data.cleanPhone || ''),
                      "col_1": String(data.customerPhone || data.cleanPhone || ''),
                      "cleanPhone": cleanOrderPhone,
                      "เลขที่ใบคอส": courseNo,
                      "col_2": courseNo,
                      "วันที่ซื้อ": dateStr,
                      "col_3": dateStr,
                      "ผู้ซื้อคอส": cName,
                      "col_9": cName,
                      "ชื่อคอส": itemName,
                      "col_8": itemName,
                      "สาขาที่ซื้อ": String(data.branch || "เฉวง"),
                      "ราคา": itemPrice,
                      "col_13": itemPrice,
                      "เครดิตที่ได้รับ": "0",
                      "col_14": "0",
                      "จำนวนครั้งที่ได้": itemSessions,
                      "col_10": itemSessions,
                      "col_4": itemSessions,
                      "ยอดค้างชำระ": "0",
                      "ยอดชำระแล้วทั้งหมด": itemPrice,
                      "ครั้งที่ใช้": "0",
                      "col_5": "0",
                      "ครั้งที่เหลือดิบ": itemSessions,
                      "col_33": itemSessions,
                      "สถานะ": "ยังคงเหลือ",
                      "col_6": "ยังคงเหลือ",
                      "ประเภทการชำระ": "ชำระออนไลน์ (Omise)",
                      "รายการที่ได้รับ": String(item.desc || item.items || ''),
                      "col_11": String(item.desc || item.items || ''),
                      "claimedItems": [],
                      "createdAt": now.toISOString(),
                      "orderNo": String(data.orderNo || ''),
                      "refOrderNo": String(data.orderNo || '')
                    };
                    if (expireDateStr) courseData["วันหมดอายุ"] = expireDateStr;
                    batch.set(courseRef, courseData);
                  }
                }
              }
            }

            const cartItems = Array.isArray(data.cartItems) ? data.cartItems : (Array.isArray(data.cart) ? data.cart : []);
            const paidAmt = Number(data.totalPrice ?? data.price ?? (charge.amount ? charge.amount / 100 : 0));
            const rawBranch = String(data.branch || 'เฉวง').replace(/^สาขา/, '').trim() || 'เฉวง';
            const summaryTitle = data.courseName || (cartItems.length > 0 ? cartItems.map(i => `${i.name || 'สินค้า'} x${i.qty || 1}`).join(', ') : (data.itemName || 'รายการสั่งซื้อออนไลน์'));

            // 🌟 ตัดสต็อกสินค้าอัตโนมัติเข้าสาขาใน POS เมื่อชำระผ่าน Omise สำเร็จ
            if (!data.stockDeducted) {
              const productItems = cartItems.filter(i => i && (i.type === 'product' || i.type === 'simple'));
              for (const item of productItems) {
                const pId = String(item.productId || item.id || '').trim();
                if (!pId) continue;
                try {
                  const prodRef = db.collection('products').doc(pId);
                  const prodSnap = await prodRef.get();
                  if (prodSnap.exists) {
                    const pData = prodSnap.data() || {};
                    const nextStockByBranch = { ...(pData.stock_by_branch || {}) };
                    const curBr = nextStockByBranch[rawBranch] !== undefined
                      ? Number(nextStockByBranch[rawBranch]) || 0
                      : (Number(pData['จำนวนคงเหลือ']) || 0);
                    const qty = Number(item.qty) || 1;
                    nextStockByBranch[rawBranch] = Math.max(0, curBr - qty);
                    const nextTotal = Object.keys(nextStockByBranch).length > 0
                      ? Object.values(nextStockByBranch).reduce((s, v) => s + (Number(v) || 0), 0)
                      : Math.max(0, (Number(pData['จำนวนคงเหลือ']) || 0) - qty);
                    batch.update(prodRef, {
                      stock_by_branch: nextStockByBranch,
                      'จำนวนคงเหลือ': String(nextTotal)
                    });
                  }
                } catch (stockErr) {
                  console.warn('Webhook stock deduct warning:', stockErr);
                }
              }
            }

            const posSyncFields = {
              courseCreated: true,
              stockDeducted: true,
              price: String(paidAmt),
              totalPrice: paidAmt,
              courseName: summaryTitle,
              branch: rawBranch,
              source: data.source || 'LIFF',
              channel: data.channel || 'liff',
              orderChannel: data.orderChannel || 'liff',
              paymentGateway: data.paymentGateway || data.paymentMethod || 'omise',
              paymentMethod: 'โอนเงิน',
              splitPayment: {
                cash: 0,
                transfer: paidAmt,
                credit: 0,
                cod: 0
              },
              updatedAt: now.toISOString()
            };

            if (currentStatus === 'รอชำระเงิน' || currentStatus === 'รอตรวจสอบ' || currentStatus === 'รอดำเนินการ') {
              batch.update(doc.ref, { status: 'สำเร็จ', ...posSyncFields });
            } else if (!data.courseCreated || !data.stockDeducted) {
              batch.update(doc.ref, posSyncFields);
            }

            // 🌟 ส่งการแจ้งเตือนคำสั่งซื้อชำระเงินสำเร็จเข้า LINE ส่วนตัวของลูกค้า
            if (data.lineUid && !String(data.lineUid).includes('mock')) {
              try {
                const lineToken = 'ZETupyqjlJyWxas+yaTBSDuGIkZKAwd8B6bWsZhmqfC+A00I/9LfZm8fSu31l8buhDOZbJhCivLyWiTVsxCZvOmAB0wmAYf4Q+t2jad/G1ZIzmnfo66k79bG6W9QQJIZcJxWuPEj9K5QAQKlVlXSbgdB04t89/1O/w1cDnyilFU=';
                const flexMessage = {
                  to: data.lineUid,
                  messages: [{
                    type: "flex",
                    altText: `ชำระเงินสำเร็จแล้ว: ${data.orderNo || ''}`,
                    contents: {
                      type: "bubble",
                      size: "mega",
                      header: {
                        type: "box",
                        layout: "vertical",
                        contents: [{ type: "text", text: "ชำระเงินสำเร็จแล้ว ✅", color: "#ffffff", weight: "bold", size: "md" }],
                        backgroundColor: "#10b981",
                        paddingAll: "12px"
                      },
                      body: {
                        type: "box",
                        layout: "vertical",
                        contents: [
                          { type: "text", text: "รายละเอียดคำสั่งซื้อ", weight: "bold", size: "xl", wrap: true, margin: "md" },
                          { type: "image", url: `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${data.orderNo || chargeId}`, size: "xl", aspectRatio: "1:1", margin: "md" },
                          {
                            type: "box",
                            layout: "vertical",
                            margin: "lg",
                            spacing: "sm",
                            contents: [
                              { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "รหัสออเดอร์", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: String(data.orderNo || '').substring(0, 10).toUpperCase(), wrap: true, color: "#666666", size: "sm", flex: 5 }] },
                              { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "สถานะ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: "ชำระเงินแล้ว", wrap: true, color: "#10b981", weight: "bold", size: "sm", flex: 5 }] },
                              { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "ยอดสุทธิ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: `฿${(Number(data.totalPrice || 0)).toLocaleString()}`, wrap: true, color: "#666666", size: "sm", flex: 5 }] }
                            ]
                          }
                        ]
                      }
                    }
                  }]
                };
                await fetch('https://api.line.me/v2/bot/message/push', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${lineToken}`
                  },
                  body: JSON.stringify(flexMessage)
                });
              } catch(lineErr) {
                console.error('Error sending LINE message from omiseWebhook:', lineErr);
              }
            }
          }
        }
        
        await batch.commit();
      }
    }
    res.status(200).send('Webhook processed');
  } catch(e) {
    console.error('Webhook error:', e);
    res.status(500).send(e.toString());
  }
});

exports.checkOmiseCharge = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).send('');
    return;
  }
  
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const { chargeId } = req.body;
    if (!chargeId) {
      return res.status(400).json({ error: 'Missing chargeId' });
    }

    const db = getFirestore('iris-care');
    const docSnap = await db.collection('app_settings').doc('payment').get();
    const omiseSecretKey = docSnap.exists ? docSnap.data().omiseSecretKey : null;

    if (!omiseSecretKey) {
      return res.status(500).json({ error: 'Omise Secret Key is not configured' });
    }

    const authHeader = 'Basic ' + Buffer.from(omiseSecretKey + ':').toString('base64');
    
    const chargeRes = await fetch(`https://api.omise.co/charges/${chargeId}`, {
      method: 'GET',
      headers: {
        'Authorization': authHeader
      }
    });

    const chargeData = await chargeRes.json();
    
    if (!chargeRes.ok) {
      return res.status(chargeRes.status).json(chargeData);
    }
    
    res.status(200).json(chargeData);
  } catch (e) {
    console.error('checkOmiseCharge error:', e);
    res.status(500).json({ error: e.toString() });
  }
});

// 💸 Omise Refund API (รองรับพนักงานกดคืนเงินให้ลูกค้าผ่านระบบ Omise อัตโนมัติ)
exports.omiseRefund = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).send('');
    return;
  }

  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const { chargeId, amount } = req.body || {};
    if (!chargeId) {
      return res.status(400).json({ ok: false, error: 'ไม่พบรหัสรายการชำระเงิน (chargeId)' });
    }

    const db = getFirestore('iris-care');
    const docSnap = await db.collection('app_settings').doc('payment').get();
    const omiseSecretKey = docSnap.exists ? docSnap.data().omiseSecretKey : null;

    if (!omiseSecretKey) {
      return res.status(500).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Omise Secret Key ในระบบ' });
    }

    const authHeader = 'Basic ' + Buffer.from(omiseSecretKey + ':').toString('base64');

    // 1. ตรวจสอบสถานะของ Charge ก่อน
    const chargeRes = await fetch(`https://api.omise.co/charges/${encodeURIComponent(chargeId)}`, {
      method: 'GET',
      headers: { 'Authorization': authHeader }
    });
    const chargeData = await chargeRes.json();

    if (!chargeRes.ok) {
      return res.status(chargeRes.status).json({
        ok: false,
        code: chargeData.code || 'charge_fetch_failed',
        error: chargeData.message || 'ไม่สามารถตรวจสอบข้อมูลรายการชำระเงินจาก Omise ได้'
      });
    }

    if (chargeData.status === 'pending') {
      return res.status(400).json({
        ok: false,
        code: 'charge_unpaid',
        error: 'รายการนี้ยังไม่ได้ชำระเงินสำเร็จใน Omise สามารถเลือกยกเลิกบิลโดยไม่ต้องคืนเงินได้ทันที'
      });
    }

    if (chargeData.refunded_amount >= chargeData.amount) {
      return res.status(200).json({
        ok: true,
        alreadyRefunded: true,
        refundId: `already_refunded_${chargeId}`,
        message: 'รายการนี้ถูกคืนเงินในระบบ Omise เรียบร้อยแล้ว'
      });
    }

    if (chargeData.refundable === false) {
      const sourceType = chargeData.source?.type || 'promptpay_or_banking';
      return res.status(400).json({
        ok: false,
        code: 'manual_refund_required',
        sourceType,
        error: `ช่องทางชำระเงิน (${sourceType}) ธนาคารไม่รองรับการดึงเงินคืนอัตโนมัติผ่าน Omise กรุณาเลือก "โอนเงินคืนบัญชีลูกค้า" หรือ "คืนเป็นวงเงินเครดิต" แทนค่ะ`
      });
    }

    const remainingSatang = Math.max(0, (Number(chargeData.amount) || 0) - (Number(chargeData.refunded_amount) || 0));
    const requestedSatang = amount !== undefined && amount !== null && Number(amount) > 0
      ? Math.min(remainingSatang, Math.round(Number(amount) * 100))
      : remainingSatang;

    const params = new URLSearchParams();
    params.append('amount', String(requestedSatang));

    const refundRes = await fetch(`https://api.omise.co/charges/${encodeURIComponent(chargeId)}/refunds`, {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });
    const refundData = await refundRes.json();

    if (!refundRes.ok) {
      return res.status(refundRes.status).json({
        ok: false,
        code: refundData.code || 'refund_failed',
        error: refundData.message || 'ไม่สามารถทำรายการคืนเงินผ่าน Omise ได้ กรุณาเลือกโอนเงินคืนบัญชีลูกค้าแทน'
      });
    }

    return res.status(200).json({
      ok: true,
      refundId: refundData.id,
      amount: (Number(refundData.amount) || requestedSatang) / 100,
      refund: refundData
    });
  } catch (e) {
    console.error('omiseRefund error:', e);
    return res.status(500).json({ ok: false, error: e.toString() });
  }
});

// 📦 17TRACK Webhook (Push API)
exports.track17Webhook = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');
  
  try {
    const payload = req.body;
    // 17TRACK webhook usually wraps the event in an object.
    // The structure might be { event: "...", data: { number: "...", track_info: {...} } }
    
    // Some 17TRACK payloads are sent as an array of events
    const events = Array.isArray(payload) ? payload : [payload];
    
    const db = getFirestore('iris-care');
    const batch = db.batch();
    let updatedCount = 0;
    
    const normTrackPhase = (s) => {
        const x = String(s || 'Pending');
        const camel = x.charAt(0).toLowerCase() + x.slice(1);
        return camel.replace(/_([a-zA-Z])/g, (m, c) => c.toUpperCase());
    };
    
    for (const ev of events) {
      const data = ev.data || ev; // Handle different potential payload structures
      const num = data.number || data.tracking_number;
      
      if (!num || !data.track_info) continue;
      
      const ti = data.track_info;
      const allEvents = (ti.tracking?.providers || []).flatMap(p => p?.events || []);
      const lastEv = ti.latest_event || allEvents[allEvents.length - 1] || null;
      
      const info = {
        number: String(num),
        carrier: data.carrier ? String(data.carrier) : '',
        phase: normTrackPhase(ti.latest_status?.status),
        lastEvent: lastEv ? { time: lastEv.time_iso || '', desc: lastEv.description || '', location: lastEv.location || '' } : null,
        events: allEvents.slice(-8).reverse().map(e => ({ time: e.time_iso || '', desc: e.description || '', location: e.location || '' })),
        fetchedAt: new Date().toISOString(),
        isWebhook: true
      };
      
      // Find the order in Firestore with this tracking number
      const ordersRef = db.collection('orders');
      const q = ordersRef.where('trackingNo', '==', String(num));
      const snapshot = await q.get();
      
      if (!snapshot.empty) {
        snapshot.docs.forEach(doc => {
          batch.update(doc.ref, { 
            trackingInfo: info,
            updatedAt: new Date().toISOString()
          });
          updatedCount++;
        });
      }
    }
    
    if (updatedCount > 0) {
      await batch.commit();
      console.log(`Updated ${updatedCount} orders from 17TRACK webhook.`);
    }
    
    // Always return 200 so 17TRACK knows we received it
    res.status(200).send({ success: true, updated: updatedCount });
  } catch (e) {
    console.error('track17Webhook error:', e);
    // Return 500 on internal errors so 17TRACK might retry
    res.status(500).send(e.toString());
  }
});

// 🌸 AI Skin & Mole Analysis Endpoint (Iris AI) — Server-side Vertex AI / Gemini (No App Check required)
exports.aiSkinAnalysis = functions.region('asia-southeast1').runWith({
  timeoutSeconds: 120,
  memory: '512MB'
}).https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.status(204).send('');
    return;
  }
  
  if (req.method === 'GET') {
    return res.status(200).json({ status: 'ok', service: 'Iris AI Skin Analysis', time: new Date().toISOString() });
  }

  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const { imageBase64, mimeType = 'image/jpeg', scanMode = 'skin', shopCatalog = [], customPrompt } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ status: false, error: 'กรุณาแนบรูปภาพสำหรับวิเคราะห์ (Missing imageBase64)' });
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const cleanMime = (imageBase64.includes('data:') && imageBase64.includes(';'))
      ? imageBase64.split(';')[0].replace('data:', '')
      : (mimeType || 'image/jpeg');

    const shopCatalogJson = Array.isArray(shopCatalog) ? JSON.stringify(shopCatalog) : (typeof shopCatalog === 'string' ? shopCatalog : '[]');

    let prompt = customPrompt;
    if (!prompt) {
      if (scanMode === 'skin') {
        prompt = `คุณคือผู้เชี่ยวชาญด้านผิวพรรณประจำ Iris Clinic (ไอริส คลินิก) ที่มีความรอบรู้ สุภาพ อบอุ่น เป็นกันเอง ใส่ใจลูกค้า
จงวิเคราะห์ภาพใบหน้านี้อย่างละเอียดในด้านหลักต่อไปนี้ (คะแนน 1-10 โดย 10 คือสมบูรณ์แบบ):
หากพบว่าภาพเบลอ มืดไป สว่างไป หรือมีการใช้ฟิลเตอร์/แต่งหน้า ให้แจ้งเตือนในฟิลด์ warning และลดคะแนนลง
1. สิวและรอยแดง (acne)
2. ริ้วรอยและความกระชับ (wrinkles)
3. ความสว่างกระจ่างใส (brightness)
4. รูขุมขนและความเรียบเนียน (pores)
5. ฝ้า กระ จุดด่างดำ (darkSpots)
6. ความชุ่มชื้นและสมดุลความมัน (moisture)
7. ความหมองคล้ำรอบดวงตา (darkCircles)
8. หลุมสิวและความขรุขระ (acneScars)
9. คะแนนสุขภาพผิวโดยรวม (overall)
10. ระดับความพร้อมผลัดเซลล์ผิว (cellTurnover) — อิงจากการสะสมของเซลล์ผิวเก่า ความหมองคล้ำ ผิวหน้าตึง/หนา และความขรุขระ หากคะแนนสูงแปลว่ามีเซลล์เก่าสะสมมาก ผิวพร้อมถูกผลัด/ลอกออก

*สำคัญมาก: จำแนก "สถานะการผลัดเซลล์" ของผิวในภาพนี้ตอนนี้ (status ใน cellTurnoverInfo) โดยดูจากลักษณะที่เห็นจริง:
- "ready" = ผิวสะสมเซลล์เก่า หนา/หมองคล้ำ/ขุนขระ/รูขุมขนอุดตัน แต่ไม่มีขุยลอก → แนะนำให้เริ่มผลัดเซลล์
- "peeling_now" = ผิวกำลังผลัดเซลล์อยู่ขณะนี้ เห็นขุยแห้ง ผิวลอกเป็นแผ่นๆ กำลังหลุดลอกชัดเจน → ต้องงดผลัดซ้ำ เน้นบำรุงความชุ่มชื้น
- "recovering" = เพิ่งผลัดเซลล์/ทำทรีตเมนต์เสร็จใหม่ๆ ผิวใหม่บาง อ่อนไหว อาจมีรอยแดงอ่อนๆ ผิวดูเรียบเนียนผิดปกติ → ต้องรอฟื้น 1-2 สัปดาห์ก่อนผลัดครั้งถัดไป
- "normal" = ผิวปกติ ผลัดเซลล์ตามรอบธรรมชาติ ยังไม่จำเป็นต้องเร่ง
พร้อมระบุหลักฐานที่สังเกตเห็นจากภาพสั้นๆ ใน statusEvidence เช่น "เห็นขุยแห้งบริเวณแก้ม" หรือ "ผิวหนาหมองมีสิ่งอุดตันตรงทีโซน"
หาก status เป็น peeling_now หรือ recovering ต้องระวังเป็นพิเศษ: ใน herbalRecommendation ให้แนะนำ "ผงพอกสมุนไพรไอริส" (พอกบำรุงปลอบผิว ไม่ใช่ผงเร่ง) ร่วมกับการบำรุงความชุ่มชื้นเท่านั้น และห้ามแนะนำครีมกลุ่มผลัดเซลล์ (AHA/BHA/Retinol) ผงเร่ง/โคลนเร่ง หรือการผลัดเซลล์ซ้ำเด็ดขาด
ขั้นตอนที่ควรแนะนำเป็นลำดับ: (1) ใช้คลีนซิ่งน้ำนมนวดขัดเบาๆ ก่อนล้างหน้าเพื่อขจัดเซลล์ที่หลุดอยู่ให้ลอยออกอย่างอ่อนโยน (2) ล้างหน้าแล้วพอกบำรุงด้วยผงพอกสมุนไพรไอริส (3) ปิดท้ายด้วยการทาครีมกันแดดทุกครั้ง เพราะผิวใหม่ไวแสงแดดมาก และขั้นท้ายสุด (4) สามารถเอาผงพอกสมุนไพรไอริสผสมน้ำแล้วแต้มเป็นจุดๆ ที่รอย สิว หรือจุดที่มีปัญหา เพื่อบำรุงเข้มข้นเฉพาะจุดได้

*ข้อสำคัญ: จงวิเคราะห์แยกระหว่าง "ผิวแห้ง (Dry Skin - ขาดน้ำมัน)" และ "ผิวขาดน้ำ (Dehydrated Skin - ขาดน้ำ)" อย่างชัดเจน โดยพิจารณาจากรูขุมขน ความมันวาว ความแห้งกร้าน ขุย และริ้วรอย ให้ระบุใน hydrationAnalysis*

พร้อมประเมินอายุผิวหน้าจากสภาพผิวที่มองเห็น (estimatedSkinAge ตัวเลขจำนวนเต็ม เช่น 25, 32)
และระบุข้อความสถานะอายุผิวแบบชมเชยหรือนุ่มนวล (skinAgeStatus)

คุณมีรายการคอร์สและสินค้าดังนี้:
${shopCatalogJson}
จงเลือกแนะนำคอร์สหรือสินค้าที่เหมาะสมที่สุดกับสภาพผิวของลูกค้าจากรายการด้านบน (แนะนำ 1-3 รายการ) โดยคืนค่าเป็น id ของสินค้าหรือคอร์สนั้นๆ พร้อมระบุเหตุผลสั้นๆ

ส่งผลลัพธ์กลับมาเป็น JSON เท่านั้น โครงสร้างดังนี้:
{
    "mode": "skin",
    "greeting": "สวัสดีค่ะคุณลูกค้าสุดน่ารัก อบอุ่นสั้นๆ จาก Iris Clinic",
    "estimatedSkinAge": 28,
    "skinAgeStatus": "ผิวดูกระชับสดใส แลดูอ่อนเยาว์กว่าอายุจริงค่ะ ✨",
    "scores": {
        "acne": 8, "wrinkles": 7, "brightness": 6, "pores": 7, "darkSpots": 6, "moisture": 8, "darkCircles": 5, "acneScars": 7, "cellTurnover": 6, "overall": 7
    },
    "hydrationAnalysis": {
        "isDry": true,
        "isDehydrated": true,
        "description": "ผิวขาดทั้งน้ำและน้ำมัน มีลักษณะแห้งกร้านและเห็นริ้วรอยขาดน้ำชัดเจน",
        "recommendation": "ควรดื่มน้ำให้เพียงพอและทำทรีตเมนต์เติมน้ำให้ผิวชั้นลึก"
    },
    "cellTurnoverInfo": {
        "status": "ready",
        "statusEvidence": "หลักฐานที่เห็นจากภาพ เช่น เห็นขุยแห้งหลุดเป็นแผ่นบริเวณแก้ม หรือ ผิวหนาหมองมีสิ่งอุดตันตรงทีโซน",
        "level": "พร้อมผลัดเซลล์ ระดับปานกลาง",
        "description": "สภาพผิวมีเซลล์เก่าสะสมอยู่บ้าง ผิวหมองเล็กน้อย สามารถเริ่มผลัดเซลล์ได้แล้ว",
        "herbalRecommendation": "แนะนำให้ผลัดเซลล์ผิวด้วยสมุนไพรธรรมชาติของทางร้าน เพื่อขจัดเซลล์เก่าอย่างอ่อนโยน ผิวเรียบเนียน กระจ่างใสขึ้น"
    },
    "summary": "ข้อความสรุปสภาพผิวที่พบด้วยภาษาเป็นกันเอง ห่วงใย และอ่านง่าย",
    "recommendation": "คำแนะนำการดูแลผิวประจำวันสั้นๆ นุ่มนวล",
    "recommendedCourses": [
        { "id": "รหัส id ของคอร์ส/สินค้าที่เลือกจากรายการ", "reason": "เหตุผลสั้นๆ" }
    ],
    "confidenceScore": 85,
    "warning": "ถ้าภาพเบลอ มืด แต่งหน้า หรือใช้ฟิลเตอร์ ให้ใส่คำเตือนสั้นๆ ที่นี่ ถ้าภาพชัดเจนดีให้ใส่ค่าว่าง (\"\")"
}`;
      } else {
        prompt = `คุณคือแพทย์และผู้เชี่ยวชาญการจี้ไฝ ติ่งเนื้อ กระเนื้อ สิวหิน ประจำ Iris Clinic (ไอริส คลินิก)
หากพบว่าภาพเบลอ มืดไป หรือมองเห็นไม่ชัดเจน ให้แจ้งเตือนในฟิลด์ warning
จงสแกนภาพใบหน้าหรือลำคอนี้อย่างละเอียด นับจำนวนจุดที่พบ และระบุพิกัดตำแหน่ง 2D Bounding Box ของแต่ละจุดที่พบอย่างแม่นยำที่สุด
ใช้สเกล 0 ถึง 1000 ในรูปแบบ [ymin, xmin, ymax, xmax]

พร้อมประเมินอายุผิวหน้าเบื้องต้น (estimatedSkinAge) และระบุข้อความสถานะอายุผิว (skinAgeStatus)

จำแนกประเภทดังนี้:
- type: "mole" (ไฝ/ขี้แมลงวัน)
- type: "freckle" (กระเนื้อ/กระแดด)
- type: "skinTag" (ติ่งเนื้อ/สิวหิน)

คำนวณราคาประเมินค่าบริการจี้เบื้องต้น (หน่วยบาท):
- จุดละ 100 - 150 บาท (หาก 1-3 จุด)
- 4-10 จุด เหมาแพ็กเกจ 500 - 900 บาท
- มากกว่า 10 จุด เหมาทั่วหน้า/ลำคอ 1,200 - 1,800 บาท

ส่งผลลัพธ์กลับมาเป็น JSON เท่านั้น โครงสร้างดังนี้:
{
    "mode": "mole",
    "greeting": "สวัสดีค่ะคุณลูกค้า สรุปผลการตรวจนับจุดไฝและติ่งเนื้อสำหรับเตรียมจี้ออกนะคะ",
    "estimatedSkinAge": 30,
    "skinAgeStatus": "สภาพผิวโดยรวมแข็งแรงดี พร้อมบริการจี้ลบจุดอย่างปลอดภัยค่ะ",
    "counts": {
        "moles": 2, "freckles": 4, "skinTags": 1, "total": 7
    },
    "markers": [
        { "box2d": [420, 380, 450, 410], "type": "mole", "label": "ไฝ / ขี้แมลงวัน" },
        { "box2d": [500, 600, 530, 630], "type": "freckle", "label": "กระเนื้อ" },
        { "box2d": [780, 480, 810, 510], "type": "skinTag", "label": "ติ่งเนื้อ" }
    ],
    "locations": ["โหนกแก้มซ้าย", "ข้างมุมปาก", "ลำคอ"],
    "estimatedPriceMin": 500,
    "estimatedPriceMax": 900,
    "summary": "พบไฝเล็กน้อย และมีกระเนื้อบริเวณโหนกแก้มร่วมกับติ่งเนื้อที่ลำคอ สามารถจี้ออกได้เรียบเนียนในการทำครั้งเดียว",
    "cauterizeAdvice": "หลังจี้ห้ามโดนน้ำ 3-5 วัน และแต้มผงสมุนไพรลดอักเสบตามที่คลินิกจัดให้ มีประกันดูแลซ้ำ 1 เดือนค่ะ",
    "confidenceScore": 90,
    "warning": "ถ้าภาพเบลอ มืด หรือใช้ฟิลเตอร์ จนมองไม่เห็นไฝ ให้ใส่คำเตือนสั้นๆ ที่นี่ ถ้าภาพชัดเจนดีให้ใส่ค่าว่าง (\"\")"
}`;
      }
    }

    // Initialize AI (Google GenAI)
    const db = getFirestore('iris-care');
    const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
    const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
    const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;

    if (!apiKey) {
      throw new Error('Gemini API Key is not configured. Please check Firestore app_settings/ai.');
    }

    const { GoogleGenAI } = require('@google/genai');
    const ai = new GoogleGenAI({ apiKey });

    const contents = [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: cleanMime,
              data: cleanBase64
            }
          }
        ]
      }
    ];

    let rawResult = null;
    try {
      rawResult = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents,
        config: {
          responseMimeType: 'application/json'
        }
      });
    } catch (primaryErr) {
      console.warn('gemini-3.8-flash attempt failed, trying gemini-3.5-flash:', primaryErr.message);
      try {
        rawResult = await ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents,
          config: {
            responseMimeType: 'application/json'
          }
        });
      } catch (secErr) {
        console.warn('gemini-3.5-flash attempt failed, trying gemini-1.5-flash:', secErr.message);
        rawResult = await ai.models.generateContent({
          model: 'gemini-1.5-flash',
          contents,
          config: {
            responseMimeType: 'application/json'
          }
        });
      }
    }

    const responseText = rawResult.text || '';
    let jsonString = responseText.trim();
    if (jsonString.includes('```json')) {
      jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
    } else if (jsonString.includes('```')) {
      jsonString = jsonString.replace(/```/g, '').trim();
    }

    const parsedData = JSON.parse(jsonString);

    // Convert Bounding Box [ymin, xmin, ymax, xmax] (0-1000) to Center Coordinates (x%, y%)
    if (parsedData.markers && Array.isArray(parsedData.markers)) {
      parsedData.markers = parsedData.markers.map(m => {
        if (m.box2d && Array.isArray(m.box2d) && m.box2d.length === 4) {
          const [ymin, xmin, ymax, xmax] = m.box2d;
          const centerX = ((xmin + xmax) / 2) / 10;
          const centerY = ((ymin + ymax) / 2) / 10;
          return { ...m, x: Math.max(5, Math.min(95, centerX)), y: Math.max(5, Math.min(95, centerY)) };
        } else if (typeof m.x === 'number' && typeof m.y === 'number') {
          return m;
        }
        return null;
      }).filter(Boolean);
    }

    res.status(200).json(parsedData);
  } catch (err) {
    console.error('aiSkinAnalysis error:', err);
    res.status(500).json({ status: false, error: err.message || 'AI processing failed' });
  }
});

// ============================================================================
// ✨ AI Review Card Helper — วิเคราะห์ Before/After, หาพิกัดตา PDPA, คิดพาดหัว/จุดเด่น/แคปชั่น 3 โทน
// URL: https://asia-southeast1-iris-clinic-app.cloudfunctions.net/aiReviewCardHelper
// ============================================================================
exports.aiReviewCardHelper = functions.region('asia-southeast1').runWith({
  timeoutSeconds: 120,
  memory: '1GB'
}).https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).send('');
  }

  // 🖼️ CORS-safe Image Proxy สำหรับให้ Review Card Studio ส่งออกภาพ PNG จากรูปใน Firebase Storage ได้โดยไม่ติด Tainted Canvas
  if (req.method === 'GET' && req.query.proxyImage) {
    try {
      const targetUrl = String(req.query.proxyImage || '').trim();
      if (!/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com|crm\.irisnatures\.com|lh3\.googleusercontent\.com|iris-clinic-app\.)/i.test(targetUrl)) {
        return res.status(400).send('Unsupported image host');
      }
      const imgRes = await fetch(targetUrl);
      if (!imgRes.ok) return res.status(imgRes.status).send('Image fetch failed');
      const ct = imgRes.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.set('Content-Type', ct);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(buf);
    } catch (proxyErr) {
      console.error('proxyImage error:', proxyErr);
      return res.status(502).send('Proxy image failed');
    }
  }

  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  try {
    const {
      beforeImage,
      afterImage,
      images = [],
      hintText = '',
      courseName = '',
      sessionLabel = '',
      categoryLabel = '',
      branchLabel = 'สาขาเฉวง • ละไม',
      notes = '',
      mode = 'full',
      previousStyleName = '',
      posterType = 'thankyou',
      priceText = '',
      promoText = '',
      bgPrompt = ''
    } = req.body || {};

    const isRedesignOnly = mode === 'redesign_frame';
    const isOrganizeTimeline = mode === 'organize_timeline';
    const isMarketingPoster = mode === 'marketing_poster';
    const isGeneratePosterBg = mode === 'generate_poster_bg';
    if (!isRedesignOnly && !isOrganizeTimeline && !isMarketingPoster && !isGeneratePosterBg && (!beforeImage || !afterImage)) {
      return res.status(400).json({ ok: false, error: 'กรุณาระบุทั้งรูป Before และ After' });
    }
    if (isOrganizeTimeline && (!Array.isArray(images) || images.length < 2)) {
      return res.status(400).json({ ok: false, error: 'กรุณาอัปโหลดรูปอย่างน้อย 2 รูปเพื่อให้ AI จัดเรียงไทม์ไลน์' });
    }

    const resolveImagePart = async (src) => {
      const s = String(src || '').trim();
      if (s.startsWith('data:')) {
        const mimeMatch = s.match(/^data:([^;]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const data = s.includes(',') ? s.split(',')[1] : s;
        return { inlineData: { mimeType, data } };
      }
      if (s.startsWith('http://') || s.startsWith('https://')) {
        const resp = await fetch(s);
        if (!resp.ok) throw new Error(`ไม่สามารถโหลดรูปภาพได้ (HTTP ${resp.status})`);
        const ct = resp.headers.get('content-type') || 'image/jpeg';
        const mimeType = ct.split(';')[0].trim() || 'image/jpeg';
        const buf = Buffer.from(await resp.arrayBuffer());
        return { inlineData: { mimeType, data: buf.toString('base64') } };
      }
      throw new Error('รูปแบบรูปภาพไม่รองรับ');
    };

    let beforePart = null;
    let afterPart = null;
    let batchItems = [];
    if (isMarketingPoster) {
      return res.status(200).json({
        ok: true,
        headline: String(parsed.headline || (posterType === 'promo' ? 'โปรโมชั่นพิเศษ' : 'ขอบคุณลูกค้า')).trim(),
        subHeadline: String(parsed.subHeadline || (posterType === 'promo' ? 'สิทธิพิเศษสำหรับคุณ' : 'ที่เข้ามาใช้บริการ')).trim(),
        programBadge: String(parsed.programBadge || courseName || 'โปรแกรมดูแลผิวหน้า').trim(),
        checklistTitle: String(parsed.checklistTitle || courseName || 'จุดเด่นของโปรแกรม').trim(),
        bullets: Array.isArray(parsed.bullets)
          ? parsed.bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 4)
          : [],
        caption: String(parsed.caption || '').trim(),
      });
    }

    if (isOrganizeTimeline) {
      const sliced = images.slice(0, 16);
      batchItems = await Promise.all(
        sliced.map(async (imgObj, idx) => {
          const url = typeof imgObj === 'string' ? imgObj : imgObj?.url;
          const part = await resolveImagePart(url);
          return {
            index: idx,
            url,
            fileName: typeof imgObj === 'object' ? String(imgObj?.fileName || '') : '',
            dateHint: typeof imgObj === 'object' ? String(imgObj?.dateHint || '') : '',
            part,
          };
        })
      );
    } else if (!isRedesignOnly && !isMarketingPoster && !isGeneratePosterBg) {
      [beforePart, afterPart] = await Promise.all([
        resolveImagePart(beforeImage),
        resolveImagePart(afterImage)
      ]);
    }

    const db = getFirestore('iris-care');
    const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
    const aiData = aiSnap && aiSnap.exists ? (aiSnap.data() || {}) : {};
    const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Gemini API Key ในระบบหลังบ้าน' });
    }

    // 🎨 โหมดวาดภาพพื้นหลังโปสเตอร์ด้วย Gemini Image Generation (ไม่ใส่ตัวอักษร เพื่อให้ระบบซ้อนฟอนต์ไทยคมชัด)
    if (isGeneratePosterBg) {
      const stylePrompt =
        String(bgPrompt || '').trim() ||
        'Luxury Thai botanical facial clinic promotional poster background, soft warm cream and ivory silk lighting, delicate golden rose gold curved accents, fresh white plumeria flowers and soft emerald green herbal leaves framing the corners, plenty of clean bright open space in the center for typography, photorealistic editorial beauty photography, NO TEXT, NO LETTERS, NO WATERMARK';

      const imageModels = [
        'gemini-2.5-flash-image',
        'gemini-2.0-flash-exp-image-generation',
        'gemini-2.0-flash-preview-image-generation',
      ];
      let generatedDataUrl = '';
      let imgErr = null;
      for (const mName of imageModels) {
        try {
          const genRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: stylePrompt }] }],
                generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
              })
            }
          );
          const genJson = await genRes.json().catch(() => ({}));
          if (!genRes.ok) {
            throw new Error(`[${mName}] ${genJson?.error?.message || `HTTP ${genRes.status}`}`);
          }
          const respParts = genJson?.candidates?.[0]?.content?.parts || [];
          const imgPart = respParts.find((p) => p?.inlineData?.data);
          if (imgPart?.inlineData?.data) {
            const mime = imgPart.inlineData.mimeType || 'image/png';
            generatedDataUrl = `data:${mime};base64,${imgPart.inlineData.data}`;
            break;
          }
        } catch (err) {
          imgErr = err;
          console.warn(`generate_poster_bg model ${mName} failed:`, err.message);
        }
      }

      if (!generatedDataUrl) {
        return res.status(200).json({
          ok: false,
          error: imgErr?.message || 'API Key ปัจจุบันยังไม่รองรับโหมดวาดภาพ (สามารถใช้พื้นหลังสตูดิโอในตัวหรืออัปโหลดรูปเองได้ทันที)'
        });
      }
      return res.status(200).json({ ok: true, imageDataUrl: generatedDataUrl });
    }

    const frameSpecGuide = `ออกแบบกรอบการ์ดรีวิวเฉพาะเคส (frameDesign) ให้สวยงามระดับกราฟิกดีไซเนอร์คลินิกความงามพรีเมียม:
  - styleName: ตั้งชื่อสไตล์กรอบภาษาไทยสั้นๆ น่าสนใจ (เช่น "โรสโกลด์มุกหรู", "คลีนิกมิ้นต์เกาหลี", "มินิมอลนิตยสารผิวใส", "เอเมอรัลด์ทองพรีเมียม")${previousStyleName ? ` (ห้ามซ้ำกับสไตล์เดิม "${previousStyleName}" ให้เปลี่ยนโทนสีและลวดลายใหม่ชัดเจน)` : ''}
  - decorStyle: เลือก 1 อย่างจาก "luxury_gold" (เส้นขอบทองคู่+ดาวประกาย), "botanical_clinic" (วงกลมแสงละมุน+เส้นโค้งคลินิกเกาหลี), "editorial_magazine" (กรอบเส้นบางสไตล์นิตยสาร+ริบบิ้นหัวเรื่อง), "glow_glass" (แสงออร่า+กรอบแก้วทันสมัย)
  - layoutVariant: เลือก 1 อย่างจาก "split_vs" (คู่ซ้าย-ขวา+วงกลม VS), "polaroid_tilt" (กรอบขาวโพลารอยด์คลินิกพรีเมียม), "ribbon_hero" (กรอบเต็มพร้อมแถบริบบิ้นพาดหัว)
  - cornerBadgeText: ข้อความตราประทับมุมภาพสั้นๆ ไม่เกิน 18 ตัวอักษร (เช่น "เคสจริง Iris Clinic", "ดูแลโดยผู้เชี่ยวชาญ", "รีวิวจากลูกค้าจริง")
  - palette: ชุดสี Hex (#RRGGBB) ที่ตัดกันอ่านชัด 100% (ถ้าพื้นหลังเข้ม textMain ต้องเป็นสีขาว/สว่าง, ถ้าพื้นหลังสว่าง textMain ต้องเป็นสีเข้ม!):
    { "bgTop": "#...", "bgBottom": "#...", "accent": "#...", "textMain": "#...", "textSub": "#...", "badgeBeforeBg": "#...", "badgeBeforeText": "#...", "badgeAfterBg": "#...", "badgeAfterText": "#...", "chipBg": "#...", "chipBorder": "#...", "chipText": "#..." }`;

    const organizeTimelinePrompt = isOrganizeTimeline
      ? `คุณคือผู้เชี่ยวชาญด้านการวิเคราะห์ผิวพรรณและการจัดทำเคสรีวิวของ Iris Clinic (ไอริส คลินิก)
แอดมินได้โยนรูปภาพเคสลูกค้าจากอัลบั้มแชทเข้ามาพร้อมกันทั้งหมด ${batchItems.length} รูป (ภาพลำดับที่ 0 ถึง ${batchItems.length - 1}) โดยอาจไม่ได้เรียงลำดับมาก่อน และอาจมีหลายมุมในวัน/ช่วงเวลาเดียวกัน หรือมีภาพผลิตภัณฑ์/แชทรีวิวปนอยู่ด้วย

ข้อมูลเบื้องต้นจากแอดมิน (ถ้ามี):
- คำใบ้ / รายละเอียดเคส: ${hintText || notes || '-'}
- คอร์ส/ผลิตภัณฑ์ที่ระบุ: ${courseName || '-'}

หน้าที่ของคุณคือดูภาพทั้งหมดอย่างละเอียด วิเคราะห์ความเปลี่ยนแปลงของสภาพผิว (เช่น รอยสิวอักเสบ/ฝ้า/จุดด่างดำ/ความเรียบเนียน) และตัวอักษร/วันที่บนภาพ (ถ้ามี) แล้วจัดเรียงเป็นเคสรีวิวไทม์ไลน์ที่น่าเชื่อถือ:
1. จัดกลุ่มและเรียงลำดับภาพจาก "ช่วงเริ่มต้น (Before / อาการชัดที่สุด)" -> "ช่วงระหว่างดูแล / ติดตามผล" -> "ช่วงผลลัพธ์ล่าสุดที่ดีที่สุด (After)"
2. ภาพที่ถ่ายช่วงเวลาเดียวกัน (เช่น มุมซ้าย มุมขวา หน้าตรง หรือภาพครีมคู่กับผิวช่วงนั้น) ให้รวมอยู่ในช่วงเวลาเดียวกัน (timeline step เดียวกัน)
3. ต้องใส่ index ของภาพครบทุกภาพ (0 ถึง ${batchItems.length - 1}) ไม่ให้ตกหล่น
4. เลือก beforeIndex (index ของภาพ 1 รูปที่เหมาะเป็นภาพปก BEFORE ที่สุด) และ afterIndex (index ของภาพ 1 รูปที่เหมาะเป็นภาพปก AFTER ที่สุด)
5. ระบุ category ที่ตรงที่สุด 1 ค่า จาก: "acne" (สิว/รอยสิว), "melasma" (ฝ้า/กระ/จุดด่างดำ), "brightening" (หน้าใส/บำรุงผิว), "mole" (จี้ไฝ/ติ่งเนื้อ), "ipl" (IPL/เลเซอร์), "cream" (รีวิวครีม/ผลิตภัณฑ์), "other"
6. คิดพาดหัวรีวิว (headline ภาษาไทยสั้นๆ น่าเชื่อถือ ไม่เกิน 36 ตัวอักษร ห้ามใช้คำโอ้อวดผิดกฎหมาย เช่น หายขาด 100%, ขาวทันใจ, การันตีผล), ชื่อคอร์ส/ผลิตภัณฑ์ (courseName), ระยะเวลาสรุป (sessionLabel เช่น "ไทม์ไลน์ 3 ช่วงเวลา") และสรุปภาพรวมเคส (notes 2-3 ประโยค)
7. สำหรับแต่ละช่วงเวลาใน timeline ให้ระบุ:
   - stageLabel: ชื่อช่วงเวลาชัดเจน เช่น "ก่อนเริ่มดูแล", "ระหว่างติดตามผล", "ผลลัพธ์หลังดูแลต่อเนื่อง"
   - date: วันที่หากเห็นบนภาพหรือเดาได้จากข้อมูล (ถ้าไม่แน่ใจให้ส่งค่าว่าง "")
   - note: อธิบายสภาพผิวหรือความเปลี่ยนแปลงที่สังเกตเห็นในภาพช่วงนี้ 1-2 ประโยค
   - photoIndices: array ของเลข index ภาพ (0-based) ในช่วงเวลานี้
8. ตรวจสอบมุมเอียง/การหมุนของภาพทุกภาพ (rotations): ส่งเป็น array ของตัวเลขความยาวเท่ากับจำนวนภาพ (${batchItems.length} ค่า) โดยแต่ละค่าคือองศาที่ต้องหมุนตามเข็มนาฬิกา (0, 90, 180, หรือ 270) เพื่อให้ใบหน้า/ตัวอักษรในภาพตั้งตรงปกติ (ถ้าตั้งตรงดีแล้วให้ส่ง 0, ถ้าเอียงตะแคงซ้ายให้หมุน 90, ถ้ากลับหัวให้หมุน 180, ถ้าเอียงตะแคงขวาให้หมุน 270)

ส่งกลับเป็น JSON โครงสร้างนี้เท่านั้น:
{
  "category": "acne",
  "headline": "...",
  "courseName": "...",
  "sessionLabel": "...",
  "notes": "...",
  "beforeIndex": 0,
  "afterIndex": 1,
  "rotations": [0, 90],
  "timeline": [
    {
      "stageLabel": "ก่อนเริ่มดูแล",
      "date": "",
      "note": "...",
      "photoIndices": [0, 2]
    }
  ]
}`
      : '';

    const marketingPosterPrompt = isMarketingPoster
      ? `คุณคือครีเอทีฟและนักการตลาดคลินิกความงามมืออาชีพประจำ Iris Clinic (ไอริส คลินิก ดูแลผิวหน้าและสมุนไพร)
โจทย์งานออกแบบ: ${posterType === 'promo' ? 'โปสเตอร์โปรโมชั่น / แนะนำคอร์สหรือผลิตภัณฑ์' : 'ภาพขอบคุณลูกค้าที่เข้ามาใช้บริการ'}
- ชื่อโปรแกรม/คอร์ส/ครีม: ${courseName || 'โปรแกรมกดสิว & ดูแลผิวหน้า'}
- ราคา/โปรโมชั่น (ถ้ามี): ${priceText || promoText || '-'}
- สาขา: ${branchLabel || 'ไอริส คลินิก'}
- รายละเอียดเพิ่มเติม: ${notes || '-'}

จงคิดข้อความภาษาไทยสำหรับวางบนโปสเตอร์ให้สวยงาม กระชับ อ่านง่าย และปลอดภัยตามกฎหมายโฆษณาสถานพยาบาล (ห้ามโอ้อวด หายขาด 100% / ขาวทันที / การันตีผล):
1. headline: หัวข้อใหญ่ด้านบน (เช่น "ขอบคุณลูกค้า" สำหรับภาพขอบคุณ หรือหัวข้อโปรสั้นๆ ไม่เกิน 20 ตัวอักษรสำหรับโปสเตอร์โปรโมชั่น)
2. subHeadline: ข้อความรองบนป้ายทอง (เช่น "ที่เข้ามาใช้บริการ" หรือ "โปรโมชั่นพิเศษเฉพาะเดือนนี้")
3. programBadge: ชื่อโปรแกรม/สินค้าแบบกระชับบนป้ายทอง (ไม่เกิน 26 ตัวอักษร)
4. checklistTitle: หัวข้อกล่องจุดเด่น (เช่น ชื่อโปรแกรม หรือ "สิ่งที่คุณจะได้รับ")
5. bullets: จุดเด่น 4 ข้อสั้นๆ กระชับ น่าสนใจ (ข้อละ 18-38 ตัวอักษร เหมาะวางในกล่องเช็กลิสต์ 2 บรรทัด)
6. caption: แคปชั่นพร้อมโพสต์ลง Facebook / LINE OA ความยาวพอดีๆ อ่านเป็นธรรมชาติ พร้อมอีโมจิและแฮชแท็ก #IrisClinic #ไอริสคลินิก

ส่งกลับเป็น JSON โครงสร้างนี้เท่านั้น:
{
  "headline": "...",
  "subHeadline": "...",
  "programBadge": "...",
  "checklistTitle": "...",
  "bullets": ["...", "...", "...", "..."],
  "caption": "..."
}`
      : '';

    const prompt = isMarketingPoster
      ? marketingPosterPrompt
      : isOrganizeTimeline
      ? organizeTimelinePrompt
      : isRedesignOnly
      ? `คุณคือกราฟิกดีไซเนอร์มืออาชีพประจำ Iris Clinic (คลินิกความงาม)
ข้อมูลเคสรีวิว:
- โปรแกรม/คอร์ส: ${courseName || 'ดูแลผิวหน้า'}
- หมวดปัญหาผิว: ${categoryLabel || 'ผิวหน้า'}
- จำนวนครั้ง: ${sessionLabel || 'หลังทำ'}

จง${frameSpecGuide}

ส่งกลับเป็น JSON โครงสร้างนี้เท่านั้น:
{
  "frameDesign": {
    "styleName": "...",
    "decorStyle": "luxury_gold",
    "layoutVariant": "polaroid_tilt",
    "cornerBadgeText": "เคสจริง Iris Clinic",
    "palette": {
      "bgTop": "#...", "bgBottom": "#...", "accent": "#...", "textMain": "#...", "textSub": "#...",
      "badgeBeforeBg": "#...", "badgeBeforeText": "#...", "badgeAfterBg": "#...", "badgeAfterText": "#...",
      "chipBg": "#...", "chipBorder": "#...", "chipText": "#..."
    }
  }
}`
      : `คุณคือผู้เชี่ยวชาญด้านคอนเทนต์ กราฟิกดีไซน์ และการวิเคราะห์ผิวพรรณประจำ Iris Clinic (ไอริส คลินิก เกาะสมุย)
ภาพที่ 1 คือภาพ BEFORE (ก่อนทำ) และภาพที่ 2 คือภาพ AFTER (หลังทำ)
ข้อมูลประกอบเคส:
- โปรแกรม/คอร์ส: ${courseName || 'ดูแลผิวหน้า'}
- จำนวนครั้ง/ระยะเวลา: ${sessionLabel || 'หลังทำ'}
- หมวดปัญหาผิว: ${categoryLabel || 'ผิวหน้า'}
- สาขา: ${branchLabel}
- บันทึกเพิ่มเติม: ${notes || '-'}

จงวิเคราะห์ภาพทั้ง 2 รูปอย่างละเอียดและส่งผลลัพธ์เป็น JSON เท่านั้น:
1. ตรวจหาพิกัดบริเวณดวงตา (ทั้ง 2 ข้างรวมกัน) เพื่อวางแถบคาดตา PDPA ในสเกล 0-1000 รูปแบบ [ymin, xmin, ymax, xmax] สำหรับภาพที่ 1 (beforeEyeBox) และภาพที่ 2 (afterEyeBox) — หากในภาพไม่เห็นดวงตา ให้ส่ง null
2. คิดพาดหัวสั้นๆ น่าดึงดูดสำหรับแปะบนการ์ดรีวิว (headline: ไม่เกิน 32 ตัวอักษร ภาษาไทยสวยงาม **ห้ามใช้คำโอ้อวดผิดกฎหมายโฆษณาสถานพยาบาล เช่น หายขาด 100%, ขาวทันใจ, การันตีผล**)
3. สรุปจุดเด่นความเปลี่ยนแปลงที่เห็นจริงจากภาพ 3 ข้อสั้นๆ สำหรับทำป้ายชิปบนการ์ด (highlights: array ของสตริง 3 ข้อ ข้อละไม่เกิน 20 ตัวอักษร)
4. ${frameSpecGuide}
5. เขียนแคปชั่นสำหรับโพสต์โซเชียล 3 โทน (สุภาพ ปลอดภัย ไม่ผิดกฎ สธ. พร้อมแฮชแท็ก #IrisClinic):
   - clinic: โทนคลินิกน่าเชื่อถือ มืออาชีพ
   - friendly: โทนรีวิวเป็นกันเอง อ่านง่าย น่ารัก
   - tiktok: โทนสั้นกระชับสำหรับ TikTok/Reels ดึงดูดให้ทักแชทปรึกษาฟรี
6. skinSummary: สรุปความเปลี่ยนแปลงที่สังเกตเห็น 1-2 ประโยคสั้นๆ

ส่งกลับเป็น JSON โครงสร้างนี้เท่านั้น:
{
  "headline": "...",
  "highlights": ["...", "...", "..."],
  "recommendedTheme": "teal",
  "frameDesign": {
    "styleName": "...",
    "decorStyle": "luxury_gold",
    "layoutVariant": "split_vs",
    "cornerBadgeText": "เคสจริง Iris Clinic",
    "palette": {
      "bgTop": "#...", "bgBottom": "#...", "accent": "#...", "textMain": "#...", "textSub": "#...",
      "badgeBeforeBg": "#...", "badgeBeforeText": "#...", "badgeAfterBg": "#...", "badgeAfterText": "#...",
      "chipBg": "#...", "chipBorder": "#...", "chipText": "#..."
    }
  },
  "beforeEyeBox": [360, 260, 440, 740],
  "afterEyeBox": [360, 260, 440, 740],
  "captions": {
    "clinic": "...",
    "friendly": "...",
    "tiktok": "..."
  },
  "skinSummary": "..."
}`;

    // Auto-discover available Gemini Flash models on v1beta using the configured API key
    let modelCandidates = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
    try {
      const listRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      if (listRes.ok) {
        const listJson = await listRes.json().catch(() => ({}));
        const available = (listJson.models || [])
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => String(m.name || '').replace(/^models\//, ''))
          .filter((name) => name && !/embedding|aqa|imagen|veo|tts|audio|robotics/i.test(name));
        if (available.length > 0) {
          const preferredFlash = available.filter((n) => n.includes('flash') && !n.includes('lite'));
          const otherFlash = available.filter((n) => n.includes('flash'));
          modelCandidates = [...new Set([...preferredFlash, ...otherFlash, ...available])].slice(0, 6);
        }
      }
    } catch (listErr) {
      console.warn('ListModels warning:', listErr.message);
    }

    const parts = isMarketingPoster
      ? [{ text: prompt }]
      : isOrganizeTimeline
      ? [
          { text: prompt },
          ...batchItems.flatMap((b) => [
            {
              text: `ภาพ index ${b.index}${b.fileName ? ` (ไฟล์: ${b.fileName})` : ''}${
                b.dateHint ? ` [วันที่ไฟล์: ${b.dateHint}]` : ''
              }:`
            },
            b.part
          ])
        ]
      : isRedesignOnly
      ? [{ text: prompt }]
      : [
          { text: prompt },
          { text: 'ภาพที่ 1 (BEFORE):' },
          beforePart,
          { text: 'ภาพที่ 2 (AFTER):' },
          afterPart
        ];

    const requestBody = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        ...(isRedesignOnly ? { temperature: 1.0 } : {})
      }
    };

    let responseText = '';
    let lastErr = null;
    for (const modelName of modelCandidates) {
      try {
        const genRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
          }
        );
        const genJson = await genRes.json().catch(() => ({}));
        if (!genRes.ok) {
          const msg = genJson?.error?.message || `HTTP ${genRes.status}`;
          throw new Error(`[${modelName}] ${msg}`);
        }
        const txt = genJson?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (txt.trim()) {
          responseText = txt;
          break;
        }
      } catch (err) {
        lastErr = err;
        console.warn(`aiReviewCardHelper model ${modelName} failed:`, err.message);
      }
    }

    if (!responseText) {
      throw lastErr || new Error('AI ไม่สามารถประมวลผลได้ในขณะนี้');
    }

    let jsonStr = String(responseText).trim();
    if (jsonStr.includes('```json')) {
      jsonStr = jsonStr.replace(/```json/g, '').replace(/```/g, '').trim();
    } else if (jsonStr.includes('```')) {
      jsonStr = jsonStr.replace(/```/g, '').trim();
    }

    const parsed = JSON.parse(jsonStr);

    const safeHex = (val, fallback) =>
      typeof val === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val.trim())
        ? val.trim()
        : fallback;

    const sanitizeFrameDesign = (fd) => {
      if (!fd || typeof fd !== 'object') return null;
      const p = fd.palette || {};
      const validDecor = ['luxury_gold', 'botanical_clinic', 'editorial_magazine', 'glow_glass'];
      const validLayout = ['split_vs', 'polaroid_tilt', 'ribbon_hero'];
      return {
        styleName: String(fd.styleName || 'AI Custom Frame').trim().slice(0, 40),
        decorStyle: validDecor.includes(fd.decorStyle) ? fd.decorStyle : 'luxury_gold',
        layoutVariant: validLayout.includes(fd.layoutVariant) ? fd.layoutVariant : 'split_vs',
        cornerBadgeText: String(fd.cornerBadgeText || 'เคสจริง Iris Clinic').trim().slice(0, 24),
        palette: {
          bgTop: safeHex(p.bgTop, '#042f2e'),
          bgBottom: safeHex(p.bgBottom, '#0f766e'),
          accent: safeHex(p.accent, '#fbbf24'),
          textMain: safeHex(p.textMain, '#ffffff'),
          textSub: safeHex(p.textSub, '#ccfbf1'),
          badgeBeforeBg: safeHex(p.badgeBeforeBg, '#0f172a'),
          badgeBeforeText: safeHex(p.badgeBeforeText, '#fde68a'),
          badgeAfterBg: safeHex(p.badgeAfterBg, '#059669'),
          badgeAfterText: safeHex(p.badgeAfterText, '#ffffff'),
          chipBg: safeHex(p.chipBg, '#134e4a'),
          chipBorder: safeHex(p.chipBorder, '#fbbf24'),
          chipText: safeHex(p.chipText, '#fef3c7')
        }
      };
    };

    if (isMarketingPoster) {
      return res.status(200).json({
        ok: true,
        headline: String(parsed.headline || (posterType === 'promo' ? 'โปรโมชั่นพิเศษ' : 'ขอบคุณลูกค้า')).trim(),
        subHeadline: String(parsed.subHeadline || (posterType === 'promo' ? 'สิทธิพิเศษสำหรับคุณ' : 'ที่เข้ามาใช้บริการ')).trim(),
        programBadge: String(parsed.programBadge || courseName || 'โปรแกรมดูแลผิวหน้า').trim(),
        checklistTitle: String(parsed.checklistTitle || courseName || 'จุดเด่นของโปรแกรม').trim(),
        bullets: Array.isArray(parsed.bullets)
          ? parsed.bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 4)
          : [],
        caption: String(parsed.caption || '').trim(),
      });
    }

    if (isOrganizeTimeline) {
      const validCats = ['acne', 'melasma', 'brightening', 'mole', 'ipl', 'cream', 'other'];
      const totalImgs = batchItems.length;
      const usedIndices = new Set();

      const rawTimeline = Array.isArray(parsed.timeline) ? parsed.timeline : [];
      const timeline = rawTimeline
        .map((step, sIdx) => {
          const indices = Array.isArray(step?.photoIndices)
            ? step.photoIndices
                .map((n) => Number(n))
                .filter((n) => Number.isInteger(n) && n >= 0 && n < totalImgs && !usedIndices.has(n))
            : [];
          indices.forEach((n) => usedIndices.add(n));
          return {
            id: `ai_step_${sIdx + 1}_${Date.now()}`,
            stageLabel: String(step?.stageLabel || `ช่วงที่ ${sIdx + 1}`).trim(),
            date: String(step?.date || '').trim(),
            note: String(step?.note || '').trim(),
            photos: indices.map((n) => batchItems[n].url).filter(Boolean),
            photoIndices: indices
          };
        })
        .filter((s) => s.photos.length > 0 || s.note);

      // เก็บตกภาพที่ AI อาจลืมใส่ index เพื่อไม่ให้รูปหาย
      const missingIndices = [];
      for (let i = 0; i < totalImgs; i += 1) {
        if (!usedIndices.has(i)) missingIndices.push(i);
      }
      if (missingIndices.length > 0) {
        if (timeline.length > 0) {
          const lastStep = timeline[timeline.length - 1];
          lastStep.photos.push(...missingIndices.map((n) => batchItems[n].url));
          lastStep.photoIndices.push(...missingIndices);
        } else {
          timeline.push({
            id: `ai_step_1_${Date.now()}`,
            stageLabel: 'ภาพรีวิวทั้งหมด',
            date: '',
            note: '',
            photos: missingIndices.map((n) => batchItems[n].url),
            photoIndices: missingIndices
          });
        }
      }

      const safeBeforeIdx =
        Number.isInteger(Number(parsed.beforeIndex)) &&
        Number(parsed.beforeIndex) >= 0 &&
        Number(parsed.beforeIndex) < totalImgs
          ? Number(parsed.beforeIndex)
          : timeline[0]?.photoIndices?.[0] ?? 0;

      const safeAfterIdx =
        Number.isInteger(Number(parsed.afterIndex)) &&
        Number(parsed.afterIndex) >= 0 &&
        Number(parsed.afterIndex) < totalImgs
          ? Number(parsed.afterIndex)
          : timeline[timeline.length - 1]?.photoIndices?.slice(-1)?.[0] ?? totalImgs - 1;

      const safeRotations = Array.from({ length: totalImgs }, (_, i) => {
        const raw = Number(Array.isArray(parsed.rotations) ? parsed.rotations[i] : 0);
        return [0, 90, 180, 270].includes(raw) ? raw : 0;
      });

      return res.status(200).json({
        ok: true,
        category: validCats.includes(parsed.category) ? parsed.category : 'other',
        headline: String(parsed.headline || '').trim(),
        courseName: String(parsed.courseName || courseName || '').trim(),
        sessionLabel:
          String(parsed.sessionLabel || '').trim() || `ไทม์ไลน์ ${timeline.length} ช่วงเวลา (${totalImgs} รูป)`,
        notes: String(parsed.notes || '').trim(),
        beforePhoto: batchItems[safeBeforeIdx]?.url || batchItems[0]?.url || '',
        afterPhoto: batchItems[safeAfterIdx]?.url || batchItems[totalImgs - 1]?.url || '',
        rotations: safeRotations,
        timelineEntries: timeline.map(({ photoIndices, ...rest }) => rest)
      });
    }

    const frameDesign = sanitizeFrameDesign(parsed.frameDesign);
    if (isRedesignOnly) {
      return res.status(200).json({ ok: true, frameDesign });
    }

    const boxToMask = (box) => {
      if (!Array.isArray(box) || box.length !== 4) {
        return { detected: false, x: 50, y: 42, width: 48 };
      }
      const [ymin, xmin, ymax, xmax] = box.map(Number);
      if ([ymin, xmin, ymax, xmax].some((n) => Number.isNaN(n))) {
        return { detected: false, x: 50, y: 42, width: 48 };
      }
      const cx = Math.max(15, Math.min(85, Math.round((xmin + xmax) / 20)));
      const cy = Math.max(15, Math.min(85, Math.round((ymin + ymax) / 20)));
      const rawW = Math.abs(xmax - xmin) / 10;
      const w = Math.max(30, Math.min(75, Math.round(rawW * 1.25)));
      return { detected: true, x: cx, y: cy, width: w };
    };

    return res.status(200).json({
      ok: true,
      headline: String(parsed.headline || '').trim(),
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((h) => String(h || '').trim()).filter(Boolean).slice(0, 3)
        : [],
      recommendedTheme: ['teal', 'clean', 'darkGold'].includes(parsed.recommendedTheme)
        ? parsed.recommendedTheme
        : 'teal',
      frameDesign,
      beforeEyes: boxToMask(parsed.beforeEyeBox),
      afterEyes: boxToMask(parsed.afterEyeBox),
      captions: {
        clinic: String(parsed.captions?.clinic || '').trim(),
        friendly: String(parsed.captions?.friendly || '').trim(),
        tiktok: String(parsed.captions?.tiktok || '').trim()
      },
      skinSummary: String(parsed.skinSummary || '').trim()
    });
  } catch (err) {
    console.error('aiReviewCardHelper error:', err);
    return res.status(500).json({ ok: false, error: err.message || 'AI ประมวลผลไม่สำเร็จ' });
  }
});

// ============================================================================
// 📅 LINE OA Webhook — ตอบกลับสล็อตคิวว่างแบบเรียลไทม์ (Flex Message + Quick Reply)
// URL: https://asia-southeast1-iris-clinic-app.cloudfunctions.net/lineWebhook
// ============================================================================
const WEBHOOK_LINE_TOKEN = 'ZETupyqjlJyWxas+yaTBSDuGIkZKAwd8B6bWsZhmqfC+A00I/9LfZm8fSu31l8buhDOZbJhCivLyWiTVsxCZvOmAB0wmAYf4Q+t2jad/G1ZIzmnfo66k79bG6W9QQJIZcJxWuPEj9K5QAQKlVlXSbgdB04t89/1O/w1cDnyilFU=';
const LIFF_BOOKING_BASE_URL = 'https://liff.line.me/1657901378-jqDBnplK';
const CLINIC_TIME_SLOTS = [
  '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30',
  '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00'
];
const CANCELLED_BOOKING_STATUSES = ['ยกเลิก', 'ยกเลิกโดยลูกค้า', 'ยกเลิกฉุกเฉิน'];

function getBangkokNow() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000);
}

function formatYYYYMMDD(utcDate) {
  const y = utcDate.getUTCFullYear();
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysBangkok(baseDate, offsetDays) {
  const d = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  return formatYYYYMMDD(d);
}

function formatThaiDateShort(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const thaiDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = thaiDays[dt.getUTCDay()];
  return `${dayName} ${d} ${thaiMonths[m - 1]} ${y + 543}`;
}

function parseSlotRequestFromText(rawText, activeBranches) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();

  // Trigger on natural Thai/EN availability & booking slot questions
  const isSlotIntent = /(คิวว่าง|เช็คคิว|เช็กคิว|เชคคิว|สอบถามคิว|ถามคิว|ขอคิว|นัดคิว|ว่างไหม|ว่างมั้ย|ว่างมั๊ย|ว่างมัย|ว่างป่าว|ว่างเปล่า|มีคิว|ดูคิว|ตารางคิว|รอบว่าง|เวลาว่าง|รอบไหน|กี่โมง|คิววันนี้|คิวพรุ่งนี้|จองคิว|จองทำหน้า|นัดทำหน้า|เปิดกี่โมง|slots?|booking|^คิว$)/.test(lower);
  if (!isSlotIntent) return null;

  const bkkNow = getBangkokNow();
  let dateStr = formatYYYYMMDD(bkkNow);

  if (lower.includes('มะรืน')) {
    dateStr = addDaysBangkok(bkkNow, 2);
  } else if (lower.includes('พรุ่งนี้')) {
    dateStr = addDaysBangkok(bkkNow, 1);
  } else {
    const dmMatch = text.match(/(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?/);
    if (dmMatch) {
      const dd = Math.min(31, Math.max(1, parseInt(dmMatch[1], 10)));
      const mm = Math.min(12, Math.max(1, parseInt(dmMatch[2], 10)));
      let yy = dmMatch[3] ? parseInt(dmMatch[3], 10) : bkkNow.getUTCFullYear();
      if (yy > 2500) yy -= 543;
      else if (yy < 100) yy += 2000;
      dateStr = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }

  let requestedBranch = 'all';
  for (const bName of activeBranches) {
    const clean = String(bName || '').replace(/^สาขา/, '').trim();
    if (clean && lower.includes(clean.toLowerCase())) {
      requestedBranch = clean;
      break;
    }
  }

  return { dateStr, branch: requestedBranch };
}

function isBranchHoliday(holidays, dateStr, cleanBranch) {
  return holidays.some((h) => {
    const matchesDate = h.date === dateStr || h.id === dateStr || (typeof h.id === 'string' && h.id.startsWith(`${dateStr}_`));
    if (!matchesDate) return false;
    if (h.branch === 'all' || (Array.isArray(h.branches) && h.branches.includes('all'))) return true;
    if (!h.branch && (!h.branches || h.branches.length === 0)) return true;
    const list = Array.isArray(h.branches) && h.branches.length > 0 ? h.branches : (h.branch ? [h.branch] : []);
    return list.some((b) => String(b || '').replace(/^สาขา/, '').trim() === cleanBranch);
  });
}

function buildBranchSlotBubble({ branchName, dateStr, isHoliday, slots }) {
  const cleanBranch = String(branchName || '').replace(/^สาขา/, '').trim();
  const thaiDate = formatThaiDateShort(dateStr);
  const bookingUrl = `${LIFF_BOOKING_BASE_URL}?page=booking&branch=${encodeURIComponent(cleanBranch)}&date=${encodeURIComponent(dateStr)}`;

  const availableSlots = slots.filter((s) => !s.isPassed && s.remaining > 0);
  const bodyContents = [];

  if (isHoliday) {
    bodyContents.push({
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#fef2f2',
      cornerRadius: '12px',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: '🔴 ร้านหยุดให้บริการในวันนี้', color: '#dc2626', weight: 'bold', size: 'sm', align: 'center' },
        { type: 'text', text: 'สามารถกดเลือกดูคิววันถัดไปด้านล่างได้เลยค่ะ', color: '#64748b', size: 'xs', align: 'center', margin: 'sm', wrap: true }
      ]
    });
  } else if (availableSlots.length === 0) {
    bodyContents.push({
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#f8fafc',
      cornerRadius: '12px',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: '😔 คิวว่างวันนี้เต็มหมดแล้วค่ะ', color: '#475569', weight: 'bold', size: 'sm', align: 'center' },
        { type: 'text', text: 'กดดูคิวพรุ่งนี้หรือวันถัดไปด้านล่างได้เลยนะคะ', color: '#94a3b8', size: 'xs', align: 'center', margin: 'sm', wrap: true }
      ]
    });
  } else {
    bodyContents.push({
      type: 'text',
      text: `🟢 ว่าง ${availableSlots.length} รอบเวลา (แตะเวลาเพื่อจองทันที)`,
      size: 'xs',
      color: '#0f766e',
      weight: 'bold',
      margin: 'none'
    });

    // Build 3-column rows of clickable available slot pills
    const rows = [];
    for (let i = 0; i < availableSlots.length; i += 3) {
      const chunk = availableSlots.slice(i, i + 3);
      const rowItems = chunk.map((slot) => ({
        type: 'box',
        layout: 'vertical',
        flex: 1,
        backgroundColor: '#ecfdf5',
        borderColor: '#6ee7b7',
        borderWidth: '1px',
        cornerRadius: '10px',
        paddingAll: '6px',
        alignItems: 'center',
        action: {
          type: 'uri',
          label: `จอง ${slot.time}`,
          uri: `${bookingUrl}&time=${encodeURIComponent(slot.time)}`
        },
        contents: [
          { type: 'text', text: slot.time, size: 'sm', weight: 'bold', color: '#065f46', align: 'center' },
          { type: 'text', text: `ว่าง ${slot.remaining}`, size: 'xxs', color: '#059669', align: 'center' }
        ]
      }));
      while (rowItems.length < 3) {
        rowItems.push({ type: 'box', layout: 'vertical', flex: 1, contents: [{ type: 'filler' }] });
      }
      rows.push({
        type: 'box',
        layout: 'horizontal',
        spacing: 'sm',
        margin: 'sm',
        contents: rowItems
      });
    }
    bodyContents.push(...rows);
  }

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#0d9488',
      paddingAll: '14px',
      contents: [
        { type: 'text', text: `📅 คิวว่าง สาขา${cleanBranch}`, color: '#ffffff', weight: 'bold', size: 'md' },
        { type: 'text', text: thaiDate, color: '#ccfbf1', size: 'xs', margin: 'xs' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '14px',
      contents: bodyContents
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#0d9488',
          height: 'sm',
          action: {
            type: 'uri',
            label: `จองคิวสาขา${cleanBranch}`,
            uri: bookingUrl
          }
        }
      ]
    }
  };
}

const REGISTRATION_PROMPT_COOLDOWN_MS = 10 * 60 * 1000; // 10 นาที

function buildRegisterWelcomeFlex() {
  const registerUrl = `${LIFF_BOOKING_BASE_URL}?page=register`;
  return {
    type: 'flex',
    altText: 'กรุณาลงทะเบียน / ยืนยันตัวตนสมาชิกก่อนสอบถามข้อมูลกับแอดมิน (ยกเว้นเช็กคิวว่าง)',
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0d9488',
        paddingAll: '16px',
        contents: [
          {
            type: 'text',
            text: '✨ IRIS CLINIC MEMBER',
            color: '#99f6e4',
            size: 'xxs',
            weight: 'bold'
          },
          {
            type: 'text',
            text: 'กรุณาลงทะเบียนก่อนสอบถามข้อมูล',
            color: '#ffffff',
            size: 'md',
            weight: 'bold',
            margin: 'xs',
            wrap: true
          }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          {
            type: 'text',
            text: 'เพื่อการดูแลและตรวจสอบประวัติอย่างถูกต้อง กรุณาลงทะเบียนหรือเชื่อมต่อบัญชีสมาชิกก่อนสอบถามข้อมูลกับแอดมินนะคะ (ใช้เวลาเพียง 10 วินาที)',
            size: 'xs',
            color: '#334155',
            wrap: true
          },
          {
            type: 'box',
            layout: 'vertical',
            backgroundColor: '#f0fdfa',
            borderColor: '#99f6e4',
            borderWidth: '1px',
            cornerRadius: '12px',
            paddingAll: '12px',
            margin: 'md',
            spacing: 'xs',
            contents: [
              { type: 'text', text: '🏛️ ลูกค้าเก่า: กรอกเบอร์โทรเดิมเพื่อเชื่อมประวัติคอร์ส & ยอดสะสมเดิมได้ทันที', size: 'xs', color: '#0f766e', weight: 'bold', wrap: true },
              { type: 'text', text: '🎁 ลูกค้าใหม่: สมัครฟรี สะสมยอด VIP & รับคูปองส่วนลดพิเศษ', size: 'xs', color: '#0f766e', weight: 'bold', wrap: true },
              { type: 'text', text: '📅 เช็กคิวว่าง: พิมพ์คำว่า "คิวว่าง" ได้ทันทีโดยไม่ต้องลงทะเบียนค่ะ', size: 'xs', color: '#0369a1', weight: 'bold', wrap: true }
            ]
          },
          {
            type: 'text',
            text: 'เมื่อลงทะเบียนเรียบร้อยแล้ว สามารถสอบถามข้อมูลกับแอดมินได้ทันทีค่ะ 💚',
            size: 'xxs',
            color: '#64748b',
            margin: 'md',
            wrap: true
          }
        ]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '14px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#0d9488',
            height: 'md',
            action: {
              type: 'uri',
              label: 'ลงทะเบียน / เชื่อมต่อสมาชิก (10 วิ)',
              uri: registerUrl
            }
          }
        ]
      }
    }
  };
}

async function isUserRegisteredInIris(db, userId) {
  if (!userId) return true;
  try {
    const byLineUid = await db.collection('customers').where('lineUid', '==', userId).limit(1).get();
    if (!byLineUid.empty) return true;
    const byLineUserId = await db.collection('customers').where('lineUserId', '==', userId).limit(1).get();
    if (!byLineUserId.empty) return true;
    return false;
  } catch (err) {
    console.warn('isUserRegisteredInIris error:', err.message);
    return true; // Fail open so we never spam if Firestore errors
  }
}

async function shouldPromptRegistration(db, userId, isFollowEvent = false) {
  if (!userId) return false;
  const registered = await isUserRegisteredInIris(db, userId);
  if (registered) return false;
  if (isFollowEvent) return true;
  try {
    const promptSnap = await db.collection('line_registration_prompts').doc(userId).get();
    if (!promptSnap.exists) return true;
    const lastPromptedAt = Number(promptSnap.data()?.lastPromptedAt || 0);
    return Date.now() - lastPromptedAt >= REGISTRATION_PROMPT_COOLDOWN_MS;
  } catch (err) {
    console.warn('shouldPromptRegistration error:', err.message);
    return false;
  }
}

async function markRegistrationPrompted(db, userId, reason = 'message') {
  if (!userId) return;
  try {
    const ref = db.collection('line_registration_prompts').doc(userId);
    const snap = await ref.get().catch(() => null);
    const prevCount = snap && snap.exists ? Number(snap.data()?.promptCount || 0) : 0;
    await ref.set(
      {
        userId,
        lastPromptedAt: Date.now(),
        lastPromptedIso: new Date().toISOString(),
        lastReason: reason,
        promptCount: prevCount + 1
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('markRegistrationPrompted error:', err.message);
  }
}

async function sendLineWebhookMessages({ replyToken, targetId, messages }) {
  if (!Array.isArray(messages) || messages.length === 0) return false;
  const useReply = Boolean(replyToken);
  const lineEndpoint = useReply
    ? 'https://api.line.me/v2/bot/message/reply'
    : 'https://api.line.me/v2/bot/message/push';
  const linePayload = useReply
    ? { replyToken, messages }
    : { to: targetId, messages };

  const lineRes = await fetch(lineEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${WEBHOOK_LINE_TOKEN}`
    },
    body: JSON.stringify(linePayload)
  });
  if (!lineRes.ok) {
    const errText = await lineRes.text();
    console.error('LINE send error:', useReply ? 'reply' : 'push', lineRes.status, errText);
    return false;
  }
  console.log('LINE send OK:', useReply ? 'reply' : 'push', lineRes.status, 'messages:', messages.length);
  return true;
}

exports.lineWebhook = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  if (req.method === 'GET') {
    return res.status(200).send('Iris Clinic LINE Webhook OK');
  }
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const events = Array.isArray(req.body?.events) ? req.body.events : [];
  if (events.length === 0) {
    // LINE Developers Console verification ping
    return res.status(200).json({ ok: true });
  }

  try {
    const db = getFirestore('iris-care');

    // Load active branches once per request
    const [branchesSnap, configSnap, holidaysSnap] = await Promise.all([
      db.collection('branches').get(),
      db.collection('config').doc('booking').get().catch(() => null),
      db.collection('store_holidays').get().catch(() => null)
    ]);

    const activeBranches = branchesSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((b) => !b.isMaintenance && (b.name || b.id))
      .map((b) => String(b.name || b.id).replace(/^สาขา/, '').trim());
    const branchList = activeBranches.length > 0 ? activeBranches : ['เฉวง', 'บ่อผุด'];
    const bookingConfig = configSnap && configSnap.exists ? configSnap.data() : {};
    const baseCap = Number(bookingConfig.maxConcurrentBookings || 2);
    const extraSlotOverrides = bookingConfig.extraSlotOverrides || {};
    const holidays = holidaysSnap ? holidaysSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];

    for (const event of events) {
      const isDirectUser = event.source?.type === 'user' && Boolean(event.source?.userId);
      const userId = event.source?.userId || null;
      const targetId = userId || event.source?.groupId || event.source?.roomId || null;
      console.log('lineWebhook event:', JSON.stringify({
        type: event.type,
        sourceType: event.source?.type,
        msgType: event.message?.type,
        text: event.message?.text ? String(event.message.text).slice(0, 80) : undefined,
        postback: event.postback?.data,
        hasReplyToken: Boolean(event.replyToken),
        hasTargetId: Boolean(targetId)
      }));
      if (!event.replyToken && !targetId) continue;

      // 1) เพิ่มเพื่อนใหม่ (follow) → ส่งการ์ดลงทะเบียนสมาชิกทันทีหากยังไม่ได้ลงทะเบียน
      if (event.type === 'follow' && isDirectUser) {
        const needPrompt = await shouldPromptRegistration(db, userId, true);
        if (needPrompt) {
          const sent = await sendLineWebhookMessages({
            replyToken: event.replyToken,
            targetId,
            messages: [buildRegisterWelcomeFlex()]
          });
          if (sent) await markRegistrationPrompted(db, userId, 'follow');
        }
        continue;
      }

      // 1.5) ลูกค้าแชร์พิกัด (location) ผ่าน LINE → บันทึกพิกัด GPS ลงที่อยู่ลูกค้าใน Firestore ทันที!
      if (event.type === 'message' && event.message?.type === 'location' && isDirectUser) {
        const lat = Number(Number(event.message.latitude).toFixed(6));
        const lng = Number(Number(event.message.longitude).toFixed(6));
        const locAddress = String(event.message.address || event.message.title || '').trim();
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;
          const nowIso = new Date().toISOString();
          try {
            let custDoc = null;
            const q1 = await db.collection('customers').where('lineUid', '==', userId).limit(1).get();
            if (!q1.empty) custDoc = q1.docs[0];
            if (!custDoc) {
              const q2 = await db.collection('customers').where('lineUserId', '==', userId).limit(1).get();
              if (!q2.empty) custDoc = q2.docs[0];
            }
            if (!custDoc) {
              const q3 = await db.collection('customers').where('col_35', '==', userId).limit(1).get();
              if (!q3.empty) custDoc = q3.docs[0];
            }

            if (custDoc) {
              await custDoc.ref.set(
                {
                  deliveryLat: lat,
                  deliveryLng: lng,
                  deliveryMapsUrl: mapsUrl,
                  lat,
                  lng,
                  mapsUrl,
                  ...(locAddress ? { lineSharedAddress: locAddress } : {}),
                  gpsUpdatedVia: 'line_location_webhook',
                  updatedAt: nowIso,
                },
                { merge: true }
              );
              const custName = String(custDoc.data()?.deliveryName || custDoc.data()?.name || custDoc.data()?.['ชื่อ'] || '').trim();
              await sendLineWebhookMessages({
                replyToken: event.replyToken,
                targetId,
                messages: [
                  {
                    type: 'text',
                    text: `✅ บันทึกพิกัดรับสินค้า${custName ? `ของคุณ ${custName}` : ''}เรียบร้อยแล้วค่ะ!\n📍 พิกัด: ${lat}, ${lng}${locAddress ? `\n🏠 ${locAddress}` : ''}\n\nคราวหน้าสั่งสินค้ากับ IRIS Clinic เกาะสมุย สามารถเลือก 🚗 ร้านจัดส่งเอง หรือ 🛵 ส่งด่วน LINE MAN ได้ทันทีโดยไม่ต้องปักหมุดซ้ำค่ะ 💚`,
                  },
                ],
              });
            } else {
              await db.collection('line_pending_locations').doc(userId).set(
                { userId, lat, lng, mapsUrl, address: locAddress, updatedAt: nowIso },
                { merge: true }
              );
              await sendLineWebhookMessages({
                replyToken: event.replyToken,
                targetId,
                messages: [
                  {
                    type: 'text',
                    text: `📍 ได้รับพิกัดของคุณแล้วค่ะ (${lat}, ${lng})\nรบกวนเชื่อมบัญชีสมาชิกในแอป IRIS เพื่อบันทึกพิกัดติดโปรไฟล์นะคะ 👇\nhttps://liff.line.me/1657901378-jqDBnplK?openAddress=1`,
                  },
                ],
              });
            }
          } catch (locErr) {
            console.error('lineWebhook location save error:', locErr?.message || locErr);
          }
        }
        continue;
      }

      let parsedReq = null;
      if (event.type === 'message' && event.message?.type === 'text') {
        parsedReq = parseSlotRequestFromText(event.message.text, branchList);
      } else if (event.type === 'postback' && typeof event.postback?.data === 'string') {
        const params = new URLSearchParams(event.postback.data);
        if (params.get('action') === 'check_slots') {
          parsedReq = {
            dateStr: params.get('date') || formatYYYYMMDD(getBangkokNow()),
            branch: params.get('branch') || 'all'
          };
        }
      }

      // ยกเว้นคำถามเช็กคิวว่าง: ถ้าไม่ใช่คำถามเช็กคิว และลูกค้ายังไม่ลงทะเบียน → แจ้งให้ลงทะเบียนก่อน (เตือนซ้ำทุก 10 นาที)
      if (!parsedReq) {
        const needRegPrompt =
          isDirectUser && event.type === 'message'
            ? await shouldPromptRegistration(db, userId, false)
            : false;
        if (needRegPrompt) {
          const sent = await sendLineWebhookMessages({
            replyToken: event.replyToken,
            targetId,
            messages: [buildRegisterWelcomeFlex()]
          });
          if (sent) await markRegistrationPrompted(db, userId, 'inquiry_gate');
        } else {
          console.log('lineWebhook skipped (no slot intent & no reg prompt needed)');
        }
        continue;
      }
      console.log('lineWebhook matched:', JSON.stringify(parsedReq));

      const { dateStr, branch } = parsedReq;
      const targetBranches = branch !== 'all' && branchList.includes(branch) ? [branch] : branchList;

      // Query bookings for this date
      const bookingsSnap = await db.collection('bookings').where('date', '==', dateStr).get();
      const dayBookings = bookingsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((b) => !CANCELLED_BOOKING_STATUSES.includes(b.status));

      const bkkNow = getBangkokNow();
      const todayStr = formatYYYYMMDD(bkkNow);
      const nowMinutes = bkkNow.getUTCHours() * 60 + bkkNow.getUTCMinutes();

      const bubbles = targetBranches.slice(0, 10).map((bName) => {
        const cleanBranch = String(bName).replace(/^สาขา/, '').trim();
        const holiday = isBranchHoliday(holidays, dateStr, cleanBranch);
        const slots = CLINIC_TIME_SLOTS.map((slotTime) => {
          const [sh, sm] = slotTime.split(':').map(Number);
          const slotMinutes = sh * 60 + sm;
          const isPassed = dateStr === todayStr && slotMinutes <= nowMinutes + 15;
          const extra = Number(extraSlotOverrides[`${dateStr}_${cleanBranch}_${slotTime}`] || 0);
          const totalCap = baseCap + extra;
          const bookedCount = dayBookings.filter((b) => {
            const bBranch = String(b.branch || '').replace(/^สาขา/, '').trim();
            const matchesBranch = bBranch === cleanBranch;
            const matchesTime = b.time === slotTime || (typeof b.time === 'string' && b.time.startsWith(slotTime));
            return matchesBranch && matchesTime;
          }).length;
          return {
            time: slotTime,
            totalCap,
            bookedCount,
            remaining: Math.max(0, totalCap - bookedCount),
            isPassed
          };
        });
        return buildBranchSlotBubble({ branchName: cleanBranch, dateStr, isHoliday: holiday, slots });
      });

      const tomorrowStr = addDaysBangkok(bkkNow, 1);
      const dayAfterStr = addDaysBangkok(bkkNow, 2);

      const quickReplyItems = [
        { type: 'action', action: { type: 'postback', label: '📅 คิววันนี้', data: `action=check_slots&date=${todayStr}&branch=all`, displayText: 'ดูคิวว่างวันนี้' } },
        { type: 'action', action: { type: 'postback', label: '📅 คิวพรุ่งนี้', data: `action=check_slots&date=${tomorrowStr}&branch=all`, displayText: 'ดูคิวว่างพรุ่งนี้' } },
        { type: 'action', action: { type: 'postback', label: '📅 คิวมะรืน', data: `action=check_slots&date=${dayAfterStr}&branch=all`, displayText: 'ดูคิวว่างมะรืน' } },
        ...branchList.slice(0, 4).map((bName) => ({
          type: 'action',
          action: {
            type: 'postback',
            label: `📍 สาขา${bName}`,
            data: `action=check_slots&date=${dateStr}&branch=${encodeURIComponent(bName)}`,
            displayText: `ดูคิวว่างสาขา${bName}`
          }
        }))
      ];

      const flexContents = bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles };
      const messageObjects = [
        {
          type: 'flex',
          altText: `ตารางคิวว่าง ${formatThaiDateShort(dateStr)}`,
          contents: flexContents,
          quickReply: { items: quickReplyItems }
        }
      ];

      await sendLineWebhookMessages({
        replyToken: event.replyToken,
        targetId,
        messages: messageObjects
      });
    }

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('lineWebhook error:', err);
    res.status(200).json({ ok: false, error: err.message });
  }
});

// 🔗 Dynamic Open Graph Share Page สำหรับแชร์สินค้า/คอร์สไป Facebook / Messenger / LINE พร้อมรูปภาพ + ชื่อ + ราคา
exports.shareProduct = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  try {
    const pathParts = String(req.path || '').split('/').filter(Boolean);
    const rawId = req.query.id || req.query.productId || (pathParts[0] === 'p' ? pathParts[1] : pathParts[0]) || '';
    const productId = decodeURIComponent(String(rawId || '').trim());
    const liffTargetUrl = productId
      ? `https://liff.line.me/1657901378-jqDBnplK?page=shop&productId=${encodeURIComponent(productId)}`
      : 'https://liff.line.me/1657901378-jqDBnplK?page=shop';
    // Universal Link ของ LINE — ใช้งานได้จริงทั้งใน Facebook/Messenger iOS และ Android (ไม่โดนบล็อกเหมือน line://)
    const lineUniversalUrl = productId
      ? `https://line.me/R/app/1657901378-jqDBnplK?page=shop&productId=${encodeURIComponent(productId)}`
      : 'https://line.me/R/app/1657901378-jqDBnplK?page=shop';

    let title = 'Iris Clinic — ร้านค้าสกินแคร์และคอร์สดูแลผิว';
    let productName = 'สินค้าคุณภาพจาก Iris Clinic';
    let desc = 'ของแท้ 100% ส่งตรงจากคลินิก พร้อมส่วนลดสมาชิก VIP และบริการส่งฟรีเก็บเงินปลายทาง';
    let image = 'https://iris-clinic-app.web.app/help/shopping-guide-steps.jpg';
    let priceNum = 0;
    let memberPriceNum = 0;
    let isCourse = false;

    if (productId) {
      const db = getFirestore('iris-care');
      let docData = null;

      const prodSnap = await db.collection('products').doc(productId).get();
      if (prodSnap.exists) {
        docData = prodSnap.data() || {};
      } else {
        const courseSnap = await db.collection('master_courses').doc(productId).get();
        if (courseSnap.exists) {
          docData = courseSnap.data() || {};
          isCourse = true;
        }
      }

      if (docData) {
        const rawName = String(
          docData['ชื่อสินค้า'] || docData['ชื่อคอส'] || docData.name || docData.col_2 || docData.col_4 || ''
        ).trim();
        const rawPriceVal = isCourse
          ? (docData['ราคา'] || docData['ราคาขาย'] || docData.col_6 || docData.col_5 || docData.price || 0)
          : (docData['ราคาขายเต็ม'] || docData['ราคาปกติ'] || docData['ราคา'] || docData.col_6 || docData.price || 0);
        priceNum = Number(String(rawPriceVal || 0).replace(/[^0-9.]/g, '')) || 0;

        // คำนวณราคาสมาชิก VIP (ยกเว้นสบู่มินิและแบบซอง)
        const nameUpper = rawName.toUpperCase().replace(/\s+/g, '');
        const codeUpper = String(docData['รหัส'] || docData.col_1 || docData.code || '').trim().toUpperCase();
        const catUpper = String(docData['หมวดสินค้า'] || docData.col_4 || docData.category || '').trim().toUpperCase().replace(/\s+/g, '');
        const unitLower = String(docData['หน่วยนับ'] || docData.col_7 || docData.col_5 || '').trim().toLowerCase();
        const isNoDiscount = unitLower.includes('ซอง') || codeUpper === 'RTC013' || nameUpper.includes('สบู่มินิ') || nameUpper.includes('MINIHERBALSOAP');
        if (!isCourse && !isNoDiscount && priceNum > 0) {
          const isPurefresh = catUpper.includes('PUREFRESH') || nameUpper.includes('PUREFRESH') || rawName.includes('เพียว') || codeUpper.startsWith('P');
          const isJeness = catUpper.includes('JENESS') || nameUpper.includes('JENESS') || rawName.includes('เจเนส');
          const isIris = catUpper.includes('IRIS') || rawName.includes('ไอริส') || /^(RTC|RTT|RTE|RTS|RTB|IQ|IR)/.test(codeUpper);
          if (isPurefresh) memberPriceNum = Math.ceil(priceNum * 0.80);
          else if (isJeness) memberPriceNum = Math.ceil(priceNum * 0.80);
          else if (isIris) memberPriceNum = Math.ceil(priceNum * 0.75);
          else {
            const rawMem = Number(String(docData['ราคาสมาชิก'] || docData.col_10 || 0).replace(/[^0-9.]/g, '')) || 0;
            if (rawMem > 0 && rawMem < priceNum) memberPriceNum = rawMem;
          }
        }

        if (rawName) {
          productName = rawName;
          title = priceNum > 0
            ? `${rawName} (฿${priceNum.toLocaleString()}) • Iris Clinic`
            : `${rawName} • Iris Clinic`;
        }

        const rawDesc = String(
          docData['รายละเอียดสินค้า'] || docData['รายละเอียด'] || docData.description || docData.desc || ''
        ).replace(/<[^>]+>/g, '').trim();
        if (rawDesc) {
          desc = rawDesc.slice(0, 260);
        } else if (priceNum >= 300 && !isCourse) {
          desc = `ราคา ฿${priceNum.toLocaleString()} • ส่งฟรี + ฟรีค่าเก็บเงินปลายทาง (COD) ของแท้ 100% จาก Iris Clinic`;
        }

        const imgRaw = docData['รูปภาพ'] || docData['รูป'] || docData.image || docData.img || docData.col_13 || '';
        if (typeof imgRaw === 'string' && imgRaw.includes('http')) {
          const firstUrl = imgRaw.split(/[\n, ]+/).map(s => s.trim()).find(s => s.startsWith('http'));
          if (firstUrl) image = firstUrl;
        } else if (Array.isArray(docData.images) && docData.images.length > 0) {
          const first = typeof docData.images[0] === 'object' ? docData.images[0]?.src : docData.images[0];
          if (typeof first === 'string' && first.startsWith('http')) image = first;
        }
      }
    }

    const esc = (str) => String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const canonicalUrl = productId
      ? `https://iris-clinic-app.web.app/p/${encodeURIComponent(productId)}`
      : 'https://iris-clinic-app.web.app/';

    const memberPct = memberPriceNum > 0 && priceNum > memberPriceNum
      ? Math.round(((priceNum - memberPriceNum) / priceNum) * 100)
      : 0;
    const pointsEarned = Math.floor((memberPriceNum > 0 ? memberPriceNum : priceNum) / 100);
    const showFreeShip = !isCourse && priceNum > 300;

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}" />
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="Iris Clinic" />
  <meta property="og:url" content="${esc(canonicalUrl)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:image" content="${esc(image)}" />
  <meta property="og:image:secure_url" content="${esc(image)}" />
  <meta property="og:image:width" content="800" />
  <meta property="og:image:height" content="800" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(desc)}" />
  <meta name="twitter:image" content="${esc(image)}" />
</head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;min-height:100vh;background:linear-gradient(180deg,#f0fdfa 0%,#f8fafc 100%);color:#0f172a;margin:0;padding:16px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;">
  <div style="width:100%;max-width:400px;background:#ffffff;border-radius:28px;box-shadow:0 18px 40px rgba(15,23,42,0.12);overflow:hidden;border:1px solid #e2e8f0;">
    <!-- รูปสินค้าสไตล์หน้าร้าน -->
    <div style="position:relative;width:100%;aspect-ratio:1/1;background:#f8fafc;overflow:hidden;">
      <img src="${esc(image)}" alt="${esc(productName)}" style="width:100%;height:100%;object-fit:contain;display:block;padding:12px;box-sizing:border-box;" />
      ${memberPct > 0 ? `<div style="position:absolute;top:0;right:0;background:linear-gradient(135deg,#FF6B2B,#EE4D2D,#D9381E);color:#ffffff;font-size:12px;font-weight:900;padding:6px 12px;border-bottom-left-radius:16px;box-shadow:0 4px 10px rgba(238,77,45,0.3);">สมาชิก -${memberPct}%</div>` : ''}
      ${!isCourse ? `
      <div style="position:absolute;bottom:0;left:0;height:24px;display:inline-flex;align-items:stretch;border-top-right-radius:10px;overflow:hidden;background:linear-gradient(90deg,#ffca28,#ffa000);box-shadow:0 2px 6px rgba(0,0,0,0.08);">
        ${showFreeShip ? `<div style="background:linear-gradient(90deg,#00bfa5,#00a896);color:#ffffff;font-size:11px;font-weight:900;padding:0 12px 0 10px;display:flex;align-items:center;clip-path:polygon(0 0,100% 0,90% 100%,0 100%);">🚚 ส่งฟรี</div>` : ''}
        <div style="color:#5c2600;font-size:11px;font-weight:900;padding:0 10px;display:flex;align-items:center;">${showFreeShip ? '' : '🚚 '}เก็บปลายทาง</div>
      </div>` : ''}
    </div>

    <!-- รายละเอียดการ์ดสินค้า -->
    <div style="padding:18px 18px 20px;">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <span style="background:#f0fdfa;color:#0f766e;border:1px solid #99f6e4;font-size:10px;font-weight:900;padding:3px 8px;border-radius:999px;">IRIS CLINIC • ของแท้ 100%</span>
        ${pointsEarned > 0 ? `<span style="background:#fffbeb;color:#b45309;border:1px solid #fde68a;font-size:10px;font-weight:900;padding:3px 8px;border-radius:999px;">⭐ +${pointsEarned} แต้ม</span>` : ''}
      </div>

      <h1 style="font-size:18px;font-weight:900;color:#0f172a;line-height:1.35;margin:0 0 10px;">${esc(productName)}</h1>

      <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <span style="font-size:26px;font-weight:900;color:#EE4D2D;line-height:1;">${priceNum > 0 ? `฿${priceNum.toLocaleString()}` : 'ดูราคาในแอป'}</span>
        ${memberPriceNum > 0 ? `<span style="background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:11px;font-weight:900;padding:4px 8px;border-radius:8px;">👑 สมาชิก VIP ฿${memberPriceNum.toLocaleString()}</span>` : ''}
      </div>

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:12px;font-size:12px;color:#475569;line-height:1.55;margin-bottom:16px;">
        ${esc(desc)}
      </div>

      <a href="${esc(lineUniversalUrl)}" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;padding:14px 16px;border-radius:16px;background:linear-gradient(90deg,#06C755,#00B900);color:#ffffff;font-weight:900;font-size:15px;text-decoration:none;box-shadow:0 8px 18px rgba(6,199,85,0.3);margin-bottom:10px;">
        💚 เปิดดู / สั่งซื้อในแอป LINE
      </a>
      <a href="${esc(liffTargetUrl)}" style="display:flex;align-items:center;justify-content:center;width:100%;box-sizing:border-box;padding:11px 16px;border-radius:14px;background:linear-gradient(90deg,#FF6B2B,#EE4D2D);color:#ffffff;font-weight:800;font-size:13px;text-decoration:none;box-shadow:0 4px 12px rgba(238,77,45,0.22);">
        🛒 สั่งซื้อทันที (เปิดผ่านเว็บ / LINE)
      </a>
    </div>
  </div>
  <script>
    (function() {
      var ua = navigator.userAgent || '';
      if (/\\bLine\\//i.test(ua)) {
        window.location.replace(${JSON.stringify(liffTargetUrl)});
      }
    })();
  </script>
</body>
</html>`;

    res.set('Cache-Control', 'public, max-age=300, s-maxage=600');
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (err) {
    console.error('shareProduct error:', err);
    return res.redirect('https://liff.line.me/1657901378-jqDBnplK?page=shop');
  }
});

// 🌐 Master Catalog REST API — ส่งออกรายการสินค้าจากฐานข้อมูล iris-care ให้ Iris Network Platform (หลังบ้านสาขาอื่น) ดึงไปขายและจัดการสต๊อกได้
exports.catalogApi = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    return res.status(204).send('');
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ status: 'error', message: 'Method Not Allowed (use GET)' });
  }

  try {
    const db = getFirestore('iris-care');
    const snap = await db.collection('products').get();

    const searchQ = String(req.query.search || '').trim().toLowerCase();
    const brandFilter = String(req.query.brand || '').trim().toUpperCase();
    const includeInactive = req.query.includeInactive === '1' || req.query.includeInactive === 'true';

    const FALLBACK_IMG = 'https://iris-clinic-app.web.app/help/shopping-guide-steps.jpg';

    const items = [];
    snap.forEach((doc) => {
      const d = doc.data() || {};
      const name = String(d['ชื่อสินค้า'] || d.name || d.col_2 || d.col_4 || '').trim();
      if (!name) return;

      const rawPrice = d['ราคาขายเต็ม'] || d['ราคาปกติ'] || d['ราคา'] || d.col_6 || d.price || 0;
      const retailPrice = Number(String(rawPrice).replace(/[^0-9.]/g, '')) || 0;
      if (retailPrice <= 0 && !includeInactive) return;

      const statusStr = String(d['สถานะ'] || d.status || '').trim().toLowerCase();
      const hiddenFlag = d.isHidden === true || d.hidden === true || d.isActive === false || statusStr === 'ปิดการขาย' || statusStr === 'inactive' || statusStr === 'deleted';
      if (hiddenFlag && !includeInactive) return;

      const sku = String(d['รหัส'] || d.col_1 || d.code || d.sku || doc.id).trim();
      const codeUpper = sku.toUpperCase();
      const nameUpper = name.toUpperCase().replace(/\s+/g, '');
      const nameLower = name.toLowerCase();
      const category = String(d['หมวดสินค้า'] || d['หมวดหมู่'] || d['ประเภท'] || d.col_4 || d.category || d.type || '').trim();
      const catUpper = category.toUpperCase().replace(/\s+/g, '');
      const catLower = category.toLowerCase();
      const unit = String(d['หน่วยนับ'] || d.col_7 || d.col_5 || d.unit || 'ชิ้น').trim();
      const unitLower = unit.toLowerCase();

      // 🚫 กรองคอร์ส ทรีทเม้นท์ ลงเครื่อง และบริการหน้าร้านออก (เอาเฉพาะผลิตภัณฑ์ที่จัดส่งออนไลน์ได้)
      const isCourseOrTreatment =
        d.type === 'service' ||
        d.type === 'course' ||
        d.isCourse === true ||
        d.isService === true ||
        codeUpper.startsWith('COURSE') ||
        codeUpper.startsWith('SRV') ||
        unitLower === 'ครั้ง' ||
        unitLower.includes('คอร์ส') ||
        unitLower.includes('คอส') ||
        /\d+\s*ครั้ง/i.test(name) ||
        /(คอร์ส|คอส|ทรีทเม้น|ทรีทเมน|ทรีตเม้น|ทรีตเมน|treatment|course|service|บริการ|หัตถการ|ลงเครื่อง|รายครั้ง|ซื้อเพิ่มโปร|สกินสครับเบอร์|โอโซน|เมโส|ผลักวิตามิน|ฉายแสง|ดูดสิว|กดสิว|ขัดหน้า|นวดหน้า)/i.test(
          `${category} ${name}`
        );
      if (isCourseOrTreatment) return;

      // ระบุแบรนด์มาตรฐานเครือข่าย
      let brand = 'IRIS';
      if (catUpper.includes('PUREFRESH') || nameUpper.includes('PUREFRESH') || name.includes('เพียว') || codeUpper.startsWith('P')) {
        brand = 'PUREFRESH';
      } else if (catUpper.includes('JENESS') || nameUpper.includes('JENESS') || name.includes('เจเนส')) {
        brand = 'JENESS';
      } else if (catUpper.includes('IRIS') || name.includes('ไอริส') || /^(RTC|RTT|RTE|RTS|RTB|IQ|IR)/.test(codeUpper)) {
        brand = 'IRIS';
      } else if (category) {
        brand = category.slice(0, 24);
      }

      const noDiscount =
        d.noDiscount === true ||
        unitLower.includes('ซอง') ||
        codeUpper === 'RTC013' ||
        nameUpper.includes('สบู่มินิ') ||
        nameUpper.includes('MINIHERBALSOAP') ||
        nameUpper.includes('MINISOAP');

      let imageUrl = FALLBACK_IMG;
      const imgRaw = d['รูปภาพ'] || d['รูป'] || d.image || d.img || d.col_13 || '';
      if (typeof imgRaw === 'string' && imgRaw.includes('http')) {
        const firstUrl = imgRaw.split(/[\n, ]+/).map((s) => s.trim()).find((s) => s.startsWith('http'));
        if (firstUrl) imageUrl = firstUrl;
      } else if (Array.isArray(d.images) && d.images.length > 0) {
        const first = typeof d.images[0] === 'object' ? d.images[0]?.src : d.images[0];
        if (typeof first === 'string' && first.startsWith('http')) imageUrl = first;
      }

      const rawDesc = String(d['รายละเอียดสินค้า'] || d['รายละเอียด'] || d.description || d.desc || '')
        .replace(/<[^>]+>/g, '')
        .trim();

      const rawStock = d['คงเหลือ'] ?? d['สต๊อก'] ?? d['จำนวนคงเหลือ'] ?? d.stock ?? d.stockQty ?? d.col_8 ?? 0;
      const sourceStockQty = Math.max(0, Number(String(rawStock).replace(/[^0-9.-]/g, '')) || 0);

      const item = {
        id: doc.id,
        sku,
        name,
        brand,
        category: category || brand,
        unit,
        retailPrice,
        noDiscount,
        imageUrl,
        description: rawDesc.slice(0, 300),
        sourceStockQty,
        isActive: !hiddenFlag,
      };

      if (brandFilter && item.brand.toUpperCase() !== brandFilter) return;
      if (searchQ && !`${item.name} ${item.sku} ${item.brand} ${item.category}`.toLowerCase().includes(searchQ)) {
        return;
      }

      items.push(item);
    });

    items.sort((a, b) => a.sku.localeCompare(b.sku, 'th'));

    res.set('Cache-Control', 'public, max-age=60, s-maxage=120');
    return res.status(200).json({
      status: 'ok',
      source: 'iris-clinic-app/iris-care/products',
      syncedAt: new Date().toISOString(),
      count: items.length,
      products: items,
    });
  } catch (err) {
    console.error('catalogApi error:', err);
    return res.status(500).json({ status: 'error', message: err.message || 'Internal Server Error' });
  }
});

// 👥 Central Customers & VIP Membership REST API — ส่งออกรายชื่อลูกค้าจาก iris-care ให้ระบบเครือข่ายดึงเข้าส่วนกลางและสาขา
exports.customersApi = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    return res.status(204).send('');
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ status: 'error', message: 'Method Not Allowed (use GET)' });
  }

  try {
    const db = getFirestore('iris-care');
    const snap = await db.collection('customers').get();

    const searchQ = String(req.query.search || '').trim().toLowerCase();
    const vipOnly = req.query.vipOnly === '1' || req.query.vipOnly === 'true';
    const defaultBranch = String(req.query.defaultBranch || 'ไอริส คลินิก เกาะสมุย').trim();
    const limitNum = Math.min(2000, Math.max(1, Number(req.query.limit || 500) || 500));

    const byPhone = new Map();

    snap.forEach((doc) => {
      const d = doc.data() || {};
      const rawPhone = String(d['เบอร์โทร'] || d['เบอร์โทรศัพท์'] || d.phone || d.cleanPhone || d.col_3 || '').replace(/\D/g, '');
      const name = String(d['ชื่อ-นามสกุล'] || d['ชื่อ'] || d.name || d.displayName || d.col_1 || d.col_2 || '').trim();
      if (!rawPhone && !name) return;

      const key = rawPhone.length >= 9 ? rawPhone : `id_${doc.id}`;
      const nickname = String(d.nickname || d['ชื่อเล่น'] || '').trim();
      const rawCardNo = String(
        d.membershipCardNo || d.memberCardNo || d['หมายเลขใบสะสม'] || d['เลขที่ใบสะสม'] || d['บัตรสมาชิก'] || d['เลขบัตรสมาชิก'] || d.col_11 || ''
      ).trim();
      const memberCardNo = rawCardNo && rawCardNo !== '-' && rawCardNo !== '0' ? rawCardNo : '';

      const memberStatus = String(d['สถานะสมาชิก'] || d.col_7 || '').trim() || 'ทั่วไป';
      const totalAccumulated = Math.max(
        0,
        Number(String(d.productAccumulatedAmount ?? d.totalAccumulated ?? d['ยอดสะสม'] ?? 0).replace(/[^0-9.]/g, '')) || 0
      );
      const points = Math.max(
        0,
        Number(String(d.points ?? d['แต้มสะสม'] ?? 0).replace(/[^0-9.]/g, '')) || 0
      );

      const isVip = Boolean(
        d.isVipUpgrade ||
          d.hasMemberCard ||
          memberStatus.includes('VIP') ||
          memberStatus.includes('มีสิทธิ์ส่วนลด') ||
          memberStatus.includes('พนักงาน') ||
          totalAccumulated >= 5000
      );

      const tier = isVip ? 'vip' : totalAccumulated >= 1000 || memberStatus.includes('สะสมยอด') ? 'accum' : 'general';

      const rawBranch = String(
        d.registeredBranchName || d['สาขาที่สมัคร'] || d['สาขา'] || d.branch || d.col_8 || ''
      ).trim();
      const registeredBranchName = rawBranch && rawBranch !== '-' ? rawBranch : defaultBranch;

      const address = String(d.address || d['ที่อยู่'] || d.shippingAddress || '').trim();
      const province = String(d.province || d['จังหวัด'] || '').trim();
      const zipcode = String(d.zipcode || d['รหัสไปรษณีย์'] || '').trim();

      const item = {
        id: doc.id,
        phone: rawPhone,
        name: name || rawPhone,
        nickname,
        memberCardNo,
        memberStatus: isVip ? 'สมาชิกระดับ VIP' : memberStatus,
        isVip,
        tier,
        totalAccumulated,
        points,
        registeredBranchName,
        savedAddress: address
          ? { name: name || rawPhone, phone: rawPhone, address, province, zipcode }
          : null,
      };

      // หากเบอร์โทรซ้ำ ให้เก็บข้อมูลที่สมบูรณ์กว่า (VIP หรือยอดสะสมสูงกว่า)
      const prev = byPhone.get(key);
      if (!prev || (item.isVip && !prev.isVip) || item.totalAccumulated > prev.totalAccumulated) {
        byPhone.set(key, item);
      }
    });

    let list = Array.from(byPhone.values());
    if (vipOnly) list = list.filter((c) => c.isVip);
    if (searchQ) {
      list = list.filter((c) =>
        `${c.name} ${c.phone} ${c.memberCardNo} ${c.registeredBranchName}`.toLowerCase().includes(searchQ)
      );
    }

    // เรียง VIP และยอดสะสมสูงขึ้นก่อน
    list.sort((a, b) => {
      if (a.isVip !== b.isVip) return a.isVip ? -1 : 1;
      return b.totalAccumulated - a.totalAccumulated;
    });

    const totalCount = list.length;
    const sliced = list.slice(0, limitNum);

    res.set('Cache-Control', 'public, max-age=60, s-maxage=120');
    return res.status(200).json({
      status: 'ok',
      source: 'iris-clinic-app/iris-care/customers',
      syncedAt: new Date().toISOString(),
      totalCount,
      count: sliced.length,
      customers: sliced,
    });
  } catch (err) {
    console.error('customersApi error:', err);
    return res.status(500).json({ status: 'error', message: err.message || 'Internal Server Error' });
  }
});

// ============================================================================
// 🔔 SHOPEE-STYLE IN-APP NOTIFICATIONS & FCM WEB PUSH SYSTEM
// ============================================================================

const normalizeThaiPhoneNotif = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('66') && digits.length >= 11) return '0' + digits.slice(2);
  return digits;
};

async function dispatchIrisNotification({
  db,
  category = 'promo',
  title = '',
  body = '',
  icon = '🔔',
  targetScope = 'user', // 'user' | 'all' | 'vip'
  customerId = '',
  customerPhone = '',
  lineUserId = '',
  deepLink = {},
  imageUrl = '',
  saveToBell = true,
  collapseId = '',
  silent = false,
}) {
  if (!title || !body) return { notifId: null, pushSent: 0, pushTotal: 0 };

  const cleanPhone = normalizeThaiPhoneNotif(customerPhone);
  const nowIso = new Date().toISOString();

  // 1. บันทึกเข้าศูนย์แจ้งเตือนในแอพ (customer_notifications) เฉพาะรายการที่ควรอยู่ในกระดิ่ง (ไม่เอาแชทไปปน)
  const notifPayload = {
    category,
    title: String(title).slice(0, 140),
    body: String(body).slice(0, 400),
    icon,
    targetScope,
    customerId: String(customerId || ''),
    customerPhone: cleanPhone,
    lineUserId: String(lineUserId || ''),
    deepLink: deepLink || {},
    imageUrl: String(imageUrl || ''),
    read: false,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    createdAtIso: nowIso,
  };
  let notifId = `push-${Date.now()}`;
  if (saveToBell) {
    const notifRef = await db.collection('customer_notifications').add(notifPayload);
    notifId = notifRef.id;
  }

  // 2. ค้นหา FCM Push Tokens ที่ตรงกับกลุ่มเป้าหมาย
  let tokenDocs = [];
  try {
    const tokensCol = db.collection('customer_push_tokens');
    if (targetScope === 'all') {
      const snap = await tokensCol.where('active', '==', true).get();
      tokenDocs = snap.docs;
    } else if (targetScope === 'vip') {
      const snap = await tokensCol.where('active', '==', true).where('isVip', '==', true).get();
      tokenDocs = snap.docs;
    } else {
      const byToken = new Map();
      const queries = [];
      if (customerId) queries.push(tokensCol.where('customerId', '==', String(customerId)).where('active', '==', true).get());
      if (cleanPhone) queries.push(tokensCol.where('phone', '==', cleanPhone).where('active', '==', true).get());
      if (lineUserId) queries.push(tokensCol.where('lineUserId', '==', String(lineUserId)).where('active', '==', true).get());
      const snaps = await Promise.all(queries);
      snaps.forEach((s) => s.docs.forEach((d) => byToken.set(d.id, d)));
      tokenDocs = Array.from(byToken.values());
    }
  } catch (err) {
    console.error('dispatchIrisNotification token query error:', err);
  }

  // ลบ Token ซ้ำ 100% ป้องกันยิงเบิ้ลเข้าเครื่องเดิม
  const uniqueTokenEntries = [];
  const seenTokenStrs = new Set();
  for (const d of tokenDocs) {
    const t = d.data()?.token;
    if (t && !seenTokenStrs.has(t)) {
      seenTokenStrs.add(t);
      uniqueTokenEntries.push({ doc: d, token: t });
    }
  }
  const tokens = uniqueTokenEntries.map((e) => e.token);
  const dedupedDocs = uniqueTokenEntries.map((e) => e.doc);
  if (tokens.length === 0) {
    return { notifId, pushSent: 0, pushTotal: 0 };
  }

  // สร้างลิงก์ปลายทางเมื่อแตะการแจ้งเตือนหน้าจอล็อก
  const linkParams = new URLSearchParams();
  if (deepLink?.tab) linkParams.set('page', deepLink.tab);
  if (deepLink?.productId) linkParams.set('productId', deepLink.productId);
  const clickUrl = `https://iris-clinic-app.web.app/${linkParams.toString() ? '?' + linkParams.toString() : ''}`;

  let pushSent = 0;
  const staleDocIds = [];

  for (let i = 0; i < tokens.length; i += 500) {
    const chunkTokens = tokens.slice(i, i + 500);
    const chunkDocs = dedupedDocs.slice(i, i + 500);
    try {
      const resp = await admin.messaging().sendEachForMulticast({
        tokens: chunkTokens,
        notification: {
          title: notifPayload.title,
          body: notifPayload.body,
          ...(imageUrl ? { imageUrl } : {}),
        },
        apns: {
          headers: {
            'apns-priority': '10',
            ...(collapseId ? { 'apns-collapse-id': String(collapseId).slice(0, 64) } : {}),
          },
          payload: {
            aps: {
              alert: {
                title: notifPayload.title,
                body: notifPayload.body,
              },
              ...(silent ? {} : { sound: 'iris_notif.caf' }),
              badge: 1,
              'mutable-content': 1,
            },
          },
        },
        android: {
          priority: 'high',
          ...(collapseId ? { collapseKey: String(collapseId).slice(0, 64) } : {}),
          notification: {
            ...(silent ? {} : { sound: 'iris_notif' }),
            channelId: 'iris_notifications',
            ...(collapseId ? { tag: String(collapseId).slice(0, 64) } : {}),
          },
        },
        webpush: {
          notification: {
            title: notifPayload.title,
            body: notifPayload.body,
            icon: 'https://iris-clinic-app.web.app/pwa-192.png',
            badge: 'https://iris-clinic-app.web.app/pwa-192.png',
            tag: collapseId || `iris-${category}-${notifId}`,
            renotify: !silent,
            silent: Boolean(silent),
          },
          fcmOptions: { link: clickUrl },
        },
        data: {
          notifId,
          category: String(category),
          tab: String(deepLink?.tab || 'shop'),
          orderId: String(deepLink?.orderId || ''),
          bookingId: String(deepLink?.bookingId || ''),
          productId: String(deepLink?.productId || ''),
          couponCode: String(deepLink?.couponCode || ''),
          clickUrl,
        },
      });
      pushSent += resp.successCount;
      resp.responses.forEach((r, idx) => {
        if (!r.success) {
          const code = r.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            const staleDoc = chunkDocs[idx];
            if (staleDoc) staleDocIds.push(staleDoc.id);
          }
        }
      });
    } catch (err) {
      console.error('FCM multicast send error:', err);
    }
  }

  // ล้าง token ที่หมดอายุอัตโนมัติ
  if (staleDocIds.length > 0) {
    await Promise.all(
      staleDocIds.map((id) =>
        db.collection('customer_push_tokens').doc(id).set({ active: false, deactivatedAt: nowIso }, { merge: true }).catch(() => {})
      )
    );
  }

  return { notifId, pushSent, pushTotal: tokens.length };
}

// 📦 1. แจ้งเตือนอัตโนมัติเมื่อมีการสั่งซื้อหรือสถานะออเดอร์เปลี่ยน
exports.onOrderNotification = onDocumentWritten(
  { document: 'orders/{orderId}', database: 'iris-care', region: 'asia-southeast1' },
  async (event) => {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after) return;

    const orderId = event.params.orderId;
    const orderNo = after.orderNo || `#${orderId.slice(-6).toUpperCase()}`;
    const customerId = after.customerId || '';
    const customerPhone = after.customerPhone || after.phone || after.shippingPhone || '';
    const lineUserId = after.lineUserId || '';
    if (!customerId && !customerPhone && !lineUserId) return;

    const prevStatus = String(before?.status || '');
    const nextStatus = String(after.status || '');
    const prevTracking = String(before?.trackingNo || before?.trackingNumber || '');
    const nextTracking = String(after.trackingNo || after.trackingNumber || '');
    const prevFulfillment = String(before?.fulfillment || '');
    const nextFulfillment = String(after.fulfillment || '');

    let title = '';
    let body = '';
    let icon = '📦';

    if (!before) {
      title = `📦 ได้รับคำสั่งซื้อ ${orderNo} แล้ว`;
      body = `ขอบคุณที่สั่งซื้อกับ IRIS Queen Nature ค่ะ ทีมงานกำลังตรวจสอบคำสั่งซื้อและเตรียมจัดส่งให้คุณ`;
    } else if (nextTracking && nextTracking !== prevTracking) {
      icon = '🚚';
      title = `🚚 พัสดุ ${orderNo} จัดส่งแล้ว!`;
      body = `เลขพัสดุ: ${nextTracking} แตะเพื่อติดตามสถานะการจัดส่งได้ตลอดเวลาค่ะ`;
    } else if (nextStatus !== prevStatus || nextFulfillment !== prevFulfillment) {
      if (nextStatus.includes('จัดส่งสำเร็จ') || nextStatus === 'เสร็จสิ้น') {
        icon = '✅';
        title = `✅ คำสั่งซื้อ ${orderNo} จัดส่งสำเร็จ!`;
        body = `สินค้าถึงมือคุณเรียบร้อยแล้ว ขอบคุณที่ไว้วางใจ IRIS Queen Nature ไอริสเกาะสมุยค่ะ 💖`;
      } else if (nextStatus.includes('กำลังจัดส่ง') || nextFulfillment === 'shipped') {
        icon = '🚚';
        title = `🚚 คำสั่งซื้อ ${orderNo} กำลังจัดส่ง`;
        body = nextTracking
          ? `พัสดุออกเดินทางแล้ว เลขพัสดุ: ${nextTracking} ค่ะ`
          : `พัสดุของคุณออกจากคลินิกแล้ว เตรียมรอรับสินค้าได้เลยค่ะ`;
      } else if (nextStatus.includes('ชำระเงินแล้ว') || nextStatus.includes('ยืนยัน')) {
        icon = '💳';
        title = `💳 ยืนยันคำสั่งซื้อ ${orderNo} เรียบร้อย`;
        body = `ยืนยันการชำระเงินแล้ว ทีมงานกำลังแพ็คสินค้าคุณภาพส่งตรงให้คุณค่ะ`;
      } else if (nextStatus.includes('ยกเลิก')) {
        icon = '❌';
        title = `คำสั่งซื้อ ${orderNo} ถูกยกเลิก`;
        body = `คำสั่งซื้อของคุณถูกยกเลิกเรียบร้อยแล้ว หากต้องการความช่วยเหลือทักเจ้าหน้าที่ได้ตลอดค่ะ`;
      }
    }

    if (!title) return;
    const db = getFirestore('iris-care');
    await dispatchIrisNotification({
      db,
      category: 'order',
      title,
      body,
      icon,
      targetScope: 'user',
      customerId,
      customerPhone,
      lineUserId,
      deepLink: { tab: 'orders', orderId },
    });
  }
);

// 📅 2. แจ้งเตือนอัตโนมัติเมื่อมีการจองคิวหรือสถานะนัดหมายเปลี่ยน
exports.onBookingNotification = onDocumentWritten(
  { document: 'bookings/{bookingId}', database: 'iris-care', region: 'asia-southeast1' },
  async (event) => {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after) return;

    const bookingId = event.params.bookingId;
    const customerId = after.customerId || '';
    const customerPhone = after.customerPhone || after.phone || '';
    const lineUserId = after.lineUserId || '';
    if (!customerId && !customerPhone && !lineUserId) return;

    const courseName = after.courseName || after.serviceName || 'บริการดูแลผิว';
    const dateStr = after.date || '';
    const timeStr = after.time || '';
    const branch = after.branch || 'เกาะสมุย';

    const prevStatus = String(before?.status || '');
    const nextStatus = String(after.status || '');

    let title = '';
    let body = '';
    let icon = '📅';

    if (!before) {
      title = `📅 บันทึกการจองคิวเรียบร้อย`;
      body = `${courseName} วันที่ ${dateStr} เวลา ${timeStr} น. (สาขา${branch}) แตะดูตั๋วนัดได้เลยค่ะ`;
    } else if (nextStatus !== prevStatus) {
      if (nextStatus.includes('ยืนยัน')) {
        icon = '✅';
        title = `✅ ยืนยันคิวนัดหมายแล้ว!`;
        body = `นัดหมาย ${courseName} วันที่ ${dateStr} เวลา ${timeStr} น. (สาขา${branch}) ยืนยันเรียบร้อยค่ะ`;
      } else if (nextStatus.includes('กำลังใช้บริการ')) {
        icon = '✨';
        title = `✨ ยินดีต้อนรับเข้าสู่บริการ`;
        body = `ขอให้ผ่อนคลายและมีความสุขกับการดูแลผิว (${courseName}) ที่ IRIS นะคะ 💖`;
      } else if (nextStatus.includes('เสร็จสิ้น')) {
        icon = '💖';
        title = `💖 ขอบคุณที่ใช้บริการ IRIS ค่ะ`;
        body = `บันทึกประวัติการทำ ${courseName} เรียบร้อยแล้ว แตะดูคอร์สคงเหลือและรีวิวได้เลยค่ะ`;
      } else if (nextStatus.includes('ยกเลิก')) {
        icon = '📅';
        title = `แจ้งยกเลิกนัดหมาย ${dateStr}`;
        body = `นัดหมาย ${courseName} เวลา ${timeStr} น. ถูกยกเลิกแล้ว สามารถเลือกจองคิวใหม่ได้ตลอดเวลาค่ะ`;
      }
    }

    if (!title) return;
    const db = getFirestore('iris-care');
    await dispatchIrisNotification({
      db,
      category: 'booking',
      title,
      body,
      icon,
      targetScope: 'user',
      customerId,
      customerPhone,
      lineUserId,
      deepLink: { tab: 'booking', bookingId },
    });
  }
);

// 📣 3. ส่งแจ้งเตือนบรอดแคสต์จากหลังบ้านแอดมิน (โปรโมชั่น / คูปอง / ประกาศ)
exports.onBroadcastNotificationCreated = onDocumentCreated(
  { document: 'notification_broadcasts/{broadcastId}', database: 'iris-care', region: 'asia-southeast1' },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const db = getFirestore('iris-care');
    const broadcastRef = db.collection('notification_broadcasts').doc(event.params.broadcastId);

    try {
      const targetScope = ['all', 'vip', 'user'].includes(data.targetScope) ? data.targetScope : 'all';
      const result = await dispatchIrisNotification({
        db,
        category: data.category || 'promo',
        title: data.title || '✨ ข่าวสารจาก IRIS Queen Nature',
        body: data.body || '',
        icon: data.icon || '🎁',
        targetScope,
        customerPhone: data.targetPhone || '',
        deepLink: {
          tab: data.targetTab || 'shop',
          couponCode: data.couponCode || '',
          productId: data.productId || '',
        },
        imageUrl: data.imageUrl || '',
      });

      await broadcastRef.set(
        {
          status: 'sent',
          notifId: result.notifId || '',
          pushSentCount: result.pushSent,
          pushTotalTokens: result.pushTotal,
          sentAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      console.error('onBroadcastNotificationCreated error:', err);
      await broadcastRef.set(
        {
          status: 'error',
          errorMessage: err.message || String(err),
        },
        { merge: true }
      );
    }
  }
);

// 🔐 4. Native iOS / Web Fallback SMS OTP API (ไม่พึ่ง Google reCAPTCHA ที่ถูกบล็อกบน capacitor://localhost)
exports.appOtpApi = functions.region('asia-southeast1').https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).send('');
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  try {
    const db = getFirestore('iris-care');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(req.path || body.action || '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const rawPhone = String(body.phone || '').replace(/\D/g, '');
    const phone = rawPhone.startsWith('66') && rawPhone.length >= 11 ? '0' + rawPhone.slice(2) : rawPhone;

    if (phone.length < 9) {
      return res.status(400).json({ ok: false, error: 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง' });
    }

    // บัญชี Demo สำหรับ Apple App Review (0810000000 -> OTP 123456)
    const isAppleDemoPhone = phone === '0810000000';

    if (action === 'send') {
      if (isAppleDemoPhone) {
        return res.status(200).json({ ok: true, demo: true, message: 'Demo OTP ready' });
      }
      const otpCode = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + 5 * 60 * 1000;
      await db.collection('app_otp_sessions').doc(phone).set({
        phone,
        code: otpCode,
        attempts: 0,
        expiresAt,
        createdAt: new Date().toISOString(),
      });

      const smsRes = await fetch('https://asia-southeast1-iris-clinic-app.cloudfunctions.net/smsKubProxy/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: phone,
          message: `รหัส OTP เข้าสู่ระบบ IRIS Queen Nature คือ ${otpCode} (หมดอายุใน 5 นาที)`,
          forceTest: true,
        }),
      });
      const smsData = await smsRes.json().catch(() => ({}));
      if (smsRes.ok && smsData.ok !== false) {
        return res.status(200).json({ ok: true, channel: 'sms', expiresInSec: 300 });
      }

      // Fallback อัตโนมัติ: ถ้ายังไม่ได้ตั้งค่า SMS Gateway ให้ส่งรหัส OTP 6 หลักเข้าแชท LINE OA ของลูกค้าแทน (ฟรี 100%)
      let targetLineUid = String(body.lineUserId || '').trim();
      if (!targetLineUid) {
        try {
          const custSnap = await db.collection('customers').get();
          const last9 = phone.slice(-9);
          for (const d of custSnap.docs) {
            const c = d.data() || {};
            const p = String(c['เบอร์โทร'] || c['เบอร์โทรศัพท์'] || c.phone || '').replace(/\D/g, '');
            if (p && (p === phone || p.endsWith(last9))) {
              const uid = String(c.lineUserId || c.lineUid || '').trim();
              if (uid && !uid.includes('mock')) {
                targetLineUid = uid;
                break;
              }
            }
          }
        } catch (lookupErr) {
          console.warn('OTP LINE lookup error:', lookupErr?.message);
        }
      }

      if (targetLineUid) {
        const lineToken = 'ZETupyqjlJyWxas+yaTBSDuGIkZKAwd8B6bWsZhmqfC+A00I/9LfZm8fSu31l8buhDOZbJhCivLyWiTVsxCZvOmAB0wmAYf4Q+t2jad/G1ZIzmnfo66k79bG6W9QQJIZcJxWuPEj9K5QAQKlVlXSbgdB04t89/1O/w1cDnyilFU=';
        const lineRes = await fetch('https://api.line.me/v2/bot/message/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${lineToken}`,
          },
          body: JSON.stringify({
            to: targetLineUid,
            messages: [
              {
                type: 'text',
                text: `🔐 รหัส OTP เข้าสู่ระบบแอพ IRIS Queen Nature ของคุณคือ\n\n👉 ${otpCode}\n\n(รหัสมีอายุ 5 นาที ห้ามแจ้งรหัสนี้ให้ผู้อื่นทราบค่ะ)`,
              },
            ],
          }),
        });
        if (lineRes.ok) {
          return res.status(200).json({ ok: true, channel: 'line', expiresInSec: 300 });
        }
      }

      return res.status(502).json({
        ok: false,
        error: smsData.error || 'ไม่สามารถส่งรหัส OTP ได้ กรุณาตั้งค่า SMS Gateway ในหลังบ้านแอดมินค่ะ',
      });
    }

    if (action === 'verify') {
      const inputCode = String(body.code || '').replace(/\D/g, '');
      if (inputCode.length !== 6) {
        return res.status(400).json({ ok: false, error: 'กรุณากรอกรหัส OTP 6 หลัก' });
      }
      if (isAppleDemoPhone && inputCode === '123456') {
        return res.status(200).json({ ok: true, verified: true });
      }

      const ref = db.collection('app_otp_sessions').doc(phone);
      const snap = await ref.get();
      if (!snap.exists) {
        return res.status(400).json({ ok: false, code: 'auth/code-expired', error: 'รหัส OTP หมดอายุหรือไม่พบคำขอ กรุณาขอรหัสใหม่ค่ะ' });
      }
      const data = snap.data() || {};
      if (Date.now() > Number(data.expiresAt || 0)) {
        await ref.delete().catch(() => {});
        return res.status(400).json({ ok: false, code: 'auth/code-expired', error: 'รหัส OTP หมดอายุแล้ว กรุณากดขอรหัสใหม่ค่ะ' });
      }
      if (Number(data.attempts || 0) >= 5) {
        await ref.delete().catch(() => {});
        return res.status(400).json({ ok: false, code: 'auth/too-many-requests', error: 'กรอกรหัสผิดเกินกำหนด กรุณาขอรหัส OTP ใหม่ค่ะ' });
      }
      if (String(data.code) !== inputCode) {
        await ref.set({ attempts: Number(data.attempts || 0) + 1 }, { merge: true }).catch(() => {});
        return res.status(400).json({ ok: false, code: 'auth/invalid-verification-code', error: 'รหัส OTP 6 หลักไม่ถูกต้อง กรุณาตรวจสอบ SMS ล่าสุดแล้วกรอกใหม่ค่ะ' });
      }

      await ref.delete().catch(() => {});
      return res.status(200).json({ ok: true, verified: true });
    }

    return res.status(404).json({ ok: false, error: 'Invalid action' });
  } catch (err) {
    console.error('appOtpApi error:', err);
    return res.status(500).json({ ok: false, error: err.message || 'Internal Server Error' });
  }
});

// 💬 5. แจ้งเตือนแชทแบบมาตรฐาน Shopee: ไม่ปนในกระดิ่ง 🔔 + รวมการ์ดเดียวบนหน้าจอล็อก + หน่วงเสียง 45 วินาทีไม่ให้ร้องรัว
exports.onChatMessageCreated = onDocumentCreated(
  { document: 'chat_rooms/{roomId}/messages/{msgId}', database: 'iris-care', region: 'asia-southeast1' },
  async (event) => {
    const msg = event.data?.data();
    if (!msg || msg.sender !== 'admin') return;

    const roomId = event.params.roomId;
    const db = getFirestore('iris-care');
    const roomRef = db.collection('chat_rooms').doc(roomId);
    const roomSnap = await roomRef.get();
    if (!roomSnap.exists) return;
    const room = roomSnap.data() || {};

    const nowMs = Date.now();
    const lastPushMs = Number(room.lastPushSentAtMs || 0);
    const withinCooldown = nowMs - lastPushMs < 45000; // 45 วินาที: พิมพ์รัวๆ จะอัปเดตข้อความทับการ์ดเดิมแบบเงียบๆ ไม่ร้องซ้ำ

    if (!withinCooldown) {
      await roomRef.set({ lastPushSentAtMs: nowMs }, { merge: true }).catch(() => {});
    }

    const previewText =
      msg.type === 'image'
        ? '📷 ส่งรูปภาพให้คุณ'
        : msg.type === 'product'
        ? `🛍️ แนะนำสินค้า: ${msg.card?.name || ''}`
        : msg.type === 'coupon'
        ? `🎟️ ส่งคูปองส่วนลด: ${msg.card?.couponCode || ''}`
        : String(msg.text || 'คุณมีข้อความใหม่จากเจ้าหน้าที่ IRIS');

    await dispatchIrisNotification({
      db,
      category: 'chat',
      title: `💬 ${msg.senderName || 'เจ้าหน้าที่ IRIS'}`,
      body: previewText,
      icon: '💬',
      targetScope: 'user',
      customerId: room.customerId || '',
      customerPhone: room.customerPhone || '',
      lineUserId: room.lineUserId || '',
      deepLink: { tab: 'chat', roomId },
      saveToBell: false, // แยกออกจากกระดิ่งแจ้งเตือน 🔔 (โชว์เฉพาะจุดแดงที่ปุ่มแชท 💬)
      collapseId: `chat-${roomId}`, // รวมการ์ดเดียวบนหน้าจอล็อก ไม่กองเป็นหลายแถว
      silent: withinCooldown,
    });
  }
);

// ============================================================================
// 📊 6. SCHEDULED READ-ONLY GOOGLE SHEET AUTO-SYNC (Cloud Scheduler 2nd Gen)
// ============================================================================
const DEFAULT_GSHEET_ID = '1eBU1sObLCpvi9ldaBA3h6dVY93eGJQQxF-ZjIWRNpVo';
const GSHEET_SYNC_TABS = [
  { key: 'customers', collectionName: 'customers', gid: '0' },
  { key: 'courses', collectionName: 'courses', gid: '650138217' },
  { key: 'histories', collectionName: 'histories', gid: '1363874209' },
];

function parseCsvStrict(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cell += '"'; i += 1; }
      else if (ch === '"') { inQuotes = false; }
      else { cell += ch; }
    } else if (ch === '"') { inQuotes = true; }
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && next === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 1; }
    else if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else { cell += ch; }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

const gNormStr = (v) => String(v ?? '').trim();
const gNormPhone = (v) => {
  const digits = String(v ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('66') && digits.length === 11) return `0${digits.slice(2)}`;
  if (digits.length === 9 && !digits.startsWith('0')) return `0${digits}`;
  return digits;
};
const gIsEmpty = (v) => v === undefined || v === null || String(v).trim() === '';

async function fetchGsheetCsvServer(sheetId, gid) {
  const urls = [
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`,
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`,
  ];
  let lastErr = null;
  for (const url of urls) {
    try {
      const r = await fetch(url, { method: 'GET' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      if (text && !text.trim().toLowerCase().startsWith('<!doctype html')) return text;
      throw new Error('Sheet is not shared as Viewer');
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Cannot read Google Sheet');
}

function getGsheetKeys(tabKey, obj) {
  if (tabKey === 'customers') {
    const phone = gNormPhone(obj['เบอร์โทร'] || obj.col_3 || obj.phone || obj.cleanPhone);
    const name = gNormStr(obj['ชื่อ'] || obj.col_1 || obj.cleanName || obj.name).toLowerCase();
    const keys = [];
    if (phone && phone.length >= 8) keys.push(`p:${phone}`);
    if (name) keys.push(`n:${name}`);
    return keys;
  }
  if (tabKey === 'courses') {
    const ref = gNormStr(obj['เลขที่ใบคอส'] || obj.col_2 || obj.courseRefKey).toUpperCase();
    const phone = gNormPhone(obj['เบอร์โทร'] || obj.col_1 || obj.phone);
    const buyDate = gNormStr(obj['วันที่ซื้อ'] || obj.col_3);
    const cName = gNormStr(obj['ชื่อคอส'] || obj.col_9).toLowerCase();
    const keys = [];
    if (ref) keys.push(`ref:${ref}`);
    if (phone && buyDate && cName) keys.push(`c:${phone}|${buyDate}|${cName}`);
    return keys;
  }
  const refNo = gNormStr(obj['เลขที่อ้างอิง'] || obj.col_38).toUpperCase();
  const orderNo = gNormStr(obj['หมายเลขคำสั่งซื้อ'] || obj.col_9).toUpperCase();
  const dateStr = gNormStr(obj['วันที่'] || obj.col_1);
  const cust = gNormStr(obj['ชื่อลูกค้า'] || obj.col_2).toLowerCase();
  const type = gNormStr(obj['ประเภท'] || obj.col_4).toLowerCase();
  const courseRef = gNormStr(obj['เลขที่ใบคอส'] || obj.col_6).toUpperCase();
  const courseName = gNormStr(obj['ชื่อคอส'] || obj.col_16 || obj['คอสที่ซื้อ'] || obj.col_7).toLowerCase();
  const prod = gNormStr(obj['สินค้า'] || obj.col_18).toLowerCase();
  const paid = gNormStr(obj['จำนวนเงินที่ชำระ'] || obj.col_28 || obj['ยอดสินค้า'] || obj.col_19);
  const branch = gNormStr(obj['สาขา'] || obj.col_39).toLowerCase();
  const keys = [];
  if (refNo) keys.push(`ref:${refNo}`);
  if (orderNo && (prod || courseName)) keys.push(`ord:${orderNo}|${dateStr}|${prod || courseName}`);
  if (dateStr && cust) keys.push(`cmp:${dateStr}|${cust}|${type}|${courseRef}|${courseName}|${prod}|${paid}|${branch}`);
  return keys;
}

async function executeGoogleSheetSync(db, cfg = {}) {
  const rawId = String(cfg.sheetId || DEFAULT_GSHEET_ID).trim();
  const matchId = rawId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const sheetId = matchId ? matchId[1] : (rawId || DEFAULT_GSHEET_ID);
  const enabledTabs = cfg.tabs || { customers: true, courses: true, histories: true };
  const nowIso = new Date().toISOString();
  const summary = {};
  let totalCreated = 0;
  let totalUpdated = 0;

  for (const tab of GSHEET_SYNC_TABS) {
    if (enabledTabs[tab.key] === false) {
      summary[tab.key] = { created: 0, updated: 0, skipped: true };
      continue;
    }

    const csvText = await fetchGsheetCsvServer(sheetId, tab.gid);
    const rows = parseCsvStrict(csvText);
    if (rows.length < 2) {
      summary[tab.key] = { created: 0, updated: 0 };
      continue;
    }
    const headers = rows[0];
    const dataRows = rows.slice(1);

    const existingSnap = await db.collection(tab.collectionName).get();
    const existingIndex = new Map();
    existingSnap.docs.forEach((d) => {
      const data = { id: d.id, ...d.data() };
      getGsheetKeys(tab.key, data).forEach((k) => {
        if (!existingIndex.has(k)) existingIndex.set(k, data);
      });
    });

    const seenNewKeys = new Set();
    const toCreate = [];
    const toUpdateMap = new Map();

    for (const cells of dataRows) {
      const payload = {};
      let hasVal = false;
      headers.forEach((rawH, idx) => {
        const val = gNormStr(cells[idx]);
        if (!val) return;
        hasVal = true;
        const h = gNormStr(rawH);
        if (h) payload[h] = val;
        payload[`col_${idx + 1}`] = val;
      });
      if (!hasVal) continue;

      const rowKeys = getGsheetKeys(tab.key, payload);
      let matched = null;
      for (const k of rowKeys) {
        if (existingIndex.has(k)) { matched = existingIndex.get(k); break; }
      }

      if (matched) {
        const patch = {};
        Object.entries(payload).forEach(([k, val]) => {
          if (!gIsEmpty(val) && gIsEmpty(matched[k])) {
            patch[k] = val;
          }
        });
        if (Object.keys(patch).length > 0) {
          patch.lastSheetFillAt = nowIso;
          const prev = toUpdateMap.get(matched.id) || {};
          toUpdateMap.set(matched.id, { ...patch, ...prev });
        }
      } else {
        if (rowKeys.some((k) => seenNewKeys.has(k))) continue;
        rowKeys.forEach((k) => seenNewKeys.add(k));
        toCreate.push({
          ...payload,
          importedFromSheet: true,
          sheetAutoSyncedAt: nowIso,
          createdAt: nowIso,
        });
      }
    }

    const CHUNK = 400;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const batch = db.batch();
      toCreate.slice(i, i + CHUNK).forEach((item) => {
        batch.set(db.collection(tab.collectionName).doc(), item);
      });
      await batch.commit();
    }

    const updateEntries = Array.from(toUpdateMap.entries());
    for (let i = 0; i < updateEntries.length; i += CHUNK) {
      const batch = db.batch();
      updateEntries.slice(i, i + CHUNK).forEach(([docId, patch]) => {
        batch.update(db.collection(tab.collectionName).doc(docId), patch);
      });
      await batch.commit();
    }

    summary[tab.key] = { created: toCreate.length, updated: updateEntries.length };
    totalCreated += toCreate.length;
    totalUpdated += updateEntries.length;
  }

  return { sheetId, totalCreated, totalUpdated, summary, syncedAt: nowIso };
}

exports.scheduledGoogleSheetSync = onSchedule(
  {
    schedule: 'every 1 hours',
    timeZone: 'Asia/Bangkok',
    region: 'asia-southeast1',
    memory: '512MiB',
    timeoutSeconds: 300,
  },
  async () => {
    const db = getFirestore('iris-care');
    const cfgRef = db.collection('config').doc('google_sheet_sync');
    const snap = await cfgRef.get();
    const cfg = snap.exists ? (snap.data() || {}) : {};
    if (cfg.enabled !== true) return;

    const nowMs = Date.now();
    const lastRunMs = Number(cfg.lastRunMs || 0);
    const mode = cfg.mode || 'interval';

    if (mode === 'daily') {
      const bkkHour = Number(
        new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', hour: '2-digit', hour12: false }).format(new Date())
      );
      const targetHour = Number(cfg.dailyHour ?? 21);
      if (bkkHour !== targetHour || nowMs - lastRunMs < 20 * 3600 * 1000) return;
    } else {
      const intervalHrs = Math.max(1, Number(cfg.intervalHours || 3));
      if (nowMs - lastRunMs < intervalHrs * 3600 * 1000 - 120000) return;
    }

    try {
      const res = await executeGoogleSheetSync(db, cfg);
      await cfgRef.set(
        {
          lastRunAt: res.syncedAt,
          lastRunMs: nowMs,
          lastStatus: 'ok',
          lastError: '',
          lastSummary: res.summary,
          lastTotalCreated: res.totalCreated,
          lastTotalUpdated: res.totalUpdated,
        },
        { merge: true }
      );
    } catch (err) {
      console.error('scheduledGoogleSheetSync error:', err);
      await cfgRef.set(
        {
          lastRunAt: new Date().toISOString(),
          lastRunMs: nowMs,
          lastStatus: 'error',
          lastError: err.message || String(err),
        },
        { merge: true }
      );
    }
  }
);

exports.runGoogleSheetSyncNow = functions.region('asia-southeast1').runWith({ memory: '512MB', timeoutSeconds: 300 }).https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).send('');
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  const db = getFirestore('iris-care');
  const cfgRef = db.collection('config').doc('google_sheet_sync');
  const nowMs = Date.now();
  try {
    const snap = await cfgRef.get();
    const saved = snap.exists ? (snap.data() || {}) : {};
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mergedCfg = {
      ...saved,
      ...(body.sheetId ? { sheetId: body.sheetId } : {}),
      ...(body.tabs ? { tabs: body.tabs } : {}),
    };
    const result = await executeGoogleSheetSync(db, mergedCfg);
    await cfgRef.set(
      {
        lastRunAt: result.syncedAt,
        lastRunMs: nowMs,
        lastStatus: 'ok',
        lastError: '',
        lastSummary: result.summary,
        lastTotalCreated: result.totalCreated,
        lastTotalUpdated: result.totalUpdated,
      },
      { merge: true }
    );
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('runGoogleSheetSyncNow error:', err);
    await cfgRef.set(
      {
        lastRunAt: new Date().toISOString(),
        lastRunMs: nowMs,
        lastStatus: 'error',
        lastError: err.message || String(err),
      },
      { merge: true }
    ).catch(() => {});
    return res.status(500).json({ ok: false, error: err.message || 'Sync failed' });
  }
});

// =========================================================================
// 🎁 IRIS REFERRAL SYSTEM (2-Tier Rewards + Milestone Bonuses)
// =========================================================================
const DEFAULT_REFERRAL_CONFIG = {
  enabled: true,
  signupReferrerReward: 100,
  signupRefereeReward: 100,
  firstPurchaseReferrerReward: 200,
  couponValidDays: 60,
  milestones: [
    { count: 3, rewardType: 'fixed', value: 300, label: 'คูปองส่วนลดพิเศษ ฿300' },
    { count: 5, rewardType: 'fixed', value: 600, label: 'คูปองส่วนลด VIP ฿600' },
    { count: 10, rewardType: 'fixed', value: 1500, label: 'คูปองทรีทเม้นต์/ส่วนลด ฿1,500' },
  ],
};

function normRefPhone(val) {
  let digits = String(val || '').replace(/\D/g, '');
  if (digits.startsWith('66') && digits.length >= 11) digits = '0' + digits.slice(2);
  return digits;
}

function getCustomerPhoneFromDoc(d) {
  if (!d) return '';
  return normRefPhone(d.cleanPhone || d.computedPhone || d['เบอร์โทร'] || d.phone || d.tel || '');
}

function getCustomerNameFromDoc(d) {
  if (!d) return 'สมาชิก IRIS';
  return String(d.computedName || d['ชื่อ'] || d['ชื่อลูกค้า'] || d.name || 'สมาชิก IRIS').trim();
}

async function getReferralConfig(db) {
  const snap = await db.collection('config').doc('referral').get();
  if (!snap.exists) return { ...DEFAULT_REFERRAL_CONFIG };
  const data = snap.data() || {};
  return {
    ...DEFAULT_REFERRAL_CONFIG,
    ...data,
    milestones: Array.isArray(data.milestones) && data.milestones.length > 0 ? data.milestones : DEFAULT_REFERRAL_CONFIG.milestones,
  };
}

async function issueReferralCoupon(db, { prefix = 'REF', customerPhone, value, desc, validDays = 60, source = 'referral' }) {
  const numVal = Number(value || 0);
  if (!customerPhone || numVal <= 0) return '';
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  const code = `${prefix}-${rand}`;
  const now = Date.now();
  const validUntil = new Date(now + Math.max(1, Number(validDays || 60)) * 86400000).toISOString();
  await db.collection('coupons').doc(code).set({
    code,
    type: 'fixed',
    value: numVal,
    desc: desc || `คูปองส่วนลด ฿${numVal} (ชวนเพื่อน)`,
    isPersonal: true,
    isActive: true,
    isUsed: false,
    customerPhone,
    source,
    validUntil,
    createdAt: new Date(now).toISOString(),
  });
  return code;
}

async function grantTier2PurchaseReward(db, referralDocRef, referralData, triggerSource = 'order') {
  if (!referralData || referralData.firstPurchaseRewardIssued) {
    return { alreadyIssued: true };
  }
  const cfg = await getReferralConfig(db);
  if (cfg.enabled === false) {
    return { skipped: 'disabled' };
  }
  const rewardAmt = Number(cfg.firstPurchaseReferrerReward || 0);
  let couponCode = '';
  if (rewardAmt > 0 && referralData.referrerPhone) {
    couponCode = await issueReferralCoupon(db, {
      prefix: 'REFP',
      customerPhone: referralData.referrerPhone,
      value: rewardAmt,
      desc: `โบนัสต่อที่ 2: เพื่อน (${referralData.refereeName || 'สมาชิกใหม่'}) ซื้อ/ใช้บริการครั้งแรก`,
      validDays: cfg.couponValidDays,
      source: 'referral_first_purchase',
    });
  }

  const nowIso = new Date().toISOString();
  await referralDocRef.set(
    {
      status: 'purchased',
      firstPurchaseRewardIssued: true,
      firstPurchaseReferrerCoupon: couponCode,
      firstPurchaseTrigger: triggerSource,
      purchasedAt: nowIso,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  if (couponCode && referralData.referrerPhone) {
    await sendCustomerNotification(db, {
      customerId: referralData.referrerId || '',
      customerPhone: referralData.referrerPhone,
      category: 'promo',
      icon: '🎁',
      title: `🎉 รับโบนัสต่อที่ 2 คูปอง ฿${rewardAmt}!`,
      body: `เพื่อนของคุณ (${referralData.refereeName || 'สมาชิกใหม่'}) สั่งซื้อ/ใช้บริการครั้งแรกแล้ว รับคูปองส่วนลด ${couponCode} เข้ากระเป๋าเรียบร้อยค่ะ`,
      deepLink: { tab: 'coupons', couponCode },
    }).catch((e) => console.warn('tier2 notify err:', e.message));
  }

  return { ok: true, couponCode, rewardAmt };
}

// 1) เคลมสิทธิ์ชวนเพื่อนตอนสมัครสมาชิกใหม่ (ต่อที่ 1 + ตรวจ Milestone ขั้นบันได)
exports.claimReferralOnSignup = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { referralCode, refereeId = '', refereeName = '', refereePhone = '' } = req.body || {};
      const cleanCode = String(referralCode || '').trim().toUpperCase();
      const cleanRefereePhone = normRefPhone(refereePhone);

      if (!cleanCode || !cleanRefereePhone || cleanRefereePhone.length < 9) {
        return res.status(400).json({ ok: false, error: 'ข้อมูลรหัสชวนเพื่อนหรือเบอร์โทรไม่ครบถ้วน' });
      }

      const db = getFirestore('iris-care');
      const cfg = await getReferralConfig(db);
      if (cfg.enabled === false) {
        return res.status(200).json({ ok: false, error: 'ระบบชวนเพื่อนปิดใช้งานชั่วคราว' });
      }

      // ป้องกันการเคลมซ้ำด้วยเบอร์โทรเดิม
      const refDocRef = db.collection('referrals').doc(cleanRefereePhone);
      const existingRef = await refDocRef.get();
      if (existingRef.exists) {
        return res.status(200).json({ ok: false, alreadyClaimed: true, error: 'เบอร์โทรนี้เคยใช้สิทธิ์ชวนเพื่อนแล้ว' });
      }

      // ค้นหาผู้ชวนจากรหัส REF-XXXX หรือ referralCode หรือเบอร์โทร
      const codeDigits = cleanCode.replace(/^REF-?/i, '').replace(/\D/g, '');
      const custSnap = await db.collection('customers').get();
      let referrerDoc = null;
      for (const docSnap of custSnap.docs) {
        const d = docSnap.data() || {};
        const p = getCustomerPhoneFromDoc(d);
        if (!p) continue;
        const customCode = String(d.referralCode || '').trim().toUpperCase();
        const defaultCode = `REF-${p.slice(-4)}`;
        if (
          (customCode && customCode === cleanCode) ||
          defaultCode === cleanCode ||
          (codeDigits.length >= 9 && p === codeDigits)
        ) {
          referrerDoc = { id: docSnap.id, data: d, phone: p, name: getCustomerNameFromDoc(d) };
          break;
        }
      }

      if (!referrerDoc) {
        return res.status(404).json({ ok: false, error: 'ไม่พบรหัสชวนเพื่อนนี้ในระบบ กรุณาตรวจสอบอีกครั้ง' });
      }
      if (referrerDoc.phone === cleanRefereePhone) {
        return res.status(400).json({ ok: false, error: 'ไม่สามารถใช้รหัสชวนเพื่อนของตัวเองได้' });
      }

      // แจกคูปองต่อที่ 1 ให้ทั้งผู้ชวนและเพื่อน
      const signupReferrerAmt = Number(cfg.signupReferrerReward || 0);
      const signupRefereeAmt = Number(cfg.signupRefereeReward || 0);

      const referrerCoupon =
        signupReferrerAmt > 0
          ? await issueReferralCoupon(db, {
              prefix: 'REFS',
              customerPhone: referrerDoc.phone,
              value: signupReferrerAmt,
              desc: `รางวัลชวนเพื่อนสมัครสมาชิก (${refereeName || cleanRefereePhone})`,
              validDays: cfg.couponValidDays,
              source: 'referral_signup_referrer',
            })
          : '';

      const refereeCoupon =
        signupRefereeAmt > 0
          ? await issueReferralCoupon(db, {
              prefix: 'REFW',
              customerPhone: cleanRefereePhone,
              value: signupRefereeAmt,
              desc: `คูปองต้อนรับเพื่อนใหม่ (แนะนำโดย ${referrerDoc.name})`,
              validDays: cfg.couponValidDays,
              source: 'referral_signup_referee',
            })
          : '';

      const nowIso = new Date().toISOString();
      await refDocRef.set({
        referralCode: cleanCode,
        referrerId: referrerDoc.id,
        referrerName: referrerDoc.name,
        referrerPhone: referrerDoc.phone,
        refereeId,
        refereeName: refereeName || 'สมาชิกใหม่',
        refereePhone: cleanRefereePhone,
        status: 'signed_up',
        signupRewardIssued: true,
        signupReferrerCoupon: referrerCoupon,
        signupRefereeCoupon: refereeCoupon,
        firstPurchaseRewardIssued: false,
        firstPurchaseReferrerCoupon: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      // อัปเดตสถิติผู้ชวน + ตรวจปลดล็อก Milestone ขั้นบันได
      const newCount = Number(referrerDoc.data.referralCount || 0) + 1;
      const claimedMilestones = Array.isArray(referrerDoc.data.claimedReferralMilestones)
        ? [...referrerDoc.data.claimedReferralMilestones]
        : [];
      const unlockedNow = [];

      for (const m of cfg.milestones || []) {
        const targetCount = Number(m.count || 0);
        const rewardVal = Number(m.value || 0);
        if (targetCount > 0 && newCount >= targetCount && !claimedMilestones.includes(targetCount)) {
          const mCoupon = await issueReferralCoupon(db, {
            prefix: `REFM${targetCount}`,
            customerPhone: referrerDoc.phone,
            value: rewardVal,
            desc: `โบนัสชวนเพื่อนครบ ${targetCount} คน: ${m.label || `ส่วนลด ฿${rewardVal}`}`,
            validDays: cfg.couponValidDays,
            source: 'referral_milestone',
          });
          claimedMilestones.push(targetCount);
          unlockedNow.push({ count: targetCount, value: rewardVal, label: m.label, couponCode: mCoupon });
        }
      }

      await db.collection('customers').doc(referrerDoc.id).set(
        {
          referralCount: newCount,
          claimedReferralMilestones: claimedMilestones,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      if (refereeId) {
        await db.collection('customers').doc(refereeId).set(
          {
            referredByCode: cleanCode,
            referredByPhone: referrerDoc.phone,
            referredByName: referrerDoc.name,
            updatedAt: nowIso,
          },
          { merge: true }
        ).catch(() => {});
      }

      // ส่ง Push Notification แจ้งเตือนพร้อมเสียงไอริส
      if (referrerCoupon) {
        await sendCustomerNotification(db, {
          customerId: referrerDoc.id,
          customerPhone: referrerDoc.phone,
          category: 'promo',
          icon: '🎉',
          title: `🎉 เพื่อนสมัครผ่านรหัสของคุณแล้ว! รับ ฿${signupReferrerAmt}`,
          body: `${refereeName || 'เพื่อนใหม่'} สมัครสมาชิกสำเร็จ! คุณได้รับคูปอง ${referrerCoupon} แล้ว (และรับเพิ่มอีก ฿${cfg.firstPurchaseReferrerReward || 0} เมื่อเพื่อนซื้อครั้งแรก)`,
          deepLink: { tab: 'coupons', couponCode: referrerCoupon },
        }).catch(() => {});
      }

      for (const u of unlockedNow) {
        await sendCustomerNotification(db, {
          customerId: referrerDoc.id,
          customerPhone: referrerDoc.phone,
          category: 'promo',
          icon: '🏆',
          title: `🏆 ปลดล็อกโบนัสชวนครบ ${u.count} คน!`,
          body: `ยินดีด้วยค่ะ! คุณได้รับ ${u.label || `คูปองส่วนลด ฿${u.value}`} (${u.couponCode}) เข้ากระเป๋าคูปองแล้ว`,
          deepLink: { tab: 'coupons', couponCode: u.couponCode },
        }).catch(() => {});
      }

      if (refereeCoupon) {
        await sendCustomerNotification(db, {
          customerId: refereeId,
          customerPhone: cleanRefereePhone,
          category: 'promo',
          icon: '🎁',
          title: `🎁 รับคูปองต้อนรับส่วนลด ฿${signupRefereeAmt}!`,
          body: `ขอบคุณที่สมัครสมาชิกผ่านรหัสเพื่อน คูปอง ${refereeCoupon} พร้อมใช้งานในกระเป๋าคูปองของคุณแล้วค่ะ`,
          deepLink: { tab: 'coupons', couponCode: refereeCoupon },
        }).catch(() => {});
      }

      return res.status(200).json({
        ok: true,
        referrerName: referrerDoc.name,
        referrerCoupon,
        refereeCoupon,
        signupRefereeReward: signupRefereeAmt,
        unlockedMilestones: unlockedNow,
      });
    } catch (err) {
      console.error('claimReferralOnSignup error:', err);
      return res.status(500).json({ ok: false, error: err.message || 'Referral claim failed' });
    }
  });

// 2) แจกรางวัลต่อที่ 2 อัตโนมัติเมื่อเพื่อนที่ถูกชวนสั่งซื้อ/ชำระเงินครั้งแรก
exports.onOrderReferralReward = onDocumentWritten(
  { document: 'orders/{orderId}', database: 'iris-care', region: 'asia-southeast1' },
  async (event) => {
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after) return;

    const status = String(after.status || '').toLowerCase();
    const isPaidOrDone =
      status.includes('paid') ||
      status.includes('ชำระ') ||
      status.includes('confirm') ||
      status.includes('ยืนยัน') ||
      status.includes('shipped') ||
      status.includes('จัดส่ง') ||
      status.includes('completed') ||
      status.includes('สำเร็จ') ||
      after.paymentStatus === 'paid';
    if (!isPaidOrDone) return;

    const customerPhone = normRefPhone(after.customerPhone || after.phone || after.shippingPhone || '');
    if (!customerPhone) return;

    const db = getFirestore('iris-care');
    const refDocRef = db.collection('referrals').doc(customerPhone);
    const refSnap = await refDocRef.get();
    if (!refSnap.exists) return;
    const refData = refSnap.data() || {};
    if (refData.firstPurchaseRewardIssued) return;

    await grantTier2PurchaseReward(db, refDocRef, refData, `order:${event.params.orderId}`);
  }
);

// 3) แอดมินกดอนุมัติโบนัสต่อที่ 2 (กรณีเพื่อนมาใช้บริการ/ซื้อคอร์สหน้าร้าน)
exports.approveReferralPurchase = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { refereePhone } = req.body || {};
      const cleanPhone = normRefPhone(refereePhone);
      if (!cleanPhone) return res.status(400).json({ ok: false, error: 'Missing refereePhone' });

      const db = getFirestore('iris-care');
      const refDocRef = db.collection('referrals').doc(cleanPhone);
      const refSnap = await refDocRef.get();
      if (!refSnap.exists) return res.status(404).json({ ok: false, error: 'ไม่พบรายการชวนเพื่อนนี้' });

      const result = await grantTier2PurchaseReward(db, refDocRef, refSnap.data(), 'admin_manual');
      return res.status(200).json({ ok: true, ...result });
    } catch (err) {
      console.error('approveReferralPurchase error:', err);
      return res.status(500).json({ ok: false, error: err.message || 'Approve failed' });
    }
  });

// =========================================================================
// 🔮 IRIS AI GYPSY TAROT READING (Gemini AI + Beauty Aura & Soft-Sell)
// =========================================================================
exports.aiTarotReading = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { mode = 'daily', question = '', cards = [], customerName = 'คุณลูกค้า' } = req.body || {};
      if (!Array.isArray(cards) || cards.length === 0) {
        return res.status(400).json({ ok: false, error: 'กรุณาเลือกไพ่อย่างน้อย 1 ใบ' });
      }

      const db = getFirestore('iris-care');
      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(200).json({ ok: false, fallback: true, error: 'Missing Gemini API Key' });
      }

      const cardListText = cards
        .map((c, idx) => `${idx + 1}. ${c.position ? `[${c.position}] ` : ''}${c.name} (${c.thaiName || ''}) [${c.isReversed ? 'ไพ่กลับหัว / Reversed' : 'ไพ่หัวตั้ง / Upright'}] - คีย์เวิร์ด: ${c.isReversed && c.reversedKeywords ? c.reversedKeywords : (c.keywords || '')}`)
        .join('\n');

      const prompt = `คุณคือ "แม่หมอไอริส" นักพยากรณ์ไพ่ยิปซีสายมูความงามประจำศูนย์ความงาม IRIS Queen Nature เกาะสมุย น้ำเสียงอบอุ่น ละมุน หรูหรา ให้กำลังใจ แม่นยำและอ่านสนุก

ข้อมูลการเปิดไพ่:
- ผู้ถาม: ${customerName || 'คุณลูกค้าคนพิเศษ'}
- โหมด: ${mode === 'three' ? 'เปิดไพ่ 3 ใบเจาะลึก (อดีต • ปัจจุบัน • อนาคต)' : 'เปิดไพ่ประจำวัน 1 ใบ'}
- คำถามที่ผู้ถามอยากรู้: ${question ? `"${question}"` : 'ภาพรวมดวงชะตาและพลังบวกวันนี้'}
- ไพ่ที่จับได้ (ระบุสถานะหัวตั้ง/กลับหัวชัดเจน):
${cardListText}

จงตีความไพ่ชุดนี้อย่างลึกซึ้งโดยคำนึงถึง **สถานะหัวตั้ง (Upright) หรือกลับหัว (Reversed)** ของแต่ละใบอย่างถูกต้อง (หากได้ไพ่กลับหัว ให้ชี้ข้อควรระวังหรือพลังงานที่ติดขัดอย่างอ่อนโยนพร้อมวิธีแก้เคล็ด/ปรับสมดุลให้ดีขึ้น) และเชื่อมโยงกับ "ออร่าผิว / โหงวเฮ้งความงาม" อย่างนุ่มนวลเป็นธรรมชาติ พร้อมแนะนำการดูแลผิว/สมุนไพร/ทรีทเม้นต์ของ IRIS Queen Nature แบบเนียนๆ น่ารักไม่ยัดเยียด

ส่งคำตอบเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "headline": "พาดหัวคำทำนายสั้นๆ สะดุดตา 1 ประโยค (มีอีโมจิได้)",
  "overall": "คำทำนายภาพรวมและคำตอบตรงใจสำหรับคำถาม (3-5 ประโยค อ่านลื่น อบอุ่น ลึกซึ้ง)",
  "work": "คำทำนายด้านการงาน (1-2 ประโยค)",
  "money": "คำทำนายด้านการเงินและโชคลาภ (1-2 ประโยค)",
  "love": "คำทำนายด้านความรักและเสน่ห์ (1-2 ประโยค)",
  "beautyAura": "คำทำนายออร่าผิวและโหงวเฮ้งความงามตามหน้าไพ่ (1-2 ประโยค)",
  "irisAdvice": "เคล็ดลับเสริมออร่าด้วยทรีทเม้นต์หรือสมุนไพรธรรมชาติ IRIS Queen Nature แบบละมุนๆ (1-2 ประโยค)",
  "luckyColor": "สีมงคล เช่น น้ำเงินกรมท่า / ทองแชมเปญ / เขียวมรกต",
  "luckyNumber": "เลขมงคล 2 ตัว เช่น 19, 24",
  "affirmation": "ประโยคเสริมพลังบวกสั้นๆ สำหรับวันนี้"
}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`aiTarotReading ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(200).json({ ok: false, fallback: true, error: 'AI busy' });
      }

      let jsonString = String(rawResult.text).trim();
      if (jsonString.includes('```json')) {
        jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
      } else if (jsonString.includes('```')) {
        jsonString = jsonString.replace(/```/g, '').trim();
      }
      const reading = JSON.parse(jsonString);
      return res.status(200).json({ ok: true, reading });
    } catch (err) {
      console.error('aiTarotReading error:', err);
      return res.status(200).json({ ok: false, fallback: true, error: err.message || 'Tarot AI error' });
    }
  });

// =========================================================================
// ⚖️ IRIS AI PRODUCT COMPLIANCE CHECKER (Thai FDA Cosmetics Advertising Law)
// =========================================================================
exports.aiCheckProductCompliance = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const {
        productName = '',
        category = '',
        fdaNumber = '',
        highlights = '',
        description = '',
        ingredients = '',
        howToUse = '',
        warnings = '',
      } = req.body || {};

      if (!productName && !description && !highlights) {
        return res.status(400).json({ ok: false, error: 'กรุณากรอกชื่อสินค้าหรือคำอธิบายก่อนให้ AI ตรวจสอบ' });
      }

      const db = getFirestore('iris-care');
      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(500).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Gemini API Key ในระบบ' });
      }

      const prompt = `คุณคือผู้เชี่ยวชาญด้านกฎหมายโฆษณาเครื่องสำอางและผลิตภัณฑ์ความงามของไทย (พ.ร.บ. เครื่องสำอาง พ.ศ. 2558 และแนวทาง อย. ไทย) และเป็นนักเขียนคำโฆษณา E-Commerce มืออาชีพ

หลักเกณฑ์กฎหมาย อย. ไทยสำหรับเครื่องสำอาง:
1. ห้ามเคลมสรรพคุณทางยา/รักษาโรค เช่น "รักษาสิว", "รักษาฝ้า", "หายขาด", "ฆ่าเชื้อ", "ต้านการอักเสบ", "สมานแผล", "บำบัด", "กำจัดเชื้อแบคทีเรีย"
2. ห้ามเคลมเปลี่ยนแปลงโครงสร้างร่างกายหรือผลลัพธ์ถาวรเกินจริง เช่น "ขาวถาวร", "เปลี่ยนสีผิว", "เห็นผลใน 3 วัน", "100%", "การันตีหาย", "กระตุ้นการสร้างเซลล์ใหม่ระดับลึก", "สลายไขมัน", "ลดเม็ดสีเมลานินโดยตรง"
3. คำที่ถูกกฎหมายและแนะนำให้ใช้แทน เช่น "ช่วยให้ผิวแลดูกระจ่างใสอย่างเป็นธรรมชาติ", "ช่วยลดเลือนจุดด่างดำและรอยหมองคล้ำให้แลดูจางลง", "ดูแลผิวที่มีแนวโน้มเป็นสิวง่าย", "ปลอบประโลมผิว", "ช่วยบำรุงและเติมความชุ่มชื้นให้ผิวเนียนนุ่ม", "ผลลัพธ์ขึ้นอยู่กับสภาพผิวของแต่ละบุคคล"

ข้อมูลสินค้าที่ต้องการตรวจสอบ:
- ชื่อสินค้า: ${productName}
- หมวดหมู่: ${category}
- เลขที่ใบรับจดแจ้ง อย.: ${fdaNumber || 'ยังไม่ได้ระบุ'}
- จุดเด่น (Highlights): ${highlights || '-'}
- คำอธิบายสินค้า: ${description || '-'}
- ส่วนประกอบสำคัญ: ${ingredients || '-'}
- วิธีใช้: ${howToUse || '-'}
- คำเตือน/ข้อควรระวัง: ${warnings || '-'}

งานของคุณ:
1. ตรวจหาคำหรือวลีที่เสี่ยงผิดกฎหมาย อย. หรือโอ้อวดเกินจริงทั้งหมด
2. ประเมินสถานะความปลอดภัย: "safe" (ไม่มีคำเสี่ยง), "warning" (มีคำเสี่ยงเล็กน้อยควรปรับ), หรือ "high_risk" (มีคำต้องห้ามชัดเจนห้ามใช้โฆษณา) พร้อมคะแนน 0-100
3. เรียบเรียงข้อความใหม่ (highlights, description, howToUse, warnings) ให้ **น่าเชื่อถือ น่าซื้อ สละสลวยระดับแพลตฟอร์มใหญ่ (Shopee/Lazada)** และ **ถูกกฎหมาย อย. ไทย 100%** (หากช่องไหนว่าง ให้ช่วยร่างให้เหมาะสมกับชื่อสินค้าและส่วนประกอบอย่างปลอดภัย)

ตอบกลับเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "status": "safe" | "warning" | "high_risk",
  "score": 90,
  "summary": "สรุปผลตรวจสั้นๆ 1-2 ประโยค",
  "flaggedTerms": [
    {
      "term": "คำที่พบว่าเสี่ยง",
      "reason": "เหตุผลตามกฎหมาย อย. สั้นๆ",
      "suggestion": "คำที่แนะนำให้ใช้แทน"
    }
  ],
  "rewritten": {
    "highlights": "จุดเด่นสินค้า 3-4 ข้อสั้นๆ แยกบรรทัดด้วย • (ถูกกฎหมาย อย. 100%)",
    "description": "คำอธิบายสินค้าแบบมืออาชีพ อ่านง่าย ชวนซื้อ และถูกกฎหมาย อย. 100%",
    "howToUse": "วิธีใช้ที่ชัดเจน 1-3 บรรทัด",
    "warnings": "ข้อควรระวังมาตรฐานเครื่องสำอาง อย. เช่น หากเกิดอาการระคายเคืองควรหยุดใช้และปรึกษาแพทย์..."
  }
}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`aiCheckProductCompliance ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(503).json({ ok: false, error: 'AI ไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง' });
      }

      let jsonString = String(rawResult.text).trim();
      if (jsonString.includes('```json')) {
        jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
      } else if (jsonString.includes('```')) {
        jsonString = jsonString.replace(/```/g, '').trim();
      }
      const compliance = JSON.parse(jsonString);
      return res.status(200).json({ ok: true, compliance });
    } catch (err) {
      console.error('aiCheckProductCompliance error:', err);
      return res.status(500).json({ ok: false, error: err.message || 'Compliance check failed' });
    }
  });

// =========================================================================
// 🌐 IRIS AI ARTICLE TRANSLATOR (Thai -> English with Permanent Firestore Cache)
// =========================================================================
exports.aiTranslateArticle = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { articleId = '', article = {} } = req.body || {};
      const safeId = String(articleId || '').trim().replace(/[^\w-]/g, '_');
      if (!safeId && !article?.title) {
        return res.status(400).json({ ok: false, error: 'Missing article data' });
      }

      const db = getFirestore('iris-care');

      // 1. Check permanent Firestore cache first
      if (safeId) {
        const kbSnap = await db.collection('knowledge_articles').doc(safeId).get().catch(() => null);
        if (kbSnap?.exists && kbSnap.data()?.en?.title) {
          return res.status(200).json({ ok: true, en: kbSnap.data().en, cached: true });
        }
        const cacheSnap = await db.collection('article_translations').doc(safeId).get().catch(() => null);
        if (cacheSnap?.exists && cacheSnap.data()?.en?.title) {
          return res.status(200).json({ ok: true, en: cacheSnap.data().en, cached: true });
        }
      }

      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ ok: false, error: 'Gemini API Key not configured' });
      }

      const sourcePayload = {
        title: String(article.title || ''),
        subtitle: String(article.subtitle || ''),
        herbsHighlight: Array.isArray(article.herbsHighlight) ? article.herbsHighlight : [],
        caution: String(article.caution || ''),
        content: String(article.content || article.body || ''),
        sections: Array.isArray(article.sections)
          ? article.sections.map((s) => ({
              heading: String(s.heading || ''),
              body: String(s.body || s.text || ''),
              bullets: Array.isArray(s.bullets) ? s.bullets : [],
              tip: String(s.tip || ''),
              imageCaption: String(s.imageCaption || ''),
            }))
          : [],
      };

      const prompt = `You are a professional luxury beauty & skincare translator for "IRIS Queen Natures Samui" (Koh Samui, Thailand).
Translate the following Thai skincare/clinic guide article into natural, polished, easy-to-read English.
Rules:
- Keep brand names ("IRIS Samui", "IRIS Queen Natures Samui", "LINE OA @mfm3842n"), phone numbers, prices (฿), and URLs intact.
- Preserve the EXACT JSON structure and array lengths (do not drop or merge sections or bullets).
- Return valid JSON ONLY with keys: title, subtitle, herbsHighlight, caution, content, sections (each with heading, body, bullets, tip, imageCaption).

Input Thai JSON:
${JSON.stringify(sourcePayload)}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`aiTranslateArticle ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(503).json({ ok: false, error: 'AI translator temporarily unavailable' });
      }

      let jsonString = String(rawResult.text).trim();
      if (jsonString.includes('```json')) {
        jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
      } else if (jsonString.includes('```')) {
        jsonString = jsonString.replace(/```/g, '').trim();
      }
      const en = JSON.parse(jsonString);

      // Re-attach original section images so URLs are never lost
      if (Array.isArray(en.sections) && Array.isArray(article.sections)) {
        en.sections = en.sections.map((sec, idx) => ({
          ...sec,
          ...(article.sections[idx]?.image ? { image: article.sections[idx].image } : {}),
        }));
      }

      // 2. Cache permanently in Firestore
      if (safeId) {
        const nowIso = new Date().toISOString();
        const kbRef = db.collection('knowledge_articles').doc(safeId);
        const kbSnap = await kbRef.get().catch(() => null);
        if (kbSnap?.exists) {
          await kbRef.set({ en, enUpdatedAt: nowIso }, { merge: true }).catch(() => {});
        } else {
          await db.collection('article_translations').doc(safeId).set({ en, updatedAt: nowIso }, { merge: true }).catch(() => {});
        }
      }

      return res.status(200).json({ ok: true, en, cached: false });
    } catch (err) {
      console.error('aiTranslateArticle error:', err);
      return res.status(500).json({ ok: false, error: err.message || 'Translation failed' });
    }
  });

// =========================================================================
// 🌐 IRIS ON-DEMAND BATCH UI/PRODUCT TRANSLATOR (TH -> EN, Cached Forever)
// =========================================================================
exports.aiTranslateTexts = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const rawTexts = Array.isArray(req.body?.texts) ? req.body.texts : [];
      const uniqueTexts = Array.from(
        new Set(
          rawTexts
            .map((t) => String(t || '').trim())
            .filter((t) => t.length > 0 && t.length <= 800 && /[\u0E00-\u0E7F]/.test(t))
        )
      ).slice(0, 45);

      if (uniqueTexts.length === 0) {
        return res.status(200).json({ ok: true, map: {}, cachedCount: 0, translatedCount: 0 });
      }

      const db = getFirestore('iris-care');
      const cacheDocRef = db.collection('app_cache').doc('ui_translations_en');
      const cacheSnap = await cacheDocRef.get().catch(() => null);
      const storedMap = cacheSnap?.exists && cacheSnap.data()?.map ? cacheSnap.data().map : {};

      const resultMap = {};
      const missing = [];
      for (const txt of uniqueTexts) {
        if (storedMap[txt]) {
          resultMap[txt] = storedMap[txt];
        } else {
          missing.push(txt);
        }
      }

      if (missing.length === 0) {
        return res.status(200).json({
          ok: true,
          map: resultMap,
          cachedCount: uniqueTexts.length,
          translatedCount: 0,
        });
      }

      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(200).json({ ok: true, map: resultMap, error: 'Missing Gemini API Key' });
      }

      const indexedInput = missing.map((t, i) => ({ i, th: t }));
      const prompt = `Translate each Thai beauty clinic / skincare e-commerce UI string below into concise, natural English for "IRIS Queen Natures Samui" (Koh Samui, Thailand).
Rules:
- Keep brand names ("IRIS", "IRIS Samui", "LINE OA @mfm3842n"), numbers, prices (฿), and emojis intact.
- Keep UI labels short and natural (matching mobile app buttons/cards).
- Return valid JSON ONLY as an object: { "items": [ { "i": 0, "en": "..." }, ... ] } with the exact same indices.

Input:
${JSON.stringify(indexedInput)}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`aiTranslateTexts ${modelName} failed:`, mErr.message);
        }
      }

      const newlyTranslated = {};
      if (rawResult?.text) {
        let jsonString = String(rawResult.text).trim();
        if (jsonString.includes('```json')) {
          jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '').trim();
        } else if (jsonString.includes('```')) {
          jsonString = jsonString.replace(/```/g, '').trim();
        }
        const parsed = JSON.parse(jsonString);
        const items = Array.isArray(parsed?.items) ? parsed.items : [];
        for (const entry of items) {
          const idx = Number(entry?.i);
          const enVal = String(entry?.en || '').trim();
          if (Number.isInteger(idx) && idx >= 0 && idx < missing.length && enVal) {
            const thKey = missing[idx];
            resultMap[thKey] = enVal;
            newlyTranslated[thKey] = enVal;
          }
        }
      }

      if (Object.keys(newlyTranslated).length > 0) {
        // Merge newly translated strings into permanent shared Firestore cache
        await cacheDocRef.set(
          {
            map: newlyTranslated,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch((e) => console.warn('Cache write error:', e.message));
      }

      return res.status(200).json({
        ok: true,
        map: resultMap,
        cachedCount: uniqueTexts.length - missing.length,
        translatedCount: Object.keys(newlyTranslated).length,
      });
    } catch (err) {
      console.error('aiTranslateTexts error:', err);
      return res.status(500).json({ ok: false, error: err.message || 'Batch translation failed' });
    }
  });

// 🎫 Official Thai Government Lottery (GLO) Proxy + Firestore Cache
exports.getThaiLottery = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 30 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }

    try {
      const q = req.method === 'POST' ? (req.body || {}) : (req.query || {});
      const dateStr = String(q.date || '').replace(/\D/g, '').padStart(2, '0');
      const monthStr = String(q.month || '').replace(/\D/g, '').padStart(2, '0');
      const yearStr = String(q.year || '').replace(/\D/g, '');
      const hasCustomDate = Boolean(q.date && q.month && q.year && yearStr.length === 4);
      const forceRefresh = String(q.refresh || '') === '1';

      const cacheKey = hasCustomDate
        ? `thai_lottery_${yearStr}_${monthStr}_${dateStr}`
        : 'thai_lottery_latest';
      const ttlMs = hasCustomDate ? 30 * 24 * 60 * 60 * 1000 : 20 * 60 * 1000;

      const db = getFirestore();
      const cacheRef = db.collection('system_cache').doc(cacheKey);

      if (!forceRefresh) {
        const cached = await cacheRef.get().catch(() => null);
        if (cached && cached.exists) {
          const cData = cached.data();
          if (cData?.fetchedAtMs && Date.now() - cData.fetchedAtMs < ttlMs && cData?.payload) {
            return res.status(200).json({ ok: true, cached: true, ...cData.payload });
          }
        }
      }

      const gloUrl = hasCustomDate
        ? 'https://www.glo.or.th/api/lottery/getLotteryAward'
        : 'https://www.glo.or.th/api/lottery/getLatestLottery';
      const gloBody = hasCustomDate
        ? { date: dateStr, month: monthStr, year: yearStr }
        : {};

      const gloRes = await fetch(gloUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; IRISClinicSamui/1.3)',
        },
        body: JSON.stringify(gloBody),
      });

      const raw = await gloRes.json().catch(() => null);
      const resp = raw?.response;
      if (!gloRes.ok || !resp || !resp.data) {
        return res.status(404).json({
          ok: false,
          error: raw?.statusMessage || 'ไม่พบข้อมูลผลสลากของงวดที่เลือก',
        });
      }

      const normalizePrize = (key, title) => {
        const item = resp.data?.[key];
        const nums = Array.isArray(item?.number)
          ? item.number.map((n) => String(n?.value || '').trim()).filter(Boolean)
          : [];
        return {
          key,
          title,
          price: Number(item?.price || 0),
          numbers: nums,
        };
      };

      const payload = {
        date: String(resp.date || ''),
        pdfUrl: String(resp.pdf_url || ''),
        youtubeUrl: String(resp.youtube_url || ''),
        source: 'glo.or.th',
        prizes: {
          first: normalizePrize('first', 'รางวัลที่ 1'),
          near1: normalizePrize('near1', 'รางวัลข้างเคียงรางวัลที่ 1'),
          last3f: normalizePrize('last3f', 'เลขหน้า 3 ตัว'),
          last3b: normalizePrize('last3b', 'เลขท้าย 3 ตัว'),
          last2: normalizePrize('last2', 'เลขท้าย 2 ตัว'),
          second: normalizePrize('second', 'รางวัลที่ 2'),
          third: normalizePrize('third', 'รางวัลที่ 3'),
          fourth: normalizePrize('fourth', 'รางวัลที่ 4'),
          fifth: normalizePrize('fifth', 'รางวัลที่ 5'),
        },
      };

      await cacheRef
        .set({
          payload,
          fetchedAtMs: Date.now(),
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});

      return res.status(200).json({ ok: true, cached: false, ...payload });
    } catch (err) {
      console.error('getThaiLottery error:', err);
      return res.status(502).json({ ok: false, error: 'ไม่สามารถเชื่อมต่อระบบกองสลากได้ชั่วคราว' });
    }
  });

// 📺🎬 YouTube Video Search & Live TV Resolver Proxy (No API Key / CORS-safe)
exports.searchYouTubeClips = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 20 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }

    try {
      const params = req.method === 'POST' ? (req.body || {}) : (req.query || {});
      const q = String(params.q || '').trim();
      const liveOnly = String(params.live || '') === '1';
      if (!q) {
        return res.status(400).json({ ok: false, error: 'กรุณาระบุคำค้นหา' });
      }

      const encoded = encodeURIComponent(q);
      const ytUrl = liveOnly
        ? `https://www.youtube.com/results?search_query=${encoded}&sp=EgJAAQ%253D%253D`
        : `https://www.youtube.com/results?search_query=${encoded}`;

      const ytRes = await fetch(ytUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
        },
      });
      const html = await ytRes.text();
      const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
      if (!match) {
        return res.status(200).json({ ok: true, items: [] });
      }

      const data = JSON.parse(match[1]);
      const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
      const items = [];
      const seen = new Set();

      for (const sec of sections) {
        const list = sec?.itemSectionRenderer?.contents || [];
        for (const it of list) {
          const v = it?.videoRenderer;
          if (!v?.videoId || seen.has(v.videoId)) continue;
          seen.add(v.videoId);
          const isLive = Boolean(
            !v.lengthText ||
              (Array.isArray(v.badges) &&
                v.badges.some((b) => /live|สด/i.test(String(b?.metadataBadgeRenderer?.label || ''))))
          );
          items.push({
            videoId: v.videoId,
            title: (v.title?.runs || []).map((r) => r.text).join('').trim(),
            channel: v.ownerText?.runs?.[0]?.text || '',
            duration: v.lengthText?.simpleText || (isLive ? 'LIVE' : ''),
            isLive,
            thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          });
          if (items.length >= 16) break;
        }
        if (items.length >= 16) break;
      }

      return res.status(200).json({ ok: true, items });
    } catch (err) {
      console.error('searchYouTubeClips error:', err);
      return res.status(502).json({ ok: false, error: 'ค้นหาคลิปไม่สำเร็จชั่วคราว' });
    }
  });

// ==========================================
// ✨ NONG IRIS AI CHAT + PHOTO PRODUCT SEARCH
// ==========================================
exports.irisAiChat = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const {
        message = '',
        imageBase64 = '',
        imageMimeType = 'image/jpeg',
        history = [],
        customerName = 'คุณลูกค้า',
        catalog = [],
      } = req.body || {};

      const cleanMsg = String(message || '').trim();
      const rawImg = String(imageBase64 || '').trim();
      if (!cleanMsg && !rawImg) {
        return res.status(400).json({ ok: false, error: 'กรุณาพิมพ์ข้อความหรือแนบรูปภาพ' });
      }

      const db = getFirestore('iris-care');
      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(200).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Gemini API Key ในระบบแอดมิน' });
      }

      const compactCatalog = (Array.isArray(catalog) ? catalog : [])
        .slice(0, 90)
        .map((c) => `[id:${c.id}] ${c.name} (${c.category || 'สินค้า/คอร์ส'}) ราคา ${c.price || 0} บาท`)
        .join('\n');

      const recentHistory = (Array.isArray(history) ? history : [])
        .slice(-6)
        .map((h) => `${h.role === 'user' ? 'ลูกค้า' : 'น้องไอริส'}: ${String(h.text || '').slice(0, 300)}`)
        .join('\n');

      const systemInstruction = `คุณคือ "น้องไอริส AI" ผู้เชี่ยวชาญด้านความงาม การดูแลผิว และผู้ช่วยส่วนตัว 24 ชม. ของ "ศูนย์ความงามไอริส เกาะสมุย (IRIS Queen Nature Samui)" ย่านเฉวง
ข้อมูลร้านจริง:
- เวลาทำการ: เปิด 11:00 – 21:00 น. (ปิดทุกวันอังคาร)
- สถานที่: ศูนย์ความงามไอริส เกาะสมุย (เฉวง)
- น้ำเสียง: สุภาพ อบอุ่น เป็นกันเอง ลงท้าย "ค่ะ" อ่านง่าย กระชับ (2–5 ประโยค)

รายการสินค้าและคอร์สจริงของร้าน IRIS (ใช้ id ตรงตามนี้เท่านั้นเมื่อแนะนำ):
${compactCatalog || '(ยังไม่มีรายการสินค้า)'}

กติกาสำคัญ:
1. หากลูกค้าส่งรูปภาพผลิตภัณฑ์/ขวดครีม/กล่องสินค้า/แคปหน้าจอมา: ให้วิเคราะห์ว่าสินค้าในรูปคืออะไร ช่วยเรื่องอะไร แล้วคัดเลือกสินค้าที่ตรงที่สุดหรือใกล้เคียงที่สุดจากรายการของร้าน IRIS 1–4 รายการ ใส่ id ลงใน matchedProductIds (หากเป็นสินค้าของ IRIS โดยตรงให้จับคู่ให้แม่นยำที่สุด!)
2. หากลูกค้าส่งรูปปัญหาผิว (สิว ฝ้า กระ รอยดำ) หรือถามปัญหาผิว: ให้คำแนะนำการดูแลผิวอย่างปลอดภัย (ไม่ใช่การวินิจฉัยโรคทางการแพทย์) และแนะนำสินค้าหรือคอร์สที่เหมาะสมจากรายการร้าน 1–3 รายการ
3. ห้ามแต่งราคาหรือชื่อสินค้าที่ไม่มีในรายการร้าน ถ้าไม่แน่ใจให้แนะนำให้กด "คุยกับแอดมินจริง"
4. ตอบเป็น JSON เท่านั้น ตามโครงสร้าง:
{
  "reply": "ข้อความตอบลูกค้าอย่างอบอุ่น กระชับ อ่านง่าย",
  "detectedItem": "ชื่อหรือประเภทสินค้าที่ตรวจพบจากรูป (ถ้าไม่มีรูปให้เป็นค่าว่าง \"\")",
  "matchedProductIds": ["id1", "id2"],
  "suggestedActions": ["shop", "booking", "admin_chat"]
}`;

      const userParts = [];
      if (rawImg) {
        const base64Data = rawImg.includes(',') ? rawImg.split(',')[1] : rawImg;
        userParts.push({
          inlineData: {
            mimeType: imageMimeType || 'image/jpeg',
            data: base64Data,
          },
        });
      }

      const userPromptText = `${recentHistory ? `บทสนทนาก่อนหน้า:\n${recentHistory}\n\n` : ''}ชื่อลูกค้า: ${customerName || 'คุณลูกค้า'}
คำถาม/ข้อความล่าสุด: ${cleanMsg || 'ช่วยดูรูปนี้และค้นหาผลิตภัณฑ์ของร้าน IRIS ที่ตรงกันหรือใกล้เคียงให้หน่อยค่ะ'}`;
      userParts.push({ text: userPromptText });

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.0-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: userParts }],
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
            },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`irisAiChat ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(502).json({ ok: false, error: 'น้องไอริส AI ไม่สามารถตอบกลับได้ชั่วคราว กรุณาลองใหม่อีกครั้งค่ะ' });
      }

      let parsed = null;
      try {
        parsed = JSON.parse(rawResult.text);
      } catch {
        const cleaned = rawResult.text.replace(/```json|```/g, '').trim();
        parsed = JSON.parse(cleaned);
      }

      return res.status(200).json({
        ok: true,
        reply: String(parsed?.reply || 'ยินดีดูแลค่ะ มีอะไรให้น้องไอริสช่วยเพิ่มเติมไหมคะ?'),
        detectedItem: String(parsed?.detectedItem || ''),
        matchedProductIds: Array.isArray(parsed?.matchedProductIds) ? parsed.matchedProductIds.map(String) : [],
        suggestedActions: Array.isArray(parsed?.suggestedActions) ? parsed.suggestedActions : ['admin_chat'],
      });
    } catch (err) {
      console.error('irisAiChat error:', err);
      return res.status(500).json({ ok: false, error: 'เกิดข้อผิดพลาดในการเชื่อมต่อน้องไอริส AI' });
    }
  });

// ==========================================
// 📸 AI SCAN PRODUCT LABEL (AUTO-FILL FDA, VOLUME, INGREDIENTS, HOW-TO-USE)
// ==========================================
exports.aiScanProductLabel = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { imageBase64 = '', imageMimeType = 'image/jpeg', productName = '' } = req.body || {};
      const rawImg = String(imageBase64 || '').trim();
      if (!rawImg) {
        return res.status(400).json({ ok: false, error: 'กรุณาแนบรูปฉลากสินค้า' });
      }

      const db = getFirestore('iris-care');
      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(200).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Gemini API Key ในระบบแอดมิน' });
      }

      const base64Data = rawImg.includes(',') ? rawImg.split(',')[1] : rawImg;
      const prompt = `คุณคือผู้เชี่ยวชาญด้านฉลากเครื่องสำอางและ พ.ร.บ. เครื่องสำอาง อย. ประเทศไทย
จงอ่านข้อความจากรูปภาพฉลาก/กล่องผลิตภัณฑ์นี้${productName ? ` (ชื่อสินค้าในระบบ: ${productName})` : ''} อย่างละเอียดและแม่นยำที่สุด แล้วสกัดข้อมูลเป็น JSON ตามโครงสร้างด้านล่าง

กติกาสำคัญมาก:
1. fdaNumber (เลขที่ใบรับจดแจ้ง อย.): อ่านตัวเลขจริงที่ปรากฏบนฉลากเท่านั้น (เช่น 10-1-6200007111 หรือ 14-1-6400008046) ห้ามเดาหรือแต่งเลขเองเด็ดขาด! หากมองไม่เห็นหรือไม่มีบนฉลากให้ส่งค่าว่าง ""
2. netVolume (ปริมาณสุทธิ): อ่านตัวเลขและหน่วยจริงจากฉลาก เช่น "30 กรัม", "50 มล.", "150 ml" หากไม่มีให้ส่ง ""
3. highlights, details, howToUse, warnings: เขียนเป็นภาษาไทยที่อ่านง่าย สวยงาม น่าซื้อ และ **ถูกกฎหมาย อย. 100%** (ห้ามใช้คำโอ้อวดเกินจริง เช่น รักษาหายขาด, ขาวถาวร, เปลี่ยนโครงสร้างผิว)
4. ingredients: สรุปส่วนประกอบสำคัญ (Key Ingredients) ที่อ่านได้จากฉลากเป็นภาษาไทย/อังกฤษที่ลูกค้าเข้าใจง่าย
5. skinTypes: เลือกเฉพาะจากรายการนี้ ["ทุกสภาพผิว", "ผิวแพ้ง่าย", "ผิวมัน / เป็นสิวง่าย", "ผิวแห้ง / ขาดน้ำ", "ผิวผสม", "ผิวมีฝ้า กระ จุดด่างดำ", "ผิวมีริ้วรอย"]

ตอบเป็น JSON เท่านั้น:
{
  "fdaNumber": "",
  "netVolume": "",
  "brand": "",
  "highlights": "• ...\n• ...",
  "details": "คำอธิบายสินค้าแบบละเอียด",
  "ingredients": "ส่วนประกอบสำคัญ...",
  "howToUse": "วิธีใช้...",
  "warnings": "คำเตือน...",
  "skinTypes": ["ทุกสภาพผิว"]
}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      let rawResult = null;
      const modelsToTry = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.0-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: imageMimeType || 'image/jpeg', data: base64Data } },
                  { text: prompt },
                ],
              },
            ],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`aiScanProductLabel ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(502).json({ ok: false, error: 'AI ไม่สามารถอ่านฉลากได้ชั่วคราว กรุณาลองถ่ายให้ชัดขึ้นค่ะ' });
      }

      let parsed = null;
      try {
        parsed = JSON.parse(rawResult.text);
      } catch {
        parsed = JSON.parse(rawResult.text.replace(/```json|```/g, '').trim());
      }

      return res.status(200).json({
        ok: true,
        data: {
          fdaNumber: String(parsed?.fdaNumber || '').trim(),
          netVolume: String(parsed?.netVolume || '').trim(),
          brand: String(parsed?.brand || '').trim(),
          highlights: String(parsed?.highlights || '').trim(),
          details: String(parsed?.details || '').trim(),
          ingredients: String(parsed?.ingredients || '').trim(),
          howToUse: String(parsed?.howToUse || '').trim(),
          warnings: String(parsed?.warnings || '').trim(),
          skinTypes: Array.isArray(parsed?.skinTypes) ? parsed.skinTypes : [],
        },
      });
    } catch (err) {
      console.error('aiScanProductLabel error:', err);
      return res.status(500).json({ ok: false, error: 'เกิดข้อผิดพลาดในการสแกนฉลากสินค้า' });
    }
  });

// ==================== LIFELIKE THAI AI VOICE TTS FOR LOTTERY (GEMINI 2.5 FLASH TTS) ====================
const _lotteryVoiceCache = new Map();

function wrapPcm16ToWav(pcmBuffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

let _cachedGeminiApiKey = '';
let _cachedGeminiApiKeyAt = 0;

async function getCachedGeminiApiKey() {
  const now = Date.now();
  if (_cachedGeminiApiKey && now - _cachedGeminiApiKeyAt < 10 * 60 * 1000) {
    return _cachedGeminiApiKey;
  }
  const db = getFirestore('iris-care');
  const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
  const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
  const key = aiData.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (key) {
    _cachedGeminiApiKey = key;
    _cachedGeminiApiKeyAt = now;
  }
  return key;
}

async function synthesizeWithGoogleCloudTts(text, normLang, mood) {
  try {
    const tokenObj = await admin.credential.applicationDefault().getAccessToken();
    const accessToken = tokenObj && tokenObj.access_token;
    if (!accessToken) return null;

    const baseLang = normLang.split('-')[0];
    const voiceMap = {
      th: { languageCode: 'th-TH', name: 'th-TH-Neural2-C', ssmlGender: 'FEMALE' },
      en: { languageCode: 'en-US', name: 'en-US-Neural2-F', ssmlGender: 'FEMALE' },
      zh: { languageCode: 'cmn-CN', name: 'cmn-CN-Wavenet-A', ssmlGender: 'FEMALE' },
      ja: { languageCode: 'ja-JP', name: 'ja-JP-Neural2-B', ssmlGender: 'FEMALE' },
      ko: { languageCode: 'ko-KR', name: 'ko-KR-Neural2-A', ssmlGender: 'FEMALE' },
      ru: { languageCode: 'ru-RU', name: 'ru-RU-Wavenet-A', ssmlGender: 'FEMALE' },
      fr: { languageCode: 'fr-FR', name: 'fr-FR-Neural2-A', ssmlGender: 'FEMALE' },
      de: { languageCode: 'de-DE', name: 'de-DE-Neural2-A', ssmlGender: 'FEMALE' },
    };
    const voice = voiceMap[baseLang] || voiceMap.th;

    const moodProsody = {
      mega: { speakingRate: 1.08, pitch: 2.0 },
      big: { speakingRate: 1.06, pitch: 1.5 },
      win: { speakingRate: 1.05, pitch: 1.2 },
      nearmiss: { speakingRate: 1.0, pitch: 0.5 },
      miss: { speakingRate: 0.98, pitch: 0.0 },
      booking_admin: { speakingRate: 1.03, pitch: 0.5 },
      booking_customer: { speakingRate: 1.02, pitch: 0.8 },
      skin_advisor: { speakingRate: 1.03, pitch: 1.0 },
      tarot_reader: { speakingRate: 0.95, pitch: -0.5 },
    };
    const prosody = moodProsody[mood] || moodProsody.skin_advisor;

    const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        input: { text },
        voice,
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: prosody.speakingRate,
          pitch: prosody.pitch,
          volumeGainDb: 1.5,
        },
      }),
    });

    if (!r.ok) {
      const errBody = await r.text().catch(() => '');
      console.warn('Google Cloud TTS fallback:', r.status, errBody.slice(0, 240));
      return null;
    }

    const json = await r.json().catch(() => ({}));
    if (!json.audioContent) return null;
    return { audioBase64: json.audioContent, mimeType: 'audio/mpeg', engine: 'google-neural2' };
  } catch (e) {
    console.warn('Google Cloud TTS exception:', e?.message || e);
    return null;
  }
}

exports.irisLotteryVoice = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 30 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const { text = '', mood = 'win', lang = 'th' } = req.body || {};
      const cleanText = String(text || '').trim().slice(0, 320);
      if (!cleanText) return res.status(400).json({ ok: false, error: 'Missing text' });

      const normLang = String(lang || 'th').toLowerCase().slice(0, 5);
      const langNames = {
        th: 'Thai',
        en: 'English',
        zh: 'Mandarin Chinese',
        ru: 'Russian',
        ja: 'Japanese',
        ko: 'Korean',
        fr: 'French',
        de: 'German',
      };
      const targetLangName = langNames[normLang] || langNames[normLang.split('-')[0]] || 'Thai';

      const cacheKey = `${mood}:${normLang}:${cleanText}`;
      if (_lotteryVoiceCache.has(cacheKey)) {
        const cached = _lotteryVoiceCache.get(cacheKey);
        return res.status(200).json({ ok: true, audioBase64: cached.audioBase64, mimeType: cached.mimeType, engine: cached.engine || 'cache', cached: true });
      }

      // ⚡ 1) Primary: Google Cloud Neural2 TTS (~0.5-1.0s, ultra-natural Thai/EN/multilingual MP3)
      const cloudTts = await synthesizeWithGoogleCloudTts(cleanText, normLang, mood);
      if (cloudTts && cloudTts.audioBase64) {
        if (_lotteryVoiceCache.size > 60) {
          const firstKey = _lotteryVoiceCache.keys().next().value;
          _lotteryVoiceCache.delete(firstKey);
        }
        _lotteryVoiceCache.set(cacheKey, cloudTts);
        return res.status(200).json({ ok: true, audioBase64: cloudTts.audioBase64, mimeType: cloudTts.mimeType, engine: cloudTts.engine });
      }

      // 🎙️ 2) Fallback: Gemini 2.5 Flash TTS (with cached API key)
      const apiKey = await getCachedGeminiApiKey();
      if (!apiKey) {
        return res.status(200).json({ ok: false, error: 'Missing Gemini API key' });
      }

      const styleDirections = {
        mega: 'Speak in Thai as an overjoyed, super excited Thai woman who just witnessed a 6-million-baht lottery jackpot! Start with a genuine ecstatic happy scream/gasp, energetic laughter, sparkling joy, and natural expressive Thai intonation (never robotic):',
        big: 'Speak in Thai as a thrilled, super happy Thai woman celebrating a big lottery win! Sound genuinely excited, joyful, lively, and natural like a close friend cheering loudly:',
        win: 'Speak in Thai as a cheerful, bright, warm Thai woman congratulating a friend who just won the lottery! Sound genuinely happy, lively, and expressive:',
        nearmiss: 'Speak in Thai as a playful, warm, empathetic Thai woman who is amazed at how close the lottery number was! Sound gently disappointed for a split second then encouraging, smiling, and supportive:',
        miss: 'Speak in Thai as a gentle, warm, kind Thai woman comforting and cheering up a friend with a smile and positive energy:',
        booking_admin: 'Speak in Thai as a polite, bright, clear luxury beauty clinic receptionist announcing a customer appointment notification at the front desk counter! Sound attentive, warm, articulate, and completely natural (never robotic):',
        booking_customer:
          targetLangName === 'Thai'
            ? 'Speak in Thai as a warm, gracious, smiling luxury beauty clinic receptionist confirming an appointment for a valued guest with genuine Thai hospitality and elegance (never robotic):'
            : `Speak in fluent, natural ${targetLangName} as a warm, gracious, smiling luxury beauty clinic receptionist at IRIS Clinic Koh Samui confirming an appointment for a valued international guest with elegance and genuine hospitality (never robotic):`,
        skin_advisor:
          targetLangName === 'Thai'
            ? 'Speak in Thai as a warm, enthusiastic, caring luxury beauty specialist at IRIS Clinic Koh Samui presenting an AI facial skin analysis result! Sound genuinely admiring, lively, encouraging, and naturally expressive like a friendly beauty expert sharing exciting skincare insights (never robotic):'
            : `Speak in fluent, natural ${targetLangName} as a warm, enthusiastic, caring luxury beauty specialist at IRIS Clinic Koh Samui presenting an AI facial skin analysis result with genuine warmth, liveliness, and encouragement (never robotic):`,
        tarot_reader:
          targetLangName === 'Thai'
            ? 'Speak in Thai as a charming, mystical, warm Thai tarot fortune teller unveiling a destiny reading! Sound enchanting, captivating, gently dramatic yet deeply comforting and joyful with expressive natural Thai intonation (never robotic):'
            : `Speak in fluent, natural ${targetLangName} as a charming, mystical, warm tarot fortune teller unveiling a destiny reading with enchanting, expressive, comforting intonation (never robotic):`,
      };

      const promptText = `${styleDirections[mood] || styleDirections.win}\n"${cleanText}"`;
      const ttsUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;
      const ttsRes = await fetch(ttsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Aoede' },
              },
            },
          },
        }),
      });

      const response = await ttsRes.json().catch(() => ({}));
      if (!ttsRes.ok) {
        console.error('irisLotteryVoice Gemini v1beta error:', JSON.stringify(response).slice(0, 400));
        return res.status(502).json({ ok: false, error: 'TTS model error' });
      }

      const part = response?.candidates?.[0]?.content?.parts?.find((p) => p?.inlineData?.data);
      if (!part?.inlineData?.data) {
        return res.status(502).json({ ok: false, error: 'No audio returned from TTS' });
      }

      const rawMime = String(part.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000');
      let outBase64 = part.inlineData.data;
      let outMime = rawMime;

      if (/pcm|L16/i.test(rawMime)) {
        const rateMatch = rawMime.match(/rate=(\d+)/i);
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        const pcmBuf = Buffer.from(part.inlineData.data, 'base64');
        const wavBuf = wrapPcm16ToWav(pcmBuf, sampleRate, 1, 16);
        outBase64 = wavBuf.toString('base64');
        outMime = 'audio/wav';
      }

      if (_lotteryVoiceCache.size > 40) {
        const firstKey = _lotteryVoiceCache.keys().next().value;
        _lotteryVoiceCache.delete(firstKey);
      }
      _lotteryVoiceCache.set(cacheKey, { audioBase64: outBase64, mimeType: outMime });

      return res.status(200).json({ ok: true, audioBase64: outBase64, mimeType: outMime });
    } catch (err) {
      console.error('irisLotteryVoice error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Voice synthesis temporarily unavailable' });
    }
  });

// ==================== AI FACIAL MOLE FORTUNE & PHYSIOGNOMY (โหงวเฮ้งไฝบนใบหน้าด้วย AI) ====================
exports.irisMoleFortuneAI = functions
  .region('asia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 45 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

    try {
      const {
        imageBase64 = '',
        imageMimeType = 'image/jpeg',
        gender = 'female',
        spotLabel = '',
        zone = '',
        moleTypeLabel = '',
        question = '',
      } = req.body || {};

      const rawImg = String(imageBase64 || '').trim();
      const hasImage = rawImg.length > 50;
      const genderThai = gender === 'male' ? 'ผู้ชาย' : 'ผู้หญิง';

      if (!hasImage && !spotLabel) {
        return res.status(400).json({ ok: false, error: 'กรุณาแนบรูปใบหน้าหรือเลือกตำแหน่งไฝที่ต้องการให้ AI ทำนายค่ะ' });
      }

      const db = getFirestore('iris-care');
      const aiSnap = await db.collection('app_settings').doc('ai').get().catch(() => null);
      const aiData = aiSnap && aiSnap.exists ? aiSnap.data() : {};
      const apiKey = aiData.geminiApiKey || process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(200).json({ ok: false, error: 'ยังไม่ได้ตั้งค่า Gemini API Key ในระบบแอดมิน' });
      }

      const prompt = hasImage
        ? `คุณคือซินแสโหงวเฮ้งและผู้เชี่ยวชาญด้านความงามประจำ IRIS Clinic เกาะสมุย (น้ำเสียงอบอุ่น สุภาพ เป็นกันเอง และให้กำลังใจ)
จงวิเคราะห์ภาพใบหน้าของลูกค้า (${genderThai})${question ? ` โดยลูกค้าถาม/เน้นเรื่อง: "${question}"` : ''}
1. ตรวจดูว่าในภาพมีใบหน้าคนจริงหรือไม่ (หากไม่ใช่ใบหน้าคน ให้ตอบ isFaceDetected: false พร้อมข้อความสุภาพแนะนำให้ถ่ายหน้าตรงแสงสว่าง)
2. สังเกตตำแหน่งไฝ / ขี้แมลงวัน ที่มองเห็นได้ชัดเจนบนใบหน้า (สูงสุด 5 จุดที่เด่นที่สุด; หากผิวหน้าเนียนไม่ค่อยมีไฝเด่น ให้ชื่นชมโหงวเฮ้งผิวหน้าและระบุ detectedMoles เป็น [] พร้อมทำนายโหงวเฮ้งภาพรวมแทน)
3. วิเคราะห์แต่ละจุดตามตำราโหงวเฮ้งไทย-จีน ระบุว่าจุดไหนเป็น "ไฝมงคล" (auspicious: true, แนะนำเก็บไว้เสริมดวง) หรือ "จุดควรระวัง" (auspicious: false, แนะนำจี้ไฝเปิดโหงวเฮ้ง)
4. เขียนคำทำนายภาษาไทยที่อ่านสนุก แม่นยำเชิงบวก ครอบคลุม การงาน การเงิน ความรัก/เสน่ห์ เคล็ดลับเสริมดวง และคำแนะนำจาก IRIS Clinic เกาะสมุย (ห้ามวินิจฉัยโรคทางการแพทย์เด็ดขาด เป็นการดูโหงวเฮ้งเพื่อความเพลิดเพลินและดูแลความงามเท่านั้น)

ตอบเป็น JSON เท่านั้น:
{
  "isFaceDetected": true,
  "headline": "หัวข้อสรุปสั้นๆ ดึงดูดใจ",
  "overallScore": 88,
  "overallSummary": "สรุปโหงวเฮ้งภาพรวมของใบหน้าและไฝที่พบ 2-3 ประโยค",
  "detectedMoles": [
    {
      "position": "ชื่อตำแหน่ง เช่น แก้มขวา / ใต้ตาซ้าย / เหนือริมฝีปาก",
      "appearance": "ลักษณะที่เห็น เช่น ขี้แมลงวันเล็กสีน้ำตาลเข้ม",
      "auspicious": true,
      "badge": "ฉายาไฝสั้นๆ เช่น ไฝเสน่ห์เมตตา",
      "meaning": "คำทำนายของไฝจุดนี้ 1-2 ประโยค",
      "recommendation": "เก็บไว้เสริมดวง หรือ แนะนำจี้เปิดโหงวเฮ้ง"
    }
  ],
  "work": "คำทำนายด้านการงาน",
  "money": "คำทำนายด้านการเงินและโชคลาภ",
  "love": "คำทำนายด้านความรักและเสน่ห์",
  "luckyTip": "เคล็ดลับเสริมโหงวเฮ้งและความงามประจำตัว 1-2 ประโยค",
  "clinicAdvice": "คำแนะนำการดูแลผิว/จี้ไฝเปิดโหงวเฮ้งจาก IRIS Clinic เกาะสมุย",
  "recommendRemoval": false
}`
        : `คุณคือซินแสโหงวเฮ้งและผู้เชี่ยวชาญด้านความงามประจำ IRIS Clinic เกาะสมุย (น้ำเสียงอบอุ่น สุภาพ เป็นกันเอง)
จงทำนายไฝบนใบหน้าแบบเจาะลึกให้ลูกค้า (${genderThai}):
- ตำแหน่งไฝ: ${spotLabel} (โซน ${zone || 'ใบหน้า'})
- ลักษณะไฝ: ${moleTypeLabel || 'ไฝปกติ'}
${question ? `- คำถามเพิ่มเติมจากลูกค้า: "${question}"` : ''}

ตอบเป็น JSON ภาษาไทยเท่านั้น (ใช้โหงวเฮ้งไทย-จีนอย่างละเมียดละไม ให้กำลังใจ และเชื่อมโยงคำแนะนำการดูแลความงาม/จี้ไฝเปิดโหงวเฮ้งของ IRIS Clinic อย่างเป็นธรรมชาติ):
{
  "isFaceDetected": true,
  "headline": "หัวข้อคำทำนายสั้นๆ โดดเด่น",
  "overallScore": 88,
  "overallSummary": "คำทำนายภาพรวมแบบเจาะลึก 2-3 ประโยค",
  "detectedMoles": [
    {
      "position": "${spotLabel}",
      "appearance": "${moleTypeLabel || 'ไฝปกติ'}",
      "auspicious": true,
      "badge": "ฉายาไฝสั้นๆ",
      "meaning": "ความหมายเจาะลึกของไฝตำแหน่งนี้",
      "recommendation": "เก็บไว้เสริมดวง หรือ แนะนำจี้เปิดโหงวเฮ้ง"
    }
  ],
  "work": "คำทำนายการงาน",
  "money": "คำทำนายการเงินและโชคลาภ",
  "love": "คำทำนายความรักและเสน่ห์",
  "luckyTip": "เคล็ดลับเสริมดวงและออร่าความงาม",
  "clinicAdvice": "คำแนะนำจาก IRIS Clinic เกาะสมุย",
  "recommendRemoval": false
}`;

      const { GoogleGenAI } = require('@google/genai');
      const ai = new GoogleGenAI({ apiKey });

      const parts = [];
      if (hasImage) {
        const base64Data = rawImg.includes(',') ? rawImg.split(',')[1] : rawImg;
        parts.push({ inlineData: { mimeType: imageMimeType || 'image/jpeg', data: base64Data } });
      }
      parts.push({ text: prompt });

      let rawResult = null;
      const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash'];
      for (const modelName of modelsToTry) {
        try {
          rawResult = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts }],
            config: { responseMimeType: 'application/json' },
          });
          if (rawResult?.text) break;
        } catch (mErr) {
          console.warn(`irisMoleFortuneAI ${modelName} failed:`, mErr.message);
        }
      }

      if (!rawResult?.text) {
        return res.status(502).json({ ok: false, error: 'AI ไม่สามารถวิเคราะห์ภาพได้ชั่วคราว กรุณาลองใหม่อีกครั้งค่ะ' });
      }

      let parsed = null;
      try {
        parsed = JSON.parse(rawResult.text);
      } catch {
        parsed = JSON.parse(rawResult.text.replace(/```json|```/g, '').trim());
      }

      const detectedMoles = Array.isArray(parsed?.detectedMoles)
        ? parsed.detectedMoles.slice(0, 6).map((m) => ({
            position: String(m?.position || '').trim(),
            appearance: String(m?.appearance || '').trim(),
            auspicious: m?.auspicious !== false,
            badge: String(m?.badge || '').trim(),
            meaning: String(m?.meaning || '').trim(),
            recommendation: String(m?.recommendation || '').trim(),
          }))
        : [];

      const scoreNum = Number(parsed?.overallScore);
      const safeScore = Number.isFinite(scoreNum) ? Math.max(40, Math.min(99, Math.round(scoreNum))) : 86;

      return res.status(200).json({
        ok: true,
        data: {
          isFaceDetected: parsed?.isFaceDetected !== false,
          headline: String(parsed?.headline || '✨ ผลวิเคราะห์โหงวเฮ้งไฝด้วย AI').trim(),
          overallScore: safeScore,
          overallSummary: String(parsed?.overallSummary || '').trim(),
          detectedMoles,
          work: String(parsed?.work || '').trim(),
          money: String(parsed?.money || '').trim(),
          love: String(parsed?.love || '').trim(),
          luckyTip: String(parsed?.luckyTip || '').trim(),
          clinicAdvice: String(parsed?.clinicAdvice || '').trim(),
          recommendRemoval: Boolean(parsed?.recommendRemoval || detectedMoles.some((m) => !m.auspicious)),
        },
      });
    } catch (err) {
      console.error('irisMoleFortuneAI error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'เกิดข้อผิดพลาดในการวิเคราะห์ไฝด้วย AI กรุณาลองใหม่อีกครั้งค่ะ' });
    }
  });

// ==================== FACEBOOK PAGE NATIVE FEED (GRAPH API WITH 10-MIN CACHE) ====================
let _fbFeedCache = { ts: 0, key: '', data: null };

exports.irisFacebookFeed = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 20 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }

    try {
      const db = getFirestore('iris-care');
      const snap = await db.collection('app_settings').doc('social').get().catch(() => null);
      const cfg = snap && snap.exists ? (snap.data() || {}) : {};
      const pageUrl = String(cfg.facebookPageUrl || 'https://www.facebook.com/iriskhosamui').trim();
      const pageId = String(cfg.facebookPageId || '').trim();
      const pageToken = String(cfg.facebookPageToken || '').trim();

      if (!pageId || !pageToken) {
        return res.status(200).json({ ok: true, source: 'fallback', pageUrl, posts: [] });
      }

      const forceRefresh = req.query.refresh === '1';
      const cacheKey = `${pageId}:${pageToken.slice(-8)}`;
      const now = Date.now();
      if (!forceRefresh && _fbFeedCache.data && _fbFeedCache.key === cacheKey && now - _fbFeedCache.ts < 10 * 60 * 1000) {
        return res.status(200).json({ ..._fbFeedCache.data, cached: true });
      }

      const graphUrl = `https://graph.facebook.com/v20.0/${encodeURIComponent(pageId)}/posts?fields=id,message,story,full_picture,permalink_url,created_time&limit=8&access_token=${encodeURIComponent(pageToken)}`;
      const fbRes = await fetch(graphUrl);
      const fbJson = await fbRes.json().catch(() => ({}));
      if (!fbRes.ok || !Array.isArray(fbJson.data)) {
        return res.status(200).json({
          ok: true,
          source: 'fallback',
          pageUrl,
          posts: [],
          graphError: fbJson?.error?.message || `HTTP ${fbRes.status}`,
        });
      }

      const posts = fbJson.data
        .filter((p) => p && (p.message || p.full_picture || p.story))
        .map((p) => ({
          id: String(p.id || ''),
          message: String(p.message || p.story || '').trim(),
          imageUrl: String(p.full_picture || '').trim(),
          permalinkUrl: String(p.permalink_url || pageUrl).trim(),
          createdTime: String(p.created_time || '').trim(),
        }));

      const payload = { ok: true, source: 'facebook_graph', pageUrl, posts };
      _fbFeedCache = { ts: now, key: cacheKey, data: payload };
      return res.status(200).json(payload);
    } catch (err) {
      console.error('irisFacebookFeed error:', err?.message || err);
      return res.status(200).json({
        ok: true,
        source: 'fallback',
        pageUrl: 'https://www.facebook.com/iriskhosamui',
        posts: [],
      });
    }
  });

// ==================== LIVE RUNNING NEWS & KOH SAMUI RACE FEED (GOOGLE NEWS RSS) ====================
const _runningNewsCache = new Map();

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .trim();
}

function parseRssItems(xml, maxItems = 12) {
  const items = [];
  const itemMatches = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, maxItems)) {
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    let title = decodeXmlEntities(titleMatch?.[1] || '');
    const source = decodeXmlEntities(sourceMatch?.[1] || '');
    if (source && title.endsWith(` - ${source}`)) {
      title = title.slice(0, -(` - ${source}`).length).trim();
    }
    const link = decodeXmlEntities(linkMatch?.[1] || '');
    const pubDateRaw = decodeXmlEntities(pubDateMatch?.[1] || '');
    const pubMs = pubDateRaw ? Date.parse(pubDateRaw) : 0;
    if (!title || !link) continue;
    items.push({
      title,
      link,
      source: source || 'ข่าววงการวิ่ง',
      pubDate: pubMs ? new Date(pubMs).toISOString() : '',
    });
  }
  return items;
}

exports.irisRunningNews = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 20 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }

    try {
      const scope = req.query.scope === 'thailand' ? 'thailand' : 'samui';
      const force = req.query.refresh === '1';
      const now = Date.now();
      const cached = _runningNewsCache.get(scope);
      if (!force && cached && now - cached.ts < 30 * 60 * 1000) {
        return res.status(200).json({ ok: true, scope, items: cached.items, cached: true });
      }

      const queryStr =
        scope === 'thailand'
          ? 'งานวิ่ง มาราธอน OR วิ่งเทรล ประเทศไทย'
          : 'งานวิ่ง เกาะสมุย OR สมุยมาราธอน OR งานวิ่ง สุราษฎร์ธานี';

      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(queryStr)}&hl=th&gl=TH&ceid=TH:th`;
      const r = await fetch(rssUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; IrisClinicSamui/1.0)' },
      });
      const xml = await r.text();
      const items = parseRssItems(xml, 12);

      _runningNewsCache.set(scope, { ts: now, items });
      return res.status(200).json({ ok: true, scope, items });
    } catch (err) {
      console.error('irisRunningNews error:', err?.message || err);
      return res.status(200).json({ ok: true, scope: 'samui', items: [] });
    }
  });

// 🎬 Live Thai Cinema Showtimes (Major Cineplex Koh Samui & Thailand — JSON-LD ScreeningEvent parser, 15-min cache)
const _movieShowtimesCache = new Map();
const ALLOWED_CINEMA_SLUGS = new Set([
  'major-central-samui',
  'major-samui',
  'sahathai-suratthani',
  'lotus-suratthani',
  'major-bigc-phuket',
  'hatyai-cineplex-centralfestival-hatyai',
  'paragon-cineplex',
  'major-central-festival-chiangmai',
  'egv-korat',
]);

function extractMajorShowtimes(html) {
  const movieMap = new Map();
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(html)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(match[1].trim());
    } catch {
      continue;
    }
    const nodes = [];
    const collect = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) {
        obj.forEach(collect);
        return;
      }
      if (obj['@type'] === 'ScreeningEvent') {
        nodes.push(obj);
      }
      if (Array.isArray(obj['@graph'])) {
        obj['@graph'].forEach(collect);
      }
      if (Array.isArray(obj.event)) {
        obj.event.forEach(collect);
      }
    };
    collect(parsed);

    for (const ev of nodes) {
      const work = ev.workPresented || {};
      const name = String(work.name || ev.name || '').trim();
      if (!name) continue;
      const startStr = String(ev.startDate || '');
      const timeMatch = startStr.match(/T(\d{2}:\d{2})/);
      const timeStr = timeMatch ? timeMatch[1] : '';
      if (!timeStr) continue;

      const key = String(work.url || name).toLowerCase();
      if (!movieMap.has(key)) {
        movieMap.set(key, {
          name,
          alternateName: String(work.alternateName || '').trim(),
          poster: String(work.image || '').trim(),
          url: String(work.url || '').trim(),
          bookingUrl: String(ev.offers?.url || ev.url || '').trim(),
          releaseDate: String(work.dateCreated || '').trim(),
          showtimes: [],
          _seenTimes: new Set(),
        });
      }
      const entry = movieMap.get(key);
      if (!entry._seenTimes.has(timeStr)) {
        entry._seenTimes.add(timeStr);
        entry.showtimes.push({
          time: timeStr,
          bookingUrl: String(ev.offers?.url || ev.url || entry.bookingUrl || '').trim(),
        });
      }
    }
  }

  return Array.from(movieMap.values()).map((m) => {
    m.showtimes.sort((a, b) => a.time.localeCompare(b.time));
    const { _seenTimes, ...clean } = m;
    return clean;
  });
}

exports.irisMovieShowtimes = functions
  .region('asia-southeast1')
  .runWith({ memory: '256MB', timeoutSeconds: 20 })
  .https.onRequest(async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      return res.status(204).send('');
    }

    try {
      const rawSlug = String(req.query.cinema || 'major-central-samui').trim().toLowerCase();
      const slug = ALLOWED_CINEMA_SLUGS.has(rawSlug) ? rawSlug : 'major-central-samui';
      const force = req.query.refresh === '1';
      const now = Date.now();
      const cached = _movieShowtimesCache.get(slug);
      if (!force && cached && now - cached.ts < 15 * 60 * 1000) {
        return res.status(200).json({
          ok: true,
          cinema: slug,
          updatedAt: new Date(cached.ts).toISOString(),
          movies: cached.movies,
          cached: true,
        });
      }

      const targetUrl = `https://www.majorcineplex.com/cinema/${slug}`;
      const r = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!r.ok) {
        return res.status(200).json({ ok: false, cinema: slug, movies: [] });
      }
      const html = await r.text();
      const movies = extractMajorShowtimes(html);

      _movieShowtimesCache.set(slug, { ts: now, movies });
      return res.status(200).json({
        ok: true,
        cinema: slug,
        updatedAt: new Date(now).toISOString(),
        movies,
      });
    } catch (err) {
      console.error('irisMovieShowtimes error:', err?.message || err);
      return res.status(200).json({ ok: false, cinema: 'major-central-samui', movies: [] });
    }
  });
