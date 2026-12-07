const assert = require("node:assert/strict");
const test = require("node:test");

const { reconcileExpiredPayment } = require("../src/services/PaymentExpirationWorker");

const createDependencies = (overrides = {}) => ({
    getPaymentInfo: async () => ({ status: "PENDING", amountPaid: 0, amount: 500, id: "link-123" }),
    cancelPaymentLink: async () => ({ status: "CANCELLED", amountPaid: 0, amount: 500, id: "link-123" }),
    handlePayOSStatus: async () => ({ status: "processed" }),
    ...overrides,
});

test("routes a paid PayOS link to the shared payment handler without cancelling it", async () => {
    let cancelled = false;
    let handled;

    await reconcileExpiredPayment(
        { payosOrderCode: 123 },
        createDependencies({
            getPaymentInfo: async () => ({ status: "PAID", amountPaid: 500, amount: 500, id: "link-123" }),
            cancelPaymentLink: async () => { cancelled = true; },
            handlePayOSStatus: async (status) => {
                handled = status;
                return { status: "processed" };
            },
        })
    );

    assert.equal(cancelled, false);
    assert.equal(handled.status, "PAID");
    assert.equal(handled.amountPaid, 500);
});

test("cancels the local order only after PayOS confirms an unpaid terminal state", async () => {
    let handled;
    const result = await reconcileExpiredPayment(
        { payosOrderCode: 123 },
        createDependencies({
            handlePayOSStatus: async (status) => {
                handled = status;
                return { status: "processed" };
            },
        })
    );

    assert.equal(result.status, "processed");
    assert.equal(handled.status, "CANCELLED");
    assert.equal(handled.amountPaid, 0);
});

test("reconciles expired and cancelled PayOS links", async (t) => {
    for (const status of ["EXPIRED", "CANCELLED"]) {
        await t.test(status, async () => {
            let handled;
            const result = await reconcileExpiredPayment(
                { payosOrderCode: 123 },
                createDependencies({
                    getPaymentInfo: async () => ({ status, amountPaid: 0, amount: 500, id: "link-123" }),
                    handlePayOSStatus: async (providerStatus) => {
                        handled = providerStatus;
                        return { status: "processed" };
                    },
                })
            );

            assert.equal(result.status, "processed");
            assert.equal(handled.status, status);
            assert.equal(handled.amountPaid, 0);
        });
    }
});

test("does not mutate local payment state when PayOS lookup fails", async () => {
    let handled = false;
    await assert.rejects(
        reconcileExpiredPayment(
            { payosOrderCode: 123 },
            createDependencies({
                getPaymentInfo: async () => { throw new Error("PayOS unavailable"); },
                handlePayOSStatus: async () => { handled = true; },
            })
        ),
        /PayOS unavailable/
    );

    assert.equal(handled, false);
});

test("does not mutate local payment state when PayOS cancellation fails", async () => {
    let handled = false;
    await assert.rejects(
        reconcileExpiredPayment(
            { payosOrderCode: 123 },
            createDependencies({
                cancelPaymentLink: async () => { throw new Error("Cancel failed"); },
                handlePayOSStatus: async () => { handled = true; },
            })
        ),
        /Cancel failed/
    );

    assert.equal(handled, false);
});

test("does not restore stock when a terminal link reports a partial payment", async () => {
    let handled = false;
    const result = await reconcileExpiredPayment(
        { payosOrderCode: 123 },
        createDependencies({
            getPaymentInfo: async () => ({ status: "CANCELLED", amountPaid: 100, amount: 500, id: "link-123" }),
            handlePayOSStatus: async () => { handled = true; },
        })
    );

    assert.equal(result.status, "deferred");
    assert.equal(handled, false);
});

test("keeps underpaid and processing links for later reconciliation", async (t) => {
    for (const status of ["UNDERPAID", "PROCESSING"]) {
        await t.test(status, async () => {
            let cancelled = false;
            let handled = false;
            await reconcileExpiredPayment(
                { payosOrderCode: 123 },
                createDependencies({
                    getPaymentInfo: async () => ({ status, amountPaid: 100, amount: 500, id: "link-123" }),
                    cancelPaymentLink: async () => { cancelled = true; },
                    handlePayOSStatus: async () => { handled = true; },
                })
            );

            assert.equal(cancelled, false);
            assert.equal(handled, false);
        });
    }
});
