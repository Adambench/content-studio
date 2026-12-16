// A page's videos: start one (a name, one of the page's ideas, or files dropped anywhere here: "Which video?"), then
// every video, newest first. A video opens to give it footage and instructions, Go, comment, Fix and download.

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { VideoGrid } from '@/components/VideoCard';
import { WhichVideo } from '@/components/WhichVideo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { isNative, pickToVideo } from '@/lib/native';
import { usePages, useVideos } from '@/lib/queries';
import { uploadFiles } from '@/lib/uploads';
import { cn } from '@/lib/utils';

export function VideosPage() {
  const { pageId = '' } = useParams();
  const navigate = useNavigate();
  const pages = usePages();
  const videos = useVideos();
  const page = pages.data?.find((p) => p.id === pageId);
  const [files, setFiles] = useState<File[] | null>(null);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const list = (videos.data ?? []).filter((v) => v.pageId === pageId && v.kind !== 'page' && v.status !== 'plan');

  const picked = async (v: { id: string; pageId: string }) => {
    if (files?.length) uploadFiles(v.id, files);
    // On the phone, a new video asks for its footage from the gallery straight away.
    else if (isNative) await pickToVideo(v).catch(() => 0);
    setFiles(null);
    setOpen(false);
    navigate(`/v/${v.id}`);
  };

  if (pages.data && !page) return <div className="grid h-full place-items-center text-sm text-muted-foreground">This page isn’t here any more.</div>;
  return (
    <div
      className="relative h-full overflow-y-auto"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const dropped = [...e.dataTransfer.files];
        if (dropped.length) {
          setFiles(dropped);
          setOpen(true);
        }
      }}
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 md:px-8">
        <div className="flex items-center gap-3">
          <span className="size-2.5 rounded-full" style={{ background: page?.color }} />
          <h1 className="text-lg font-semibold">{page?.name}</h1>
          <Button className="ml-auto" onClick={() => setOpen(true)}>
            <Plus /> New video
          </Button>
        </div>
        {videos.isPending && <Spinner className="mx-auto" />}
        <VideoGrid list={list} />
        {!videos.isPending && !list.length && <p className="py-10 text-center text-sm text-muted-foreground">{isNative ? 'Share footage from the gallery, or press New video.' : 'Drop footage here, or press New video.'}</p>}
      </div>
      {dragging && <div className="pointer-events-none absolute inset-2 z-30 grid place-items-center rounded-xl border-2 border-dashed border-you bg-background/70 text-sm">Drop to start or add to a video</div>}
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setFiles(null);
        }}
      >
        <DialogContent className={cn('flex max-h-[80vh] max-w-md flex-col')}>
          <DialogHeader>
            <DialogTitle>{files ? 'Which video?' : 'New video'}</DialogTitle>
            <DialogDescription>{files ? (files.length === 1 ? files[0]!.name : `${files.length} files`) : 'A name, or one of the ideas.'}</DialogDescription>
          </DialogHeader>
          <WhichVideo pageId={pageId} onPick={(v) => void picked(v)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
