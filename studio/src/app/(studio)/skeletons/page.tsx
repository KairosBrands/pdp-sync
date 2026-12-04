'use client';
import { SkeletonsPage } from '../../../Admin.tsx';
import { AdminOnly, useStudio } from '../../../App.tsx';

export default function Page() {
  const { store } = useStudio();
  return (
    <AdminOnly>
      <SkeletonsPage key={store.key} store={store} />
    </AdminOnly>
  );
}
