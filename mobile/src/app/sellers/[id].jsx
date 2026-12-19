import React, { useEffect, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { ProfileView } from '../../components'
import { fetchSellerProfile, fetchProfileReviews } from '../../services/api/handlers'

export default function SellerProfileScreen() {
  const { id } = useLocalSearchParams()
  const [profile, setProfile] = useState(null)
  const [reviews, setReviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const [p, r] = await Promise.all([
        fetchSellerProfile(id),
        fetchProfileReviews(id, 'seller'),
      ])
      setProfile(p)
      setReviews(r)
    } catch (e) {
      setError(e.message || 'Failed to load profile')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [id])

  return <ProfileView kind="seller" profile={profile} reviews={reviews} loading={loading} error={error} onRetry={load} />
}
