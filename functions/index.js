const functions = require("firebase-functions/v1");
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
