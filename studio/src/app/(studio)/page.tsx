'use client';
import { useStudio } from '../../App.tsx';
import { LibraryPage } from '../../Library.tsx';

export default function Page() {
  const { me, store } = useStudio();
  return <LibraryPage key={store.key} me={me} store={store} />;
}
