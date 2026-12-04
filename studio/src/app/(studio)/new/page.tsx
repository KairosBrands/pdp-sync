'use client';
import { useStudio } from '../../../App.tsx';
import { NewPdp } from '../../../NewPdp.tsx';

export default function Page() {
  const { store } = useStudio();
  return <NewPdp key={store.key} store={store} />;
}
