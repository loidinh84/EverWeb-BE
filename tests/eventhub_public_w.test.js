import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import app from "../src/app.js";
import prisma from "../src/config/db.js";

describe("Early Test — Phân hệ Event Hub (/hub) & Trang cưới công khai (/w/:slug)", () => {
  let server;
  let baseUrl;
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const createdUserIds = [];
  const createdWeddingIds = [];

  let ownerToken = "";
  let collabToken = "";
  let createdWedding = null;
  let customSlug = `khang-an-qa-${runId}`;

  async function apiRequest(path, { method = "GET", token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json };
  }

  before(async () => {
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const [ownerRes, collabRes] = await Promise.all([
      apiRequest("/api/auth/register", {
        method: "POST",
        body: {
          email: `qa-hub-owner-${runId}@everweb.test`,
          password: "Password@123",
          full_name: "Chủ sự kiện Event Hub",
        },
      }),
      apiRequest("/api/auth/register", {
        method: "POST",
        body: {
          email: `qa-hub-collab-${runId}@everweb.test`,
          password: "Password@123",
          full_name: "Cộng tác viên Event Hub",
        },
      }),
    ]);

    assert.equal(ownerRes.status, 201);
    assert.equal(collabRes.status, 201);

    ownerToken = ownerRes.json.data.token;
    collabToken = collabRes.json.data.token;
    createdUserIds.push(ownerRes.json.data.user.id, collabRes.json.data.user.id);
  });

  after(async () => {
    if (createdWeddingIds.length > 0) {
      await prisma.weddings
        .deleteMany({ where: { id: { in: createdWeddingIds } } })
        .catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { id: { in: createdUserIds } } })
        .catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.$disconnect();
  });

  // =========================================================================
  // 1. NHÓM TEST CASE EVENT HUB (/hub & QUẢN LÝ SỰ KIỆN CƯỚI)
  // =========================================================================

  it("TC-HUB-01: Tạo hồ sơ sự kiện cưới mới tự động sinh slug chuẩn tiếng Việt và status=draft", async () => {
    const res = await apiRequest("/api/weddings", {
      method: "POST",
      token: ownerToken,
      body: {
        title: `Đám cưới Trọng Nhân & Bảo An ${runId}`,
        groom_name: "Trọng Nhân",
        bride_name: "Bảo An",
        wedding_date: "2026-12-20",
        venue_name: "Gem Center",
        venue_address: "8 Nguyễn Bỉnh Khiêm, Quận 1, TP.HCM",
        total_budget: 250000000,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json?.data?.status, "draft");
    assert.match(res.json?.data?.slug || "", /^[a-z0-9-]+$/);
    assert.equal(Number(res.json?.data?.total_budget), 250000000);

    createdWedding = res.json.data;
    createdWeddingIds.push(createdWedding.id);
  });

  it("TC-HUB-02: Tạo hồ sơ thiếu cả title lẫn tên cô dâu/chú rể trả về 400", async () => {
    const res = await apiRequest("/api/weddings", {
      method: "POST",
      token: ownerToken,
      body: { venue_name: "White Palace" },
    });
    assert.equal(res.status, 400);
  });

  it("TC-HUB-03: Lấy danh sách & tìm kiếm sự kiện trên Event Hub chỉ trả về sự kiện của chủ sở hữu", async () => {
    const ownerList = await apiRequest(`/api/weddings?search=${encodeURIComponent(runId)}`, {
      token: ownerToken,
    });
    assert.equal(ownerList.status, 200);
    assert.equal(ownerList.json?.data?.length, 1);
    assert.equal(ownerList.json.data[0].id, createdWedding.id);

    const otherList = await apiRequest(`/api/weddings?search=${encodeURIComponent(runId)}`, {
      token: collabToken,
    });
    assert.equal(otherList.status, 200);
    assert.equal(otherList.json?.data?.length, 0);
  });

  it("TC-HUB-04: Cập nhật thông tin sự kiện (slug, trạng thái active) và cấu hình thiết kế website từ Event Hub", async () => {
    const patchInfo = await apiRequest(`/api/weddings/${createdWedding.id}`, {
      method: "PATCH",
      token: ownerToken,
      body: {
        slug: customSlug,
        status: "published",
        venue_name: "Riverside Palace",
      },
    });
    assert.equal(patchInfo.status, 200);
    assert.equal(patchInfo.json?.data?.slug, customSlug);
    assert.equal(patchInfo.json?.data?.status, "active");
    assert.equal(patchInfo.json?.data?.venue_name, "Riverside Palace");

    const patchDesign = await apiRequest(
      `/api/weddings/${createdWedding.id}/features/website_config`,
      {
        method: "PATCH",
        token: ownerToken,
        body: {
          themeId: "champagne",
          storyText: "Câu chuyện tình yêu kiểm thử tự động trên Event Hub.",
        },
      }
    );
    assert.equal(patchDesign.status, 200);
    assert.equal(patchDesign.json?.data?.website_config?.themeId, "champagne");
  });

  it("TC-HUB-05: Cộng tác viên Event Hub — chặn mời chính chủ (400), chặn mời trùng email (409)", async () => {
    const selfInvite = await apiRequest(`/api/weddings/${createdWedding.id}/members`, {
      method: "POST",
      token: ownerToken,
      body: { email: `qa-hub-owner-${runId}@everweb.test` },
    });
    assert.equal(selfInvite.status, 400);

    const collabEmail = `qa-hub-collab-${runId}@everweb.test`;
    const firstInvite = await apiRequest(`/api/weddings/${createdWedding.id}/members`, {
      method: "POST",
      token: ownerToken,
      body: { email: collabEmail, role: "viewer" },
    });
    assert.equal(firstInvite.status, 201);

    const dupInvite = await apiRequest(`/api/weddings/${createdWedding.id}/members`, {
      method: "POST",
      token: ownerToken,
      body: { email: collabEmail, role: "editor" },
    });
    assert.equal(dupInvite.status, 409);

    const members = await apiRequest(`/api/weddings/${createdWedding.id}/members`, {
      token: ownerToken,
    });
    assert.equal(members.status, 200);
    assert.equal(members.json?.data?.collaborators?.length, 1);
  });

  // =========================================================================
  // 2. NHÓM TEST CASE TRANG CƯỚI CÔNG KHAI /w/:slug (KHÁCH KHÔNG ĐĂNG NHẬP)
  // =========================================================================

  it("TC-W-01: Khách truy cập /w/:slug công khai (không cần token) nhận đúng dữ liệu đám cưới & cấu hình mới nhất từ Event Hub", async () => {
    const res = await apiRequest(`/api/weddings/public/site/${customSlug}`);
    assert.equal(res.status, 200);

    const { wedding, features } = res.json?.data || {};
    assert.equal(wedding?.slug, customSlug);
    assert.equal(wedding?.venue_name, "Riverside Palace");
    assert.equal(wedding?.owner_id, undefined, "Không được rò rỉ owner_id ra endpoint công khai");
    assert.equal(features?.website_config?.themeId, "champagne");
    assert.equal(
      features?.website_config?.storyText,
      "Câu chuyện tình yêu kiểm thử tự động trên Event Hub."
    );
  });

  it("TC-W-02: Truy cập /w/:slug không tồn tại trả về 404 Not Found", async () => {
    const res = await apiRequest(`/api/weddings/public/site/slug-khong-ton-tai-${runId}`);
    assert.equal(res.status, 404);
  });

  it("TC-W-03: Luồng công khai trên /w/:slug — lấy thiệp, biểu mẫu liên hệ và gửi xác nhận tham dự RSVP", async () => {
    const [invRes, contactRes] = await Promise.all([
      apiRequest(`/api/weddings/public/invitation?slug=${encodeURIComponent(customSlug)}`),
      apiRequest(`/api/weddings/public/contact/${customSlug}`),
    ]);

    assert.equal(invRes.status, 200);
    assert.equal(invRes.json?.data?.wedding?.slug, customSlug);
    assert.equal(contactRes.status, 200);

    const rsvpRes = await apiRequest(`/api/weddings/public/rsvp/${customSlug}`, {
      method: "POST",
      body: {
        guestName: "Khách mời Kiểm Thử",
        phone: "0909888777",
        attending: true,
        companions: 2,
        meal: "Món chay",
        note: "Chúc hai bạn trăm năm hạnh phúc!",
      },
    });
    assert.equal(rsvpRes.status, 201);
    assert.equal(rsvpRes.json?.data?.guest?.full_name, "Khách mời Kiểm Thử");
    assert.equal(rsvpRes.json?.data?.guest?.rsvp_status, "accepted");
    assert.equal(rsvpRes.json?.data?.guest?.attending_count, 3);
  });
});
