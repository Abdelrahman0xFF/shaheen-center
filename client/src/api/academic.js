import apiClient from './client';

// Instructors
export const listInstructors = (params = {}) =>
    apiClient.get('/instructors', { params }).then((r) => r.data);
export const createInstructor = (body) => apiClient.post('/instructors', body).then((r) => r.data);
export const updateInstructor = (id, body) =>
    apiClient.patch(`/instructors/${id}`, body).then((r) => r.data);

// Courses
export const listCourses = (params = {}) =>
    apiClient.get('/courses', { params }).then((r) => r.data);
export const createCourse = (body) => apiClient.post('/courses', body).then((r) => r.data);
export const updateCourse = (id, body) =>
    apiClient.patch(`/courses/${id}`, body).then((r) => r.data);

// Groups & Session Generation
export const listGroups = (params = {}) => apiClient.get('/groups', { params }).then((r) => r.data);
export const createGroup = (body) => apiClient.post('/groups', body).then((r) => r.data);
export const updateGroup = (id, body) => apiClient.patch(`/groups/${id}`, body).then((r) => r.data);
export const generateGroupSessions = (groupId, body) =>
    apiClient.post(`/groups/${groupId}/generate-sessions`, body).then((r) => r.data);

// Sessions
export const listSessions = (params = {}) =>
    apiClient.get('/sessions', { params }).then((r) => r.data);
export const getSessionById = (id) => apiClient.get(`/sessions/${id}`).then((r) => r.data);
export const cancelSession = (id, body) =>
    apiClient.patch(`/sessions/${id}/cancel`, body).then((r) => r.data);
export const rescheduleSession = (id, body) =>
    apiClient.patch(`/sessions/${id}/reschedule`, body).then((r) => r.data);
