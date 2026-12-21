import { useEffect, useState } from 'react';
import { driveChatFile, loadDriveChatFile } from '../lib/privateChatFiles';

/**
 * What an <Image> can show for a photo from a chat. A photo in someone's own
 * Drive has to be fetched with the signed-in request first; `uri` is empty
 * until then.
 */
export default function useChatPhoto(url: string, sized: (url: string) => string) {
  const isPrivate = !!driveChatFile(url);
  const [loaded, setLoaded] = useState<{ url: string; uri: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!isPrivate) return undefined;
    const controller = new AbortController();
    let dispose: (() => void) | undefined;
    loadDriveChatFile(url, controller.signal)
      .then(file => {
        if (controller.signal.aborted) {
          file.dispose();
          return;
        }
        dispose = file.dispose;
        setLoaded({ url, uri: file.uri });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      dispose?.();
    };
  }, [url, isPrivate]);

  const uri = isPrivate ? (loaded?.url === url ? loaded.uri : '') : sized(url);
  return { uri, failed };
}
