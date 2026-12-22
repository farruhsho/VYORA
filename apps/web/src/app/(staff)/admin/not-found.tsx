import { StaffNotFound } from '@/features/admin-content/StaffNotFound';

/** An unknown address under /admin, drawn inside the admin layout. */
export default function AdminNotFound() {
  return <StaffNotFound app="admin" />;
}
