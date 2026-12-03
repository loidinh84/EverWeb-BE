import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import app from "../src/app.js";
import prisma from "../src/config/db.js";

describe("Early Test — Phân hệ Auth & Phân quyền 4 vai trò (RBAC)", () => {
  let server;
  let baseUrl;
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const createdUserIds = [];
  const createdWeddingIds = [];

  const coupleA = {
    email: `qa-couple-a-${runId}@everweb.test`,
    password: "Password@123",
    full_name: "Cặp đôi A",
    role: "couple",
  };
  const coupleB = {
    email: `qa-couple-b-${runId}@everweb.test`,
    password: "Password@123",
    full_name: "Cặp đôi B (Người ngoài)",
    role: "couple",
  };
  const collaboratorUser = {
    email: `qa-collab-${runId}@everweb.test`,
    password: "Password@123",
    full_name: "Người đồng tổ chức",
    role: "couple",
  };
  const adminUser = {
    email: `qa-admin-${runId}@everweb.test`,
    password: "Password@123",
    full_name: "Quản trị viên QA",
    role: "admin",
  };

  let tokenCoupleA = "";
  let tokenCoupleB = "";
  let tokenCollab = "";
  let tokenAdmin = "";
  let collabUserId = "";
  let weddingA = null;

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
  // 1. NHÓM TEST CASE AUTH (ĐĂNG KÝ / ĐĂNG NHẬP / ĐỔI MẬT KHẨU / JWT)
  // =========================================================================

  it("TC-AUTH-01: Đăng ký tài khoản cặp đôi hợp lệ trả về 201, JWT token và ẩn password_hash", async () => {
    const res = await apiRequest("/api/auth/register", {
      method: "POST",
      body: coupleA,
    });
    assert.equal(res.status, 201);
    assert.equal(res.json?.status, "success");
    assert.ok(res.json?.data?.token, "Phải trả về JWT token");
    assert.equal(res.json?.data?.user?.email, coupleA.email);
    assert.equal(res.json?.data?.user?.role, "couple");
    assert.equal(res.json?.data?.user?.password_hash, undefined);

    tokenCoupleA = res.json.data.token;
    createdUserIds.push(res.json.data.user.id);
  });

  it("TC-AUTH-02: Đăng ký trùng email phải bị từ chối với 409 Conflict", async () => {
    const res = await apiRequest("/api/auth/register", {
      method: "POST",
      body: coupleA,
    });
    assert.equal(res.status, 409);
  });

  it("TC-AUTH-03: Đăng ký sai định dạng email hoặc mật khẩu < 6 ký tự trả 400 Bad Request", async () => {
    const badEmail = await apiRequest("/api/auth/register", {
      method: "POST",
      body: { email: "not-an-email", password: "Password@123", full_name: "Test" },
    });
    assert.equal(badEmail.status, 400);

    const weakPass = await apiRequest("/api/auth/register", {
      method: "POST",
      body: { email: `weak-${runId}@everweb.test`, password: "123", full_name: "Test" },
    });
    assert.equal(weakPass.status, 400);
  });

  it("TC-AUTH-04: Đăng nhập đúng mật khẩu trả 200; sai mật khẩu trả 401", async () => {
    const ok = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { email: coupleA.email, password: coupleA.password },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.json?.data?.token);

    const bad = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { email: coupleA.email, password: "WrongPassword999" },
    });
    assert.equal(bad.status, 401);
  });

  it("TC-AUTH-05: GET /api/auth/me chặn khi thiếu/sai token (401) và trả profile khi có JWT hợp lệ (200)", async () => {
    const noToken = await apiRequest("/api/auth/me");
    assert.equal(noToken.status, 401);

    const fakeToken = await apiRequest("/api/auth/me", {
      token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake.sig",
    });
    assert.equal(fakeToken.status, 401);

    const valid = await apiRequest("/api/auth/me", { token: tokenCoupleA });
    assert.equal(valid.status, 200);
    assert.equal(valid.json?.data?.user?.email, coupleA.email);
  });

  it("TC-AUTH-06: Đổi mật khẩu thất bại khi sai mật khẩu cũ (400), thành công khi đúng và đăng nhập lại được", async () => {
    const wrongOld = await apiRequest("/api/auth/change-password", {
      method: "PATCH",
      token: tokenCoupleA,
      body: { currentPassword: "SaiMatKhauCu", newPassword: "NewPassword@456" },
    });
    assert.equal(wrongOld.status, 400);

    const changed = await apiRequest("/api/auth/change-password", {
      method: "PATCH",
      token: tokenCoupleA,
      body: { currentPassword: coupleA.password, newPassword: "NewPassword@456" },
    });
    assert.equal(changed.status, 200);

    const loginNew = await apiRequest("/api/auth/login", {
      method: "POST",
      body: { email: coupleA.email, password: "NewPassword@456" },
    });
    assert.equal(loginNew.status, 200);
    tokenCoupleA = loginNew.json.data.token;
  });

  // =========================================================================
  // 2. NHÓM TEST CASE PHÂN QUYỀN 4 VAI TRÒ (GUEST / COUPLE / COLLABORATOR / ADMIN)
  // =========================================================================

  it("TC-RBAC-SETUP: Chuẩn bị tài khoản Cặp đôi B, Người đồng tổ chức, Admin và hồ sơ cưới của Cặp đôi A", async () => {
    const [rB, rC, rAdmin] = await Promise.all([
      apiRequest("/api/auth/register", { method: "POST", body: coupleB }),
      apiRequest("/api/auth/register", { method: "POST", body: collaboratorUser }),
      apiRequest("/api/auth/register", { method: "POST", body: adminUser }),
    ]);
    assert.equal(rB.status, 201);
    assert.equal(rC.status, 201);
    assert.equal(rAdmin.status, 201);

    tokenCoupleB = rB.json.data.token;
    tokenCollab = rC.json.data.token;
    tokenAdmin = rAdmin.json.data.token;
    collabUserId = rC.json.data.user.id;

    createdUserIds.push(rB.json.data.user.id, collabUserId, rAdmin.json.data.user.id);

    const wRes = await apiRequest("/api/weddings", {
      method: "POST",
      token: tokenCoupleA,
      body: {
        title: `Đám cưới QA ${runId}`,
        groom_name: "Chú rể A",
        bride_name: "Cô dâu A",
        venue_name: "White Palace QA",
      },
    });
    assert.equal(wRes.status, 201);
    weddingA = wRes.json.data;
    createdWeddingIds.push(weddingA.id);
  });

  it("TC-RBAC-01 (Vai trò 1 - Khách mời / Chưa đăng nhập): Bị chặn 401 ở mọi route cần bảo mật", async () => {
    const [r1, r2, r3] = await Promise.all([
      apiRequest("/api/weddings"),
      apiRequest(`/api/weddings/${weddingA.id}/features`),
      apiRequest("/api/auth/admin-only"),
    ]);
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
  });

  it("TC-RBAC-02 (Vai trò 2 - Cặp đôi): Bị chặn 403 vào route Admin & bị chặn 403 truy cập đám cưới người khác", async () => {
    const adminRouteByCouple = await apiRequest("/api/auth/admin-only", {
      token: tokenCoupleA,
    });
    assert.equal(adminRouteByCouple.status, 403);

    const trainingRouteByCouple = await apiRequest("/api/ai/training/prompts", {
      token: tokenCoupleA,
    });
    assert.equal(trainingRouteByCouple.status, 403);

    const otherWeddingByCoupleB = await apiRequest(`/api/weddings/${weddingA.id}`, {
      token: tokenCoupleB,
    });
    assert.equal(otherWeddingByCoupleB.status, 403);

    const otherFeaturesByCoupleB = await apiRequest(
      `/api/weddings/${weddingA.id}/features`,
      { token: tokenCoupleB }
    );
    assert.equal(otherFeaturesByCoupleB.status, 403);
  });

  it("TC-RBAC-03 (Vai trò 3 - Người đồng tổ chức): Sau khi được mời vào wedding_members có quyền xem/sửa features (200); bị gỡ quyền quay lại 403", async () => {
    const beforeInvite = await apiRequest(`/api/weddings/${weddingA.id}/features`, {
      token: tokenCollab,
    });
    assert.equal(beforeInvite.status, 403);

    const invited = await apiRequest(`/api/weddings/${weddingA.id}/members`, {
      method: "POST",
      token: tokenCoupleA,
      body: { email: collaboratorUser.email, role: "editor" },
    });
    assert.equal(invited.status, 201);
    assert.equal(invited.json?.data?.role, "editor");

    const afterInviteGet = await apiRequest(`/api/weddings/${weddingA.id}/features`, {
      token: tokenCollab,
    });
    assert.equal(afterInviteGet.status, 200);

    const afterInvitePatch = await apiRequest(
      `/api/weddings/${weddingA.id}/features/website_config`,
      {
        method: "PATCH",
        token: tokenCollab,
        body: { storyText: "Cập nhật bởi Người đồng tổ chức" },
      }
    );
    assert.equal(afterInvitePatch.status, 200);

    const removed = await apiRequest(
      `/api/weddings/${weddingA.id}/members/${collabUserId}`,
      { method: "DELETE", token: tokenCoupleA }
    );
    assert.equal(removed.status, 200);

    const afterRemove = await apiRequest(`/api/weddings/${weddingA.id}/features`, {
      token: tokenCollab,
    });
    assert.equal(afterRemove.status, 403);
  });

  it("TC-RBAC-04 (Vai trò 4 - Quản trị viên Admin): Truy cập hợp lệ route Admin & giám sát được hồ sơ đám cưới", async () => {
    const [adminOnly, prompts, viewWeddingA] = await Promise.all([
      apiRequest("/api/auth/admin-only", { token: tokenAdmin }),
      apiRequest("/api/ai/training/prompts", { token: tokenAdmin }),
      apiRequest(`/api/weddings/${weddingA.id}`, { token: tokenAdmin }),
    ]);

    assert.equal(adminOnly.status, 200);
    assert.equal(adminOnly.json?.data?.user?.role, "admin");
    assert.equal(prompts.status, 200);
    assert.equal(viewWeddingA.status, 200);
    assert.equal(viewWeddingA.json?.data?.id, weddingA.id);
  });
});

