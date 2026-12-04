'use client';
import { StoresPage } from '../../../Admin.tsx';
import { AdminOnly, useStudio } from '../../../App.tsx';

export default function Page() {
  const { me } = useStudio();
  return (
    <AdminOnly>
      <StoresPage me={me} />
    </AdminOnly>
  );
}
