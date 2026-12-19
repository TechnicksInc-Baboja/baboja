import { DollarSign, Package } from 'lucide-react'
import type { FC } from 'react'
import CategoryTag from './CategoryTag'
import Badge from './Badge'
import { formatCurrency } from '../../utils/helpers'

interface DemandCardBodyProps {
  title: string
  description: string
  budget: string | null
  quantity: number | null
  category: string
  status: string
}

const DemandCardBody: FC<DemandCardBodyProps> = ({
  title,
  description,
  budget,
  quantity,
  category,
  status,
}) => {
  const showBudget = budget && budget !== '0'
  const showQty = quantity && quantity > 0

  return (
    <div className="df-body">
      <h3 className="df-body-title">{title}</h3>
      {description && <p className="df-body-desc">{description}</p>}
      {(showBudget || showQty) && (
        <div className="df-body-details">
          {showBudget && (
            <span className="df-body-detail">
              <DollarSign />
              {formatCurrency(Number(budget), { decimals: 2 })}
            </span>
          )}
          {showQty && (
            <span className="df-body-detail">
              <Package />
              Qty: {quantity}
            </span>
          )}
        </div>
      )}
      <div className="df-body-tags">
        <CategoryTag category={category} />
        <Badge variant="status" value={status} />
      </div>
    </div>
  )
}

export default DemandCardBody
