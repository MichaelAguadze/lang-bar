'use client';

import { useSearchParams } from 'next/navigation';
import CallScreen from '@/components/CallScreen';

export default function RoomContent({ roomId }: { roomId: string }) {
  const searchParams = useSearchParams();
  const language = searchParams.get('lang') ?? 'en';
  return <CallScreen roomId={roomId.toUpperCase()} language={language} />;
}
