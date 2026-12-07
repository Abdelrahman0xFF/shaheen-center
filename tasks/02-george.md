# مهام الفرد الثاني (Member 2 — George)

**النطاق (MVP):** `Instructors` + `Courses` + `Groups` + `Schedule Conflict Detection (AC-04)` + `Auto Sessions` + `Cancel/Reschedule Session`

## الملفات الخاصة بك

- **Backend:**
    - `server/src/routes/{instructors,courses,groups,sessions}.routes.js`
    - `server/src/controllers/{instructors,courses,groups,sessions}.controller.js`
    - `server/src/services/{instructors,courses,groups,sessions}.service.js`
- **Frontend:**
    - `client/src/pages/academic/GroupsPage.jsx`
    - `client/src/pages/academic/SessionsPage.jsx`

---

## 1. الواجهة الخلفية — MVP (Backend)

- [x] **المدرسون والمواد (`FR-ORG-03`):**
    - [x] تنفيذ `GET/POST /api/instructors` و `PATCH /api/instructors/:id` (ربط بحساب `User` بدور `INSTRUCTOR` مع `subject`, `payType`, `payValue`).
    - [x] تنفيذ `GET/POST /api/courses` و `PATCH /api/courses/:id` (المادة، المدرس، السنة الدراسية، المصروفات `Decimal`).
- [x] **المجموعات وكشف التعارض (`FR-ORG-04`, `FR-ORG-05`, `AC-04`):**
    - [x] تنفيذ دالة `detectScheduleConflict()` تتحقق من أي تداخل زمني على نفس اليوم لـ **نفس القاعة** أو **نفس المدرس**.
    - [x] تنفيذ `GET/POST /api/groups` و `PATCH /api/groups/:id` مع رفض الحفظ برسالة واضحة (`409 CONFLICT`) عند وجود تعارض.
    - [x] احترام `req.branchScope` (عن طريق `room.branchId`).
- [x] **توليد الحصص وإدارة الاستثناءات (`FR-ORG-07`, `FR-ORG-08`):**
    - [x] تنفيذ `POST /api/groups/:id/generate-sessions`: توليد حصص المجموعة لفترة محددة أو فصل دراسي مع **استبعاد أيام الإجازات (`Holiday`)** تلقائياً وتحويل المواعيد من `Africa/Cairo` إلى `UTC` في `startsAt` / `endsAt`.
    - [x] تنفيذ `GET /api/sessions` (فلترة بالتاريخ / اليوم، الفرع، المجموعة، الحالة) و `GET /api/sessions/:id`.
    - [x] تنفيذ `PATCH /api/sessions/:id/cancel` مع تسجيل السبب وإرسال إشعار عبر `enqueueNotification()` لأولياء أمور المجموعة (`FR-NTF-09`).
    - [x] تنفيذ `PATCH /api/sessions/:id/reschedule` مع التحقق من عدم تعارض الموعد الجديد وإخطار أولياء الأمور.

## 2. الواجهة الأمامية — MVP (Frontend)

- [x] بناء شاشة `GroupsPage.jsx` (بتبويبات أو أقسام: المدرسون | المواد | المجموعات) مع اختيار الفرع، القاعة، المدرس، الأيام، التوقيت، والسعة.
- [x] عرض رسالة تنبيه واضحة للمستخدم عند رفض الحفظ بسبب تعارض قاعة أو مدرس (`FR-ORG-05`).
- [x] زر "توليد الحصص" لكل مجموعة مع اختيار نطاق التاريخ أو الفصل الدراسي.
- [x] بناء شاشة `SessionsPage.jsx` لعرض جدول حصص اليوم/الأسبوع مع أزرار: **إلغاء حصة** و **تعديل موعد حصة**.

## 3. التحقق قبل الإغلاق (Acceptance Checks)

- [x] **`AC-04`:** إنشاء مجموعتين في نفس القاعة أو لنفس المدرس في وقت متداخل يتم منعه برسالة تعارض واضحة.
- [x] توليد الحصص يتجاهل التواريخ المسجلة في جدول `Holiday`.

---

## مهام مؤجلة لما بعد الـ MVP (Post-MVP Backlog)

- [ ] واجهة المدرس ولوحة معلوماته (`UI-07`, `FR-INS-01`, `FR-INS-09`).
- [ ] طلبات الإجازة وتغيير المواعيد وموافقة الأدمن (`FR-INS-07`).
- [ ] إعلانات المدرس لمجموعاته (`FR-INS-08`) والملازم (`FR-PRT-04`).
