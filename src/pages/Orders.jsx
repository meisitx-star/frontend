import { useEffect, useState, useRef } from 'react';
import { useAuth } from '../App';
import { useNavigate } from 'react-router-dom';
import { Navbar, Footer } from './Layout';
import { showToast } from '../lib/toast';
import { resolveApiBase } from '../lib/apiBase';

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE);

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedLoading, setSelectedLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  const formatCurrency = (value) => `RWF ${Number(value || 0).toLocaleString()}`;
  const formatDate = (value) => {
    if (!value) return 'Unknown date';
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? 'Unknown date' : dt.toLocaleString();
  };

  const getAddressText = (order) => {
    if (!order) return '';
    if (order.address) {
      if (typeof order.address === 'string') return order.address;
      const parts = [order.address.street, order.address.city, order.address.state, order.address.zip].filter(Boolean);
      return parts.join(', ') || order.address || '';
    }
    return order.branch ? `${order.branch} branch pickup` : 'Pickup location';
  };

  const getItemImage = (item) => {
    if (!item) return 'https://via.placeholder.com/80?text=No+Image';
    if (item.image) return item.image;
    if (item.product && typeof item.product === 'object') {
      return item.product.image || item.product.img || item.product.thumbnail || item.product.photo || 'https://via.placeholder.com/80?text=No+Image';
    }
    return 'https://via.placeholder.com/80?text=No+Image';
  };

  const getItemTitle = (item) => {
    if (!item) return 'Untitled item';
    if (item.name) return item.name;
    if (item.product) {
      if (typeof item.product === 'string') return item.product;
      if (typeof item.product === 'object') return item.product.name || item.product.title || (item.product._id ? `Unknown product (ID: ${item.product._id})` : 'Untitled item');
      return `Unknown product (${String(item.product)})`;
    }
    return 'Untitled item';
  };

  const TAX_RATE = 0.18;
  const getQrImageUrl = (order) => {
    // Prefer the full QR payload (JSON) when available so the QR encodes complete order info
    const data = order?.qrPayload || order?.qrCode || order?._id || '';
    return `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(data)}`;
  };

  const selectedSubtotal = selectedOrder ? (selectedOrder.subtotal ?? (selectedOrder.items ? selectedOrder.items.reduce((sum, i) => sum + ((Number(i.qty || i.quantity || 1)) * (Number(i.price || i.unitPrice || 0))), 0) : 0)) : 0;
  const selectedTax = Number((selectedSubtotal * TAX_RATE).toFixed(2));
  const selectedTotal = selectedOrder ? (selectedOrder.totalAmount || selectedOrder.amount || Number((selectedSubtotal + selectedTax).toFixed(2))) : 0;

  const downloadQrCode = async (order) => {
    if (!order) return;
    const data = order.qrCode || order._id;
    if (!data) return showToast('No QR code available for this order', 'error');
    try {
      const url = getQrImageUrl(order);
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to fetch QR code image');
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = `order-${order._id || 'qr'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(href);
      showToast('QR code downloaded', 'success');
    } catch (err) {
      showToast(err.message || 'Could not download QR code', 'error');
    }
  };

  const [editNotes, setEditNotes] = useState('');
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [showInlineEdit, setShowInlineEdit] = useState(false);
  const editTextareaRef = useRef(null);

  function FormGroup({ label, children }) {
    return (<div className="flex flex-col gap-1"><label className="text-sm font-medium text-[var(--txt2)]">{label}</label>{children}</div>);
  }

  // Save notes helper
  async function saveNotes(orderId, notes, { silent } = {}) {
    if (!orderId) return;
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/api/orders/${orderId}/notes`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(token?{ Authorization: `Bearer ${token}` }:{}) }, body: JSON.stringify({ notes }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Failed to update notes');
      setOrders(prev => prev.map(p => p._id === orderId ? { ...p, notes } : p));
      setSelectedOrder(prev => prev && prev._id === orderId ? { ...prev, notes } : prev);
      if (!silent) showToast('Notes updated', 'success');
      return true;
    } catch (err) {
      if (!silent) showToast(err.message || 'Failed to update notes', 'error');
      return false;
    }
  }

  useEffect(() => {
    if (showInlineEdit && editTextareaRef.current) {
      editTextareaRef.current.focus();
    }
  }, [showInlineEdit, editingOrderId]);

  useEffect(() => {
    const fetchOrders = async () => {
      setLoading(true);
      try {
        const token = localStorage.getItem('token');
        if (!token) throw new Error('Please log in to view your orders.');

        const res = await fetch(`${API_BASE}/api/orders/my`, {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });

        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || 'Failed to fetch orders');
        setOrders(body.orders || []);
      } catch (err) {
        setError(err.message || 'Failed to fetch orders');
      } finally {
        setLoading(false);
      }
    };
    if (user) fetchOrders();
  }, [user]);

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading…</div>;
  if (error) return <div className="min-h-screen flex items-center justify-center">Error: {error}</div>;

  return (
    <div className="min-h-screen">
      <Navbar />
      <div className="p-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold mb-4">My Orders</h2>

          {orders.length === 0 && <div className="p-4 border rounded text-sm text-gray-500">You have no orders yet.</div>}

          <div className="space-y-4 mt-4">
            {orders.map((o) => {
              const expanded = selectedOrder && (selectedOrder._id === o._id);
              return (
                <div key={o._id} className={`p-4 border rounded bg-white shadow-sm ${expanded ? 'ring-2 ring-amber-200' : ''}`}>
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-3">
                        <div className="font-semibold">Order #{o._id}</div>
                        <div className="text-xs px-2 py-1 rounded-full text-white" style={{ backgroundColor: o.status === 'collected' ? '#059669' : o.status === 'cancelled' ? '#dc2626' : '#d97706' }}>{o.status || 'unknown'}</div>
                      </div>
                      <div className="text-sm text-gray-500 mt-1">Placed {formatDate(o.createdAt)} · Branch: {o.branch || 'N/A'}</div>
                      <div className="text-sm text-gray-500 mt-1">Total: {formatCurrency(o.totalAmount || o.amount)} · Payment: {o.paymentStatus || 'pending'}</div>
                      <div className="text-sm text-gray-600 mt-2">Products: {(o.items || []).map((item) => getItemTitle(item)).filter(Boolean).join(', ') || 'None'}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={async () => {
                          if (expanded) { setSelectedOrder(null); return; }
                          try {
                            setSelectedLoading(true);
                            const token = localStorage.getItem('token');
                            const res = await fetch(`${API_BASE}/api/orders/${o._id}`, { headers: { 'Content-Type': 'application/json', ...(token?{ Authorization: `Bearer ${token}` }:{}) } });
                            const body = await res.json().catch(() => ({}));
                            if (!res.ok) throw new Error(body.message || 'Failed to load order details');
                            // server returns { order }
                            setSelectedOrder(body.order || o);
                            // ensure local orders list is updated with returned details
                            setOrders(prev => prev.map(p => p._id === o._id ? (body.order || o) : p));
                          } catch (err) {
                            showToast(err.message || 'Failed to load order details', 'error');
                          } finally { setSelectedLoading(false); }
                        }}
                        className={`px-3 py-2 ${expanded ? 'border text-gray-700 hover:bg-gray-50' : 'bg-amber-500 text-white hover:bg-amber-600'} rounded`}
                      >
                        {expanded ? 'Close Details' : (selectedLoading ? 'Loading…' : 'View Details')}
                      </button>
                      {o.paymentStatus !== 'paid' && (
                        <button
                          onClick={() => navigate(`/pay?orderId=${o._id}`)}
                          className="px-3 py-2 border rounded text-gray-700 hover:bg-gray-50"
                        >
                          Pay Now
                        </button>
                      )}
                      {expanded && (() => {
                        const canEdit = !['collected','cancelled'].includes(o.status);
                        return (
                          <button
                            onClick={() => { if (!canEdit) return; setEditingOrderId(o._id); setEditNotes(o.notes || o.comment || ''); setShowInlineEdit(true); }}
                            className={`px-3 py-2 border rounded ${canEdit ? 'text-gray-700 hover:bg-gray-50' : 'text-gray-400 opacity-60 cursor-not-allowed'}`}
                            disabled={!canEdit}
                          >
                            Edit Notes
                          </button>
                        );
                      })()}
                      <button
                        onClick={async () => {
                          const url = `${window.location.origin}/pay?orderId=${o._id}`;
                          await navigator.clipboard?.writeText(url);
                          showToast('Share link copied', 'success');
                        }}
                        className="px-3 py-2 border rounded text-gray-700 hover:bg-gray-50"
                      >
                        Copy Link
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="mt-4 border-t pt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <div className="text-sm text-gray-500 uppercase tracking-wide">Items</div>
                        <div className="mt-3 space-y-3">
                          {(o.items || []).map((item, index) => (
                            <div key={index} className="flex items-center gap-3 p-3 border rounded">
                              <img src={getItemImage(item)} alt={item.name || item.product || 'Item image'} className="w-14 h-14 object-cover rounded border" />
                              <div className="flex-1">
                                <div className="font-medium">{getItemTitle(item)}</div>
                                <div className="text-sm text-gray-500 mt-1">Qty: {item.qty || item.quantity || 1}</div>
                              </div>
                              <div className="text-right font-medium">{formatCurrency((item.qty || item.quantity || 1) * (item.price || item.unitPrice || 0))}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                          {o.qrCode && (
                            <div className="mb-4 p-3 border rounded bg-white">
                              <div className="text-xs uppercase tracking-wide text-gray-500">QR Code</div>
                              <div className="mt-2 font-medium break-all">{o.qrCode}</div>
                              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                <button
                                  onClick={() => window.open(getQrImageUrl(o), '_blank')}
                                  className="px-3 py-2 bg-amber-500 text-white rounded hover:bg-amber-600"
                                >
                                  Preview QR
                                </button>
                                <button
                                  onClick={() => downloadQrCode(o)}
                                  className="px-3 py-2 border rounded text-gray-700 hover:bg-gray-50"
                                >
                                  Download QR
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="text-sm text-gray-500 uppercase tracking-wide">Order summary</div>
                        <div className="mt-3 space-y-2 text-sm text-gray-700">
                          <div className="flex justify-between"><span>Subtotal</span><span>{formatCurrency((o.subtotal ?? (o.items ? o.items.reduce((sum, i) => sum + ((Number(i.qty || i.quantity || 1)) * (Number(i.price || i.unitPrice || 0))), 0) : 0)))}</span></div>
                          <div className="flex justify-between"><span>VAT 18%</span><span>{formatCurrency(Number(((o.subtotal ?? (o.items ? o.items.reduce((sum, i) => sum + ((Number(i.qty || i.quantity || 1)) * (Number(i.price || i.unitPrice || 0))), 0) : 0))) * 0.18))}</span></div>
                          {o.discount && (
                            <div className="flex justify-between"><span>Discount</span><span>-{formatCurrency(o.discount)}</span></div>
                          )}
                          <div className="flex justify-between font-semibold pt-2 border-t mt-2"><span>Total (incl. VAT)</span><span>{formatCurrency(o.totalAmount || o.amount || Number(((o.subtotal ?? 0) * 1.18).toFixed(2)))}</span></div>
                        </div>

                        <div className="mt-4 p-4 bg-gray-50 border rounded">
                          <div className="text-sm text-gray-500 uppercase tracking-wide">Additional notes</div>
                          <div className="mt-2 text-sm text-gray-700">
                            {editingOrderId === o._id && showInlineEdit ? (
                              <div className="space-y-2">
                                <textarea ref={editTextareaRef} value={editNotes} onChange={e => {
                                  const v = (e.target.value || '').slice(0, 500);
                                  if (e.target.value.length > 500) showToast('Maximum 500 characters', 'error');
                                  setEditNotes(v);
                                }} placeholder="Add any pickup instructions, who will collect, ID, stall number, etc." className="vc-textarea" />
                                <div className="flex items-center justify-between">
                                  <div className="flex gap-2">
                                    <button className="px-3 py-2 bg-amber-500 text-white rounded" onClick={async () => {
                                      await saveNotes(editingOrderId, editNotes);
                                      setShowInlineEdit(false);
                                      setEditingOrderId(null);
                                    }}>Save</button>
                                    <button className="px-3 py-2 border rounded" onClick={() => { setShowInlineEdit(false); setEditingOrderId(null); setEditNotes(''); }}>Cancel</button>
                                  </div>
                                  <div className="text-xs text-[var(--txt3)]">{`${(editNotes||'').length}/500`}</div>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between">
                                <div className="flex-1">{o.notes || o.comment || 'No special instructions provided.'}</div>
                                <div className="ml-4">
                                  {['collected','cancelled'].includes(o.status) ? null : (
                                    <button onClick={() => { setEditingOrderId(o._id); setEditNotes(o.notes || o.comment || ''); setShowInlineEdit(true); }} className="text-xs text-amber-600">Edit</button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          
        </div>
      </div>
      <Footer />
    </div>
  );
}
