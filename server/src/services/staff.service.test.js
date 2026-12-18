import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as staffService from './staff.service.js';

const txMock = vi.hoisted(() => ({
    user: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    userBranch: { createMany: vi.fn(), deleteMany: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
}));

const prismaMock = vi.hoisted(() => ({
    user: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
    },
    branch: { findMany: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(txMock)),
}));

const logAuditMock = vi.hoisted(() => vi.fn(async (entry) => entry));
const hashPasswordMock = vi.hoisted(() => vi.fn(async () => 'hashed_pw'));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));
vi.mock('../utils/password.js', () => ({ hashPassword: hashPasswordMock }));

const adminActor = { id: 'admin-1', role: 'ADMIN' };

function makeStaffRow(overrides = {}) {
    return {
        id: 'staff-1',
        name: 'سارة علي',
        phone: '01012345678',
        username: 'sara@shaheen.local',
        role: 'SECRETARY',
        isActive: true,
        passwordHash: 'secret_hash_must_not_leak',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        branches: [{ branchId: 'br-1', branch: { id: 'br-1', name: 'فرع مدينة نصر' } }],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.count.mockResolvedValue(1);
    prismaMock.user.findMany.mockResolvedValue([makeStaffRow()]);
    prismaMock.user.findUnique.mockResolvedValue(makeStaffRow());
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.branch.findMany.mockResolvedValue([{ id: 'br-1' }, { id: 'br-2' }]);

    txMock.user.create.mockResolvedValue(makeStaffRow());
    txMock.user.update.mockResolvedValue(makeStaffRow());
    txMock.user.findUnique.mockResolvedValue(makeStaffRow());
    txMock.userBranch.createMany.mockResolvedValue({ count: 1 });
    txMock.userBranch.deleteMany.mockResolvedValue({ count: 1 });
    txMock.refreshToken.updateMany.mockResolvedValue({ count: 2 });
});

describe('staff.service', () => {
    it('listStaff filters staff roles, applies branchId/search, and strips passwordHash', async () => {
        const res = await staffService.listStaff({
            search: 'سارة',
            branchId: 'br-1',
            isActive: true,
        });

        expect(prismaMock.user.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    role: { in: ['BRANCH_MANAGER', 'SECRETARY'] },
                    isActive: true,
                    branches: { some: { branchId: 'br-1' } },
                }),
            }),
        );
        expect(res.items[0]).not.toHaveProperty('passwordHash');
        expect(res.items[0].branchIds).toEqual(['br-1']);
    });

    it('createStaff rejects duplicate phone, duplicate email, and missing branches', async () => {
        prismaMock.user.findFirst.mockResolvedValueOnce(makeStaffRow());
        await expect(
            staffService.createStaff(adminActor, {
                name: 'سارة',
                phone: '01012345678',
                password: 'Password123!',
                role: 'SECRETARY',
                branchIds: ['br-1'],
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });

        prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(makeStaffRow());
        await expect(
            staffService.createStaff(adminActor, {
                name: 'سارة',
                phone: '01099999999',
                username: 'SARA@shaheen.local',
                password: 'Password123!',
                role: 'SECRETARY',
                branchIds: ['br-1'],
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });

        prismaMock.branch.findMany.mockResolvedValueOnce([]);
        await expect(
            staffService.createStaff(adminActor, {
                name: 'سارة',
                phone: '01099999999',
                password: 'Password123!',
                role: 'SECRETARY',
                branchIds: ['missing-br'],
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'BRANCH_NOT_FOUND' });
    });

    it('createStaff hashes password, assigns deduplicated branches, and writes STAFF_CREATED audit', async () => {
        const created = await staffService.createStaff(adminActor, {
            name: '  سارة علي  ',
            phone: '01012345678',
            username: '  SARA@Shaheen.Local ',
            password: 'Password123!',
            role: 'SECRETARY',
            branchIds: ['br-1', 'br-1'],
        });

        expect(hashPasswordMock).toHaveBeenCalledWith('Password123!');
        expect(txMock.userBranch.createMany).toHaveBeenCalledWith({
            data: [{ userId: 'staff-1', branchId: 'br-1' }],
        });
        expect(created).not.toHaveProperty('passwordHash');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'STAFF_CREATED', entity: 'User' }),
        );
    });

    it('updateStaff bumps tokenVersion and revokes sessions when role or branches change', async () => {
        await staffService.updateStaff(adminActor, 'staff-1', {
            role: 'BRANCH_MANAGER',
            branchIds: ['br-2'],
        });

        expect(txMock.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    role: 'BRANCH_MANAGER',
                    tokenVersion: { increment: 1 },
                }),
            }),
        );
        expect(txMock.refreshToken.updateMany).toHaveBeenCalled();
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'STAFF_UPDATED' }),
        );
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'STAFF_SESSIONS_REVOKED' }),
        );
    });

    it('updateStaff does NOT revoke sessions when only non-privilege fields change', async () => {
        await staffService.updateStaff(adminActor, 'staff-1', { name: 'سارة محمد' });

        expect(txMock.refreshToken.updateMany).not.toHaveBeenCalled();
        expect(logAuditMock).toHaveBeenCalledTimes(1);
    });

    it('toggleStaffStatus blocks self-deactivation and revokes sessions on deactivation', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce(makeStaffRow({ id: 'admin-1' }));
        await expect(
            staffService.toggleStaffStatus(adminActor, 'admin-1', false),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CANNOT_DEACTIVATE_SELF' });

        await staffService.toggleStaffStatus(adminActor, 'staff-1', false);
        expect(txMock.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { isActive: false, tokenVersion: { increment: 1 } },
            }),
        );
        expect(txMock.refreshToken.updateMany).toHaveBeenCalled();
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'STAFF_DEACTIVATED' }),
        );
    });

    it('resetStaffPassword hashes new password, bumps tokenVersion, revokes sessions, and audits', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce({ id: 'staff-1', role: 'SECRETARY' });

        const res = await staffService.resetStaffPassword(adminActor, 'staff-1', 'NewPass123!');

        expect(res).toEqual({ success: true, revokedSessions: 2 });
        expect(txMock.user.update).toHaveBeenCalledWith({
            where: { id: 'staff-1' },
            data: { passwordHash: 'hashed_pw', tokenVersion: { increment: 1 } },
        });
        expect(txMock.refreshToken.updateMany).toHaveBeenCalled();
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'STAFF_PASSWORD_RESET', entity: 'User' }),
        );
    });

    it('resetStaffPassword rejects non-staff or missing targets with 404', async () => {
        prismaMock.user.findUnique.mockResolvedValueOnce({ id: 'adm-2', role: 'ADMIN' });

        await expect(
            staffService.resetStaffPassword(adminActor, 'adm-2', 'NewPass123!'),
        ).rejects.toMatchObject({ statusCode: 404, code: 'RECORD_NOT_FOUND' });
    });
});
