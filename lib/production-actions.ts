import type { Expense, MaterialQty, Profile, ProductionDay, ProductQty, StockTransfer } from "@/types";
import type { State } from "./store";
import { computeBatchResult, computeUsages } from "./production";
import { adjustInventory, invQty } from "./inventory";
import { newId, nextSequentialCode, todayISO } from "./utils";
import { can } from "./permissions";

// ------------------------------------------------------------------
// Sửa / xoá 1 ngày sản xuất đã chốt.
// Ngày SX tác động: trừ NVL theo định mức, cộng Kho Xưởng (ra thành phẩm),
// trừ Kho Xưởng + tạo phiếu chuyển về Cát Linh, phiếu chi lặt vặt xưởng.
// Sửa = tính chênh lệch so với bản cũ rồi áp chênh lệch đó; xoá = đưa mọi số về 0.
// Tồn đầu/cuối của các ngày SX sau cũng dịch theo chênh lệch để sổ vẫn nối ngày.
// ------------------------------------------------------------------

export interface ProductionDayEdit {
  batch1Count: number;
  batch2Count: number;
  outputs: Record<string, number>;      // kg ra thành phẩm theo sản phẩm
  transfersOut: Record<string, number>; // kg về Cát Linh theo sản phẩm
  extraCostFactory: number;
  note?: string;
}

const r2 = (n: number) => +n.toFixed(2);
const r3 = (n: number) => +n.toFixed(3);
const EPS = 1e-9;

const isFactoryToCl = (t: StockTransfer) => (t.direction || "factory_to_cl") === "factory_to_cl" && !t.mckLogId;

// Phiếu chuyển do ngày SX sinh ra. Phiếu cũ chưa có productionDayId → khớp theo ngày + sản phẩm + số kg.
export function productionDayTransfers(state: State, day: ProductionDay): StockTransfer[] {
  const linked = state.transfers.filter(t => t.productionDayId === day.id);
  const legacy = state.transfers.filter(t =>
    !t.productionDayId && isFactoryToCl(t) && t.status !== "cancelled" &&
    t.transferDate === day.productionDate &&
    (day.transfersOut || []).some(x => x.productId === t.productId && Math.abs(x.qtyKg - t.qtyKg) < EPS),
  );
  // mỗi sản phẩm chỉ nhận 1 phiếu cũ (tránh khớp nhầm phiếu tạo tay cùng ngày)
  const seen = new Set(linked.map(t => t.productId));
  const legacyOnePerProduct = legacy.filter(t => (seen.has(t.productId) ? false : (seen.add(t.productId), true)));
  return [...linked, ...legacyOnePerProduct];
}

// Số kg về Cát Linh đang còn hiệu lực theo sản phẩm (bỏ phiếu đã huỷ)
export function effectiveTransfersOut(state: State, day: ProductionDay): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of productionDayTransfers(state, day)) {
    if (t.status === "cancelled") continue;
    out[t.productId] = r2((out[t.productId] || 0) + t.qtyKg);
  }
  return out;
}

const qtyOf = (arr: ProductQty[] | undefined, pid: string) => arr?.find(x => x.productId === pid)?.qtyKg || 0;
const toList = (rec: Record<string, number>): ProductQty[] =>
  Object.entries(rec).map(([productId, qtyKg]) => ({ productId, qtyKg: r2(Number(qtyKg) || 0) })).filter(x => x.qtyKg > 0);

const isActiveExpense = (e: Expense) => e.status !== "cancelled";

type Plan = { state: State } | { error: string };

