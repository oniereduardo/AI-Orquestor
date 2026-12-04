import { use{{Name}} } from './use{{Name}}'

export default function {{Name}}View() {
  const { items, loading } = use{{Name}}()

  if (loading) return <div>Cargando…</div>

  return (
    <section>
      <h1>{{Name}}</h1>
      <p>{items.length} elementos</p>
    </section>
  )
}
