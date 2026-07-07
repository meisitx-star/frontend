/**
 * QuickCollect — Storekeeper Dashboard
 * Full React component. Drop into your project and wire up real API calls.
 *
 * Scope: everything a storekeeper owns — products, categories, stock levels,
 * stock movement history, and preparing/fulfilling orders. No access to
 * staff, payments, customers, or system settings (admin-only areas).
 *
 * Dependencies:
 *   npm install react-router-dom react-icons
 *
 * Usage in App.jsx (protected route):
 *   <Route path="/storekeeper/*" element={<StorekeeperDashboard />} />
 */

import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../App";
import { resolveApiBase } from "../lib/apiBase";
import {
  FiHome, FiBox, FiTag, FiDatabase, FiPackage,
  FiPlus, FiEdit2, FiTrash2, FiDownload, FiPrinter,
  FiRefreshCw, FiX, FiCheck, FiAlertTriangle, FiClock,
  FiEye, FiActivity, FiSearch, FiMoon, FiSun, FiMenu,
  FiLogOut, FiArrowUp, FiArrowDown, FiMoreVertical,
  FiShoppingCart, FiClipboard, FiBell, FiBarChart2,
} from "react-icons/fi";
import { showToast } from '../lib/toast';
import { APPROVED_CATEGORY_NAMES } from '../lib/categories';

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE);

// ─────────────────────────────────────────────────────────────
// DESIGN TOKENS (unchanged — matches the rest of the admin suite)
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
    user: o.user ? (typeof o.user === 'object' ? { id: o.user._id || o.user.id, name: o.user.name, email: o.user.email } : o.user) : null,
    items: (o.items || []).map(i => {
      if (!i || typeof i !== 'object') return i;
      return { name: i.name, price: i.price, qty: i.qty, image: i.image, product: i.product };
    }),
    totalAmount: o.totalAmount || o.amount || 0,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    createdAt: o.createdAt,
  };
}

function getOrderItemImage(item) {
  if (!item) return 'https://via.placeholder.com/80';
  return item.image || (item.product && (item.product.image || item.product.img)) || 'https://via.placeholder.com/80';
}