// Tính State mới cho thao tác sửa (edit) hoặc xoá (edit = null). Trả lỗi nếu làm tồn âm.
function plan(state: State, dayId: string, edit: ProductionDayEdit | null, actor: Profile): Plan {
  if (!can(actor.role, "edit_production_day")) return { error: "Chỉ Admin được sửa / xoá ngày sản xuất." };
  const day = state.productionDays.find(d => d.id === dayId);
  if (!day) return { error: "Không tìm thấy ngày sản xuất (có thể máy khác vừa xoá)." };

  const b1 = edit ? Math.max(0, Number(edit.batch1Count) || 0) : 0;
  const b2 = edit ? Math.max(0, Number(edit.batch2Count) || 0) : 0;
  if (edit && b1 <= 0 && b2 <= 0) return { error: "Nhập số mẻ" };

  const newOutputs = edit ? toList(edit.outputs) : [];
  const newTransfers = edit ? toList(edit.transfersOut) : [];
  if (edit && newOutputs.reduce((s, o) => s + o.qtyKg, 0) <= 0) return { error: "Nhập kg thành phẩm (Ra thành phẩm)" };
  if (edit && edit.extraCostFactory < 0) return { error: "Chi phí phát sinh không được âm" };

  const productName = (pid: string) => state.products.find(p => p.id === pid)?.name || pid;
  const productIds = Array.from(new Set([
    ...(day.outputs || []).map(o => o.productId),
    ...newOutputs.map(o => o.productId),
    ...(day.transfersOut || []).map(t => t.productId),
    ...newTransfers.map(t => t.productId),
    ...productionDayTransfers(state, day).map(t => t.productId),
  ]));

  // ---------- 1) Phiếu chuyển về Cát Linh ----------
  const dayTransfers = productionDayTransfers(state, day);
  let transfers = state.transfers;
  let clInventory = state.clInventory;
  const factoryDelta = new Map<string, number>();
  const addFactory = (pid: string, q: number) => factoryDelta.set(pid, r2((factoryDelta.get(pid) || 0) + q));
  const setTransfer = (id: string, patch: Partial<StockTransfer>) => {
    transfers = transfers.map(t => (t.id === id ? { ...t, ...patch } : t));
  };

  for (const pid of productIds) {
    const mine = dayTransfers.filter(t => t.productId === pid && t.status !== "cancelled");
    const pending = mine.filter(t => t.status === "pending");
    const received = mine.filter(t => t.status === "received");
    const P = r2(pending.reduce((s, t) => s + t.qtyKg, 0));
    const R = r2(received.reduce((s, t) => s + t.qtyKg, 0));
    const N = qtyOf(newTransfers, pid);
    // Hàng về CL tăng → rời xưởng thêm; giảm → quay lại xưởng
    addFactory(pid, -(N - (P + R)));

    // gắn id ngày cho phiếu cũ để lần sau không phải khớp lại
    for (const t of mine) if (!t.productionDayId) setTransfer(t.id, { productionDayId: day.id });

    if (N >= R - EPS) {
      // phiếu đã nhận giữ nguyên; phần còn lại nằm ở phiếu chờ
      const rest = r2(N - R);
      if (rest > 0) {
        if (pending.length) {
          setTransfer(pending[0].id, { qtyKg: rest });
          for (const t of pending.slice(1)) setTransfer(t.id, { status: "cancelled", note: `Huỷ do sửa ${day.productionCode}` });
        } else {
          const tr: StockTransfer = {
            id: newId(), transferCode: nextSequentialCode("TR", transfers.map(x => x.transferCode)),
            transferDate: day.productionDate, productId: pid, qtyKg: rest, status: "pending",
            direction: "factory_to_cl", productionDayId: day.id, note: `Bổ sung khi sửa ${day.productionCode}`,
          };
          transfers = [tr, ...transfers];
        }
      } else {
        for (const t of pending) setTransfer(t.id, { status: "cancelled", note: `Huỷ do ${edit ? "sửa" : "xoá"} ${day.productionCode}` });
      }
    } else {
      // Giảm xuống dưới số Cát Linh đã nhận → trừ lại tồn Cát Linh phần chênh
      for (const t of pending) setTransfer(t.id, { status: "cancelled", note: `Huỷ do ${edit ? "sửa" : "xoá"} ${day.productionCode}` });
      let reduce = r2(R - N);
      const clAvail = invQty(clInventory, pid);
      if (clAvail + EPS < reduce) {
        return { error: `Kho Cát Linh đã nhận ${R} kg ${productName(pid)} của ngày này và chỉ còn ${clAvail} kg (đã bán). Không thể giảm "Về Cát Linh" xuống ${N} kg.` };
      }
      clInventory = adjustInventory(clInventory, pid, -reduce);
      for (const t of [...received].reverse()) {
        if (reduce <= 0) break;
        const cut = Math.min(reduce, t.qtyKg);
        const left = r2(t.qtyKg - cut);
        setTransfer(t.id, left > 0
          ? { qtyKg: left, note: `Giảm ${cut} kg khi sửa ${day.productionCode}` }
          : { status: "cancelled", note: `Huỷ do ${edit ? "sửa" : "xoá"} ${day.productionCode} (đã trừ lại tồn Cát Linh)` });
        reduce = r2(reduce - cut);
      }
    }
  }

  // ---------- 2) Kho Xưởng: ra thành phẩm ----------
  for (const pid of productIds) addFactory(pid, qtyOf(newOutputs, pid) - qtyOf(day.outputs, pid));

  let factoryInventory = state.factoryInventory;
  for (const [pid, d] of Array.from(factoryDelta.entries())) {
    if (!d) continue;
    const avail = invQty(factoryInventory, pid);
    if (avail + d < -EPS) {
      return { error: `Tồn Kho Xưởng ${productName(pid)} chỉ còn ${avail} kg, không đủ để giảm ${r2(-d)} kg (hàng đã chuyển / tiêu huỷ sau ngày này).` };
    }
    factoryInventory = adjustInventory(factoryInventory, pid, d);
  }

  // ---------- 3) NVL theo định mức (dùng định mức đã chụp lúc chốt) ----------
  const recipes = day.recipeSnapshot?.length ? day.recipeSnapshot : state.recipes;
  const newUsages = edit ? computeUsages(b1, b2, recipes, state.materials).map(u => {
    const old = day.usages.find(o => o.materialId === u.materialId);
    const price = old ? old.unitPriceAtUse : u.unitPriceAtUse;
    return { ...u, unitPriceAtUse: price, totalCost: Math.round(u.usedQty * price) };
  }) : [];
  const usageDelta = new Map<string, number>();
  for (const u of day.usages) usageDelta.set(u.materialId, -u.usedQty);
  for (const u of newUsages) usageDelta.set(u.materialId, r3((usageDelta.get(u.materialId) || 0) + u.usedQty));
  let materials = state.materials;
  for (const [mid, d] of Array.from(usageDelta.entries())) {
    if (!d) continue;
    const mat = materials.find(m => m.id === mid);
    if (!mat) continue;
    if (mat.qty - d < -EPS) return { error: `Tồn NVL ${mat.name} chỉ còn ${mat.qty} ${mat.unit}, không đủ trừ thêm ${r3(d)} ${mat.unit}.` };
    materials = materials.map(m => (m.id === mid ? { ...m, qty: r3(m.qty - d) } : m));
  }

  // ---------- 4) Phiếu chi lặt vặt xưởng ----------
  let expenses = state.expenses;
  const extra = edit ? Math.round(edit.extraCostFactory || 0) : 0;
  const dayExpenses = expenses.filter(e => e.refId === day.id && e.type === "factory_extra" && isActiveExpense(e));
  if (extra > 0) {
    if (dayExpenses.length) {
      expenses = expenses.map(e => (e.id === dayExpenses[0].id ? { ...e, amount: extra } : e));
      for (const e of dayExpenses.slice(1)) expenses = expenses.map(x => (x.id === e.id ? { ...x, status: "cancelled" as const, cancelReason: `Sửa ${day.productionCode}` } : x));
    } else {
      expenses = [{
        id: newId(), code: nextSequentialCode("PC", expenses.map(e => e.code)), date: day.productionDate,
        type: "factory_extra", amount: extra, refId: day.id, note: `Chi phí phát sinh xưởng — ${day.productionCode}`,
        createdBy: actor.id, createdAt: new Date().toISOString(),
      }, ...expenses];
    }
  } else {
    const reason = `${edit ? "Sửa" : "Xoá"} ${day.productionCode}`;
    for (const e of dayExpenses) expenses = expenses.map(x => (x.id === e.id ? { ...x, status: "cancelled" as const, cancelReason: reason } : x));
  }

  // ---------- 5) Dịch tồn đầu/cuối của các ngày SX sau ----------
  const shiftProducts = (arr: ProductQty[] | undefined) =>
    arr?.map(x => ({ ...x, qtyKg: r2(x.qtyKg + (factoryDelta.get(x.productId) || 0)) }));
  const shiftMaterials = (arr: MaterialQty[] | undefined) =>
    arr?.map(x => ({ ...x, qty: r3(x.qty - (usageDelta.get(x.materialId) || 0)) }));
  const totalFactoryDelta = r2(Array.from(factoryDelta.values()).reduce((s, d) => s + d, 0));
  const later = (d: ProductionDay) =>
    d.id !== day.id && (d.productionDate > day.productionDate || (d.productionDate === day.productionDate && d.productionCode > day.productionCode));

  let productionDays = state.productionDays.map(d => later(d) ? {
    ...d,
    factoryStockOpen: shiftProducts(d.factoryStockOpen),
    factoryStockEnd: shiftProducts(d.factoryStockEnd),
    factoryStockKgEnd: r2(d.factoryStockKgEnd + totalFactoryDelta),
    materialOpening: shiftMaterials(d.materialOpening),
    materialClosing: shiftMaterials(d.materialClosing),
  } : d);

  if (!edit) {
    productionDays = productionDays.filter(d => d.id !== day.id);
  } else {
    const outputKg = r2(newOutputs.reduce((s, o) => s + o.qtyKg, 0));
    const standard = day.standardOutputPerBatch2 ?? state.settings.standardOutputPerBatch2;
    const costPerBatch2 = day.materialCostPerBatch2 ?? state.settings.materialCostPerBatch2;
    const result = computeBatchResult(newUsages, outputKg, b2, standard, costPerBatch2);
    // Tồn cuối của chính ngày này = tồn đầu + ra − về CL (tồn đầu giữ nguyên)
    const factoryStockEnd = (day.factoryStockEnd || []).length
      ? shiftProducts(day.factoryStockEnd)
      : undefined;
    const materialClosing = shiftMaterials(day.materialClosing);
    const materialStockValueEnd = (materialClosing || []).reduce((sum, mc) => {
      const mat = materials.find(m => m.id === mc.materialId);
      return sum + mc.qty * (mat?.unitPrice || 0);
    }, 0);
    const updated: ProductionDay = {
      ...day,
      batch1Count: b1, batch2Count: b2,
      outputs: newOutputs, transfersOut: newTransfers,
      outputKg, transferToClKg: r2(newTransfers.reduce((s, t) => s + t.qtyKg, 0)),
      factoryStockEnd,
      factoryStockKgEnd: r2(day.factoryStockKgEnd + totalFactoryDelta),
      lossKg: result.lossKg, lossPct: result.lossPct, lossPerBatch: result.lossPerBatch, costPerKg: result.costPerKg,
      extraCostFactory: Math.max(0, extra),
      usages: newUsages,
      materialClosing,
      materialStockValueEnd: day.materialClosing ? Math.round(materialStockValueEnd) : day.materialStockValueEnd,
      note: edit.note,
      editedBy: actor.id,
      editedAt: todayISO(),
    };
    productionDays = productionDays.map(d => (d.id === day.id ? updated : d));
  }

  return { state: { ...state, productionDays, transfers, clInventory, factoryInventory, materials, expenses } };
}

// Kiểm tra trước (để báo lỗi cho người dùng) — trả null nếu hợp lệ
export function checkProductionDayEdit(state: State, dayId: string, edit: ProductionDayEdit | null, actor: Profile): string | null {
  const p = plan(state, dayId, edit, actor);
  return "error" in p ? p.error : null;
}

// Dùng trong update(s => …): dữ liệu đổi giữa lúc kiểm tra và lúc ghi → không làm gì
export function updateProductionDay(state: State, dayId: string, edit: ProductionDayEdit, actor: Profile): State {
  const p = plan(state, dayId, edit, actor);
  return "error" in p ? state : p.state;
}

export function deleteProductionDay(state: State, dayId: string, actor: Profile): State {
  const p = plan(state, dayId, null, actor);
  return "error" in p ? state : p.state;
}
