import { Suspense } from 'react';
import RoomContent from './RoomContent';

export default function RoomPage({ params }: { params: { id: string } }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
      <RoomContent roomId={params.id} />
    </Suspense>
  );
}
