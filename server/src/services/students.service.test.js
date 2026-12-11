import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/prisma.js', () => ({
    prisma: {
        student: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        parent: {
            upsert: vi.fn(),
        },
    },
}));

vi.mock('../utils/auditLogger.js', () => ({
    logAudit: vi.fn(),
}));

vi.mock('../utils/encryption.js', () => ({
    encryptSensitive: vi.fn((val) => `enc:${val}`),
    decryptSensitive: vi.fn((val) => val.replace('enc:', '')),
    createBlindIndex: vi.fn((val) => `hash:${val}`),
    generateQrToken: vi.fn(() => 'qr-token-123'),
}));

import { prisma } from '../config/prisma.js';
import { logAudit } from '../utils/auditLogger.js';
import {
    createStudent,
    getQrCardData,
    getStudentProfile,
    listStudents,
    regenerateQr,
    softDeleteStudent,
    updateStudent,
} from './students.service.js';

const instructor = {
    id: 'inst-user-1',
    role: 'INSTRUCTOR',
    branchIds: [],
    instructorProfile: { id: 'inst-1' },
};

const ownedStudentClause = {
    enrollments: {
        some: {
            status: 'ACTIVE',
            group: { course: { instructor: { userId: 'inst-user-1' } } },
        },
    },
};

