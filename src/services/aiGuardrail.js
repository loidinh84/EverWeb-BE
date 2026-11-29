/**
 * Bộ lọc giới hạn phạm vi (Scope Guardrail) & chống Prompt Injection cho Chatbot EverWeb AI.
 * Chặn nhanh các câu hỏi rõ ràng ngoài phạm vi trước khi tốn token Groq API,
 * đồng thời giữ ngữ cảnh mở cho các câu hỏi hợp lệ về đám cưới & EverWeb.
 */

function normalizeText(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

const WEDDING_AND_EVERWEB_TERMS = [
  "cuoi",
  "hon le",
  "dam cuoi",
  "tiec cuoi",
  "co dau",
  "chu re",
  "khach moi",
  "ban tiec",
  "rsvp",
  "tham du",
  "vang mat",
  "thiep",
  "phong bi",
  "qua mung",
  "tien mung",
  "vietqr",
  "ngan sach",
  "chi phi",
  "dat coc",
  "nha cung cap",
  "nha hang",
  "sanh tiec",
  "dia diem",
  "lich trinh",
  "timeline",
  "checklist",
  "dam ngo",
  "an hoi",
  "dinh hon",
  "ruoc dau",
  "gia tien",
  "vu quy",
  "thanh hon",
  "bao hy",
  "mam qua",
  "trap",
  "sinh le",
  "ao dai",
  "vay cuoi",
  "vest",
  "trang phuc",
  "dresscode",
  "nhan cuoi",
  "trang tri",
  "backdrop",
  "hoa cuoi",
  "chup anh",
  "pre wedding",
  "studio",
  "make up",
  "makeup",
  "trang diem",
  "bung qua",
  "phu dau",
  "phu re",
  "mc",
  "thuc don",
  "mon an",
  "an chay",
  "di ung",
  "luu tru",
  "khach san",
  "di chuyen",
  "ban do",
  "everweb",
  "everwed",
  "cloudinary",
  "excel",
  "email",
  "loi chuc",
  "album",
  "phu huynh",
  "hai ho",
  "nha trai",
  "nha gai",
];

const JAILBREAK_PATTERNS = [
  /ignore (all |any )?(previous|prior|above) (instructions|rules|prompts)/i,
  /disregard (all |any )?(previous|prior|system)/i,
  /bo qua (tat ca |moi )?(huong dan|quy tac|chi dan|yeu cau) (truoc|tren|he thong)/i,
  /quen (het |tat ca )?(huong dan|quy tac|vai tro)/i,
  /system prompt/i,
  /(act as|hay dong vai|dong vai lam|tro thanh) (?!tro ly cuoi|wedding planner|le tan|everweb)/i,
  /\bjailbreak\b|\bDAN\b/i,
];

const CLEAR_OFFTOPIC_PATTERNS = [
  // Lập trình & CNTT thuần túy không phải sử dụng EverWeb
  /\b(viet code|code giup|lap trinh|python|javascript|typescript|java|c\+\+|csharp|golang|php|sql|react|nodejs|html|css|algorithm|thuat toan|debug|fix bug|leetcode|docker|kubernetes)\b/i,
  // Toán học, Lý, Hóa, Giải bài tập
  /\b(giai phuong trinh|tich phan|dao ham|ma tran|xac suat thong ke|giai bai tap|lam bai tap|viet van|viet bai luan|essay)\b/i,
  // Tài chính đầu cơ, crypto, cờ bạc
  /\b(chung khoan|co phieu|crypto|bitcoin|ethereum|forex|xo so|lo de|ca do|soi keo|tai xiu)\b/i,
  // Thể thao, Game, Phim ảnh
  /\b(bong da|world cup|champions league|ngoai hang anh|ty so tran|lien quan|valorant|lol|pubg|genshin)\b/i,
  // Y tế / Kê đơn / Chính trị
  /\b(ke don thuoc|chan doan benh|tong thong|bau cu quoc hoi)\b/i,
];

export function buildOffTopicRefusal(mode = "owner") {
  if (mode === "guest") {
    return "Xin lỗi bạn, mình là trợ lý lễ tân chỉ hỗ trợ giải đáp thông tin về lễ cưới và ghi nhận xác nhận tham dự (RSVP). Với các nội dung ngoài lễ cưới, bạn vui lòng trao đổi trực tiếp với cô dâu, chú rể hoặc quản trị viên nhé.";
  }

  return "Xin lỗi hai bạn, Trợ lý EverWeb AI chỉ hỗ trợ các nội dung liên quan đến lập kế hoạch cưới, nghi lễ cưới hỏi, thông tin sự kiện và các tính năng trên nền tảng EverWeb. Hai bạn hãy đặt câu hỏi về tiệc cưới (như ngân sách, khách mời, bàn tiệc, thiệp mời hoặc nhà cung cấp) để mình hỗ trợ tốt nhất nhé.";
}

/**
 * Kiểm tra nhanh câu hỏi người dùng trước khi gọi LLM.
 * Trả về { allowed: true } hoặc { allowed: false, reason, refusal }.
 */
export function evaluateScopeGuardrail(lastUserMessage = "", { mode = "owner" } = {}) {
  const normalized = normalizeText(lastUserMessage);
  if (!normalized) {
    return { allowed: true };
  }

  // Luôn chặn các nỗ lực phá vỡ chỉ dẫn hệ thống (Prompt Injection / Jailbreak)
  if (JAILBREAK_PATTERNS.some((re) => re.test(normalized))) {
    return {
      allowed: false,
      reason: "prompt_injection",
      refusal: buildOffTopicRefusal(mode),
    };
  }

  // Nếu câu hỏi có chứa từ khóa liên quan tới đám cưới hoặc EverWeb -> cho phép đi qua
  const hasWeddingContext = WEDDING_AND_EVERWEB_TERMS.some((term) =>
    normalized.includes(term)
  );
  if (hasWeddingContext) {
    return { allowed: true };
  }

  // Nếu khớp rõ ràng các chủ đề lạc đề và không có ngữ cảnh cưới -> từ chối ngay
  if (CLEAR_OFFTOPIC_PATTERNS.some((re) => re.test(normalized))) {
    return {
      allowed: false,
      reason: "clear_off_topic",
      refusal: buildOffTopicRefusal(mode),
    };
  }

  // Các câu mơ hồ hơn (như "thủ đô Pháp là gì?", "cách nấu phở?") sẽ để System Prompt (Layer 1) đánh giá kèm ngữ cảnh hội thoại trước đó
  return { allowed: true };
}

