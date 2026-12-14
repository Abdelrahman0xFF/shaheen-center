import { describe, expect, it } from 'vitest';
import {
    buildAttendanceSheetHtml,
    buildDailyClosingReportHtml,
    buildPaymentReceiptHtml,
    buildStudentQrCardHtml,
    escapeHtml,
} from './printTemplates';

describe('printTemplates', () => {
    it('escapes HTML special characters to prevent XSS in printed templates', () => {
        expect(escapeHtml('<script>alert("x")</script>')).toBe(
            '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
        );
    });

    it('builds a standalone RTL CR80 student QR card with localized academic year and SVG', () => {
        const html = buildStudentQrCardHtml(
            {
                name: 'أحمد <test>',
                academicYear: '3_SEC',
                phone: '01012345678',
                branch: { name: 'فرع مدينة نصر' },
            },
            '<svg data-testid="qr"></svg>',
        );

        expect(html).toContain('dir="rtl"');
        expect(html).toContain('size: 85.6mm 54mm');
        expect(html).toContain('أحمد &lt;test&gt;');
        expect(html).toContain('الثالث الثانوي');
        expect(html).toContain('فرع مدينة نصر');
        expect(html).toContain('<svg data-testid="qr"></svg>');
    });

    it('builds 80mm thermal and A4 payment receipt templates including void banner', () => {
        const payment = {
            receiptNo: 'RCP-20261212-ABC123',
            amount: '350.00',
            method: 'CASH',
            status: 'VOIDED',
            voidReason: 'خطأ في المبلغ',
            paidAt: '2026-12-12T10:00:00.000Z',
            student: { name: 'سارة محمد' },
            course: { subject: 'فيزياء' },
            branch: { name: 'الفرع الرئيسي' },
            createdBy: { name: 'سكرتير تجريبي' },
        };

        const thermal = buildPaymentReceiptHtml(payment, { format: 'thermal' });
        expect(thermal).toContain('size: 80mm auto');
        expect(thermal).toContain('RCP-20261212-ABC123');
        expect(thermal).toContain('إيصال ملغي');
        expect(thermal).toContain('سارة محمد');

        const a4 = buildPaymentReceiptHtml(payment, { format: 'a4' });
        expect(a4).toContain('size: A4 portrait');
        expect(a4).toContain('إيصال سداد رسمي');
        expect(a4).toContain('خطأ في المبلغ');
    });

    it('builds A4 daily closing report and attendance sheet templates', () => {
        const closingHtml = buildDailyClosingReportHtml({
            closingDate: '2026-12-12T00:00:00.000Z',
            totalCash: '1200.00',
            totalDigital: '400.00',
            totalAmount: '1600.00',
            isLocked: true,
            branch: { name: 'الفرع الرئيسي' },
            secretary: { name: 'أحمد' },
            breakdownJson: { CASH: '1200.00', INSTAPAY: '400.00' },
        });
        expect(closingHtml).toContain('تقرير تقفيل اليومية المالية');
        expect(closingHtml).toContain('يومية مقفولة ومؤكدة');
        expect(closingHtml).toContain('إنستا باي');

        const sheetHtml = buildAttendanceSheetHtml({
            session: {
                startsAt: '2026-12-12T14:00:00.000Z',
                endsAt: '2026-12-12T16:00:00.000Z',
                status: 'CLOSED',
                room: { name: 'قاعة 1' },
                branch: { name: 'فرع الدقي' },
                group: { name: 'مجموعة السبت' },
                course: { subject: 'رياضيات', instructorName: 'أ. محمود' },
            },
            summary: { total: 2, present: 1, late: 0, absent: 1, excused: 0 },
            attendances: [
                {
                    id: 'att-1',
                    student: { name: 'طالب 1', academicYear: '3_SEC' },
                    status: 'PRESENT',
                    scannedAt: '2026-12-12T14:05:00.000Z',
                    isManual: false,
                },
            ],
        });
        expect(sheetHtml).toContain('كشف حضور وغياب الحصة');
        expect(sheetHtml).toContain('مجموعة السبت');
        expect(sheetHtml).toContain('رياضيات');
        expect(sheetHtml).toContain('أ. محمود');
        expect(sheetHtml).toContain('فرع الدقي');
        expect(sheetHtml).toContain('طالب 1');
        expect(sheetHtml).toContain('الثالث الثانوي');
        expect(sheetHtml).toContain('حاضر');
    });
});
