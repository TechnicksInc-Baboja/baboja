import { motion } from 'framer-motion'
import type { FC } from 'react'
import type { DemandItem } from './types'
import DemandCardHeader from './DemandCardHeader'
import DemandCardImages from './DemandCardImages'
import DemandCardBody from './DemandCardBody'
import DemandCardFooter from './DemandCardFooter'
import { useImpression } from '../../hooks/useImpression'

interface DemandCardProps {
  demand: DemandItem
  index: number
  onViewDetails: (id: number) => void
  onOffer?: (id: number) => void
  offerLabel?: string
  onSocialAction: () => void
  onFollow?: ((demand: DemandItem) => void) | undefined
  onMessage?: ((demand: DemandItem) => void) | undefined
  onViewBuyerReviews?: ((buyerId: number) => void) | undefined
  isSeller?: boolean | undefined
  surface?: string | undefined
}

const cardVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.04, duration: 0.3, ease: 'easeOut' as const },
  }),
} as const

const DemandCard: FC<DemandCardProps> = ({ demand, index, onViewDetails, onOffer, offerLabel, onSocialAction, onFollow, onMessage, onViewBuyerReviews, isSeller, surface }) => {
  const cardRef = useImpression('demand_impression', 'demand', demand.id, { surface })

  return (
    <motion.article
      ref={cardRef}
      className="df-card"
      variants={cardVariants}
      initial="hidden"
      animate="visible"
      custom={index}
      whileHover={{ y: -1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
    >
      <div className="df-card-inner">
        <DemandCardHeader
          buyerName={demand.buyer_name}
          buyerAvatar={demand.buyer_avatar}
          location={demand.location}
          createdAt={demand.created_at}
        />
        <DemandCardImages images={demand.images} />
        <DemandCardBody
          title={demand.title}
          description={demand.description}
          budget={demand.budget}
          quantity={demand.quantity}
          category={demand.category_name}
          status={demand.status}
        />
        <DemandCardFooter
          totalViews={demand.total_views}
          offerCount={demand.offer_count}
          onViewDetails={() => onViewDetails(demand.id)}
          onOffer={onOffer ? () => onOffer(demand.id) : undefined}
          offerLabel={offerLabel}
          onSocialAction={onSocialAction}
          onFollow={onFollow ? () => onFollow(demand) : undefined}
          isFollowing={demand.buyer_is_following}
          onMessage={onMessage ? () => onMessage(demand) : undefined}
          onViewBuyerReviews={onViewBuyerReviews ? () => onViewBuyerReviews(demand.buyer_id) : undefined}
          isSeller={isSeller}
          canFollow={Boolean(demand.buyer_can_follow)}
        />
      </div>
    </motion.article>
  )
}

export default DemandCard
