import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatMoney = (n: number | null | undefined) => {
  if (n === null || n === undefined || isNaN(Number(n))) return "0 đ";
  const v = Math.round(Number(n));
  return new Intl.NumberFormat("vi-VN").format(v) + " đ";
};

export const formatNumber = (n: number | null | undefined, digits = 0) => {
  if (n === null || n === undefined || isNaN(Number(n))) return "0";
  return new Intl.NumberFormat("vi-VN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(n));
};

export const formatKg = (n: number | null | undefined) => formatNumber(n, 1) + " kg";

export const formatPct = (n: number | null | undefined, digits = 1) => {
  if (n === null || n === undefined || isNaN(Number(n))) return "0%";
  return Number(n).toFixed(digits) + "%";
};

export const formatDate = (d: string | Date | null | undefined) => {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
};

export const formatTime = (d: string | Date | null | undefined) => {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
};

export const formatDateTime = (d: string | Date | null | undefined) => {
  if (!d) return "";
  return `${formatDate(d)} ${formatTime(d)}`.trim();
};

// Ngày theo giờ địa phương của trình duyệt (VN, UTC+7). toISOString() trả ngày UTC
// → từ 0h–7h sáng bị lùi về hôm trước.
export const localDateISO = (d: Date | string = new Date()) => {
  const date = typeof d === "string" ? new Date(d) : d;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const todayISO = () => localDateISO();

export const monthISO = (d: Date | string = new Date()) => {
  // Chuỗi YYYY-MM… giữ nguyên tháng; Date → tháng theo giờ địa phương
  if (typeof d === "string" && /^\d{4}-\d{2}/.test(d)) return d.slice(0, 7);
  return localDateISO(d).slice(0, 7);
};

export const daysBetween = (a: string, b: string) => {
  const d1 = new Date(a).getTime();
  const d2 = new Date(b).getTime();
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
};

export const addDays = (date: string, days: number) => {
  // Cộng ngày trên lịch (UTC) để không lệch múi giờ
  const d = new Date(date.slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return d.toISOString().slice(0, 10);
};

let seqCounter = 1;
export function generateCode(prefix: string, useYear = true) {
  const year = new Date().getFullYear();
  const seq = String(seqCounter++).padStart(6, "0");
  return useYear ? `${prefix}-${year}-${seq}` : `${prefix}-${seq}`;
}

// Sinh mã tuần tự tăng dần, KHÔNG trùng — dựa trên các mã đã tồn tại.
// Quét max số thứ tự của tất cả mã cùng prefix (mọi năm) rồi +1, format theo năm hiện tại.
// VD: existing có DH-2026-000005 → trả DH-2026-000006.
export function nextSequentialCode(prefix: string, existingCodes: (string | undefined)[], useYear = true) {
  const re = new RegExp(`^${prefix}-(?:\\d{4}-)?(\\d+)$`);
  let max = 0;
  for (const code of existingCodes) {
    if (!code) continue;
    const m = code.match(re);
    if (m) { const n = parseInt(m[1], 10); if (n > max) max = n; }
  }
  const seq = String(max + 1).padStart(6, "0");
  const year = new Date().getFullYear();
  return useYear ? `${prefix}-${year}-${seq}` : `${prefix}-${seq}`;
}

// Sắp mặc định cho bảng chứng từ: ngày mới nhất lên đầu, cùng ngày thì mã lớn hơn (tạo sau) lên trước.
// Dữ liệu tải từ máy chủ theo thứ tự thêm vào (cũ → mới) nên bảng nào cũng phải tự sắp.
export function newestFirst<T>(rows: readonly T[], dateOf: (row: T) => string | undefined, codeOf?: (row: T) => string | undefined): T[] {
  return [...rows].sort((a, b) =>
    (dateOf(b) || "").localeCompare(dateOf(a) || "") ||
    (codeOf ? (codeOf(b) || "").localeCompare(codeOf(a) || "", "vi", { numeric: true }) : 0));
}

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ---- Labels ----
export const CUSTOMER_GROUP_LABEL: Record<string, string> = {
  quan_an_nha_hang: "Quán ăn / Nhà hàng",
  sieu_thi_minimart: "Siêu thị / Minimart",
  npp: "NPP",
  le: "Khách lẻ",
};

// Nhóm B2B có người phụ trách (cần tên + SĐT người phụ trách)
export const B2B_GROUPS = ["quan_an_nha_hang", "sieu_thi_minimart", "npp"];

// Khách do công ty trực tiếp phụ trách (không gán sale cụ thể)
export const COMPANY_ASSIGNEE = "company";

export function assigneeName(profiles: { id: string; fullName: string }[], id: string | undefined) {
  if (!id) return "—";
  if (id === COMPANY_ASSIGNEE) return "Công ty";
  return profiles.find(p => p.id === id)?.fullName || "—";
}

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  cash_done: "Cash done",
  da_ck: "Đã CK",
  chua_ck: "Chưa CK",
  cong_no: "Công nợ",
  tang: "Hoàn thành (tặng)",
  bu_hang: "Bù hàng",
  doi_hang: "Đổi hàng",
};

export const RECEIPT_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ",
  waiting_admin: "Chờ Admin duyệt",
  approved: "Đã duyệt (tiền về)",
  rejected: "Từ chối",
  cancelled: "Đã huỷ",
};

export const EXPENSE_TYPE_LABEL: Record<string, string> = {
  destruction: "Tiêu hủy thành phẩm",
  mck_ship: "Ship hàng MCK về xưởng",
  stock_purchase: "Nhập hàng Kho Cát Linh",
  factory_extra: "Chi phí phát sinh xưởng",
  shipping: "Vận chuyển / giao hàng",
  materials: "Nguyên vật liệu",
  marketing: "Marketing",
  utilities: "Điện, nước, dịch vụ",
  salary: "Lương / nhân sự",
  other: "Chi phí khác",
};

export const EXPENSE_PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: "Tiền mặt",
  bank_transfer: "Chuyển khoản",
};

export const LEAD_STATUS_LABEL: Record<string, string> = {
  kem: "Kém",
  trung_binh: "Trung bình",
  tiem_nang: "Tiềm năng",
  dang_chot: "Đang chốt",
  da_chot: "Đã chốt",
  mat: "Mất",
};

export const VISIT_TYPE_LABEL: Record<string, string> = {
  gap: "Gặp trực tiếp",
  goi: "Gọi điện",
  zalo: "Zalo",
};

export const ROLE_LABEL: Record<string, string> = {
  superadmin: "Super Admin",
  admin: "Admin (Chủ DN)",
  manager: "Manager",
  sale: "Sale",
  warehouse_hn: "Kho Cát Linh",
  factory_da: "Xưởng",
  accountant: "Kế toán",
};

export const ATTENDANCE_LABEL: Record<string, string> = {
  work: "Làm",
  off_paid: "Nghỉ có phép",
  off_unpaid: "Nghỉ không phép",
  half: "Nửa ngày",
};

export const TRANSFER_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ nhận",
  received: "Đã nhận",
  cancelled: "Đã huỷ",
};
