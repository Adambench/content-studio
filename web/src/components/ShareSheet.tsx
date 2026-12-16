// Footage shared to the app from the phone's gallery: "Which video?", then it uploads straight to ai-server in the
// background (the screen can go off), and the video opens for what to do with it.

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { sendShare, Studio, type Share } from '@/lib/native';
import { WhichVideo } from './WhichVideo';

export function ShareSheet() {
  const [share, setShare] = useState<Share | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!Studio) return;
    void Studio.getShare().then((r) => r.share && setShare(r.share));
    const h = Studio.addListener('share', (s) => setShare(s));
    return () => void h.then((x) => x.remove());
  }, []);

  if (!share) return null;
  const n = share.files.length;

  return (
    <Sheet open onOpenChange={(o) => !o && Studio?.discardShare({ id: share.id }).then(() => setShare(null))}>
      <SheetContent side="bottom" className="max-h-[85%] gap-3 rounded-t-2xl p-4">
        <SheetTitle>Which video?</SheetTitle>
        <SheetDescription>{n === 1 ? '1 file' : `${n} files`}</SheetDescription>
        <WhichVideo
          suggested={share.text?.slice(0, 60) ?? ''}
          onPick={(video) =>
            void sendShare(share, video, false).then(
              () => {
                toast('Uploading');
                setShare(null);
                navigate(`/v/${video.id}`);
              },
              (err: Error) => toast.error(err.message),
            )
          }
        />
      </SheetContent>
    </Sheet>
  );
}
