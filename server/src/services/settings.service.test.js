import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as settingsService from './settings.service.js';

const txMock = vi.hoisted(() => ({
    setting: { upsert: vi.fn() },
    academicTerm: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    group: { count: vi.fn() },
}));

const prismaMock = vi.hoisted(() => ({
    setting: { findMany: vi.fn() },
    academicTerm: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
    },
    holiday: {
        count: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    auditLog: { count: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(txMock)),
}));

const logAuditMock = vi.hoisted(() => vi.fn(async (entry) => entry));

vi.mock('../config/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../utils/auditLogger.js', () => ({ logAudit: logAuditMock }));

const adminActor = { id: 'admin-1', role: 'ADMIN' };

function makeTerm(overrides = {}) {
    return {
        id: 'term-1',
        name: 'الفصل الأول',
        year: '2026/2027',
        startDate: new Date('2026-09-01T00:00:00.000Z'),
        endDate: new Date('2027-01-31T00:00:00.000Z'),
        isActive: true,
        ...overrides,
    };
}

function makeHoliday(overrides = {}) {
    return {
        id: 'hol-1',
        termId: 'term-1',
        name: 'إجازة رسمية',
        date: new Date('2026-10-06T00:00:00.000Z'),
        isExceptional: false,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.setting.findMany.mockResolvedValue([]);
    prismaMock.academicTerm.count.mockResolvedValue(1);
    prismaMock.academicTerm.findMany.mockResolvedValue([makeTerm()]);
    prismaMock.academicTerm.findUnique.mockResolvedValue(makeTerm());
    txMock.academicTerm.findFirst.mockResolvedValue(null);
    txMock.academicTerm.create.mockResolvedValue(makeTerm());
    txMock.academicTerm.update.mockResolvedValue(makeTerm());
    txMock.group.count.mockResolvedValue(0);

    prismaMock.holiday.count.mockResolvedValue(1);
    prismaMock.holiday.findMany.mockResolvedValue([makeHoliday()]);
    prismaMock.holiday.findUnique.mockResolvedValue(makeHoliday());
    prismaMock.holiday.findFirst.mockResolvedValue(null);
    prismaMock.holiday.create.mockResolvedValue(makeHoliday());
    prismaMock.holiday.update.mockResolvedValue(makeHoliday());
    prismaMock.holiday.delete.mockResolvedValue(makeHoliday());

    prismaMock.auditLog.count.mockResolvedValue(1);
    prismaMock.auditLog.findMany.mockResolvedValue([{ id: 'aud-1', action: 'SETTINGS_UPDATED' }]);
});

describe('settings.service — Typed Settings', () => {
    it('getSettings returns defaults when DB is empty and parses persisted rows', async () => {
        const defaults = await settingsService.getSettings();
        expect(defaults).toMatchObject({
            late_threshold_minutes: 10,
            absence_alert_minutes: 30,
            working_days: [0, 1, 2, 3, 4],
            currency: 'EGP',
            timezone: 'Africa/Cairo',
        });

        prismaMock.setting.findMany.mockResolvedValue([
            { key: 'late_threshold_minutes', value: '15' },
            { key: 'working_days', value: '0,2,4,9' },
            { key: 'center_name', value: 'سنتر شاهين المطور' },
        ]);
        const custom = await settingsService.getSettings();
        expect(custom.late_threshold_minutes).toBe(15);
        expect(custom.working_days).toEqual([0, 2, 4]);
        expect(custom.center_name).toBe('سنتر شاهين المطور');
    });

    it('updateSettings skips transaction & audit when no values changed', async () => {
        await settingsService.updateSettings(adminActor, { late_threshold_minutes: 10 });

        expect(prismaMock.$transaction).not.toHaveBeenCalled();
        expect(logAuditMock).not.toHaveBeenCalled();
    });

    it('updateSettings upserts only changed keys (sorting working_days) and writes audit log', async () => {
        await settingsService.updateSettings(
            adminActor,
            { late_threshold_minutes: 20, working_days: [4, 1, 0] },
            { ipAddress: '10.0.0.1' },
        );

        expect(txMock.setting.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { key: 'late_threshold_minutes' },
                update: { value: '20' },
            }),
        );
        expect(txMock.setting.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { key: 'working_days' },
                update: { value: '0,1,4' },
            }),
        );
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'SETTINGS_UPDATED', entity: 'Setting' }),
        );
    });
});

