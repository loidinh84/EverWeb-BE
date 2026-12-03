import prisma from "../config/db.js";
import AppError from "../utils/AppError.js";

const ALLOWED_ROLES = new Set(["couple", "guest", "admin"]);

const BILLING_CYCLES = {
  event: { id: "event", label: "Theo 1 Sự kiện", durationDays: 180 },
  lifetime: { id: "lifetime", label: "Lưu trữ Vĩnh viễn", durationDays: null },
};

const PLAN_LABELS = {
  free: "Cơ Bản",
  pro: "Pro — Mùa Cưới",
  vip: "VIP — Trọn Gói",
};

const AI_KILL_SWITCH_KEY = "ai_chatbot_enabled";
const AI_BUDGET_KEY = "ai_monthly_budget_vnd";
const DEFAULT_AI_BUDGET_VND = 600000;

async function writeAuditLog(tx, { actorId, action, entityType, entityId, oldValue, newValue }) {
  try {
    await tx.audit_logs.create({
      data: {
        actor_id: actorId || null,
        action,
        entity_type: entityType,
        entity_id: entityId || null,
        old_value: oldValue ?? undefined,
        new_value: newValue ?? undefined,
      },
    });
  } catch {
    // Không làm gián đoạn thao tác chính nếu ghi audit gặp lỗi không nghiêm trọng
  }
}

function buildDateBuckets(days = 7) {
  const buckets = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    buckets.push({ key, label, users: 0, orders: 0, revenue: 0, aiCalls: 0 });
  }
  return buckets;
}

