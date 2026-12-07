const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

const orderModel = {};
const userModel = {};
const servicePath = path.resolve(__dirname, "../src/services/OrderService.js");
const originalLoad = Module._load;
const mocks = {
    "../models/OrderModel": orderModel,
    "../models/ProductModel": {},
    "./EmailService": {},
    "./PayOSService": {},
    "../models/UserModel": userModel,
    "../models/InventoryVoucherModel": {},
    "../models/StockCardModel": {},
    "../models/InventoryThresholdModel": {},
    "./NotificationService": {},
    "../socket/notificationSocket": { emitToAdmin() {}, emitToUser() {} },
    "../models/DiscountModel": {},
    "../models/SystemSettingModel": {},
};

Module._load = function (request, parent, isMain) {
    if (parent?.filename === servicePath && Object.prototype.hasOwnProperty.call(mocks, request)) {
        return mocks[request];
    }
    return originalLoad.call(this, request, parent, isMain);
};

delete require.cache[servicePath];
const OrderService = require(servicePath);
Module._load = originalLoad;

test("a non-admin cannot update even their own order", async () => {
    let updateCalls = 0;
    userModel.findById = async () => ({ isAdmin: false });
    orderModel.findById = async () => ({
        user: { toString: () => "customer-1" },
        isDelivered: "pending",
    });
    orderModel.findByIdAndUpdate = async () => {
        updateCalls += 1;
        return {
            user: { toString: () => "customer-1" },
            isDelivered: "pending",
        };
    };

    const result = await OrderService.updateOrder(
        "order-1",
        { isPaid: true },
        "customer-1"
    );

    assert.equal(result.status, "ERR");
    assert.equal(updateCalls, 0);
});

test("a database-confirmed admin can update an order", async () => {
    let updateCalls = 0;
    userModel.findById = async () => ({ isAdmin: true });
    orderModel.findById = async () => ({ isDelivered: "pending" });
    orderModel.findByIdAndUpdate = async (id, update, options) => {
        updateCalls += 1;
        assert.equal(id, "order-1");
        assert.deepEqual(update, { isPaid: true });
        assert.deepEqual(options, { new: true });
        return { isPaid: true };
    };

    const result = await OrderService.updateOrder(
        "order-1",
        { isPaid: true },
        "admin-1"
    );

    assert.equal(result.status, "OK");
    assert.equal(updateCalls, 1);
});
