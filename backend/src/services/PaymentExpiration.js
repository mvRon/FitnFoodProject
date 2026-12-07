const PAYMENT_LINK_TTL_SECONDS = 0.5 * 60;

const createPaymentExpiration = (nowMs = Date.now()) => {
    const expiredAt = Math.floor(nowMs / 1000) + PAYMENT_LINK_TTL_SECONDS;

    return {
        expiredAt,
        paymentExpiresAt: new Date(expiredAt * 1000),
    };
};

module.exports = { createPaymentExpiration };
