import { formatDateCairo, formatEgp, formatTimeCairo } from './formatters';
import { getCachedCenterName } from './settingsStore';

const ACADEMIC_YEAR_LABELS = {
    '1_PREP': 'الأول الإعدادي',
    '2_PREP': 'الثاني الإعدادي',
    '3_PREP': 'الثالث الإعدادي',
    '1_SEC': 'الأول الثانوي',
    '2_SEC': 'الثاني الثانوي',
    '3_SEC': 'الثالث الثانوي',
};

const PAYMENT_METHOD_LABELS = {
    CASH: 'نقدي',
    VODAFONE_CASH: 'فودافون كاش',
    INSTAPAY: 'إنستا باي',
    BANK_TRANSFER: 'تحويل بنكي',
    PAYMOB: 'دفع إلكتروني',
};

const ATTENDANCE_STATUS_LABELS = {
    PRESENT: 'حاضر',
    LATE: 'متأخر',
    ABSENT: 'غائب',
    EXCUSED: 'بعذر',
};

export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatNowCairo() {
    const now = new Date();
    return `${formatDateCairo(now)} — ${formatTimeCairo(now)}`;
}

function getInitials(name) {
    const parts = String(name || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (parts.length === 0) return 'ط';
    if (parts.length === 1) return parts[0].slice(0, 1);
    return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`;
}

const BASE_PRINT_STYLES = `
    * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    html, body {
        direction: rtl;
        font-family: 'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif;
        background: #ffffff;
        color: #0f172a;
        line-height: 1.5;
    }
    .ltr {
        direction: ltr;
        unicode-bidi: isolate;
    }
    .mono {
        font-family: 'Consolas', 'Courier New', monospace;
    }
    .tabular {
        font-variant-numeric: tabular-nums;
    }
`;

function wrapHtmlDocument({ title, pageCss = '', bodyStyles = '', bodyHtml }) {
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
        ${BASE_PRINT_STYLES}
        ${pageCss}
        ${bodyStyles}
    </style>
</head>
<body>
    ${bodyHtml}
</body>
</html>`;
}

/**
 * Renders a standalone HTML document inside a hidden iframe and triggers
 * the browser print dialog cleanly without printing the host app shell.
 */
export function printHtmlDocument(html) {
    if (typeof document === 'undefined') return false;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';

    document.body.appendChild(iframe);

    const cleanup = () => {
        setTimeout(() => {
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }, 500);
    };

    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) {
        cleanup();
        return false;
    }

    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
        try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
        } finally {
            cleanup();
        }
    };

    // Wait briefly so inline images/SVG settle before print preview opens.
    const images = Array.from(doc.images || []);
    if (images.length === 0) {
        setTimeout(triggerPrint, 80);
    } else {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            setTimeout(triggerPrint, 60);
        };
        let remaining = images.length;
        const onImgDone = () => {
            remaining -= 1;
            if (remaining <= 0) finish();
        };
        images.forEach((img) => {
            if (img.complete) {
                onImgDone();
            } else {
                img.addEventListener('load', onImgDone, { once: true });
                img.addEventListener('error', onImgDone, { once: true });
            }
        });
        setTimeout(finish, 1200);
    }

    return true;
}

// ---------------------------------------------------------------------------
// 1. Student QR ID Card Template (CR80: 85.6mm x 54mm landscape)
// ---------------------------------------------------------------------------

