import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";

const DEFAULT_KNOWLEDGE_SEED = [
  {
    title: "Nghi lễ cưới hỏi Việt Nam (Dạm ngõ, Ăn hỏi, Đón dâu)",
    category: "wedding_etiquette",
    mode: "owner",
    keywords: "dam ngo an hoi ruoc dau trap le vat phong tuc gia tien bắc trung nam",
    content:
      "Quy trình truyền thống gồm 3 bước chính: (1) Lễ Dạm ngõ gặp mặt hai gia đình thống nhất ngày cưới và sính lễ; (2) Lễ Ăn hỏi/Đính hôn trao tráp (miền Bắc thường 5/7/9 tráp lẻ, miền Nam 6/8 tráp chẵn); (3) Lễ Vu Quy/Thành Hôn rước dâu, thắp hương gia tiên và tiệc báo hỷ chiêu đãi khách.",
  },
  {
    title: "Tỷ lệ phân bổ ngân sách cưới chuẩn trên EverWeb",
    category: "wedding_etiquette",
    mode: "owner",
    keywords: "ngan sach chi phi du toan phan bo tien cuoi nha hang vay chup anh du phong",
    content:
      "Công thức phân bổ an toàn: Tiệc cưới & Địa điểm 45-50%; Chụp ảnh & Phóng sự 10-15%; Trang phục & Trang điểm 10-12%; Trang trí tiệc & Gia tiên 10%; Nhẫn cưới & Lễ vật 5-8%; Thiệp cưới & Quà cảm ơn 3-5%; Quỹ dự phòng bắt buộc 5-10%.",
  },
  {
    title: "Hướng dẫn quản lý khách mời & Nhập/Xuất Excel",
    category: "everweb_guide",
    mode: "owner",
    keywords: "khach moi excel nhap xuat rsvp nhom khach them khach dong bo neon",
    content:
      "Tại mục Danh sách khách mời (Guest List), cặp đôi có thể tải file Excel mẫu, nhập hàng loạt khách mời từ file .xlsx và tự động đồng bộ lên cơ sở dữ liệu Neon DB. Có thể lọc theo trạng thái RSVP (Tham dự, Từ chối, Chờ phản hồi) và phân nhóm họ hàng/bạn bè.",
  },
  {
    title: "Hướng dẫn Sơ đồ bàn tiệc thông minh",
    category: "everweb_guide",
    mode: "owner",
    keywords: "so do ban tiec xep ban chuyen ban them ban xoa ban tu dong xep cho",
    content:
      "Trong mục Sơ đồ bàn tiệc hoặc qua Chatbot AI, cặp đôi có thể thêm bàn, đổi số ghế, tự động xếp chỗ cho khách đã xác nhận tham dự, hoặc yêu cầu AI chuyển khách từ bàn này sang bàn khác kèm bước xác nhận.",
  },
  {
    title: "Bộ sưu tập 5 mẫu thiệp điện tử (N00 - N04) & Kho ảnh Cloudinary",
    category: "everweb_guide",
    mode: "owner",
    keywords: "thiep dien tu mau thiep n00 n01 n02 n03 n04 3d ruy bang song hy minimalist cloudinary anh cuoi",
    content:
      "EverWeb hỗ trợ 5 mẫu thiệp điện tử: N00 Ngoại Cảnh Biển, N01 Song Hỷ Truyền Thống (cửa mở đỏ vàng), N02 Tạp Chí Minimalist, N03 Vòm Hoa Botanical và N04 Ruy-băng & Hoa Xanh Navy. Cặp đôi có thể chọn ảnh trực tiếp từ thư mục Cloudinary của hệ thống.",
  },
  {
    title: "Sổ Quà mừng & Mã VietQR nhận mừng cưới",
    category: "everweb_guide",
    mode: "owner",
    keywords: "qua mung tien mung vietqr so tai khoan ngan hang mung cuoi cam on",
    content:
      "Tính năng Quà mừng (Registry) giúp cặp đôi cài đặt tài khoản ngân hàng VietQR cho nhà trai/nhà gái để khách ở xa gửi mừng tinh tế, theo dõi tổng tiền mừng thực tế và đánh dấu trạng thái đã xác nhận / gửi lời cảm ơn.",
  },
  {
    title: "Bảng giá các gói dịch vụ EverWeb",
    category: "pricing",
    mode: "all",
    keywords: "gia goi dich vu co ban tieu chuan cao cap pro free mien phi thanh toan",
    content:
      "EverWeb có 3 gói chính: Gói Khởi Đầu (Miễn phí - tạo thiệp cơ bản & quản lý khách mời tiêu chuẩn), Gói Tiêu Chuẩn / Pro (mở khóa toàn bộ mẫu thiệp 3D, website cưới, gửi email mời hàng loạt và VietQR), Gói Cao Cấp (tối ưu tên miền riêng, hỗ trợ ưu tiên và dung lượng album lớn).",
  },
  {
    title: "Hướng dẫn khách mời xác nhận tham dự (RSVP) ngay trên trang cưới",
    category: "faq",
    mode: "guest",
    keywords: "xac nhan tham du rsvp khach moi an chay di ung nguoi di cung bao ban",
    content:
      "Khách mời có thể mở biểu mẫu RSVP tại trang cưới công khai hoặc nhắn trực tiếp vào khung chat EverWeb AI (cung cấp họ tên, có tham dự hay không, số người đi cùng, yêu cầu ăn chay/dị ứng và lời chúc). Sau khi bấm Xác nhận, phản hồi sẽ lưu trực tiếp cho cô dâu chú rể.",
  },
];

