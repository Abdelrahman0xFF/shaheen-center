// Runs before each test file: point Prisma at the disposable test DB.
if (!process.env.TEST_DATABASE_URL) {
    throw new Error(
        'TEST_DATABASE_URL is required for integration tests; refusing to use DATABASE_URL.',
    );
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
