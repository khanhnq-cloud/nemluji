import type { Role } from "@/types";

export type Action =
  | "view_dashboard"
  | "view_customers"
  | "manage_customers"
  | "view_orders"
  | "manage_orders"
  | "view_receipts"
  | "create_receipt"
  | "approve_receipt" // RULE CỨNG: chỉ admin
  | "view_debts"
  | "manage_debts" // chốt công nợ / phát hành chứng từ — admin + kế toán
  | "view_expenses"
  | "manage_expenses"
  | "view_leads"
  | "manage_leads"
  | "view_production"
  | "manage_production"
  | "manage_materials"
  | "view_materials"
  | "create_transfer"
  | "confirm_transfer"          // Kho Cát Linh xác nhận hàng đến (factory_to_cl, recover_to_cl)
  | "confirm_transfer_factory"  // Xưởng xác nhận hàng đến (cl_to_factory — MCK gửi về xưởng)
  | "manage_recovery"
  | "view_warehouse_hn"
  | "view_payroll"
  | "manage_payroll"
  | "approve_payroll" // chỉ admin
  | "view_payroll_self"
  | "view_reports"
  | "view_financials" // Net Revenue / Net Profit / Cost — CHỈ admin
  | "manage_settings"
  | "manage_users"
  | "manage_stock_purchase" // nhập hàng mua ngoài vào Kho Cát Linh
  | "adjust_inventory" // chỉnh tay tồn kho thành phẩm (Xưởng / Cát Linh) — CHỈ admin
  | "edit_production_day"; // sửa / xoá ngày sản xuất đã chốt — CHỈ admin

const ADMIN_ACTIONS: Action[] = [
  "view_dashboard",
  "view_customers", "manage_customers",
  "view_orders", "manage_orders",
  "view_receipts", "create_receipt", "approve_receipt",
  "view_debts", "manage_debts", "view_expenses", "manage_expenses", "view_leads", "manage_leads",
  "view_production", "manage_production", "manage_materials", "view_materials",
  "create_transfer", "confirm_transfer", "confirm_transfer_factory", "manage_recovery",
  "view_warehouse_hn",
  "view_payroll", "manage_payroll", "approve_payroll", "view_payroll_self",
  "view_reports", "view_financials", "manage_settings", "manage_users",
  "adjust_inventory", "manage_stock_purchase", "edit_production_day",
];

// Bảng lương: nhân viên (sale, Kho Cát Linh, xưởng) KHÔNG xem được — kể cả phiếu lương của chính mình.
const matrix: Record<Role, Action[]> = {
  superadmin: ADMIN_ACTIONS, // toàn quyền như admin (tài khoản vận hành hệ thống)
  admin: ADMIN_ACTIONS,
  manager: [
    "view_dashboard",
    "view_customers", "manage_customers",
    "view_orders", "manage_orders",
    "view_receipts",
    "view_debts", "view_expenses", "manage_expenses", "view_leads", "manage_leads",
    "view_production", "manage_production", "view_materials", "manage_materials",
    "create_transfer", "confirm_transfer", "confirm_transfer_factory", "manage_recovery",
    "view_warehouse_hn", "manage_stock_purchase",
    "view_payroll", "view_payroll_self",
    "view_reports",
  ],
  sale: [
    "view_dashboard",
    "view_customers", "manage_customers",
    "view_orders", "manage_orders",
    "view_receipts",
    "view_debts", "view_leads", "manage_leads",
    "view_warehouse_hn", "manage_stock_purchase", // sale nhập được hàng mua ngoài
    // Quản lý xưởng + phiếu chuyển kho (giá thành/cost vẫn chỉ admin thấy)
    "view_production", "manage_production", "view_materials", "manage_materials",
    "create_transfer", "confirm_transfer", "confirm_transfer_factory", "manage_recovery",
  ],
  // Nhân viên Kho Cát Linh: xem được TOÀN BỘ (gồm cả khối Xưởng ở chế độ xem),
  // quản lý bán hàng + xác nhận nhận hàng. Không sửa dữ liệu xưởng, không duyệt tiền.
  warehouse_hn: [
    "view_dashboard",
    "view_customers", "manage_customers",
    "view_orders", "manage_orders",
    "view_receipts", "create_receipt",
    "view_debts", "view_expenses", "manage_expenses",
    "view_leads",
    "view_production", "view_materials", "confirm_transfer", "view_warehouse_hn", "manage_stock_purchase",
    "view_reports",
  ],
  factory_da: [
    "view_dashboard",
    "view_production", "manage_production", "view_materials",
    "create_transfer", "confirm_transfer_factory", "manage_recovery",
  ],
  accountant: [
    "view_dashboard",
    "view_customers", "view_orders", "view_receipts",
    "view_debts", "manage_debts", "view_expenses", "manage_expenses",
    "view_production", "view_materials",
    "view_warehouse_hn",
    "view_payroll", "manage_payroll", "view_payroll_self",
    "view_reports",
  ],
};

export function can(role: Role | undefined, action: Action) {
  if (!role) return false;
  return matrix[role]?.includes(action) ?? false;
}


