import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { applyBranchFilter, assertBranchAccess, getBranchScope } from '../utils/branchAccess.js';
import { CAIRO_TIMEZONE, cairoDateEndUtc, cairoDateStartUtc } from '../utils/dateTime.js';

function cairoTodayYmd(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO_TIMEZONE }).format(now);
}

export async function getDashboardSummary(user, query = {}) {
    let branchFilter = null;

    if (query.branchId) {
        assertBranchAccess(user, query.branchId);
        branchFilter = { branchId: query.branchId };
    } else {
        const scope = getBranchScope(user);
        if (scope !== null) {
            branchFilter = { branchId: { in: scope } };
        }
    }

    const todayStr = cairoTodayYmd();
    const monthStartStr = `${todayStr.slice(0, 7)}-01`;
    const dayStart = cairoDateStartUtc(todayStr);
    const dayEnd = cairoDateEndUtc(todayStr);
    const monthStart = cairoDateStartUtc(monthStartStr);

    const studentWhere = branchFilter
        ? { ...branchFilter, deletedAt: null }
        : applyBranchFilter(user, { deletedAt: null }, 'branchId');
    const paymentBaseWhere = branchFilter
        ? { ...branchFilter, status: 'COMPLETED', deletedAt: null }
        : applyBranchFilter(user, { status: 'COMPLETED', deletedAt: null }, 'branchId');
    const roomBranchWhere = branchFilter ? { room: branchFilter } : {};

    const [activeStudentsCount, todayAttendanceCount, todayRevAgg, monthRevAgg, todaySessions] =
        await Promise.all([
            prisma.student.count({ where: studentWhere }),
            prisma.attendance.count({
                where: {
                    status: { in: ['PRESENT', 'LATE'] },
                    session: {
                        startsAt: { gte: dayStart, lte: dayEnd },
                        ...roomBranchWhere,
                    },
                },
            }),
            prisma.payment.aggregate({
                _sum: { amount: true },
                where: { ...paymentBaseWhere, paidAt: { gte: dayStart, lte: dayEnd } },
            }),
            prisma.payment.aggregate({
                _sum: { amount: true },
                where: { ...paymentBaseWhere, paidAt: { gte: monthStart, lte: dayEnd } },
            }),
            prisma.session.findMany({
                where: {
                    startsAt: { gte: dayStart, lte: dayEnd },
                    ...roomBranchWhere,
                },
                orderBy: { startsAt: 'asc' },
                take: 20,
                include: {
                    room: { select: { id: true, name: true, branchId: true } },
                    group: {
                        select: {
                            id: true,
                            name: true,
                            course: {
                                select: {
                                    id: true,
                                    subject: true,
                                    instructor: {
                                        select: { id: true, user: { select: { name: true } } },
                                    },
                                },
                            },
                        },
                    },
                    _count: { select: { attendances: true } },
                },
            }),
        ]);

    return {
        date: todayStr,
        activeStudentsCount,
        todayAttendanceCount,
        todayRevenue: new Prisma.Decimal(todayRevAgg._sum?.amount ?? 0).toFixed(2),
        monthRevenue: new Prisma.Decimal(monthRevAgg._sum?.amount ?? 0).toFixed(2),
        todaySessions,
    };
}
