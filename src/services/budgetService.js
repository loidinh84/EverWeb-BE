import prisma from "../config/db.js";
import weddingRepository from "../repositories/weddingRepository.js";
import AppError from "../utils/AppError.js";

const DEFAULT_VN_CATEGORIES = [
  { name: "Tiệc nhà hàng & Đồ uống", percent: 48 },
  { name: "Sính lễ, Mâm quả & Gia tiên", percent: 12 },
  { name: "Trang phục & Makeup", percent: 12 },
  { name: "Chụp ảnh & Quay phim", percent: 10 },
  { name: "Nhẫn cưới & Trang sức", percent: 8 },
  { name: "Chi phí ngoài & Dự phòng", percent: 10 },
];

async function assertWeddingAccess(weddingId, user) {
  const wedding = await weddingRepository.findById(weddingId);
  if (!wedding) {
    throw new AppError("Không tìm thấy hồ sơ đám cưới", 404);
  }
  if (user?.role === "admin" || wedding.owner_id === user?.id) {
    return wedding;
  }
  const member = await prisma.wedding_members.findUnique({
    where: {
      wedding_id_user_id: {
        wedding_id: weddingId,
        user_id: user?.id,
      },
    },
  });
  if (!member) {
    throw new AppError("Bạn không có quyền truy cập hồ sơ đám cưới này", 403);
  }
  return wedding;
}

