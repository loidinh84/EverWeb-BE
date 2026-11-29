import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";
import { submitPublicRsvp } from "./publicWeddingService.js";

export const READ_ONLY_TOOLS = new Set([
  "get_guest_rsvp_summary",
  "get_gift_summary",
  "get_wedding_overview",
]);

/**
 * Định nghĩa các AI Tool chuẩn OpenAI/Groq Function Calling.
 */
export const AI_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_guest_rsvp_summary",
      description:
        "Tra cứu số liệu THỰC TẾ hiện tại về danh sách khách mời, số lượng tham dự (RSVP), từ chối, chưa phản hồi và tình trạng các bàn tiệc từ CSDL. Gọi ngay tool này khi người dùng hỏi về số lượng khách, ai chưa phản hồi hoặc chỗ trống bàn tiệc.",
      parameters: {
        type: "object",
        properties: {
          status_filter: {
            type: "string",
            description: "Tùy chọn lọc: all | attending | declined | pending",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_gift_summary",
      description:
        "Tra cứu số liệu THỰC TẾ về Sổ Quà mừng cưới (tổng số tiền mừng, số khoản đã xác nhận/chờ xác nhận, người gửi gần đây và tài khoản VietQR).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_wedding_overview",
      description:
        "Tra cứu thông tin tổng quan hồ sơ đám cưới, lịch trình sự kiện đã lưu và tiến độ checklist chuẩn bị cưới.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "submit_guest_rsvp",
      description:
        "Ghi nhận xác nhận tham dự (RSVP) của khách mời ngay trong cuộc trò chuyện. Hãy gọi tool này ngay khi khách mời cho biết tên và có tham dự hay không (kèm số người đi cùng, món ăn, dị ứng, lời chúc, email, SĐT nếu có).",
      parameters: {
        type: "object",
        properties: {
          guest_name: {
            type: "string",
            description: "Họ và tên đầy đủ của khách mời báo tham dự hoặc từ chối",
          },
          attending: {
            type: "boolean",
            description: "true nếu khách sẽ tham dự, false nếu khách bận/từ chối",
          },
          companions: {
            type: "integer",
            description: "Số người đi cùng (mặc định là 0 nếu đi một mình)",
          },
          meal: {
            type: "string",
            description: "Khẩu phần ăn ưu tiên (ví dụ: Món mặn, Món chay)",
          },
          allergy: {
            type: "string",
            description: "Ghi chú dị ứng thực phẩm nếu có",
          },
          note: {
            type: "string",
            description: "Lời chúc phúc hoặc ghi chú gửi cô dâu chú rể",
          },
          email: {
            type: "string",
            description: "Email của khách mời (nếu cung cấp)",
          },
          phone: {
            type: "string",
            description: "Số điện thoại của khách mời (nếu cung cấp)",
          },
          wedding_slug: {
            type: "string",
            description: "Slug đường dẫn của đám cưới nếu có",
          },
        },
        required: ["guest_name", "attending"],
      },
    },
  },
];

/**
 * Tìm wedding slug hợp lệ từ weddingSlug, weddingId hoặc fallback hồ sơ gần nhất.
 */
export async function resolveWeddingForTool({ weddingId, weddingSlug } = {}) {
  if (weddingSlug && String(weddingSlug).trim()) {
    const bySlug = await prisma.weddings.findFirst({
      where: { slug: String(weddingSlug).trim() },
      select: { id: true, slug: true, title: true, groom_name: true, bride_name: true },
    });
    if (bySlug) return bySlug;
  }

  if (weddingId && String(weddingId).length === 36) {
    const byId = await prisma.weddings.findUnique({
      where: { id: String(weddingId) },
      select: { id: true, slug: true, title: true, groom_name: true, bride_name: true },
    });
    if (byId) return byId;
  }

  const fallback = await prisma.weddings.findFirst({
    orderBy: { id: "desc" },
    select: { id: true, slug: true, title: true, groom_name: true, bride_name: true },
  });
  return fallback;
}

/**
 * Chuẩn hóa dữ liệu đầu vào cho submit_guest_rsvp từ nhiều nguồn (OpenAI args / frontend form).
 */
