import { ShoppingCart, Activity, Clock, Truck, Lock, Package, CheckCircle, XCircle, AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { KpiCard } from '../AdminAnalytics/KpiCards'

interface Metrics {
  total_orders: number
  active_orders: number
  pending_payment: number
  shipped: number
  in_escrow: number
  delivered: number
  completed: number
  cancelled: number
  disputed: number
}

const METRICS = [
  { key: 'total_orders',  label: 'Total Orders',  icon: ShoppingCart,  color: '#6366F1' },
  { key: 'active_orders', label: 'Active',         icon: Activity,      color: '#10B981' },
  { key: 'pending_payment', label: 'Pending Payment', icon: Clock,     color: '#F59E0B' },
  { key: 'shipped',       label: 'Shipped',        icon: Truck,         color: '#8B5CF6' },
  { key: 'in_escrow',     label: 'In Escrow',      icon: Lock,          color: '#3B82F6' },
  { key: 'delivered',     label: 'Delivered',      icon: Package,       color: '#0D9488' },
  { key: 'completed',     label: 'Completed',      icon: CheckCircle,   color: '#059669' },
  { key: 'cancelled',     label: 'Cancelled',      icon: XCircle,       color: '#EF4444' },
  { key: 'disputed',      label: 'Disputed',       icon: AlertTriangle, color: '#DC2626' },
]

export default function OrdersHeader({ metrics }: { metrics: Metrics | null }) {
  return (
    <>
      <header className="ao-header">
        <div className="ao-eyebrow"><ShoppingCart size={15} /> MARKETPLACE OPERATIONS</div>
        <div className="ao-header-top">
          <div>
            <h1>Order Management</h1>
            <p>Monitor order status, escrow, delivery, and disputes.</p>
          </div>
          <Link to="/admin/revenue" className="ao-revenue-link">Revenue report</Link>
        </div>
      </header>
      <section className="ao-kpi-grid" aria-label="Order status overview">
        {METRICS.map((m, i) => (
          <KpiCard
            key={m.key}
            title={m.label}
            value={metrics ? String(metrics[m.key as keyof Metrics]) : '—'}
            icon={m.icon}
            color={m.color}
            delay={i * 0.05}
          />
        ))}
      </section>
    </>
  )
}
