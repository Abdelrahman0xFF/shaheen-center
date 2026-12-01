import 'dotenv/config';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { CAIRO_TIMEZONE, cairoDateStartUtc } from '../src/utils/dateTime.js';

const prisma = new PrismaClient();

async function main() {
    const branch = await prisma.branch.findFirst({
        where: { isActive: true },
        include: { rooms: { where: { isActive: true }, take: 2 } },
    });
    if (!branch || branch.rooms.length === 0) {
        throw new Error('No active branch/room found. Run npm run db:seed first.');
    }

    const room1 = branch.rooms[0];
    const room2 = branch.rooms[1] || branch.rooms[0];
    const passwordHash = await bcrypt.hash('TestPass@2026!', 12);

    // 1. Sample Instructor
    const instrUser = await prisma.user.upsert({
        where: { phone: '01044444444' },
        update: {},
        create: {
            name: 'أ. محمد شاهين',
            phone: '01044444444',
            username: 'instructor.test@shaheen.local',
            passwordHash,
            role: 'INSTRUCTOR',
            isActive: true,
        },
    });

    const instructor = await prisma.instructor.upsert({
        where: { userId: instrUser.id },
        update: {},
        create: {
            userId: instrUser.id,
            subject: 'فيزياء',
            payType: 'PERCENTAGE',
            payValue: '60.00',
        },
    });

    // 2. Sample Courses
    let coursePhysics = await prisma.course.findFirst({
        where: { instructorId: instructor.id, subject: 'فيزياء - الصف الثالث الثانوي' },
    });
    if (!coursePhysics) {
        coursePhysics = await prisma.course.create({
            data: {
                instructorId: instructor.id,
                subject: 'فيزياء - الصف الثالث الثانوي',
                academicYear: '3 ثانوي',
                fee: '350.00',
            },
        });
    }

    let courseMath = await prisma.course.findFirst({
        where: { instructorId: instructor.id, subject: 'رياضيات - الصف الثالث الثانوي' },
    });
    if (!courseMath) {
        courseMath = await prisma.course.create({
            data: {
                instructorId: instructor.id,
                subject: 'رياضيات - الصف الثالث الثانوي',
                academicYear: '3 ثانوي',
                fee: '400.00',
            },
        });
    }

    // 3. Sample Groups & Today's Sessions
    let group1 = await prisma.group.findFirst({
        where: { courseId: coursePhysics.id, name: 'مجموعة السبت والثلاثاء (أ)' },
    });
    if (!group1) {
        group1 = await prisma.group.create({
            data: {
                courseId: coursePhysics.id,
                roomId: room1.id,
                name: 'مجموعة السبت والثلاثاء (أ)',
                daysOfWeek: [2, 6],
                startTime: '16:00',
                endTime: '18:00',
                capacity: room1.capacity,
            },
        });
    }

    let group2 = await prisma.group.findFirst({
        where: { courseId: courseMath.id, name: 'مجموعة الأحد والأربعاء (ب)' },
    });
    if (!group2) {
        group2 = await prisma.group.create({
            data: {
                courseId: courseMath.id,
                roomId: room2.id,
                name: 'مجموعة الأحد والأربعاء (ب)',
                daysOfWeek: [0, 3],
                startTime: '18:30',
                endTime: '20:30',
                capacity: room2.capacity,
            },
        });
    }

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(
        new Date(),
    );
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const dayStartUtc = cairoDateStartUtc(todayStr);

    const s1Start = new Date(dayStartUtc.getTime() + 16 * 3600 * 1000);
    const s1End = new Date(dayStartUtc.getTime() + 18 * 3600 * 1000);
    await prisma.session.upsert({
        where: {
            groupId_date_startsAt: { groupId: group1.id, date: todayDate, startsAt: s1Start },
        },
        update: {},
        create: {
            groupId: group1.id,
            roomId: room1.id,
            date: todayDate,
            startsAt: s1Start,
            endsAt: s1End,
            status: 'SCHEDULED',
        },
    });

    // 4. Sample Parents & Students
    const demoStudents = [
        { name: 'أحمد محمود حسن', phone: '01055555551', parentPhone: '01066666661' },
        { name: 'سارة إبراهيم علي', phone: '01055555552', parentPhone: '01066666662' },
        { name: 'يوسف طارق سمير', phone: '01055555553', parentPhone: '01066666663' },
    ];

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
                    branchId: branch.id,
                    parentId: parent.id,
                    name: s.name,
                    phone: s.phone,
                    parentPhone: s.parentPhone,
                    academicYear: '3 ثانوي',
                    qrToken: crypto.randomBytes(24).toString('base64url'),
                },
            });
        }

        const existingEnrollment = await prisma.enrollment.findFirst({
            where: { studentId: student.id, groupId: group1.id, status: 'ACTIVE' },
        });
        if (!existingEnrollment) {
            await prisma.enrollment.create({
                data: { studentId: student.id, groupId: group1.id, status: 'ACTIVE' },
            });
        }
    }

    console.log('Demo academic & student records ready.');
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