export function buildStudentQrCardHtml(student, qrSvgMarkup = '') {
    const centerName = getCachedCenterName();
    const centerInitial = centerName.trim().slice(0, 1) || 'ش';
    const academicYearLabel =
        ACADEMIC_YEAR_LABELS[student?.academicYear] || student?.academicYear || '—';
    const branchName = student?.branch?.name || 'الفرع الرئيسي';
    const studentName = student?.name || 'طالب';
    const safePhoto =
        student?.photoUrl && /^(https?:|\/|data:image\/)/i.test(String(student.photoUrl).trim())
            ? escapeHtml(student.photoUrl.trim())
            : null;
    const safeSvg =
        typeof qrSvgMarkup === 'string' && qrSvgMarkup.trim().startsWith('<svg')
            ? qrSvgMarkup.trim()
            : '';

    const avatarHtml = safePhoto
        ? `<img src="${safePhoto}" alt="${escapeHtml(studentName)}" class="avatar-img" />`
        : `<div class="avatar-fallback">${escapeHtml(getInitials(studentName))}</div>`;

    const pageCss = `
        @page {
            size: 85.6mm 54mm;
            margin: 0;
        }
    `;

    const bodyStyles = `
        body {
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            background: #ffffff;
        }
        .card {
            width: 85.6mm;
            height: 54mm;
            border: 0.4mm solid #0f766e;
            border-radius: 3mm;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            background: #ffffff;
            position: relative;
        }
        .card-header {
            background: linear-gradient(135deg, #0f766e 0%, #115e59 100%);
            color: #ffffff;
            padding: 2.4mm 3.5mm;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .brand {
            display: flex;
            align-items: center;
            gap: 2mm;
        }
        .brand-logo {
            width: 6mm;
            height: 6mm;
            border-radius: 1.5mm;
            background: rgba(255, 255, 255, 0.18);
            border: 0.25mm solid rgba(255, 255, 255, 0.45);
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 800;
            font-size: 9pt;
        }
        .brand-title {
            font-size: 9pt;
            font-weight: 800;
            letter-spacing: 0;
        }
        .card-tag {
            font-size: 6.5pt;
            font-weight: 700;
            background: rgba(255, 255, 255, 0.2);
            padding: 0.6mm 2mm;
            border-radius: 999px;
        }
        .card-body {
            flex: 1;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 3mm;
            padding: 2.8mm 3.5mm;
        }
        .info-col {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1.4mm;
        }
        .student-top {
            display: flex;
            align-items: center;
            gap: 2.2mm;
        }
        .avatar-img, .avatar-fallback {
            width: 11mm;
            height: 11mm;
            border-radius: 50%;
            flex-shrink: 0;
            border: 0.35mm solid #0f766e;
        }
        .avatar-img {
            object-fit: cover;
        }
        .avatar-fallback {
            background: #f0fdfa;
            color: #0f766e;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 800;
            font-size: 10pt;
        }
        .student-name {
            font-size: 9.5pt;
            font-weight: 800;
            color: #0f172a;
            line-height: 1.25;
            overflow: hidden;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }
        .meta-list {
            display: flex;
            flex-direction: column;
            gap: 0.8mm;
            margin-top: 0.5mm;
        }
        .meta-row {
            font-size: 7pt;
            color: #334155;
            display: flex;
            align-items: center;
            gap: 1.2mm;
        }
        .meta-label {
            color: #64748b;
            font-weight: 600;
        }
        .meta-val {
            font-weight: 700;
            color: #0f172a;
        }
        .qr-col {
            flex-shrink: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            background: #ffffff;
            border: 0.35mm solid #cbd5e1;
            border-radius: 2mm;
            padding: 1.6mm;
        }
        .qr-col svg {
            width: 24mm !important;
            height: 24mm !important;
            display: block;
        }
        .card-footer {
            background: #f8fafc;
            border-top: 0.25mm solid #e2e8f0;
            padding: 1.2mm 3.5mm;
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 6pt;
            color: #475569;
            font-weight: 600;
        }
    `;

    const bodyHtml = `
        <div class="card">
            <div class="card-header">
                <div class="brand">
                    <div class="brand-logo">${escapeHtml(centerInitial)}</div>
                    <div class="brand-title">${escapeHtml(centerName)}</div>
                </div>
                <span class="card-tag">بطاقة طالب</span>
            </div>
            <div class="card-body">
                <div class="info-col">
                    <div class="student-top">
                        ${avatarHtml}
                        <div class="student-name">${escapeHtml(studentName)}</div>
                    </div>
                    <div class="meta-list">
                        <div class="meta-row">
                            <span class="meta-label">الفرع:</span>
                            <span class="meta-val">${escapeHtml(branchName)}</span>
                        </div>
                        <div class="meta-row">
                            <span class="meta-label">الصف:</span>
                            <span class="meta-val">${escapeHtml(academicYearLabel)}</span>
                        </div>
                        ${
                            student?.phone
                                ? `<div class="meta-row">
                                       <span class="meta-label">الموبايل:</span>
                                       <span class="meta-val ltr tabular">${escapeHtml(student.phone)}</span>
                                   </div>`
                                : ''
                        }
                    </div>
                </div>
                <div class="qr-col">
                    ${safeSvg || '<div style="font-size:7pt;color:#b91c1c;">لا يوجد رمز</div>'}
                </div>
            </div>
            <div class="card-footer">
                <span>يُستخدم الكارت لتسجيل الحضور بالمسح الضوئي</span>
                <span>توقيت القاهرة</span>
            </div>
        </div>
    `;

    return wrapHtmlDocument({
        title: `بطاقة طالب — ${studentName}`,
        pageCss,
        bodyStyles,
        bodyHtml,
    });
}

