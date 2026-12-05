import express from "express";
import { reserveProductCodes } from "../utils/productCodes.js";

const router = express.Router();

// Reserve a block of unique product codes (SKUs) for barcode tags.
// Body: { count: number (1-1000), floor?: string (browser's old local counter, sent once) }
// Response: { first: "1000016001", last: "1000016200", count: 200 }
router.post("/product-codes/reserve", async (req, res) => {
  try {
    const result = await reserveProductCodes(req.body?.count, { floor: req.body?.floor });
    res.json(result);
  } catch (err) {
    if (err instanceof RangeError) {
      return res.status(400).json({ message: err.message });
    }
    console.error("Error reserving product codes:", err);
    res.status(500).json({ message: "Could not reserve product codes" });
  }
});

export default router;
