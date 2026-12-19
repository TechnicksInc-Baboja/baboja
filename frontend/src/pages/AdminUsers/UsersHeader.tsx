export default function UsersHeader({ total }: { total: number }) {
  return (
    <div className="ad-um-header">
      <div className="ad-um-header-content">
        <h1>User Management</h1>
        <p>
          Manage buyers, sellers, and staff accounts &middot;{' '}
          <strong>{total.toLocaleString()}</strong> total users
        </p>
      </div>
    </div>
  )
}
