/**
 * QuickCollect — Cashier Dashboard
 * Full React component. Drop into your project and wire up real API calls.
 *
 * Scope: everything a cashier actually owns at the counter — verifying and
 * collecting paid orders (via QR or manual lookup), working the pickup
 * queue, printing/downloading receipts, looking up a customer's orders when
 * they don't have their QR handy, and reconciling what was collected during
 * the shift. No access to products, inventory, staff, or system settings
 * (storekeeper/admin-only areas) — a cashier here hands over goods and
 * closes out a shift, nothing more.
 *
 * Dependencies:
 *   npm install react-router-dom react-icons
 *
 * Usage in App.jsx (protected route):
 *   <Route path="/cashier/*" element={<CashierDashboard />} />
 *
 * Expects the following endpoints (same ones already used elsewhere in the
 * app — nothing new to build on the backend):
 *   GET   /api/orders/pickup                 -> { orders }
 *   GET   /api/orders/collections?...        -> { results, page, totalPages, total }
 *   POST  /api/orders/scan                   -> { message, order }
 *   POST  /api/orders/scan/preview           -> { order }
 *   PATCH /api/orders/:id/status             -> { order }
 *   GET   /api/orders/:id/invoice            -> PDF blob
 */

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../App";
import { startScanner, stopScanner } from "../lib/qrScanner";
import { showToast } from "../lib/toast";
import {
  FiHome, FiPackage, FiClock, FiUsers, FiSearch, FiCamera,
  FiDownload, FiPrinter, FiRefreshCw, FiX, FiCheck, FiMenu,
  FiLogOut, FiMoon, FiSun, FiMoreVertical, FiEye, FiActivity,
  FiCreditCard, FiSmartphone, FiDollarSign, FiBarChart2,
  FiAlertTriangle, FiChevronLeft, FiChevronRight, FiClipboard,
} from "react-icons/fi";
import { MdQrCode2 } from "react-icons/md";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000";

// ─────────────────────────────────────────────────────────────
// DESIGN TOKENS (matches the rest of the admin suite)
// ─────────────────────────────────────────────────────────────
const COLORS = {
  amber:  { bg: "#faeeda", txt: "#854f0b", solid: "#c47f1a" },
  blue:   { bg: "#e6f1fb", txt: "#0c447c", solid: "#185fa5" },
  green:  { bg: "#eaf3de", txt: "#27500a", solid: "#3b6d11" },
  red:    { bg: "#fcebeb", txt: "#791f1f", solid: "#a32d2d" },
  purple: { bg: "#eeedfe", txt: "#3c3489", solid: "#534ab7" },
  teal:   { bg: "#e1f5ee", txt: "#085041", solid: "#0f6e56" },
  coral:  { bg: "#faece7", txt: "#712b13", solid: "#993c1d" },
  gray:   { bg: "#f1efe8", txt: "#444441", solid: "#5f5e5a" },
};

function sanitizeOrder(o) {
  if (!o) return null;
  return {
    _id: o._id || o.id,
    id: o._id || o.id,
    user: o.user ? (typeof o.user === "object" ? { id: o.user._id || o.user.id, name: o.user.name, email: o.user.email, phone: o.user.phone } : o.user) : null,
    items: (o.items || []).map((i) => {
      if (!i || typeof i !== "object") return i;
      return { name: i.name, price: i.price, qty: i.qty, image: i.image, product: i.product };
    }),
    totalAmount: o.totalAmount || o.amount || 0,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    qrCode: o.qrCode,
    qrScannedAt: o.qrScannedAt,
    notes: o.notes || o.comment || '',
    createdAt: o.createdAt,
  };
}

function getOrderItemImage(item) {
  if (!item) return "https://via.placeholder.com/80";
  return item.image || (item.product && (item.product.image || item.product.img)) || "https://via.placeholder.com/80";
}

function normalizeMethod(value) {
  const raw = String(value || "").toLowerCase();
  if (raw.includes("momo")) return "momo";
  if (["card", "visa", "mastercard", "amex"].includes(raw)) return "card";
  if (raw === "cod" || raw.includes("cash")) return "cash";
  return "other";
}

const METHOD_META = {
  cash:  { label: "Cash",  icon: <FiDollarSign />,  color: "green" },
  momo:  { label: "MoMo",  icon: <FiSmartphone />,  color: "amber" },
  card:  { label: "Card",  icon: <FiCreditCard />,  color: "blue" },
  other: { label: "Other", icon: <FiClipboard />,   color: "gray" },
};

// ─────────────────────────────────────────────────────────────
// UTILITY COMPONENTS (shared building blocks used across the suite)
// ─────────────────────────────────────────────────────────────
function Badge({ status }) {
  const map = {
    pending:   { bg: COLORS.gray.bg,   txt: COLORS.gray.txt,   label: "Pending"   },
    paid:      { bg: COLORS.blue.bg,   txt: COLORS.blue.txt,   label: "Paid"      },
    preparing: { bg: COLORS.amber.bg,  txt: COLORS.amber.txt,  label: "Preparing" },
    ready:     { bg: COLORS.teal.bg,   txt: COLORS.teal.txt,   label: "Ready"     },
    collected: { bg: COLORS.green.bg,  txt: COLORS.green.txt,  label: "Collected" },
    cancelled: { bg: COLORS.red.bg,    txt: COLORS.red.txt,    label: "Cancelled" },
  };
  const s = map[status] || { bg: "#f1efe8", txt: "#5f5e5a", label: status || "—" };
  return <span className="vc-badge" style={{ background: s.bg, color: s.txt }}>{s.label}</span>;
}

