import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
jest.mock("antd", () => {
    const React = jest.requireActual("react");
    const Button = ({ children, ...props }) => React.createElement("button", props, children);
    const Text = ({ children }) => React.createElement("span", null, children);
    return {
        Button,
        Modal: ({ open, title, children, footer, onCancel }) => open
            ? React.createElement(
                "div",
                null,
                React.createElement("button", { "aria-label": "Close modal", onClick: onCancel }),
                title,
                children,
                footer
            )
            : null,
        Typography: { Text },
        message: { error: jest.fn(), success: jest.fn() },
    };
});
jest.mock("@ant-design/icons", () => {
    const React = jest.requireActual("react");
    const Icon = () => React.createElement("span");
    return {
        CheckCircleOutlined: Icon,
        CloseCircleOutlined: Icon,
        QrcodeOutlined: Icon,
    };
});
jest.mock("../../utils", () => ({ convertPrice: String }));

import PaymentQRModal from "./PaymentQRModal";

afterEach(() => {
    jest.useRealTimers();
});

test("counts down to server expiry and allows closing without cancelling", () => {
    jest.useFakeTimers();
    const paymentExpiresAt = new Date(Date.now() + 2000).toISOString();
    const onCancel = jest.fn();
    const onExpire = jest.fn();
    const onClose = jest.fn();

    render(
        <PaymentQRModal
            isOpen
            orderId="order-123"
            paymentExpiresAt={paymentExpiresAt}
            socketRef={{ current: null }}
            onCancel={onCancel}
            onExpire={onExpire}
            onClose={onClose}
        />
    );

    expect(screen.getByText("00:02")).toBeInTheDocument();

    act(() => {
        jest.advanceTimersByTime(2000);
    });

    expect(screen.getByText("⏰ Hết thời gian thanh toán")).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
    expect(onExpire).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onCancel).not.toHaveBeenCalled();
});
