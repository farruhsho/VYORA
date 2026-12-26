# TEST ONLY fixtures (is_test)

A local certificate chain and keys made with OpenSSL for the store specs: `root.pem` (a root that is NOT Apple's),
`intermediate.pem` and `leaf.pem` carry Apple's marker OIDs (1.2.840.113635.100.6.2.1 and .6.11.1) so that Apple's own
verification code runs unchanged; `leaf-no-oid.pem` lacks the marker. `leaf.key.pem` signs fixture transactions.

The production code trusts only the pinned fingerprint of Apple Root CA - G3 (apple-store.client.ts); the specs replace
that one provider (AppleRoots) with the fingerprint of `root.pem`. Nothing here can sign data that production accepts.
