import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as instructorsService from './instructors.service.js';

const prismaMock = vi.hoisted(() => ({
    user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    instructor: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    refreshToken: {
        updateMany: vi.fn(),
    },
    $transaction: vi.fn((fn) => fn(prismaMock)),
}));

const hashPasswordMock = vi.hoisted(() => vi.fn(async () => '$2b$12$hashed'));
const logAuditMock = vi.hoisted(() => vi.fn(async (data) => data));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/password.js', () => ({ hashPassword: hashPasswordMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminActor = { id: 'admin-1', role: 'ADMIN' };

function makeInstructor(overrides = {}) {
    return {
        id: 'ins-1',
        userId: 'user-ins-1',
        subject: 'الرياضيات',
        payType: 'PERCENTAGE',
        payValue: { toString: () => '60.00' },
        bio: null,
        isActive: true,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        user: {
            id: 'user-ins-1',
            name: 'أ. محمود',
            phone: '01012345678',
            username: null,
            role: 'INSTRUCTOR',
            isActive: true,
        },
        _count: { courses: 2 },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation((fn) => fn(prismaMock));
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'user-ins-1' });
    prismaMock.user.update.mockResolvedValue({});
    prismaMock.instructor.count.mockResolvedValue(1);
    prismaMock.instructor.findMany.mockResolvedValue([makeInstructor()]);
    prismaMock.instructor.findUnique.mockResolvedValue(null);
    prismaMock.instructor.create.mockResolvedValue(makeInstructor());
    prismaMock.instructor.update.mockResolvedValue(makeInstructor());
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 0 });
});

describe('instructors.service', () => {
    it('lists instructors with pay details for ADMIN and strips pay details for SECRETARY', async () => {
        const adminRes = await instructorsService.listInstructors(adminActor, {});
        expect(adminRes.items[0].payType).toBe('PERCENTAGE');
        expect(adminRes.items[0].payValue).toBe('60.00');

        const secRes = await instructorsService.listInstructors(
            { id: 'sec-1', role: 'SECRETARY' },
            {},
        );
        expect(secRes.items[0].payType).toBeUndefined();
        expect(secRes.items[0].payValue).toBeUndefined();
    });

    it('creates an instructor with a new INSTRUCTOR user account and logs audit', async () => {
        const created = await instructorsService.createInstructor(adminActor, {
            name: 'أ. محمود',
            phone: '01012345678',
            password: 'StrongPassword123',
            subject: 'الرياضيات',
            payType: 'PERCENTAGE',
            payValue: 60,
        });

        expect(hashPasswordMock).toHaveBeenCalledWith('StrongPassword123');
        expect(prismaMock.user.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ role: 'INSTRUCTOR', phone: '01012345678' }),
            }),
        );
        expect(created.payValue).toBe('60.00');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'INSTRUCTOR_CREATED', entity: 'Instructor' }),
        );
    });

    it('rejects linking a user whose role is not INSTRUCTOR', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            id: 'u-sec',
            role: 'SECRETARY',
            instructorProfile: null,
        });

        await expect(
            instructorsService.createInstructor(adminActor, {
                userId: 'u-sec',
                subject: 'فيزياء',
                payType: 'PER_SESSION',
                payValue: 200,
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_USER_ROLE' });
    });

    it('rejects duplicate phone when creating an instructor', async () => {
        prismaMock.user.findFirst.mockResolvedValue({ id: 'existing' });

        await expect(
            instructorsService.createInstructor(adminActor, {
                name: 'أ. محمود',
                phone: '01012345678',
                password: 'StrongPassword123',
                subject: 'الرياضيات',
                payType: 'PERCENTAGE',
                payValue: 50,
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });
    });

    it('rejects updating PERCENTAGE payValue above 100 and revokes sessions when deactivated', async () => {
        prismaMock.instructor.findUnique.mockResolvedValue(makeInstructor());

        await expect(
            instructorsService.updateInstructor(adminActor, 'ins-1', { payValue: 120 }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

        await instructorsService.updateInstructor(adminActor, 'ins-1', { isActive: false });
        expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledTimes(1);
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'INSTRUCTOR_UPDATED', entityId: 'ins-1' }),
        );
    });
});

describe('instructors.service defensive query filters', () => {
    it('coerces the string "false" to false for isActive', async () => {
        await instructorsService.listInstructors(adminActor, { isActive: 'false' });

        expect(prismaMock.instructor.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: false }),
            }),
        );
    });
});

describe('instructors.service security & branch isolation', () => {
    it('rejects linking an inactive user account when creating an instructor', async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            id: 'u-inactive',
            role: 'INSTRUCTOR',
            isActive: false,
            instructorProfile: null,
        });

        await expect(
            instructorsService.createInstructor(adminActor, {
                userId: 'u-inactive',
                subject: 'فيزياء',
                payType: 'PER_SESSION',
                payValue: 200,
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'USER_INACTIVE' });
    });

    it('blocks BRANCH_MANAGER from updating an instructor outside their branch', async () => {
        prismaMock.instructor.findUnique.mockResolvedValue(
            makeInstructor({
                user: {
                    id: 'user-ins-1',
                    name: 'أ. محمود',
                    phone: '01012345678',
                    username: null,
                    role: 'INSTRUCTOR',
                    isActive: true,
                    branches: [{ branchId: 'branch-2' }],
                },
                courses: [],
            }),
        );

        await expect(
            instructorsService.updateInstructor(
                { id: 'mgr-1', role: 'BRANCH_MANAGER', branchIds: ['branch-1'] },
                'ins-1',
                { subject: 'كيمياء' },
            ),
        ).rejects.toMatchObject({ statusCode: 403, code: 'BRANCH_FORBIDDEN' });
    });

    it('strips contact info (phone/username) when INSTRUCTOR lists instructors', async () => {
        const res = await instructorsService.listInstructors(
            { id: 'other-ins-user', role: 'INSTRUCTOR' },
            {},
        );
        expect(res.items[0].user.phone).toBeUndefined();
        expect(res.items[0].user.username).toBeUndefined();
    });
});
