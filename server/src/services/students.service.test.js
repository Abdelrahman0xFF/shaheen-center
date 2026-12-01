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
});