const adminService = {
  async isAiChatbotEnabled() {
    const setting = await prisma.system_settings.findUnique({
      where: { key: AI_KILL_SWITCH_KEY },
    });
    if (!setting) return true;
    return setting.value !== "false";
  },

  async getOverviewStats() {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setHours(0, 0, 0, 0);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      totalUsers,
      activeUsers,
      adminCount,
      totalWeddings,
      publishedInvitations,
      totalGuests,
      rsvpGroups,
      orderStatusGroups,
      paidRevenueAgg,
      aiUsageAgg,
      aiSessionsCount,
      recentUsers7d,
      recentOrders7d,
      recentAi7d,
      latestOrders,
      latestWeddings,
      aiSetting,
      budgetSetting,
      openPhotoReports,
      allFeedbackLogs,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { is_active: true } }),
      prisma.user.count({ where: { role: "admin" } }),
      prisma.weddings.count(),
      prisma.invitations.count({ where: { is_published: true } }),
      prisma.guests.count(),
      prisma.guests.groupBy({
        by: ["rsvp_status"],
        _count: { _all: true },
      }),
      prisma.subscription_orders.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.subscription_orders.aggregate({
        where: { status: "paid" },
        _sum: { final_amount: true },
      }),
      prisma.llm_usage_logs.aggregate({
        _count: { _all: true },
        _sum: { input_tokens: true, output_tokens: true, cost: true },
      }),
      prisma.chat_sessions.count(),
      prisma.user.findMany({
        where: { created_at: { gte: sevenDaysAgo } },
        select: { created_at: true },
      }),
      prisma.subscription_orders.findMany({
        where: { created_at: { gte: sevenDaysAgo } },
        select: { created_at: true, status: true, final_amount: true },
      }),
      prisma.llm_usage_logs.findMany({
        where: { created_at: { gte: sevenDaysAgo } },
        select: { created_at: true },
      }),
      prisma.subscription_orders.findMany({
        orderBy: { created_at: "desc" },
        take: 5,
        include: {
          users: { select: { id: true, full_name: true, email: true } },
        },
      }),
      prisma.weddings.findMany({
        orderBy: { wedding_date: "desc" },
        take: 5,
        include: {
          users: { select: { full_name: true, email: true } },
          _count: { select: { guests: true, tasks: true } },
        },
      }),
      prisma.system_settings.findUnique({ where: { key: AI_KILL_SWITCH_KEY } }),
      prisma.system_settings.findUnique({ where: { key: AI_BUDGET_KEY } }),
      prisma.photo_reports.count({ where: { status: "open" } }),
      prisma.audit_logs.findMany({
        where: { action: "USER_FEEDBACK" },
        select: { new_value: true },
      }),
    ]);

    const rsvpMap = { attending: 0, declined: 0, pending: 0 };
    for (const row of rsvpGroups) {
      const key = String(row.rsvp_status || "pending").toLowerCase();
      if (key in rsvpMap) rsvpMap[key] = row._count._all;
    }

    const orderMap = { pending: 0, paid: 0, rejected: 0 };
    for (const row of orderStatusGroups) {
      const key = String(row.status || "pending").toLowerCase();
      orderMap[key] = (orderMap[key] || 0) + row._count._all;
    }

    const buckets = buildDateBuckets(7);
    const bucketIndex = new Map(buckets.map((b) => [b.key, b]));

    for (const u of recentUsers7d) {
      const key = u.created_at.toISOString().slice(0, 10);
      if (bucketIndex.has(key)) bucketIndex.get(key).users += 1;
    }
    for (const o of recentOrders7d) {
      const key = o.created_at.toISOString().slice(0, 10);
      if (bucketIndex.has(key)) {
        bucketIndex.get(key).orders += 1;
        if (o.status === "paid") {
          bucketIndex.get(key).revenue += Number(o.final_amount || 0);
        }
      }
    }
    for (const log of recentAi7d) {
      const key = log.created_at.toISOString().slice(0, 10);
      if (bucketIndex.has(key)) bucketIndex.get(key).aiCalls += 1;
    }

    const rsvpResponded = rsvpMap.attending + rsvpMap.declined;
    const rsvpRate =
      totalGuests > 0 ? Math.round((rsvpResponded / totalGuests) * 100) : 0;

    const openFeedbacks = allFeedbackLogs.filter(
      (row) => (row.new_value?.status || "open") !== "resolved"
    ).length;

    return {
      kpis: {
        totalUsers,
        activeUsers,
        lockedUsers: totalUsers - activeUsers,
        adminCount,
        totalWeddings,
        publishedInvitations,
        openPhotoReports,
        openFeedbacks,
        totalGuests,
        rsvpAttending: rsvpMap.attending,
        rsvpDeclined: rsvpMap.declined,
        rsvpPending: rsvpMap.pending,
        rsvpRate,
        pendingOrders: orderMap.pending || 0,
        paidOrders: orderMap.paid || 0,
        rejectedOrders: orderMap.rejected || 0,
        totalRevenue: Number(paidRevenueAgg._sum.final_amount || 0),
        aiSessions: aiSessionsCount,
        aiCalls: aiUsageAgg._count._all || 0,
        aiTotalTokens:
          (aiUsageAgg._sum.input_tokens || 0) +
          (aiUsageAgg._sum.output_tokens || 0),
        aiTotalCostUsd: Number(aiUsageAgg._sum.cost || 0),
      },
      systemStatus: {
        aiChatbotEnabled: aiSetting ? aiSetting.value !== "false" : true,
        aiMonthlyBudgetVnd: budgetSetting
          ? Number(budgetSetting.value) || DEFAULT_AI_BUDGET_VND
          : DEFAULT_AI_BUDGET_VND,
      },
      trend7d: buckets,
      latestOrders: latestOrders.map((o) => ({
        id: o.id,
        order_code: o.order_code,
        plan_id: o.plan_id,
        plan_name: PLAN_LABELS[o.plan_id] || o.plan_id,
        cycle_id: o.cycle_id,
        final_amount: Number(o.final_amount),
        status: o.status,
        transfer_note: o.transfer_note,
        created_at: o.created_at,
        user: o.users,
      })),
      latestWeddings: latestWeddings.map((w) => ({
        id: w.id,
        title: w.title,
        bride_name: w.bride_name,
        groom_name: w.groom_name,
        slug: w.slug,
        status: w.status,
        wedding_date: w.wedding_date,
        owner: w.users,
        guestCount: w._count.guests,
        taskCount: w._count.tasks,
      })),
    };
  },

  async listUsers({ search = "", role = "all", status = "all", page = 1, limit = 12 } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
    const where = {};

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { full_name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }
    if (role && role !== "all" && ALLOWED_ROLES.has(role)) {
      where.role = role;
    }
    if (status === "active") where.is_active = true;
    if (status === "locked") where.is_active = false;

    const [total, rows] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          is_active: true,
          created_at: true,
          subscriptions: {
            select: { plan_id: true, status: true, expires_at: true },
          },
          _count: {
            select: { weddings: true, subscription_orders: true },
          },
        },
      }),
    ]);

    return {
      items: rows.map((u) => ({
        id: u.id,
        email: u.email,
        full_name: u.full_name,
        role: u.role,
        is_active: u.is_active,
        created_at: u.created_at,
        plan_id: u.subscriptions?.plan_id || "free",
        plan_name: PLAN_LABELS[u.subscriptions?.plan_id || "free"] || "Cơ Bản",
        weddingCount: u._count.weddings,
        orderCount: u._count.subscription_orders,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  async updateUser(actorId, userId, { role, is_active }) {
    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, full_name: true, role: true, is_active: true },
    });

    if (!existing) {
      throw new AppError("Không tìm thấy tài khoản người dùng.", 404);
    }

    if (actorId === userId) {
      if (is_active === false) {
        throw new AppError("Bạn không thể tự khóa tài khoản Quản trị viên của chính mình.", 400);
      }
      if (role && role !== "admin") {
        throw new AppError("Bạn không thể tự hạ quyền Quản trị viên của chính mình.", 400);
      }
    }

    const updateData = {};
    if (typeof role === "string") {
      if (!ALLOWED_ROLES.has(role)) {
        throw new AppError("Vai trò không hợp lệ (chỉ chấp nhận couple, guest, admin).", 400);
      }
      updateData.role = role;
    }
    if (typeof is_active === "boolean") {
      updateData.is_active = is_active;
    }

    if (Object.keys(updateData).length === 0) {
      throw new AppError("Không có trường dữ liệu nào cần cập nhật.", 400);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: updateData,
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          is_active: true,
          created_at: true,
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_USER",
        entityType: "user",
        entityId: userId,
        oldValue: { role: existing.role, is_active: existing.is_active },
        newValue: { role: user.role, is_active: user.is_active },
      });

      return user;
    });

    return updated;
  },

  async listWeddings({ search = "", status = "all", page = 1, limit = 10 } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
    const where = {};

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { bride_name: { contains: q, mode: "insensitive" } },
        { groom_name: { contains: q, mode: "insensitive" } },
        { slug: { contains: q, mode: "insensitive" } },
      ];
    }
    if (status && status !== "all") {
      where.status = status;
    }

    const [total, rows] = await Promise.all([
      prisma.weddings.count({ where }),
      prisma.weddings.findMany({
        where,
        orderBy: { wedding_date: "desc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        include: {
          users: { select: { id: true, full_name: true, email: true } },
          invitations: { select: { is_published: true } },
          _count: {
            select: {
              guests: true,
              tasks: true,
              expenses: true,
              wedding_members: true,
            },
          },
        },
      }),
    ]);

    return {
      items: rows.map((w) => ({
        id: w.id,
        title: w.title,
        bride_name: w.bride_name,
        groom_name: w.groom_name,
        wedding_date: w.wedding_date,
        venue_name: w.venue_name,
        slug: w.slug,
        status: w.status,
        total_budget: Number(w.total_budget || 0),
        is_published: Boolean(w.invitations?.is_published),
        owner: w.users,
        counts: w._count,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  async listSubscriptionOrders({ search = "", status = "all", page = 1, limit = 12 } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
    const where = {};

    if (status && status !== "all") {
      where.status = status;
    }
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { order_code: { contains: q, mode: "insensitive" } },
        { transfer_note: { contains: q, mode: "insensitive" } },
        { users: { full_name: { contains: q, mode: "insensitive" } } },
        { users: { email: { contains: q, mode: "insensitive" } } },
      ];
    }

    const [total, rows, statusSummary, revenueAgg] = await Promise.all([
      prisma.subscription_orders.count({ where }),
      prisma.subscription_orders.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        include: {
          users: { select: { id: true, full_name: true, email: true } },
          weddings: { select: { id: true, title: true, slug: true } },
        },
      }),
      prisma.subscription_orders.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.subscription_orders.aggregate({
        where: { status: "paid" },
        _sum: { final_amount: true },
      }),
    ]);

    const counts = { all: 0, pending: 0, paid: 0, rejected: 0 };
    for (const s of statusSummary) {
      counts[s.status] = s._count._all;
      counts.all += s._count._all;
    }

    return {
      summary: {
        ...counts,
        totalRevenue: Number(revenueAgg._sum.final_amount || 0),
      },
      items: rows.map((o) => ({
        id: o.id,
        order_code: o.order_code,
        plan_id: o.plan_id,
        plan_name: PLAN_LABELS[o.plan_id] || o.plan_id,
        cycle_id: o.cycle_id,
        cycle_label: BILLING_CYCLES[o.cycle_id]?.label || o.cycle_id,
        promo_code: o.promo_code,
        discount_percent: o.discount_percent,
        original_amount: Number(o.original_amount),
        final_amount: Number(o.final_amount),
        payment_method: o.payment_method,
        transfer_note: o.transfer_note,
        status: o.status,
        paid_at: o.paid_at,
        created_at: o.created_at,
        user: o.users,
        wedding: o.weddings,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  async approveSubscriptionOrder(actorId, orderId) {
    const order = await prisma.subscription_orders.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new AppError("Không tìm thấy đơn hàng cần duyệt.", 404);
    }
    if (order.status === "paid") {
      throw new AppError("Đơn hàng này đã được duyệt trước đó.", 400);
    }

    const cycle = BILLING_CYCLES[order.cycle_id] || BILLING_CYCLES.event;
    const expiresAt = cycle.durationDays
      ? new Date(Date.now() + cycle.durationDays * 24 * 60 * 60 * 1000)
      : null;

    const result = await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.subscription_orders.update({
        where: { id: order.id },
        data: {
          status: "paid",
          paid_at: new Date(),
        },
      });

      const subscription = await tx.subscriptions.upsert({
        where: { user_id: order.user_id },
        create: {
          user_id: order.user_id,
          wedding_id: order.wedding_id || null,
          plan_id: order.plan_id,
          cycle_id: order.cycle_id,
          status: "active",
          started_at: new Date(),
          expires_at: expiresAt,
        },
        update: {
          wedding_id: order.wedding_id || undefined,
          plan_id: order.plan_id,
          cycle_id: order.cycle_id,
          status: "active",
          started_at: new Date(),
          expires_at: expiresAt,
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_APPROVE_ORDER",
        entityType: "subscription_order",
        entityId: order.id,
        oldValue: { status: order.status },
        newValue: {
          status: "paid",
          plan_id: order.plan_id,
          final_amount: Number(order.final_amount),
        },
      });

      return { updatedOrder, subscription };
    });

    return {
      orderId: result.updatedOrder.id,
      status: result.updatedOrder.status,
      paidAt: result.updatedOrder.paid_at,
      planId: result.subscription.plan_id,
    };
  },

  async rejectSubscriptionOrder(actorId, orderId, reason = "") {
    const order = await prisma.subscription_orders.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new AppError("Không tìm thấy đơn hàng.", 404);
    }
    if (order.status !== "pending") {
      throw new AppError("Chỉ có thể từ chối các đơn hàng đang ở trạng thái chờ duyệt.", 400);
    }

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const updated = await tx.subscription_orders.update({
        where: { id: order.id },
        data: { status: "rejected" },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_REJECT_ORDER",
        entityType: "subscription_order",
        entityId: order.id,
        oldValue: { status: order.status },
        newValue: { status: "rejected", reason: String(reason || "").trim() || null },
      });

      return updated;
    });

    return {
      orderId: updatedOrder.id,
      status: updatedOrder.status,
    };
  },

  async getAiOpsOverview() {
    const [
      usageAgg,
      modelGroups,
      recentUsage,
      recentTools,
      toolStatusGroups,
      promptCount,
      sessionCount,
      aiSetting,
      budgetSetting,
    ] = await Promise.all([
      prisma.llm_usage_logs.aggregate({
        _count: { _all: true },
        _sum: { input_tokens: true, output_tokens: true, cost: true },
      }),
      prisma.llm_usage_logs.groupBy({
        by: ["model"],
        _count: { _all: true },
        _sum: { input_tokens: true, output_tokens: true, cost: true },
      }),
      prisma.llm_usage_logs.findMany({
        orderBy: { created_at: "desc" },
        take: 15,
        include: {
          chat_sessions: {
            select: {
              mode: true,
              weddings: { select: { title: true } },
            },
          },
        },
      }),
      prisma.chat_tool_logs.findMany({
        orderBy: { created_at: "desc" },
        take: 20,
        include: {
          chat_sessions: {
            select: {
              mode: true,
              weddings: { select: { title: true } },
            },
          },
        },
      }),
      prisma.chat_tool_logs.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.chatbot_prompts.count(),
      prisma.chat_sessions.count(),
      prisma.system_settings.findUnique({ where: { key: AI_KILL_SWITCH_KEY } }),
      prisma.system_settings.findUnique({ where: { key: AI_BUDGET_KEY } }),
    ]);

    const totalCostUsd = Number(usageAgg._sum.cost || 0);
    const estimatedCostVnd = Math.round(totalCostUsd * 25500);
    const monthlyBudgetVnd = budgetSetting
      ? Number(budgetSetting.value) || DEFAULT_AI_BUDGET_VND
      : DEFAULT_AI_BUDGET_VND;
    const budgetPercent =
      monthlyBudgetVnd > 0
        ? Math.min(100, Math.round((estimatedCostVnd / monthlyBudgetVnd) * 100))
        : 0;

    const toolSummary = { success: 0, error: 0 };
    for (const g of toolStatusGroups) {
      if (g.status === "success") toolSummary.success = g._count._all;
      else toolSummary.error += g._count._all;
    }

    return {
      killSwitch: {
        enabled: aiSetting ? aiSetting.value !== "false" : true,
        updatedAt: aiSetting?.updated_at || null,
      },
      budget: {
        monthlyBudgetVnd,
        estimatedCostVnd,
        totalCostUsd,
        budgetPercent,
      },
      totals: {
        sessions: sessionCount,
        prompts: promptCount,
        calls: usageAgg._count._all || 0,
        inputTokens: usageAgg._sum.input_tokens || 0,
        outputTokens: usageAgg._sum.output_tokens || 0,
        totalTokens:
          (usageAgg._sum.input_tokens || 0) +
          (usageAgg._sum.output_tokens || 0),
        toolSuccess: toolSummary.success,
        toolErrors: toolSummary.error,
      },
      byModel: modelGroups.map((m) => ({
        model: m.model,
        calls: m._count._all,
        inputTokens: m._sum.input_tokens || 0,
        outputTokens: m._sum.output_tokens || 0,
        costUsd: Number(m._sum.cost || 0),
      })),
      recentUsage: recentUsage.map((u) => ({
        id: u.id,
        model: u.model,
        input_tokens: u.input_tokens,
        output_tokens: u.output_tokens,
        cost: Number(u.cost || 0),
        created_at: u.created_at,
        mode: u.chat_sessions?.mode || "owner",
        weddingTitle: u.chat_sessions?.weddings?.title || "—",
      })),
      recentTools: recentTools.map((t) => ({
        id: t.id,
        tool_name: t.tool_name,
        status: t.status,
        confirmed_by_user: t.confirmed_by_user,
        input: t.input,
        created_at: t.created_at,
        mode: t.chat_sessions?.mode || "owner",
        weddingTitle: t.chat_sessions?.weddings?.title || "—",
      })),
    };
  },

  async updateAiSettings(actorId, { enabled, monthlyBudgetVnd }) {
    const result = await prisma.$transaction(async (tx) => {
      if (typeof enabled === "boolean") {
        await tx.system_settings.upsert({
          where: { key: AI_KILL_SWITCH_KEY },
          create: {
            key: AI_KILL_SWITCH_KEY,
            value: enabled ? "true" : "false",
            updated_by: actorId,
          },
          update: {
            value: enabled ? "true" : "false",
            updated_by: actorId,
            updated_at: new Date(),
          },
        });
      }

      if (monthlyBudgetVnd !== undefined) {
        const parsed = Number(monthlyBudgetVnd);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new AppError("Ngân sách AI hàng tháng không hợp lệ.", 400);
        }
        await tx.system_settings.upsert({
          where: { key: AI_BUDGET_KEY },
          create: {
            key: AI_BUDGET_KEY,
            value: String(Math.round(parsed)),
            updated_by: actorId,
          },
          update: {
            value: String(Math.round(parsed)),
            updated_by: actorId,
            updated_at: new Date(),
          },
        });
      }

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_AI_SETTINGS",
        entityType: "system_settings",
        entityId: null,
        newValue: { enabled, monthlyBudgetVnd },
      });

      const [aiSetting, budgetSetting] = await Promise.all([
        tx.system_settings.findUnique({ where: { key: AI_KILL_SWITCH_KEY } }),
        tx.system_settings.findUnique({ where: { key: AI_BUDGET_KEY } }),
      ]);

      return {
        enabled: aiSetting ? aiSetting.value !== "false" : true,
        monthlyBudgetVnd: budgetSetting
          ? Number(budgetSetting.value) || DEFAULT_AI_BUDGET_VND
          : DEFAULT_AI_BUDGET_VND,
        updatedAt: aiSetting?.updated_at || new Date(),
      };
    });

    return result;
  },

  // --- NHÓM 2: KIỂM DUYỆT ẢNH BÁO CÁO ---
  async listPhotoReports({ status = "all", search = "", page = 1, limit = 12 } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
    const where = {};

    if (status && ["open", "resolved", "dismissed"].includes(status)) {
      where.status = status;
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { reason: { contains: q, mode: "insensitive" } },
        { reporter_name: { contains: q, mode: "insensitive" } },
        { photos: { caption: { contains: q, mode: "insensitive" } } },
        { photos: { albums: { weddings: { title: { contains: q, mode: "insensitive" } } } } },
      ];
    }

    const [total, rows, statusSummary] = await Promise.all([
      prisma.photo_reports.count({ where }),
      prisma.photo_reports.findMany({
        where,
        orderBy: [{ status: "asc" }, { created_at: "desc" }],
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        include: {
          photos: {
            include: {
              guests: { select: { id: true, full_name: true } },
              albums: {
                select: {
                  id: true,
                  title: true,
                  weddings: { select: { id: true, title: true, slug: true } },
                },
              },
            },
          },
        },
      }),
      prisma.photo_reports.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
    ]);

    const summary = { all: 0, open: 0, resolved: 0, dismissed: 0 };
    for (const s of statusSummary) {
      summary[s.status] = s._count._all;
      summary.all += s._count._all;
    }

    return {
      summary,
      items: rows.map((r) => ({
        id: r.id,
        photo_id: r.photo_id,
        reporter_name: r.reporter_name || "Khách ẩn danh",
        reason: r.reason,
        status: r.status,
        created_at: r.created_at,
        photo: r.photos
          ? {
              id: r.photos.id,
              url: r.photos.url,
              caption: r.photos.caption,
              is_approved: r.photos.is_approved,
              created_at: r.photos.created_at,
              uploaderName: r.photos.guests?.full_name || "Cặp đôi / Khách mời",
              albumTitle: r.photos.albums?.title || "Album ảnh",
              wedding: r.photos.albums?.weddings || null,
            }
          : null,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  async resolvePhotoReport(actorId, reportId, { action }) {
    const allowed = new Set(["hide_photo", "delete_photo", "dismiss"]);
    if (!allowed.has(action)) {
      throw new AppError(
        "Hành động kiểm duyệt không hợp lệ (chỉ hỗ trợ hide_photo, delete_photo, dismiss).",
        400
      );
    }

    const report = await prisma.photo_reports.findUnique({
      where: { id: reportId },
      include: {
        photos: {
          select: { id: true, url: true, caption: true, is_approved: true },
        },
      },
    });

    if (!report) {
      throw new AppError("Không tìm thấy báo cáo ảnh cần xử lý.", 404);
    }

    if (action === "delete_photo") {
      await prisma.$transaction(async (tx) => {
        if (report.photos) {
          await tx.photos.delete({ where: { id: report.photo_id } });
        } else {
          await tx.photo_reports.delete({ where: { id: report.id } });
        }

        await writeAuditLog(tx, {
          actorId,
          action: "ADMIN_DELETE_PHOTO",
          entityType: "photo",
          entityId: report.photo_id,
          oldValue: {
            url: report.photos?.url || null,
            caption: report.photos?.caption || null,
            report_reason: report.reason,
          },
          newValue: { deleted: true },
        });
      });

      return {
        reportId: report.id,
        action,
        message: "Đã xóa vĩnh viễn ảnh vi phạm khỏi hệ thống.",
      };
    }

    if (action === "hide_photo") {
      await prisma.$transaction(async (tx) => {
        await tx.photos.update({
          where: { id: report.photo_id },
          data: { is_approved: false },
        });

        await tx.photo_reports.updateMany({
          where: { photo_id: report.photo_id, status: "open" },
          data: { status: "resolved" },
        });

        await tx.photo_reports.update({
          where: { id: report.id },
          data: { status: "resolved" },
        });

        await writeAuditLog(tx, {
          actorId,
          action: "ADMIN_HIDE_PHOTO",
          entityType: "photo",
          entityId: report.photo_id,
          oldValue: { is_approved: report.photos?.is_approved ?? true, status: report.status },
          newValue: { is_approved: false, status: "resolved", report_reason: report.reason },
        });
      });

      return {
        reportId: report.id,
        action,
        message: "Đã ẩn ảnh khỏi album công khai và đánh dấu báo cáo đã xử lý.",
      };
    }

    // dismiss
    await prisma.$transaction(async (tx) => {
      await tx.photo_reports.update({
        where: { id: report.id },
        data: { status: "dismissed" },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DISMISS_REPORT",
        entityType: "photo_report",
        entityId: report.id,
        oldValue: { status: report.status },
        newValue: { status: "dismissed", photo_id: report.photo_id },
      });
    });

    return {
      reportId: report.id,
      action,
      message: "Đã bỏ qua báo cáo và giữ nguyên ảnh.",
    };
  },

  // --- NHÓM 2: NHẬT KÝ HỆ THỐNG (AUDIT LOGS) ---
  async listAuditLogs({
    search = "",
    action = "all",
    entityType = "all",
    range = "all",
    page = 1,
    limit = 15,
  } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 15));
    const where = {};

    if (action && action !== "all") {
      where.action = action;
    }
    if (entityType && entityType !== "all") {
      where.entity_type = entityType;
    }
    if (range === "7d" || range === "30d") {
      const days = range === "7d" ? 7 : 30;
      const since = new Date();
      since.setDate(since.getDate() - days);
      where.created_at = { gte: since };
    }
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { action: { contains: q, mode: "insensitive" } },
        { entity_type: { contains: q, mode: "insensitive" } },
        { users: { full_name: { contains: q, mode: "insensitive" } } },
        { users: { email: { contains: q, mode: "insensitive" } } },
      ];
    }

    const [total, rows, actionGroups, entityGroups] = await Promise.all([
      prisma.audit_logs.count({ where }),
      prisma.audit_logs.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
        include: {
          users: { select: { id: true, full_name: true, email: true, role: true } },
        },
      }),
      prisma.audit_logs.groupBy({
        by: ["action"],
        _count: { _all: true },
        orderBy: { action: "asc" },
      }),
      prisma.audit_logs.groupBy({
        by: ["entity_type"],
        _count: { _all: true },
        orderBy: { entity_type: "asc" },
      }),
    ]);

    return {
      filters: {
        actions: actionGroups.map((a) => ({ value: a.action, count: a._count._all })),
        entityTypes: entityGroups.map((e) => ({
          value: e.entity_type,
          count: e._count._all,
        })),
      },
      items: rows.map((log) => ({
        id: log.id,
        action: log.action,
        entity_type: log.entity_type,
        entity_id: log.entity_id,
        old_value: log.old_value,
        new_value: log.new_value,
        created_at: log.created_at,
        actor: log.users || null,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  // --- NHÓM 2: HỘP THƯ PHẢN HỒI (FEEDBACK INBOX) ---
  async listFeedbacks({ status = "all", category = "all", search = "", page = 1, limit = 12 } = {}) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));

    const allRows = await prisma.audit_logs.findMany({
      where: { action: "USER_FEEDBACK" },
      orderBy: { created_at: "desc" },
      include: {
        users: { select: { id: true, full_name: true, email: true, role: true } },
      },
    });

    const normalized = allRows.map((row) => {
      const val = row.new_value && typeof row.new_value === "object" ? row.new_value : {};
      return {
        id: row.id,
        category: String(val.category || "Khác"),
        message: String(val.message || ""),
        status: val.status === "resolved" ? "resolved" : "open",
        admin_note: String(val.admin_note || ""),
        resolved_at: val.resolved_at || null,
        created_at: row.created_at,
        user: row.users || null,
      };
    });

    const summary = {
      all: normalized.length,
      open: normalized.filter((f) => f.status === "open").length,
      resolved: normalized.filter((f) => f.status === "resolved").length,
    };

    const categories = Array.from(new Set(normalized.map((f) => f.category))).sort();

    let filtered = normalized;
    if (status === "open" || status === "resolved") {
      filtered = filtered.filter((f) => f.status === status);
    }
    if (category && category !== "all") {
      filtered = filtered.filter((f) => f.category === category);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (f) =>
          f.message.toLowerCase().includes(q) ||
          f.category.toLowerCase().includes(q) ||
          (f.user?.full_name || "").toLowerCase().includes(q) ||
          (f.user?.email || "").toLowerCase().includes(q)
      );
    }

    const total = filtered.length;
    const start = (safePage - 1) * safeLimit;
    const items = filtered.slice(start, start + safeLimit);

    return {
      summary,
      categories,
      items,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  },

  async updateFeedback(actorId, feedbackId, { status, admin_note }) {
    const existing = await prisma.audit_logs.findUnique({
      where: { id: feedbackId },
    });

    if (!existing || existing.action !== "USER_FEEDBACK") {
      throw new AppError("Không tìm thấy phản hồi cần cập nhật.", 404);
    }

    const prevVal =
      existing.new_value && typeof existing.new_value === "object"
        ? existing.new_value
        : {};

    const nextStatus = status === "resolved" ? "resolved" : "open";
    const nextNote =
      admin_note !== undefined ? String(admin_note).trim() : String(prevVal.admin_note || "");

    const updatedVal = {
      ...prevVal,
      status: nextStatus,
      admin_note: nextNote,
      resolved_by: nextStatus === "resolved" ? actorId : null,
      resolved_at: nextStatus === "resolved" ? new Date().toISOString() : null,
    };

    await prisma.$transaction(async (tx) => {
      await tx.audit_logs.update({
        where: { id: feedbackId },
        data: { new_value: updatedVal },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_FEEDBACK",
        entityType: "feedback",
        entityId: feedbackId,
        oldValue: { status: prevVal.status || "open" },
        newValue: { status: nextStatus, admin_note: nextNote || null },
      });
    });

    return {
      id: feedbackId,
      status: nextStatus,
      admin_note: nextNote,
      resolved_at: updatedVal.resolved_at,
    };
  },

  // --- NHÓM 3: KHO MẪU THIỆP CƯỚI (INVITATION TEMPLATES) ---
  async listInvitationTemplates() {
    const rows = await prisma.invitation_templates.findMany({
      orderBy: [{ is_active: "desc" }, { name: "asc" }],
      include: {
        _count: { select: { invitations: true } },
      },
    });

    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      preview_url: t.preview_url || "",
      layout_config:
        t.layout_config && typeof t.layout_config === "object"
          ? t.layout_config
          : {},
      is_active: t.is_active,
      usageCount: t._count.invitations,
    }));
  },

  async createInvitationTemplate(actorId, payload = {}) {
    const name = String(payload.name || "").trim();
    if (!name) {
      throw new AppError("Vui lòng nhập tên mẫu thiệp cưới.", 400);
    }

    const previewUrl = String(payload.preview_url || "").trim() || null;
    const isActive = payload.is_active !== false;
    const layoutConfig =
      payload.layout_config && typeof payload.layout_config === "object"
        ? payload.layout_config
        : {
            theme: String(payload.theme || "modern").trim(),
            font: String(payload.font || "Cormorant Garamond").trim(),
            primaryColor: String(payload.primaryColor || "#9F584A").trim(),
            tier: String(payload.tier || "free").trim(),
          };

    const created = await prisma.$transaction(async (tx) => {
      const tpl = await tx.invitation_templates.create({
        data: {
          name,
          preview_url: previewUrl,
          layout_config: layoutConfig,
          is_active: isActive,
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_CREATE_TEMPLATE",
        entityType: "invitation_template",
        entityId: tpl.id,
        newValue: { name: tpl.name, is_active: tpl.is_active, layout_config: layoutConfig },
      });

      return tpl;
    });

    return {
      ...created,
      preview_url: created.preview_url || "",
      usageCount: 0,
    };
  },

  async updateInvitationTemplate(actorId, templateId, payload = {}) {
    const existing = await prisma.invitation_templates.findUnique({
      where: { id: templateId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy mẫu thiệp cưới.", 404);
    }

    const updateData = {};
    if (payload.name !== undefined) {
      const trimmed = String(payload.name).trim();
      if (!trimmed) throw new AppError("Tên mẫu thiệp không được để trống.", 400);
      updateData.name = trimmed;
    }
    if (payload.preview_url !== undefined) {
      updateData.preview_url = String(payload.preview_url || "").trim() || null;
    }
    if (typeof payload.is_active === "boolean") {
      updateData.is_active = payload.is_active;
    }
    if (payload.layout_config && typeof payload.layout_config === "object") {
      updateData.layout_config = {
        ...(existing.layout_config && typeof existing.layout_config === "object"
          ? existing.layout_config
          : {}),
        ...payload.layout_config,
      };
    }

    const updated = await prisma.$transaction(async (tx) => {
      const tpl = await tx.invitation_templates.update({
        where: { id: templateId },
        data: updateData,
        include: { _count: { select: { invitations: true } } },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_TEMPLATE",
        entityType: "invitation_template",
        entityId: templateId,
        oldValue: {
          name: existing.name,
          is_active: existing.is_active,
          layout_config: existing.layout_config,
        },
        newValue: {
          name: tpl.name,
          is_active: tpl.is_active,
          layout_config: tpl.layout_config,
        },
      });

      return tpl;
    });

    return {
      id: updated.id,
      name: updated.name,
      preview_url: updated.preview_url || "",
      layout_config: updated.layout_config,
      is_active: updated.is_active,
      usageCount: updated._count.invitations,
    };
  },

  async deleteInvitationTemplate(actorId, templateId) {
    const existing = await prisma.invitation_templates.findUnique({
      where: { id: templateId },
      include: { _count: { select: { invitations: true } } },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy mẫu thiệp cưới.", 404);
    }
    if (existing._count.invitations > 0) {
      throw new AppError(
        `Không thể xóa vì đang có ${existing._count.invitations} thiệp cưới sử dụng mẫu này. Hãy tắt trạng thái hiển thị thay vì xóa.`,
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.invitation_templates.delete({ where: { id: templateId } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DELETE_TEMPLATE",
        entityType: "invitation_template",
        entityId: templateId,
        oldValue: { name: existing.name },
        newValue: { deleted: true },
      });
    });

    return { id: templateId };
  },

  // --- NHÓM 3: BỘ MẪU NGÂN SÁCH (BUDGET CATEGORY TEMPLATES) ---
  async listBudgetTemplates() {
    const rows = await prisma.budget_category_templates.findMany({
      orderBy: [{ suggested_percent: "desc" }, { name: "asc" }],
    });

    const items = rows.map((r) => ({
      id: r.id,
      name: r.name,
      suggested_percent: Number(r.suggested_percent),
    }));

    const totalPercent = Number(
      items.reduce((acc, item) => acc + item.suggested_percent, 0).toFixed(2)
    );

    return { items, totalPercent };
  },

  async createBudgetTemplate(actorId, { name, suggested_percent }) {
    const cleanName = String(name || "").trim();
    const pct = Number(suggested_percent);
    if (!cleanName) {
      throw new AppError("Vui lòng nhập tên hạng mục ngân sách.", 400);
    }
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new AppError("Tỉ lệ đề xuất phải nằm trong khoảng 0% đến 100%.", 400);
    }

    const dup = await prisma.budget_category_templates.findUnique({
      where: { name: cleanName },
    });
    if (dup) {
      throw new AppError(`Hạng mục "${cleanName}" đã tồn tại.`, 400);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.budget_category_templates.create({
        data: { name: cleanName, suggested_percent: pct },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_CREATE_BUDGET_TPL",
        entityType: "budget_category_template",
        entityId: row.id,
        newValue: { name: cleanName, suggested_percent: pct },
      });

      return row;
    });

    return {
      id: created.id,
      name: created.name,
      suggested_percent: Number(created.suggested_percent),
    };
  },

  async updateBudgetTemplate(actorId, id, { name, suggested_percent }) {
    const existing = await prisma.budget_category_templates.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy hạng mục ngân sách mẫu.", 404);
    }

    const updateData = {};
    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (!cleanName) throw new AppError("Tên hạng mục không được để trống.", 400);
      updateData.name = cleanName;
    }
    if (suggested_percent !== undefined) {
      const pct = Number(suggested_percent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        throw new AppError("Tỉ lệ đề xuất phải từ 0% đến 100%.", 400);
      }
      updateData.suggested_percent = pct;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.budget_category_templates.update({
        where: { id },
        data: updateData,
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_BUDGET_TPL",
        entityType: "budget_category_template",
        entityId: id,
        oldValue: {
          name: existing.name,
          suggested_percent: Number(existing.suggested_percent),
        },
        newValue: {
          name: row.name,
          suggested_percent: Number(row.suggested_percent),
        },
      });

      return row;
    });

    return {
      id: updated.id,
      name: updated.name,
      suggested_percent: Number(updated.suggested_percent),
    };
  },

  async deleteBudgetTemplate(actorId, id) {
    const existing = await prisma.budget_category_templates.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy hạng mục ngân sách mẫu.", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.budget_category_templates.delete({ where: { id } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DELETE_BUDGET_TPL",
        entityType: "budget_category_template",
        entityId: id,
        oldValue: {
          name: existing.name,
          suggested_percent: Number(existing.suggested_percent),
        },
        newValue: { deleted: true },
      });
    });

    return { id };
  },

  // --- NHÓM 3: BỘ MẪU CHECKLIST CÔNG VIỆC (TASK TEMPLATES) ---
  async listTaskTemplates() {
    const milestoneOrder = { "12m": 1, "6m": 2, "3m": 3, "1m": 4, "1w": 5 };
    const rows = await prisma.task_templates.findMany({
      include: {
        task_template_items: {
          orderBy: [{ offset_days: "desc" }, { title: "asc" }],
        },
      },
    });

    return rows
      .sort(
        (a, b) =>
          (milestoneOrder[a.milestone] || 99) - (milestoneOrder[b.milestone] || 99) ||
          a.name.localeCompare(b.name)
      )
      .map((t) => ({
        id: t.id,
        name: t.name,
        milestone: t.milestone,
        items: t.task_template_items,
      }));
  },

  async createTaskTemplate(actorId, { name, milestone }) {
    const allowedMilestones = new Set(["12m", "6m", "3m", "1m", "1w"]);
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new AppError("Vui lòng nhập tên bộ mẫu công việc.", 400);
    }
    if (!allowedMilestones.has(milestone)) {
      throw new AppError(
        "Mốc thời gian không hợp lệ (chỉ chấp nhận 12m, 6m, 3m, 1m, 1w).",
        400
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const tpl = await tx.task_templates.create({
        data: { name: cleanName, milestone },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_CREATE_TASK_TPL",
        entityType: "task_template",
        entityId: tpl.id,
        newValue: { name: cleanName, milestone },
      });

      return tpl;
    });

    return { ...created, items: [] };
  },

  async deleteTaskTemplate(actorId, templateId) {
    const existing = await prisma.task_templates.findUnique({
      where: { id: templateId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy bộ mẫu checklist.", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.task_templates.delete({ where: { id: templateId } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DELETE_TASK_TPL",
        entityType: "task_template",
        entityId: templateId,
        oldValue: { name: existing.name, milestone: existing.milestone },
        newValue: { deleted: true },
      });
    });

    return { id: templateId };
  },

  async addTaskTemplateItem(actorId, templateId, { title, offset_days, category }) {
    const tpl = await prisma.task_templates.findUnique({
      where: { id: templateId },
    });
    if (!tpl) {
      throw new AppError("Không tìm thấy bộ mẫu checklist.", 404);
    }

    const cleanTitle = String(title || "").trim();
    const parsedOffset = Number(offset_days);
    if (!cleanTitle) {
      throw new AppError("Vui lòng nhập tên đầu việc mẫu.", 400);
    }
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      throw new AppError("Số ngày trước lễ cưới phải là số nguyên >= 0.", 400);
    }

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.task_template_items.create({
        data: {
          template_id: templateId,
          title: cleanTitle,
          offset_days: parsedOffset,
          category: String(category || "").trim() || null,
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_ADD_TASK_TPL_ITEM",
        entityType: "task_template_item",
        entityId: created.id,
        newValue: {
          template_id: templateId,
          title: cleanTitle,
          offset_days: parsedOffset,
        },
      });

      return created;
    });

    return item;
  },

  async deleteTaskTemplateItem(actorId, itemId) {
    const existing = await prisma.task_template_items.findUnique({
      where: { id: itemId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy đầu việc mẫu.", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.task_template_items.delete({ where: { id: itemId } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DEL_TASK_TPL_ITEM",
        entityType: "task_template_item",
        entityId: itemId,
        oldValue: { title: existing.title, offset_days: existing.offset_days },
        newValue: { deleted: true },
      });
    });

    return { id: itemId };
  },

  // --- NHÓM 3: DANH MỤC DỊCH VỤ (SERVICE CATEGORIES) ---
  async listServiceCategories() {
    const rows = await prisma.service_categories.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { vendors: true } } },
    });

    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      icon: c.icon || "",
      vendorCount: c._count.vendors,
    }));
  },

  async createServiceCategory(actorId, { name, icon }) {
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new AppError("Vui lòng nhập tên danh mục dịch vụ.", 400);
    }

    const dup = await prisma.service_categories.findUnique({
      where: { name: cleanName },
    });
    if (dup) {
      throw new AppError(`Danh mục "${cleanName}" đã tồn tại.`, 400);
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.service_categories.create({
        data: {
          name: cleanName,
          icon: String(icon || "").trim() || null,
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_CREATE_SERVICE_CAT",
        entityType: "service_category",
        entityId: row.id,
        newValue: { name: row.name, icon: row.icon },
      });

      return row;
    });

    return {
      id: created.id,
      name: created.name,
      icon: created.icon || "",
      vendorCount: 0,
    };
  },

  async updateServiceCategory(actorId, id, { name, icon }) {
    const existing = await prisma.service_categories.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy danh mục dịch vụ.", 404);
    }

    const updateData = {};
    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (!cleanName) throw new AppError("Tên danh mục không được để trống.", 400);
      updateData.name = cleanName;
    }
    if (icon !== undefined) {
      updateData.icon = String(icon || "").trim() || null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.service_categories.update({
        where: { id },
        data: updateData,
        include: { _count: { select: { vendors: true } } },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPDATE_SERVICE_CAT",
        entityType: "service_category",
        entityId: id,
        oldValue: { name: existing.name, icon: existing.icon },
        newValue: { name: row.name, icon: row.icon },
      });

      return row;
    });

    return {
      id: updated.id,
      name: updated.name,
      icon: updated.icon || "",
      vendorCount: updated._count.vendors,
    };
  },

  async deleteServiceCategory(actorId, id) {
    const existing = await prisma.service_categories.findUnique({
      where: { id },
      include: { _count: { select: { vendors: true } } },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy danh mục dịch vụ.", 404);
    }
    if (existing._count.vendors > 0) {
      throw new AppError(
        `Không thể xóa vì đang có ${existing._count.vendors} nhà cung cấp thuộc danh mục này.`,
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.service_categories.delete({ where: { id } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DELETE_SERVICE_CAT",
        entityType: "service_category",
        entityId: id,
        oldValue: { name: existing.name },
        newValue: { deleted: true },
      });
    });

    return { id };
  },

  // --- NHÓM 3: CẤU HÌNH HỆ THỐNG (SYSTEM SETTINGS) ---
  async listSystemSettings() {
    const rows = await prisma.system_settings.findMany({
      orderBy: { key: "asc" },
      include: {
        users: { select: { id: true, full_name: true, email: true } },
      },
    });

    return rows.map((s) => ({
      key: s.key,
      value: s.value,
      updated_at: s.updated_at,
      updatedBy: s.users || null,
    }));
  },

  async upsertSystemSetting(actorId, rawKey, rawValue) {
    const key = String(rawKey || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, "_");
    const value = String(rawValue ?? "").trim();

    if (!key) {
      throw new AppError("Khóa cấu hình (key) không hợp lệ.", 400);
    }
    if (value.length > 255) {
      throw new AppError("Giá trị cấu hình không được vượt quá 255 ký tự.", 400);
    }

    const existing = await prisma.system_settings.findUnique({
      where: { key },
    });

    const saved = await prisma.$transaction(async (tx) => {
      const row = await tx.system_settings.upsert({
        where: { key },
        create: {
          key,
          value,
          updated_by: actorId,
        },
        update: {
          value,
          updated_by: actorId,
          updated_at: new Date(),
        },
        include: {
          users: { select: { id: true, full_name: true, email: true } },
        },
      });

      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_UPSERT_SETTING",
        entityType: "system_settings",
        entityId: null,
        oldValue: existing ? { key, value: existing.value } : null,
        newValue: { key, value },
      });

      return row;
    });

    return {
      key: saved.key,
      value: saved.value,
      updated_at: saved.updated_at,
      updatedBy: saved.users || null,
    };
  },

  async deleteSystemSetting(actorId, rawKey) {
    const key = String(rawKey || "").trim();
    const protectedKeys = new Set([
      "maintenance_mode",
      "ai_chatbot_enabled",
      "ai_monthly_budget_vnd",
    ]);
    if (protectedKeys.has(key)) {
      throw new AppError(
        `Không thể xóa khóa hệ thống cốt lõi "${key}". Bạn chỉ có thể thay đổi giá trị.`,
        400
      );
    }

    const existing = await prisma.system_settings.findUnique({
      where: { key },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy khóa cấu hình.", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.system_settings.delete({ where: { key } });
      await writeAuditLog(tx, {
        actorId,
        action: "ADMIN_DELETE_SETTING",
        entityType: "system_settings",
        entityId: null,
        oldValue: { key, value: existing.value },
        newValue: { deleted: true },
      });
    });

    return { key };
  },
};

export default adminService;