export function normalizeSubmitGuestRsvpInput(raw = {}) {
  const guestName = String(raw.guest_name || raw.guestName || raw.name || "").trim();
  const attendingRaw = raw.attending;
  const attending =
    typeof attendingRaw === "boolean"
      ? attendingRaw
      : raw.status === "declined"
      ? false
      : String(attendingRaw).toLowerCase() !== "false";

  const companions = Math.max(0, Number(raw.companions) || 0);
  const meal = String(raw.meal || "").trim();
  const allergy = String(raw.allergy || "").trim();
  const note = String(raw.note || raw.wishes || "").trim();
  const email = String(raw.email || "").trim();
  const phone = String(raw.phone || "").trim();
  const weddingSlug = String(raw.wedding_slug || raw.weddingSlug || "").trim();

  return {
    guest_name: guestName,
    attending,
    companions: attending ? companions : 0,
    meal: attending ? meal : "",
    allergy: attending ? allergy : "",
    note,
    email,
    phone,
    wedding_slug: weddingSlug,
  };
}

/**
 * Tạo bản xem trước xác nhận cho Frontend khi LLM gọi tool.
 */
export function buildToolPreview(toolName, rawArgs = {}, toolCallId = null) {
  if (toolName !== "submit_guest_rsvp") return null;

  const args = normalizeSubmitGuestRsvpInput(rawArgs);
  const statusText = args.attending ? "Tham dự" : "Không thể tham dự";
  const companionsText =
    args.attending && args.companions > 0 ? ` (đi cùng ${args.companions} người)` : "";
  const extraParts = [
    args.meal ? `Món: ${args.meal}` : null,
    args.allergy ? `Dị ứng: ${args.allergy}` : null,
    args.note ? `Lời chúc: "${args.note}"` : null,
  ].filter(Boolean);

  return {
    id: toolCallId || `tool-${Date.now()}`,
    type: "SUBMIT_GUEST_RSVP",
    toolName: "submit_guest_rsvp",
    title: "Xác nhận tham dự (RSVP)",
    summary: `Khách **${args.guest_name || "Chưa rõ tên"}** báo **${statusText}**${companionsText}${
      extraParts.length ? ` · ${extraParts.join(" · ")}` : ""
    }.`,
    params: args,
    riskLevel: "normal",
    requiresConfirmation: true,
    status: "pending",
  };
}

/**
 * Thực thi thực sự AI Tool `submit_guest_rsvp` và nối với API `submitPublicRsvp`.
 */
export async function submit_guest_rsvp(input = {}, context = {}) {
  const normalized = normalizeSubmitGuestRsvpInput(input);
  if (!normalized.guest_name) {
    throw new AppError("Vui lòng cho biết họ và tên của bạn để xác nhận RSVP.", 400);
  }

  const wedding = await resolveWeddingForTool({
    weddingId: context.weddingId,
    weddingSlug: normalized.wedding_slug || context.weddingSlug,
  });

  if (!wedding?.slug) {
    throw new AppError("Không tìm thấy hồ sơ đám cưới để ghi nhận RSVP.", 404);
  }

  const rsvpResult = await submitPublicRsvp(wedding.slug, {
    guestName: normalized.guest_name,
    attending: normalized.attending,
    status: normalized.attending ? "attending" : "declined",
    companions: normalized.companions,
    meal: normalized.meal,
    allergy: normalized.allergy,
    note: normalized.note,
    email: normalized.email,
    phone: normalized.phone,
  });

  const coupleName =
    wedding.title ||
    [wedding.groom_name, wedding.bride_name].filter(Boolean).join(" & ") ||
    "EverWeb";

  return {
    toolName: "submit_guest_rsvp",
    weddingId: wedding.id,
    weddingSlug: wedding.slug,
    weddingTitle: coupleName,
    guest: rsvpResult.guest,
    answer: rsvpResult.answer,
    detail: normalized.attending
      ? `Đã ghi nhận **${normalized.guest_name}** xác nhận **Tham dự**${
          normalized.companions > 0 ? ` (cùng ${normalized.companions} người)` : ""
        } cho đám cưới **${coupleName}**.`
      : `Đã ghi nhận phản hồi **Không thể tham dự** của **${normalized.guest_name}** cho đám cưới **${coupleName}**.`,
  };
}

