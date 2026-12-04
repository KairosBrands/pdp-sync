'use client';
import { TeamPage } from '../../../Admin.tsx';
import { AdminOnly, useStudio } from '../../../App.tsx';

export default function Page() {
  const { me } = useStudio();
  return (
    <AdminOnly>
      <TeamPage me={me} />
    </AdminOnly>
  );
}
