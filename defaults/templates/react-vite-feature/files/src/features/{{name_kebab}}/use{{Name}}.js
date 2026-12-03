import { useEffect, useState } from 'react'

export function use{{Name}}() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(false)
  }, [])

  return { items, setItems, loading }
}
