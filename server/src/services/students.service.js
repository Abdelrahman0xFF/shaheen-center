import { prisma } from '../config/prisma.js';
import { applyAccessFilter } from '../utils/branchAccess.js';
import { buildPaginationMeta, parsePagination } from '../utils/response.js';

/**
 * Member 3 (Marco) — Minimal listStudents lookup (FR-STU-01, FR-GEN-01).
 * Never exposes nationalIdEncrypted, nationalIdHash, or nationalIdImageUrl.
 */
export async function listStudents(user, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    let where = { deletedAt: null };

    const search = String(query.search || '').trim();
    if (search) {
        where.OR = [
            { name: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } },
            { parentPhone: { contains: search } },
            { id: { contains: search, mode: 'insensitive' } },
            { qrToken: { contains: search, mode: 'insensitive' } },
        ];
    }

    where = applyAccessFilter(user, where, 'Student');

    const [total, items] = await Promise.all([
        prisma.student.count({ where }),
        prisma.student.findMany({
            where,
            orderBy: { name: 'asc' },
            skip,
            take: limit,
            select: {
                id: true,
                branchId: true,
                name: true,
                phone: true,
                parentPhone: true,
                academicYear: true,
                qrToken: true,
                createdAt: true,
                branch: { select: { id: true, name: true } },
            },
        }),
    ]);

    return { items, meta: buildPaginationMeta(page, limit, total) };
}
