const OrderService = require("../services/OrderService");
const PayOSService = require("../services/PayOSService");
const Order = require("../models/OrderModel");
const PaymentWebhookService = require("../services/PaymentWebhookService");
const { reconcileExpiredPayment } = require("../services/PaymentExpirationWorker");

// Sẽ được gán bởi index.js sau khi khởi tạo Socket.IO
let _io = null;
const setIo = (io) => { _io = io; };

// =============================================
// Tạo payment link PayOS
// POST /api/payment/create-payment-link
// =============================================
const createPaymentLink = async (req, res) => {
    try {
        const {
            orderItems,
            itemsPrice,
            shippingPrice,
            totalPrice,
            fullName,
            address,
            city,
            phone,
            discountCode,
            delivery,
        } = req.body;

        const userId = req.user.id;

        // Validate required fields
        if (!orderItems?.length || !fullName?.trim() || !address?.trim() || !city?.trim() || !phone?.trim()) {
            return res.status(200).json({ status: "ERR", message: "Vui lòng điền đầy đủ thông tin đặt hàng!" });
        }

        // Bước 1: Tạo đơn hàng pending trước (iPaid=false, trừ kho)
        const pendingOrderResult = await OrderService.createPendingOrder({
            orderItems,
            paymentMethod: "payos",
            itemsPrice,
            shippingPrice,
            totalPrice,
            fullName,
            address,
            city,
            phone,
            user: userId,
            email: req.body.email || "",
            discountCode,
            delivery,
        });

        if (pendingOrderResult.status === "ERR") {
            return res.status(200).json(pendingOrderResult);
        }

        const order = pendingOrderResult.data;

        // Bước 2: Tạo payosOrderCode từ MongoDB _id
        const payosOrderCode = PayOSService.generateOrderCode(order._id);

        // Bước 3: Tạo payment link PayOS
        const ngrokUrl = process.env.NGROK_URL || "";
        const frontendUrl = process.env.FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:3000";

        // console.log("pendingOrderResult", pendingOrderResult);
        
        const payAmount = Math.round(order.totalPrice);
        const paymentLinkData = await PayOSService.createPaymentLink({
            orderCode: payosOrderCode,
            amount: payAmount,
            description: `FitnFood #${String(order._id).slice(-6).toUpperCase()}`,
            items: order.orderItems.map((item) => ({
                name: String(item.name || "Sản phẩm").slice(0, 50),
                quantity: Number(item.amount || 1),
                price: Math.round(Number(item.price || 0)),
            })),
            returnUrl: `${frontendUrl}/orderSuccess`,
            cancelUrl: `${frontendUrl}/payment`,
            buyerName: fullName,
            buyerPhone: phone,
        });

        // Bước 4: Cập nhật payosOrderCode và paymentLinkId vào DB
        await Order.findByIdAndUpdate(order._id, {
            payosOrderCode,
            paymentLinkId: paymentLinkData.paymentLinkId,
            paymentExpiresAt: paymentLinkData.paymentExpiresAt,
        });

        return res.status(200).json({
            status: "OK",
            message: "Payment link created!",
            data: {
                orderId: order._id,
                payosOrderCode,
                qrCode: paymentLinkData.qrCode,
                checkoutUrl: paymentLinkData.checkoutUrl,
                paymentLinkId: paymentLinkData.paymentLinkId,
                paymentExpiresAt: paymentLinkData.paymentExpiresAt.toISOString(),
                totalPrice: order.totalPrice,
                bin: paymentLinkData.bin,
                accountNumber: paymentLinkData.accountNumber,
                accountName: paymentLinkData.accountName,
                description: paymentLinkData.description,
            },
        });

    } catch (e) {
        console.error("[PaymentController] createPaymentLink error:", e);
        return res.status(500).json({
            status: "ERR",
            message: e.message || "Không thể tạo link thanh toán. Vui lòng thử lại.",
        });
    }
};

