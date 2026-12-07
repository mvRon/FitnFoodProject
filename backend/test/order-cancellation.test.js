const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

test("concurrent cancellation restores stock and creates inventory records once", async () => {
    let order = {
        _id: { toString: () => "order-123456" },
        user: "user-1",
        isPaid: false,
        isDelivered: "pending",
        paymentStatus: "pending",
        stockRestored: false,
        shippingAddress: { fullName: "Customer", phone: "123" },
        orderItems: [{ product: "product-1", amount: 2, price: 50 }],
    };
    let stock = 8;
    let sold = 2;
    let voucherCount = 0;
    let stockCardCount = 0;
    let transactionTail = Promise.resolve();

    const createSession = () => ({
        async withTransaction(callback) {
            const previous = transactionTail;
            let release;
            transactionTail = new Promise((resolve) => { release = resolve; });
            await previous;
            try {
                return await callback();
            } finally {
                release();
            }
        },
        async endSession() {},
    });

    const Order = {
        async findOneAndUpdate(filter, update, options) {
            assert.ok(options.session);
            const statusMatches = filter.$or.some((condition) => {
                if (condition.paymentStatus?.$in) {
                    return condition.paymentStatus.$in.includes(order.paymentStatus);
                }
                if (condition.paymentStatus?.$exists === false) {
                    return order.paymentStatus === undefined;
                }
                return false;
            });
            if (order.isPaid || order.stockRestored || !statusMatches) return null;
            order = { ...order, ...update.$set };
            return order;
        },
        findById() {
            return { session: async () => order };
        },
    };
    const Product = {
        async findByIdAndUpdate(productId, update, options) {
            assert.ok(options.session);
            stock += update.$inc.countInStock;
            sold += update.$inc.sold;
            return { countInStock: stock };
        },
        findById() {
            return { session: async () => ({ countInStock: stock }) };
        },
    };
    const User = {
        findById() {
            return { session: async () => ({ name: "Customer", phone: "123", email: "customer@example.test" }) };
        },
    };
    const InventoryVoucher = {
        async create(docs, options) {
            assert.ok(options.session);
            voucherCount += docs.length;
            return docs.map((doc) => ({ ...doc, _id: "voucher-1" }));
        },
    };
    const StockCard = {
        async insertMany(docs, options) {
            assert.ok(options.session);
            stockCardCount += docs.length;
        },
    };

    const mocks = {
        "../models/OrderModel": Order,
        "../models/ProductModel": Product,
        "./EmailService": {},
        "./PayOSService": {},
        "../models/UserModel": User,
        "../models/InventoryVoucherModel": InventoryVoucher,
        "../models/StockCardModel": StockCard,
        "../models/InventoryThresholdModel": {},
        "./NotificationService": {},
        "../socket/notificationSocket": { emitToAdmin() {}, emitToUser() {} },
        "../models/DiscountModel": {},
        "../models/SystemSettingModel": {},
        "./ProductService": { triggerRestockNotifications: async () => {} },
        mongoose: { startSession: async () => createSession() },
    };

    const servicePath = path.resolve(__dirname, "../src/services/OrderService.js");
    const originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        if (parent?.filename === servicePath && Object.prototype.hasOwnProperty.call(mocks, request)) {
            return mocks[request];
        }
        return originalLoad.call(this, request, parent, isMain);
    };

    try {
        delete require.cache[servicePath];
        const { cancelExpiredOrder } = require(servicePath);
        const results = await Promise.all([
            cancelExpiredOrder(order._id),
            cancelExpiredOrder(order._id),
        ]);

        assert.equal(results.filter((result) => result.status === "OK").length, 2);
        assert.equal(results.filter((result) => result.duplicate).length, 1);
        assert.equal(stock, 10);
        assert.equal(sold, 0);
        assert.equal(voucherCount, 1);
        assert.equal(stockCardCount, 1);
        assert.equal(order.stockRestored, true);
    } finally {
        Module._load = originalLoad;
        delete require.cache[servicePath];
    }
});