describe('students.service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('createStudent: rejects duplicate phone with 409 CONFLICT', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            phone: '01012345678',
            nationalIdHash: null,
        });

        await expect(
            createStudent(
                {
                    branchId: 'br-1',
                    name: 'أحمد محمد',
                    phone: '01012345678',
                    parentPhone: '01099999999',
                    academicYear: '3_SEC',
                },
                { id: 'u-1', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT_ERROR' });
    });

    it('getStudentProfile (AC-06): decrypts nationalId for ADMIN and strips it for SECRETARY', async () => {
        const dbStudent = {
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد محمد',
            phone: '01012345678',
            parentPhone: '01099999999',
            academicYear: '3_SEC',
            nationalIdEncrypted: 'enc:29901011234567',
            nationalIdHash: 'hash:29901011234567',
            nationalIdImageUrl: 'https://example.com/id.jpg',
        };

        prisma.student.findFirst.mockResolvedValue(dbStudent);

        const adminResult = await getStudentProfile(
            'stu-1',
            { id: 'u-admin', role: 'ADMIN' },
            null,
        );
        expect(adminResult.nationalId).toBe('29901011234567');

        const secretaryResult = await getStudentProfile(
            'stu-1',
            { id: 'u-sec', role: 'SECRETARY' },
            ['br-1'],
        );
        expect(secretaryResult.nationalId).toBeUndefined();
        expect(secretaryResult.nationalIdEncrypted).toBeUndefined();
        expect(secretaryResult.nationalIdImageUrl).toBeUndefined();
    });

    it('listStudents (AC-06): only ADMIN can search by 14-digit National ID', async () => {
        prisma.student.count.mockResolvedValue(0);
        prisma.student.findMany.mockResolvedValue([]);

        await listStudents({ search: '29901011234567' }, { id: 'u-sec', role: 'SECRETARY' }, [
            'br-1',
        ]);
        const secWhere = prisma.student.count.mock.calls[0][0].where;
        expect(secWhere.OR.some((c) => 'nationalIdHash' in c)).toBe(false);

        await listStudents({ search: '29901011234567' }, { id: 'u-admin', role: 'ADMIN' }, null);
        const adminWhere = prisma.student.count.mock.calls[1][0].where;
        expect(adminWhere.OR.some((c) => c.nationalIdHash === 'hash:29901011234567')).toBe(true);
    });

    it('softDeleteStudent (FR-STU-08): sets deletedAt and logs audit', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد',
            deletedAt: null,
        });
        prisma.student.update.mockResolvedValueOnce({ id: 'stu-1' });

        const res = await softDeleteStudent('stu-1', { id: 'u-admin', role: 'ADMIN' }, null);
        expect(res.deletedAt).toBeInstanceOf(Date);
        expect(prisma.student.update).toHaveBeenCalledWith({
            where: { id: 'stu-1' },
            data: { deletedAt: expect.any(Date) },
        });
        expect(logAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'STUDENT_SOFT_DELETE',
                entityId: 'stu-1',
            }),
        );
    });

    it('regenerateQr (FR-STU-04): updates qrToken and logs audit', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            qrToken: 'old-token',
        });
        prisma.student.update.mockResolvedValueOnce({ id: 'stu-1', qrToken: 'qr-token-123' });

        const res = await regenerateQr('stu-1', { id: 'u-sec', role: 'SECRETARY' }, ['br-1']);
        expect(res.qrToken).toBe('qr-token-123');
        expect(logAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'STUDENT_QR_REGENERATE',
                entityId: 'stu-1',
            }),
        );
    });

    it('createStudent: creates student with encrypted nationalId, upserts parent, and strips nationalId for SECRETARY', async () => {
        prisma.student.findFirst.mockResolvedValueOnce(null);
        prisma.parent.upsert.mockResolvedValueOnce({
            id: 'par-1',
            phone: '01099999999',
            name: 'ولي أمر',
        });
        prisma.student.create.mockResolvedValueOnce({
            id: 'stu-new',
            branchId: 'br-1',
            name: 'يوسف أحمد',
            phone: '01012345678',
            parentPhone: '01099999999',
            academicYear: '3_SEC',
            nationalIdEncrypted: 'enc:30501011234567',
            nationalIdHash: 'hash:30501011234567',
            qrToken: 'qr-token-123',
        });

        const res = await createStudent(
            {
                branchId: 'br-1',
                name: 'يوسف أحمد',
                phone: '+20 101 234 5678',
                parentPhone: '01099999999',
                parentName: 'ولي أمر',
                academicYear: '3_SEC',
                nationalId: '30501011234567',
            },
            { id: 'u-sec', role: 'SECRETARY' },
            ['br-1'],
        );

        expect(res.qrToken).toBe('qr-token-123');
        expect(res.nationalId).toBeUndefined();
        expect(res.nationalIdEncrypted).toBeUndefined();
        expect(prisma.parent.upsert).toHaveBeenCalledTimes(1);
    });

    it('createStudent: rejects invalid Egyptian phone (400) and unauthorized branch (403)', async () => {
        await expect(
            createStudent(
                {
                    branchId: 'br-2',
                    name: 'يوسف',
                    phone: '01012345678',
                    parentPhone: '01099999999',
                    academicYear: '3_SEC',
                },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

        await expect(
            createStudent(
                {
                    branchId: 'br-1',
                    name: 'يوسف',
                    phone: '12345',
                    parentPhone: '01099999999',
                    academicYear: '3_SEC',
                },
                { id: 'u-sec', role: 'SECRETARY' },
                ['br-1'],
            ),
        ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    });

    it('updateStudent & getQrCardData: updates student and returns QR card data', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            phone: '01012345678',
            parentPhone: '01099999999',
        });
        prisma.student.update.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد المحدث',
            nationalIdEncrypted: null,
        });

        const updated = await updateStudent(
            'stu-1',
            { name: 'أحمد المحدث' },
            { id: 'u-sec', role: 'SECRETARY' },
            ['br-1'],
        );
        expect(updated.name).toBe('أحمد المحدث');
        expect(updated.nationalId).toBeUndefined();

        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-1',
            name: 'أحمد المحدث',
            qrToken: 'qr-token-123',
            branch: { id: 'br-1', name: 'الفرع الرئيسي' },
        });
        const card = await getQrCardData('stu-1', { id: 'u-sec', role: 'SECRETARY' }, ['br-1']);
        expect(card.qrToken).toBe('qr-token-123');
    });

    it('listStudents: blocks unauthorized query.branchId (403) and normalizes +20 search', async () => {
        await expect(
            listStudents({ branchId: 'br-2' }, { id: 'u-sec', role: 'SECRETARY' }, ['br-1']),
        ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

        prisma.student.count.mockResolvedValueOnce(0);
        prisma.student.findMany.mockResolvedValueOnce([]);
        await listStudents({ search: '+201098765432' }, { id: 'u-sec', role: 'SECRETARY' }, [
            'br-1',
        ]);
        const where = prisma.student.count.mock.calls[0][0].where;
        expect(where.OR).toEqual(
            expect.arrayContaining([{ phone: '01098765432' }, { parentPhone: '01098765432' }]),
        );
    });

    it('listStudents: scopes INSTRUCTOR to own active courses even with search filters', async () => {
        prisma.student.count.mockResolvedValueOnce(0);
        prisma.student.findMany.mockResolvedValueOnce([]);

        await listStudents({ search: 'أحمد' }, instructor, []);

        const where = prisma.student.count.mock.calls[0][0].where;
        expect(where.branchId).toBeUndefined();
        expect(where.AND).toEqual([ownedStudentClause]);
        expect(where.OR).toEqual(
            expect.arrayContaining([
                { name: { contains: 'أحمد', mode: 'insensitive' } },
                { phone: { contains: 'أحمد' } },
                { parentPhone: { contains: 'أحمد' } },
            ]),
        );
    });

    it('listStudents: returns only safe fields to instructors', async () => {
        prisma.student.count.mockResolvedValueOnce(1);
        prisma.student.findMany.mockResolvedValueOnce([
            {
                id: 'stu-1',
                name: 'طالب آمن',
                phone: '01012345678',
                parentPhone: '01099999999',
                parentId: 'parent-1',
                userId: 'user-1',
                academicYear: '3_SEC',
                photoUrl: 'https://example.com/student.jpg',
                qrToken: 'A'.repeat(32),
                nationalIdEncrypted: 'encrypted-national-id',
                nationalIdHash: 'national-id-hash',
                nationalIdImageUrl: 'https://example.com/national-id.jpg',
                notes: 'internal note',
                deletedAt: null,
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
                branch: { id: 'br-1', name: 'الفرع الرئيسي', internalCode: 'hidden' },
                _count: { enrollments: 4 },
            },
        ]);

        const result = await listStudents({}, instructor, []);

        expect(result.items).toEqual([
            {
                id: 'stu-1',
                name: 'طالب آمن',
                phone: '01012345678',
                academicYear: '3_SEC',
                branch: { name: 'الفرع الرئيسي' },
            },
        ]);
        expect(prisma.student.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                select: {
                    id: true,
                    name: true,
                    phone: true,
                    academicYear: true,
                    branch: { select: { name: true } },
                },
            }),
        );
        expect(prisma.student.findMany.mock.calls[0][0]).not.toHaveProperty('include');

        for (const field of [
            'qrToken',
            'parentPhone',
            'parentId',
            'userId',
            'photoUrl',
            'nationalIdEncrypted',
            'nationalIdHash',
            'nationalIdImageUrl',
            '_count',
        ]) {
            expect(result.items[0]).not.toHaveProperty(field);
        }
    });

    it('listStudents: keeps the existing branch-role projection', async () => {
        prisma.student.count.mockResolvedValueOnce(1);
        prisma.student.findMany.mockResolvedValueOnce([
            {
                id: 'stu-1',
                name: 'طالب الفرع',
                parentPhone: '01099999999',
                branch: { id: 'br-1', name: 'الفرع الرئيسي' },
                _count: { enrollments: 2 },
            },
        ]);

        const result = await listStudents(
            {},
            { id: 'u-sec', role: 'SECRETARY', branchIds: ['br-1'] },
            ['br-1'],
        );

        expect(prisma.student.findMany.mock.calls[0][0]).toHaveProperty('include');
        expect(prisma.student.findMany.mock.calls[0][0]).not.toHaveProperty('select');
        expect(result.items[0]).toMatchObject({
            parentPhone: '01099999999',
            _count: { enrollments: 2 },
        });
    });

    it('listStudents: rejects an instructor-supplied branchId filter', async () => {
        await expect(listStudents({ branchId: 'br-2' }, instructor, [])).rejects.toMatchObject({
            statusCode: 403,
            code: 'FORBIDDEN',
        });

        expect(prisma.student.count).not.toHaveBeenCalled();
        expect(prisma.student.findMany).not.toHaveBeenCalled();
    });

    it('listStudents: leaves ADMIN unrestricted and preserves branch roles', async () => {
        prisma.student.count.mockResolvedValue(0);
        prisma.student.findMany.mockResolvedValue([]);

        await listStudents({}, { id: 'u-admin', role: 'ADMIN', branchIds: [] }, null);
        await listStudents({}, { id: 'u-sec', role: 'SECRETARY', branchIds: ['br-1'] }, ['br-1']);
        await listStudents({}, { id: 'u-mgr', role: 'BRANCH_MANAGER', branchIds: ['br-2'] }, [
            'br-2',
        ]);

        const adminWhere = prisma.student.count.mock.calls[0][0].where;
        const secretaryWhere = prisma.student.count.mock.calls[1][0].where;
        const managerWhere = prisma.student.count.mock.calls[2][0].where;

        expect(adminWhere).not.toHaveProperty('AND');
        expect(adminWhere).not.toHaveProperty('branchId');
        expect(secretaryWhere.branchId).toEqual({ in: ['br-1'] });
        expect(managerWhere.branchId).toEqual({ in: ['br-2'] });
    });

    it('getStudentProfile: instructor cannot access another instructor student', async () => {
        prisma.student.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'stu-1' });

        await expect(getStudentProfile('stu-1', instructor, [])).rejects.toMatchObject({
            statusCode: 403,
            code: 'FORBIDDEN',
        });
    });

    it('getStudentProfile: instructor access requires an ACTIVE owned enrollment', async () => {
        prisma.student.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'stu-1' });

        await expect(getStudentProfile('stu-1', instructor, [])).rejects.toMatchObject({
            statusCode: 403,
            code: 'FORBIDDEN',
        });

        const where = prisma.student.findFirst.mock.calls[0][0].where;
        expect(where.AND).toEqual([ownedStudentClause]);
    });

    it('getStudentProfile: returns a reduced academic projection for INSTRUCTOR', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            name: 'أحمد محمد',
            phone: '01012345678',
            academicYear: '3_SEC',
            photoUrl: null,
            branch: { id: 'br-1', name: 'الفرع الرئيسي' },
            enrollments: [
                {
                    id: 'enr-1',
                    status: 'ACTIVE',
                    group: {
                        id: 'grp-1',
                        name: 'مجموعة أ',
                        course: {
                            id: 'crs-1',
                            subject: 'رياضيات',
                            instructor: { id: 'inst-1', user: { id: 'inst-user-1', name: 'مدرس' } },
                        },
                        room: { id: 'room-1', name: 'قاعة 1' },
                    },
                },
            ],
            attendances: [
                {
                    id: 'att-1',
                    status: 'PRESENT',
                    session: { id: 'ses-1', group: { id: 'grp-1', name: 'مجموعة أ' } },
                },
            ],
        });

        const result = await getStudentProfile('stu-1', instructor, []);
        const args = prisma.student.findFirst.mock.calls[0][0];

        expect(result.name).toBe('أحمد محمد');
        expect(result.enrollments).toHaveLength(1);
        expect(result.attendances).toHaveLength(1);
        expect(args.where.AND).toEqual([ownedStudentClause]);
        expect(args.select).not.toHaveProperty('parent');
        expect(args.select).not.toHaveProperty('parentPhone');
        expect(args.select).not.toHaveProperty('payments');
        expect(args.select).not.toHaveProperty('notifications');
        expect(args.select).not.toHaveProperty('nationalIdEncrypted');
        expect(args.select).not.toHaveProperty('qrToken');
        expect(args.select.enrollments.where).toEqual({
            group: { course: { instructor: { userId: 'inst-user-1' } } },
        });
        expect(args.select.attendances.where).toEqual({
            session: { group: { course: { instructor: { userId: 'inst-user-1' } } } },
        });
        expect(result).not.toHaveProperty('parent');
        expect(result).not.toHaveProperty('parentPhone');
        expect(result).not.toHaveProperty('payments');
        expect(result).not.toHaveProperty('notifications');
    });

    it('getStudentProfile: returns 404 when an instructor targets a missing student', async () => {
        prisma.student.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

        await expect(getStudentProfile('stu-missing', instructor, [])).rejects.toMatchObject({
            statusCode: 404,
            code: 'NOT_FOUND',
        });
    });

    it('getStudentProfile: keeps SECRETARY branch isolation', async () => {
        prisma.student.findFirst.mockResolvedValueOnce({
            id: 'stu-1',
            branchId: 'br-2',
            name: 'طالب فرع آخر',
        });

        await expect(
            getStudentProfile('stu-1', { id: 'u-sec', role: 'SECRETARY', branchIds: ['br-1'] }, [
                'br-1',
            ]),
        ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });
});