function toNum(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function computeWarningLevel(actual, limit) {
  if (!limit || limit <= 0) {
    return actual > 0 ? "warning" : "safe";
  }
  const pct = (actual / limit) * 100;
  if (pct > 100) return "exceeded";
  if (pct >= 85) return "warning";
  return "safe";
}

function normalizeStatus(status, actual, paid) {
  if (status && ["unpaid", "partial", "paid"].includes(status)) {
    return status;
  }
  if (actual > 0 && paid >= actual) return "paid";
  if (paid > 0 && paid < actual) return "partial";
  return "unpaid";
}

const budgetService = {
  async getOverview(weddingId, user) {
    const wedding = await assertWeddingAccess(weddingId, user);

    const [categories, giftsAgg] = await Promise.all([
      prisma.budget_categories.findMany({
        where: { wedding_id: weddingId },
        include: {
          expenses: {
            orderBy: [{ due_date: "asc" }, { title: "asc" }],
          },
        },
        orderBy: { name: "asc" },
      }),
      prisma.gifts.aggregate({
        where: { wedding_id: weddingId },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const totalBudget = toNum(wedding.total_budget);
    let totalPlanned = 0;
    let totalEstimated = 0;
    let totalActual = 0;
    let totalPaid = 0;

    const mappedCategories = categories.map((cat) => {
      const planned = toNum(cat.planned_amount);
      totalPlanned += planned;

      let catEstimated = 0;
      let catActual = 0;
      let catPaid = 0;

      const mappedExpenses = (cat.expenses || []).map((exp) => {
        const estimated = toNum(exp.estimated_amount);
        const actual = toNum(exp.actual_amount);
        const paid = toNum(exp.paid_amount);
        catEstimated += estimated;
        catActual += actual;
        catPaid += paid;
        return {
          id: exp.id,
          category_id: exp.category_id,
          title: exp.title,
          estimated_amount: estimated,
          actual_amount: actual,
          paid_amount: paid,
          due_date: exp.due_date ? exp.due_date.toISOString().slice(0, 10) : "",
          payment_status: exp.payment_status || "unpaid",
          note: exp.note || "",
        };
      });

      totalEstimated += catEstimated;
      totalActual += catActual;
      totalPaid += catPaid;

      const usagePercent =
        planned > 0 ? Math.round((catActual / planned) * 1000) / 10 : catActual > 0 ? 100 : 0;

      return {
        id: cat.id,
        name: cat.name,
        planned_amount: planned,
        estimated_amount: catEstimated,
        actual_amount: catActual,
        paid_amount: catPaid,
        remaining_amount: planned - catActual,
        usage_percent: usagePercent,
        warning_level: computeWarningLevel(catActual, planned),
        expenses: mappedExpenses,
      };
    });

    const overallLimit = totalBudget > 0 ? totalBudget : totalPlanned;
    const overallUsagePercent =
      overallLimit > 0
        ? Math.round((totalActual / overallLimit) * 1000) / 10
        : totalActual > 0
        ? 100
        : 0;

    const totalGiftsReceived = toNum(giftsAgg?._sum?.amount);

    return {
      weddingId: wedding.id,
      total_budget: totalBudget,
      summary: {
        total_budget: totalBudget,
        total_planned: totalPlanned,
        total_estimated: totalEstimated,
        total_actual: totalActual,
        total_paid: totalPaid,
        total_unpaid: Math.max(0, totalActual - totalPaid),
        remaining_budget: overallLimit - totalActual,
        usage_percent: overallUsagePercent,
        warning_level: computeWarningLevel(totalActual, overallLimit),
        total_gifts_received: totalGiftsReceived,
        gifts_count: giftsAgg?._count?.id || 0,
        warning_categories_count: mappedCategories.filter(
          (c) => c.warning_level === "warning"
        ).length,
        exceeded_categories_count: mappedCategories.filter(
          (c) => c.warning_level === "exceeded"
        ).length,
      },
      categories: mappedCategories,
    };
  },

  async updateTotalBudget(weddingId, totalBudget, user) {
    await assertWeddingAccess(weddingId, user);
    const amount = toNum(totalBudget);
    await prisma.weddings.update({
      where: { id: weddingId },
      data: { total_budget: amount },
    });
    return this.getOverview(weddingId, user);
  },

  async seedDefaultCategories(weddingId, totalBudgetInput, user) {
    const wedding = await assertWeddingAccess(weddingId, user);
    let baseBudget = toNum(totalBudgetInput) || toNum(wedding.total_budget);
    if (baseBudget <= 0) {
      baseBudget = 250000000; // Default 250M VND
      await prisma.weddings.update({
        where: { id: weddingId },
        data: { total_budget: baseBudget },
      });
    } else if (toNum(totalBudgetInput) > 0) {
      await prisma.weddings.update({
        where: { id: weddingId },
        data: { total_budget: baseBudget },
      });
    }

    for (const item of DEFAULT_VN_CATEGORIES) {
      const planned = Math.round((baseBudget * item.percent) / 100);
      await prisma.budget_categories.upsert({
        where: {
          wedding_id_name: {
            wedding_id: weddingId,
            name: item.name,
          },
        },
        update: {},
        create: {
          wedding_id: weddingId,
          name: item.name,
          planned_amount: planned,
        },
      });
    }

    return this.getOverview(weddingId, user);
  },

  async createCategory(weddingId, { name, planned_amount }, user) {
    await assertWeddingAccess(weddingId, user);
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      throw new AppError("Vui lòng nhập tên mục chi tiêu", 400);
    }

    const existing = await prisma.budget_categories.findUnique({
      where: { wedding_id_name: { wedding_id: weddingId, name: cleanName } },
    });
    if (existing) {
      throw new AppError("Mục chi tiêu này đã tồn tại", 409);
    }

    await prisma.budget_categories.create({
      data: {
        wedding_id: weddingId,
        name: cleanName,
        planned_amount: toNum(planned_amount),
      },
    });
    return this.getOverview(weddingId, user);
  },

  async updateCategory(weddingId, categoryId, { name, planned_amount }, user) {
    await assertWeddingAccess(weddingId, user);
    const cat = await prisma.budget_categories.findFirst({
      where: { id: categoryId, wedding_id: weddingId },
    });
    if (!cat) {
      throw new AppError("Không tìm thấy mục chi tiêu", 404);
    }

    const data = {};
    if (name !== undefined && String(name).trim()) {
      data.name = String(name).trim();
    }
    if (planned_amount !== undefined) {
      data.planned_amount = toNum(planned_amount);
    }

    await prisma.budget_categories.update({
      where: { id: categoryId },
      data,
    });
    return this.getOverview(weddingId, user);
  },

  async deleteCategory(weddingId, categoryId, user) {
    await assertWeddingAccess(weddingId, user);
    const cat = await prisma.budget_categories.findFirst({
      where: { id: categoryId, wedding_id: weddingId },
    });
    if (!cat) {
      throw new AppError("Không tìm thấy mục chi tiêu", 404);
    }

    await prisma.expenses.deleteMany({
      where: { category_id: categoryId, wedding_id: weddingId },
    });
    await prisma.budget_categories.delete({
      where: { id: categoryId },
    });
    return this.getOverview(weddingId, user);
  },

  async createExpense(weddingId, payload = {}, user) {
    await assertWeddingAccess(weddingId, user);
    const title = String(payload.title || "").trim();
    const categoryId = payload.category_id;
    if (!title) {
      throw new AppError("Vui lòng nhập tên khoản chi tiêu", 400);
    }
    if (!categoryId) {
      throw new AppError("Vui lòng chọn mục chi tiêu", 400);
    }

    const cat = await prisma.budget_categories.findFirst({
      where: { id: categoryId, wedding_id: weddingId },
    });
    if (!cat) {
      throw new AppError("Mục chi tiêu không hợp lệ", 404);
    }

    const actual = toNum(payload.actual_amount);
    const estimated =
      payload.estimated_amount !== undefined && payload.estimated_amount !== ""
        ? toNum(payload.estimated_amount)
        : actual;
    const paid = toNum(payload.paid_amount);
    const paymentStatus = normalizeStatus(payload.payment_status, actual, paid);

    await prisma.expenses.create({
      data: {
        wedding_id: weddingId,
        category_id: categoryId,
        title,
        estimated_amount: estimated,
        actual_amount: actual,
        paid_amount: paid,
        due_date: payload.due_date ? new Date(payload.due_date) : null,
        payment_status: paymentStatus,
        note: payload.note ? String(payload.note).trim() : null,
      },
    });
    return this.getOverview(weddingId, user);
  },

  async updateExpense(weddingId, expenseId, payload = {}, user) {
    await assertWeddingAccess(weddingId, user);
    const existing = await prisma.expenses.findFirst({
      where: { id: expenseId, wedding_id: weddingId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy khoản chi tiêu", 404);
    }

    const actual =
      payload.actual_amount !== undefined
        ? toNum(payload.actual_amount)
        : toNum(existing.actual_amount);
    const paid =
      payload.paid_amount !== undefined
        ? toNum(payload.paid_amount)
        : toNum(existing.paid_amount);

    const data = {};
    if (payload.title !== undefined && String(payload.title).trim()) {
      data.title = String(payload.title).trim();
    }
    if (payload.category_id) {
      data.category_id = payload.category_id;
    }
    if (payload.estimated_amount !== undefined) {
      data.estimated_amount = toNum(payload.estimated_amount);
    }
    if (payload.actual_amount !== undefined) {
      data.actual_amount = actual;
    }
    if (payload.paid_amount !== undefined) {
      data.paid_amount = paid;
    }
    if (payload.due_date !== undefined) {
      data.due_date = payload.due_date ? new Date(payload.due_date) : null;
    }
    if (payload.payment_status !== undefined) {
      data.payment_status = normalizeStatus(payload.payment_status, actual, paid);
    }
    if (payload.note !== undefined) {
      data.note = payload.note ? String(payload.note).trim() : null;
    }

    await prisma.expenses.update({
      where: { id: expenseId },
      data,
    });
    return this.getOverview(weddingId, user);
  },

  async deleteExpense(weddingId, expenseId, user) {
    await assertWeddingAccess(weddingId, user);
    const existing = await prisma.expenses.findFirst({
      where: { id: expenseId, wedding_id: weddingId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy khoản chi tiêu", 404);
    }
    await prisma.expenses.delete({ where: { id: expenseId } });
    return this.getOverview(weddingId, user);
  },
};

export default budgetService;
