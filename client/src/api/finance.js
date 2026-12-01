import apiClient from './client';

// Payments & Paymob
export const listPayments = (params = {}) =>
    apiClient.get('/payments', { params }).then((r) => r.data);
export const createPayment = (body) => apiClient.post('/payments', body).then((r) => r.data);
export const getPaymentReceipt = (id) =>
    apiClient.get(`/payments/${id}/receipt`).then((r) => r.data);
export const voidPayment = (id, reason) =>
    apiClient.post(`/payments/${id}/void`, { reason }).then((r) => r.data);
export const getStudentSubscription = (studentId, courseId) =>
    apiClient
        .get(`/payments/students/${studentId}/subscription`, { params: { courseId } })
        .then((r) => r.data);
export const createPaymobCheckout = (body) =>
    apiClient.post('/payments/paymob/checkout', body).then((r) => r.data);
export const confirmPaymobCallback = (params) =>
    apiClient.post('/payments/paymob/confirm', params).then((r) => r.data);

// Daily Cash Closing
export const previewDailyClosing = (params = {}) =>
    apiClient.get('/closings/preview', { params }).then((r) => r.data);
export const confirmDailyClosing = (body = {}) =>
    apiClient.post('/closings', body).then((r) => r.data);
export const listClosings = (params = {}) =>
    apiClient.get('/closings', { params }).then((r) => r.data);

// Notifications & Templates
export const listNotifications = (params = {}) =>
    apiClient.get('/notifications', { params }).then((r) => r.data);
export const listTemplates = () => apiClient.get('/notifications/templates').then((r) => r.data);
export const updateTemplate = (id, body) =>
    apiClient.patch(`/notifications/templates/${id}`, body).then((r) => r.data);

// Dashboard
export const getDashboardSummary = (params = {}) =>
    apiClient.get('/dashboard/summary', { params }).then((r) => r.data);

// Lookups for QuickPaymentModal when opened standalone
export const listStudentsLookup = (params = {}) =>
    apiClient.get('/students', { params }).then((r) => r.data);
export const listCoursesLookup = (params = {}) =>
    apiClient.get('/courses', { params }).then((r) => r.data);
