import { useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import AllDemandsContent from './AllDemandsContent'
import AllDemandsRight from './AllDemandsRight'
import { useRightPanel } from '../../context/RightPanelContext'

export default function AllDemandsPage() {
  const nav = useNavigate()
  const { setPanelContent, close } = useRightPanel()

  const handleCategoryClick = useCallback((categoryName) => {
    close()
    nav('/browse?category=' + encodeURIComponent(categoryName))
  }, [close, nav])

  useEffect(() => {
    setPanelContent(<AllDemandsRight onCategoryClick={handleCategoryClick} />, 'page-right--panels', 'Categories')
    return () => setPanelContent(null)
  }, [setPanelContent, handleCategoryClick])

  return (
    <div className="page-left">
      <AllDemandsContent />
    </div>
  )
}