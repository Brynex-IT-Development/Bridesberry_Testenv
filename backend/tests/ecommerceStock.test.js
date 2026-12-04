import test from "node:test";
import assert from "node:assert/strict";
import { setEcommerceStock } from "../controllers/EcommerceStockController.js";

const call = async (body) => {
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(value) { this.body = value; return this; }
    };
    await setEcommerceStock({ body }, res);
    return res;
};

const itemId = "507f1f77bcf86cd799439011";

test("e-commerce stock rejects bad requests before touching the database", async () => {
    const bad = [
        undefined,
        {},
        { items: [] },
        { items: [{ itemId: "not-an-id", quantity: 1 }] },
        { items: [{ itemId, itemGroupId: "bad-group", quantity: 1 }] },
        { items: [{ itemId, quantity: -1 }] },
        { items: [{ itemId, quantity: 2.5 }] },
        { items: [{ itemId, quantity: "" }] },
        { items: [{ itemId, quantity: null }] },
        { items: Array.from({ length: 501 }, () => ({ itemId, quantity: 1 })) },
    ];
    for (const body of bad) {
        const res = await call(body);
        assert.equal(res.statusCode, 400, `expected 400 for ${JSON.stringify(body)?.slice(0, 80)}`);
        assert.ok(res.body.message);
    }
});