let knowledgeTableEnsured = false;

function normalizeText(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Đảm bảo bảng `ai_knowledge_docs` tồn tại trên Neon DB và có sẵn dữ liệu nền.
 */
export async function ensureKnowledgeTableReady(seedOwnerId = null) {
  if (!knowledgeTableEnsured) {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS ai_knowledge_docs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title VARCHAR(255) NOT NULL,
        category VARCHAR(50) NOT NULL DEFAULT 'faq',
        mode VARCHAR(10) NOT NULL DEFAULT 'all',
        keywords TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_by UUID NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    knowledgeTableEnsured = true;
  }

  const countRows = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS total FROM ai_knowledge_docs`
  );
  const total = Number(countRows?.[0]?.total || 0);

  if (total === 0) {
    for (const item of DEFAULT_KNOWLEDGE_SEED) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO ai_knowledge_docs (title, category, mode, keywords, content, is_active, created_by)
         VALUES ($1, $2, $3, $4, $5, true, $6::uuid)`,
        item.title,
        item.category,
        item.mode,
        item.keywords,
        item.content,
        seedOwnerId || null
      );
    }
  }
}

/**
 * Lấy System Prompt huấn luyện đang kích hoạt từ bảng `chatbot_prompts`.
 */
export async function getActiveTrainedPrompt(mode = "owner") {
  const safeMode = mode === "guest" ? "guest" : "owner";
  try {
    const active = await prisma.chatbot_prompts.findFirst({
      where: { mode: safeMode, is_active: true },
      orderBy: { version: "desc" },
    });
    return active || null;
  } catch {
    return null;
  }
}

/**
 * Truy xuất tối đa 3 đoạn tri thức liên quan nhất từ `ai_knowledge_docs` (RAG nhẹ tiết kiệm token).
 */
