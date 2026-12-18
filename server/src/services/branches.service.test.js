import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as branchesService from './branches.service.js';

const prismaMock = vi.hoisted(() => ({
    branch: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    room: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    student: { count: vi.fn() },
    session: { count: vi.fn() },
    group: { aggregate: vi.fn(), count: vi.fn() },
}));

const logAuditMock = vi.hoisted(() => vi.fn(async (entry) => entry));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminUser = { id: 'admin-1', role: 'ADMIN', branchIds: [] };
const managerUser = { id: 'mgr-1', role: 'BRANCH_MANAGER', branchIds: ['br-1'] };

function makeBranch(overrides = {}) {
    return {
        id: 'br-1',
        name: 'فرع مدينة نصر',
        address: 'شارع عباس العقاد',
        phone: '01012345678',
        isActive: true,
        ...overrides,
    };
}

function makeRoom(overrides = {}) {
    return {
        id: 'rm-1',
        branchId: 'br-1',
        name: 'قاعة 1',
        capacity: 30,
        isActive: true,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.branch.count.mockResolvedValue(1);
    prismaMock.branch.findMany.mockResolvedValue([makeBranch()]);
    prismaMock.branch.findUnique.mockResolvedValue(makeBranch());
    prismaMock.branch.findFirst.mockResolvedValue(null);
    prismaMock.branch.create.mockResolvedValue(makeBranch());
    prismaMock.branch.update.mockResolvedValue(makeBranch());

    prismaMock.room.count.mockResolvedValue(0);
    prismaMock.room.findMany.mockResolvedValue([makeRoom()]);
    prismaMock.room.findUnique.mockResolvedValue(makeRoom());
    prismaMock.room.findFirst.mockResolvedValue(null);
    prismaMock.room.create.mockResolvedValue(makeRoom());
    prismaMock.room.update.mockResolvedValue(makeRoom());

    prismaMock.student.count.mockResolvedValue(0);
    prismaMock.session.count.mockResolvedValue(0);
    prismaMock.group.aggregate.mockResolvedValue({ _max: { capacity: 20 } });
    prismaMock.group.count.mockResolvedValue(0);
});

describe('branches.service — Branches', () => {
    it('listBranches scopes branch managers to assigned branches and applies search/isActive filters', async () => {
        const res = await branchesService.listBranches(managerUser, {
            search: 'نصر',
            isActive: true,
            page: 1,
            limit: 10,
        });

        expect(prismaMock.branch.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    isActive: true,
                    id: { in: ['br-1'] },
                }),
            }),
        );
        expect(res.items).toHaveLength(1);
        expect(res.meta.total).toBe(1);
    });

    it('getBranch throws 404 when branch does not exist', async () => {
        prismaMock.branch.findUnique.mockResolvedValue(null);

        await expect(branchesService.getBranch(adminUser, 'missing')).rejects.toMatchObject({
            statusCode: 404,
            code: 'RECORD_NOT_FOUND',
        });
    });

    it('getBranch enforces branch isolation (403 BRANCH_FORBIDDEN)', async () => {
        prismaMock.branch.findUnique.mockResolvedValue(makeBranch({ id: 'br-2' }));

        await expect(branchesService.getBranch(managerUser, 'br-2')).rejects.toMatchObject({
            statusCode: 403,
            code: 'BRANCH_FORBIDDEN',
        });
    });

    it('createBranch rejects duplicate branch names (409 DUPLICATE_ENTRY)', async () => {
        prismaMock.branch.findFirst.mockResolvedValue(makeBranch());

        await expect(
            branchesService.createBranch(adminUser, {
                name: 'فرع مدينة نصر',
                address: 'عنوان',
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });
    });

    it('createBranch trims fields, normalizes blank phone to null, and writes audit log', async () => {
        await branchesService.createBranch(
            adminUser,
            { name: '  فرع جديد  ', address: '  العنوان  ', phone: '   ' },
            { ipAddress: '127.0.0.1' },
        );

        expect(prismaMock.branch.create).toHaveBeenCalledWith({
            data: {
                name: 'فرع جديد',
                address: 'العنوان',
                phone: null,
                isActive: true,
            },
        });
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'BRANCH_CREATED', entity: 'Branch' }),
        );
    });

    it('updateBranch blocks deactivation when branch has active students, future sessions, or active rooms', async () => {
        prismaMock.student.count.mockResolvedValue(2);

        await expect(
            branchesService.updateBranch(adminUser, 'br-1', { isActive: false }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'BRANCH_HAS_ACTIVE_DATA' });
        expect(prismaMock.branch.update).not.toHaveBeenCalled();
    });

    it('updateBranch rejects duplicate name and succeeds with audit log when valid', async () => {
        prismaMock.branch.findFirst.mockResolvedValueOnce(makeBranch({ id: 'br-2' }));
        await expect(
            branchesService.updateBranch(adminUser, 'br-1', { name: 'مكرر' }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });

        prismaMock.branch.findFirst.mockResolvedValueOnce(null);
        await branchesService.updateBranch(adminUser, 'br-1', {
            name: 'فرع محدث',
            isActive: false,
        });
        expect(prismaMock.branch.update).toHaveBeenCalled();
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'BRANCH_UPDATED', entity: 'Branch' }),
        );
    });
});

