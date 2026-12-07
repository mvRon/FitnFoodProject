const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

const userService = {};
const jwtService = {};
const controllerPath = path.resolve(__dirname, "../src/controllers/UserController.js");
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
    if (parent?.filename === controllerPath && request === "../services/UserService") {
        return userService;
    }
    if (parent?.filename === controllerPath && request === "../services/JwtService") {
        return jwtService;
    }
    return originalLoad.call(this, request, parent, isMain);
};

delete require.cache[controllerPath];
const UserController = require(controllerPath);
Module._load = originalLoad;

function createResponse() {
    return {
        statusCode: null,
        body: null,
        cookieCall: null,
        clearCookieCall: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        cookie(name, value, options) {
            this.cookieCall = { name, value, options };
            return this;
        },
        clearCookie(name, options) {
            this.clearCookieCall = { name, options };
            return this;
        },
    };
}

test("login sets a seven-day HttpOnly Secure refresh cookie without returning it", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    userService.loginAccount = async () => ({
        status: "OK",
        message: "Login successful!",
        data: { id: "user-1", name: "User", email: "user@example.com" },
        access_token: "access-token",
        refresh_token: "refresh-token",
    });
    const res = createResponse();

    try {
        await UserController.loginAccount({
            body: { email: "user@example.com", password: "password" },
        }, res);

        assert.deepEqual(res.body, {
            status: "OK",
            message: "Login successful!",
            data: { id: "user-1", name: "User", email: "user@example.com" },
            access_token: "access-token",
        });
        assert.deepEqual(res.cookieCall, {
            name: "refresh_token",
            value: "refresh-token",
            options: {
                httpOnly: true,
                secure: true,
                sameSite: "strict",
                path: "/api/user",
                maxAge: 7 * 24 * 60 * 60 * 1000,
            },
        });
    } finally {
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
    }
});

test("refresh uses only the refresh cookie", async () => {
    let receivedToken;
    jwtService.refreshToken = async (token) => {
        receivedToken = token;
        return {
            status: "OK",
            message: "Token refreshed successfully!",
            access_token: "new-access-token",
        };
    };
    const res = createResponse();

    await UserController.refreshToken({
        cookies: { refresh_token: "cookie-refresh-token" },
        headers: { token: "Bearer header-refresh-token" },
    }, res);

    assert.equal(receivedToken, "cookie-refresh-token");
    assert.deepEqual(res.body, {
        status: "OK",
        message: "Token refreshed successfully!",
        access_token: "new-access-token",
    });
});

test("refresh refuses a header token when the cookie is absent", async () => {
    let serviceCalled = false;
    jwtService.refreshToken = async () => {
        serviceCalled = true;
        return { status: "OK", access_token: "new-access-token" };
    };
    const res = createResponse();

    await UserController.refreshToken({
        cookies: {},
        headers: { token: "Bearer header-refresh-token" },
    }, res);

    assert.equal(serviceCalled, false);
    assert.equal(res.body.status, "ERR");
});

test("logout clears the refresh cookie with matching security scope", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const res = createResponse();

    try {
        await UserController.logoutAccount({}, res);

        assert.deepEqual(res.clearCookieCall, {
            name: "refresh_token",
            options: {
                httpOnly: true,
                secure: true,
                sameSite: "strict",
                path: "/api/user",
            },
        });
    } finally {
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
    }
});
