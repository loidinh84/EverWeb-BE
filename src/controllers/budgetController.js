import budgetService from "../services/budgetService.js";

const budgetController = {
  async getOverview(req, res, next) {
    try {
      const data = await budgetService.getOverview(req.params.weddingId, req.user);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async updateTotalBudget(req, res, next) {
    try {
      const data = await budgetService.updateTotalBudget(
        req.params.weddingId,
        req.body?.total_budget,
        req.user
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật tổng ngân sách đám cưới",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async seedDefaults(req, res, next) {
    try {
      const data = await budgetService.seedDefaultCategories(
        req.params.weddingId,
        req.body?.total_budget,
        req.user
      );
      res.status(201).json({
        status: "success",
        message: "Đã khởi tạo bộ mục chi tiêu cưới gợi ý",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async createCategory(req, res, next) {
    try {
      const data = await budgetService.createCategory(
        req.params.weddingId,
        req.body,
        req.user
      );
      res.status(201).json({
        status: "success",
        message: "Đã thêm mục chi tiêu mới",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateCategory(req, res, next) {
    try {
      const data = await budgetService.updateCategory(
        req.params.weddingId,
        req.params.catId,
        req.body,
        req.user
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật mục chi tiêu",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteCategory(req, res, next) {
    try {
      const data = await budgetService.deleteCategory(
        req.params.weddingId,
        req.params.catId,
        req.user
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa mục chi tiêu",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async createExpense(req, res, next) {
    try {
      const data = await budgetService.createExpense(
        req.params.weddingId,
        req.body,
        req.user
      );
      res.status(201).json({
        status: "success",
        message: "Đã lưu note chi tiêu",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateExpense(req, res, next) {
    try {
      const data = await budgetService.updateExpense(
        req.params.weddingId,
        req.params.expId,
        req.body,
        req.user
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật khoản chi tiêu",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteExpense(req, res, next) {
    try {
      const data = await budgetService.deleteExpense(
        req.params.weddingId,
        req.params.expId,
        req.user
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa khoản chi tiêu",
        data,
      });
    } catch (err) {
      next(err);
    }
  },
};

export default budgetController;
