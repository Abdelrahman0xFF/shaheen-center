import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock, postMock } = vi.hoisted(() => ({
    getMock: vi.fn(),
    postMock: vi.fn(),
}));

vi.mock('./client', () => ({
    default: {
        get: getMock,
        post: postMock,
    },
}));

import {
    closeSessionAttendance,
    getSessionAttendanceSheet,
    getStudentAttendanceSummary,
    listReceptionSessions,
    markManualAttendance,
    scanAttendance,
    searchStudentsForAttendance,
} from './attendance';

describe('attendance API wrappers', () => {
    beforeEach(() => {
        getMock.mockReset();
        postMock.mockReset();
        getMock.mockResolvedValue({ data: { ok: true } });
        postMock.mockResolvedValue({ data: { ok: true } });
    });

    it('exposes the attendance sheet and close-session named exports', async () => {
        expect(typeof getSessionAttendanceSheet).toBe('function');
        expect(typeof closeSessionAttendance).toBe('function');

        await getSessionAttendanceSheet('sess-1');
        await closeSessionAttendance('sess-1');

        expect(getMock).toHaveBeenCalledWith('/attendance/sessions/sess-1');
        expect(postMock).toHaveBeenCalledWith('/attendance/sessions/sess-1/close');
    });

    it('fetches the student attendance summary for the given student', async () => {
        await getStudentAttendanceSummary('stu-1');

        expect(getMock).toHaveBeenCalledWith('/attendance/students/stu-1/summary');
    });

    it('preserves existing reception and manual-attendance wrappers', async () => {
        await listReceptionSessions({ limit: 100 });
        await scanAttendance({ sessionId: 'sess-1', qrToken: 'A'.repeat(32) });
        await markManualAttendance({ sessionId: 'sess-1', studentId: 'stu-1', reason: 'نسيان' });
        await searchStudentsForAttendance({ search: 'أحمد', limit: 8 });

        expect(getMock).toHaveBeenCalledWith('/attendance/reception/sessions', {
            params: { limit: 100 },
        });
        expect(postMock).toHaveBeenCalledWith('/attendance/scan', {
            sessionId: 'sess-1',
            qrToken: 'A'.repeat(32),
        });
        expect(postMock).toHaveBeenCalledWith('/attendance/manual', {
            sessionId: 'sess-1',
            studentId: 'stu-1',
            reason: 'نسيان',
        });
        expect(getMock).toHaveBeenCalledWith('/students', {
            params: { search: 'أحمد', limit: 8 },
        });
    });
});