describe('branches.service — Rooms', () => {
    it('listRooms blocks access to foreign branch and inactive branch', async () => {
        await expect(branchesService.listRooms(managerUser, 'br-2')).rejects.toMatchObject({
            statusCode: 403,
        });

        prismaMock.branch.findUnique.mockResolvedValueOnce({ id: 'br-1', isActive: false });
        await expect(branchesService.listRooms(managerUser, 'br-1')).rejects.toMatchObject({
            statusCode: 409,
            code: 'BRANCH_INACTIVE',
        });
    });

    it('createRoom rejects inactive branch and duplicate room name, succeeds with audit', async () => {
        prismaMock.branch.findUnique.mockResolvedValueOnce({ id: 'br-1', isActive: false });
        await expect(
            branchesService.createRoom(adminUser, 'br-1', { name: 'قاعة 1', capacity: 25 }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'BRANCH_INACTIVE' });

        prismaMock.room.findFirst.mockResolvedValueOnce(makeRoom());
        await expect(
            branchesService.createRoom(adminUser, 'br-1', { name: 'قاعة 1', capacity: 25 }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });

        await branchesService.createRoom(adminUser, 'br-1', { name: 'قاعة 2', capacity: 40 });
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'ROOM_CREATED', entity: 'Room' }),
        );
    });

    it('updateRoom blocks capacity drop below active group max capacity', async () => {
        prismaMock.group.aggregate.mockResolvedValue({ _max: { capacity: 35 } });

        await expect(
            branchesService.updateRoom(adminUser, 'rm-1', { capacity: 25 }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CAPACITY_TOO_LOW' });
    });

    it('updateRoom blocks reactivation when parent branch is inactive', async () => {
        prismaMock.room.findUnique.mockResolvedValue(makeRoom({ isActive: false }));
        prismaMock.branch.findUnique.mockResolvedValue({ isActive: false });

        await expect(
            branchesService.updateRoom(adminUser, 'rm-1', { isActive: true }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'BRANCH_INACTIVE' });
    });

    it('updateRoom blocks deactivation when room has future sessions or active groups', async () => {
        prismaMock.group.count.mockResolvedValue(1);

        await expect(
            branchesService.updateRoom(adminUser, 'rm-1', { isActive: false }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'ROOM_HAS_ACTIVE_DATA' });
    });

    it('updateRoom updates room and logs ROOM_UPDATED when all guards pass', async () => {
        await branchesService.updateRoom(adminUser, 'rm-1', {
            name: 'قاعة محدثة',
            capacity: 40,
            isActive: false,
        });

        expect(prismaMock.room.update).toHaveBeenCalledWith({
            where: { id: 'rm-1' },
            data: { name: 'قاعة محدثة', capacity: 40, isActive: false },
        });
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'ROOM_UPDATED', entity: 'Room' }),
        );
    });
});
