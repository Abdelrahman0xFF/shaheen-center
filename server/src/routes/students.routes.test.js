import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../middlewares/authenticate.js', () => ({
    authenticate: (req, _res, next) => {
        const raw = req.headers['x-test-user'];

        if (!raw) {
            req.user = null;
            return next();
        }

        req.user = JSON.parse(Buffer.from(String(raw), 'base64').toString('utf8'));
        return next();
    },
}));

vi.mock('../controllers/students.controller.js', () => ({
    listStudents: (_req, res) => res.json({ success: true, data: [] }),
    getStudentProfile: (req, res) => res.json({ success: true, data: { id: req.params.id } }),
    createStudent: (_req, res) => res.status(201).json({ success: true }),
    updateStudent: (req, res) => res.json({ success: true, data: { id: req.params.id } }),
    softDeleteStudent: (req, res) => res.json({ success: true, data: { id: req.params.id } }),
    regenerateQr: (req, res) => res.json({ success: true, data: { id: req.params.id } }),
    getQrCardData: (req, res) => res.json({ success: true, data: { id: req.params.id } }),
}));

import studentsRouter from './students.routes.js';
import { errorHandler } from '../middlewares/errorHandler.js';

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use('/api/students', studentsRouter);
    app.use(errorHandler);
    return app;
}

function encodeUser(user) {
    return Buffer.from(JSON.stringify(user)).toString('base64');
}

const student = {
    id: 'student-user-1',
    role: 'STUDENT',
    isActive: true,
    branchIds: [],
    studentProfile: { id: 'stu-1' },
};

const instructor = {
    id: 'inst-user-1',
    role: 'INSTRUCTOR',
    isActive: true,
    branchIds: [],
    instructorProfile: { id: 'inst-1' },
};

describe('students.routes authorization', () => {
    it('denies STUDENT on list and profile routes', async () => {
        const app = buildApp();

        const listResponse = await request(app)
            .get('/api/students')
            .set('x-test-user', encodeUser(student));
        const profileResponse = await request(app)
            .get('/api/students/stu-1')
            .set('x-test-user', encodeUser(student));

        expect(listResponse.status).toBe(403);
        expect(listResponse.body.error.code).toBe('FORBIDDEN');
        expect(profileResponse.status).toBe(403);
        expect(profileResponse.body.error.code).toBe('FORBIDDEN');
    });

    it('allows INSTRUCTOR on list and profile routes', async () => {
        const app = buildApp();

        const listResponse = await request(app)
            .get('/api/students')
            .set('x-test-user', encodeUser(instructor));
        const profileResponse = await request(app)
            .get('/api/students/stu-1')
            .set('x-test-user', encodeUser(instructor));

        expect(listResponse.status).toBe(200);
        expect(profileResponse.status).toBe(200);
        expect(profileResponse.body.data.id).toBe('stu-1');
    });

    it('rejects INSTRUCTOR branchId filters at the route middleware', async () => {
        const app = buildApp();

        const response = await request(app)
            .get('/api/students?branchId=br-1')
            .set('x-test-user', encodeUser(instructor));

        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('BRANCH_FORBIDDEN');
    });
});