describe('settings.service — Academic Terms', () => {
    it('createTerm rejects invalid date range and rejects duplicate active term', async () => {
        await expect(
            settingsService.createTerm(adminActor, {
                name: 'خطأ',
                year: '2026',
                startDate: '2026-10-01',
                endDate: '2026-09-01',
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

        txMock.academicTerm.findFirst.mockResolvedValueOnce(makeTerm());
        await expect(
            settingsService.createTerm(adminActor, {
                name: 'الفصل الثاني',
                year: '2026',
                startDate: '2026-09-01',
                endDate: '2026-12-01',
                isActive: true,
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'ACTIVE_TERM_EXISTS' });
    });

    it('createTerm creates term and logs ACADEMIC_TERM_CREATED', async () => {
        const res = await settingsService.createTerm(adminActor, {
            name: ' الفصل الأول ',
            year: ' 2026/2027 ',
            startDate: '2026-09-01',
            endDate: '2027-01-31',
        });

        expect(res.id).toBe('term-1');
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'ACADEMIC_TERM_CREATED', entity: 'AcademicTerm' }),
        );
    });

    it('updateTerm blocks deactivating a term with active groups and blocks second active term', async () => {
        txMock.group.count.mockResolvedValueOnce(3);
        await expect(
            settingsService.updateTerm(adminActor, 'term-1', { isActive: false }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'TERM_HAS_ACTIVE_GROUPS' });

        txMock.academicTerm.findFirst.mockResolvedValueOnce(makeTerm({ id: 'term-2' }));
        await expect(
            settingsService.updateTerm(adminActor, 'term-1', { isActive: true }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'ACTIVE_TERM_EXISTS' });
    });
});

describe('settings.service — Holidays & Audit Logs', () => {
    it('createHoliday rejects unknown termId and duplicate holiday, succeeds with audit', async () => {
        prismaMock.academicTerm.findUnique.mockResolvedValueOnce(null);
        await expect(
            settingsService.createHoliday(adminActor, {
                termId: 'bad-term',
                name: 'عيد',
                date: '2026-10-06',
            }),
        ).rejects.toMatchObject({ statusCode: 400, code: 'TERM_NOT_FOUND' });

        prismaMock.holiday.findFirst.mockResolvedValueOnce(makeHoliday());
        await expect(
            settingsService.createHoliday(adminActor, {
                name: 'إجازة رسمية',
                date: '2026-10-06',
            }),
        ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_ENTRY' });

        await settingsService.createHoliday(adminActor, {
            termId: 'term-1',
            name: 'إجازة استثنائية',
            date: '2026-11-01',
            isExceptional: true,
        });
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'HOLIDAY_CREATED', entity: 'Holiday' }),
        );
    });

    it('deleteHoliday throws 404 when missing and deletes with audit log when found', async () => {
        prismaMock.holiday.findUnique.mockResolvedValueOnce(null);
        await expect(settingsService.deleteHoliday(adminActor, 'missing')).rejects.toMatchObject({
            statusCode: 404,
            code: 'RECORD_NOT_FOUND',
        });

        await settingsService.deleteHoliday(adminActor, 'hol-1');
        expect(prismaMock.holiday.delete).toHaveBeenCalledWith({ where: { id: 'hol-1' } });
        expect(logAuditMock).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'HOLIDAY_DELETED', entity: 'Holiday' }),
        );
    });

    it('listAuditLogs applies Cairo date boundaries and search filters', async () => {
        const res = await settingsService.listAuditLogs({
            userId: 'admin-1',
            action: 'SETTINGS_UPDATED',
            entity: 'Setting',
            from: '2026-12-01',
            to: '2026-12-14',
            search: 'SETTINGS',
        });

        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    userId: 'admin-1',
                    action: 'SETTINGS_UPDATED',
                    entity: 'Setting',
                    createdAt: expect.objectContaining({
                        gte: expect.any(Date),
                        lte: expect.any(Date),
                    }),
                }),
            }),
        );
        expect(res.items).toHaveLength(1);
    });
});
