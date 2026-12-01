import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        student: { count: vi.fn() },
        attendance: { count: vi.fn() },
        payment: { aggregate: vi.fn() },
        session: { findMany: vi.fn() },
    },
}));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));

import { getDashboardSummary } from './dashboard.service.js';

describe('dashboard.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('aggregates KPIs and today sessions respecting branch scope', async () => {
        prismaMock.student.count.mockResolvedValue(42);
        prismaMock.attendance.count.mockResolvedValue(18);
        prismaMock.payment.aggregate
            .mockResolvedValueOnce({ _sum: { amount: '1250.50' } })
            .mockResolvedValueOnce({ _sum: { amount: '9800.00' } });
        prismaMock.session.findMany.mockResolvedValue([{ id: 'sess-1' }]);

        const manager = { id: 'm1', role: 'BRANCH_MANAGER', branchIds: ['b-1'] };
        const summary = await getDashboardSummary(manager, {});

        expect(summary.activeStudentsCount).toBe(42);
        expect(summary.todayAttendanceCount).toBe(18);
        expect(summary.todayRevenue).toBe('1250.50');
        expect(summary.monthRevenue).toBe('9800.00');
        expect(summary.todaySessions).toHaveLength(1);
    });
});
