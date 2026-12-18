/**
 * A pool of 4 connections for the test file that imports this first, fewer than the requests it sends at once. It must
 * run before the application reads its configuration.
 */
process.env.DB_POOL_SIZE = '4';
