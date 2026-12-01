# مهام الفرد الخامس (Member 5 — 3ATEF)

**النطاق (MVP):** `Payments & Receipts (No Hard Delete)` + `Subscription Status` + `Quick Payment Modal` + `Daily Cash Closing` + `Notification Log & Templates` + `Lite Admin Dashboard`

## الملفات الخاصة بك

- **Backend:**
    - `server/src/routes/{payments,closings,notifications,dashboard}.routes.js`
    - `server/src/controllers/{payments,closings,notifications,dashboard}.controller.js`
    - `server/src/services/{payments,closings,notifications,dashboard}.service.js`
- **Frontend:**
    - `client/src/pages/finance/{DashboardPage,PaymentsPage,DailyClosingPage,MessagesPage}.jsx`
    - مكون مشترك للاستقبال والملف: `client/src/components/QuickPaymentModal.jsx` (يستدعيه Member 4 و Member 3)

---

## 1. الواجهة الخلفية — MVP (Backend)

- [x] **المدفوعات والاشتراكات (`FR-PAY-01`, `02`, `03`, `06`, `08`):**
    - [x] تنفيذ `POST /api/payments`: تسجيل دفعة جديدة (`Decimal`)، توليد `receiptNo` فريد (مثل `RCP-20261119-0001`)، تحديد فترة الاشتراك (`periodStart`, `periodEnd`, `sessionsCount`)، تسجيل `logAudit()`، وإرسال إيصال عبر `enqueueNotification()`.
    - [x] تنفيذ `GET /api/payments` (بحث برقم الإيصال أو اسم الطالب + فلترة بالفرع/الوسيلة/التاريخ + Pagination + احترام `req.branchScope`).
    - [x] تنفيذ `GET /api/payments/:id/receipt` لبيانات طباعة/إعادة طباعة الإيصال.
    - [x] تنفيذ `POST /api/payments/:id/void`: عكس/إلغاء القيد بضبط `status = 'VOIDED'`, `voidedAt`, `voidReason`, `voidedById` مع `logAudit()` — **ممنوع الحذف النهائي (`FR-PAY-08`)**.
    - [x] مراجعة وإكمال `getStudentSubscriptionStatus(studentId, courseId)` و `GET /api/payments/students/:studentId/subscription` لخدمة شاشة الاستقبال.
- [x] **تقفيل اليومية (`FR-PAY-07`):**
    - [x] تنفيذ `GET /api/closings/preview`: تجميع مدفوعات اليوم غير المقفولة للسكرتير الحالي حسب وسيلة الدفع (`CASH`, `VODAFONE_CASH`, `INSTAPAY`, `CARD`).
    - [x] تنفيذ `POST /api/closings`: إنشاء `CashClosing` مقفول (`isLocked: true`, `lockedAt: now`) وربط المدفوعات به عبر `cashClosingId` داخل Transaction مع `logAudit()`.
    - [x] تنفيذ `GET /api/closings`: عرض سجل اليوميات المقفولة.
- [x] **سجل الرسائل والقوالب (`FR-NTF-03`, `11`, `13` — بدون Redis/BullMQ في الـ MVP):**
    - [x] مراجعة `enqueueNotification()` في `notifications.service.js` وإكمال `GET /api/notifications` (فلترة بالطالب/النوع/الحالة + Pagination).
    - [x] تنفيذ `GET/PATCH /api/notifications/templates` للسماح للأدمن بتعديل قوالب الرسائل العربية (`{{studentName}}`, `{{amount}}`, `{{time}}`, إلخ).
- [x] **لوحة التحكم المصغّرة (`FR-ADM-10` lite):**
    - [x] تنفيذ `GET /api/dashboard/summary` لإرجاع: إجمالي الطلاب النشطين، حضور اليوم، إيراد اليوم والشهر (`EGP`)، وقائمة حصص اليوم (مع احترام `req.branchScope`).
