const assert = require("node:assert/strict");
const test = require("node:test");
const Notification = require("../src/models/NotificationModel");

test("notifications without a dedup key leave the sparse unique key unset", () => {
    const fields = {
        recipientType: "admin",
        type: "CHAT_SUPPORT",
        title: "Yêu cầu hỗ trợ mới",
        message: "Khách hàng đang chờ hỗ trợ tại phiên chat.",
    };

    const first = new Notification(fields);
    const second = new Notification(fields);

    assert.equal(first.get("dedupKey"), undefined);
    assert.equal(second.get("dedupKey"), undefined);
});
