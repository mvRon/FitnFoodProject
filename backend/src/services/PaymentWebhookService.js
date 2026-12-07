const Order = require("../models/OrderModel");
const PaymentOutbox = require("../models/PaymentOutboxModel");
const OrderService = require("./OrderService");

const enqueueOutbox = async (data) => {
    try {
        await PaymentOutbox.create(data);
    } catch (error) {
        if (error?.code !== 11000) {
            throw error;
        }
    }
};

const handlePayOSStatus = async ({ orderCode, status, desc, amount, amountPaid, paymentLinkId }) => {
    const numericOrderCode = Number(orderCode);
    if (!Number.isSafeInteger(numericOrderCode)) {
        return { status: "ignored", reason: "invalid_order_code" };
    }

    const order = await Order.findOne({ payosOrderCode: numericOrderCode }).populate("user", "email");
    if (!order) {
        return { status: "ignored", reason: "order_not_found" };
    }

    const normalizedStatus = String(status || "").toUpperCase();
    if (normalizedStatus === "PAID") {
        const paidAmount = amountPaid ?? amount;
        if (
            paidAmount === undefined
            || !Number.isFinite(Number(paidAmount))
            || Number(paidAmount) !== Number(order.totalPrice)
        ) {
            console.warn(
                `[PayOS] Amount mismatch for order ${order._id}: provider=${paidAmount}, order=${order.totalPrice}`
            );
            return { status: "ignored", reason: "amount_mismatch" };
        }

        if (paymentLinkId && order.paymentLinkId && String(paymentLinkId) !== String(order.paymentLinkId)) {
            console.warn(`[PayOS Webhook] Payment link mismatch for order ${order._id}`);
            return { status: "ignored", reason: "payment_link_mismatch" };
        }

        const paidAt = new Date();
        const paidOrder = await Order.findOneAndUpdate(
            {
                _id: order._id,
                isPaid: { $ne: true },
                $or: [
                    { paymentStatus: "pending" },
                    { paymentStatus: "failed" },
                    { paymentStatus: { $exists: false } },
                ],
            },
            {
                $set: {
                    isPaid: true,
                    paidAt,
                    paymentStatus: "paid",
                },
            },
            { new: true }
        );

        if (!paidOrder) {
            return { status: "duplicate", reason: "already_paid_or_cancelled" };
        }

        await enqueueOutbox({
            dedupKey: `payos:${numericOrderCode}:paid`,
            order: paidOrder._id,
            eventType: "ORDER_PAID",
            payload: {
                orderId: paidOrder._id.toString(),
                email: order.user?.email || "",
                orderItems: paidOrder.orderItems,
                totalPrice: paidOrder.totalPrice,
                paymentMethod: paidOrder.paymentMethod || "payos",
                paidAt,
            },
        });

        return { status: "processed", paidAt };
    }

    if (!["CANCELLED", "EXPIRED", "FAILED"].includes(normalizedStatus)) {
        return { status: "deferred", reason: "payment_not_terminal" };
    }

    if (amountPaid === undefined || !Number.isFinite(Number(amountPaid)) || Number(amountPaid) !== 0) {
        return { status: "deferred", reason: "payment_amount_not_zero" };
    }

    const cancelResult = await OrderService.cancelExpiredOrder(order._id);

    if (cancelResult.status === "OK") {
        await enqueueOutbox({
            dedupKey: `payos:${numericOrderCode}:cancelled`,
            order: order._id,
            eventType: "PAYMENT_CANCELLED",
            payload: {
                orderId: order._id.toString(),
                code: normalizedStatus,
                reason: desc || "Payment failed/cancelled",
            },
        });
    }

    return { status: "processed", cancelResult };
};

const handleVerifiedWebhook = async ({ orderCode, code, desc, amount, paymentLinkId }) => {
    const normalizedCode = String(code);
    if (normalizedCode === "00") {
        return handlePayOSStatus({
            orderCode,
            status: "PAID",
            amount,
            amountPaid: amount,
            paymentLinkId,
            desc,
        });
    }

    if (normalizedCode === "01") {
        const payment = await require("./PayOSService").getPaymentInfo(orderCode);
        return handlePayOSStatus({
            orderCode,
            status: payment.status,
            amount: payment.amount,
            amountPaid: payment.amountPaid,
            paymentLinkId: payment.paymentLinkId || payment.id || paymentLinkId,
            desc,
        });
    }

    return { status: "ignored", reason: "unsupported_webhook_code" };
};

module.exports = { handleVerifiedWebhook, handlePayOSStatus };