/**
 * Đọc thống kê khách mời & bàn tiệc thật từ Neon PostgreSQL.
 */
export async function get_guest_rsvp_summary(input = {}, context = {}) {
  const wedding = await resolveWeddingForTool({
    weddingId: context.weddingId,
    weddingSlug: context.weddingSlug,
  });
  if (!wedding?.id) {
    throw new AppError("Không tìm thấy hồ sơ đám cưới để tra cứu khách mời.", 404);
  }

  const [dbGuests, featureRows] = await Promise.all([
    prisma.guests.findMany({
      where: { wedding_id: wedding.id },
      orderBy: { full_name: "asc" },
      select: {
        full_name: true,
        rsvp_status: true,
        attending_count: true,
        max_companions: true,
      },
    }),
    prisma.$queryRawUnsafe(
      `SELECT website_config FROM wedding_feature_configs WHERE wedding_id = $1::uuid LIMIT 1`,
      wedding.id
    ),
  ]);

  const attending = dbGuests.filter((g) => g.rsvp_status === "attending" || g.rsvp_status === "accepted");
  const declined = dbGuests.filter((g) => g.rsvp_status === "declined");
  const pending = dbGuests.filter((g) => !g.rsvp_status || g.rsvp_status === "pending");
  const totalHeadcount = attending.reduce((sum, g) => sum + (Number(g.attending_count) || 1), 0);

  const tables = Array.isArray(featureRows?.[0]?.website_config?.seatingTables)
    ? featureRows[0].website_config.seatingTables
    : [];

  return {
    toolName: "get_guest_rsvp_summary",
    weddingId: wedding.id,
    totalGuests: dbGuests.length,
    attendingCount: attending.length,
    totalHeadcount,
    declinedCount: declined.length,
    pendingCount: pending.length,
    samplePendingGuests: pending.slice(0, 8).map((g) => g.full_name),
    sampleAttendingGuests: attending.slice(0, 8).map((g) => g.full_name),
    tableCount: tables.length,
    tables: tables.slice(0, 10).map((t) => ({
      name: t.name,
      occupied: Array.isArray(t.guests) ? t.guests.length : 0,
      capacity: Number(t.capacity) || 8,
    })),
    detail: `Tổng ${dbGuests.length} khách (Tham dự: ${attending.length} thiệp / ${totalHeadcount} người, Từ chối: ${declined.length}, Chờ phản hồi: ${pending.length}).`,
  };
}

/**
 * Đọc thống kê Sổ quà mừng & VietQR thật từ Neon PostgreSQL.
 */
export async function get_gift_summary(_input = {}, context = {}) {
  const wedding = await resolveWeddingForTool({
    weddingId: context.weddingId,
    weddingSlug: context.weddingSlug,
  });
  if (!wedding?.id) {
    throw new AppError("Không tìm thấy hồ sơ đám cưới để tra cứu quà mừng.", 404);
  }

  const [gifts, accounts] = await Promise.all([
    prisma.gifts.findMany({
      where: { wedding_id: wedding.id },
      orderBy: { created_at: "desc" },
    }),
    prisma.gift_accounts.findMany({
      where: { wedding_id: wedding.id },
    }),
  ]);

  const totalAmount = gifts.reduce((sum, g) => sum + Number(g.amount || 0), 0);
  const confirmed = gifts.filter((g) => g.status === "confirmed");
  const pending = gifts.filter((g) => g.status !== "confirmed");

  return {
    toolName: "get_gift_summary",
    weddingId: wedding.id,
    totalGifts: gifts.length,
    totalAmountVnd: totalAmount,
    confirmedCount: confirmed.length,
    pendingCount: pending.length,
    recentGifts: gifts.slice(0, 6).map((g) => ({
      giverName: g.giver_name,
      amountVnd: Number(g.amount || 0),
      status: g.status,
      message: g.message || "",
    })),
    bankAccounts: accounts.map((a) => ({
      bankCode: a.bank_code,
      accountNumber: a.account_number,
      accountName: a.account_name,
      isEnabled: Boolean(a.is_enabled),
    })),
    detail: `Có ${gifts.length} khoản quà mừng với tổng giá trị ${totalAmount.toLocaleString("vi-VN")} VNĐ (${confirmed.length} đã xác nhận).`,
  };
}