export async function retrieveRelevantKnowledge(query = "", mode = "owner", limit = 3) {
  await ensureKnowledgeTableReady();
  const safeMode = mode === "guest" ? "guest" : "owner";

  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, title, category, mode, keywords, content
     FROM ai_knowledge_docs
     WHERE is_active = true AND (mode = 'all' OR mode = $1)
     ORDER BY updated_at DESC`,
    safeMode
  );

  if (!rows.length) return [];

  const qNorm = normalizeText(query);
  const tokens = qNorm.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return rows.slice(0, Math.min(2, limit));

  const scored = rows
    .map((doc) => {
      const titleNorm = normalizeText(doc.title);
      const kwNorm = normalizeText(doc.keywords);
      const contentNorm = normalizeText(doc.content);

      let score = 0;
      for (const tok of tokens) {
        if (kwNorm.includes(tok)) score += 3;
        if (titleNorm.includes(tok)) score += 2;
        if (contentNorm.includes(tok)) score += 1;
      }
      return { ...doc, score };
    })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit);
}

/**
 * Quản lý danh sách phiên bản Prompt (`chatbot_prompts`).
 */
export async function listPromptVersions(mode) {
  const where = mode && ["owner", "guest"].includes(mode) ? { mode } : {};
  const rows = await prisma.chatbot_prompts.findMany({
    where,
    orderBy: [{ mode: "asc" }, { version: "desc" }],
    include: {
      users: { select: { id: true, email: true, full_name: true } },
    },
  });
  return rows;
}

export async function createPromptVersion({ mode = "owner", content, activate = true, userId }) {
  const safeMode = mode === "guest" ? "guest" : "owner";
  const cleanContent = String(content || "").trim();
  if (!cleanContent) {
    throw new AppError("Nội dung hướng dẫn huấn luyện (prompt) không được để trống.", 400);
  }

  let creatorId = userId;
  if (!creatorId) {
    const adminUser = await prisma.user.findFirst({ where: { role: "admin" }, select: { id: true } });
    creatorId = adminUser?.id;
  }
  if (!creatorId) {
    throw new AppError("Không xác định được tài khoản tạo phiên bản prompt.", 400);
  }

  const latest = await prisma.chatbot_prompts.findFirst({
    where: { mode: safeMode },
    orderBy: { version: "desc" },
  });
  const nextVersion = (latest?.version || 0) + 1;

  if (activate) {
    await prisma.chatbot_prompts.updateMany({
      where: { mode: safeMode, is_active: true },
      data: { is_active: false },
    });
  }

  return prisma.chatbot_prompts.create({
    data: {
      created_by: creatorId,
      mode: safeMode,
      content: cleanContent,
      version: nextVersion,
      is_active: Boolean(activate),
    },
  });
}

export async function activatePromptVersion(id) {
  const target = await prisma.chatbot_prompts.findUnique({ where: { id } });
  if (!target) {
    throw new AppError("Không tìm thấy phiên bản prompt.", 404);
  }

  await prisma.$transaction([
    prisma.chatbot_prompts.updateMany({
      where: { mode: target.mode, is_active: true },
      data: { is_active: false },
    }),
    prisma.chatbot_prompts.update({
      where: { id },
      data: { is_active: true },
    }),
  ]);

  return prisma.chatbot_prompts.findUnique({ where: { id } });
}

/**
 * Quản lý Kho tri thức RAG (`ai_knowledge_docs`).
 */
export async function listKnowledgeDocs() {
  await ensureKnowledgeTableReady();
  return prisma.$queryRawUnsafe(
    `SELECT id, title, category, mode, keywords, content, is_active, created_at, updated_at
     FROM ai_knowledge_docs
     ORDER BY is_active DESC, updated_at DESC`
  );
}

export async function createKnowledgeDoc({ title, category = "faq", mode = "all", keywords = "", content, userId }) {
  await ensureKnowledgeTableReady(userId);
  const cleanTitle = String(title || "").trim();
  const cleanContent = String(content || "").trim();
  if (!cleanTitle || !cleanContent) {
    throw new AppError("Vui lòng nhập đầy đủ Tiêu đề và Nội dung tri thức.", 400);
  }
  const safeMode = ["all", "owner", "guest"].includes(mode) ? mode : "all";
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO ai_knowledge_docs (title, category, mode, keywords, content, is_active, created_by)
     VALUES ($1, $2, $3, $4, $5, true, $6::uuid)
     RETURNING id, title, category, mode, keywords, content, is_active, created_at, updated_at`,
    cleanTitle.slice(0, 255),
    String(category || "faq").slice(0, 50),
    safeMode,
    String(keywords || "").trim(),
    cleanContent,
    userId || null
  );
  return rows[0];
}

