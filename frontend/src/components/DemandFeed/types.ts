export interface DemandImage {
  id?: number
  image: string
  alt_text?: string
}

export interface DemandItem {
  id: number
  buyer_id: number
  buyer_name: string
  buyer_avatar: string | null
  buyer_is_following?: boolean
  /** Seller viewers: true only when they may follow this buyer. */
  buyer_can_follow?: boolean
  title: string
  description: string
  budget: string | null
  quantity: number | null
  location: string
  category: number
  category_name: string
  urgency: string
  status: string
  images: DemandImage[]
  offer_count: number
  total_views: number
  is_public: boolean
  has_new_offers: boolean
  created_at: string
}