function MethodBadge({ method }) {
  const m = METHOD_META[normalizeMethod(method)] || METHOD_META.other;
  const c = COLORS[m.color];
  return (
    <span className="vc-badge" style={{ background: c.bg, color: c.txt, display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span style={{ fontSize: 11, display: "flex" }}>{m.icon}</span>{m.label}
    </span>
  );
}

function StatCard({ label, value, sub, color = "gray", icon }) {
  const c = COLORS[color] || COLORS.gray;
  return (
    <div className="vc-stat">
      <div className="label">{icon && <span className="text-sm">{icon}</span>}{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

function Panel({ title, icon, action, onAction, children, style }) {
  return (
    <div className="vc-panel" style={style}>
      {(title || action) && (
        <div className="vc-panel-header">
          {title && <div className="vc-panel-title">{icon && <span className="text-[var(--txt2)]">{icon}</span>}{title}</div>}
          {action && <div className="vc-panel-actions"><button onClick={onAction}>{action}</button></div>}
        </div>
      )}
      <div className="vc-panel-body">{children}</div>
    </div>
  );
}

function DataTable({ columns, rows, onRowAction, emptyLabel = "No records found." }) {
  if (!rows || rows.length === 0) {
    return <div className="py-10 text-center text-sm text-[var(--txt3)]">{emptyLabel}</div>;
  }
  return (
    <div className="vc-table-wrap">
      <table className="vc-table">
        <thead>
          <tr>
            {columns.map((c) => <th key={c.key}>{c.label}</th>)}
            {onRowAction && <th>Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr id={row && (row.id || row._id) ? `cashier-row-${row.id || row._id}` : undefined} key={row && (row.id || row._id) ? (row.id || row._id) : i}>
              {columns.map((c) => <td key={c.key}>{c.render ? c.render(row[c.key], row) : row[c.key]}</td>)}
              {onRowAction && <td>{onRowAction(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Btn({ children, variant = "secondary", size = "md", onClick, style, disabled, type = "button", title }) {
  const cls = `vc-btn ${variant === "primary" ? "vc-btn-primary" : variant === "danger" ? "vc-btn-danger" : "vc-btn-secondary"}`;
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick} className={cls} style={{ opacity: disabled ? 0.6 : 1, ...style }}
      onMouseEnter={(e) => !disabled && (e.currentTarget.style.opacity = ".9")}
      onMouseLeave={(e) => !disabled && (e.currentTarget.style.opacity = "1")}>
      {children}
    </button>
  );
}

function Modal({ open, onClose, title, children, footer, wide }) {
  if (!open) return null;
  return (
    <div className="vc-modal-overlay">
      <div className="vc-modal" style={wide ? { maxWidth: 640 } : undefined}>
        <div className="vc-modal-header">
          <h3 className="text-sm font-medium text-[var(--txt)] m-0">{title}</h3>
          <button onClick={onClose} className="bg-transparent border-0 text-[var(--txt2)] cursor-pointer text-lg"><FiX /></button>
        </div>
        <div className="vc-modal-body">{children}</div>
        {footer && <div className="vc-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

function FormGroup({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium text-[var(--txt2)]">{label}</label>
      {children}
    </div>
  );
}

function Input({ ...props }) { return <input className="vc-input" {...props} />; }
function Select({ children, ...props }) { return <select className="vc-select" {...props}>{children}</select>; }

function Avatar({ name, color = "blue", size = 28 }) {
  const c = COLORS[color] || COLORS.blue;
  const initials = (name || "?").trim().split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: c.bg, color: c.txt, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.38, fontWeight: 500, flexShrink: 0 }}>
      {initials}
    </div>
  );
}

function FilterRow({ children }) { return <div className="flex gap-2 items-center mb-3 flex-wrap">{children}</div>; }
function SearchInput({ placeholder, value, onChange }) { return <input type="text" value={value} onChange={onChange} placeholder={placeholder} className="vc-input max-w-[240px]" />; }

// ─────────────────────────────────────────────────────────────
// HELPERS: auth, safe fetch parsing, CSV export, printing
// ─────────────────────────────────────────────────────────────
function authHeaders(token, json = false) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

async function safeParseResponse(res) {
  if (!res || !res.headers) return {};
  const ct = res.headers.get("content-type") || "";
  try {
    if (ct.includes("application/json")) return await res.json();
    const txt = await res.text();
    return { _text: txt };
  } catch (e) { return { _text: "Failed to parse response" }; }
}

function arrayToCSV(rows, cols) {
  if (!rows || rows.length === 0) return "";
  const keys = cols && cols.length ? cols : Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (s.includes(",") || s.includes("\n") || s.includes('"')) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const header = keys.join(",");
  const body = rows.map((r) => keys.map((k) => esc(r[k])).join(",")).join("\n");
  return header + "\n" + body;
}

function downloadCSV(filename, csvText) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isToday(dateValue) {
  if (!dateValue) return false;
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return false;
  return d.toDateString() === new Date().toDateString();
}

function printReceipt(order) {
  if (!order) return;
  const TAX_RATE = 0.18;
  const items = order.items || [];
  const currency = order.currency || 'RWF';
  const formatMoney = (value) => `${currency} ${Number(value || 0).toLocaleString()}`;
  const rows = items.map((it) => {
    const name = it.name || it.product?.name || 'Item';
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const unitPrice = Number(it.price ?? it.unitPrice ?? 0) || 0;
    const lineSubtotal = unitPrice * qty;
    const lineTax = Number((lineSubtotal * TAX_RATE).toFixed(2));
    const lineTotal = Number((lineSubtotal + lineTax).toFixed(2));
    return { name, qty, unitPrice, lineTax, lineTotal };
  });
  const subtotal = rows.reduce((sum, row) => sum + Number(row.unitPrice) * Number(row.qty), 0);
  const tax = Number((subtotal * TAX_RATE).toFixed(2));
  const total = Number((subtotal + tax).toFixed(2));
  const html = `
    <html><head><title>Receipt — Order ${order._id || order.id}</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;padding:24px;max-width:520px;margin:0 auto;color:#222}
        .header{display:flex;align-items:center;gap:16px;margin-bottom:18px}
        .logo{width:80px;object-fit:contain}
        .company{font-size:20px;font-weight:700;margin:0}
        .meta{color:#555;font-size:12px;line-height:1.5}
        .muted{color:#666;font-size:12px}
        table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}
        td,th{padding:8px;border-bottom:1px solid #eee;text-align:left}
        th.right,td.right{text-align:right}
        .total{margin-top:16px;padding-top:10px;border-top:2px solid #ddd;display:flex;justify-content:space-between;font-weight:700;font-size:15px}
        .foot{margin-top:18px;text-align:center;font-size:11px;color:#888}
      </style>
    </head><body>
      <div class="header">
        <img class="logo" src="/Quick.png" alt="QUICK COLLECT" />
        <div>
          <div class="company">QUICK COLLECT</div>
          <div class="meta">TIN: 100123456</div>
        </div>
      </div>
      <div class="muted">Pickup Receipt — Order #${String(order._id || order.id).slice(-8)}</div>
      <div class="muted">${order.createdAt ? new Date(order.createdAt).toLocaleString() : ''}</div>
      <div class="muted">Customer: ${order.user?.name || 'Guest'}${order.user?.email ? ` · ${order.user.email}` : ''}</div>
      <table>
        <thead><tr><th>Item</th><th class="right">Qty</th><th class="right">Unit</th><th class="right">VAT 18%</th><th class="right">Total</th></tr></thead>
        <tbody>
          ${rows.map((row) => `<tr><td>${row.name}</td><td class="right">${row.qty}</td><td class="right">${formatMoney(row.unitPrice)}</td><td class="right">${formatMoney(row.lineTax)}</td><td class="right">${formatMoney(row.lineTotal)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="total"><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div>
      <div class="total" style="font-weight:500"><span>VAT 18%</span><span>${formatMoney(tax)}</span></div>
      <div class="total" style="font-size:16px"><span>Total (incl. VAT)</span><span>${formatMoney(total)}</span></div>
      <div class="foot">Collected at counter · Thank you for shopping with us</div>
    </body></html>`;
  const w = window.open('', '_blank', 'width=520,height=700');
  if (!w) return showToast('Pop-up blocked — allow pop-ups to print receipts.', 'error');
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch (e) {} }, 400);
}

function printShiftSummary({ cashierName, orders, methodTotals, total, revenue }) {
  const rows = orders || [];
  const currency = 'RWF';
  const formatMoney = (value) => `${currency} ${Number(value || 0).toLocaleString()}`;
  const html = `
    <html><head><title>Shift Summary — ${new Date().toLocaleDateString()}</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#222;background:#fff}
        .header{display:flex;align-items:center;gap:16px;margin-bottom:20px}
        .logo{width:90px;object-fit:contain}
        .company{font-size:20px;font-weight:700;margin:0}
        .meta{color:#555;font-size:12px;line-height:1.5}
        .summary{display:flex;flex-wrap:wrap;gap:18px;margin-top:18px}
        .summary div{font-size:13px;background:#f8fafc;padding:12px;border-radius:8px;min-width:130px}
        .summary b{display:block;font-size:18px;margin-top:6px;color:#111}
        table{width:100%;border-collapse:collapse;margin-top:22px;font-size:12px}
        td,th{padding:10px 10px;border-bottom:1px solid #eee;text-align:left}
        th{background:#f9fafb;color:#111}
      </style>
    </head><body>
      <div class="header">
        <img class="logo" src="/Quick.png" alt="QUICK COLLECT" />
        <div>
          <div class="company">QUICK COLLECT — Shift Summary</div>
          <div class="meta">TIN: 100123456</div>
          <div class="meta">Cashier: ${cashierName || '—'} · ${new Date().toLocaleString()}</div>
        </div>
      </div>
      <div class="summary">
        <div>Orders Collected<b>${total}</b></div>
        <div>Total Revenue<b>${formatMoney(revenue)}</b></div>
        ${Object.entries(methodTotals || {}).map(([k, v]) => `<div>${(METHOD_META[k] || METHOD_META.other).label}<b>${formatMoney(v)}</b></div>`).join('')}
      </div>
      <table>
        <thead><tr><th>Order</th><th>Customer</th><th>Method</th><th>Amount</th><th>Time</th></tr></thead>
        <tbody>
          ${rows.map((o) => `<tr><td>#${String(o._id || o.id).slice(-6)}</td><td>${o.user?.name || 'Guest'}</td><td>${(METHOD_META[normalizeMethod(o.paymentMethod)] || METHOD_META.other).label}</td><td>${formatMoney(o.totalAmount || 0)}</td><td>${o.qrScannedAt ? new Date(o.qrScannedAt).toLocaleTimeString() : ''}</td></tr>`).join('')}
        </tbody>
      </table>
    </body></html>`;
  const w = window.open('', '_blank');
  if (!w) return showToast('Pop-up blocked', 'error');
  w.document.write(html); w.document.close(); w.focus();
  setTimeout(() => { try { w.print(); } catch (e) {} }, 400);
}

function exportShiftCSV(orders = []) {
  const rows = (orders || []).map((o) => ({
    order: o._id || o.id, customer: o.user?.name || "Guest", email: o.user?.email || "",
    method: (METHOD_META[normalizeMethod(o.paymentMethod)] || METHOD_META.other).label,
    amount: o.totalAmount || 0, collectedAt: o.qrScannedAt ? new Date(o.qrScannedAt).toLocaleString() : "",
  }));
  const csv = arrayToCSV(rows, ["order", "customer", "email", "method", "amount", "collectedAt"]);
  downloadCSV(`shift-summary-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}

// ─────────────────────────────────────────────────────────────
// SIDEBAR NAV
// ─────────────────────────────────────────────────────────────
function buildNav(pickupCount, readyCount) {
  return [
    { section: "Overview", items: [{ id: "overview", icon: <FiHome />, label: "Dashboard" }] },
    { section: "Counter", items: [
      { id: "scan", icon: <FiCamera />, label: "Scan & Collect" },
      { id: "pickup", icon: <FiPackage />, label: "Pickup Queue", badge: pickupCount || undefined },
    ] },
    { section: "Records", items: [
      { id: "history", icon: <FiClock />, label: "Collection History" },
      { id: "customers", icon: <FiUsers />, label: "Customer Lookup" },
    ] },
    { section: "Reports", items: [
      { id: "shift", icon: <FiBarChart2 />, label: "Shift Summary" },
    ] },
  ];
}

// ─────────────────────────────────────────────────────────────
// DATA LOADER
// ─────────────────────────────────────────────────────────────
function CashierLoader({ children }) {
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const [pickupOrders, setPickupOrders] = useState([]);
  const [pickupLoading, setPickupLoading] = useState(true);
  const [todayOrders, setTodayOrders] = useState([]);
  const [todayLoading, setTodayLoading] = useState(true);
  const [todayTruncated, setTodayTruncated] = useState(false);

  const fetchPickup = useCallback(async () => {
    setPickupLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/orders/pickup`, { headers: authHeaders(token) });
      const body = await safeParseResponse(res);
      if (!res.ok) { showToast(body.message || body._text || "Failed to load pickup orders.", "error"); setPickupOrders([]); }
      else setPickupOrders(body.orders || []);
    } catch { showToast("Network error loading pickup orders.", "error"); setPickupOrders([]); }
    finally { setPickupLoading(false); }
  }, [token]);

  const fetchToday = useCallback(async () => {
    setTodayLoading(true);
    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      const params = new URLSearchParams({ page: "1", limit: "200", from: todayStr, to: todayStr });
      const res = await fetch(`${API_BASE}/api/orders/collections?${params}`, { headers: authHeaders(token) });
      const body = await safeParseResponse(res);
      if (!res.ok) { showToast(body.message || body._text || "Failed to load today's collections.", "error"); setTodayOrders([]); }
      else {
        setTodayOrders(body.results || []);
        setTodayTruncated((body.total || 0) > (body.results || []).length);
      }
    } catch { showToast("Network error loading shift data.", "error"); setTodayOrders([]); }
    finally { setTodayLoading(false); }
  }, [token]);

  useEffect(() => { fetchPickup(); fetchToday(); }, [fetchPickup, fetchToday]);

  return children({
    token, pickupOrders, pickupLoading, refreshPickup: fetchPickup,
    todayOrders, todayLoading, todayTruncated, refreshToday: fetchToday,
  });
}

// ─────────────────────────────────────────────────────────────
// SHARED: Order details modal (used by Pickup + History)
// ─────────────────────────────────────────────────────────────
function OrderDetailsModal({ order, onClose, onDownload, downloadingId, onCollect }) {
  return (
    <Modal open={!!order} onClose={onClose} title={order ? `Order #${String(order._id || order.id).slice(-6)}` : ""} wide
      footer={<>
        <Btn size="sm" onClick={() => printReceipt(order)}><FiPrinter size={12} /> Print Receipt</Btn>
        <Btn size="sm" onClick={() => onDownload(order._id || order.id)} disabled={downloadingId === (order?._id || order?.id)}>
          <FiDownload size={12} /> {downloadingId === (order?._id || order?.id) ? "Downloading…" : "Download PDF"}
        </Btn>
        {onCollect && order && order.status !== "collected" && (
          <Btn size="sm" variant="primary" onClick={() => onCollect(order._id || order.id)}><FiCheck size={12} /> Mark Collected</Btn>
        )}
        <Btn size="sm" onClick={onClose}>Close</Btn>
      </>}>
      {order && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3 text-sm">
            <div><span className="text-[var(--txt3)]">Customer</span><div className="font-medium mt-1">{order.user?.name || "Guest"}</div></div>
            <div><span className="text-[var(--txt3)]">Contact</span><div className="font-medium mt-1">{order.user?.email || order.user?.phone || "—"}</div></div>
            <div><span className="text-[var(--txt3)]">Status</span><div className="mt-1"><Badge status={order.status} /></div></div>
            <div><span className="text-[var(--txt3)]">Payment</span><div className="mt-1"><MethodBadge method={order.paymentMethod} /></div></div>
            <div><span className="text-[var(--txt3)]">Amount</span><div className="font-medium mt-1">RWF {Number(order.totalAmount || 0).toLocaleString()}</div></div>
            <div><span className="text-[var(--txt3)]">Placed</span><div className="font-medium mt-1">{order.createdAt ? new Date(order.createdAt).toLocaleString() : "—"}</div></div>
            <div><span className="text-[var(--txt3)]">Notes</span><div className="font-medium mt-1">{order.notes || order.comment || 'No notes provided.'}</div></div>
            {order.qrScannedAt && (
              <div><span className="text-[var(--txt3)]">Collected</span><div className="font-medium mt-1">{new Date(order.qrScannedAt).toLocaleString()}</div></div>
            )}
          </div>
          <div className="text-sm font-semibold mb-3">Items</div>
          <div className="grid gap-3">
            {(order.items || []).map((item, idx) => (
              <div key={idx} className="flex items-center gap-3 p-3 rounded-xl border" style={{ borderColor: "var(--brd)" }}>
                <img src={getOrderItemImage(item)} alt={item.name || "Product"} className="w-14 h-14 object-cover rounded" />
                <div className="flex-1">
                  <div className="font-medium">{item.name || item.product?.name || "Unnamed product"}</div>
                  <div className="text-xs text-[var(--txt3)]">Qty {item.qty || 1} × RWF {Number(item.price || 0).toLocaleString()}</div>
                </div>
                <div className="font-semibold text-sm">RWF {(((item.qty || 1) * (item.price || 0)) || 0).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────
// OVERVIEW
// ─────────────────────────────────────────────────────────────
function PageOverview({ setPage, pickupOrders, pickupLoading, todayOrders, todayLoading }) {
  const now = new Date();
  const hour = now.getHours();
  let greet = "Welcome Back";
  if (hour >= 5 && hour <= 11) greet = "Good Morning";
  else if (hour >= 12 && hour <= 16) greet = "Good Afternoon";
  else if (hour >= 17 && hour <= 20) greet = "Good Evening";
  const dateStr = now.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });

  const ready = (pickupOrders || []).filter((o) => o.status === "ready").length;
  const preparing = (pickupOrders || []).filter((o) => o.status === "preparing").length;
  const collectedToday = (todayOrders || []).length;
  const revenueToday = (todayOrders || []).reduce((s, o) => s + (o.totalAmount || 0), 0);

  const methodTotals = useMemo(() => {
    const totals = {};
    (todayOrders || []).forEach((o) => {
      const m = normalizeMethod(o.paymentMethod);
      totals[m] = (totals[m] || 0) + (o.totalAmount || 0);
    });
    return totals;
  }, [todayOrders]);

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <div className="text-lg font-medium">{greet}</div>
          <div className="text-xs vc-txt3 mt-1">{dateStr} · QuickCollect Counter</div>
        </div>
        <Btn size="sm" variant="primary" onClick={() => setPage("scan")}><FiCamera size={13} />Scan a Customer</Btn>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5">
        <StatCard label="Awaiting Pickup" value={pickupLoading ? "…" : (pickupOrders || []).length || "No data"} color="purple" icon={<FiPackage />} />
        <StatCard label="Ready Now" value={pickupLoading ? "…" : ready || "No data"} color="teal" icon={<FiCheck />} />
        <StatCard label="Still Preparing" value={pickupLoading ? "…" : preparing || "No data"} color="amber" icon={<FiClock />} />
        <StatCard label="Collected Today" value={todayLoading ? "…" : collectedToday || "No data"} color="green" icon={<FiClipboard />} />
        <StatCard label="Revenue Today" value={todayLoading ? "…" : (revenueToday ? `RWF ${revenueToday.toLocaleString()}` : "No data")} color="blue" icon={<FiDollarSign />} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {[
          { label: "Scan & Collect", icon: <FiCamera />, page: "scan" },
          { label: "Pickup Queue", icon: <FiPackage />, page: "pickup" },
          { label: "Collection History", icon: <FiClock />, page: "history" },
          { label: "Shift Summary", icon: <FiBarChart2 />, page: "shift" },
        ].map(({ label, icon, page }) => (
          <button key={label} onClick={() => setPage(page)} className="vc-tile">
            <div className="vc-tile-icon" style={{ color: COLORS.amber.solid }}>{icon}</div>
            <span className="vc-tile-label">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Panel title="Pickup Queue Snapshot" icon={<FiPackage />} action="View queue" onAction={() => setPage("pickup")}>
          {pickupLoading ? (
            <div className="p-4 vc-txt3">Loading…</div>
          ) : (pickupOrders || []).length === 0 ? (
            <div className="p-4 vc-txt3">Nothing waiting for pickup right now.</div>
          ) : (
            <DataTable
              columns={[
                { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
                { key: "customer", label: "Customer" },
                { key: "status", label: "Status", render: (v) => <Badge status={v} /> },
              ]}
              rows={pickupOrders.slice(0, 5).map((o) => ({ id: o._id || o.id, customer: o.user?.name || "Guest", status: o.status }))}
            />
          )}
        </Panel>

        <Panel title="Payments Collected Today" icon={<FiActivity />}>
          {todayLoading ? (
            <div className="p-4 vc-txt3">Loading…</div>
          ) : Object.keys(methodTotals).length === 0 ? (
            <div className="p-4 vc-txt3">No collections recorded yet today.</div>
          ) : (
            <div className="grid gap-3 p-1">
              {Object.entries(methodTotals).map(([k, v]) => {
                const meta = METHOD_META[k] || METHOD_META.other;
                const c = COLORS[meta.color];
                return (
                  <div key={k} className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2" style={{ color: c.txt }}>{meta.icon} {meta.label}</span>
                    <strong>RWF {Number(v).toLocaleString()}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <div className="bg-white border rounded-2xl p-5 text-sm mt-4 leading-relaxed" style={{ borderColor: "var(--brd)", background: "var(--bg2)" }}>
        Orders move from <span style={{ color: COLORS.amber.solid, fontWeight: 500 }}>preparing</span> to{" "}
        <span style={{ color: COLORS.teal.solid, fontWeight: 500 }}>ready</span> once the storekeeper finishes packing.
        Scan the customer's QR code, or look them up manually, to confirm the handover and mark the order{" "}
        <span style={{ color: COLORS.green.solid, fontWeight: 500 }}>collected</span>. Each paid order generates exactly
        one QR code, so a scan can only be used once.
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// SCAN & COLLECT
// ─────────────────────────────────────────────────────────────
function PageScan({ token, onCollected }) {
  const videoRef = useRef(null);
  const [scanning, setScanning] = useState(false);
  const [qrInput, setQrInput] = useState("");
  const [scanResult, setScanResult] = useState(null); // { type: 'success'|'error'|'preview', text?, order? }
  const [recentScans, setRecentScans] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => stopScanner(), []);

  const submitScan = async (code) => {
    const value = (code || "").trim();
    if (!value) { setScanResult({ type: "error", text: "Enter or scan a QR code first." }); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/orders/scan`, {
        method: "POST", headers: authHeaders(token, true), body: JSON.stringify({ qrCode: value }),
      });
      const body = await safeParseResponse(res);
      if (!res.ok) {
        setScanResult({ type: "error", text: body.message || body._text || "Scan failed." });
        showToast(body.message || "Scan failed.", "error");
        return;
      }
      setScanResult({ type: "success", text: body.message || "Order collected.", order: body.order });
      showToast(body.message || "Order collected.", "success");
      setRecentScans((prev) => [{ id: body.order?._id || Date.now(), customer: body.order?.user?.name || "Guest", amount: body.order?.totalAmount || 0, time: new Date() }, ...prev].slice(0, 6));
      setQrInput("");
      onCollected();
    } catch {
      setScanResult({ type: "error", text: "Network error during scan." });
      showToast("Network error during scan.", "error");
    } finally { setBusy(false); }
  };

  const previewScan = async (code) => {
    const value = (code || "").trim();
    if (!value) { setScanResult({ type: "error", text: "Enter or scan a QR code first." }); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/orders/scan/preview`, {
        method: "POST", headers: authHeaders(token, true), body: JSON.stringify({ qrCode: value }),
      });
      const body = await safeParseResponse(res);
      if (!res.ok) {
        setScanResult({ type: "error", text: body.message || body._text || "Preview failed." });
        showToast(body.message || "Preview failed.", "error");
        return;
      }
      setScanResult({ type: "preview", order: body.order });
    } catch {
      setScanResult({ type: "error", text: "Network error during preview." });
      showToast("Network error during preview.", "error");
    } finally { setBusy(false); }
  };

  const toggleCamera = async () => {
    if (scanning) { stopScanner(); setScanning(false); return; }
    try {
      await startScanner(videoRef.current, (data) => { setQrInput(data); previewScan(data); });
      setScanning(true);
    } catch (err) { showToast(err.message || "Camera access denied.", "error"); }
  };

  return (
    <div>
      <div className="text-lg font-medium mb-4">Scan & Collect</div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Camera Scanner" icon={<FiCamera />}>
          <div className="relative bg-black aspect-video flex items-center justify-center rounded-xl overflow-hidden mb-3">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            {!scanning && <div className="absolute inset-0 flex items-center justify-center text-sm" style={{ color: "#999" }}>Camera is off</div>}
          </div>
          <Btn variant={scanning ? "danger" : "primary"} style={{ width: "100%", justifyContent: "center" }} onClick={toggleCamera}>
            {scanning ? "Stop camera" : "Start camera scan"}
          </Btn>
        </Panel>

        <Panel title="Manual Lookup" icon={<MdQrCode2 />}>
          <FormGroup label="QR token or order code">
            <Input value={qrInput} onChange={(e) => setQrInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && previewScan(qrInput)}
              placeholder="Paste or type the code" style={{ fontFamily: "monospace" }} />
          </FormGroup>
          <div className="flex flex-wrap gap-2 mt-3">
            <Btn variant="primary" disabled={!qrInput || busy} onClick={() => previewScan(qrInput)}><FiEye size={12} /> Preview Order</Btn>
            <Btn disabled={!qrInput} onClick={() => setQrInput("")}>Clear</Btn>
          </div>
          <div className="text-xs text-[var(--txt3)] mt-3">
            Preview shows the order before you commit — use it to confirm items and amount with the customer, then confirm collection.
          </div>
        </Panel>
      </div>

      {scanResult?.type === "preview" && scanResult.order && (
        <Panel title="Order Preview" icon={<FiPackage />} style={{ marginTop: 16 }}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3 text-sm">
            <div><span className="text-[var(--txt3)]">Customer</span><div className="font-medium mt-1">{scanResult.order.user?.name || "Guest"}{scanResult.order.user?.email ? ` · ${scanResult.order.user.email}` : ""}</div></div>
            <div><span className="text-[var(--txt3)]">Status</span><div className="mt-1"><Badge status={scanResult.order.status} /></div></div>
          </div>
          <div className="grid gap-2 mb-3">
            {(scanResult.order.items || []).map((it, idx) => (
              <div key={idx} className="flex items-center justify-between text-sm p-2 rounded-lg" style={{ background: "var(--bg3)" }}>
                <span>{it.name} × {it.qty}</span>
                <span className="font-medium">RWF {Number((it.price || 0) * (it.qty || 1)).toLocaleString()}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-[var(--txt3)]">Total</span>
            <span className="text-lg font-semibold">RWF {Number(scanResult.order.totalAmount || 0).toLocaleString()}</span>
          </div>
          <div className="flex gap-2">
            <Btn variant="primary" disabled={busy} onClick={() => submitScan(scanResult.order.qrCode || qrInput)}><FiCheck size={12} /> Confirm & Collect</Btn>
            <Btn onClick={() => setScanResult(null)}>Cancel</Btn>
          </div>
        </Panel>
      )}

      {scanResult && scanResult.type !== "preview" && (
        <div className="text-sm px-4 py-3 rounded-xl mt-4" style={{
          background: scanResult.type === "error" ? COLORS.red.bg : COLORS.green.bg,
          color: scanResult.type === "error" ? COLORS.red.txt : COLORS.green.txt,
          border: `1px solid ${scanResult.type === "error" ? COLORS.red.solid : COLORS.green.solid}22`,
        }}>
          {scanResult.type === "success" && <FiCheck style={{ display: "inline", marginRight: 6 }} />}
          {scanResult.type === "error" && <FiAlertTriangle style={{ display: "inline", marginRight: 6 }} />}
          {scanResult.text}
          {scanResult.type === "success" && scanResult.order && (
            <Btn size="sm" style={{ marginLeft: 10 }} onClick={() => printReceipt(scanResult.order)}><FiPrinter size={11} /> Print Receipt</Btn>
          )}
        </div>
      )}

      <Panel title="Recently Collected (this session)" icon={<FiActivity />} style={{ marginTop: 16 }}>
        {recentScans.length === 0 ? (
          <div className="p-4 vc-txt3">Scans you confirm will show up here.</div>
        ) : (
          <DataTable
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "customer", label: "Customer" },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "time", label: "Time", render: (v) => <span style={{ color: "var(--txt3)" }}>{v.toLocaleTimeString()}</span> },
            ]}
            rows={recentScans}
          />
        )}
      </Panel>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// PICKUP QUEUE
// ─────────────────────────────────────────────────────────────
function PagePickup({ token, orders, loading, onRefresh, downloadingId, setDownloadingId }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selected, setSelected] = useState(null);

  const filtered = useMemo(() => (orders || []).filter((o) => {
    const q = search.toLowerCase();
    const id = String(o._id || o.id || "");
    const customer = o.user?.name || "";
    const email = o.user?.email || "";
    const matchSearch = !q || (id + " " + customer + " " + email).toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || o.status === statusFilter;
    return matchSearch && matchStatus;
  }), [search, statusFilter, orders]);

  const counts = {
    paid: (orders || []).filter((o) => o.status === "paid").length,
    preparing: (orders || []).filter((o) => o.status === "preparing").length,
    ready: (orders || []).filter((o) => o.status === "ready").length,
  };

  const markCollected = async (id) => {
    try {
      const res = await fetch(`${API_BASE}/api/orders/${id}/status`, {
        method: "PATCH", headers: authHeaders(token, true), body: JSON.stringify({ status: "collected" }),
      });
      const body = await safeParseResponse(res);
      if (!res.ok) throw new Error(body.message || body._text || "Failed to update order.");
      showToast("Order marked as collected.", "success");
      setSelected(null);
      onRefresh();
    } catch (e) { showToast(e.message || "Failed to update order.", "error"); }
  };

  const downloadInvoice = async (orderId) => {
    setDownloadingId(orderId);
    try {
      const res = await fetch(`${API_BASE}/api/orders/${orderId}/invoice`, { headers: authHeaders(token) });
      if (!res.ok) { const body = await safeParseResponse(res); showToast(body.message || "Failed to download invoice.", "error"); return; }
      const blob = await res.blob();
      if (blob.type && !blob.type.includes("pdf")) {
        const txt = await blob.text();
        let msg = txt; try { const j = JSON.parse(txt); msg = j.message || j.error || txt; } catch (e) {}
        showToast(msg || "Failed to generate invoice.", "error");
        return;
      }
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `invoice-${orderId}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
      showToast("Invoice downloaded.", "success");
    } catch { showToast("Network error downloading invoice.", "error"); }
    finally { setDownloadingId(null); }
  };

  const rows = filtered.map((o) => ({
    id: o._id || o.id, customer: o.user?.name || "Guest", email: o.user?.email || "",
    items: (o.items || []).length, amount: o.totalAmount || 0, status: o.status, _orig: o,
  }));

  return (
    <div>
      <div className="text-lg font-medium mb-4">Pickup Queue</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <StatCard label="Just Paid" value={counts.paid || "No data"} color="blue" icon={<FiClipboard />} />
        <StatCard label="Preparing" value={counts.preparing || "No data"} color="amber" icon={<FiClock />} />
        <StatCard label="Ready" value={counts.ready || "No data"} color="teal" icon={<FiCheck />} />
      </div>

      <Panel>
        <FilterRow>
          <SearchInput placeholder="Search by customer, email or order #…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select style={{ maxWidth: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Status</option>
            <option value="paid">Just Paid</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
          </Select>
          <Btn size="sm" onClick={onRefresh}><FiRefreshCw size={12} />Refresh</Btn>
        </FilterRow>

        {loading ? (
          <div className="py-10 text-center text-sm text-[var(--txt3)]">Loading pickup queue…</div>
        ) : (
          <DataTable
            emptyLabel="No orders match these filters."
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "customer", label: "Customer", render: (v, r) => (<div><div style={{ fontWeight: 500 }}>{v}</div>{r.email && <div className="text-xs text-[var(--txt3)]">{r.email}</div>}</div>) },
              { key: "items", label: "Items" },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "status", label: "Status", render: (v) => <Badge status={v} /> },
            ]}
            rows={rows}
            onRowAction={(row) => (
              <div style={{ display: "flex", gap: 5 }}>
                <Btn size="sm" onClick={() => setSelected(row._orig)}><FiEye size={12} /></Btn>
                {row.status === "ready" && (
                  <Btn size="sm" variant="primary" onClick={() => markCollected(row.id)}><FiCheck size={12} /> Collect</Btn>
                )}
                <Btn size="sm" onClick={() => downloadInvoice(row.id)} disabled={downloadingId === row.id}><FiDownload size={12} /></Btn>
              </div>
            )}
          />
        )}
      </Panel>

      <OrderDetailsModal
        order={selected ? sanitizeOrder(selected) : null}
        onClose={() => setSelected(null)}
        onDownload={downloadInvoice}
        downloadingId={downloadingId}
        onCollect={markCollected}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// COLLECTION HISTORY
// ─────────────────────────────────────────────────────────────
function PageHistory({ token, downloadingId, setDownloadingId }) {
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState(null);

  const fetchHistory = useCallback(async (p = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), limit: "15" });
      if (query) params.set("q", query);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const res = await fetch(`${API_BASE}/api/orders/collections?${params}`, { headers: authHeaders(token) });
      const body = await safeParseResponse(res);
      if (!res.ok) { showToast(body.message || body._text || "Failed to load history.", "error"); }
      else {
        setResults(body.results || []); setPage(body.page || p);
        setTotalPages(body.totalPages || 1); setTotal(body.total || 0);
      }
    } catch { showToast("Network error loading history.", "error"); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, query, from, to]);

  useEffect(() => { fetchHistory(1); }, [fetchHistory]);

  const downloadInvoice = async (orderId) => {
    setDownloadingId(orderId);
    try {
      const res = await fetch(`${API_BASE}/api/orders/${orderId}/invoice`, { headers: authHeaders(token) });
      if (!res.ok) { const body = await safeParseResponse(res); showToast(body.message || "Failed to download invoice.", "error"); return; }
      const blob = await res.blob();
      if (blob.type && !blob.type.includes("pdf")) { showToast("Failed to generate invoice.", "error"); return; }
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `invoice-${orderId}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
      showToast("Invoice downloaded.", "success");
    } catch { showToast("Network error downloading invoice.", "error"); }
    finally { setDownloadingId(null); }
  };

  const rows = results.map((o) => ({
    id: o._id || o.id, customer: o.user?.name || "Guest", email: o.user?.email || "",
    amount: o.totalAmount || 0, method: o.paymentMethod, status: o.status, collectedAt: o.qrScannedAt, _orig: o,
  }));

  return (
    <div>
      <div className="text-lg font-medium mb-4">Collection History</div>
      <Panel>
        <FilterRow>
          <div className="flex-1 min-w-[180px]">
            <SearchInput placeholder="Order ID or customer" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-[var(--txt3)] font-medium block mb-1">From</label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-[var(--txt3)] font-medium block mb-1">To</label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Btn variant="primary" size="sm" onClick={() => fetchHistory(1)}>Apply</Btn>
        </FilterRow>

        <p className="text-xs text-[var(--txt3)] mb-2">{total} collected order{total === 1 ? "" : "s"} found</p>

        {loading ? (
          <div className="py-10 text-center text-sm text-[var(--txt3)]">Loading history…</div>
        ) : (
          <DataTable
            emptyLabel="No collection history matches these filters."
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "customer", label: "Customer", render: (v, r) => (<div><div style={{ fontWeight: 500 }}>{v}</div>{r.email && <div className="text-xs text-[var(--txt3)]">{r.email}</div>}</div>) },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "method", label: "Payment", render: (v) => <MethodBadge method={v} /> },
              { key: "collectedAt", label: "Collected", render: (v) => v ? <span style={{ color: "var(--txt3)" }}>{new Date(v).toLocaleString()}</span> : "—" },
            ]}
            rows={rows}
            onRowAction={(row) => (
              <div style={{ display: "flex", gap: 5 }}>
                <Btn size="sm" onClick={() => setSelected(row._orig)}><FiEye size={12} /></Btn>
                <Btn size="sm" onClick={() => downloadInvoice(row.id)} disabled={downloadingId === row.id}><FiDownload size={12} /></Btn>
              </div>
            )}
          />
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-3">
            <span className="text-sm text-[var(--txt3)]">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <Btn size="sm" disabled={page <= 1} onClick={() => fetchHistory(page - 1)}><FiChevronLeft size={12} /> Previous</Btn>
              <Btn size="sm" disabled={page >= totalPages} onClick={() => fetchHistory(page + 1)}>Next <FiChevronRight size={12} /></Btn>
            </div>
          </div>
        )}
      </Panel>

      <OrderDetailsModal order={selected ? sanitizeOrder(selected) : null} onClose={() => setSelected(null)} onDownload={downloadInvoice} downloadingId={downloadingId} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// CUSTOMER LOOKUP — helps verify a customer without their QR handy
// ─────────────────────────────────────────────────────────────
function PageCustomers({ token, pickupOrders }) {
  const [query, setQuery] = useState("");
  const [historyResults, setHistoryResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState(null);

  const activeMatches = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return (pickupOrders || []).filter((o) =>
      (o.user?.name || "").toLowerCase().includes(q) || (o.user?.email || "").toLowerCase().includes(q)
    );
  }, [query, pickupOrders]);

  const runSearch = async () => {
    if (!query.trim()) { showToast("Enter a customer name or email.", "error"); return; }
    setSearching(true); setSearched(true);
    try {
      const params = new URLSearchParams({ page: "1", limit: "10", q: query.trim() });
      const res = await fetch(`${API_BASE}/api/orders/collections?${params}`, { headers: authHeaders(token) });
      const body = await safeParseResponse(res);
      if (!res.ok) { showToast(body.message || body._text || "Search failed.", "error"); setHistoryResults([]); }
      else setHistoryResults(body.results || []);
    } catch { showToast("Network error during search.", "error"); setHistoryResults([]); }
    finally { setSearching(false); }
  };

  return (
    <div>
      <div className="text-lg font-medium mb-4">Customer Lookup</div>
      <Panel title="Find a customer" icon={<FiSearch />}>
        <div className="flex gap-2 flex-wrap">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runSearch()}
            placeholder="Customer name or email" style={{ maxWidth: 320 }} />
          <Btn variant="primary" onClick={runSearch} disabled={searching}><FiSearch size={12} /> {searching ? "Searching…" : "Search Past Orders"}</Btn>
        </div>
        <div className="text-xs text-[var(--txt3)] mt-2">
          Use this when a customer doesn't have their QR code — verify their identity and order details before handing anything over.
        </div>
      </Panel>

      <Panel title="Currently in the Pickup Queue" icon={<FiPackage />} style={{ marginTop: 16 }}>
        {!query.trim() ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">Start typing a name or email above to filter the live queue.</div>
        ) : (
          <DataTable
            emptyLabel="No matching customers in the current pickup queue."
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "customer", label: "Customer" },
              { key: "email", label: "Email", render: (v) => <span style={{ color: "var(--txt3)" }}>{v}</span> },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "status", label: "Status", render: (v) => <Badge status={v} /> },
            ]}
            rows={activeMatches.map((o) => ({ id: o._id || o.id, customer: o.user?.name || "Guest", email: o.user?.email || "", amount: o.totalAmount || 0, status: o.status, _orig: o }))}
            onRowAction={(row) => <Btn size="sm" onClick={() => setSelected(row._orig)}><FiEye size={12} /></Btn>}
          />
        )}
      </Panel>

      <Panel title="Past Collections" icon={<FiClock />} style={{ marginTop: 16 }}>
        {!searched ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">Run a search to see this customer's collection history.</div>
        ) : (
          <DataTable
            emptyLabel="No past orders found for this search."
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "collectedAt", label: "Collected", render: (v) => v ? new Date(v).toLocaleString() : "—" },
            ]}
            rows={historyResults.map((o) => ({ id: o._id || o.id, amount: o.totalAmount || 0, collectedAt: o.qrScannedAt, _orig: o }))}
            onRowAction={(row) => <Btn size="sm" onClick={() => setSelected(row._orig)}><FiEye size={12} /></Btn>}
          />
        )}
      </Panel>

      <OrderDetailsModal order={selected ? sanitizeOrder(selected) : null} onClose={() => setSelected(null)} onDownload={() => {}} downloadingId={null} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// SHIFT SUMMARY — reconciliation & end-of-shift reporting
// ─────────────────────────────────────────────────────────────
function PageShift({ user, todayOrders, todayLoading, todayTruncated, onRefresh }) {
  const total = (todayOrders || []).length;
  const revenue = (todayOrders || []).reduce((s, o) => s + (o.totalAmount || 0), 0);
  const avgOrder = total ? Math.round(revenue / total) : 0;

  const methodTotals = useMemo(() => {
    const totals = {};
    (todayOrders || []).forEach((o) => {
      const m = normalizeMethod(o.paymentMethod);
      totals[m] = (totals[m] || 0) + (o.totalAmount || 0);
    });
    return totals;
  }, [todayOrders]);

  const rows = (todayOrders || []).map((o) => ({
    id: o._id || o.id, customer: o.user?.name || "Guest", amount: o.totalAmount || 0,
    method: o.paymentMethod, collectedAt: o.qrScannedAt, _orig: o,
  }));

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div className="text-lg font-medium">Shift Summary</div>
        <div className="flex gap-2">
          <Btn size="sm" onClick={onRefresh}><FiRefreshCw size={12} /> Refresh</Btn>
          <Btn size="sm" onClick={() => exportShiftCSV(todayOrders)} disabled={total === 0}><FiDownload size={12} /> Export CSV</Btn>
          <Btn size="sm" variant="primary" onClick={() => printShiftSummary({ cashierName: user?.name, orders: todayOrders, methodTotals, total, revenue })} disabled={total === 0}>
            <FiPrinter size={12} /> Print Summary
          </Btn>
        </div>
      </div>

      {todayTruncated && (
        <div className="text-xs px-3 py-2 rounded-lg mb-3" style={{ background: COLORS.amber.bg, color: COLORS.amber.txt }}>
          <FiAlertTriangle style={{ display: "inline", marginRight: 6 }} />
          Showing the first 200 collections today — totals below may be incomplete for very high-volume days.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Orders Collected" value={todayLoading ? "…" : total || "No data"} color="blue" icon={<FiClipboard />} />
        <StatCard label="Total Revenue" value={todayLoading ? "…" : (revenue ? `RWF ${revenue.toLocaleString()}` : "No data")} color="green" icon={<FiDollarSign />} />
        <StatCard label="Average Order" value={todayLoading ? "…" : (avgOrder ? `RWF ${avgOrder.toLocaleString()}` : "No data")} color="purple" icon={<FiBarChart2 />} />
        <StatCard label="Cashier" value={user?.name || "—"} color="amber" icon={<FiUsers />} />
      </div>

      <Panel title="Payment Method Breakdown" icon={<FiActivity />}>
        {todayLoading ? (
          <div className="p-4 vc-txt3">Loading…</div>
        ) : Object.keys(methodTotals).length === 0 ? (
          <div className="p-4 vc-txt3">No collections recorded yet today.</div>
        ) : (
          <DataTable
            columns={[
              { key: "method", label: "Method", render: (v) => <MethodBadge method={v} /> },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "share", label: "Share of Total", render: (v) => `${v}%` },
            ]}
            rows={Object.entries(methodTotals).map(([k, v]) => ({ method: k, amount: v, share: revenue ? Math.round((v / revenue) * 100) : 0 }))}
          />
        )}
      </Panel>

      <Panel title="Today's Collections" icon={<FiClock />} style={{ marginTop: 16 }}>
        {todayLoading ? (
          <div className="py-10 text-center text-sm text-[var(--txt3)]">Loading…</div>
        ) : (
          <DataTable
            emptyLabel="Nothing collected yet today."
            columns={[
              { key: "id", label: "Order", render: (v) => <span style={{ color: COLORS.blue.solid, fontWeight: 500 }}>#{String(v).slice(-6)}</span> },
              { key: "customer", label: "Customer" },
              { key: "amount", label: "Amount", render: (v) => `RWF ${Number(v).toLocaleString()}` },
              { key: "method", label: "Payment", render: (v) => <MethodBadge method={v} /> },
              { key: "collectedAt", label: "Time", render: (v) => v ? new Date(v).toLocaleTimeString() : "—" },
            ]}
            rows={rows}
            onRowAction={(row) => <Btn size="sm" onClick={() => printReceipt(sanitizeOrder(row._orig))}><FiPrinter size={12} /></Btn>}
          />
        )}
      </Panel>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ROOT COMPONENT
// ─────────────────────────────────────────────────────────────
export default function CashierDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [page, setPage] = useState("overview");
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [confirmState, setConfirmState] = useState({ open: false, message: "", onConfirm: null });
  const [downloadingId, setDownloadingId] = useState(null);

  const themeVars = dark ? {
    "--bg": "#1a1a18", "--bg2": "#23231f", "--bg3": "#2c2c2a",
    "--txt": "#f1efe8", "--txt2": "#b4b2a9", "--txt3": "#888780",
    "--brd": "rgba(255,255,255,0.09)", "--brd2": "rgba(255,255,255,0.15)",
  } : {
    "--bg": "#f8f8f7", "--bg2": "#ffffff", "--bg3": "#f0efeb",
    "--txt": "#1a1a18", "--txt2": "#5f5e5a", "--txt3": "#888780",
    "--brd": "rgba(0,0,0,0.09)", "--brd2": "rgba(0,0,0,0.15)",
  };

  const pageTitles = {
    overview: "Dashboard", scan: "Scan & Collect", pickup: "Pickup Queue",
    history: "Collection History", customers: "Customer Lookup", shift: "Shift Summary",
  };

  useEffect(() => {
    const confirmHandler = (e) => {
      const d = e.detail || {};
      setConfirmState({ open: true, message: d.message || "Are you sure?", onConfirm: typeof d.onConfirm === "function" ? d.onConfirm : null });
    };
    window.addEventListener("app-confirm", confirmHandler);
    return () => window.removeEventListener("app-confirm", confirmHandler);
  }, []);

  const handleLogout = () => {
    window.dispatchEvent(new CustomEvent("app-confirm", { detail: {
      message: "Sign out — are you sure you want to logout?",
      onConfirm: () => { stopScanner(); try { logout(); navigate("/"); } catch (e) {} },
    } }));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden", fontFamily: "system-ui,sans-serif", fontSize: 14, lineHeight: 1.5, background: "var(--bg)", color: "var(--txt)", ...themeVars }}>

      <Modal open={confirmState.open} onClose={() => setConfirmState({ open: false, message: "", onConfirm: null })} title="Confirm">
        <div style={{ padding: 8 }}>{confirmState.message}</div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Btn size="sm" onClick={() => setConfirmState({ open: false, message: "", onConfirm: null })}>Cancel</Btn>
          <Btn size="sm" variant="primary" onClick={() => { try { confirmState.onConfirm && confirmState.onConfirm(); } catch (e) {} setConfirmState({ open: false, message: "", onConfirm: null }); }}>Confirm</Btn>
        </div>
      </Modal>

      <CashierLoader>
        {({ token, pickupOrders, pickupLoading, refreshPickup, todayOrders, todayLoading, todayTruncated, refreshToday }) => {
          const readyCount = (pickupOrders || []).filter((o) => o.status === "ready").length;
          const NAV = buildNav(pickupOrders.length, readyCount);

          const refreshAll = () => { refreshPickup(); refreshToday(); };

          const PAGES = {
            overview: () => <PageOverview setPage={setPage} pickupOrders={pickupOrders} pickupLoading={pickupLoading} todayOrders={todayOrders} todayLoading={todayLoading} />,
            scan: () => <PageScan token={token} onCollected={refreshAll} />,
            pickup: () => <PagePickup token={token} orders={pickupOrders} loading={pickupLoading} onRefresh={refreshPickup} downloadingId={downloadingId} setDownloadingId={setDownloadingId} />,
            history: () => <PageHistory token={token} downloadingId={downloadingId} setDownloadingId={setDownloadingId} />,
            customers: () => <PageCustomers token={token} pickupOrders={pickupOrders} />,
            shift: () => <PageShift user={user} todayOrders={todayOrders} todayLoading={todayLoading} todayTruncated={todayTruncated} onRefresh={refreshToday} />,
          };

          return (
            <>
              {/* TOP BAR */}
              <div style={{ height: 52, background: "var(--bg2)", borderBottom: "0.5px solid var(--brd)", display: "flex", alignItems: "center", gap: 10, padding: "0 16px", flexShrink: 0, zIndex: 50 }}>
                <button onClick={() => { try { if (window.innerWidth <= 768) setMobileOpen((v) => !v); else setCollapsed((v) => !v); } catch (e) { setCollapsed((v) => !v); } }}
                  style={{ background: "none", border: "none", color: "var(--txt2)", cursor: "pointer", fontSize: 18, padding: 4, display: "flex" }} aria-label="Toggle sidebar">
                  <FiMenu />
                </button>
                <button onClick={() => setMobileOpen((v) => !v)} className="sm:hidden" style={{ background: "none", border: "none", color: "var(--txt2)", cursor: "pointer", fontSize: 18, padding: 6, display: "flex" }} aria-label="Open mobile menu">
                  <FiMoreVertical />
                </button>
                <div style={{ display:'flex', alignItems:'center', gap:12, flex:1, flexWrap:'wrap' }}>
                  <div style={{ fontWeight: 500, fontSize: 15 }}>QuickCollect</div>
                  <div style={{ color: "var(--txt3)", fontWeight: 400, fontSize: 13 }}>— {pageTitles[page]}</div>
                  <div style={{ display:'flex', alignItems:'center', gap:8, border:'1px solid var(--brd)', background:'var(--bg3)', padding:'6px 10px', borderRadius:12, fontSize:12, color:'var(--txt2)' }}>
                    <span style={{ fontWeight:500 }}>Branch:</span>
                    <span>{user?.branch || 'Unknown branch'}</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: COLORS.green.solid }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: COLORS.green.solid }} /> Connected
                </div>
                <button onClick={() => setDark(!dark)} style={{ width: 32, height: 32, borderRadius: 8, border: "0.5px solid var(--brd)", background: "var(--bg2)", color: "var(--txt2)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }} aria-label="Toggle dark mode">
                  {dark ? <FiSun size={16} /> : <FiMoon size={16} />}
                </button>
                <div style={{ cursor: "pointer" }} onClick={() => setPage("shift")} title="Shift summary">
                  <Avatar name={user?.name || "Cashier"} color="amber" />
                </div>
              </div>

              <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

                {/* SIDEBAR */}
                <nav className={`admin-sidebar ${mobileOpen ? "mobile-open" : ""}`} style={{ width: collapsed ? 52 : 220, background: "var(--bg2)", borderRight: "0.5px solid var(--brd)", display: "flex", flexDirection: "column", overflowY: "auto", flexShrink: 0, transition: "width .2s" }} aria-label="Cashier navigation">
                  <div style={{ padding: "14px 16px", borderBottom: "0.5px solid var(--brd)", display: "flex", alignItems: "center", gap: 10, minHeight: 52 }}>
                    <div style={{ width: 28, height: 28, background: COLORS.amber.solid, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#fff", fontSize: 15 }}>
                      <MdQrCode2 />
                    </div>
                    {!collapsed && (
                      <div>
                        <div style={{ fontWeight: 500, fontSize: 13, color: "var(--txt)", whiteSpace: "nowrap" }}>QuickCollect</div>
                        <div style={{ fontSize: 10, color: "var(--txt3)" }}>Cashier</div>
                      </div>
                    )}
                  </div>

                  {NAV.map((section) => (
                    <div key={section.section} style={{ padding: "8px 0" }}>
                      {!collapsed && (
                        <div style={{ fontSize: 10, fontWeight: 500, textTransform: "uppercase", letterSpacing: ".07em", color: "var(--txt3)", padding: "4px 16px 2px" }}>
                          {section.section}
                        </div>
                      )}
                      {section.items.map((item) => {
                        const isActive = page === item.id;
                        return (
                          <button key={item.id} onClick={() => { setPage(item.id); if (mobileOpen) setMobileOpen(false); }} style={{
                            display: "flex", alignItems: "center", gap: 10,
                            padding: collapsed ? "8px 14px" : "7px 16px",
                            cursor: "pointer", color: isActive ? COLORS.amber.solid : "var(--txt2)",
                            fontSize: 13, background: isActive ? COLORS.amber.bg : "none",
                            border: "none", width: "100%", textAlign: "left", fontFamily: "inherit",
                            fontWeight: isActive ? 500 : 400, whiteSpace: "nowrap", overflow: "hidden",
                          }}
                            onMouseEnter={(e) => { if (!isActive) { e.currentTarget.style.background = "var(--bg3)"; e.currentTarget.style.color = "var(--txt)"; } }}
                            onMouseLeave={(e) => { if (!isActive) { e.currentTarget.style.background = "none"; e.currentTarget.style.color = "var(--txt2)"; } }}
                            title={collapsed ? item.label : ""}>
                            <span style={{ fontSize: 16, flexShrink: 0 }}>{item.icon}</span>
                            {!collapsed && <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{item.label}</span>}
                            {!collapsed && item.badge ? (
                              <span style={{ background: COLORS.red.bg, color: COLORS.red.txt, fontSize: 10, fontWeight: 500, padding: "1px 6px", borderRadius: 10 }}>
                                {item.badge}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ))}

                  {!collapsed && (
                    <div style={{ marginTop: "auto", padding: 12, borderTop: "0.5px solid var(--brd)" }}>
                      <div style={{ padding: "0 8px 8px" }}>
                        <p style={{ fontSize: 13, fontWeight: 500, color: "var(--txt)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user?.name}</p>
                        <p style={{ fontSize: 11, color: "var(--txt3)", margin: 0 }}>Cashier</p>
                      </div>
                      <button onClick={() => { handleLogout(); }} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 8px", borderRadius: 8, border: "none", background: "none", color: "var(--txt2)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
                        <FiLogOut size={15} /> Sign out
                      </button>
                    </div>
                  )}
                </nav>

                {mobileOpen && <div className="admin-drawer-overlay" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

                {/* MAIN CONTENT */}
                <main style={{ flex: 1, overflowY: "auto", padding: 20 }}>
                  {PAGES[page] ? PAGES[page]() : PAGES.overview()}
                </main>
              </div>
            </>
          );
        }}
      </CashierLoader>
    </div>
  );
}