export async function updateKnowledgeDoc(id, payload = {}) {
  await ensureKnowledgeTableReady();
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT id, title, category, mode, keywords, content, is_active
     FROM ai_knowledge_docs WHERE id = $1::uuid LIMIT 1`,
    id
  );
  if (!existingRows.length) {
    throw new AppError("Không tìm thấy tài liệu tri thức.", 404);
  }
  const cur = existingRows[0];
  const nextTitle = payload.title !== undefined ? String(payload.title).trim() : cur.title;
  const nextCategory = payload.category !== undefined ? String(payload.category).trim() : cur.category;
  const nextMode =
    payload.mode !== undefined && ["all", "owner", "guest"].includes(payload.mode)
      ? payload.mode
      : cur.mode;
  const nextKeywords = payload.keywords !== undefined ? String(payload.keywords).trim() : cur.keywords;
  const nextContent = payload.content !== undefined ? String(payload.content).trim() : cur.content;
  const nextActive = payload.is_active !== undefined ? Boolean(payload.is_active) : cur.is_active;

  const updated = await prisma.$queryRawUnsafe(
    `UPDATE ai_knowledge_docs
     SET title = $1, category = $2, mode = $3, keywords = $4, content = $5, is_active = $6, updated_at = NOW()
     WHERE id = $7::uuid
     RETURNING id, title, category, mode, keywords, content, is_active, created_at, updated_at`,
    nextTitle,
    nextCategory,
    nextMode,
    nextKeywords,
    nextContent,
    nextActive,
    id
  );
  return updated[0];
}

export async function deleteKnowledgeDoc(id) {
  await ensureKnowledgeTableReady();
  const deleted = await prisma.$queryRawUnsafe(
    `DELETE FROM ai_knowledge_docs WHERE id = $1::uuid RETURNING id`,
    id
  );
  if (!deleted.length) {
    throw new AppError("Không tìm thấy tài liệu tri thức để xóa.", 404);
  }
  return { id };
}

/**
 * Xuất bộ dữ liệu hội thoại + tri thức dạng JSONL chuẩn OpenAI Fine-Tuning.
 */
export async function exportTrainingDatasetJsonl() {
  await ensureKnowledgeTableReady();
  const [ownerPrompt, guestPrompt, docs, sessions] = await Promise.all([
    getActiveTrainedPrompt("owner"),
    getActiveTrainedPrompt("guest"),
    listKnowledgeDocs(),
    prisma.chat_sessions.findMany({
      take: 100,
      orderBy: { created_at: "desc" },
      include: { chat_messages: { orderBy: { created_at: "asc" } } },
    }),
  ]);

  const lines = [];

  for (const doc of docs.filter((d) => d.is_active)) {
    const sys =
      doc.mode === "guest"
        ? guestPrompt?.content || "Bạn là lễ tân đám cưới thông minh của EverWeb."
        : ownerPrompt?.content || "Bạn là trợ lý lập kế hoạch đám cưới EverWeb.";
    lines.push(
      JSON.stringify({
        messages: [
          { role: "system", content: sys },
          { role: "user", content: `Hãy giải đáp hoặc hướng dẫn chi tiết về: ${doc.title}` },
          { role: "assistant", content: doc.content },
        ],
      })
    );
  }

  for (const s of sessions) {
    const msgs = (s.chat_messages || []).filter((m) => m.content && m.content.trim());
    if (msgs.length < 2) continue;
    const sys =
      s.mode === "guest"
        ? guestPrompt?.content || "Bạn là lễ tân đám cưới thông minh của EverWeb."
        : ownerPrompt?.content || "Bạn là trợ lý lập kế hoạch đám cưới EverWeb.";

    const conversation = [{ role: "system", content: sys }];
    for (const m of msgs) {
      conversation.push({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content.trim(),
      });
    }
    if (conversation[conversation.length - 1].role === "assistant") {
      lines.push(JSON.stringify({ messages: conversation }));
    }
  }

  return {
    totalSamples: lines.length,
    knowledgeSamples: docs.filter((d) => d.is_active).length,
    conversationSamples: Math.max(0, lines.length - docs.filter((d) => d.is_active).length),
    jsonl: lines.join("\n"),
  };
}

