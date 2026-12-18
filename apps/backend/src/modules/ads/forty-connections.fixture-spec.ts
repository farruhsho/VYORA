/**
 * Test 6 holds 40 transactions of the API open at the same moment, so the pool of the test file that imports this first
 * has room for them and for the queries of the test itself. It must run before the application reads its configuration.
 */
process.env.DB_POOL_SIZE = '44';
