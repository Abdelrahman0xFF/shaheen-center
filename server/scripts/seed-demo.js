import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { CAIRO_TIMEZONE, cairoDateStartUtc } from '../src/utils/dateTime.js';
import { createBlindIndex, encryptSensitive } from '../src/utils/encryption.js';

const prisma = new PrismaClient();

async function main() {
    console.log('Seeding comprehensive mock data for Shaheen Center...');
    const passwordHash = await bcrypt.hash('TestPass@2026!', 12);

    // 1. Branches & Rooms
    let mainBranch = await prisma.branch.findFirst({
        where: { name: 'الفرع الرئيسي' },
        include: { rooms: true },
    });
    if (!mainBranch) {
        mainBranch = await prisma.branch.create({
            data: {
                name: 'الفرع الرئيسي',
                address: 'القاهرة - مدينة نصر',
                phone: '01000000001',
                rooms: {
                    create: [
                        { name: 'قاعة 1', capacity: 30 },
                        { name: 'قاعة 2', capacity: 25 },
                    ],
                },
            },
            include: { rooms: true },
        });
    }

    let maadiBranch = await prisma.branch.findFirst({
        where: { name: 'فرع المعادي' },
        include: { rooms: true },
    });
    if (!maadiBranch) {
        maadiBranch = await prisma.branch.create({
            data: {
                name: 'فرع المعادي',
                address: 'القاهرة - المعادي - شارع 9',
                phone: '01000000002',
                rooms: {
                    create: [
                        { name: 'قاعة A', capacity: 20 },
                        { name: 'قاعة B', capacity: 15 },
                    ],
                },
            },
            include: { rooms: true },
        });
    }

    const room1 = mainBranch.rooms[0];
    const room2 = mainBranch.rooms[1] || mainBranch.rooms[0];
    const maadiRoom = maadiBranch.rooms[0];

    // 2. Staff, Instructor & Student Users
    const adminUser = await prisma.user.upsert({
        where: { phone: '01011111111' },
        update: { passwordHash, isActive: true, failedLoginAttempts: 0, lockedUntil: null },
        create: {
            name: 'مدير تجريبي',
            phone: '01011111111',
            username: 'admin.test@shaheen.local',
            passwordHash,
            role: 'ADMIN',
            isActive: true,
        },
    });

    const managerUser = await prisma.user.upsert({
        where: { phone: '01022222222' },
        update: { passwordHash, isActive: true, failedLoginAttempts: 0, lockedUntil: null },
        create: {
            name: 'مدير فرع تجريبي',
            phone: '01022222222',
            username: 'manager.test@shaheen.local',
            passwordHash,
            role: 'BRANCH_MANAGER',
            isActive: true,
        },
    });

    const secretaryUser = await prisma.user.upsert({
        where: { phone: '01033333333' },
        update: { passwordHash, isActive: true, failedLoginAttempts: 0, lockedUntil: null },
        create: {
            name: 'سكرتير تجريبي',
            phone: '01033333333',
            username: 'secretary.test@shaheen.local',
            passwordHash,
            role: 'SECRETARY',
            isActive: true,
        },
    });

    for (const u of [managerUser, secretaryUser]) {
        await prisma.userBranch.upsert({
            where: { userId_branchId: { userId: u.id, branchId: mainBranch.id } },
            update: {},
            create: { userId: u.id, branchId: mainBranch.id },
        });
    }

    const instr1User = await prisma.user.upsert({
        where: { phone: '01044444444' },
        update: { passwordHash, isActive: true },
        create: {
            name: 'أ. محمد شاهين',
            phone: '01044444444',
            username: 'instructor.test@shaheen.local',
            passwordHash,
            role: 'INSTRUCTOR',
            isActive: true,
        },
    });

    const instr2User = await prisma.user.upsert({
        where: { phone: '01044444445' },
        update: { passwordHash, isActive: true },
        create: {
            name: 'أ. نهى عبد الرحمن',
            phone: '01044444445',
            username: 'noha.instructor@shaheen.local',
            passwordHash,
            role: 'INSTRUCTOR',
            isActive: true,
        },
    });

    const studentUser = await prisma.user.upsert({
        where: { phone: '01055555551' },
        update: { passwordHash, isActive: true },
        create: {
            name: 'أحمد محمود حسن',
            phone: '01055555551',
            username: 'student.test@shaheen.local',
            passwordHash,
            role: 'STUDENT',
            isActive: true,
        },
    });

    // 3. Academic Term & Holidays
    let activeTerm = await prisma.academicTerm.findFirst({ where: { isActive: true } });
    if (!activeTerm) {
        activeTerm = await prisma.academicTerm.create({
            data: {
                name: 'الفصل الدراسي الأول',
                year: '2026-2027',
                startDate: new Date('2026-09-01T00:00:00.000Z'),
                endDate: new Date('2027-01-31T23:59:59.000Z'),
                isActive: true,
            },
        });
    }

    const demoHolidays = [
        { name: 'عيد القوات المسلحة', date: new Date('2026-10-06T00:00:00.000Z') },
        { name: 'رأس السنة الميلادية', date: new Date('2027-01-01T00:00:00.000Z') },
    ];
    for (const h of demoHolidays) {
        await prisma.holiday.upsert({
            where: { date_name: { date: h.date, name: h.name } },
            update: {},
            create: { ...h, termId: activeTerm.id, isExceptional: false },
        });
    }

    // 4. Instructors & Courses
    const instructor1 = await prisma.instructor.upsert({
        where: { userId: instr1User.id },
        update: {},
        create: {
            userId: instr1User.id,
            subject: 'فيزياء',
            payType: 'PERCENTAGE',
            payValue: '60.00',
            bio: 'مدرس أول فيزياء للثانوية العامة',
        },
    });

    const instructor2 = await prisma.instructor.upsert({
        where: { userId: instr2User.id },
        update: {},
        create: {
            userId: instr2User.id,
            subject: 'كيمياء',
            payType: 'PER_SESSION',
            payValue: '500.00',
            bio: 'مدرسة كيمياء للثانوية العامة',
        },
    });

    const coursePhysics = await prisma.course.upsert({
        where: {
            instructorId_subject_academicYear: {
                instructorId: instructor1.id,
                subject: 'فيزياء - الصف الثالث الثانوي',
                academicYear: '3 ثانوي',
            },
        },
        update: {},
        create: {
            instructorId: instructor1.id,
            subject: 'فيزياء - الصف الثالث الثانوي',
            academicYear: '3 ثانوي',
            fee: '350.00',
        },
    });

    const courseMath = await prisma.course.upsert({
        where: {
            instructorId_subject_academicYear: {
                instructorId: instructor1.id,
                subject: 'رياضيات - الصف الثالث الثانوي',
                academicYear: '3 ثانوي',
            },
        },
        update: {},
        create: {
            instructorId: instructor1.id,
            subject: 'رياضيات - الصف الثالث الثانوي',
            academicYear: '3 ثانوي',
            fee: '400.00',
        },
    });

    const courseChem = await prisma.course.upsert({
        where: {
            instructorId_subject_academicYear: {
                instructorId: instructor2.id,
                subject: 'كيمياء - الصف الثالث الثانوي',
                academicYear: '3 ثانوي',
            },
        },
        update: {},
        create: {
            instructorId: instructor2.id,
            subject: 'كيمياء - الصف الثالث الثانوي',
            academicYear: '3 ثانوي',
            fee: '320.00',
        },
    });

    // 5. Groups across Main Branch & Maadi Branch
    const groupPhysics = await prisma.group.upsert({
        where: {
            courseId_name: { courseId: coursePhysics.id, name: 'مجموعة السبت والثلاثاء (أ)' },
        },
        update: { academicTermId: activeTerm.id },
        create: {
            courseId: coursePhysics.id,
            roomId: room1.id,
            academicTermId: activeTerm.id,
            name: 'مجموعة السبت والثلاثاء (أ)',
            daysOfWeek: [2, 6],
            startTime: '16:00',
            endTime: '18:00',
            capacity: room1.capacity,
        },
    });

    const groupMath = await prisma.group.upsert({
        where: {
            courseId_name: { courseId: courseMath.id, name: 'مجموعة الأحد والأربعاء (ب)' },
        },
        update: { academicTermId: activeTerm.id },
        create: {
            courseId: courseMath.id,
            roomId: room2.id,
            academicTermId: activeTerm.id,
            name: 'مجموعة الأحد والأربعاء (ب)',
            daysOfWeek: [0, 3],
            startTime: '18:30',
            endTime: '20:30',
            capacity: room2.capacity,
        },
    });

    const groupChemMaadi = await prisma.group.upsert({
        where: {
            courseId_name: { courseId: courseChem.id, name: 'مجموعة المعادي المسائية' },
        },
        update: { academicTermId: activeTerm.id },
        create: {
            courseId: courseChem.id,
            roomId: maadiRoom.id,
            academicTermId: activeTerm.id,
            name: 'مجموعة المعادي المسائية',
            daysOfWeek: [1, 4],
            startTime: '17:00',
            endTime: '19:00',
            capacity: maadiRoom.capacity,
        },
    });

    // 6. Sessions (Today & Tomorrow in Cairo time)
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(
        new Date(),
    );
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const dayStartUtc = cairoDateStartUtc(todayStr);

    const sessionPhysicsToday = await prisma.session.upsert({
        where: {
            groupId_date_startsAt: {
                groupId: groupPhysics.id,
                date: todayDate,
                startsAt: new Date(dayStartUtc.getTime() + 16 * 3600 * 1000),
            },
        },
        update: {},
        create: {
            groupId: groupPhysics.id,
            roomId: room1.id,
            date: todayDate,
            startsAt: new Date(dayStartUtc.getTime() + 16 * 3600 * 1000),
            endsAt: new Date(dayStartUtc.getTime() + 18 * 3600 * 1000),
            status: 'SCHEDULED',
        },
    });

    const sessionMathToday = await prisma.session.upsert({
        where: {
            groupId_date_startsAt: {
                groupId: groupMath.id,
                date: todayDate,
                startsAt: new Date(dayStartUtc.getTime() + 18.5 * 3600 * 1000),
            },
        },
        update: {},
        create: {
            groupId: groupMath.id,
            roomId: room2.id,
            date: todayDate,
            startsAt: new Date(dayStartUtc.getTime() + 18.5 * 3600 * 1000),
            endsAt: new Date(dayStartUtc.getTime() + 20.5 * 3600 * 1000),
            status: 'SCHEDULED',
        },
    });

    await prisma.session.upsert({
        where: {
            groupId_date_startsAt: {
                groupId: groupChemMaadi.id,
                date: todayDate,
                startsAt: new Date(dayStartUtc.getTime() + 17 * 3600 * 1000),
            },
        },
        update: {},
        create: {
            groupId: groupChemMaadi.id,
            roomId: maadiRoom.id,
            date: todayDate,
            startsAt: new Date(dayStartUtc.getTime() + 17 * 3600 * 1000),
            endsAt: new Date(dayStartUtc.getTime() + 19 * 3600 * 1000),
            status: 'SCHEDULED',
        },
    });

    // 7. Parents, Students & Enrollments
    const demoStudents = [
        {
            name: 'أحمد محمود حسن',
            phone: '01055555551',
            parentPhone: '01066666661',
            nationalId: '30501011234561',
            branchId: mainBranch.id,
            groupIds: [groupPhysics.id, groupMath.id],
            userId: studentUser.id,
        },
        {
            name: 'سارة إبراهيم علي',
            phone: '01055555552',
            parentPhone: '01066666662',
            nationalId: '30502021234562',
            branchId: mainBranch.id,
            groupIds: [groupPhysics.id],
            userId: null,
        },
        {
            name: 'يوسف طارق سمير',
            phone: '01055555553',
            parentPhone: '01066666663',
            nationalId: '30503031234563',
            branchId: mainBranch.id,
            groupIds: [groupPhysics.id, groupMath.id],
            userId: null,
        },
        {
            name: 'مريم خالد سعيد',
            phone: '01055555554',
            parentPhone: '01066666664',
            nationalId: '30504041234564',
            branchId: mainBranch.id,
            groupIds: [groupMath.id],
            userId: null,
        },
        {
            name: 'عمر وليد فؤاد',
            phone: '01055555555',
            parentPhone: '01066666665',
            nationalId: '30505051234565',
            branchId: maadiBranch.id,
            groupIds: [groupChemMaadi.id],
            userId: null,
        },
        {
            name: 'نور الهدى مصطفى',
            phone: '01055555556',
            parentPhone: '01066666666',
            nationalId: '30506061234566',
            branchId: maadiBranch.id,
            groupIds: [groupChemMaadi.id],
            userId: null,
        },
    ];

    const createdStudents = [];
    for (const s of demoStudents) {
        const parent = await prisma.parent.upsert({
            where: { phone: s.parentPhone },
            update: {},
            create: { name: `ولي أمر ${s.name}`, phone: s.parentPhone },
        });

        let student = await prisma.student.findFirst({
            where: { phone: s.phone, deletedAt: null },
        });
        if (!student) {
            student = await prisma.student.create({
                data: {
                    branchId: s.branchId,
                    parentId: parent.id,
                    userId: s.userId,
                    name: s.name,
                    phone: s.phone,
                    parentPhone: s.parentPhone,
                    academicYear: '3 ثانوي',
                    nationalIdEncrypted: encryptSensitive(s.nationalId),
                    nationalIdHash: createBlindIndex(s.nationalId),
                    qrToken: crypto.randomBytes(24).toString('base64url'),
                },
            });
        } else if (s.userId && !student.userId) {
            student = await prisma.student.update({
                where: { id: student.id },
                data: { userId: s.userId },
            });
        }

        for (const gid of s.groupIds) {
            const existingEnrollment = await prisma.enrollment.findFirst({
                where: { studentId: student.id, groupId: gid, status: 'ACTIVE' },
            });
            if (!existingEnrollment) {
                await prisma.enrollment.create({
                    data: { studentId: student.id, groupId: gid, status: 'ACTIVE' },
                });
            }
        }
        createdStudents.push(student);
    }

    const [stu1, stu2, stu3, stu4, stu5] = createdStudents;

    // 8. Sample Attendance (PRESENT, LATE, ABSENT) on today's Physics session
    const attendanceRows = [
        {
            sessionId: sessionPhysicsToday.id,
            studentId: stu1.id,
            status: 'PRESENT',
            isManual: false,
            scannedAt: new Date(dayStartUtc.getTime() + 15.95 * 3600 * 1000),
            recordedById: secretaryUser.id,
        },
        {
            sessionId: sessionPhysicsToday.id,
            studentId: stu2.id,
            status: 'LATE',
            isManual: false,
            scannedAt: new Date(dayStartUtc.getTime() + 16.3 * 3600 * 1000),
            recordedById: secretaryUser.id,
        },
        {
            sessionId: sessionMathToday.id,
            studentId: stu4.id,
            status: 'ABSENT',
            isManual: true,
            manualReason: 'غياب بعذر',
            recordedById: secretaryUser.id,
        },
    ];

    for (const att of attendanceRows) {
        await prisma.attendance.upsert({
            where: {
                sessionId_studentId: { sessionId: att.sessionId, studentId: att.studentId },
            },
            update: {},
            create: att,
        });
    }

    // 9. Sample Payments (PAID active, EXPIRED, VOIDED; stu3 left DUE with no payment)
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
    const lastMonth = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

    const demoPayments = [
        {
            receiptNo: 'RCP-DEMO-0001',
            studentId: stu1.id,
            courseId: coursePhysics.id,
            branchId: mainBranch.id,
            amount: '350.00',
            method: 'CASH',
            status: 'COMPLETED',
            periodStart: now,
            periodEnd: nextMonth,
            paidAt: now,
            createdById: secretaryUser.id,
        },
        {
            receiptNo: 'RCP-DEMO-0002',
            studentId: stu2.id,
            courseId: coursePhysics.id,
            branchId: mainBranch.id,
            amount: '350.00',
            method: 'VODAFONE_CASH',
            status: 'COMPLETED',
            periodStart: new Date(lastMonth.getTime() - 30 * 24 * 3600 * 1000),
            periodEnd: lastMonth,
            paidAt: lastMonth,
            createdById: secretaryUser.id,
        },
        {
            receiptNo: 'RCP-DEMO-0003',
            studentId: stu4.id,
            courseId: courseMath.id,
            branchId: mainBranch.id,
            amount: '400.00',
            method: 'INSTAPAY',
            status: 'COMPLETED',
            periodStart: now,
            periodEnd: nextMonth,
            paidAt: now,
            createdById: adminUser.id,
        },
        {
            receiptNo: 'RCP-DEMO-0004',
            studentId: stu5.id,
            courseId: courseChem.id,
            branchId: maadiBranch.id,
            amount: '320.00',
            method: 'CARD',
            status: 'COMPLETED',
            periodStart: now,
            periodEnd: nextMonth,
            paidAt: now,
            createdById: adminUser.id,
        },
        {
            receiptNo: 'RCP-DEMO-0005',
            studentId: stu1.id,
            courseId: courseMath.id,
            branchId: mainBranch.id,
            amount: '400.00',
            method: 'CASH',
            status: 'VOIDED',
            voidedAt: now,
            voidReason: 'إيصال تجريبي ملغي للاختبار',
            voidedById: adminUser.id,
            paidAt: now,
            createdById: secretaryUser.id,
        },
    ];

    for (const p of demoPayments) {
        await prisma.payment.upsert({
            where: { receiptNo: p.receiptNo },
            update: {},
            create: p,
        });
    }

    // 10. Sample Notifications
    const demoNotifications = [
        {
            idempotencyKey: 'demo:receipt:1',
            studentId: stu1.id,
            recipientPhone: stu1.parentPhone,
            type: 'PAYMENT_RECEIPT',
            status: 'SENT_MOCK',
            messageBody:
                'تم استلام مبلغ 350.00 ج.م اشتراك الطالب أحمد محمود حسن في فيزياء - الصف الثالث الثانوي. رقم الإيصال: RCP-DEMO-0001.',
            attempts: 1,
            sentAt: now,
        },
        {
            idempotencyKey: 'demo:arrival:1',
            studentId: stu1.id,
            recipientPhone: stu1.parentPhone,
            type: 'ARRIVAL',
            status: 'SENT_MOCK',
            messageBody:
                'ولي أمر الطالب أحمد محمود حسن، نحيطكم علماً بحضور نجلكم حصة فيزياء اليوم في سنتر شاهين.',
            attempts: 1,
            sentAt: now,
        },
        {
            idempotencyKey: 'demo:absence:4',
            studentId: stu4.id,
            recipientPhone: stu4.parentPhone,
            type: 'ABSENCE',
            status: 'QUEUED',
            messageBody:
                'ولي أمر الطالب مريم خالد سعيد، نحيطكم علماً بتغيب نجلكم عن حصة رياضيات اليوم.',
            attempts: 0,
            sentAt: null,
        },
    ];

    for (const n of demoNotifications) {
        await prisma.notification.upsert({
            where: { idempotencyKey: n.idempotencyKey },
            update: {},
            create: n,
        });
    }

    console.log('Comprehensive mock data ready!');
    console.log(
        'Students:',
        createdStudents.map((s) => `${s.name} (QR: ${s.qrToken})`).join(' | '),
    );
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
