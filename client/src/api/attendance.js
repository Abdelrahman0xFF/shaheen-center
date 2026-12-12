import apiClient from './client';

// Member 4 (Mazen) — attendance reception, QR scan, and manual attendance.
export const listReceptionSessions = (params = {}) =>
    apiClient.get('/attendance/reception/sessions', { params }).then((r) => r.data);

export const scanAttendance = (body) =>
    apiClient.post('/attendance/scan', body).then((r) => r.data);

export const markManualAttendance = (body) =>
    apiClient.post('/attendance/manual', body).then((r) => r.data);

// Read-only student lookup for the manual-attendance fallback (existing M3 API).
export const searchStudentsForAttendance = (params = {}) =>
    apiClient.get('/students', { params }).then((r) => r.data);

// Attendance sheet and close-session actions for a single session.
export const getSessionAttendanceSheet = (sessionId) =>
    apiClient.get(`/attendance/sessions/${sessionId}`).then((r) => r.data);

export const closeSessionAttendance = (sessionId) =>
    apiClient.post(`/attendance/sessions/${sessionId}/close`).then((r) => r.data);

// Student attendance summary for the M3 profile page (FR-ATT-08).
export const getStudentAttendanceSummary = (studentId) =>
    apiClient.get(`/attendance/students/${studentId}/summary`).then((r) => r.data);
