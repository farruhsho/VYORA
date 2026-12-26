-- 0009_test_ad_network: the TEST ad of this server for development stands (TEST_WEB). It is refused in production at the
-- start, at the offer and at the proof. A new value of an enum cannot be used in the transaction that adds it, so the
-- check of ad_providers that names it follows in 0010. The readable source is prisma/schema.prisma. Never edit this file
-- after it was applied.
SET lock_timeout = '5s';

-- AlterEnum
ALTER TYPE "ad_network" ADD VALUE 'TEST_WEB';
