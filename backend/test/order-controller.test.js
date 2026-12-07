const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

const orderService = {};
const controllerPath = path.resolve(__dirname, "../src/controllers/OrderController.js");
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
    if (parent?.filename === controllerPath && request === "../services/OrderService") {
        return orderService;
    }
    return originalLoad.call(this, request, parent, isMain);
};

delete require.cache[controllerPath];
const OrderController = require(controllerPath);
Module._load = originalLoad;

function createResponse() {
    return {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
}

test("customer order creation uses token identity and excludes client-controlled fields", async () => {
    let receivedOrder;
    orderService.createOrder = async (order) => {
        receivedOrder = order;
        return { status: "OK" };
    };
    const body = {
        orderItems: [{ product: "product-1", amount: 2 }],
        paymentMethod: "cash",
        fullName: "Customer",
        address: "Street 1",
        city: "Hanoi",
        phone: "0123456789",
        delivery: "fast",
        discountCode: "SAVE10",
        user: "forged-user",
        email: "forged@example.com",
        itemsPrice: 1,
        shippingPrice: 0,
        totalPrice: 1,
        isPaid: true,
        paidAt: "2000-01-01",
        isDelivered: "delivered",
        adminId: "forged-admin",
    };
    const res = createResponse();

    await OrderController.createOrder({
        body,
        user: { id: "token-user", isAdmin: false },
    }, res);

    assert.deepEqual(receivedOrder, {
        orderItems: body.orderItems,
        paymentMethod: body.paymentMethod,
        fullName: body.fullName,
        address: body.address,
        city: body.city,
        phone: body.phone,
        delivery: body.delivery,
        discountCode: body.discountCode,
        user: "token-user",
    });
    assert.equal(res.body.status, "OK");
});

test("manual order creation derives admin identity and excludes client-controlled fields", async () => {
    let receivedOrder;
    orderService.createManualOrderService = async (order) => {
        receivedOrder = order;
        return { status: "OK" };
    };
    const body = {
        orderItems: [{ product: "product-1", amount: 1 }],
        paymentMethod: "cash",
        customerType: "registered",
        fullName: "Customer",
        address: "Street 1",
        city: "Hanoi",
        phone: "0123456789",
        user: "selected-customer",
        discountCode: "SAVE10",
        adminId: "forged-admin",
        itemsPrice: 1,
        totalPrice: 1,
        isPaid: false,
        paidAt: "2000-01-01",
        isDelivered: "pending",
        paymentStatus: "failed",
    };
    const res = createResponse();

    await OrderController.createManualOrder({
        body,
        user: { id: "token-admin", isAdmin: true },
    }, res);

    assert.deepEqual(receivedOrder, {
        orderItems: body.orderItems,
        paymentMethod: body.paymentMethod,
        customerType: body.customerType,
        fullName: body.fullName,
        address: body.address,
        city: body.city,
        phone: body.phone,
        user: body.user,
        discountCode: body.discountCode,
        adminId: "token-admin",
    });
    assert.equal(res.body.status, "OK");
});

test("non-admin order updates are rejected before calling the service", async () => {
    let serviceCalled = false;
    orderService.updateOrder = async () => {
        serviceCalled = true;
        return { status: "OK" };
    };
    const res = createResponse();

    await OrderController.updateOrder({
        params: { id: "order-1" },
        body: { isPaid: true },
        user: { id: "customer-1", isAdmin: false },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.equal(serviceCalled, false);
});

test("admin order updates reject fields outside the status allowlist", async () => {
    let serviceCalled = false;
    orderService.updateOrder = async () => {
        serviceCalled = true;
        return { status: "OK" };
    };
    const res = createResponse();

    await OrderController.updateOrder({
        params: { id: "order-1" },
        body: {
            isDelivered: "shipping",
            isPaid: true,
            paidAt: "2026-12-07T10:00:00.000Z",
            totalPrice: 1,
            user: "forged-user",
        },
        user: { id: "admin-1", isAdmin: true },
    }, res);

    assert.equal(res.statusCode, 400);
    assert.equal(serviceCalled, false);
});

test("admin order updates pass only the allowed status fields", async () => {
    let receivedUpdate;
    orderService.updateOrder = async (id, update, userId) => {
        receivedUpdate = { id, update, userId };
        return { status: "OK" };
    };
    const res = createResponse();
    const paidAt = "2026-12-07T10:00:00.000Z";

    await OrderController.updateOrder({
        params: { id: "order-1" },
        body: { isDelivered: "shipping", isPaid: true, paidAt },
        user: { id: "admin-1", isAdmin: true },
    }, res);

    assert.deepEqual(receivedUpdate, {
        id: "order-1",
        update: { isDelivered: "shipping", isPaid: true, paidAt },
        userId: "admin-1",
    });
    assert.equal(res.statusCode, 200);
});
