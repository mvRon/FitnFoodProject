const assert = require("node:assert/strict");
const test = require("node:test");
const { createPaymentExpiration } = require("../src/services/PaymentExpiration");

process.env.PAYOS_CLIENT_ID ||= "test-client";
process.env.PAYOS_API_KEY ||= "test-api-key";
process.env.PAYOS_CHECKSUM_KEY ||= "test-checksum-key";

const { buildPaymentData } = require("../src/services/PayOSService");

test("creates a 15-minute PayOS expiry in Unix seconds and matching Date", () => {
    const nowMs = 1_800_000_123_456;
    const expiration = createPaymentExpiration(nowMs);

    assert.equal(expiration.expiredAt, 1_800_000_123 + 900);
    assert.equal(expiration.paymentExpiresAt.getTime(), 1_800_001_023_000);
});

test("includes expiredAt in the PayOS create-link request", () => {
    const paymentData = buildPaymentData({
        orderCode: 123,
        amount: 50000,
        description: "FitnFood order",
        items: [],
        returnUrl: "https://fitnfood.example/success",
        cancelUrl: "https://fitnfood.example/cancel",
        expiredAt: 1_800_001_023,
    });

    assert.equal(paymentData.expiredAt, 1_800_001_023);
});
