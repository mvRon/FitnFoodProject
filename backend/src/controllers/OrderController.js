const OrderService = require("../services/OrderService")

const hasText = (value) => typeof value === "string" && value.trim().length > 0;

const createOrder = async (req, res) => {
    try {
        const {
            orderItems,
            paymentMethod,
            fullName,
            address,
            city,
            phone,
            delivery,
            discountCode,
        } = req.body || {};

        if (
            !Array.isArray(orderItems) ||
            orderItems.length === 0 ||
            !hasText(paymentMethod) ||
            !hasText(fullName) ||
            !hasText(address) ||
            !hasText(city) ||
            !hasText(phone) ||
            (delivery != null && !["fast", "gojek"].includes(delivery)) ||
            (discountCode != null && typeof discountCode !== "string")
        ) {
            return res.status(200).json({
                status: "ERR",
                message: "All fields are required!",
            });
        }

        const response = await OrderService.createOrder({
            orderItems,
            paymentMethod: paymentMethod.trim(),
            fullName: fullName.trim(),
            address: address.trim(),
            city: city.trim(),
            phone: phone.trim(),
            delivery,
            discountCode,
            user: req.user.id,
        });

        return res.status(200).json(response);
    } catch (e) {
        return res.status(404).json({
            message: e.message || "Something went wrong!"
        });
    }
};

// Lấy toàn bộ đơn hàng của người dùng
const getUserOrders = async (req, res) => {
    try {
        const userId = req.user.id;
        const page = req.query.page ? Number(req.query.page) : undefined;
        const limit = req.query.limit ? Number(req.query.limit) : undefined;
        const includeImage = req.query.includeImage === 'true';
        const startDate = req.query.startDate;
        const endDate = req.query.endDate;

        const response = await OrderService.getUserOrders(userId, {
            page,
            limit,
            includeImage,
            startDate,
            endDate,
        });
        
        return res.status(200).json(response);
    } catch (e) {
        return res.status(500).json({
            status: 'ERR',
            message: e.message || "Something went wrong!"
        });
    }
};

// Lấy chi tiết đơn hàng
const getOrderById = async (req, res) => {
    try {
        const orderId = req.params.id;
        const userId = req.user.id;

        const response = await OrderService.getOrderById(orderId, userId);

        if (response.status === 'ERR' && response.message?.includes('Unauthorized')) {
            return res.status(403).json(response);
        }

        if (response.status === 'ERR' && response.message === 'Order not found!') {
            return res.status(404).json(response);
        }
        
        return res.status(200).json(response);
    } catch (e) {
        return res.status(500).json({
            status: 'ERR',
            message: e.message || "Something went wrong!"
        });
    }
};

// Xóa đơn hàng
const deleteOrder = async (req, res) => {
    try {
        const orderId = req.params.id;
        const userId = req.user.id;

        const response = await OrderService.deleteOrder(orderId, userId);
        
        const statusCode = response.status === 'OK' ? 200 : 400;
        return res.status(statusCode).json(response);
    } catch (e) {
        return res.status(500).json({
            status: 'ERR',
            message: e.message || "Something went wrong!"
        });
    }
};

// Lấy toàn bộ danh sách đơn hàng (Admin)
const getAllOrders = async (req, res) => {
    try {
        const includeImage = req.query.includeImage === 'true';
        const startDate = req.query.startDate;
        const endDate = req.query.endDate;
        const response = await OrderService.getAllOrders({ includeImage, startDate, endDate });
        
        return res.status(200).json(response);
    } catch (e) {
        return res.status(500).json({
            status: 'ERR',
            message: e.message || "Something went wrong!"
        });
    }
};


const updateOrder = async (req, res) => {
    try {
        if (!req.user?.isAdmin) {
            return res.status(403).json({
                status: "ERR",
                message: "Admin access required!",
            });
        }

        const orderId = req.params.id;
        const requestData = req.body || {};
        const allowedFields = ["isDelivered", "isPaid", "paidAt"];
        const fields = Object.keys(requestData);

        if (
            fields.length === 0 ||
            fields.some((field) => !allowedFields.includes(field)) ||
            (requestData.isDelivered !== undefined &&
                !["pending", "processing", "shipping", "delivered"].includes(requestData.isDelivered)) ||
            (requestData.isPaid !== undefined && typeof requestData.isPaid !== "boolean") ||
            (requestData.paidAt !== undefined &&
                requestData.paidAt !== null &&
                (typeof requestData.paidAt !== "string" || Number.isNaN(Date.parse(requestData.paidAt))))
        ) {
            return res.status(400).json({
                status: "ERR",
                message: "Invalid order status update!",
            });
        }

        const updateData = Object.fromEntries(
            fields.map((field) => [field, requestData[field]])
        );
        const userId = req.user.id;
        const response = await OrderService.updateOrder(orderId, updateData, userId);
        
        const statusCode = response.status === 'OK'
            ? 200
            : response.code === "FORBIDDEN" ? 403 : 400;
        return res.status(statusCode).json(response);
    } catch (e) {
        return res.status(500).json({
            status: 'ERR',
            message: e.message || "Something went wrong!"
        });
    }   
};


// Admin tạo đơn hàng tại quầy
const createManualOrder = async (req, res) => {
    try {
        const {
            orderItems,
            paymentMethod,
            customerType,
            fullName,
            address,
            city,
            phone,
            user,
            discountCode,
        } = req.body || {};

        if (
            !Array.isArray(orderItems) ||
            orderItems.length === 0 ||
            !["guest", "registered"].includes(customerType)
        ) {
            return res.status(200).json({
                status: "ERR",
                message: "Missing essential order details!",
            });
        }

        const response = await OrderService.createManualOrderService({
            orderItems,
            paymentMethod,
            customerType,
            fullName,
            address,
            city,
            phone,
            user: customerType === "guest" ? null : user,
            discountCode,
            adminId: req.user.id,
        });

        return res.status(200).json(response);
    } catch (e) {
        return res.status(500).json({
            status: "ERR",
            message: e.message || "Something went wrong!"
        });
    }
};

module.exports = {
    createOrder,
    getUserOrders,
    getOrderById,
    deleteOrder,
    getAllOrders,
    updateOrder,
    createManualOrder
};