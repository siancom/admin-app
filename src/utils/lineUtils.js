export const LINE_TOKEN = 'ZETupyqjlJyWxas+yaTBSDuGIkZKAwd8B6bWsZhmqfC+A00I/9LfZm8fSu31l8buhDOZbJhCivLyWiTVsxCZvOmAB0wmAYf4Q+t2jad/G1ZIzmnfo66k79bG6W9QQJIZcJxWuPEj9K5QAQKlVlXSbgdB04t89/1O/w1cDnyilFU=';

const sendToProxy = async (flexMessage) => {
    try {
        await fetch('https://asia-southeast1-iris-clinic-app.cloudfunctions.net/lineProxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LINE_TOKEN}` },
            body: JSON.stringify(flexMessage)
        });
    } catch (error) {
        console.error("Failed to send LINE notification", error);
    }
};

export const sendLinePushMessage = async (lineUid, text) => {
    if (!lineUid || String(lineUid).includes('mock') || !text) return;
    await sendToProxy({
        to: lineUid,
        messages: [{ type: 'text', text: String(text) }]
    });
};

// 🛵 ส่งการ์ด Flex Card ลิงก์ขอปักหมุดที่อยู่ LINE MAN เข้าแชท LINE ลูกค้าโดยตรง
export const sendLineManAddressRequestFlex = async (lineUid, { orderNo = '', url = '', customerName = '' } = {}) => {
    if (!lineUid || String(lineUid).includes('mock') || !url) return;
    const safeUrl = String(url).trim();
    if (!/^https?:\/\//i.test(safeUrl)) {
        return sendLinePushMessage(lineUid, `🛵 ส่งด่วน LINE MAN ออเดอร์ #${orderNo}\nรบกวนแตะลิงก์เพื่อปักหมุดที่อยู่รับสินค้าค่ะ:\n${safeUrl}`);
    }
    await sendToProxy({
        to: lineUid,
        messages: [
            {
                type: 'flex',
                altText: `🛵 กรุณาแตะปักหมุดที่อยู่รับสินค้า LINE MAN (ออเดอร์ #${orderNo})`,
                contents: {
                    type: 'bubble',
                    size: 'kilo',
                    header: {
                        type: 'box',
                        layout: 'vertical',
                        backgroundColor: '#00B900',
                        paddingAll: '14px',
                        contents: [
                            {
                                type: 'text',
                                text: '🛵 ส่งด่วน LINE MAN • IRIS สมุย',
                                color: '#FFFFFF',
                                weight: 'bold',
                                size: 'sm',
                            },
                            {
                                type: 'text',
                                text: `ออเดอร์ #${orderNo || 'ส่งด่วน'}`,
                                color: '#E6FFE6',
                                size: 'xs',
                                margin: 'xs',
                            },
                        ],
                    },
                    body: {
                        type: 'box',
                        layout: 'vertical',
                        spacing: 'sm',
                        paddingAll: '15px',
                        contents: [
                            {
                                type: 'text',
                                text: `สวัสดี${customerName ? `คุณ ${customerName}` : ''}ค่ะ 💚`,
                                weight: 'bold',
                                size: 'sm',
                                color: '#111827',
                                wrap: true,
                            },
                            {
                                type: 'text',
                                text: 'แอดมินเตรียมเรียกไรเดอร์ LINE MAN ให้แล้วค่ะ รบกวนแตะปุ่มด้านล่างเพื่อปักหมุดจุดรับสินค้าให้ไรเดอร์มาส่งตรงเป๊ะนะคะ 📍',
                                size: 'xs',
                                color: '#4B5563',
                                wrap: true,
                            },
                        ],
                    },
                    footer: {
                        type: 'box',
                        layout: 'vertical',
                        paddingAll: '12px',
                        contents: [
                            {
                                type: 'button',
                                style: 'primary',
                                color: '#00B900',
                                height: 'sm',
                                action: {
                                    type: 'uri',
                                    label: '📍 แตะปักหมุดที่อยู่ให้ LINE MAN',
                                    uri: safeUrl,
                                },
                            },
                        ],
                    },
                },
            },
        ],
    });
};