export function printStudentQrCard(student, qrSvgMarkup) {
    const html = buildStudentQrCardHtml(student, qrSvgMarkup);
    return printHtmlDocument(html);
}

// ---------------------------------------------------------------------------
// 2. Payment Receipt Templates (80mm Thermal & Official A4)
// ---------------------------------------------------------------------------

export function buildPaymentReceiptHtml(payment, { format = 'thermal' } = {}) {
    const centerName = getCachedCenterName();
    const centerInitial = centerName.trim().slice(0, 1) || 'ش';
    const isThermal = format === 'thermal';
    const receiptNo = payment?.receiptNo || '—';
    const studentName = payment?.student?.name || '—';
    const branchName = payment?.branch?.name || 'الفرع الرئيسي';
    const courseName = payment?.course?.subject || '—';
    const methodLabel = PAYMENT_METHOD_LABELS[payment?.method] || payment?.method || '—';
    const amountFormatted = formatEgp(payment?.amount);
    const paidDate = payment?.paidAt
        ? formatDateCairo(payment.paidAt)
        : formatDateCairo(new Date());
    const paidTime = payment?.paidAt
        ? formatTimeCairo(payment.paidAt)
        : formatTimeCairo(new Date());
    const cashierName = payment?.createdBy?.name || '—';
    const isVoided = payment?.status === 'VOIDED';
    const periodText =
        payment?.periodStart && payment?.periodEnd
            ? `${formatDateCairo(payment.periodStart)} — ${formatDateCairo(payment.periodEnd)}`
            : payment?.sessionsCount
              ? `${payment.sessionsCount} حصص`
              : null;

    if (isThermal) {
        const pageCss = `
            @page {
                size: 80mm auto;
                margin: 2mm;
            }
        `;
        const bodyStyles = `
            body {
                width: 76mm;
                margin: 0 auto;
                padding: 2mm;
                font-size: 9pt;
                color: #000000;
            }
            .header {
                text-align: center;
                padding-bottom: 2.5mm;
                border-bottom: 0.4mm dashed #334155;
            }
            .center-name {
                font-size: 12pt;
                font-weight: 800;
            }
            .doc-title {
                font-size: 8.5pt;
                font-weight: 700;
                margin-top: 0.8mm;
            }
            .receipt-no {
                margin-top: 1.2mm;
                font-size: 8.5pt;
                font-weight: 700;
                letter-spacing: 0.4px;
            }
            .void-banner {
                margin: 2.5mm 0;
                padding: 1.8mm;
                border: 0.4mm solid #000000;
                text-align: center;
                font-weight: 800;
                font-size: 8.5pt;
                background: #f1f5f9;
            }
            .rows {
                padding: 2.5mm 0;
                border-bottom: 0.4mm dashed #334155;
            }
            .row {
                display: flex;
                justify-content: space-between;
                gap: 2mm;
                margin-bottom: 1.4mm;
            }
            .row:last-child {
                margin-bottom: 0;
            }
            .lbl {
                color: #334155;
                font-weight: 600;
                flex-shrink: 0;
            }
            .val {
                font-weight: 700;
                text-align: end;
            }
            .total-box {
                margin: 2.8mm 0;
                padding: 2.2mm;
                border: 0.5mm solid #000000;
                border-radius: 1.5mm;
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-size: 11pt;
                font-weight: 800;
            }
            .notes {
                font-size: 8pt;
                margin-bottom: 2mm;
                color: #334155;
            }
            .footer {
                text-align: center;
                font-size: 7.5pt;
                color: #334155;
                padding-top: 2mm;
                border-top: 0.4mm dashed #334155;
            }
        `;

        const bodyHtml = `
            <div class="header">
                <div class="center-name">${escapeHtml(centerName)}</div>
                <div class="doc-title">إيصال سداد اشتراك</div>
                <div class="receipt-no mono ltr">${escapeHtml(receiptNo)}</div>
            </div>
            ${
                isVoided
                    ? `<div class="void-banner">إيصال ملغي${payment?.voidReason ? ` — ${escapeHtml(payment.voidReason)}` : ''}</div>`
                    : ''
            }
            <div class="rows">
                <div class="row"><span class="lbl">الفرع:</span><span class="val">${escapeHtml(branchName)}</span></div>
                <div class="row"><span class="lbl">الطالب:</span><span class="val">${escapeHtml(studentName)}</span></div>
                <div class="row"><span class="lbl">الكورس:</span><span class="val">${escapeHtml(courseName)}</span></div>
                <div class="row"><span class="lbl">وسيلة الدفع:</span><span class="val">${escapeHtml(methodLabel)}</span></div>
                ${periodText ? `<div class="row"><span class="lbl">الفترة / الحصص:</span><span class="val">${escapeHtml(periodText)}</span></div>` : ''}
                <div class="row"><span class="lbl">التاريخ:</span><span class="val tabular">${escapeHtml(paidDate)} ${escapeHtml(paidTime)}</span></div>
                <div class="row"><span class="lbl">المحصّل:</span><span class="val">${escapeHtml(cashierName)}</span></div>
            </div>
            <div class="total-box">
                <span>الإجمالي المدفوع</span>
                <span class="tabular">${escapeHtml(amountFormatted)}</span>
            </div>
            ${payment?.notes ? `<div class="notes">ملاحظات: ${escapeHtml(payment.notes)}</div>` : ''}
            <div class="footer">
                <div>شكراً لتعاملكم مع ${escapeHtml(centerName)}</div>
                <div style="margin-top:0.8mm;">تاريخ الطباعة: ${escapeHtml(formatNowCairo())}</div>
            </div>
        `;

        return wrapHtmlDocument({
            title: `إيصال حراري — ${receiptNo}`,
            pageCss,
            bodyStyles,
            bodyHtml,
        });
    }

    // Official A4 Receipt Template
    const pageCss = `
        @page {
            size: A4 portrait;
            margin: 14mm;
        }
    `;
    const bodyStyles = `
        body {
            font-size: 10.5pt;
            color: #0f172a;
        }
        .sheet {
            border: 1.5px solid #cbd5e1;
            border-radius: 10px;
            overflow: hidden;
            position: relative;
        }
        .top-bar {
            background: linear-gradient(135deg, #0f766e 0%, #115e59 100%);
            color: #ffffff;
            padding: 18px 24px;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .brand-wrap {
            display: flex;
            align-items: center;
            gap: 12px;
        }
        .logo {
            width: 44px;
            height: 44px;
            border-radius: 10px;
            background: rgba(255, 255, 255, 0.18);
            border: 1px solid rgba(255, 255, 255, 0.4);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 20px;
            font-weight: 800;
        }
        .center-title {
            font-size: 18px;
            font-weight: 800;
        }
        .center-sub {
            font-size: 12px;
            opacity: 0.9;
        }
        .voucher-meta {
            text-align: end;
        }
        .voucher-label {
            font-size: 14px;
            font-weight: 800;
        }
        .voucher-no {
            margin-top: 4px;
            display: inline-block;
            background: rgba(255, 255, 255, 0.18);
            padding: 3px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 700;
        }
        .content {
            padding: 22px 24px;
        }
        .void-alert {
            margin-bottom: 16px;
            padding: 10px 14px;
            border-radius: 8px;
            background: #fef2f2;
            border: 1px solid #fecaca;
            color: #b91c1c;
            font-weight: 700;
        }
        .info-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px 24px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 14px 18px;
            margin-bottom: 18px;
        }
        .info-item {
            display: flex;
            justify-content: space-between;
            border-bottom: 1px dashed #e2e8f0;
            padding-bottom: 6px;
        }
        .info-item:nth-last-child(-n+2) {
            border-bottom: none;
            padding-bottom: 0;
        }
        .lbl {
            color: #475569;
            font-weight: 600;
        }
        .val {
            font-weight: 700;
            color: #0f172a;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 18px;
        }
        th {
            background: #f1f5f9;
            color: #334155;
            font-weight: 700;
            text-align: start;
            padding: 10px 12px;
            border: 1px solid #cbd5e1;
        }
        td {
            padding: 11px 12px;
            border: 1px solid #cbd5e1;
            font-weight: 600;
        }
        .summary-row {
            display: flex;
            justify-content: flex-end;
            margin-bottom: 22px;
        }
        .summary-box {
            min-width: 240px;
            background: #f0fdfa;
            border: 1.5px solid #0f766e;
            border-radius: 8px;
            padding: 12px 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .summary-box .amount {
            font-size: 16pt;
            font-weight: 800;
            color: #0f766e;
        }
        .signatures {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 32px;
            margin-top: 28px;
            padding-top: 16px;
            border-top: 1px solid #e2e8f0;
        }
        .sig-box {
            text-align: center;
        }
        .sig-line {
            margin: 28px auto 6px;
            width: 70%;
            border-bottom: 1px solid #64748b;
        }
        .sig-label {
            font-size: 9.5pt;
            color: #475569;
            font-weight: 600;
        }
        .footer {
            background: #f8fafc;
            border-top: 1px solid #e2e8f0;
            padding: 10px 24px;
            display: flex;
            justify-content: space-between;
            font-size: 8.5pt;
            color: #64748b;
        }
    `;

    const bodyHtml = `
        <div class="sheet">
            <div class="top-bar">
                <div class="brand-wrap">
                    <div class="logo">${escapeHtml(centerInitial)}</div>
                    <div>
                        <div class="center-title">${escapeHtml(centerName)}</div>
                        <div class="center-sub">${escapeHtml(branchName)}</div>
                    </div>
                </div>
                <div class="voucher-meta">
                    <div class="voucher-label">إيصال سداد رسمي</div>
                    <div class="voucher-no mono ltr">${escapeHtml(receiptNo)}</div>
                </div>
            </div>
            <div class="content">
                ${
                    isVoided
                        ? `<div class="void-alert">تنبيه: هذا الإيصال ملغي${payment?.voidReason ? ` — السبب: ${escapeHtml(payment.voidReason)}` : ''}</div>`
                        : ''
                }
                <div class="info-grid">
                    <div class="info-item"><span class="lbl">اسم الطالب:</span><span class="val">${escapeHtml(studentName)}</span></div>
                    <div class="info-item"><span class="lbl">تاريخ السداد:</span><span class="val tabular">${escapeHtml(paidDate)} — ${escapeHtml(paidTime)}</span></div>
                    <div class="info-item"><span class="lbl">وسيلة الدفع:</span><span class="val">${escapeHtml(methodLabel)}</span></div>
                    <div class="info-item"><span class="lbl">المحصّل:</span><span class="val">${escapeHtml(cashierName)}</span></div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th>البند / الكورس</th>
                            <th>الفترة / التفاصيل</th>
                            <th>المبلغ</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>${escapeHtml(courseName)}</td>
                            <td>${escapeHtml(periodText || 'اشتراك دراسي')}</td>
                            <td class="tabular">${escapeHtml(amountFormatted)}</td>
                        </tr>
                    </tbody>
                </table>

                ${payment?.notes ? `<p style="margin-bottom:14px;color:#334155;"><strong>ملاحظات:</strong> ${escapeHtml(payment.notes)}</p>` : ''}

                <div class="summary-row">
                    <div class="summary-box">
                        <span style="font-weight:700;">الإجمالي المدفوع:</span>
                        <span class="amount tabular">${escapeHtml(amountFormatted)}</span>
                    </div>
                </div>

                <div class="signatures">
                    <div class="sig-box">
                        <div class="sig-line"></div>
                        <div class="sig-label">توقيع المحصّل (${escapeHtml(cashierName)})</div>
                    </div>
                    <div class="sig-box">
                        <div class="sig-line"></div>
                        <div class="sig-label">توقيع ولي الأمر / الطالب</div>
                    </div>
                </div>
            </div>
            <div class="footer">
                <span>إيصال إلكتروني معتمد من نظام إدارة سنتر شاهين</span>
                <span>تاريخ الطباعة: ${escapeHtml(formatNowCairo())}</span>
            </div>
        </div>
    `;

    return wrapHtmlDocument({
        title: `إيصال سداد — ${receiptNo}`,
        pageCss,
        bodyStyles,
        bodyHtml,
    });
}