// =============================================
// Webhook nhận callback từ PayOS
// POST /api/payment/webhook
// (Không cần auth — PayOS gọi trực tiếp)
// =============================================
const handleWebhook = async (req, res) => {
    try {
        const webhookData = req.body;
        // console.log("[PayOS Webhook Raw Body]:", JSON.stringify(webhookData, null, 2));

        // Xác thực chữ ký HMAC từ PayOS
        let verifiedData;
        try {
            verifiedData = PayOSService.verifyWebhookData(webhookData);
            // console.log("[PayOS Webhook Verified Data]:", JSON.stringify(verifiedData, null, 2));
        } catch (verifyErr) {
            console.warn("[PayOS Webhook] Invalid signature:", verifyErr?.message);
            return res.status(200).json({ error: "0" }); // PayOS yêu cầu response 200 dù lỗi
        }

        // Trong SDK v2, một số trường có thể nằm ở raw body hoặc verifiedData
        const orderCode = verifiedData?.orderCode || webhookData?.data?.orderCode;
        const code = verifiedData?.code || webhookData?.data?.code || webhookData?.code;
        const desc = verifiedData?.desc || webhookData?.data?.desc || webhookData?.desc;

        // console.log(`[PayOS Webhook] orderCode=${orderCode} code=${code} desc=${desc}`);

        if (orderCode === undefined || orderCode === null || isNaN(Number(orderCode))) {
            console.warn(`[PayOS Webhook] Invalid or missing orderCode: ${orderCode}. Ignoring.`);
            return res.status(200).json({ error: "0" });
        }

        const amount = verifiedData?.amount ?? webhookData?.data?.amount;
        const paymentLinkId = verifiedData?.paymentLinkId
            ?? webhookData?.data?.paymentLinkId
            ?? webhookData?.paymentLinkId;

        await PaymentWebhookService.handleVerifiedWebhook({
            orderCode,
            code,
            desc,
            amount,
            paymentLinkId,
        });

        // PayOS yêu cầu trả về { error: "0" } để xác nhận đã nhận webhook
        return res.status(200).json({ error: "0" });

    } catch (e) {
        console.error("[PaymentController] handleWebhook error:", e);
        return res.status(200).json({ error: "0" }); // Luôn trả 200 cho PayOS
    }
};

// =============================================
// Kiểm tra trạng thái thanh toán
// GET /api/payment/status/:orderCode
// =============================================
const getPaymentStatus = async (req, res) => {
    try {
        const { orderCode } = req.params;
        const info = await PayOSService.getPaymentInfo(orderCode);
        return res.status(200).json({ status: "OK", data: info });
    } catch (e) {
        return res.status(500).json({ status: "ERR", message: e.message });
    }
};

// =============================================
// Hủy payment link khi người dùng chủ động yêu cầu
// POST /api/payment/cancel
// =============================================
const cancelPayment = async (req, res) => {
    try {
        const { orderId } = req.body;
        const userId = req.user?.id;
        const isAdmin = req.user?.isAdmin;

        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(200).json({ status: "ERR", message: "Order not found!" });
        }

        // Chỉ chủ đơn hàng hoặc Admin mới được hủy
        if (!isAdmin && (!order.user || order.user.toString() !== String(userId))) {
            return res.status(403).json({ status: "ERR", message: "Unauthorized!" });
        }

        if (order.isPaid) {
            return res.status(200).json({ status: "ERR", message: "Order already paid!" });
        }

        if (order.payosOrderCode) {
            const reconciliation = await reconcileExpiredPayment(order);
            const latestOrder = await Order.findById(orderId);
            if (latestOrder?.isPaid) {
                return res.status(200).json({ status: "ERR", message: "Order already paid!" });
            }
            if (reconciliation.status !== "processed" || latestOrder?.paymentStatus !== "cancelled") {
                return res.status(200).json({
                    status: "ERR",
                    message: "Payment is still processing. Please try again shortly.",
                });
            }
        } else {
            const result = await OrderService.cancelExpiredOrder(orderId);
            if (result.status !== "OK") {
                return res.status(200).json({ status: "ERR", message: result.message });
            }
        }

        return res.status(200).json({ status: "OK", message: "Payment cancelled!" });

    } catch (e) {
        console.error("[PaymentController] cancelPayment error:", e);
        return res.status(500).json({ status: "ERR", message: e.message });
    }
};

module.exports = {
    createPaymentLink,
    handleWebhook,
    getPaymentStatus,
    cancelPayment,
    setIo,
};