// 📍 Builder: LINE Flex Card + Native Location QuickReply for GPS Pin Campaign
const buildPinAddressLineMessage = ({ customerName = '', isSamuiPublic = false } = {}) => {
    const greeting = isSamuiPublic
        ? 'สวัสดีค่ะ 💚 (เฉพาะลูกค้าพื้นที่เกาะสมุย)'
        : customerName
            ? `สวัสดีคุณ ${customerName} ค่ะ 💚`
            : 'สวัสดีค่ะ 💚';

    const headerBadge = isSamuiPublic
        ? '🌴 เฉพาะลูกค้าพื้นที่เกาะสมุย • ส่งด่วน 1 ชม.'
        : '📍 บริการส่งด่วน IRIS เกาะสมุย';

    const headerTitle = isSamuiPublic
        ? 'ปักหมุดรับส่งด่วน & สมัครสมาชิก'
        : 'ปักหมุดที่อยู่รับสินค้าล่วงหน้า';

    const bodyText = isSamuiPublic
        ? 'ตอนนี้น้องไอริสเปิดบริการ 🚗 ร้านจัดส่งเอง และ 🛵 ส่งด่วน LINE MAN ภายใน 1 ชม. ทั่วเกาะสมุยแล้วค่ะ! หากคุณอยู่บนเกาะสมุย แตะปักหมุดเก็บไว้ล่วงหน้าได้เลย (ครั้งเดียวใช้ได้ตลอด)'
        : 'ตอนนี้น้องไอริสเปิดบริการ 🚗 ร้านจัดส่งเอง (นัดเวลาได้) และ 🛵 ส่งด่วน LINE MAN ภายใน 1 ชม. ในพื้นที่เกาะสมุยแล้วค่ะ!';

    const buttonLabel = isSamuiPublic
        ? '📝 ลงทะเบียน / ปักหมุดในแอป IRIS'
        : '📝 แก้ไขที่อยู่ / ปักหมุดในแอป IRIS';

    return {
        type: 'flex',
        altText: '📍 ปักหมุดที่อยู่รับส่งด่วน IRIS Clinic เกาะสมุย (ครั้งเดียวใช้ได้ตลอด)',
        contents: {
            type: 'bubble',
            size: 'mega',
            header: {
                type: 'box',
                layout: 'vertical',
                backgroundColor: '#009E60',
                paddingAll: '16px',
                contents: [
                    { type: 'text', text: headerBadge, color: '#D1FAE5', size: 'xs', weight: 'bold', wrap: true },
                    { type: 'text', text: headerTitle, color: '#FFFFFF', size: 'lg', weight: 'bold', margin: 'xs', wrap: true }
                ]
            },
            body: {
                type: 'box',
                layout: 'vertical',
                spacing: 'md',
                paddingAll: '16px',
                contents: [
                    { type: 'text', text: greeting, weight: 'bold', size: 'md', color: '#0F172A', wrap: true },
                    {
                        type: 'text',
                        text: bodyText,
                        size: 'sm',
                        color: '#334155',
                        wrap: true
                    },
                    {
                        type: 'box',
                        layout: 'vertical',
                        backgroundColor: '#F0FDF4',
                        cornerRadius: '12px',
                        paddingAll: '12px',
                        contents: [
                            {
                                type: 'text',
                                text: '✨ แตะปุ่ม "📍 แชร์พิกัดผ่าน LINE ทันที" ด้านล่างเพื่อปักหมุดจากแผนที่ LINE ได้เลย ระบบจะบันทึกพิกัดเข้าที่อยู่จัดส่งของคุณให้อัตโนมัติค่ะ',
                                size: 'xs',
                                color: '#065F46',
                                weight: 'bold',
                                wrap: true
                            }
                        ]
                    }
                ]
            },
            footer: {
                type: 'box',
                layout: 'vertical',
                spacing: 'sm',
                paddingAll: '14px',
                contents: [
                    {
                        type: 'button',
                        style: 'primary',
                        color: '#00B900',
                        height: 'md',
                        action: {
                            type: 'uri',
                            label: buttonLabel,
                            uri: 'https://liff.line.me/1657901378-jqDBnplK?openAddress=1'
                        }
                    }
                ]
            }
        },
        quickReply: {
            items: [
                {
                    type: 'action',
                    action: {
                        type: 'location',
                        label: '📍 แชร์พิกัดผ่าน LINE ทันที'
                    }
                }
            ]
        }
    };
};

// 📍 LINE Flex Push (1-to-1): Invite registered customer to pin GPS delivery address
export const sendPinAddressLineFlex = async (lineUid, customerName = '') => {
    if (!lineUid || String(lineUid).includes('mock')) return false;
    await sendToProxy({
        to: lineUid,
        messages: [buildPinAddressLineMessage({ customerName, isSamuiPublic: false })]
    });
    return true;
};

