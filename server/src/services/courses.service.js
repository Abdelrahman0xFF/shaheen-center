import { prisma } from '../config/prisma.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

/**
 * Member 2 (George) — Minimal listCourses lookup (FR-ORG-03, FR-GEN-01).
 */
export async function listCourses(query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const where = { isActive: true };

    const search = String(query.search || '').trim();
    if (search) {
        where.OR = [
            { subject: { contains: search, mode: 'insensitive' } },
            { academicYear: { contains: search, mode: 'insensitive' } },
            { id: { contains: search, mode: 'insensitive' } },
        ];
    }

    const [total, items] = await Promise.all([
        prisma.course.count({ where }),
        prisma.course.findMany({
            where,
            orderBy: { subject: 'asc' },
            skip,
            take: limit,
            select: {
                id: true,
                subject: true,
                academicYear: true,
                fee: true,
                isActive: true,
                instructor: {
                    select: {
                        id: true,
                        user: { select: { id: true, name: true } },
                    },
                },
            },
        }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
}
