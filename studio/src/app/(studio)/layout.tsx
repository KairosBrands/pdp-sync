import type { ReactNode } from 'react';
import { Shell } from '../../App.tsx';

export default function StudioLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