- [x] **تكامل الدفع الإلكتروني عبر Paymob:**
    - [x] تحديث `schema.prisma` بـ Migration: إضافة `PENDING` و `FAILED` إلى `PaymentStatus` و `PAYMOB` إلى `PaymentMethod`، وإضافة حقول `gatewayOrderId` و `gatewayTransactionId` (`@unique`) على `Payment`.
    - [x] إضافة متغيرات البيئة في `server/.env.example` و `env.js`: `PAYMOB_API_KEY`، `PAYMOB_SECRET_KEY`، `PAYMOB_PUBLIC_KEY`، `PAYMOB_INTEGRATION_ID`، `PAYMOB_HMAC_SECRET`.
    - [x] تنفيذ `POST /api/payments/paymob/checkout`: إنشاء دفعة بحالة `PENDING`، طلب Paymob Intention/Order (تحويل المبلغ للقروش `amount * 100`)، وإرجاع رابط/بيانات الدفع.
    - [x] تنفيذ `POST /api/payments/paymob/webhook` (مسار عام بدون JWT): التحقق الإلزامي من توقيع **HMAC-SHA512**، وتحديث الدفعة بشكل Idempotent من `PENDING` إلى `COMPLETED` مع توليد `receiptNo` وتسجيل `logAudit()` وإرسال الإيصال عبر `enqueueNotification()`.
    - [x] استبعاد مدفوعات `PAYMOB` الأونلاين من معاينة وإقفال درج الكاش اليدوي في `Daily Cash Closing`.

## 2. الواجهة الأمامية — MVP (Frontend)

- [x] بناء مكون **`QuickPaymentModal.jsx`** المشترك (اختيار الكورس، المبلغ، وسيلة الدفع، فترة الاشتراك → حفظ وطباعة الإيصال مباشرة) لاستخدامه في شاشة الاستقبال (Member 4) وملف الطالب (Member 3).
- [x] إضافة خيار **"الدفع أونلاين (Paymob)"** في `QuickPaymentModal.jsx` و/أو صفحة الطالب (`/my`) لفتح رابط الدفع وعرض حالة العملية بعد العودة.
- [x] بناء شاشة `PaymentsPage.jsx`: جدول المدفوعات، زر إلغاء قيد (مع سبب)، ومكون طباعة الإيصال بكلاسي `.print-thermal-80mm` و A4 (`FR-PAY-02`).
- [x] بناء شاشة `DailyClosingPage.jsx`: عرض معاينة متحصلات اليوم حسب وسيلة الدفع وزر **"تأكيد وقفل اليومية"** وسجل اليوميات السابقة.
- [x] بناء شاشة `MessagesPage.jsx`: عرض سجل الرسائل المرسلة/المعلقة + تبويب تعديل قوالب الرسائل العربية.
- [x] بناء شاشة `DashboardPage.jsx` (`UI-04` lite): بطاقات الإحصائيات + جدول حصص اليوم + أزرار وصول سريع.

## 3. التحقق قبل الإغلاق (Acceptance Checks)

- [ ] دفع اشتراك طالب يغيّر حالته فوراً في شاشة الاستقبال من **أحمر (مستحق)** إلى **أخضر (مدفوع)** ويسجل رسالة إيصال في `Notification`.
- [ ] لا يمكن تعديل أو إعادة تقفيل يومية بعد تأكيد قفلها (`FR-PAY-07`).
- [ ] Webhook الخاص بـ Paymob يرفض أي طلب بتوقيع HMAC غير صالح (`401/403`)، ولا يكرر تفعيل الدفعة عند إعادة إرسال نفس الإشعار (Idempotent).

---

## مهام مؤجلة لما بعد الـ MVP (Post-MVP Backlog)

- [ ] تشغيل **BullMQ + Redis Worker** وإرسال فعلي عبر **Zagel API** مع Exponential Backoff (`FR-NTF-02`, `AC-03`).
- [ ] Cron Jobs لتذكيرات الدفع والتقارير الأسبوعية/الشهرية (`FR-NTF-06`, `08`).
- [ ] خطط الأسعار والخصومات (`FR-PAY-04`) والمتأخرات (`Receivables Aging` `FR-PAY-05`).
- [ ] المصروفات (`FR-ADM-05`) ومستحقات المدرسين (`FR-INS-04..06`, `FR-ADM-06`).
- [ ] مقارنة الفروع (`UI-08`, `FR-ADM-04`) وتصدير التقارير `Excel / PDF` (`FR-RPT-01`).
