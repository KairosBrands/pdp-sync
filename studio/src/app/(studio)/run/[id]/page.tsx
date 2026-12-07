'use client';
import { useParams } from 'next/navigation';
import { RunPage } from '../../../../NewPdp.tsx';
import { Problem } from '../../../../ui.tsx';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return /^\d{1,15}$/.test(id) ? <RunPage key={id} id={Number(id)} /> : (
    <>
      <title>Run not found · PDP Studio</title>
      <Problem text="That is not a run number." />
    </>
  );
}