/**
 * Đọc tổng quan hồ sơ đám cưới & lịch trình thật.
 */
export async function get_wedding_overview(_input = {}, context = {}) {
  const wedding = await resolveWeddingForTool({
    weddingId: context.weddingId,
    weddingSlug: context.weddingSlug,
  });
  if (!wedding?.id) {
    throw new AppError("Không tìm thấy hồ sơ đám cưới.", 404);
  }

  const [fullWedding, featureRows] = await Promise.all([
    prisma.weddings.findUnique({ where: { id: wedding.id } }),
    prisma.$queryRawUnsafe(
      `SELECT website_config, stationery_config FROM wedding_feature_configs WHERE wedding_id = $1::uuid LIMIT 1`,
      wedding.id
    ),
  ]);

  const webConfig = featureRows?.[0]?.website_config || {};
  const stationery = featureRows?.[0]?.stationery_config || {};
  const scheduleItems = Array.isArray(webConfig.scheduleItems) ? webConfig.scheduleItems : [];

  return {
    toolName: "get_wedding_overview",
    wedding: {
      id: fullWedding.id,
      slug: fullWedding.slug,
      title: fullWedding.title,
      groomName: fullWedding.groom_name,
      brideName: fullWedding.bride_name,
      weddingDate: fullWedding.wedding_date,
      venueName: fullWedding.venue_name,
      venueAddress: fullWedding.venue_address,
      totalBudgetVnd: Number(fullWedding.total_budget || 0),
    },
    templateId: stationery.selectedTemplateId || stationery.templateId || "N00",
    scheduleItems: scheduleItems.slice(0, 10),
    detail: `Hồ sơ "${fullWedding.title || fullWedding.slug}" đang dùng mẫu thiệp ${stationery.selectedTemplateId || stationery.templateId || "N00"}.`,
  };
}

/**
 * Bộ điều phối thực thi AI Tool + ghi log vào `chat_tool_logs` nếu có `sessionId`.
 */
export async function executeAiTool({
  toolName,
  input = {},
  weddingId,
  weddingSlug,
  sessionId,
  confirmedByUser = false,
}) {
  let output;
  let status = "success";

  try {
    if (toolName === "submit_guest_rsvp") {
      output = await submit_guest_rsvp(input, { weddingId, weddingSlug });
    } else if (toolName === "get_guest_rsvp_summary") {
      output = await get_guest_rsvp_summary(input, { weddingId, weddingSlug });
    } else if (toolName === "get_gift_summary") {
      output = await get_gift_summary(input, { weddingId, weddingSlug });
    } else if (toolName === "get_wedding_overview") {
      output = await get_wedding_overview(input, { weddingId, weddingSlug });
    } else {
      throw new AppError(`AI Tool "${toolName}" chưa được hỗ trợ.`, 400);
    }
  } catch (err) {
    status = "error";
    output = { error: err.message };
    if (sessionId && String(sessionId).length === 36) {
      await prisma.chat_tool_logs
        .create({
          data: {
            session_id: sessionId,
            tool_name: toolName,
            input,
            output,
            status: "error",
            confirmed_by_user: Boolean(confirmedByUser),
          },
        })
        .catch(() => {});
    }
    throw err;
  }

  if (sessionId && String(sessionId).length === 36) {
    await prisma.chat_tool_logs
      .create({
        data: {
          session_id: sessionId,
          tool_name: toolName,
          input,
          output: {
            guestId: output?.guest?.id,
            weddingSlug: output?.weddingSlug,
            rsvpStatus: output?.guest?.rsvp_status,
          },
          status,
          confirmed_by_user: Boolean(confirmedByUser),
        },
      })
      .catch(() => {});
  }

  return output;
}

