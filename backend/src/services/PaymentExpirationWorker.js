const reconcileExpiredPayment = async (order, dependencies = {}) => {
    const {
        getPaymentInfo = (...args) => require("./PayOSService").getPaymentInfo(...args),
        cancelPaymentLink = (...args) => require("./PayOSService").cancelPaymentLink(...args),
        handlePayOSStatus = (...args) => require("./PaymentWebhookService").handlePayOSStatus(...args),
    } = dependencies;

    let payment = await getPaymentInfo(order.payosOrderCode);
    if (String(payment?.status || "").toUpperCase() === "PENDING") {
        payment = await cancelPaymentLink(order.payosOrderCode, "Payment link expired");
    }

    const status = String(payment?.status || "").toUpperCase();
    const amountPaid = Number(payment?.amountPaid);

    if (status === "PAID") {
        return handlePayOSStatus({
            orderCode: order.payosOrderCode,
            status,
            amount: payment.amount,
            amountPaid: payment.amountPaid ?? payment.amount,
            paymentLinkId: payment.paymentLinkId || payment.id,
        });
    }

    if (["CANCELLED", "EXPIRED", "FAILED"].includes(status) && Number.isFinite(amountPaid) && amountPaid === 0) {
        return handlePayOSStatus({
            orderCode: order.payosOrderCode,
            status,
            amountPaid,
            paymentLinkId: payment.paymentLinkId || payment.id,
        });
    }

    return { status: "deferred", reason: "payment_not_terminal_or_amount_unconfirmed" };
};

let workerTimer = null;
let workerRunning = false;

const runPaymentExpirationWorker = async () => {
    if (workerRunning) return;
    workerRunning = true;

    try {
        const Order = require("../models/OrderModel");
        const expiredOrders = await Order.find({
            paymentMethod: "payos",
            payosOrderCode: { $ne: null },
            paymentExpiresAt: { $ne: null, $lte: new Date() },
            paymentStatus: { $in: ["pending", "failed"] },
            isPaid: { $ne: true },
            stockRestored: { $ne: true },
        }).sort({ paymentExpiresAt: 1 }).limit(50).lean();

        for (const order of expiredOrders) {
            try {
                await reconcileExpiredPayment(order);
            } catch (error) {
                console.error(`[PaymentExpiration] Reconciliation failed for ${order._id}:`, error);
            }
        }
    } finally {
        workerRunning = false;
    }
};

const startPaymentExpirationWorker = () => {
    if (workerTimer) return;
    runPaymentExpirationWorker().catch((error) => console.error("[PaymentExpiration] Worker error:", error));
    workerTimer = setInterval(() => {
        runPaymentExpirationWorker().catch((error) => console.error("[PaymentExpiration] Worker error:", error));
    }, 30000);
    workerTimer.unref?.();
};

module.exports = { reconcileExpiredPayment, runPaymentExpirationWorker, startPaymentExpirationWorker };