// 📢 LINE OA Broadcast / Narrowcast (reaches unregistered LINE OA friends too!)
export const broadcastPinAddressLineFlex = async (mode = 'broadcast') => {
    const isNarrowcastSouth = mode === 'narrowcast_south';
    const payload = isNarrowcastSouth
        ? {
            _endpoint: 'narrowcast',
            messages: [buildPinAddressLineMessage({ isSamuiPublic: true })],
            filter: {
                demographic: {
                    type: 'area',
                    oneOf: ['th_05'], // ภาคใต้ (Southern Thailand)
                },
            },
            limit: { upToRemainingQuota: true },
        }
        : {
            _endpoint: 'broadcast',
            messages: [buildPinAddressLineMessage({ isSamuiPublic: true })],
        };

    const res = await fetch('https://asia-southeast1-iris-clinic-app.cloudfunctions.net/lineProxy', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${LINE_TOKEN}`,
        },
        body: JSON.stringify(payload),
    });

    const text = await res.text();
    if (!res.ok) {
        let msg = text;
        try {
            const parsed = JSON.parse(text);
            msg = parsed?.message || text;
        } catch {}
        throw new Error(msg || `HTTP ${res.status}`);
    }
    return true;
};

// 1. Order / POS Notification (Legacy & Standard)
export const sendOrderLineNotification = async (order, newStatus, lineUid, extraMeta = null) => {
    if (!lineUid || String(lineUid).includes('mock')) return;
    
    const statusColors = {
        'รอชำระเงิน': '#64748b', 'รอตรวจสอบ': '#f59e0b', 'รอดำเนินการ': '#f59e0b', 'รอประเมินราคา': '#f59e0b',
        'ชำระเงินแล้ว': '#10b981', 'ยกเลิก': '#ef4444', 'คืนเงินแล้ว': '#7c3aed', 'ยกเลิก/คืนเงิน': '#7c3aed',
        'กำลังจัดส่ง': '#3b82f6', 'จัดส่งแล้ว': '#10b981', 'อนุมัติแล้ว': '#10b981', 'สำเร็จ (ชำระแล้ว)': '#10b981', 'สำเร็จ': '#10b981'
    };

    const statusIcons = {
        'รอชำระเงิน': '💳', 'รอตรวจสอบ': '⏳', 'รอดำเนินการ': '⏳', 'รอประเมินราคา': '💰',
        'ชำระเงินแล้ว': '✅', 'ยกเลิก': '❌', 'คืนเงินแล้ว': '💸', 'ยกเลิก/คืนเงิน': '💸',
        'กำลังจัดส่ง': '🚚', 'จัดส่งแล้ว': '📦', 'อนุมัติแล้ว': '✅', 'สำเร็จ (ชำระแล้ว)': '✅', 'สำเร็จ': '✅'
    };
    
    const color = statusColors[newStatus] || '#000000';
    const icon = statusIcons[newStatus] || '🔔';
    
    let itemBoxes = [];
    if (order.cartItems && order.cartItems.length > 0) {
        itemBoxes = order.cartItems.map((item, idx) => ({
           type: "box", layout: "horizontal", margin: idx === 0 ? "none" : "md", spacing: "md",
           contents: [
              ...(item.image || item.imageUrl || (item.originalItem && item.originalItem.imageUrl) ? [{
                 type: "image", url: item.image || item.imageUrl || (item.originalItem && item.originalItem.imageUrl),
                 size: "xs", aspectRatio: "1:1", flex: 1, gravity: "center"
              }] : [{ type: "box", layout: "vertical", flex: 1, contents: [{ type: "filler" }] }]),
              {
                 type: "box", layout: "vertical", flex: 4, justifyContent: "center",
                 contents: [
                    { type: "text", text: String(item.name || 'สินค้า'), size: "sm", weight: "bold", wrap: true, color: "#333333" },
                    { type: "text", text: `จำนวน: ${item.qty || 1}`, size: "xs", color: "#888888" }
                 ]
              }
           ]
        }));
    } else if (order.courseName || order.itemName) {
        itemBoxes = [{
           type: "box", layout: "horizontal", margin: "none",
           contents: [{
                 type: "box", layout: "vertical", justifyContent: "center",
                 contents: [{ type: "text", text: String(order.courseName || order.itemName), size: "sm", weight: "bold", wrap: true, color: "#333333" }]
           }]
        }];
    } else {
        itemBoxes = [{ type: "text", text: "บริการ/สินค้า", size: "sm", color: "#666666" }];
    }

     const flexMessage = {
       to: lineUid,
       messages: [{
           type: "flex", altText: `อัปเดตคำสั่งซื้อของคุณ: ${newStatus}`,
           contents: {
             type: "bubble", size: "mega",
             header: { type: "box", layout: "vertical", contents: [{ type: "text", text: `อัปเดตคำสั่งซื้อ ${icon}`, color: "#ffffff", weight: "bold", size: "md" }], backgroundColor: color, paddingAll: "12px" },
             body: {
               type: "box", layout: "vertical",
               contents: [
                 { type: "text", text: order.courseName || order.itemName ? (order.courseName || order.itemName) : "รายละเอียดคำสั่งซื้อ", weight: "bold", size: "xl", wrap: true, margin: "md" },
                 { type: "image", url: `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${order.orderNo || order.id}`, size: "xl", aspectRatio: "1:1", margin: "md" },
                 { type: "box", layout: "vertical", margin: "lg", spacing: "sm",
                   contents: [
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "รหัสออเดอร์", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: String(order.orderNo || order.id).substring(0, 12).toUpperCase(), wrap: true, color: "#666666", size: "sm", flex: 5 }] },
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "สถานะ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: newStatus, wrap: true, color: color, weight: "bold", size: "sm", flex: 5 }] },
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "ยอดสุทธิ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: `฿${(Number(order.totalPrice || order.price || order.itemPrice || 0)).toLocaleString()}`, wrap: true, color: "#666666", size: "sm", flex: 5 }] },
                     ...(extraMeta?.refundAmount > 0 ? [
                       { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "ยอดคืนเงิน", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: `฿${Number(extraMeta.refundAmount).toLocaleString()} (${extraMeta.refundMethodLabel || 'คืนเงิน'})`, wrap: true, color: "#7c3aed", weight: "bold", size: "sm", flex: 5 }] }
                     ] : []),
                     ...(extraMeta?.refundReason ? [
                       { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "หมายเหตุ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: String(extraMeta.refundReason), wrap: true, color: "#666666", size: "sm", flex: 5 }] }
                     ] : []),
                     ...(order.trackingNo ? [
                       { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "เลขพัสดุ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: String(order.trackingNo), wrap: true, color: "#0284c7", weight: "bold", size: "sm", flex: 5 }] }
                     ] : [])
                   ]
                 },
                 { type: "separator", margin: "xl" },
                 { type: "box", layout: "vertical", margin: "md", spacing: "sm", contents: itemBoxes }
               ]
             }
           }
         }
       ]
     };
     await sendToProxy(flexMessage);
};

// 2. Booking Notification
export const sendBookingLineNotification = async (booking, status, lineUid, cancelReason = null) => {
    if (!lineUid || String(lineUid).includes('mock')) return;

    const statusColors = {
        'เลื่อนเวลานัดหมาย': '#6366f1',
        'เตือนคิว (อีก 1 ชม.)': '#3b82f6',
        'เตือนคิว (อีก 20 นาที)': '#ef4444',
        'รอการยืนยัน': '#f59e0b',
        'ยืนยันแล้ว': '#14b8a6',
        'รอรับบริการ': '#14b8a6',
        'ยกเลิก': '#ef4444',
        'ยกเลิกฉุกเฉิน': '#dc2626',
        'ยกเลิกโดยลูกค้า': '#ef4444',
        'เสร็จสิ้น': '#10b981',
        'กำลังใช้บริการ': '#f59e0b',
        'กำลังให้บริการ': '#f59e0b',
        'ไม่มาตามนัด': '#64748b'
    };

    const statusIcons = {
        'เลื่อนเวลานัดหมาย': '🗓️',
        'เตือนคิว (อีก 1 ชม.)': '⏰',
        'เตือนคิว (อีก 20 นาที)': '⏰',
        'รอการยืนยัน': '●',
        'ยืนยันแล้ว': '✓',
        'รอรับบริการ': '✓',
        'ยกเลิก': '✕',
        'ยกเลิกฉุกเฉิน': '🚨',
        'ยกเลิกโดยลูกค้า': '✕',
        'เสร็จสิ้น': '✓',
        'กำลังใช้บริการ': '—',
        'กำลังให้บริการ': '—',
        'ไม่มาตามนัด': '✕'
    };

    const color = statusColors[status] || '#14b8a6';
    const icon = statusIcons[status] || '✓';
    const realCancelReason = cancelReason || booking.cancelReason;
    const branchName = booking.branch?.replace(/^สาขา/, '').trim() || 'เฉวง';

    let displayTime = booking.time || '-';
    if (!displayTime.endsWith(' น.') && displayTime !== '-') displayTime += ' น.';

    let displayDate = booking.date || '-';
    if (booking.dateTime && booking.dateTime.includes('T')) {
        const d = new Date(booking.dateTime);
        if (!isNaN(d.getTime())) {
            displayDate = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
            displayTime = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.';
        }
    }

    const ticketNumber = String(booking.ticketNo || booking.id || 'NO_ID');
    const qrData = encodeURIComponent(ticketNumber);

    const flexMessage = {
       to: lineUid,
       messages: [{
           type: 'flex',
           altText: `แจ้งเตือนการจองคิว: ${status}`,
           contents: {
             type: 'bubble',
             size: 'mega',
             header: {
               type: 'box',
               layout: 'vertical',
               backgroundColor: color,
               paddingAll: '16px',
               contents: [
                 {
                   type: 'box',
                   layout: 'horizontal',
                   contents: [
                     {
                       type: 'text',
                       text: `${icon} ${status}`,
                       color: '#ffffff',
                       weight: 'bold',
                       size: 'lg',
                       flex: 1,
                       wrap: true
                     }
                   ]
                 },
                 {
                   type: 'text',
                   text: status === 'เลื่อนเวลานัดหมาย'
                     ? (booking.rescheduleReason ? `เหตุผลที่เลื่อน: ${booking.rescheduleReason}` : 'คลินิกได้ทำการเลื่อนวันและเวลานัดหมายใหม่ของคุณเรียบร้อยแล้ว')
                     : ['ยกเลิก', 'ยกเลิกฉุกเฉิน', 'ยกเลิกโดยลูกค้า'].includes(status)
                       ? 'คิวนี้ได้รับการยกเลิกแล้ว'
                       : 'แสดง E-Ticket นี้ให้พนักงานเมื่อมาถึงสาขา',
                   size: 'xs',
                   color: '#ffffff',
                   margin: 'sm',
                   wrap: true
                 }
               ]
             },
             body: {
               type: 'box',
               layout: 'vertical',
               paddingAll: '20px',
               spacing: 'md',
               contents: [
                 ...(realCancelReason ? [{
                   type: 'box',
                   layout: 'vertical',
                   backgroundColor: '#fee2e2',
                   cornerRadius: 'md',
                   paddingAll: '10px',
                   margin: 'sm',
                   contents: [
                     {
                       type: 'text',
                       text: `สาเหตุ: ${realCancelReason}`,
                       size: 'sm',
                       color: '#991b1b',
                       weight: 'bold',
                       wrap: true
                     }
                   ]
                 }] : []),
                 {
                   type: 'box',
                   layout: 'vertical',
                   backgroundColor: '#f8fafc',
                   cornerRadius: 'xl',
                   paddingAll: '15px',
                   contents: [
                     {
                       type: 'text',
                       text: '⏰ เวลานัดหมาย',
                       size: 'xs',
                       color: '#94a3b8',
                       weight: 'bold'
                     },
                     {
                       type: 'text',
                       text: displayTime,
                       size: 'xxl',
                       weight: 'bold',
                       color: color,
                       margin: 'sm'
                     },
                     {
                       type: 'text',
                       text: displayDate,
                       size: 'sm',
                       color: '#475569',
                       weight: 'bold',
                       margin: 'xs'
                     }
                   ]
                 },
                 { type: 'separator' },
                 {
                   type: 'box',
                   layout: 'vertical',
                   spacing: 'sm',
                   contents: [
                     {
                       type: 'box',
                       layout: 'horizontal',
                       contents: [
                         { type: 'text', text: 'บริการ', color: '#94a3b8', size: 'sm', flex: 2 },
                         { type: 'text', text: String(booking.courseName || booking.serviceName || 'บริการทั่วไป'), weight: 'bold', color: '#334155', size: 'sm', flex: 5, wrap: true, align: 'end' }
                       ]
                     },
                     {
                       type: 'box',
                       layout: 'horizontal',
                       contents: [
                         { type: 'text', text: 'สาขา', color: '#94a3b8', size: 'sm', flex: 2 },
                         { type: 'text', text: branchName, weight: 'bold', color: '#334155', size: 'sm', flex: 5, align: 'end' }
                       ]
                     },
                     {
                       type: 'box',
                       layout: 'horizontal',
                       contents: [
                         { type: 'text', text: 'จำนวน', color: '#94a3b8', size: 'sm', flex: 2 },
                         { type: 'text', text: `${Number(booking.guestsCount || booking.pax || 1)} ท่าน`, weight: 'bold', color: '#334155', size: 'sm', flex: 5, align: 'end' }
                       ]
                     },
                     {
                       type: 'box',
                       layout: 'horizontal',
                       contents: [
                         { type: 'text', text: 'หมายเลขคิว', color: '#94a3b8', size: 'sm', flex: 3 },
                         { type: 'text', text: ticketNumber, weight: 'bold', color: '#334155', size: 'xs', flex: 5, align: 'end' }
                       ]
                     }
                   ]
                 },
                 { type: 'separator' },
                 {
                    type: 'box',
                    layout: 'vertical',
                    paddingTop: '12px',
                    paddingBottom: '4px',
                    contents: [
                      {
                        type: 'text',
                        text: ['ยกเลิก', 'ยกเลิกฉุกเฉิน', 'ยกเลิกโดยลูกค้า'].includes(status)
                          ? 'QR Code หมายเลขคิว'
                          : 'QR Code สำหรับ Check-in',
                        size: 'xs',
                        color: '#94a3b8',
                        weight: 'bold',
                        align: 'center'
                      },
                      {
                        type: 'image',
                        url: `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${qrData}`,
                        size: 'xl',
                        aspectRatio: '1:1',
                        aspectMode: 'cover',
                        align: 'center',
                        margin: 'md'
                      },
                      {
                        type: 'text',
                        text: ticketNumber,
                        size: 'xs',
                        color: '#64748b',
                        weight: 'bold',
                        align: 'center',
                        margin: 'xs'
                      }
                    ]
                  }
               ]
             }
           }
       }]
    };
    await sendToProxy(flexMessage);
};

// 3. POS Checkout / E-Receipt Notification
export const sendPOSCheckoutNotification = async (receipt, lineUid) => {
    if (!lineUid) return;

    let itemBoxes = [];
    if (receipt.items && receipt.items.length > 0) {
        itemBoxes = receipt.items.map((item, idx) => ({
           type: "box", layout: "horizontal", margin: idx === 0 ? "none" : "md",
           contents: [
              { type: "text", text: String(item.name || item.itemName), size: "sm", color: "#333333", flex: 3, wrap: true },
              { type: "text", text: `x${item.qty || 1}`, size: "sm", color: "#888888", flex: 1, align: "center" },
              { type: "text", text: `฿${Number(item.price || item.totalPrice || 0).toLocaleString()}`, size: "sm", color: "#333333", flex: 2, align: "end" }
           ]
        }));
    }

    const flexMessage = {
       to: lineUid,
       messages: [{
           type: "flex", altText: `ขอบคุณที่ใช้บริการ ใบเสร็จรับเงิน ${receipt.receiptNo || 'ใหม่'}`,
           contents: {
             type: "bubble", size: "mega",
             header: { type: "box", layout: "vertical", contents: [{ type: "text", text: `ชำระเงินสำเร็จ ✅`, color: "#ffffff", weight: "bold", size: "md" }], backgroundColor: "#10b981", paddingAll: "12px" },
             body: {
               type: "box", layout: "vertical",
               contents: [
                 { type: "text", text: "IRIS Clinic", weight: "bold", size: "xl", margin: "sm", align: "center", color: "#0d9488" },
                 { type: "text", text: "E-Receipt", size: "xs", align: "center", color: "#aaaaaa" },
                 { type: "separator", margin: "md" },
                 { type: "box", layout: "vertical", margin: "md", spacing: "sm",
                   contents: [
                     { type: "box", layout: "horizontal", contents: [{ type: "text", text: "เลขที่", size: "xs", color: "#aaaaaa" }, { type: "text", text: String(receipt.receiptNo || receipt.id || ''), size: "xs", align: "end", color: "#666666" }] },
                     { type: "box", layout: "horizontal", contents: [{ type: "text", text: "วันที่", size: "xs", color: "#aaaaaa" }, { type: "text", text: new Date().toLocaleString('th-TH'), size: "xs", align: "end", color: "#666666" }] }
                   ]
                 },
                 { type: "separator", margin: "md" },
                 { type: "box", layout: "vertical", margin: "md", spacing: "sm", contents: itemBoxes },
                 { type: "separator", margin: "md" },
                 { type: "box", layout: "vertical", margin: "md", spacing: "sm",
                   contents: [
                     { type: "box", layout: "horizontal", contents: [{ type: "text", text: "ยอดรวม", size: "sm", color: "#666666" }, { type: "text", text: `฿${Number(receipt.totalAmount || 0).toLocaleString()}`, size: "sm", align: "end", color: "#666666" }] },
                     { type: "box", layout: "horizontal", contents: [{ type: "text", text: "ส่วนลด", size: "sm", color: "#ef4444" }, { type: "text", text: `-฿${Number(receipt.discount || 0).toLocaleString()}`, size: "sm", align: "end", color: "#ef4444" }] },
                     { type: "box", layout: "horizontal", margin: "md", contents: [{ type: "text", text: "ยอดสุทธิ", size: "md", weight: "bold", color: "#10b981" }, { type: "text", text: `฿${Number(receipt.finalAmount || 0).toLocaleString()}`, size: "md", weight: "bold", align: "end", color: "#10b981" }] }
                   ]
                 }
               ]
             }
           }
       }]
    };
    await sendToProxy(flexMessage);
};

// 4. Course Deduction Notification
export const sendCourseDeductionNotification = async (courseName, timesUsed, remaining, lineUid) => {
    if (!lineUid) return;

    const remainingText = remaining > 0 ? `เหลืออีก ${remaining} ครั้ง` : 'ใช้ครบแล้ว';
    const remainingColor = remaining > 0 ? '#10b981' : '#ef4444';

    const flexMessage = {
       to: lineUid,
       messages: [{
           type: "flex", altText: `อัปเดตการใช้คอร์ส: ${courseName}`,
           contents: {
             type: "bubble", size: "mega",
             header: { type: "box", layout: "vertical", contents: [{ type: "text", text: `ตัดคอร์สบริการ ✂️`, color: "#ffffff", weight: "bold", size: "md" }], backgroundColor: "#8b5cf6", paddingAll: "12px" },
             body: {
               type: "box", layout: "vertical",
               contents: [
                 { type: "text", text: String(courseName), weight: "bold", size: "lg", wrap: true, margin: "md", color: "#333333" },
                 { type: "box", layout: "vertical", margin: "lg", spacing: "sm",
                   contents: [
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "ใช้ไป", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: `${timesUsed} ครั้ง`, color: "#666666", size: "sm", flex: 5 }] },
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "คงเหลือ", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: remainingText, weight: "bold", color: remainingColor, size: "sm", flex: 5 }] }
                   ]
                 },
                 { type: "text", text: "ขอบคุณที่ไว้วางใจให้เราดูแลความสวยค่ะ 💖", size: "xs", color: "#aaaaaa", wrap: true, margin: "xl", align: "center" }
               ]
             }
           }
       }]
    };
    await sendToProxy(flexMessage);
};

// 5. Reward / Gamification Notification
export const sendRewardLineNotification = async (rewardName, pointsUsed, type, lineUid) => {
    if (!lineUid) return;

    const title = type === 'gamification' ? 'รับรางวัลพิเศษ 🎁' : 'แลกของรางวัลสำเร็จ 🎯';
    const bgColor = type === 'gamification' ? '#f59e0b' : '#ec4899';
    const pointsText = pointsUsed > 0 ? `ใช้ ${pointsUsed} แต้ม` : 'กิจกรรมหมุนวงล้อ';

    const flexMessage = {
       to: lineUid,
       messages: [{
           type: "flex", altText: `แจ้งเตือนรางวัล: ${rewardName}`,
           contents: {
             type: "bubble", size: "mega",
             header: { type: "box", layout: "vertical", contents: [{ type: "text", text: title, color: "#ffffff", weight: "bold", size: "md" }], backgroundColor: bgColor, paddingAll: "12px" },
             body: {
               type: "box", layout: "vertical",
               contents: [
                 { type: "text", text: "ยินดีด้วย!", weight: "bold", size: "xl", color: bgColor, align: "center", margin: "md" },
                 { type: "text", text: "คุณได้รับ", size: "sm", color: "#aaaaaa", align: "center" },
                 { type: "text", text: String(rewardName), weight: "bold", size: "lg", wrap: true, margin: "md", align: "center", color: "#333333" },
                 { type: "separator", margin: "lg" },
                 { type: "box", layout: "vertical", margin: "md", spacing: "sm",
                   contents: [
                     { type: "box", layout: "baseline", spacing: "sm", contents: [{ type: "text", text: "ประเภท", color: "#aaaaaa", size: "sm", flex: 2 }, { type: "text", text: pointsText, color: "#666666", size: "sm", flex: 5 }] }
                   ]
                 },
                 { type: "text", text: "กรุณาแสดงหน้าจอให้พนักงานที่สาขาเพื่อรับสิทธิ์ค่ะ", size: "xs", color: "#aaaaaa", wrap: true, margin: "xl", align: "center" }
               ]
             }
           }
       }]
    };
    await sendToProxy(flexMessage);
};

// 8. Send Real-Time Available Booking Slots Flex Message to a Customer via LINE
export const sendAvailableSlotsLineNotification = async (lineUid, dateStr, thaiDateLabel, branchSummaries = []) => {
    if (!lineUid || String(lineUid).includes('mock') || !branchSummaries.length) return false;
    const LIFF_BASE = 'https://liff.line.me/1657901378-jqDBnplK';

    const bubbles = branchSummaries.slice(0, 10).map((br) => {
        const cleanBranch = String(br.branchName || '').replace(/^สาขา/, '').trim();
        const bookingUrl = `${LIFF_BASE}?page=booking&branch=${encodeURIComponent(cleanBranch)}&date=${encodeURIComponent(dateStr)}`;
        const availableSlots = (br.slots || []).filter((s) => !s.isPassed && s.remaining > 0);
        const bodyContents = [];

        if (br.isHoliday) {
            bodyContents.push({
                type: 'box', layout: 'vertical', backgroundColor: '#fef2f2', cornerRadius: '12px', paddingAll: '16px',
                contents: [
                    { type: 'text', text: '🔴 ร้านหยุดให้บริการในวันนี้', color: '#dc2626', weight: 'bold', size: 'sm', align: 'center' }
                ]
            });
        } else if (availableSlots.length === 0) {
            bodyContents.push({
                type: 'box', layout: 'vertical', backgroundColor: '#f8fafc', cornerRadius: '12px', paddingAll: '16px',
                contents: [
                    { type: 'text', text: '😔 คิวว่างวันนี้เต็มหมดแล้วค่ะ', color: '#475569', weight: 'bold', size: 'sm', align: 'center' }
                ]
            });
        } else {
            bodyContents.push({
                type: 'text',
                text: `🟢 ว่าง ${availableSlots.length} รอบเวลา (แตะเวลาเพื่อจองทันที)`,
                size: 'xs', color: '#0f766e', weight: 'bold'
            });
            for (let i = 0; i < availableSlots.length; i += 3) {
                const chunk = availableSlots.slice(i, i + 3);
                const rowItems = chunk.map((slot) => ({
                    type: 'box', layout: 'vertical', flex: 1,
                    backgroundColor: '#ecfdf5', borderColor: '#6ee7b7', borderWidth: '1px',
                    cornerRadius: '10px', paddingAll: '6px', alignItems: 'center',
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
                bodyContents.push({ type: 'box', layout: 'horizontal', spacing: 'sm', margin: 'sm', contents: rowItems });
            }
        }

        return {
            type: 'bubble',
            size: 'mega',
            header: {
                type: 'box', layout: 'vertical', backgroundColor: '#0d9488', paddingAll: '14px',
                contents: [
                    { type: 'text', text: `📅 คิวว่าง สาขา${cleanBranch}`, color: '#ffffff', weight: 'bold', size: 'md' },
                    { type: 'text', text: thaiDateLabel || dateStr, color: '#ccfbf1', size: 'xs', margin: 'xs' }
                ]
            },
            body: { type: 'box', layout: 'vertical', paddingAll: '14px', contents: bodyContents },
            footer: {
                type: 'box', layout: 'vertical', paddingAll: '12px',
                contents: [{
                    type: 'button', style: 'primary', color: '#0d9488', height: 'sm',
                    action: { type: 'uri', label: `จองคิวสาขา${cleanBranch}`, uri: bookingUrl }
                }]
            }
        };
    });

    const flexMessage = {
        to: lineUid,
        messages: [{
            type: 'flex',
            altText: `ตารางคิวว่าง ${thaiDateLabel || dateStr}`,
            contents: bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles }
        }]
    };
    await sendToProxy(flexMessage);
    return true;
};