// ─────────────────────────────────────────────────────────────
// UTILITY COMPONENTS (same building blocks used across the suite)
// ─────────────────────────────────────────────────────────────
function Badge({ status }) {
  const map = {
    pending:   { bg:COLORS.amber.bg,  txt:COLORS.amber.txt,  label:"Pending"    },
    paid:      { bg:COLORS.blue.bg,   txt:COLORS.blue.txt,   label:"Paid"       },
    preparing: { bg:COLORS.purple.bg, txt:COLORS.purple.txt, label:"Preparing"  },
    ready:     { bg:COLORS.teal.bg,   txt:COLORS.teal.txt,   label:"Ready"      },
    collected: { bg:COLORS.green.bg,  txt:COLORS.green.txt,  label:"Collected"  },
    cancelled: { bg:COLORS.red.bg,    txt:COLORS.red.txt,    label:"Cancelled"  },
    active:    { bg:COLORS.green.bg,  txt:COLORS.green.txt,  label:"Active"     },
    inactive:  { bg:"#f1efe8",        txt:"#5f5e5a",          label:"Inactive"   },
    low:       { bg:COLORS.coral.bg,  txt:COLORS.coral.txt,  label:"Low Stock"  },
    critical:  { bg:COLORS.red.bg,    txt:COLORS.red.txt,    label:"Critical"   },
    ok:        { bg:COLORS.green.bg,  txt:COLORS.green.txt,  label:"OK"         },
    restock:   { bg:COLORS.green.bg,  txt:COLORS.green.txt,  label:"Restock"    },
    damage:    { bg:COLORS.red.bg,    txt:COLORS.red.txt,    label:"Damage/Loss"},
    return:    { bg:COLORS.blue.bg,   txt:COLORS.blue.txt,   label:"Return"     },
    correction:{ bg:COLORS.amber.bg,  txt:COLORS.amber.txt,  label:"Correction" },
  };
  const s = map[status] || { bg:"#f1efe8", txt:"#5f5e5a", label: status };
  return (<span className="vc-badge" style={{ background: s.bg, color: s.txt }}>{s.label}</span>);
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

function DataTable({ columns, rows, onRowAction }) {
  return (
    <div className="vc-table-wrap">
      <table className="vc-table">
        <thead>
          <tr>
            {columns.map(c => <th key={c.key}>{c.label}</th>)}
            {onRowAction && <th>Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr id={row && row.id ? `sk-row-${row.id}` : undefined} key={row && (row.id || row._id) ? (row.id || row._id) : i}>
              {columns.map(c => <td key={c.key}>{c.render ? c.render(row[c.key], row) : row[c.key]}</td>)}
              {onRowAction && <td>{onRowAction(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Btn({ children, variant = "secondary", size = "md", onClick, style, disabled, type = "button" }) {
  const cls = `vc-btn ${variant === 'primary' ? 'vc-btn-primary' : variant === 'danger' ? 'vc-btn-danger' : 'vc-btn-secondary'}`;
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={cls} style={{ opacity: disabled ? 0.6 : 1, ...style }}
      onMouseEnter={e => !disabled && (e.currentTarget.style.opacity = ".9")}
      onMouseLeave={e => !disabled && (e.currentTarget.style.opacity = "1")}>
      {children}
    </button>
  );
}

function Modal({ open, onClose, title, children, footer }) {
  if (!open) return null;
  return (
    <div className="vc-modal-overlay">
      <div className="vc-modal">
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

function Input({ ...props }) { return (<input className="vc-input" {...props} />); }
function Select({ children, ...props }) { return (<select className="vc-select" {...props}>{children}</select>); }
function Textarea({ ...props }) { return (<textarea className="vc-textarea" {...props} />); }

function StockBar({ stock, threshold }) {
  const pct = Math.min(100, Math.round((stock / Math.max((threshold || 5) * 2, 1)) * 100));
  const t = threshold || 5;
  const barColor = stock <= 0 ? COLORS.red.solid : stock <= t ? COLORS.red.solid : stock <= t * 1.5 ? COLORS.amber.solid : COLORS.green.solid;
  return (
    <div className="vc-stock">
      <span className="count" style={{ color: stock <= t ? COLORS.red.solid : 'var(--txt)' }}>{stock}</span>
      <div className="bar"><div style={{ height: '100%', width: `${pct}%`, background: barColor, borderRadius:3 }} /></div>
    </div>
  );
}

function Avatar({ name, color = "amber", size = 28 }) {
  const c = COLORS[color] || COLORS.amber;
  const initials = (name || "SK").trim().split(" ").slice(0,2).map(w => w[0]).join("").toUpperCase() || "SK";
  return (
    <div style={{ width:size, height:size, borderRadius:"50%", background:c.bg, color:c.txt, display:"flex", alignItems:"center", justifyContent:"center", fontSize:size * 0.38, fontWeight:500, flexShrink:0 }}>{initials}</div>
  );
}

function FilterRow({ children }) { return <div className="flex gap-2 items-center mb-3 flex-wrap">{children}</div>; }
function SearchInput({ placeholder, value, onChange }) { return (<input type="text" value={value} onChange={onChange} placeholder={placeholder} className="vc-input max-w-[220px]" />); }

// ─────────────────────────────────────────────────────────────
// SIDEBAR NAV
// ─────────────────────────────────────────────────────────────
function buildNav(lowStockCount, prepCount) {
  return [
    { section:"Overview", items:[{ id:"overview", icon:<FiHome />, label:"Dashboard" }] },
    { section:"Catalog", items:[
      { id:"products",   icon:<FiBox />,      label:"Products"   },
      { id:"categories", icon:<FiTag />,      label:"Categories" },
      { id:"inventory",  icon:<FiDatabase />, label:"Inventory", badge: lowStockCount || undefined },
    ]},
    { section:"Fulfillment", items:[
      { id:"orders", icon:<FiPackage />, label:"Orders to Prepare", badge: prepCount || undefined },
    ]},
    { section:"Reports", items:[
      { id:"reports", icon:<FiBarChart2 />, label:"Reports" },
    ]},
  ];
}

// ─────────────────────────────────────────────────────────────
// HELPERS: safe fetch parsing + CSV export
// ─────────────────────────────────────────────────────────────
async function safeParseResponse(res) {
  if (!res || !res.headers) return {};
  const ct = res.headers.get('content-type') || '';
  try {
    if (ct.includes('application/json')) return await res.json();
    const txt = await res.text();
    return { _text: txt };
  } catch (e) { return { _text: 'Failed to parse response' }; }
}

function arrayToCSV(rows, cols) {
  if (!rows || rows.length === 0) return '';
  const keys = cols && cols.length ? cols : Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (s.includes(',') || s.includes('\n') || s.includes('"')) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const header = keys.join(',');
  const body = rows.map(r => keys.map(k => esc(r[k])).join(',')).join('\n');
  return header + '\n' + body;
}

function downloadCSV(filename, csvText) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportProducts(products = []) {
  const rows = (products || []).map(p => ({
    id: p._id || p.id || '', name: p.name || '', sku: p.sku || '',
    category: p.category || '', price: p.price || 0, stock: p.stock || 0,
    threshold: p.threshold || 5, status: p.status || '',
  }));
  const csv = arrayToCSV(rows, ['id','name','sku','category','price','stock','threshold','status']);
  downloadCSV(`inventory-${new Date().toISOString().slice(0,10)}.csv`, csv);
}

function exportMovements(movements = []) {
  const rows = (movements || []).map(m => ({
    date: m.date, product: m.product, type: m.type, change: m.change,
    newStock: m.newStock, by: m.by, notes: m.notes || '',
  }));
  const csv = arrayToCSV(rows, ['date','product','type','change','newStock','by','notes']);
  downloadCSV(`stock-movements-${new Date().toISOString().slice(0,10)}.csv`, csv);
}

// ─────────────────────────────────────────────────────────────
// DATA LOADER — products, categories, orders (with live sync)
// ─────────────────────────────────────────────────────────────
function StorekeeperLoader({ children }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const authHeaders = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  const loadAll = async () => {
    try {
      const [pRes, cRes, oRes] = await Promise.all([
        fetch(`${API_BASE}/api/products`).then(r => r.ok ? r.json().catch(() => ({})) : {}).catch(() => ({})),
        fetch(`${API_BASE}/api/categories`).then(r => r.ok ? r.json().catch(() => ({})) : {}).catch(() => ({})),
        fetch(`${API_BASE}/api/orders/storekeeper`, { headers: authHeaders }).then(r => r.ok ? r.json().catch(() => ({})) : {}).catch(() => ({})),
      ]);
      setProducts(pRes.products || []);
      setCategories(cRes.categories || []);
      setOrders(oRes.orders || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); /* eslint-disable-next-line */ }, []);

  useEffect(() => {
    const handler = (e) => {
      if (!e || !e.detail || !e.detail.order) return;
      const updated = e.detail.order;
      setOrders(prev => {
        if (!prev || prev.length === 0) return [updated];
        const id = updated._id || updated.id;
        const idx = prev.findIndex(o => (o._id || o.id) === id);
        if (idx === -1) return [updated, ...prev];
        const copy = [...prev];
        copy[idx] = { ...copy[idx], ...updated };
        return copy;
      });
    };
    window.addEventListener('order-updated', handler);
    return () => window.removeEventListener('order-updated', handler);
  }, []);

  return children({ loading, products, categories, orders, setProducts, setCategories, setOrders, reload: loadAll });
}

// ─────────────────────────────────────────────────────────────
// OVERVIEW
// ─────────────────────────────────────────────────────────────
function PageOverview({ setPage, products = [], orders = [], movements = [] }) {
  const now = new Date();
  const hour = now.getHours();
  let greet = 'Welcome Back';
  if (hour >= 5 && hour <= 11) greet = 'Good Morning';
  else if (hour >= 12 && hour <= 16) greet = 'Good Afternoon';
  else if (hour >= 17 && hour <= 20) greet = 'Good Evening';
  const dateStr = now.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });

  const totalProducts = (products || []).length;
  const outOfStock = (products || []).filter(p => (p.stock || 0) <= 0).length;
  const lowStock = (products || []).filter(p => (p.stock || 0) > 0 && (p.stock || 0) <= (p.threshold || 5)).length;
  const inStock = totalProducts - outOfStock;
  const toPrepare = (orders || []).filter(o => ['paid','preparing'].includes(o.status)).length;
  const readyToday = (orders || []).filter(o => o.status === 'ready').length;
  const movementsToday = (movements || []).filter(m => new Date(m.date).toDateString() === now.toDateString()).length;

  const lowStockList = (products || []).filter(p => (p.stock || 0) <= (p.threshold || 5)).slice(0, 5);
  const prepList = (orders || []).filter(o => ['paid','preparing'].includes(o.status)).slice(0, 5);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="text-lg font-medium">{greet}</div>
          <div className="text-xs vc-txt3 mt-1">{dateStr} · QuickCollect Storekeeper</div>
        </div>
        <div className="flex gap-2">
          <Btn size="sm" onClick={() => exportProducts(products)}><FiDownload size={13} />Export Inventory</Btn>
          <Btn size="sm" variant="primary" onClick={() => setPage("products")}><FiPlus size={13} />Add Product</Btn>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-5">
        <StatCard label="Total Products" value={totalProducts || 'No data'} color="blue" icon={<FiBox />} />
        <StatCard label="In Stock" value={inStock || 'No data'} color="green" icon={<FiCheck />} />
        <StatCard label="Low Stock" value={lowStock || 'No data'} color="amber" icon={<FiAlertTriangle />} />
        <StatCard label="Out of Stock" value={outOfStock || 'No data'} color="red" icon={<FiX />} />
        <StatCard label="Orders to Prepare" value={toPrepare || 'No data'} color="purple" icon={<FiPackage />} />
        <StatCard label="Ready for Pickup" value={readyToday || 'No data'} color="teal" icon={<FiClipboard />} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 mb-5">
        {[
          { label:"Add Product",   icon:<FiPlus />,      page:"products"   },
          { label:"Update Stock",  icon:<FiRefreshCw />, page:"inventory"  },
          { label:"Low Stock",     icon:<FiAlertTriangle />, page:"inventory" },
          { label:"Categories",    icon:<FiTag />,       page:"categories" },
          { label:"Prepare Orders",icon:<FiPackage />,   page:"orders"     },
        ].map(({ label, icon, page }) => (
          <button key={label} onClick={() => setPage(page)} className="vc-tile">
            <div className="vc-tile-icon" style={{ color: COLORS.amber.solid }}>{icon}</div>
            <span className="vc-tile-label">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Panel title="Low Stock Alerts" icon={<FiAlertTriangle />} action="Manage stock" onAction={() => setPage("inventory")}>
          {lowStockList.length === 0 ? (
            <div className="p-4 vc-txt3">All products are above their stock threshold.</div>
          ) : (
            <DataTable
              columns={[
                { key:"name", label:"Product" },
                { key:"stock", label:"Stock", render:(v,r) => <StockBar stock={v} threshold={r.threshold || 5} /> },
                { key:"status", label:"Status", render:(_v,r) => <Badge status={r.stock === 0 ? "critical" : "low"} /> },
              ]}
              rows={lowStockList}
            />
          )}
        </Panel>

        <Panel title="Orders Awaiting Preparation" icon={<FiPackage />} action="View all" onAction={() => setPage("orders")}>
          {prepList.length === 0 ? (
            <div className="p-4 vc-txt3">Nothing waiting to be prepared right now.</div>
          ) : (
            <DataTable
              columns={[
                { key:"id", label:"Order", render:v => <span style={{ color:COLORS.blue.solid, fontWeight:500 }}>#{String(v).slice(0,8)}</span> },
                { key:"customer", label:"Customer" },
                { key:"items", label:"Items" },
                { key:"status", label:"Status", render:v => <Badge status={v} /> },
              ]}
              rows={prepList.map(o => ({ id: o._id || o.id, customer: o.user?.name || o.customer || 'Guest', items: (o.items || []).length, status: o.status }))}
            />
          )}
        </Panel>
      </div>

      <Panel title="Recent Stock Activity" icon={<FiActivity />} style={{ marginTop: 16 }}>
        {movements.length === 0 ? (
          <div className="p-4 vc-txt3">No stock adjustments logged yet this session.</div>
        ) : (
          movements.slice(0, 6).map((m, i) => (
            <div key={i} className="flex gap-2 py-2 border-b text-sm items-center" style={{ borderColor: 'var(--brd)' }}>
              {m.change >= 0 ? <FiArrowUp style={{ color: COLORS.green.solid }} /> : <FiArrowDown style={{ color: COLORS.red.solid }} />}
              <div className="flex-1">
                <span className="text-[var(--txt)]">{m.product}</span>
                {" "}<Badge status={m.type} />
                {" "}<span className="text-[var(--txt3)]">{m.change > 0 ? `+${m.change}` : m.change} → {m.newStock}</span>
              </div>
              <span className="text-[var(--txt3)] text-xs">{new Date(m.date).toLocaleTimeString()}</span>
            </div>
          ))
        )}
      </Panel>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// PRODUCTS
// ─────────────────────────────────────────────────────────────
function PageProducts({ products = [], setProducts, categories = [] }) {
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name:"", category:"", price:"", regularPrice:"", stock:"", sku:"", threshold: "5", status:"active", description:"", image:"", images: [] });
  const [fileUploading, setFileUploading] = useState(false);

  const categoryOptions = categories.length ? categories.map(c => c.name) : APPROVED_CATEGORY_NAMES;

  const filtered = useMemo(() => (products || []).filter(p => {
    const q = search.toLowerCase();
    const matchSearch = (p.name||'').toLowerCase().includes(q) || (p.sku||'').toLowerCase().includes(q);
    const matchCat = catFilter === "all" || (p.category||'').toLowerCase() === (catFilter||'').toLowerCase();
    return matchSearch && matchCat;
  }), [search, catFilter, products]);

  const openAdd = () => { setEditing(null); setForm({ name:"", category: categoryOptions[0] || "", price:"", regularPrice:"", stock:"", sku:"", threshold:"5", status:"active", description:"", image:"", images: [] }); setShowModal(true); };
  const openEdit = (p) => { setEditing(p); setForm({ name:p.name, category:p.category, price:p.price, regularPrice:p.regularPrice ?? p.oldPrice ?? p.price, stock:p.stock, sku:p.sku, threshold: p.threshold ?? 5, status:p.status, description:p.description||'', image: p.image||p.img||'', images: Array.isArray(p.images) && p.images.length > 0 ? p.images.slice(0,4) : (p.image||p.img ? [p.image||p.img] : []) }); setShowModal(true); };

  const fetchProducts = async () => {
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (catFilter && catFilter !== 'all') qs.set('category', catFilter);
      const res = await fetch(`${API_BASE}/api/products?${qs.toString()}`);
      const data = await safeParseResponse(res);
      if (res.ok) setProducts(data.products || []);
      else showToast(data.message || data._text || 'Failed to load products', 'error');
    } catch (e) { /* ignore */ }
  };

  useEffect(() => {
    const t = setTimeout(() => fetchProducts(), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, catFilter]);

  const saveProduct = async () => {
    if (!form.name || !form.name.trim()) return showToast('Product name is required', 'error');
    try {
      const token = localStorage.getItem('token');
      const currentPrice = Number(form.price || 0);
      const regularPrice = Number(form.regularPrice || form.price || 0);
      const res = await fetch(`${API_BASE}/api/products${editing ? '/' + (editing._id || editing.id) : ''}`, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          name: form.name, category: form.category, price: currentPrice, regularPrice,
          stock: Number(form.stock || 0), threshold: Number(form.threshold || 5),
          sku: form.sku, status: form.status, description: form.description,
          image: (form.images?.[0] || form.image || ''), images: form.images || [],
        }),
      });
      const data = await safeParseResponse(res);
      if (!res.ok) throw new Error(data.message || data._text || 'Failed to save product');
      await fetchProducts();
      setShowModal(false);
      showToast(editing ? 'Product updated' : 'Product added', 'success');
    } catch (err) { showToast(err.message || 'Failed to save product', 'error'); }
  };

  const deleteProduct = (row) => {
    window.dispatchEvent(new CustomEvent('app-confirm', { detail: { message: `Delete product "${row.name}"? This cannot be undone.`, onConfirm: async () => {
      try {
        const token = localStorage.getItem('token');
        const id = row._id || row.id;
        const res = await fetch(`${API_BASE}/api/products/${id}`, { method: 'DELETE', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
        if (!res.ok) throw new Error('Failed to delete');
        await fetchProducts();
        showToast('Product deleted', 'success');
      } catch (e) { showToast(e.message || 'Failed to delete', 'error'); }
    } } }));
  };

  const uploadFile = async (file) => {
    if (!file) return null;
    setFileUploading(true);
    try {
      const token = localStorage.getItem('token');
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${API_BASE}/api/uploads`, { method: 'POST', body: fd, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      const data = await safeParseResponse(res);
      if (!res.ok) throw new Error(data.message || data._text || 'Upload failed');
      setForm(f => {
        const images = Array.isArray(f.images) ? [...f.images] : [];
        if (images.length < 4) images.push(data.url);
        return { ...f, image: images[0] || data.url, images };
      });
      return data.url;
    } catch (e) { showToast(e.message || 'Upload failed', 'error'); return null; }
    finally { setFileUploading(false); }
  };

  return (
    <div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
        <div style={{ fontSize:18, fontWeight:500 }}>Product Management</div>
        <div style={{ display:"flex", gap:8 }}>
          <Btn size="sm" onClick={() => exportProducts(products)}><FiDownload size={12} />Export</Btn>
          <Btn size="sm" variant="primary" onClick={openAdd}><FiPlus size={13} />Add Product</Btn>
        </div>
      </div>

      <Panel>
        <FilterRow>
          <SearchInput placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)} />
          <Select style={{ maxWidth:160 }} value={catFilter} onChange={e => setCatFilter(e.target.value)}>
            <option value="all">All Categories</option>
            {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Btn size="sm" onClick={() => fetchProducts()}><FiRefreshCw size={12} />Refresh</Btn>
        </FilterRow>
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">No products found for the selected filters.</div>
        ) : (
          <DataTable
            columns={[
              { key:"name", label:"Product", render:(v,r) => (
                <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                  <div style={{ width:48, height:48, borderRadius:12, overflow:'hidden', background:'#f5f5f5' }}>
                    <img src={r.images?.[0] || r.image || r.img || 'https://via.placeholder.com/80'} alt={v} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                  </div>
                  <div>
                    <div style={{ fontWeight:500 }}>{v}</div>
                    <div style={{ fontSize:11, color:'var(--txt3)' }}>{r.sku}</div>
                  </div>
                </div>
              ) },
              { key:"category", label:"Category" },
              { key:"price", label:"Price", render:(v,r) => {
                const hasRegular = Number(r?.regularPrice || 0) > 0;
                const current = Number(v || 0);
                const regular = Number(r?.regularPrice || current || 0);
                return (
                  <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
                    {hasRegular && regular > current ? <span style={{ color:'var(--txt3)', textDecoration:'line-through', fontSize:12 }}>RWF {regular.toLocaleString()}</span> : null}
                    <span style={{ fontWeight:600, color: hasRegular && regular > current ? '#16a34a' : 'inherit' }}>RWF {current.toLocaleString()}</span>
                  </div>
                );
              } },
              { key:"stock", label:"Stock", render:(v,r) => <StockBar stock={v} threshold={r.threshold || 5} /> },
              { key:"status", label:"Status", render:v => <Badge status={v} /> },
            ]}
            rows={filtered}
            onRowAction={row => (
              <div style={{ display:"flex", gap:5 }}>
                <Btn size="sm" onClick={() => openEdit(row)}><FiEdit2 size={12} /></Btn>
                <Btn size="sm" variant="danger" onClick={() => deleteProduct(row)}><FiTrash2 size={12} /></Btn>
              </div>
            )}
          />
        )}
      </Panel>

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editing ? `Edit: ${editing.name}` : "Add Product"}
        footer={<><Btn size="sm" onClick={() => setShowModal(false)}>Cancel</Btn><Btn size="sm" variant="primary" onClick={saveProduct}>Save Product</Btn></>}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div style={{ gridColumn:"1/-1" }}><FormGroup label="Product Name"><Input value={form.name} onChange={e => setForm({...form,name:e.target.value})} placeholder="Product name" /></FormGroup></div>
          <FormGroup label="Category"><Select value={form.category} onChange={e => setForm({...form,category:e.target.value})}>{categoryOptions.map(c => <option key={c}>{c}</option>)}</Select></FormGroup>
          <FormGroup label="SKU"><Input value={form.sku} onChange={e => setForm({...form,sku:e.target.value})} placeholder="SKU-001" /></FormGroup>
          <FormGroup label="Regular Price (RWF)"><Input type="number" value={form.regularPrice} onChange={e => setForm({...form,regularPrice:e.target.value})} placeholder="0" /></FormGroup>
          <FormGroup label="Sale Price (RWF)"><Input type="number" value={form.price} onChange={e => setForm({...form,price:e.target.value})} placeholder="0" /></FormGroup>
          <FormGroup label="Stock Quantity"><Input type="number" value={form.stock} onChange={e => setForm({...form,stock:e.target.value})} placeholder="0" /></FormGroup>
          <FormGroup label="Low Stock Threshold"><Input type="number" value={form.threshold} onChange={e => setForm({...form,threshold:e.target.value})} placeholder="5" /></FormGroup>
          <div style={{ gridColumn:"1/-1" }}><FormGroup label="Description"><Textarea value={form.description} onChange={e => setForm({...form,description:e.target.value})} placeholder="Product description…" /></FormGroup></div>
          <FormGroup label="Status"><Select value={form.status} onChange={e => setForm({...form,status:e.target.value})}><option value="active">Active</option><option value="inactive">Inactive</option></Select></FormGroup>
          <div style={{ gridColumn:"1/-1" }}>
            <FormGroup label="Product Images (up to 4)">
              <div className="flex flex-col gap-2">
                {(form.images || []).map((imgUrl, idx) => (
                  <div key={idx} className="flex gap-2 items-center">
                    <Input value={imgUrl} onChange={e => { const next = [...(form.images || [])]; next[idx] = e.target.value; setForm({ ...form, images: next, image: next[0] || form.image }); }} placeholder={`Image ${idx + 1} URL`} />
                    <button type="button" className="vc-btn vc-btn-secondary" onClick={() => { const next = [...(form.images || [])]; next.splice(idx, 1); setForm({ ...form, images: next, image: next[0] || form.image }); }}>Remove</button>
                  </div>
                ))}
                {(!form.images || form.images.length < 4) && (
                  <button type="button" className="vc-btn vc-btn-secondary" onClick={() => { const next = [...(form.images || [])]; if (next.length < 4) next.push(''); setForm({ ...form, images: next, image: next[0] || form.image }); }}>Add image slot</button>
                )}
                <div className="text-xs text-[var(--txt3)]">First image is used as the primary display photo.</div>
              </div>
            </FormGroup>
            <FormGroup label="Or Upload Image">
              <input type="file" accept="image/*" onChange={e => { const f = e.target.files[0]; if (f) uploadFile(f); }} />
              {fileUploading && <div style={{ fontSize:12, color:"var(--txt3)", marginTop:6 }}>Uploading…</div>}
            </FormGroup>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// CATEGORIES
// ─────────────────────────────────────────────────────────────
function PageCategories({ categories = [], setCategories }) {
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: '', emoji: '', status: 'active' });
  const [editingId, setEditingId] = useState(null);

  const fetchCategories = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/categories`);
      const body = await safeParseResponse(res);
      if (!res.ok) throw new Error(body.message || body._text || 'Failed to load categories');
      setCategories(body.categories || []);
    } catch (err) {
      console.error('fetchCategories error', err);
      showToast(err.message || 'Failed to load categories', 'error');
    }
  };

  const openAdd = () => { setEditingId(null); setForm({ name: '', emoji: '', status: 'active' }); setShowModal(true); };
  const openEdit = (cat) => { setEditingId(cat._id); setForm({ name: cat.name || '', emoji: cat.emoji || '', status: cat.status || 'active' }); setShowModal(true); };

  const saveCategory = async () => {
    if (!form.name || !form.name.trim()) return showToast('Category name is required', 'error');
    try {
      const token = localStorage.getItem('token');
      const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
      const url = editingId ? `${API_BASE}/api/categories/${editingId}` : `${API_BASE}/api/categories`;
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, { method, headers, body: JSON.stringify({ name: form.name, emoji: form.emoji || '', status: form.status || 'active' }) });
      const body = await safeParseResponse(res);
      if (!res.ok) throw new Error(body.message || body._text || 'Failed to save category');
      setShowModal(false);
      await fetchCategories();
      showToast(editingId ? 'Category updated' : 'Category created', 'success');
    } catch (err) { showToast(err.message || 'Failed to save category', 'error'); }
  };

  const deleteCategory = (id) => {
    window.dispatchEvent(new CustomEvent('app-confirm', { detail: { message: 'Delete this category?', onConfirm: async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_BASE}/api/categories/${id}`, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const body = await safeParseResponse(res);
        if (!res.ok) throw new Error(body.message || body._text || 'Failed to delete category');
        await fetchCategories();
        showToast('Category deleted', 'success');
      } catch (err) { showToast(err.message || 'Failed to delete category', 'error'); }
    } } }));
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontSize: 18, fontWeight: 500 }}>Category Management</div>
        <Btn size="sm" variant="primary" onClick={openAdd}><FiPlus size={13} />Add Category</Btn>
      </div>
      <Panel>
        {categories.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">No categories yet — add one to start organizing products.</div>
        ) : (
          <DataTable
            columns={[
              { key: 'name', label: 'Category', render: v => <span style={{ fontWeight: 500 }}>{v}</span> },
              { key: 'emoji', label: 'Icon' },
              { key: 'products', label: 'Products' },
              { key: 'status', label: 'Status', render: v => <Badge status={v} /> },
            ]}
            rows={categories.map(c => ({ ...c, products: c.products || 0 }))}
            onRowAction={row => (
              <div style={{ display: 'flex', gap: 5 }}>
                <Btn size="sm" onClick={() => openEdit(row)}><FiEdit2 size={12} /></Btn>
                <Btn size="sm" variant="danger" onClick={() => deleteCategory(row._id)}><FiTrash2 size={12} /></Btn>
              </div>
            )}
          />
        )}
      </Panel>
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editingId ? 'Edit Category' : 'Add Category'}
        footer={<><Btn size="sm" onClick={() => setShowModal(false)}>Cancel</Btn><Btn size="sm" variant="primary" onClick={saveCategory}>Save</Btn></>}>
        <div style={{ display: 'grid', gap: 14 }}>
          <FormGroup label="Category Name"><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Electronics" /></FormGroup>
          <FormGroup label="Icon (emoji)"><Input value={form.emoji} onChange={e => setForm({ ...form, emoji: e.target.value })} placeholder="🎮" /></FormGroup>
          <FormGroup label="Status"><Select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></Select></FormGroup>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// INVENTORY — quick inline edits + formal stock-adjustment ledger
// ─────────────────────────────────────────────────────────────
function PageInventory({ products = [], setProducts, movements, setMovements }) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('all'); // all | low | critical | ok
  const [editingRows, setEditingRows] = useState({});
  const [adjustProduct, setAdjustProduct] = useState(null);
  const [adjustType, setAdjustType] = useState('restock');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');

  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const logMovement = async (product, type, change, newStock, notes) => {
    const entry = { product: product.name, type, change, newStock, by: 'You', notes: notes || '', date: new Date().toISOString() };
    setMovements(prev => [entry, ...prev]);
    // best-effort server log; safe to ignore if endpoint doesn't exist
    try {
      await fetch(`${API_BASE}/api/stock-movements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ product: product._id || product.id, type, change, newStock, notes }),
      });
    } catch (e) { /* backend logging optional */ }
  };

  const persistStock = async (product, newStock) => {
    const id = product._id || product.id;
    const res = await fetch(`${API_BASE}/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ stock: Number(newStock) }),
    });
    const data = await safeParseResponse(res);
    if (!res.ok) throw new Error(data.message || data._text || 'Failed to update stock');
    return data;
  };

  const handleQtyChange = (id, val) => {
    setProducts(prev => prev.map(p => (p._id || p.id) === id ? { ...p, stock: val } : p));
    setEditingRows(prev => ({ ...prev, [id]: true }));
  };

  const quickSave = async (product) => {
    try {
      const prevProduct = (products || []).find(p => (p._id||p.id) === (product._id||product.id));
      const oldStock = Number(prevProduct?._originalStock ?? prevProduct?.stock ?? product.stock);
      const newStock = Number(product.stock);
      await persistStock(product, newStock);
      await logMovement(product, 'correction', newStock - oldStock, newStock, 'Quick edit from inventory table');
      setEditingRows(prev => ({ ...prev, [product._id || product.id]: false }));
      showToast('Stock updated', 'success');
    } catch (e) {
      showToast(e.message || 'Failed to update stock', 'error');
    }
  };

  const openAdjust = (product) => { setAdjustProduct(product); setAdjustType('restock'); setAdjustQty(''); setAdjustNotes(''); };

  const computeNewStock = () => {
    if (!adjustProduct) return 0;
    const current = Number(adjustProduct.stock || 0);
    const qty = Number(adjustQty || 0);
    if (adjustType === 'correction') return qty;
    if (adjustType === 'damage') return Math.max(0, current - Math.abs(qty));
    return current + Math.abs(qty); // restock or return
  };

  const saveAdjustment = async () => {
    if (!adjustProduct) return;
    const qty = Number(adjustQty);
    if (Number.isNaN(qty) || (adjustType !== 'correction' && qty <= 0)) {
      return showToast(adjustType === 'correction' ? 'Enter the new stock count' : 'Enter a quantity greater than 0', 'error');
    }
    const newStock = computeNewStock();
    const change = newStock - Number(adjustProduct.stock || 0);
    try {
      await persistStock(adjustProduct, newStock);
      setProducts(prev => prev.map(p => (p._id || p.id) === (adjustProduct._id || adjustProduct.id) ? { ...p, stock: newStock } : p));
      await logMovement(adjustProduct, adjustType, change, newStock, adjustNotes);
      showToast('Stock adjusted', 'success');
      setAdjustProduct(null);
    } catch (e) {
      showToast(e.message || 'Failed to adjust stock', 'error');
    }
  };

  const filtered = useMemo(() => (products || []).filter(p => {
    const q = search.toLowerCase();
    const matchSearch = (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
    const t = p.threshold || 5;
    const level = (p.stock || 0) <= 0 ? 'critical' : (p.stock || 0) <= t ? 'low' : 'ok';
    const matchLevel = levelFilter === 'all' || levelFilter === level;
    return matchSearch && matchLevel;
  }), [search, levelFilter, products]);

  const total = (products || []).length;
  const outOfStock = (products || []).filter(p => (p.stock || 0) <= 0).length;
  const low = (products || []).filter(p => (p.stock || 0) > 0 && (p.stock || 0) <= (p.threshold || 5)).length;
  const inStock = total - outOfStock;

  return (
    <div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
        <div style={{ fontSize:18, fontWeight:500 }}>Inventory Management</div>
        <div style={{ display:"flex", gap:8 }}>
          <Btn size="sm" onClick={() => exportProducts(products)}><FiDownload size={12} />Export Report</Btn>
          <Btn size="sm" onClick={() => exportMovements(movements)}><FiDownload size={12} />Export Movements</Btn>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <StatCard label="Total Products" value={total || 'No data'} color="blue" icon={<FiBox />} />
        <StatCard label="In Stock" value={inStock || 'No data'} color="green" icon={<FiCheck />} />
        <StatCard label="Low Stock" value={low || 'No data'} color="amber" icon={<FiAlertTriangle />} />
        <StatCard label="Out of Stock" value={outOfStock || 'No data'} color="red" icon={<FiX />} />
      </div>

      <Panel title="Stock Levels" icon={<FiDatabase />}>
        <FilterRow>
          <SearchInput placeholder="Search by product or SKU…" value={search} onChange={e => setSearch(e.target.value)} />
          <Select style={{ maxWidth:160 }} value={levelFilter} onChange={e => setLevelFilter(e.target.value)}>
            <option value="all">All Levels</option>
            <option value="low">Low Stock</option>
            <option value="critical">Out of Stock</option>
            <option value="ok">Healthy</option>
          </Select>
        </FilterRow>
        {filtered.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">No products match the selected filters.</div>
        ) : (
          <DataTable
            columns={[
              { key:"name", label:"Product", render:v => <span style={{ fontWeight:500 }}>{v}</span> },
              { key:"sku", label:"SKU", render:v => <span style={{ color:"var(--txt3)" }}>{v}</span> },
              { key:"category", label:"Category" },
              { key:"stock", label:"Stock (quick edit)", render:(v,r) => (
                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                  <input type="number" value={v ?? 0} onChange={e => handleQtyChange(r._id || r.id, e.target.value)}
                    style={{ width:70 }} className="vc-input" />
                  {editingRows[r._id || r.id] && (
                    <Btn size="sm" variant="primary" onClick={() => quickSave(r)}><FiCheck size={12} /></Btn>
                  )}
                </div>
              ) },
              { key:"threshold", label:"Min", render:v => <span style={{ color:"var(--txt3)" }}>{v || 5}</span> },
              { key:"stock_level", label:"Level", render:(_v,r) => <StockBar stock={r.stock || 0} threshold={r.threshold || 5} /> },
            ]}
            rows={filtered}
            onRowAction={row => (
              <Btn size="sm" variant={(row.stock || 0) <= (row.threshold || 5) ? "primary" : "secondary"} onClick={() => openAdjust(row)}>
                {(row.stock || 0) <= (row.threshold || 5) ? "Restock" : "Adjust"}
              </Btn>
            )}
          />
        )}
      </Panel>

      <Panel title="Stock Movement History" icon={<FiActivity />} style={{ marginTop: 16 }}>
        {movements.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">No adjustments logged yet. Restocks, corrections, damages, and returns will appear here.</div>
        ) : (
          <DataTable
            columns={[
              { key:"product", label:"Product" },
              { key:"type", label:"Type", render:v => <Badge status={v} /> },
              { key:"change", label:"Change", render:v => <span style={{ color:v >= 0 ? COLORS.green.solid : COLORS.red.solid, fontWeight:500 }}>{v > 0 ? `+${v}` : v}</span> },
              { key:"newStock", label:"New Stock" },
              { key:"by", label:"By" },
              { key:"notes", label:"Notes", render:v => <span style={{ color:'var(--txt3)' }}>{v || '—'}</span> },
              { key:"date", label:"Date", render:v => <span style={{ color:"var(--txt3)" }}>{new Date(v).toLocaleString()}</span> },
            ]}
            rows={movements}
          />
        )}
      </Panel>

      <Modal open={!!adjustProduct} onClose={() => setAdjustProduct(null)} title={adjustProduct ? `Adjust Stock: ${adjustProduct.name}` : 'Adjust Stock'}
        footer={<><Btn size="sm" onClick={() => setAdjustProduct(null)}>Cancel</Btn><Btn size="sm" variant="primary" onClick={saveAdjustment}>Save Adjustment</Btn></>}>
        {adjustProduct && (
          <div style={{ display:'grid', gap:14 }}>
            <div style={{ fontSize:13, color:'var(--txt3)' }}>Current stock: <strong style={{ color:'var(--txt)' }}>{adjustProduct.stock || 0}</strong></div>
            <FormGroup label="Movement Type">
              <Select value={adjustType} onChange={e => setAdjustType(e.target.value)}>
                <option value="restock">Restock (goods received)</option>
                <option value="return">Customer Return</option>
                <option value="damage">Damage / Loss</option>
                <option value="correction">Manual Correction (set exact count)</option>
              </Select>
            </FormGroup>
            <FormGroup label={adjustType === 'correction' ? 'New Stock Count' : 'Quantity'}>
              <Input type="number" min="0" value={adjustQty} onChange={e => setAdjustQty(e.target.value)} placeholder={adjustType === 'correction' ? 'e.g. 42' : 'e.g. 10'} />
            </FormGroup>
            <FormGroup label="Notes (optional)">
              <Textarea value={adjustNotes} onChange={e => setAdjustNotes(e.target.value)} placeholder="Supplier name, damage reason, reference #, etc." />
            </FormGroup>
            <div style={{ fontSize:13, background:'var(--bg3)', borderRadius:8, padding:'8px 12px' }}>
              Resulting stock: <strong>{Number.isNaN(computeNewStock()) ? '—' : computeNewStock()}</strong>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ORDERS TO PREPARE — fulfillment queue for the storekeeper
// ─────────────────────────────────────────────────────────────
function PageOrders({ orders = [], setOrders }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // active | paid | preparing | ready | all
  const [selected, setSelected] = useState(null);
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const matchesStatus = (o) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'active') return ['paid', 'preparing', 'ready'].includes(o.status);
    return o.status === statusFilter;
  };

  const filtered = useMemo(() => (orders || []).filter(o => {
    const q = search.toLowerCase();
    const id = o._id || o.id || '';
    const customer = o.user?.name || o.customer || '';
    const matchSearch = (id + ' ' + customer).toLowerCase().includes(q);
    return matchSearch && matchesStatus(o);
  }), [search, statusFilter, orders]);

  const rows = useMemo(() => filtered.map(o => ({
    id: o._id || o.id,
    customer: o.user?.name || o.customer || 'Guest',
    items: (o.items || []).length,
    amount: o.totalAmount ?? o.amount ?? 0,
    status: o.status,
    date: o.createdAt ? new Date(o.createdAt).toLocaleString() : '',
  })), [filtered]);

  const updateStatus = async (order, newStatus) => {
    try {
      if (!token) return showToast('Not authenticated', 'error');
      const id = order._id || order.id;
      const res = await fetch(`${API_BASE}/api/orders/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: newStatus }),
      });
      const body = await safeParseResponse(res);
      if (!res.ok) throw new Error(body.message || body._text || 'Update failed');
      const updated = body.order ? sanitizeOrder(body.order) : sanitizeOrder({ ...order, status: newStatus });
      setOrders(prev => (prev || []).map(o => (o._id || o.id) === id ? { ...o, ...updated } : o));
      if (selected && (selected._id || selected.id) === id) setSelected(updated);
      window.dispatchEvent(new CustomEvent('order-updated', { detail: { order: updated } }));
      showToast(`Order marked as ${newStatus}`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update order', 'error');
    }
  };

  const printPickList = (order) => {
    if (!order) return;
    const items = order.items || [];
    const rows = items.map((it) => ({
      name: it.name || it.product?.name || 'Item',
      qty: Number(it.qty ?? it.quantity ?? 1),
    }));
    const html = `
      <html><head><title>Pick List — Order ${order._id || order.id}</title>
        <style>
          body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#222}
          .header{display:flex;align-items:center;gap:16px;margin-bottom:18px}
          .logo{width:90px;object-fit:contain}
          .company{font-size:20px;font-weight:700;margin:0}
          .meta{font-size:12px;color:#555;line-height:1.5}
          table{width:100%;border-collapse:collapse;margin-top:18px;font-size:13px}
          th,td{padding:10px;border:1px solid #e5e7eb;text-align:left}
          th{background:#f8fafc}
          .checkbox{font-size:16px;text-align:center}
        </style>
      </head><body>
        <div class="header">
          <img class="logo" src="/Quick.png" alt="QUICK COLLECT" />
          <div>
            <div class="company">QUICK COLLECT</div>
            <div class="meta">TIN: 100123456</div>
            <div class="meta">Pick List — Order ${order._id || order.id}</div>
          </div>
        </div>
        <div style="font-size:13px;color:#555;margin-bottom:14px;"><strong>Customer:</strong> ${order.user?.name || order.customer || 'Guest'}<br />
          <strong>Status:</strong> ${order.status || 'N/A'}</div>
        <table><thead><tr><th>Item</th><th>Qty</th><th class="checkbox">Picked</th></tr></thead><tbody>
        ${rows.map((row) => `<tr><td>${row.name}</td><td>${row.qty}</td><td class="checkbox">&#9633;</td></tr>`).join('')}
        </tbody></table>
      </body></html>`;
    const w = window.open('', '_blank');
    if (!w) return showToast('Pop-up blocked', 'error');
    w.document.write(html); w.document.close(); w.focus();
    setTimeout(() => { try { w.print(); } catch (e) {} }, 500);
  };

  const counts = {
    active: (orders || []).filter(o => ['paid','preparing','ready'].includes(o.status)).length,
    paid: (orders || []).filter(o => o.status === 'paid').length,
    preparing: (orders || []).filter(o => o.status === 'preparing').length,
    ready: (orders || []).filter(o => o.status === 'ready').length,
  };

  return (
    <div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
        <div style={{ fontSize:18, fontWeight:500 }}>Orders to Prepare</div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <StatCard label="Awaiting Action" value={counts.active || 'No data'} color="purple" icon={<FiPackage />} />
        <StatCard label="Just Paid" value={counts.paid || 'No data'} color="blue" icon={<FiShoppingCart />} />
        <StatCard label="Preparing" value={counts.preparing || 'No data'} color="amber" icon={<FiClock />} />
        <StatCard label="Ready for Pickup" value={counts.ready || 'No data'} color="teal" icon={<FiClipboard />} />
      </div>

      <Panel>
        <FilterRow>
          <SearchInput placeholder="Search by order or customer…" value={search} onChange={e => setSearch(e.target.value)} />
          <Select style={{ maxWidth:180 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="active">Awaiting Action</option>
            <option value="paid">Just Paid</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="all">All Orders</option>
          </Select>
        </FilterRow>
        {rows.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--txt3)]">Nothing here — you're all caught up.</div>
        ) : (
          <DataTable
            columns={[
              { key:"id", label:"Order", render:v => <span style={{ color:COLORS.blue.solid, fontWeight:500 }}>#{String(v).slice(0,8)}</span> },
              { key:"customer", label:"Customer" },
              { key:"items", label:"Items" },
              { key:"amount", label:"Amount", render:v => `RWF ${v.toLocaleString()}` },
              { key:"status", label:"Status", render:v => <Badge status={v} /> },
              { key:"date", label:"Ordered", render:v => <span style={{ color:"var(--txt3)" }}>{v}</span> },
            ]}
            rows={rows}
            onRowAction={row => {
              const orig = (orders || []).find(o => (o._id || o.id) === row.id);
              return (
                <div style={{ display:'flex', gap:5 }}>
                  {row.status === 'paid' && <Btn size="sm" variant="primary" onClick={() => updateStatus(orig, 'preparing')}>Start Prep</Btn>}
                  {row.status === 'preparing' && <Btn size="sm" variant="primary" onClick={() => updateStatus(orig, 'ready')}>Mark Ready</Btn>}
                  <Btn size="sm" onClick={() => setSelected(sanitizeOrder(orig))}><FiEye size={12} /></Btn>
                </div>
              );
            }}
          />
        )}
      </Panel>

      <Modal open={!!selected} onClose={() => setSelected(null)} title={`Order #${selected ? String(selected.id).slice(0,8) : ''} — Pick List`}
        footer={<>
          <Btn size="sm" onClick={() => printPickList(selected)}><FiPrinter size={12} /> Print Pick List</Btn>
          {selected?.status === 'paid' && <Btn size="sm" variant="primary" onClick={() => updateStatus(selected, 'preparing')}>Start Preparing</Btn>}
          {selected?.status === 'preparing' && <Btn size="sm" variant="primary" onClick={() => updateStatus(selected, 'ready')}>Mark Ready</Btn>}
          <Btn size="sm" onClick={() => setSelected(null)}>Close</Btn>
        </>}>
        {selected && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3 text-sm">
              <div><span className="text-[var(--txt3)]">Customer</span><div className="font-medium mt-1">{selected.user?.name || selected.customer || 'Guest'}</div></div>
              <div><span className="text-[var(--txt3)]">Status</span><div className="mt-1"><Badge status={selected.status} /></div></div>
              <div><span className="text-[var(--txt3)]">Amount</span><div className="font-medium mt-1">RWF {Number(selected.totalAmount || 0).toLocaleString()}</div></div>
              <div><span className="text-[var(--txt3)]">Ordered</span><div className="font-medium mt-1">{selected.createdAt ? new Date(selected.createdAt).toLocaleString() : '—'}</div></div>
            </div>
            <div className="text-sm font-semibold mb-3">Items to pick</div>
            <div className="grid gap-3">
              {(selected.items || []).map((item, idx) => (
                <div key={idx} className="flex items-center gap-3 p-3 rounded-xl border" style={{ borderColor: 'var(--brd)' }}>
                  <img src={getOrderItemImage(item)} alt={item.name || 'Product'} className="w-16 h-16 object-cover rounded" />
                  <div className="flex-1">
                    <div className="font-medium">{item.name || item.product?.name || 'Unnamed product'}</div>
                    <div className="text-xs text-[var(--txt3)]">Qty: {item.qty || 1}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function PageReports() {
  const { user } = useAuth();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const authHeaders = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  const fetchReport = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', new Date(fromDate).toISOString());
      if (toDate) params.set('to', new Date(toDate).toISOString());
      const url = `${API_BASE}/api/stock-movements/report?${params.toString()}`;
      const res = await fetch(url, { headers: authHeaders });
      const body = await safeParseResponse(res);
      if (!res.ok) throw new Error(body.message || body._text || 'Failed to fetch report');
      setReport(body);
    } catch (err) {
      setError(err.message || 'Failed to fetch stock report');
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchReport(); }, []);

  const exportReport = () => {
    if (!report || !report.topLowStock) return;
    const rows = report.topLowStock.map((item, index) => ({
      rank: index + 1,
      product: item.name,
      stock: item.stock,
      branch: item.branch || user?.branch || 'Unknown',
    }));
    const csv = arrayToCSV(rows, ['rank', 'product', 'stock', 'branch']);
    downloadCSV(`stock-report-${new Date().toISOString().slice(0,10)}.csv`, csv);
  };

  const totalAdded = report ? report.totalAdded || 0 : 0;
  const totalRemoved = report ? Math.abs(report.totalRemoved || 0) : 0;
  const branchLabel = user?.branch ? `Branch: ${user.branch}` : 'All branches';

  return (
    <div>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16, flexWrap:'wrap', gap:12 }}>
        <div>
          <div style={{ fontSize:18, fontWeight:500 }}>Stock Reports</div>
          <div style={{ fontSize:13, color:'var(--txt3)' }}>{branchLabel}</div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <label style={{ display:'flex', flexDirection:'column', fontSize:12, color:'var(--txt3)' }}>
              From
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="vc-input" style={{ height:32 }} />
            </label>
            <label style={{ display:'flex', flexDirection:'column', fontSize:12, color:'var(--txt3)' }}>
              To
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="vc-input" style={{ height:32 }} />
            </label>
          </div>
          <Btn size="sm" onClick={fetchReport}><FiRefreshCw size={14} /> Refresh</Btn>
          <Btn size="sm" variant="primary" onClick={exportReport} disabled={!report || !report.topLowStock || report.topLowStock.length === 0}>
            <FiDownload size={12} /> Export Low Stock
          </Btn>
        </div>
      </div>

      {loading ? (
        <div>Loading stock report…</div>
      ) : error ? (
        <div style={{ color: 'var(--red, #d64545)' }}>{error}</div>
      ) : !report ? (
        <div className="py-8 text-center text-sm text-[var(--txt3)]">No stock report available.</div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
            <StatCard label="Total Movements" value={report.totalMovements ?? 0} color="blue" icon={<FiActivity />} />
            <StatCard label="Restocked" value={report.types?.restock ?? 0} color="green" icon={<FiArrowUp />} />
            <StatCard label="Removed" value={report.types?.damage ?? 0} color="red" icon={<FiArrowDown />} />
            <StatCard label="Corrections" value={report.types?.correction ?? 0} color="amber" icon={<FiEdit2 />} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Panel title="Volume Summary" icon={<FiClipboard />}>
              <div className="grid gap-3">
                <div style={{ display:'flex', justifyContent:'space-between', gap:12 }}><span>Total Added</span><strong>+{totalAdded}</strong></div>
                <div style={{ display:'flex', justifyContent:'space-between', gap:12 }}><span>Total Removed</span><strong>-{totalRemoved}</strong></div>
                <div style={{ display:'flex', justifyContent:'space-between', gap:12 }}><span>Low Stock Products</span><strong>{report.lowStock ?? 0}</strong></div>
                <div style={{ display:'flex', justifyContent:'space-between', gap:12 }}><span>Out of Stock</span><strong>{report.outOfStock ?? 0}</strong></div>
              </div>
            </Panel>

            <Panel title="Movement Breakdown" icon={<FiBarChart2 />}>
              <div className="grid gap-3">
                {['restock','return','damage','correction'].map(type => (
                  <div key={type} style={{ display:'flex', justifyContent:'space-between', gap:12 }}>
                    <span style={{ textTransform:'capitalize' }}>{type}</span>
                    <strong>{report.types?.[type] ?? 0}</strong>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel title="Low Stock Alerts" icon={<FiBell />}>
              <div style={{ display:'grid', gap:10 }}>
                <div className="text-sm text-[var(--txt3)]">Products currently at or below the low-stock threshold.</div>
                {(!report.topLowStock || report.topLowStock.length === 0) ? (
                  <div className="text-sm text-[var(--txt3)]">No low stock items found.</div>
                ) : (
                  <div className="vc-table-wrap">
                    <table className="vc-table">
                      <thead><tr><th>#</th><th>Product</th><th>Stock</th></tr></thead>
                      <tbody>
                        {report.topLowStock.map((item, index) => (
                          <tr key={item._id || item.id || index}>
                            <td>{index + 1}</td>
                            <td>{item.name}</td>
                            <td>{item.stock}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// ROOT COMPONENT
// ─────────────────────────────────────────────────────────────
export default function StorekeeperDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [page, setPage] = useState("overview");
  const [confirmState, setConfirmState] = useState({ open: false, message: '', onConfirm: null });
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [movements, setMovements] = useState([]);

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
    overview:"Dashboard", products:"Products", categories:"Categories",
    inventory:"Inventory", orders:"Orders to Prepare", reports:"Reports",
  };

  useEffect(() => {
    const nav = (e) => { if (e && e.detail && e.detail.page) setPage(e.detail.page); };
    const confirmHandler = (e) => {
      const d = e.detail || {};
      setConfirmState({ open: true, message: d.message || 'Are you sure?', onConfirm: typeof d.onConfirm === 'function' ? d.onConfirm : null });
    };
    window.addEventListener('navigate', nav);
    window.addEventListener('app-confirm', confirmHandler);
    return () => { window.removeEventListener('navigate', nav); window.removeEventListener('app-confirm', confirmHandler); };
  }, []);

  return (
    <div style={{ display:"flex", flexDirection:"column", height:"100vh", overflow:"hidden", fontFamily:"system-ui,sans-serif", fontSize:14, lineHeight:1.5, background:"var(--bg)", color:"var(--txt)", ...themeVars }}>

      <Modal open={confirmState.open} onClose={() => setConfirmState({ open: false, message: '', onConfirm: null })} title="Confirm">
        <div style={{ padding:8 }}>{confirmState.message}</div>
        <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
          <Btn size="sm" onClick={() => setConfirmState({ open: false, message: '', onConfirm: null })}>Cancel</Btn>
          <Btn size="sm" variant="primary" onClick={() => { try { confirmState.onConfirm && confirmState.onConfirm(); } catch(e){} setConfirmState({ open: false, message: '', onConfirm: null }); }}>Confirm</Btn>
        </div>
      </Modal>

      <StorekeeperLoader>
        {({ loading, products, categories, orders, setProducts, setCategories, setOrders }) => {
          const lowStockCount = (products || []).filter(p => (p.stock || 0) <= (p.threshold || 5)).length;
          const prepCount = (orders || []).filter(o => ['paid','preparing'].includes(o.status)).length;
          const NAV = buildNav(lowStockCount, prepCount);

          const PAGES = {
            overview:   () => <PageOverview setPage={setPage} products={products} orders={orders} movements={movements} />,
            products:   () => <PageProducts products={products} setProducts={setProducts} categories={categories} />,
            categories: () => <PageCategories categories={categories} setCategories={setCategories} />,
            inventory:  () => <PageInventory products={products} setProducts={setProducts} movements={movements} setMovements={setMovements} />,
            orders:     () => <PageOrders orders={orders} setOrders={setOrders} />,
            reports:    () => <PageReports />,
          };

          return (
            <>
              {/* TOP BAR */}
              <div style={{ height:52, background:"var(--bg2)", borderBottom:"0.5px solid var(--brd)", display:"flex", alignItems:"center", gap:10, padding:"0 16px", flexShrink:0, zIndex:50 }}>
                <button onClick={() => { try { if (window.innerWidth <= 768) setMobileOpen(v => !v); else setCollapsed(v => !v); } catch(e) { setCollapsed(v => !v); } }}
                  style={{ background:"none", border:"none", color:"var(--txt2)", cursor:"pointer", fontSize:18, padding:4, display:"flex" }} aria-label="Toggle sidebar">
                  <FiMenu />
                </button>
                <button onClick={() => setMobileOpen(v => !v)} className="sm:hidden" style={{ background:"none", border:"none", color:"var(--txt2)", cursor:"pointer", fontSize:18, padding:6, display:"flex" }} aria-label="Open mobile menu">
                  <FiMoreVertical />
                </button>
                <div style={{ display:'flex', alignItems:'center', gap:12, flex:1, flexWrap:'wrap' }}>
                  <div style={{ fontWeight:500, fontSize:15 }}>QuickCollect</div>
                  <div style={{ color:'var(--txt3)', fontWeight:400, fontSize:13 }}>— {pageTitles[page]}</div>
                  <div style={{ display:'flex', alignItems:'center', gap:8, border:'1px solid var(--brd)', background:'var(--bg3)', padding:'6px 10px', borderRadius:12, fontSize:12, color:'var(--txt2)' }}>
                    <span style={{ fontWeight:500 }}>Branch:</span>
                    <span>{user?.branch || 'Unknown branch'}</span>
                  </div>
                </div>
                <div onClick={() => setSearchOpen(true)} style={{ display:'flex', alignItems:'center', gap:8, background:'var(--bg3)', border:'0.5px solid var(--brd)', borderRadius:8, padding:'5px 10px', fontSize:13, color:'var(--txt2)', cursor:'pointer' }}>
                  <FiSearch size={13} /><span style={{ fontSize:12 }}>Search products, orders…</span>
                </div>

                <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title="Search">
                  <div style={{ display:'grid', gap:10 }}>
                    <FormGroup label="Query">
                      <Input autoFocus value={searchText} onChange={e => setSearchText(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (searchText.trim()) { setPage('products'); setSearchOpen(false); setSearchText(''); } else { showToast('Enter search query', 'error'); } } }}
                        placeholder="Search products, SKUs, orders…" />
                    </FormGroup>
                    <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
                      <Btn size="sm" onClick={() => { setSearchOpen(false); setSearchText(''); }}>Cancel</Btn>
                      <Btn size="sm" variant="primary" onClick={() => { if (searchText.trim()) { setPage('products'); setSearchOpen(false); setSearchText(''); } else { showToast('Enter search query', 'error'); } }}>Search</Btn>
                    </div>
                  </div>
                </Modal>

                <button onClick={() => setDark(!dark)} style={{ width:32, height:32, borderRadius:8, border:"0.5px solid var(--brd)", background:"var(--bg2)", color:"var(--txt2)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }} aria-label="Toggle dark mode">
                  {dark ? <FiSun size={16} /> : <FiMoon size={16} />}
                </button>
                <button onClick={() => setPage("inventory")} style={{ width:32, height:32, borderRadius:8, border:"0.5px solid var(--brd)", background:"var(--bg2)", color:"var(--txt2)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", position:"relative" }} aria-label="Low stock alerts">
                  <FiBell size={16} />
                  {lowStockCount > 0 && <div style={{ position:"absolute", top:5, right:5, width:7, height:7, background:"#e24b4a", borderRadius:"50%", border:`1.5px solid ${dark ? "#23231f" : "#fff"}` }} />}
                </button>
                <div style={{ cursor:'pointer' }}>
                  <Avatar name={user?.name || 'Storekeeper'} color="amber" />
                </div>
              </div>

              <div style={{ display:"flex", flex:1, overflow:"hidden" }}>

                {/* SIDEBAR */}
                <nav className={`admin-sidebar ${mobileOpen ? 'mobile-open' : ''}`} style={{ width: collapsed ? 52 : 220, background:"var(--bg2)", borderRight:"0.5px solid var(--brd)", display:"flex", flexDirection:"column", overflowY:"auto", flexShrink:0, transition:"width .2s" }} aria-label="Storekeeper navigation">
                  <div style={{ padding:"14px 16px", borderBottom:"0.5px solid var(--brd)", display:"flex", alignItems:"center", gap:10, minHeight:52 }}>
                    <div style={{ width:28, height:28, background:COLORS.amber.solid, borderRadius:6, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, color:"#fff", fontSize:15 }}>
                      <FiPackage />
                    </div>
                    {!collapsed && (
                      <div>
                        <div>
                  <div style={{ fontWeight:500, fontSize:13, color:"var(--txt)", whiteSpace:"nowrap" }}>QuickCollect</div>
                  <div style={{ fontSize:10, color:"var(--txt3)" }}>Storekeeper · {user?.branch || 'Unknown branch'}</div>
                </div>
                      </div>
                    )}
                  </div>

                  {NAV.map(section => (
                    <div key={section.section} style={{ padding:"8px 0" }}>
                      {!collapsed && (
                        <div style={{ fontSize:10, fontWeight:500, textTransform:"uppercase", letterSpacing:".07em", color:"var(--txt3)", padding:"4px 16px 2px" }}>
                          {section.section}
                        </div>
                      )}
                      {section.items.map(item => {
                        const isActive = page === item.id;
                        return (
                          <button key={item.id} onClick={() => { setPage(item.id); if (mobileOpen) setMobileOpen(false); }} style={{
                            display:"flex", alignItems:"center", gap:10,
                            padding: collapsed ? "8px 14px" : "7px 16px",
                            cursor:"pointer", color: isActive ? COLORS.amber.solid : "var(--txt2)",
                            fontSize:13, background: isActive ? COLORS.amber.bg : "none",
                            border:"none", width:"100%", textAlign:"left", fontFamily:"inherit",
                            fontWeight: isActive ? 500 : 400, whiteSpace:"nowrap", overflow:"hidden",
                          }}
                            onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = "var(--bg3)"; e.currentTarget.style.color = "var(--txt)"; } }}
                            onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = "none"; e.currentTarget.style.color = "var(--txt2)"; } }}
                            title={collapsed ? item.label : ""}>
                            <span style={{ fontSize:16, flexShrink:0 }}>{item.icon}</span>
                            {!collapsed && <span style={{ flex:1, overflow:"hidden", textOverflow:"ellipsis" }}>{item.label}</span>}
                            {!collapsed && item.badge ? (
                              <span style={{ background:COLORS.red.bg, color:COLORS.red.txt, fontSize:10, fontWeight:500, padding:"1px 6px", borderRadius:10 }}>
                                {item.badge}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ))}

                  {!collapsed && (
                    <div style={{ marginTop:"auto", padding:12, borderTop:"0.5px solid var(--brd)" }}>
                      <button onClick={() => {
                          window.dispatchEvent(new CustomEvent('app-confirm', { detail: {
                            message: 'Sign out — are you sure you want to logout?',
                            onConfirm: () => { try { logout(); navigate('/'); } catch (e) { /* ignore */ } }
                          } }));
                          if (mobileOpen) setMobileOpen(false);
                        }} style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"7px 8px", borderRadius:8, border:"none", background:"none", color:"var(--txt2)", fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>
                        <FiLogOut size={15} /> Sign out
                      </button>
                    </div>
                  )}
                </nav>

                {mobileOpen && <div className="admin-drawer-overlay" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

                {/* MAIN CONTENT */}
                <main style={{ flex:1, overflowY:"auto", padding:20 }}>
                  {loading ? <div>Loading storekeeper data…</div> : (PAGES[page] ? PAGES[page]() : PAGES.overview())}
                </main>
              </div>
            </>
          );
        }}
      </StorekeeperLoader>
    </div>
  );
}