export function printPaymentReceipt(payment, options = { format: 'thermal' }) {
    const html = buildPaymentReceiptHtml(payment, options);
    return printHtmlDocument(html);
}

// ---------------------------------------------------------------------------
// 3. Daily Cash Closing Report Template (A4)
// ---------------------------------------------------------------------------

export function buildDailyClosingReportHtml(closing) {
    const centerName = getCachedCenterName();
    const branchName = closing?.branch?.name || closing?.branchName || '—';
    const secretaryName = closing?.secretary?.name || closing?.secretaryName || '—';
    const closingDate = closing?.closingDate
        ? formatDateCairo(closing.closingDate)
        : closing?.date
          ? formatDateCairo(`${closing.date}T12:00:00Z`)
          : '—';
    const statusLabel = closing?.isLocked ? 'يومية مقفولة ومؤكدة' : 'مسودة معاينة';
    const breakdown = closing?.breakdownJson || closing?.breakdown || {};

    const breakdownRows = Object.entries(breakdown)
        .filter(([, val]) => Number(val) > 0)
        .map(
            ([method, val]) => `
                <tr>
                    <td>${escapeHtml(PAYMENT_METHOD_LABELS[method] || method)}</td>
                    <td class="tabular">${escapeHtml(formatEgp(val))}</td>
                </tr>
            `,
        )
        .join('');

    const pageCss = `
        @page {
            size: A4 portrait;
            margin: 14mm;
        }
    `;
    const bodyStyles = `
        body { font-size: 10.5pt; color: #0f172a; }
        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 2px solid #0f766e;
            padding-bottom: 12px;
            margin-bottom: 18px;
        }
        .title { font-size: 17pt; font-weight: 800; color: #0f766e; }
        .sub { font-size: 10pt; color: #475569; margin-top: 2px; }
        .badge {
            padding: 5px 12px;
            border-radius: 999px;
            font-size: 9.5pt;
            font-weight: 700;
            background: #f0fdfa;
            color: #0f766e;
            border: 1px solid #0f766e;
        }
        .meta {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 12px 16px;
            margin-bottom: 18px;
        }
        .meta-lbl { font-size: 8.5pt; color: #64748b; }
        .meta-val { font-size: 11pt; font-weight: 700; margin-top: 2px; }
        .kpis {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 12px;
            margin-bottom: 20px;
        }
        .kpi {
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            padding: 12px 14px;
            text-align: center;
        }
        .kpi.primary {
            background: #f0fdfa;
            border-color: #0f766e;
        }
        .kpi-lbl { font-size: 9pt; color: #475569; font-weight: 600; }
        .kpi-val { font-size: 14pt; font-weight: 800; margin-top: 4px; color: #0f172a; }
        .kpi.primary .kpi-val { color: #0f766e; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
        th, td { border: 1px solid #cbd5e1; padding: 9px 12px; text-align: start; }
        th { background: #f1f5f9; font-weight: 700; }
        .sigs {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 32px;
            margin-top: 34px;
        }
        .sig { text-align: center; }
        .sig-line { margin: 28px auto 6px; width: 70%; border-bottom: 1px solid #64748b; }
        .footer {
            margin-top: 28px;
            padding-top: 10px;
            border-top: 1px solid #e2e8f0;
            display: flex;
            justify-content: space-between;
            font-size: 8.5pt;
            color: #64748b;
        }
    `;

    const bodyHtml = `
        <div class="header">
            <div>
                <div class="title">تقرير تقفيل اليومية المالية</div>
                <div class="sub">${escapeHtml(centerName)}</div>
            </div>
            <div class="badge">${escapeHtml(statusLabel)}</div>
        </div>
        <div class="meta">
            <div><div class="meta-lbl">الفرع</div><div class="meta-val">${escapeHtml(branchName)}</div></div>
            <div><div class="meta-lbl">تاريخ اليومية</div><div class="meta-val tabular">${escapeHtml(closingDate)}</div></div>
            <div><div class="meta-lbl">المسؤول</div><div class="meta-val">${escapeHtml(secretaryName)}</div></div>
        </div>
        <div class="kpis">
            <div class="kpi">
                <div class="kpi-lbl">إجمالي النقدي</div>
                <div class="kpi-val tabular">${escapeHtml(formatEgp(closing?.totalCash))}</div>
            </div>
            <div class="kpi">
                <div class="kpi-lbl">إجمالي التحويلات الرقمية</div>
                <div class="kpi-val tabular">${escapeHtml(formatEgp(closing?.totalDigital))}</div>
            </div>
            <div class="kpi primary">
                <div class="kpi-lbl">الإجمالي الكلي</div>
                <div class="kpi-val tabular">${escapeHtml(formatEgp(closing?.totalAmount))}</div>
            </div>
        </div>
        ${
            breakdownRows
                ? `<table>
                       <thead><tr><th>وسيلة الدفع</th><th>المبلغ</th></tr></thead>
                       <tbody>${breakdownRows}</tbody>
                   </table>`
                : ''
        }
        ${closing?.notes ? `<p style="margin-bottom:14px;"><strong>ملاحظات:</strong> ${escapeHtml(closing.notes)}</p>` : ''}
        <div class="sigs">
            <div class="sig"><div class="sig-line"></div><div>توقيع السكرتير / المحصّل</div></div>
            <div class="sig"><div class="sig-line"></div><div>اعتماد مدير الفرع / الإدارة</div></div>
        </div>
        <div class="footer">
            <span>سنتر شاهين التعليمي — التقرير المالي اليومي</span>
            <span>تاريخ الطباعة: ${escapeHtml(formatNowCairo())}</span>
        </div>
    `;

    return wrapHtmlDocument({
        title: `تقرير يومية — ${closingDate}`,
        pageCss,
        bodyStyles,
        bodyHtml,
    });
}

