import { Router } from "express";
import budgetController from "../controllers/budgetController.js";
import { authenticate } from "../middlewares/authMiddleware.js";

const router = Router();
router.use(authenticate);

router.get("/:weddingId", budgetController.getOverview);
router.patch("/:weddingId/total", budgetController.updateTotalBudget);
router.post("/:weddingId/seed-defaults", budgetController.seedDefaults);

router.post("/:weddingId/categories", budgetController.createCategory);
router.patch("/:weddingId/categories/:catId", budgetController.updateCategory);
router.delete("/:weddingId/categories/:catId", budgetController.deleteCategory);

router.post("/:weddingId/expenses", budgetController.createExpense);
router.patch("/:weddingId/expenses/:expId", budgetController.updateExpense);
router.delete("/:weddingId/expenses/:expId", budgetController.deleteExpense);

export default router;
