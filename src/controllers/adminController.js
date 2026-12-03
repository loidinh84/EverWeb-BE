import adminService from "../services/adminService.js";

const adminController = {
  async getOverview(req, res, next) {
    try {
      const data = await adminService.getOverviewStats();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async listUsers(req, res, next) {
    try {
      const data = await adminService.listUsers(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async updateUser(req, res, next) {
    try {
      const data = await adminService.updateUser(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật tài khoản người dùng.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listWeddings(req, res, next) {
    try {
      const data = await adminService.listWeddings(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async listOrders(req, res, next) {
    try {
      const data = await adminService.listSubscriptionOrders(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async approveOrder(req, res, next) {
    try {
      const data = await adminService.approveSubscriptionOrder(
        req.user.id,
        req.params.id
      );
      res.status(200).json({
        status: "success",
        message: "Đã duyệt đơn VietQR và kích hoạt gói cước cho cặp đôi.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async rejectOrder(req, res, next) {
    try {
      const data = await adminService.rejectSubscriptionOrder(
        req.user.id,
        req.params.id,
        req.body?.reason
      );
      res.status(200).json({
        status: "success",
        message: "Đã từ chối đơn hàng.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async getAiOps(req, res, next) {
    try {
      const data = await adminService.getAiOpsOverview();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async updateAiSettings(req, res, next) {
    try {
      const data = await adminService.updateAiSettings(
        req.user.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message:
          data.enabled === false
            ? "Đã kích hoạt Kill-Switch: Tạm tắt Chatbot AI toàn hệ thống."
            : "Đã lưu cấu hình vận hành AI.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listPhotoReports(req, res, next) {
    try {
      const data = await adminService.listPhotoReports(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async resolvePhotoReport(req, res, next) {
    try {
      const data = await adminService.resolvePhotoReport(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message: data.message,
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listAuditLogs(req, res, next) {
    try {
      const data = await adminService.listAuditLogs(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async listFeedbacks(req, res, next) {
    try {
      const data = await adminService.listFeedbacks(req.query);
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async updateFeedback(req, res, next) {
    try {
      const data = await adminService.updateFeedback(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message:
          data.status === "resolved"
            ? "Đã đánh dấu phản hồi là đã xử lý."
            : "Đã mở lại trạng thái phản hồi.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  // --- NHÓM 3: MASTER DATA & CẤU HÌNH HỆ THỐNG ---
  async listInvitationTemplates(req, res, next) {
    try {
      const data = await adminService.listInvitationTemplates();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async createInvitationTemplate(req, res, next) {
    try {
      const data = await adminService.createInvitationTemplate(
        req.user.id,
        req.body || {}
      );
      res.status(201).json({
        status: "success",
        message: "Đã thêm mẫu thiệp cưới mới.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateInvitationTemplate(req, res, next) {
    try {
      const data = await adminService.updateInvitationTemplate(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật mẫu thiệp cưới.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteInvitationTemplate(req, res, next) {
    try {
      const data = await adminService.deleteInvitationTemplate(
        req.user.id,
        req.params.id
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa mẫu thiệp cưới.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listBudgetTemplates(req, res, next) {
    try {
      const data = await adminService.listBudgetTemplates();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async createBudgetTemplate(req, res, next) {
    try {
      const data = await adminService.createBudgetTemplate(
        req.user.id,
        req.body || {}
      );
      res.status(201).json({
        status: "success",
        message: "Đã thêm hạng mục ngân sách mẫu.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateBudgetTemplate(req, res, next) {
    try {
      const data = await adminService.updateBudgetTemplate(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật hạng mục ngân sách mẫu.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteBudgetTemplate(req, res, next) {
    try {
      const data = await adminService.deleteBudgetTemplate(
        req.user.id,
        req.params.id
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa hạng mục ngân sách mẫu.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listTaskTemplates(req, res, next) {
    try {
      const data = await adminService.listTaskTemplates();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async createTaskTemplate(req, res, next) {
    try {
      const data = await adminService.createTaskTemplate(
        req.user.id,
        req.body || {}
      );
      res.status(201).json({
        status: "success",
        message: "Đã tạo bộ mẫu checklist mới.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteTaskTemplate(req, res, next) {
    try {
      const data = await adminService.deleteTaskTemplate(
        req.user.id,
        req.params.id
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa bộ mẫu checklist.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async addTaskTemplateItem(req, res, next) {
    try {
      const data = await adminService.addTaskTemplateItem(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(201).json({
        status: "success",
        message: "Đã thêm đầu việc vào bộ mẫu.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteTaskTemplateItem(req, res, next) {
    try {
      const data = await adminService.deleteTaskTemplateItem(
        req.user.id,
        req.params.itemId
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa đầu việc khỏi bộ mẫu.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listServiceCategories(req, res, next) {
    try {
      const data = await adminService.listServiceCategories();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async createServiceCategory(req, res, next) {
    try {
      const data = await adminService.createServiceCategory(
        req.user.id,
        req.body || {}
      );
      res.status(201).json({
        status: "success",
        message: "Đã thêm danh mục dịch vụ cưới.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateServiceCategory(req, res, next) {
    try {
      const data = await adminService.updateServiceCategory(
        req.user.id,
        req.params.id,
        req.body || {}
      );
      res.status(200).json({
        status: "success",
        message: "Đã cập nhật danh mục dịch vụ.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteServiceCategory(req, res, next) {
    try {
      const data = await adminService.deleteServiceCategory(
        req.user.id,
        req.params.id
      );
      res.status(200).json({
        status: "success",
        message: "Đã xóa danh mục dịch vụ.",
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async listSystemSettings(req, res, next) {
    try {
      const data = await adminService.listSystemSettings();
      res.status(200).json({ status: "success", data });
    } catch (err) {
      next(err);
    }
  },

  async upsertSystemSetting(req, res, next) {
    try {
      const data = await adminService.upsertSystemSetting(
        req.user.id,
        req.params.key,
        req.body?.value
      );
      res.status(200).json({
        status: "success",
        message: `Đã lưu cấu hình "${data.key}".`,
        data,
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteSystemSetting(req, res, next) {
    try {
      const data = await adminService.deleteSystemSetting(
        req.user.id,
        req.params.key
      );
      res.status(200).json({
        status: "success",
        message: `Đã xóa cấu hình "${data.key}".`,
        data,
      });
    } catch (err) {
      next(err);
    }
  },
};

export default adminController;