export function printDailyClosingReport(closing) {
    const html = buildDailyClosingReportHtml(closing);
    return printHtmlDocument(html);
}

// ---------------------------------------------------------------------------
// 4. Session Attendance Sheet Template (A4)
// ---------------------------------------------------------------------------

const SESSION_STATUS_LABELS = {
    SCHEDULED: 'مجدولة',
    RESCHEDULED: 'معاد جدولتها',
    CANCELLED: 'ملغاة',
    CLOSED: 'مغلقة',
};

export function buildAttendanceSheetHtml(sheet) {
    const centerName = getCachedCenterName();
    const session = sheet?.session || {};
    const summary = sheet?.summary || {};
    const rows = Array.isArray(sheet?.attendances)
        ? sheet.attendances
        : Array.isArray(sheet?.rows)
          ? sheet.rows
          : [];
    const groupName = session.group?.name || '—';
    const courseName = session.course?.subject || session.group?.course?.subject || '—';
    const instructorName =
        session.course?.instructorName || session.group?.course?.instructor?.user?.name || '—';
    const roomName = session.room?.name || '—';
    const branchName = session.branch?.name || session.room?.branch?.name || '—';
    const statusLabel = SESSION_STATUS_LABELS[session.status] || session.status || '—';
    const sessionDate = session.startsAt ? formatDateCairo(session.startsAt) : '—';
    const sessionTime =
        session.startsAt && session.endsAt
            ? `${formatTimeCairo(session.startsAt)} – ${formatTimeCairo(session.endsAt)}`
            : '—';
    const totalCount = summary.total ?? summary.enrolled ?? rows.length;

    const tableRows = rows
        .map((row, idx) => {
            const yearLabel =
                ACADEMIC_YEAR_LABELS[row.student?.academicYear] || row.student?.academicYear || '—';
            const methodLabel = row.isManual
                ? 'تسجيل يدوي'
                : row.status === 'ABSENT' && !row.scannedAt
                  ? 'غياب تلقائي'
                  : 'مسح QR';
            const noteText = row.manualReason
                ? `${methodLabel} — ${row.manualReason}`
                : methodLabel;

            return `
                <tr>
                    <td class="tabular">${idx + 1}</td>
                    <td style="font-weight:700;">${escapeHtml(row.student?.name || '—')}</td>
                    <td>${escapeHtml(yearLabel)}</td>
                    <td style="font-weight:700;">${escapeHtml(ATTENDANCE_STATUS_LABELS[row.status] || row.status || '—')}</td>
                    <td class="tabular">${row.scannedAt ? escapeHtml(formatTimeCairo(row.scannedAt)) : '—'}</td>
                    <td>${escapeHtml(noteText)}</td>
                </tr>
            `;
        })
        .join('');

    const pageCss = `
        @page {
            size: A4 portrait;
            margin: 12mm;
        }
    `;
    const bodyStyles = `
        body { font-size: 9.5pt; color: #0f172a; }
        .header {
            border-bottom: 2px solid #0f766e;
            padding-bottom: 10px;
            margin-bottom: 14px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            gap: 12px;
        }
        .title { font-size: 16pt; font-weight: 800; color: #0f766e; }
        .sub { font-size: 9.5pt; color: #475569; margin-top: 2px; }
        .meta {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 8px 18px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 10px 14px;
            margin-bottom: 14px;
        }
        .kpis {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 8px;
            margin-bottom: 14px;
        }
        .kpi {
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 7px 6px;
            text-align: center;
        }
        .kpi-lbl { font-size: 8pt; color: #64748b; font-weight: 600; }
        .kpi-val { font-size: 12.5pt; font-weight: 800; margin-top: 2px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: start; }
        th { background: #f1f5f9; font-weight: 700; }
        tr:nth-child(even) td { background: #f8fafc; }
        .footer {
            margin-top: 18px;
            padding-top: 8px;
            border-top: 1px solid #e2e8f0;
            font-size: 8pt;
            color: #64748b;
            display: flex;
            justify-content: space-between;
        }
    `;

    const bodyHtml = `
        <div class="header">
            <div>
                <div class="title">كشف حضور وغياب الحصة</div>
                <div class="sub">${escapeHtml(centerName)} — ${escapeHtml(groupName)} (${escapeHtml(courseName)})</div>
            </div>
            <div style="text-align:end;">
                <div class="sub tabular" style="font-weight:700;color:#0f172a;">${escapeHtml(sessionDate)}</div>
                <div class="sub tabular">${escapeHtml(sessionTime)}</div>
            </div>
        </div>
        <div class="meta">
            <div><strong>المدرس:</strong> ${escapeHtml(instructorName)}</div>
            <div><strong>المادة:</strong> ${escapeHtml(courseName)}</div>
            <div><strong>الفرع / القاعة:</strong> ${escapeHtml(branchName)} — ${escapeHtml(roomName)}</div>
            <div><strong>حالة الحصة:</strong> ${escapeHtml(statusLabel)}</div>
        </div>
        <div class="kpis">
            <div class="kpi"><div class="kpi-lbl">الإجمالي</div><div class="kpi-val tabular">${escapeHtml(totalCount)}</div></div>
            <div class="kpi"><div class="kpi-lbl">حاضر</div><div class="kpi-val tabular">${escapeHtml(summary.present ?? 0)}</div></div>
            <div class="kpi"><div class="kpi-lbl">متأخر</div><div class="kpi-val tabular">${escapeHtml(summary.late ?? 0)}</div></div>
            <div class="kpi"><div class="kpi-lbl">غائب</div><div class="kpi-val tabular">${escapeHtml(summary.absent ?? 0)}</div></div>
            <div class="kpi"><div class="kpi-lbl">بعذر</div><div class="kpi-val tabular">${escapeHtml(summary.excused ?? 0)}</div></div>
        </div>
        <table>
            <thead>
                <tr>
                    <th>#</th>
                    <th>اسم الطالب</th>
                    <th>السنة الدراسية</th>
                    <th>الحالة</th>
                    <th>وقت التسجيل</th>
                    <th>طريقة التسجيل / ملاحظات</th>
                </tr>
            </thead>
            <tbody>
                ${tableRows || '<tr><td colspan="6" style="text-align:center;">لا توجد سجلات حضور</td></tr>'}
            </tbody>
        </table>
        <div class="footer">
            <span>سنتر شاهين التعليمي — كشف الحضور الرسمي</span>
            <span>تاريخ الطباعة: ${escapeHtml(formatNowCairo())}</span>
        </div>
    `;

    return wrapHtmlDocument({
        title: `كشف حضور — ${groupName}`,
        pageCss,
        bodyStyles,
        bodyHtml,
    });
}

export function printAttendanceSheet(sheet) {
    const html = buildAttendanceSheetHtml(sheet);
    return printHtmlDocument(html);
}
