import { StaffFrame } from '@/components/shell/StaffFrame';
import { environmentLabel } from '@/config/environment';
import { StaffGate } from '@/lib/session/gates';

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <StaffGate>
      <StaffFrame app="studio" environment={environmentLabel()}>
        {children}
      </StaffFrame>
    </StaffGate>
  );
}
