import express from "express";
import { setEcommerceStock } from "../controllers/EcommerceStockController.js";

const router = express.Router();

router.put("/shoe-sales/ecommerce-stock", setEcommerceStock);

export default router;
