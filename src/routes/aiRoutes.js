import express from "express";
import aiController from "../controllers/aiController.js";
import adminService from "../services/adminService.js";
import AppError from "../utils/AppError.js";
import {
  authenticate,
  authorize,
  optionalAuthenticate,
} from "../middlewares/authMiddleware.js";

const router = express.Router();

const requireAiEnabled = async (req, res, next) => {
  try {
    const enabled = await adminService.isAiChatbotEnabled();
    if (!enabled) {
      return next(
        new AppError(
          "Trợ lý AI đang tạm bảo trì theo cấu hình Quản trị viên. Vui lòng thử lại sau.",
          503
        )
      );
    }
    next();
  } catch (err) {
    next(err);
  }
};

// [POST] /api/ai/chat - Chat tự do (quick chat / multi-turn)
router.post("/chat", requireAiEnabled, aiController.chat);

// [POST] /api/ai/tools/execute - Thực thi AI Tool sau khi người dùng xác nhận
router.post("/tools/execute", optionalAuthenticate, aiController.executeTool);

// [POST] /api/ai/session-chat - Chat theo phiên có lưu lịch sử vào CSDL
router.post("/session-chat", requireAiEnabled, optionalAuthenticate, aiController.sessionChat);

// [GET] /api/ai/sessions - Lấy danh sách các phiên trò chuyện (lịch sử)
router.get("/sessions", optionalAuthenticate, aiController.getSessions);

// [POST] /api/ai/sessions - Tạo phiên trò chuyện mới (New Chat)
router.post("/sessions", optionalAuthenticate, aiController.createSession);

// [GET] /api/ai/sessions/:sessionId - Xem chi tiết 1 phiên trò chuyện kèm lịch sử tin nhắn
router.get("/sessions/:sessionId", optionalAuthenticate, aiController.getSessionDetail);

// [DELETE] /api/ai/sessions/:sessionId - Xóa 1 phiên trò chuyện
router.delete("/sessions/:sessionId", optionalAuthenticate, aiController.deleteSession);

// [DELETE] /api/ai/sessions - Xóa tất cả các phiên trò chuyện của đám cưới
router.delete("/sessions", optionalAuthenticate, aiController.clearAllSessions);

// [GET] /api/ai/prompt - Xem nội dung System Prompt Trợ lý Kế hoạch Cưới
router.get("/prompt", aiController.getSystemPrompt);

// --- NHÓM API HUẤN LUYỆN AI (ADMIN ONLY) ---
router.get("/training/prompts", authenticate, authorize("admin"), aiController.listPrompts);
router.post("/training/prompts", authenticate, authorize("admin"), aiController.createPrompt);
router.patch(
  "/training/prompts/:id/activate",
  authenticate,
  authorize("admin"),
  aiController.activatePrompt
);

router.get("/training/knowledge", authenticate, authorize("admin"), aiController.listKnowledge);
router.post("/training/knowledge", authenticate, authorize("admin"), aiController.createKnowledge);
router.patch("/training/knowledge/:id", authenticate, authorize("admin"), aiController.updateKnowledge);
router.delete("/training/knowledge/:id", authenticate, authorize("admin"), aiController.deleteKnowledge);
router.post("/training/search", authenticate, authorize("admin"), aiController.searchKnowledge);
router.get("/training/export-jsonl", authenticate, authorize("admin"), aiController.exportDataset);

export default router;

