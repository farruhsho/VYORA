import { StaffFrame } from '@/components/shell/StaffFrame';
import { environmentLabel } from '@/config/environment';
import { StaffGate } from '@/lib/session/gates';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <StaffGate>
      <StaffFrame app="admin" environment={environmentLabel()}>
        {children}
      </StaffFrame>
    </StaffGate>
  );
}
